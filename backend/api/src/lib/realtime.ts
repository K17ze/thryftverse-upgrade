import { randomUUID } from 'node:crypto';
import type { FastifyReply } from 'fastify';
import type { Redis } from 'ioredis';
import { logger } from './logger.js';
import { getNextSequence, getSequence } from './realtimeSequence.js';

export interface RealtimeEnvelope {
  id: string;
  topic: string;
  type: string;
  payload: Record<string, unknown>;
  timestamp: string;
  /** R01: per-topic monotonically increasing sequence number.
   * Clients track the last seen sequence per topic and can request
   * resync from that point after a reconnection. Zero means the
   * sequence was not set (legacy event). */
  seq?: number;
  /** R01: schema version of the event payload. Clients use this to
   * determine whether they can parse the payload. Unknown versions
   * should be ignored gracefully. */
  v?: number;
}

type RealtimeTransport = 'ws' | 'sse';

/** R01: the chat-family event payload schema version. Every chat publish
 *  site stamps its envelope through `publishChatRealtimeEvent` so the value
 *  lives here once — the same contract the auction publishers express with
 *  their inline `version: 1`, centralised because the chat family has 40+
 *  publish sites across routes and lib helpers and a per-site literal would
 *  drift the moment one is forgotten. */
export const CHAT_EVENT_SCHEMA_VERSION = 1;

/** Input accepted by `publishRealtimeEvent` — extracted so the chat wrapper
 *  can name it without restating the shape. */
export type RealtimePublishInput = {
  topic: string;
  type: string;
  payload: Record<string, unknown>;
  userId?: string;
  /** Topic subscribers that must not receive this event. Used by
   *  graduated moderation so restricted parties never observe read
   *  receipts or typing indicators from the user who restricted them. */
  excludeUserIds?: string[];
  /** R01: When true (default), attaches a per-topic sequence number. */
  seq?: boolean;
  /** R01: Event payload schema version. Clients use this for
   *  forward-compatible parsing. */
  version?: number;
};

interface RealtimeClient {
  id: string;
  userId?: string;
  transport: RealtimeTransport;
  topics: Set<string>;
  send: (event: RealtimeEnvelope) => void;
  /** Optional code/reason ride through to the transport (the control-frame
   *  budget closes with 4429 so the drop is diagnosable client-side). */
  close: (code?: number, reason?: string) => void;
}

interface WsLike {
  readyState: number;
  send: (data: string) => void;
  /** The underlying socket (ws / @fastify/websocket) accepts an optional
   *  close code + reason — the control-frame budget uses them so a dropped
   *  socket is diagnosable from the client side. */
  close: (code?: number, reason?: string) => void;
  on: (event: 'close' | 'message', listener: (payload: unknown) => void) => void;
}

interface RealtimeBusMessage {
  sourceInstanceId: string;
  event: RealtimeEnvelope;
  userId?: string;
  /** User IDs that must not receive this event even when they are
   * subscribed to the topic (e.g. restricted parties in a DM). */
  excludeUserIds?: string[];
}

const REALTIME_PUBSUB_PREFIX = 'realtime:pubsub:';
const REALTIME_PUBSUB_PATTERN = `${REALTIME_PUBSUB_PREFIX}*`;
/** Control-frame budget per socket — see the rationale at the frame counter
 *  in `registerWsClient`. A socket exceeding either bound is closed, not
 *  throttled, so the per-frame authorization-query amplification stops. */
const CONTROL_FRAME_WINDOW_MS = 10_000;
const MAX_CONTROL_FRAMES_PER_WINDOW = 30;

/** One client→server topic request — a connect query string or a control
 *  frame — carries at most this many topics. Both paths pay one awaited
 *  authorization check per topic, so a single bound covers both: the
 *  control-frame budget (30 frames/10s, above) bounds the in-socket rate,
 *  and the connect routes apply the same bound to `?topics=` BEFORE their
 *  authorization loop (routes/realtime.ts) — the connect analog of the
 *  per-frame cap, so an unbounded topic string can no longer buy an
 *  unbounded awaited authorization loop per connection. 50 is the repo's
 *  established per-request topic bound; the app's own client batches every
 *  newly desired topic into one subscribe frame per screen transition and
 *  caps its connect query at the same number, so legitimate traffic never
 *  rides the bound — it re-offers the remainder through the frame grammar. */
