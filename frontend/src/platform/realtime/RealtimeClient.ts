/**
 * RealtimeClient — frontend WebSocket client for the Thryftverse realtime system.
 *
 * Connects to the backend's `/realtime/ws` endpoint and provides:
 *   - Automatic reconnection with exponential backoff + jitter that never
 *     gives up: after MAX_RECONNECT_ATTEMPTS it drops to a slow jittered
 *     floor interval (RECONNECT_FLOOR_DELAY_MS) and keeps retrying
 *   - Connect-attempt timeout so a half-open handshake can't wedge the
 *     client in 'reconnecting' forever
 *   - Per-topic sequence tracking for gap detection
 *   - Automatic gap replay on reconnect (via `/realtime/replay`)
 *   - Dynamic topic subscription / unsubscription
 *   - Heartbeat-based dead-connection detection
 *   - EventEmitter pattern for topic-scoped event dispatch
 *
 * Architecture:
 *   The backend (backend/api/src/lib/realtime.ts) maintains per-topic
 *   monotonic sequence numbers and a 200-event ring buffer per topic.
 *   On reconnect, this client:
 *     1. Re-subscribes to all active topics
 *     2. For each topic, checks `/realtime/seq` for the current sequence
 *     3. If there's a gap (currentSeq > lastSeenSeq), calls `/realtime/replay`
 *     4. If replay succeeds, dispatches missed events to handlers
 *     5. If replay fails (gap too large), emits a `resnapshot` signal
 *
 * Heartbeat:
 *   The backend sends a heartbeat every 25s. If this client receives no
 *   message (heartbeat or otherwise) within `heartbeatTimeoutMs` (default 75s),
 *   it considers the connection dead and forces a reconnect. This catches
 *   half-open TCP connections where `onclose` doesn't fire.
 *
 * @see backend/api/src/lib/realtime.ts
 * @see backend/api/src/routes/realtime.ts
 */
import { Platform } from 'react-native';
import {
  type RealtimeClientConfig,
  type RealtimeEnvelope,
  type RealtimeControlMessage,
  type RealtimeConnectionState,
  type RealtimeEventHandler,
  type ConnectionStateHandler,
  type SequenceNumber,
  type ReplayResult,
  type SequenceCheckResult,
} from './types';

// ── Constants ──────────────────────────────────────────────────────

const DEFAULT_RECONNECT_BASE_DELAY_MS = 500;
const DEFAULT_RECONNECT_MAX_DELAY_MS = 30_000;
const DEFAULT_HEARTBEAT_TIMEOUT_MS = 75_000;
const MAX_RECONNECT_ATTEMPTS = 50;
/**
 * After the exponential backoff phase exhausts MAX_RECONNECT_ATTEMPTS, the
 * client keeps retrying at this floor interval instead of giving up. Realtime
 * must recover on its own when the backend/network does — relying on an
 * unrelated auth poll to notice a 'disconnected' state couples two failure
 * domains and silently removes the retry path.
 */
const RECONNECT_FLOOR_DELAY_MS = 60_000;
/**
 * A socket that never reaches OPEN (half-open TCP / stalled WS handshake)
 * is dropped after this window so the backoff schedule can retry it. The
 * heartbeat timer only arms on `open`, so without this a stuck CONNECTING
 * socket would sit in 'reconnecting' forever.
 */
const CONNECT_TIMEOUT_MS = 30_000;
/**
 * Gap-check/replay fetches are bounded by this timeout. A hung (not refused)
 * connection must abort rather than leave the check pending forever and
 * stall sequence-gap detection while the socket itself stays healthy.
 */
const GAP_CHECK_TIMEOUT_MS = 10_000;
/**
 * Mirror of the backend's per-request topic bound
 * (MAX_REALTIME_TOPICS_PER_REQUEST in backend/api/src/lib/realtime.ts):
 * one connect query — like one control frame — carries at most this many
 * topics, and the connect route authorizes at most that many per
 * connection. The client sends the bound's worth on connect and re-offers
 * the remainder through subscribe frames (the separately bounded frame
 * grammar), so a desired set larger than the bound converges instead of
 * silently losing everything past it — and the connect URL itself stays
 * short enough for proxies that reject long query strings.
 */