export const MAX_REALTIME_TOPICS_PER_REQUEST = 50;
const instanceId = randomUUID();
const clients = new Map<string, RealtimeClient>();
let heartbeatTimer: NodeJS.Timeout | null = null;
let realtimePublisher: Redis | null = null;
let realtimeSubscriber: Redis | null = null;

const topicRefCount = new Map<string, number>();
let wildcardSubscriberCount = 0;
let wildcardSubscribed = false;

function runtimeId(prefix: string): string {
  return `${prefix}_${randomUUID()}`;
}

function normalizeTopic(topic: string): string {
  return topic.trim().toLowerCase();
}

function pubsubChannelForTopic(topic: string): string {
  return `${REALTIME_PUBSUB_PREFIX}${topic}`;
}

function topicFromPubsubChannel(channel: string): string | null {
  if (!channel.startsWith(REALTIME_PUBSUB_PREFIX)) {
    return null;
  }
  return channel.slice(REALTIME_PUBSUB_PREFIX.length);
}

function addTopicSubscription(topic: string): void {
  if (topic === '*') {
    wildcardSubscriberCount += 1;
    ensureWildcardSubscribed();
    return;
  }
  const current = topicRefCount.get(topic) ?? 0;
  topicRefCount.set(topic, current + 1);
  if (current === 0 && !wildcardSubscribed && realtimeSubscriber) {
    void realtimeSubscriber.subscribe(pubsubChannelForTopic(topic)).catch((error) => {
      logger.warn({ err: error.message, topic }, '[realtime] failed to subscribe to topic channel');
    });
  }
}

function removeTopicSubscription(topic: string): void {
  if (topic === '*') {
    wildcardSubscriberCount = Math.max(0, wildcardSubscriberCount - 1);
    if (wildcardSubscriberCount === 0) {
      ensureWildcardUnsubscribed();
    }
    return;
  }
  const current = topicRefCount.get(topic) ?? 0;
  if (current <= 1) {
    topicRefCount.delete(topic);
    if (!wildcardSubscribed && realtimeSubscriber) {
      void realtimeSubscriber.unsubscribe(pubsubChannelForTopic(topic)).catch((error) => {
        logger.warn({ err: error.message, topic }, '[realtime] failed to unsubscribe from topic channel');
      });
    }
  } else {
    topicRefCount.set(topic, current - 1);
  }
}

function ensureWildcardSubscribed(): void {
  if (wildcardSubscribed || !realtimeSubscriber) {
    return;
  }
  wildcardSubscribed = true;
  void realtimeSubscriber.psubscribe(REALTIME_PUBSUB_PATTERN).catch((error) => {
    logger.warn({ err: error.message }, '[realtime] failed to psubscribe to topic pattern');
    wildcardSubscribed = false;
  });
}

function ensureWildcardUnsubscribed(): void {
  if (!wildcardSubscribed || !realtimeSubscriber) {
    return;
  }
  wildcardSubscribed = false;
  void realtimeSubscriber.punsubscribe(REALTIME_PUBSUB_PATTERN).catch((error) => {
    logger.warn({ err: error.message }, '[realtime] failed to punsubscribe from topic pattern');
    wildcardSubscribed = true;
  });
}

export function parseRealtimeTopics(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((entry) => (typeof entry === 'string' ? normalizeTopic(entry) : ''))
      .filter((entry) => entry.length > 0);
  }

  if (typeof raw !== 'string') {
    return [];
  }

  return raw
    .split(',')
    .map((entry) => normalizeTopic(entry))
    .filter((entry) => entry.length > 0);
}

function clientCanReceive(
  client: RealtimeClient,
  topic: string,
  userId?: string,
  excludeUserIds?: ReadonlySet<string>,
): boolean {
  if (!(client.topics.has('*') || client.topics.has(topic))) {
    return false;
  }

  if (userId) {
    return client.userId === userId;
  }

  if (excludeUserIds && client.userId && excludeUserIds.has(client.userId)) {
    return false;
  }

  return true;
}