const MAX_TOPICS_PER_REQUEST = 50;

// ── Utility ────────────────────────────────────────────────────────

/** Full-jitter exponential backoff: delay = min(base * 2^attempt, max) * random(0, 1). */
function computeBackoffDelay(
  attempt: number,
  baseMs: number,
  maxMs: number,
): number {
  const exponential = Math.min(baseMs * Math.pow(2, attempt), maxMs);
  return Math.floor(exponential * Math.random());
}

/**
 * Slow-floor retry delay used once the exponential phase is exhausted:
 * 50–100% of the floor interval, jittered so a fleet of clients does not
 * resynchronise their reconnects on the same recovery window.
 */
function computeFloorDelay(floorMs: number): number {
  return Math.floor(floorMs * (0.5 + Math.random() * 0.5));
}

/** Convert an HTTP API base URL to a WebSocket URL. */
function apiUrlToWsUrl(apiUrl: string, path: string, queryParams: Record<string, string>): string {
  let url = apiUrl;
  if (url.startsWith('https://')) {
    url = `wss://${url.slice(8)}`;
  } else if (url.startsWith('http://')) {
    url = `ws://${url.slice(7)}`;
  }
  const qs = Object.entries(queryParams)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  return `${url}${path}${qs ? `?${qs}` : ''}`;
}

// ── Event emitter (topic-scoped) ───────────────────────────────────

type TopicListeners = Map<string, Set<RealtimeEventHandler>>;
type StateListeners = Set<ConnectionStateHandler>;
type ResnapshotListeners = Set<(topic: string) => void>;

// ── Client ─────────────────────────────────────────────────────────

export class RealtimeClient {
  private config: Required<Omit<RealtimeClientConfig, 'sequenceStorage'>> &
    Pick<RealtimeClientConfig, 'sequenceStorage'>;

  private ws: WebSocket | null = null;
  private state: RealtimeConnectionState = 'idle';
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setTimeout> | null = null;
  private isIntentionallyClosed = false;

  /** Topics the client wants to be subscribed to, with a reference count.
   *  Multiple consumers (inbox list, open thread, pinned message hook) can
   *  hold the same topic; the server subscription only drops when the last
   *  consumer unsubscribes. */
  private desiredTopics: Map<string, number>;
  /** Topics the server has confirmed subscription for. */
  private subscribedTopics: Set<string> = new Set();
  /** Last seen sequence number per topic (for gap detection). */
  private lastSeenSeq: Map<string, SequenceNumber> = new Map();

  // Event listeners
  private topicListeners: TopicListeners = new Map();
  private stateListeners: StateListeners = new Set();
  private resnapshotListeners: ResnapshotListeners = new Set();

  constructor(config: RealtimeClientConfig) {
    this.config = {
      apiUrl: config.apiUrl,
      getAccessToken: config.getAccessToken,
      initialTopics: config.initialTopics ?? [],
      reconnectBaseDelayMs: config.reconnectBaseDelayMs ?? DEFAULT_RECONNECT_BASE_DELAY_MS,
      reconnectMaxDelayMs: config.reconnectMaxDelayMs ?? DEFAULT_RECONNECT_MAX_DELAY_MS,
      heartbeatTimeoutMs: config.heartbeatTimeoutMs ?? DEFAULT_HEARTBEAT_TIMEOUT_MS,
      enableGapReplay: config.enableGapReplay ?? true,
      sequenceStorage: config.sequenceStorage,
    };
    this.desiredTopics = new Map(
      this.config.initialTopics.map((t) => [t, 1]),
    );
  }

  // ── Public API ───────────────────────────────────────────────────

  /** Current connection state. */
  getState(): RealtimeConnectionState {
    return this.state;
  }