function deliverLocalEvent(
  event: RealtimeEnvelope,
  userId?: string,
  excludeUserIds?: ReadonlySet<string>,
): number {
  let delivered = 0;
  for (const client of clients.values()) {
    if (!clientCanReceive(client, event.topic, userId, excludeUserIds)) {
      continue;
    }

    try {
      client.send(event);
      delivered += 1;
    } catch {
      client.close();
    }
  }

  // Membership revocation: when a member-removal/leave event is delivered,
  // the affected user's connections must drop the conversation topic —
  // subscription auth is only checked at subscribe time, so without this a
  // removed member's socket keeps streaming the conversation indefinitely.
  // Applying it here (rather than in the route) means every instance that
  // receives the event over the bus revokes its own local clients.
  const revokedUserId =
    event.type === 'chat.member.removed'
      ? (typeof event.payload.memberUserId === 'string' ? event.payload.memberUserId : null)
      : event.type === 'chat.member.left'
        ? (typeof event.payload.actorUserId === 'string' ? event.payload.actorUserId : null)
        : null;
  if (revokedUserId) {
    for (const client of clients.values()) {
      if (client.userId === revokedUserId && client.topics.delete(event.topic)) {
        removeTopicSubscription(event.topic);
      }
    }
  }

  return delivered;
}

function decodeBusMessage(raw: string): RealtimeBusMessage | null {
  try {
    const decoded = JSON.parse(raw) as Partial<RealtimeBusMessage>;
    if (
      !decoded
      || typeof decoded.sourceInstanceId !== 'string'
      || !decoded.event
      || typeof decoded.event.id !== 'string'
      || typeof decoded.event.topic !== 'string'
      || typeof decoded.event.type !== 'string'
      || !decoded.event.payload
      || typeof decoded.event.payload !== 'object'
      || Array.isArray(decoded.event.payload)
      || typeof decoded.event.timestamp !== 'string'
      || (decoded.userId !== undefined && typeof decoded.userId !== 'string')
      || (decoded.excludeUserIds !== undefined
        && (!Array.isArray(decoded.excludeUserIds)
          || decoded.excludeUserIds.some((id) => typeof id !== 'string')))
    ) {
      return null;
    }

    return decoded as RealtimeBusMessage;
  } catch {
    return null;
  }
}

export async function startRealtimeBridge(publisher: Redis): Promise<void> {
  if (realtimeSubscriber) {
    return;
  }

  realtimePublisher = publisher;
  const subscriber = publisher.duplicate();

  subscriber.on('message', (channel, raw) => {
    const topic = topicFromPubsubChannel(channel);
    if (!topic) {
      return;
    }

    const message = decodeBusMessage(raw);
    if (!message || message.sourceInstanceId === instanceId) {
      return;
    }

    deliverLocalEvent(
      message.event,
      message.userId,
      message.excludeUserIds ? new Set(message.excludeUserIds) : undefined,
    );
  });

  subscriber.on('pmessage', (_pattern, channel, raw) => {
    const topic = topicFromPubsubChannel(channel);
    if (!topic) {
      return;
    }

    const message = decodeBusMessage(raw);
    if (!message || message.sourceInstanceId === instanceId) {
      return;
    }

    deliverLocalEvent(
      message.event,
      message.userId,
      message.excludeUserIds ? new Set(message.excludeUserIds) : undefined,
    );
  });

  subscriber.on('error', (error) => {
    logger.error({ err: error }, '[realtime] Redis subscriber error');
  });

  realtimeSubscriber = subscriber;
}

function removeClient(clientId: string): void {
  const client = clients.get(clientId);
  if (client) {
    for (const topic of client.topics) {
      removeTopicSubscription(topic);
    }
  }

  clients.delete(clientId);

  if (clients.size === 0 && heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

function ensureHeartbeat(): void {
  if (heartbeatTimer) {
    return;
  }

  heartbeatTimer = setInterval(() => {
    const heartbeat: RealtimeEnvelope = {
      id: runtimeId('rt_heartbeat'),
      topic: 'system',
      type: 'heartbeat',
      payload: {},
      timestamp: new Date().toISOString(),
    };

    for (const client of clients.values()) {
      try {
        client.send(heartbeat);
      } catch {
        client.close();
      }
    }
  }, 25_000);
}

function formatSseEvent(event: RealtimeEnvelope): string {
  return `id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

// R07: Per-topic ring buffer of recent events for replay on gap.
// Stores the last MAX_EVENTS_PER_TOPIC events so clients that detect
// a sequence gap can replay missed events without a full resnapshot.
//
// Deliberately PER-INSTANCE, not cross-instance via Redis: events are
// buffered where they are published, and mirroring the hottest realtime
// path (every chat message) into a Redis stream per topic would add a
// write to every publish to serve a rare recovery. The designed
// degradation is already end-to-end: a client whose gap exceeds this
// buffer (or whose socket was rerouted to an instance that never saw the
// events) gets `canReplay: false` from /realtime/replay and the client
// emits its resnapshot signal to refetch canonical state — locked by the
// frontend realtimeClientReconnect suite. A configurable ring size would
// not change that path: any reroute loses whatever the NEW instance has
// not buffered regardless of size, and no measurement motivates a knob.
const MAX_EVENTS_PER_TOPIC = 200;
const topicEventBuffer = new Map<string, RealtimeEnvelope[]>();

/** R01: Get the current sequence for a topic (for resync requests). */
export async function getTopicSequence(topic: string): Promise<number> {
  return getSequence(normalizeTopic(topic));
}

/** R07: Replay events from a given sequence number. Returns events
 * with seq > fromSeq, up to a maximum of MAX_EVENTS_PER_TOPIC.
 * If fromSeq is 0, returns all buffered events. If the gap exceeds
 * the buffer size, the client should do a full resnapshot instead. */
export function replayEventsFromSequence(topic: string, fromSeq: number): RealtimeEnvelope[] {
  const normalized = normalizeTopic(topic);
  const buffer = topicEventBuffer.get(normalized);
  if (!buffer || buffer.length === 0) return [];
  return buffer.filter((e) => (e.seq ?? 0) > fromSeq);
}

/** R07: Check whether a replay can fill the gap. Returns false when
 * the gap exceeds the buffer size, signaling the client to resnapshot. */
export function canReplayGap(topic: string, fromSeq: number): boolean {
  const normalized = normalizeTopic(topic);
  const buffer = topicEventBuffer.get(normalized);
  if (!buffer || buffer.length === 0) return false;
  const oldest = buffer[0]?.seq ?? 0;
  return fromSeq >= oldest - 1;
}

function bufferEvent(envelope: RealtimeEnvelope): void {
  if (envelope.seq == null) return;
  let buffer = topicEventBuffer.get(envelope.topic);
  if (!buffer) {
    buffer = [];
    topicEventBuffer.set(envelope.topic, buffer);
  }
  buffer.push(envelope);
  if (buffer.length > MAX_EVENTS_PER_TOPIC) {
    buffer.shift();
  }
}

async function createEnvelope(topic: string, type: string, payload: Record<string, unknown>, options?: { seq?: boolean; version?: number }): Promise<RealtimeEnvelope> {
  const normalized = normalizeTopic(topic);
  const envelope: RealtimeEnvelope = {
    id: runtimeId('rt_event'),
    topic: normalized,
    type,
    payload,
    timestamp: new Date().toISOString(),
  };
  // R01: Attach sequence and version when requested.
  if (options?.seq !== false) {
    envelope.seq = await getNextSequence(normalized);
  }
  if (options?.version != null) {
    envelope.v = options.version;
  }
  return envelope;
}

export async function registerWsClient(input: {
  socket: WsLike;
  topics: string[];
  userId?: string;
  /** Connect-time topics the per-request bound rejected (overflow past
   *  MAX_REALTIME_TOPICS_PER_REQUEST, enforced by the connect route before
   *  its authorization loop). Reported on the connected envelope so the
   *  client is told exactly what was not accepted — the same channel the
   *  subscribe ack uses — and its reconcile path can re-offer them through
   *  the separately bounded subscribe-frame grammar. */
  rejectedTopics?: string[];
  authorizeTopic?: (topic: string, userId?: string) => boolean | Promise<boolean>;
}): Promise<string> {
  const clientId = runtimeId('rt_ws');
  const topicSet = new Set(input.topics.length > 0 ? input.topics.map(normalizeTopic) : ['*']);

  for (const topic of topicSet) {
    addTopicSubscription(topic);
  }

  const client: RealtimeClient = {
    id: clientId,
    userId: input.userId,
    transport: 'ws',
    topics: topicSet,
    send: (event) => {
      if (input.socket.readyState !== 1) {
        throw new Error('socket_not_open');
      }

      input.socket.send(JSON.stringify(event));
    },
    close: (code?: number, reason?: string) => {
      try {
        input.socket.close(code, reason);
      } catch {
        // Ignore close races.
      }
      removeClient(clientId);
    },
  };

  input.socket.on('close', () => {
    removeClient(clientId);
  });

  // Control-frame budget. The socket protocol has exactly one client →
  // server message kind — subscribe/unsubscribe control frames — and every
  // subscribed topic triggers an authorization DB query, so an unbounded
  // frame rate is unbounded query amplification per socket. The HTTP-layer
  // rate limiter (@fastify rate-limit + the Lua user hook in index.ts)
  // cannot see these frames: they arrive on an already-upgraded WebSocket
  // and never pass through a Fastify request hook. This is a small
  // in-handler counter instead.
  //
  // Threshold choice: the app's own client batches every newly desired topic
  // into ONE subscribe frame per screen transition and holds the thread's
  // topics for the visit — even rapid thread switching stays under 1 frame
  // per second. 30 frames per 10s window is 30× that headroom; a socket
  // crossing it is a loop or an attack, and it is closed (4429) rather than
  // throttled so the amplification stops instead of settling at the cap.
  // The client's bounded reconnect backoff re-establishes it legitimately.
  // Topics per frame are capped too (the shared
  // MAX_REALTIME_TOPICS_PER_REQUEST bound — the connect query carries the
  // same limit, enforced in routes/realtime.ts): one frame carrying
  // thousands of topics would run thousands of authorization queries in a
  // single "legal" frame. Overflow topics ride the existing rejectedTopics
  // ack channel — the client is told exactly what was not accepted.
  let controlFrameCount = 0;
  let controlWindowStart = Date.now();

  input.socket.on('message', async (raw: unknown) => {
    try {
      const messageBody =
        typeof raw === 'string'
          ? raw
          : raw instanceof Buffer
            ? raw.toString('utf8')
            : String(raw ?? '');

      // Every inbound frame is counted, including malformed ones — the
      // budget is about socket behavior, not message validity.
      const now = Date.now();
      if (now - controlWindowStart >= CONTROL_FRAME_WINDOW_MS) {
        controlWindowStart = now;
        controlFrameCount = 0;
      }
      controlFrameCount += 1;
      if (controlFrameCount > MAX_CONTROL_FRAMES_PER_WINDOW) {
        logger.warn(
          { clientId, userId: input.userId, frames: controlFrameCount },
          '[realtime] control-frame rate exceeded — closing socket',
        );
        // 4429 (private range): rate-limited. Not 4401 — the client's
        // reconnect backoff re-establishes the socket legitimately.
        client.close(4429, 'control_rate_exceeded');
        return;
      }

      const decoded = JSON.parse(messageBody) as {
        action?: unknown;
        topic?: unknown;
        topics?: unknown;
      };

      const action = typeof decoded.action === 'string' ? decoded.action : '';
      const topicInput = decoded.topics ?? decoded.topic;
      const parsedTopics = parseRealtimeTopics(topicInput);
      const nextTopics =
        parsedTopics.length > MAX_REALTIME_TOPICS_PER_REQUEST
          ? parsedTopics.slice(0, MAX_REALTIME_TOPICS_PER_REQUEST)
          : parsedTopics;
      const overflowTopics =
        parsedTopics.length > MAX_REALTIME_TOPICS_PER_REQUEST
          ? parsedTopics.slice(MAX_REALTIME_TOPICS_PER_REQUEST)
          : [];
      const acceptedTopics: string[] = [];
      const rejectedTopics: string[] = [...overflowTopics];

      if (action === 'subscribe') {
        for (const topic of nextTopics) {
          const authorized = input.authorizeTopic
            ? await input.authorizeTopic(topic, input.userId)
            : false;
          if (authorized) {
            client.topics.add(topic);
            addTopicSubscription(topic);
            acceptedTopics.push(topic);
          } else {
            rejectedTopics.push(topic);
          }
        }
      }

      if (action === 'unsubscribe') {
        for (const topic of nextTopics) {
          if (client.topics.has(topic)) {
            client.topics.delete(topic);
            removeTopicSubscription(topic);
          }
          acceptedTopics.push(topic);
        }
      }

      if (action === 'subscribe' || action === 'unsubscribe') {
        const ack = await createEnvelope('system', 'subscription_ack', {
          action,
          topics: Array.from(client.topics.values()),
          acceptedTopics,
          rejectedTopics,
        }, { seq: false });
        client.send(ack);
      }
    } catch {
      const warning = await createEnvelope('system', 'warning', {
        message: 'Malformed realtime control message',
      }, { seq: false });
      client.send(warning);
    }
  });

  clients.set(clientId, client);
  ensureHeartbeat();

  const connected = await createEnvelope('system', 'connected', {
    transport: 'ws',
    topics: Array.from(topicSet.values()),
    // Always present, like the subscribe ack's channel: an empty array is
    // the honest "everything requested was accepted".
    rejectedTopics: input.rejectedTopics ?? [],
  }, { seq: false });
  client.send(connected);

  return clientId;
}

export async function registerSseClient(input: {
  reply: FastifyReply;
  topics: string[];
  userId?: string;
  /** See registerWsClient — the connect-time bound's overflow, reported on
   *  the connected envelope so the transport pair stays one grammar. */
  rejectedTopics?: string[];
}): Promise<string> {
  const clientId = runtimeId('rt_sse');
  const topicSet = new Set(input.topics.length > 0 ? input.topics.map(normalizeTopic) : ['*']);

  for (const topic of topicSet) {
    addTopicSubscription(topic);
  }

  input.reply.raw.setHeader('Content-Type', 'text/event-stream');
  input.reply.raw.setHeader('Cache-Control', 'no-cache, no-transform');
  input.reply.raw.setHeader('Connection', 'keep-alive');
  input.reply.raw.setHeader('X-Accel-Buffering', 'no');
  input.reply.hijack();

  const client: RealtimeClient = {
    id: clientId,
    userId: input.userId,
    transport: 'sse',
    topics: topicSet,
    send: (event) => {
      input.reply.raw.write(formatSseEvent(event));
    },
    close: () => {
      removeClient(clientId);
      if (!input.reply.raw.writableEnded) {
        input.reply.raw.end();
      }
    },
  };

  input.reply.raw.on('close', () => {
    removeClient(clientId);
  });

  clients.set(clientId, client);
  ensureHeartbeat();

  const connected = await createEnvelope('system', 'connected', {
    transport: 'sse',
    topics: Array.from(topicSet.values()),
    rejectedTopics: input.rejectedTopics ?? [],
  }, { seq: false });
  client.send(connected);

  return clientId;
}

export async function publishRealtimeEvent(input: RealtimePublishInput): Promise<number> {
  const topic = normalizeTopic(input.topic);
  const event = await createEnvelope(topic, input.type, input.payload, {
    seq: input.seq,
    version: input.version,
  });
  const excludeUserIds = input.excludeUserIds?.length
    ? new Set(input.excludeUserIds)
    : undefined;
  const delivered = deliverLocalEvent(event, input.userId, excludeUserIds);

  // R07: Buffer the event for replay on gap.
  bufferEvent(event);

  if (realtimePublisher) {
    const message: RealtimeBusMessage = {
      sourceInstanceId: instanceId,
      event,
      userId: input.userId,
      excludeUserIds: input.excludeUserIds,
    };

    void realtimePublisher.publish(pubsubChannelForTopic(topic), JSON.stringify(message)).catch((error) => {
      logger.error({ err: error }, '[realtime] Redis publish failed');
    });
  }

  return delivered;
}

/**
 * The chat-family publisher. Identical to `publishRealtimeEvent` except the
 * payload schema version is stamped from `CHAT_EVENT_SCHEMA_VERSION` —
 * chat publishers cannot forget it, and the version value has one home.
 * `version` is deliberately not accepted here: a chat site that needs a
 * different version is stating a schema change and must go through a
 * reviewed edit here, not a per-site literal.
 */
export async function publishChatRealtimeEvent(
  input: Omit<RealtimePublishInput, 'version'>,
): Promise<number> {
  return publishRealtimeEvent({
    ...input,
    version: CHAT_EVENT_SCHEMA_VERSION,
  });
}

export async function closeRealtimeConnections(): Promise<void> {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }

  for (const client of clients.values()) {
    try {
      client.close();
    } catch {
      // Ignore close races.
    }
  }

  clients.clear();
  topicRefCount.clear();
  wildcardSubscriberCount = 0;
  wildcardSubscribed = false;

  const subscriber = realtimeSubscriber;
  realtimeSubscriber = null;
  realtimePublisher = null;

  if (subscriber) {
    try {
      await subscriber.unsubscribe();
      await subscriber.punsubscribe(REALTIME_PUBSUB_PATTERN);
    } finally {
      await subscriber.quit();
    }
  }
}