  /** Topics the client is currently subscribed to (server-confirmed). */
  getSubscribedTopics(): string[] {
    return Array.from(this.subscribedTopics);
  }

  /** Open the WebSocket connection. No-op if already connected or a
   *  (re)connect attempt is already scheduled/in flight — 'reconnecting' is
   *  guarded too so external connect() calls (e.g. the provider's auth poll)
   *  cannot bypass the backoff/floor cadence with an immediate extra socket. */
  async connect(): Promise<void> {
    if (
      this.state === 'connected' ||
      this.state === 'connecting' ||
      this.state === 'reconnecting'
    ) {
      return;
    }
    this.isIntentionallyClosed = false;
    await this.openSocket();
  }

  /** Close the connection and stop reconnection. */
  disconnect(): void {
    this.isIntentionallyClosed = true;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.close(1000, 'client_disconnect');
      } catch {
        // Ignore close errors.
      }
      this.ws = null;
    }
    this.setState('disconnected');
    this.subscribedTopics.clear();
  }

  /** Subscribe to additional topics (sends control message if connected).
   *  Only topics transitioning 0→1 references produce a server subscribe —
   *  a topic already held by another consumer just increments its count. */
  subscribe(topics: string[]): void {
    const newlyDesired: string[] = [];
    for (const t of topics) {
      const count = this.desiredTopics.get(t) ?? 0;
      this.desiredTopics.set(t, count + 1);
      if (count === 0) newlyDesired.push(t);
    }
    if (this.state === 'connected' && newlyDesired.length) {
      this.sendControl({ action: 'subscribe', topics: newlyDesired });
    }
  }

  /** Unsubscribe from topics (sends control message if connected).
   *  The server subscription is dropped only when the last reference is
   *  released — other consumers of the same topic keep receiving events. */
  unsubscribe(topics: string[]): void {
    const fullyReleased: string[] = [];
    for (const t of topics) {
      const count = this.desiredTopics.get(t) ?? 0;
      if (count <= 1) {
        this.desiredTopics.delete(t);
        if (count === 1) fullyReleased.push(t);
      } else {
        this.desiredTopics.set(t, count - 1);
      }
    }
    if (fullyReleased.length) {
      for (const t of fullyReleased) {
        this.subscribedTopics.delete(t);
      }
      if (this.state === 'connected') {
        this.sendControl({ action: 'unsubscribe', topics: fullyReleased });
      }
    }
  }

  /**
   * Register a handler for events on a specific topic.
   * Returns an unsubscribe function.
   */
  on<TPayload = Record<string, unknown>>(
    topic: string,
    handler: RealtimeEventHandler<TPayload>,
  ): () => void {
    let listeners = this.topicListeners.get(topic);
    if (!listeners) {
      listeners = new Set();
      this.topicListeners.set(topic, listeners);
    }
    listeners.add(handler as RealtimeEventHandler);
    return () => {
      listeners?.delete(handler as RealtimeEventHandler);
      if (listeners && listeners.size === 0) {
        this.topicListeners.delete(topic);
      }
    };
  }

  /** Register a handler for connection state changes. */
  onStateChange(handler: ConnectionStateHandler): () => void {
    this.stateListeners.add(handler);
    return () => {
      this.stateListeners.delete(handler);
    };
  }

  /**
   * Register a handler for the "resnapshot" signal — emitted when a
   * sequence gap is too large to replay and the client should refetch
   * the canonical state for that topic (e.g., re-fetch auction detail).
   */
  onResnapshot(handler: (topic: string) => void): () => void {
    this.resnapshotListeners.add(handler);
    return () => {
      this.resnapshotListeners.delete(handler);
    };
  }

  // ── Internal: connection lifecycle ───────────────────────────────

  private async openSocket(): Promise<void> {
    this.setState(this.reconnectAttempt === 0 ? 'connecting' : 'reconnecting');

    // A rejecting token read is treated like a missing token — it routes
    // into the persistent retry below instead of killing the reconnect
    // chain with an unhandled rejection.
    let token: string | null;
    try {
      token = await this.config.getAccessToken();
    } catch {
      token = null;
    }
    // disconnect() may have landed while the token read was in flight —
    // honour it instead of opening a socket the caller already tore down
    // (logout/unmount must not leak a live connection).
    if (this.isIntentionallyClosed) {
      return;
    }
    if (!token) {
      // No auth token right now (e.g. the session is mid-refresh). Keep
      // retrying on the normal backoff → floor cadence instead of parking
      // in 'disconnected': the retry loop must not depend on an unrelated
      // auth poll to notice the failure. disconnect() still stops it.
      this.scheduleReconnect();
      return;
    }

    // The connect query carries at most the backend's per-request bound;
    // the remainder is re-offered through subscribe frames once connected
    // (see reofferUnconfirmedTopics).
    const topics = Array.from(this.desiredTopics.keys()).slice(0, MAX_TOPICS_PER_REQUEST);
    const url = apiUrlToWsUrl(this.config.apiUrl, '/realtime/ws', {
      topics: topics.join(','),
    });

    // React Native WebSocket supports custom headers via the second argument
    // at runtime (headers are supported natively since RN 0.63), but the TS
    // type definitions only declare `string | string[]` for protocols. We
    // cast to bypass the type limitation for the native headers extension.
    const wsHeaders: { headers?: Record<string, string> } = {};
    if (Platform.OS !== 'web') {
      wsHeaders.headers = { Authorization: `Bearer ${token}` };
    }

    let socket: WebSocket;
    try {
      // On web, pass undefined (no protocols). On native, pass the headers
      // object cast to the protocol type — RN's WebSocket implementation
      // accepts an object with `headers` as the second argument.
      socket = new WebSocket(
        url,
        Platform.OS !== 'web'
          ? (wsHeaders as unknown as string | string[])
          : undefined,
      );
    } catch (error) {
      this.handleSocketError(error);
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      // A socket superseded by a newer openSocket (disconnect→connect while
      // the token read was in flight) must stay inert — it is no longer the
      // tracked connection and must not flip state or arm the heartbeat.
      if (this.ws !== socket) return;
      this.reconnectAttempt = 0;
      this.clearConnectTimer();
      this.setState('connected');
      this.startHeartbeatTimer();
      // The server sends a 'connected' event with the confirmed topic list.
      // We don't need to send initial subscribe — topics are in the query string.
    };

    socket.onmessage = (event: WebSocketMessageEvent) => {
      if (this.ws !== socket) return;
      this.resetHeartbeatTimer();
      this.handleMessage(event.data);
    };

    socket.onerror = () => {
      // Errors are usually followed by onclose, which triggers reconnection.
      // We don't setState here to avoid flicker.
    };

    socket.onclose = (event: CloseEvent) => {
      // A socket that is no longer the tracked one (dropped by forceClose or
      // replaced) reports its close late — its reconnect was already
      // scheduled. Processing it again would double-count the attempt and
      // stack reconnect timers.
      if (this.ws !== socket) {
        return;
      }
      this.ws = null;
      this.clearConnectTimer();
      this.clearHeartbeatTimer();
      this.subscribedTopics.clear();

      if (this.isIntentionallyClosed) {
        this.setState('disconnected');
        return;
      }

      // 4401 = unauthorized — don't attempt reconnection (token is invalid).
      if (event.code === 4401) {
        this.setState('disconnected');
        return;
      }

      this.scheduleReconnect();
    };

    // Bound the CONNECTING window: the heartbeat timer only arms on `open`,
    // so a half-open handshake would otherwise sit in 'reconnecting' forever
    // now that connect() no longer bypasses the retry cadence.
    this.startConnectTimer();
  }

  private scheduleReconnect(): void {
    if (this.isIntentionallyClosed) return;

    // Collapse duplicate schedules — back-to-back failure signals (e.g. a
    // socket close racing a heartbeat force-close) must not stack timers.
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    // Bounded backoff that never gives up. While attempts remain, the delay
    // is full-jitter exponential backoff capped at reconnectMaxDelayMs.
    // Once MAX_RECONNECT_ATTEMPTS is exhausted the client drops to a slow
    // jittered floor interval and keeps retrying — the socket recovers on
    // its own as soon as the backend/network does.
    const delay =
      this.reconnectAttempt < MAX_RECONNECT_ATTEMPTS
        ? computeBackoffDelay(
            this.reconnectAttempt,
            this.config.reconnectBaseDelayMs,
            this.config.reconnectMaxDelayMs,
          )
        : computeFloorDelay(RECONNECT_FLOOR_DELAY_MS);
    this.reconnectAttempt += 1;
    this.setState('reconnecting');

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.openSocket();
    }, delay);
  }

  private handleSocketError(error: unknown): void {
    // Schedule a reconnect after a socket creation failure.
    this.ws = null;
    if (this.isIntentionallyClosed) {
      this.setState('disconnected');
      return;
    }
    this.scheduleReconnect();
  }

  // ── Internal: message handling ───────────────────────────────────

  private handleMessage(rawData: WebSocketMessageEvent['data']): void {
    if (typeof rawData !== 'string') return;

    let envelope: RealtimeEnvelope;
    try {
      envelope = JSON.parse(rawData) as RealtimeEnvelope;
    } catch {
      return; // Malformed JSON — ignore.
    }

    // Track sequence number for gap detection.
    if (envelope.seq != null && envelope.seq > 0) {
      const prev = this.lastSeenSeq.get(envelope.topic) ?? 0;
      if (envelope.seq > prev) {
        this.lastSeenSeq.set(envelope.topic, envelope.seq);
        this.config.sequenceStorage?.set(envelope.topic, envelope.seq);
      }
    }

    // Handle system events.
    if (envelope.topic === 'system') {
      this.handleSystemEvent(envelope);
      return;
    }

    // Dispatch to topic listeners.
    const listeners = this.topicListeners.get(envelope.topic);
    if (listeners) {
      for (const handler of listeners) {
        try {
          handler(envelope);
        } catch {
          // Handler errors don't break the dispatch loop.
        }
      }
    }
  }

  private handleSystemEvent(envelope: RealtimeEnvelope): void {
    switch (envelope.type) {
      case 'connected': {
        // Server confirmed connection. Update subscribed topics from payload.
        const topics = (envelope.payload as { topics?: string[] }).topics;
        if (Array.isArray(topics)) {
          this.subscribedTopics = new Set(topics);
        }
        // The connect query is capped at MAX_TOPICS_PER_REQUEST — re-offer
        // the desired topics the server did not confirm (bound overflow, an
        // authorization decline, or a subscribe that landed while the socket
        // was still connecting) through the subscribe control path, batched
        // to the same bound, so a large desired set converges instead of
        // vanishing.
        const reoffered = this.reofferUnconfirmedTopics();
        // After (re)connection, check for gaps and request replay.
        if (this.config.enableGapReplay) {
          void this.checkAndReplayGaps(reoffered);
        }
        break;
      }
      case 'subscription_ack': {
        const payload = envelope.payload as {
          action: string;
          topics: string[];
          acceptedTopics: string[];
          rejectedTopics: string[];
        };
        if (payload.action === 'subscribe') {
          for (const t of payload.acceptedTopics) {
            this.subscribedTopics.add(t);
          }
        } else if (payload.action === 'unsubscribe') {
          for (const t of payload.topics) {
            this.subscribedTopics.delete(t);
          }
        }
        break;
      }
      case 'heartbeat':
        // Heartbeat received — connection is alive. Timer already reset.
        break;
      case 'warning':
        // Server sent a warning (e.g., malformed control message). Ignore.
        break;
    }
  }

  // ── Internal: gap detection & replay ─────────────────────────────

  /**
   * Re-offer desired topics the server did not confirm on connect — the
   * connect-query bound's overflow, an authorization decline, or a
   * subscribe that landed while the socket was still connecting. Batched
   * to the same per-request bound the backend enforces on control frames,
   * and answered by the existing subscription_ack channel
   * (acceptedTopics/rejectedTopics), so a legitimate large desired set
   * converges through the bounded frame grammar instead of vanishing.
   * Returns the re-offered topics so the reconnect gap check can extend
   * its coverage to them on this pass — their subscribe frames are in
   * flight, but /realtime/seq and /realtime/replay read per-topic server
   * state that does not depend on this socket's subscription.
   */
  private reofferUnconfirmedTopics(): string[] {
    const unconfirmed = Array.from(this.desiredTopics.keys()).filter(
      (topic) => topic !== 'system' && topic !== '*' && !this.subscribedTopics.has(topic),
    );
    for (let i = 0; i < unconfirmed.length; i += MAX_TOPICS_PER_REQUEST) {
      this.sendControl({
        action: 'subscribe',
        topics: unconfirmed.slice(i, i + MAX_TOPICS_PER_REQUEST),
      });
    }
    return unconfirmed;
  }

  /**
   * After reconnecting, check each subscribed topic for sequence gaps.
   * If the server's current sequence is ahead of our last-seen sequence,
   * request a replay of missed events. If the gap is too large (buffer
   * overflow), emit a `resnapshot` signal so the caller can refetch.
   *
   * `reofferedTopics` are the topics re-offered through subscribe frames
   * on this connection (see reofferUnconfirmedTopics): a gap on one of
   * them is still recoverable on this pass even though its subscription
   * has not been acked yet.
   */
  private async checkAndReplayGaps(reofferedTopics: readonly string[]): Promise<void> {
    const token = await this.config.getAccessToken();
    if (!token) return;

    const topicsToCheck = new Set([...this.subscribedTopics, ...reofferedTopics]);
    for (const topic of topicsToCheck) {
      if (topic === 'system' || topic === '*') continue;

      // Restore from persistent storage if available.
      const lastSeen =
        this.lastSeenSeq.get(topic) ??
        this.config.sequenceStorage?.get(topic) ??
        0;
      this.lastSeenSeq.set(topic, lastSeen);

      try {
        // Check current sequence on the server.
        const seqResult = await this.fetchSequenceCheck(topic, token);
        if (!seqResult.ok) continue;

        if (seqResult.seq <= lastSeen) continue; // No gap.

        // Gap detected — request replay.
        const replayResult = await this.fetchReplay(topic, lastSeen, token);
        if (!replayResult.ok) continue;

        if (!replayResult.canReplay) {
          // Gap too large — emit resnapshot signal.
          this.resnapshotListeners.forEach((handler) => {
            try {
              handler(topic);
            } catch {
              // Ignore handler errors.
            }
          });
          // Update last-seen to current so we don't re-emit on next check.
          this.lastSeenSeq.set(topic, replayResult.currentSeq);
          this.config.sequenceStorage?.set(topic, replayResult.currentSeq);
          continue;
        }

        // Dispatch replayed events to listeners.
        for (const event of replayResult.events) {
          if (event.seq != null && event.seq > lastSeen) {
            this.lastSeenSeq.set(topic, event.seq);
            this.config.sequenceStorage?.set(topic, event.seq);
          }
          const listeners = this.topicListeners.get(topic);
          if (listeners) {
            for (const handler of listeners) {
              try {
                handler(event);
              } catch {
                // Ignore handler errors.
              }
            }
          }
        }
      } catch {
        // Network error during gap check — non-fatal, events will resume.
      }
    }
  }

  private fetchRealtimeEndpoint<T>(
    url: string,
    token: string,
    notOk: () => T,
  ): Promise<T> {
    // AbortController-backed timeout matching the apiClient transport
    // pattern — the signal stays armed through the body read so a stalled
    // response can't leave the gap check pending forever. AbortSignal.timeout
    // is not guaranteed on Hermes, hence the explicit controller.
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), GAP_CHECK_TIMEOUT_MS);
    return (async () => {
      try {
        const response = await fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!response.ok) {
          return notOk();
        }
        return (await response.json()) as T;
      } finally {
        clearTimeout(timeoutId);
      }
    })();
  }

  private fetchSequenceCheck(
    topic: string,
    token: string,
  ): Promise<SequenceCheckResult> {
    const url = `${this.config.apiUrl}/realtime/seq?topic=${encodeURIComponent(topic)}`;
    return this.fetchRealtimeEndpoint<SequenceCheckResult>(url, token, () => ({
      ok: false,
      topic,
      seq: 0,
    }));
  }

  private fetchReplay(
    topic: string,
    fromSeq: SequenceNumber,
    token: string,
  ): Promise<ReplayResult> {
    const url =
      `${this.config.apiUrl}/realtime/replay` +
      `?topic=${encodeURIComponent(topic)}&fromSeq=${fromSeq}`;
    return this.fetchRealtimeEndpoint<ReplayResult>(url, token, () => ({
      ok: false,
      topic,
      canReplay: false,
      currentSeq: 0,
      events: [],
    }));
  }

  // ── Internal: control messages ───────────────────────────────────

  private sendControl(message: RealtimeControlMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(message));
    } catch {
      // Socket may have closed between the readyState check and the send.
    }
  }

  // ── Internal: heartbeat ──────────────────────────────────────────

  private startHeartbeatTimer(): void {
    this.clearHeartbeatTimer();
    this.heartbeatTimer = setTimeout(() => {
      // No message received within the heartbeat window — connection is
      // likely half-open. Force-close to trigger reconnection.
      this.forceClose();
    }, this.config.heartbeatTimeoutMs);
  }

  private resetHeartbeatTimer(): void {
    if (this.heartbeatTimer) {
      this.startHeartbeatTimer();
    }
  }

  private clearHeartbeatTimer(): void {
    if (this.heartbeatTimer) {
      clearTimeout(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private forceClose(reason: 'heartbeat_timeout' | 'connect_timeout' = 'heartbeat_timeout'): void {
    // Detach before close: a synchronously-dispatched onclose must see the
    // socket as already dropped so it doesn't schedule a second reconnect.
    const socket = this.ws;
    this.ws = null;
    if (socket) {
      try {
        socket.close(4000, reason);
      } catch {
        // Ignore.
      }
    }
    this.clearConnectTimer();
    this.clearHeartbeatTimer();
    this.subscribedTopics.clear();
    this.scheduleReconnect();
  }

  // ── Internal: connect-attempt timeout ─────────────────────────────

  private startConnectTimer(): void {
    this.clearConnectTimer();
    this.connectTimer = setTimeout(() => {
      this.connectTimer = null;
      // The socket never reached OPEN — a half-open TCP/WS handshake. Drop
      // it so the bounded backoff schedule retries; the heartbeat timer
      // only arms on `open`, so this is the only guard for the CONNECTING
      // window.
      this.forceClose('connect_timeout');
    }, CONNECT_TIMEOUT_MS);
  }

  private clearConnectTimer(): void {
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  // ── Internal: state & timers ─────────────────────────────────────

  private setState(next: RealtimeConnectionState): void {
    if (this.state === next) return;
    this.state = next;
    for (const handler of this.stateListeners) {
      try {
        handler(next);
      } catch {
        // Ignore handler errors.
      }
    }
  }

  private clearTimers(): void {
    this.clearHeartbeatTimer();
    this.clearConnectTimer();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  // ── Internal: restore persisted sequences ────────────────────────

  /**
   * Restore last-seen sequence numbers from persistent storage.
   * Called by the provider on app launch, before connect().
   */
  restoreSequences(topics: string[]): void {
    if (!this.config.sequenceStorage) return;
    for (const topic of topics) {
      const seq = this.config.sequenceStorage.get(topic);
      if (seq != null && seq > 0) {
        this.lastSeenSeq.set(topic, seq);
      }
    }
  }
}
