import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

import { RealtimeClient } from '../platform/realtime/RealtimeClient';

/**
 * RealtimeClient reconnect state machine — the resilience substrate the
 * audit (P2-2/P2-3/P3-1) found untested:
 *   - exponential backoff progression and reset on successful open
 *   - never-give-up: after MAX_RECONNECT_ATTEMPTS the client drops to a
 *     slow jittered floor interval instead of parking in 'disconnected'
 *   - connect() must not bypass an in-flight backoff schedule
 *   - a socket stuck in CONNECTING is dropped by the connect timeout
 *   - gap-check/replay fetches abort on timeout instead of hanging forever
 *
 * Math.random is pinned to 1 so backoff delays are deterministic maxima:
 *   backoff(attempt) = min(100 * 2^attempt, 1000)
 *   floor            = 60_000 * (0.5 + 0.5 * 1) = 60_000
 */

class MockWebSocket {
  static OPEN = 1;
  static instances: MockWebSocket[] = [];
  readyState = MockWebSocket.OPEN;
  sent: string[] = [];
  closedWith: Array<{ code?: number; reason?: string }> = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((event: { code: number; reason?: string }) => void) | null = null;
  constructor(public url: string, public protocols?: unknown) {
    MockWebSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close(code?: number, reason?: string) {
    this.readyState = 3;
    this.closedWith.push({ code, reason });
    // Intentionally does NOT fire onclose — tests dispatch close events
    // explicitly so socket lifecycle stays deterministic.
  }
}

const BASE_DELAY = 100;
const MAX_DELAY = 1_000;
const FLOOR_DELAY = 60_000;
const CONNECT_TIMEOUT = 30_000;
const GAP_CHECK_TIMEOUT = 10_000;

function backoffDelay(attempt: number): number {
  // Mirrors computeBackoffDelay with Math.random() === 1.
  return Math.min(BASE_DELAY * Math.pow(2, attempt), MAX_DELAY);
}

function makeClient(config: Record<string, unknown> = {}) {
  return new RealtimeClient({
    apiUrl: 'http://localhost:3000',
    getAccessToken: async () => 'token',
    heartbeatTimeoutMs: 60_000,
    reconnectBaseDelayMs: BASE_DELAY,
    reconnectMaxDelayMs: MAX_DELAY,
    ...config,
  });
}

async function flushMicrotasks(rounds = 20) {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
}

/** The server's `connected` envelope — the topics it confirmed. */
function serverConnectedMessage(topics: string[]): string {
  return JSON.stringify({
    id: 'sys-1',
    topic: 'system',
    type: 'connected',
    payload: { topics },
    timestamp: new Date(0).toISOString(),
  });
}

/** Control frames the client has sent on a socket, parsed. */
function sentControlFrames(socket: MockWebSocket): Array<{ action?: string; topics?: string[] }> {
  return socket.sent
    .map((raw) => JSON.parse(raw) as { action?: string; topics?: string[] });
}

describe('RealtimeClient reconnect', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(1);
    MockWebSocket.instances = [];
    vi.stubGlobal('WebSocket', MockWebSocket);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('backs off exponentially between attempts and resets after a successful open', async () => {
    const client = makeClient({ enableGapReplay: false });
    const states: string[] = [];
    client.onStateChange((s) => states.push(s));

    await client.connect();
    const s0 = MockWebSocket.instances[0];
    s0.onopen?.();
    expect(client.getState()).toBe('connected');

    // Attempt 0 → 100ms.
    s0.onclose?.({ code: 1006 });
    expect(client.getState()).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(backoffDelay(0) - 1);
    expect(MockWebSocket.instances).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(MockWebSocket.instances).toHaveLength(2);

    // Attempt 1 → 200ms (the in-flight socket from attempt 0's schedule).
    const s1 = MockWebSocket.instances[1];
    s1.onclose?.({ code: 1006 });
    await vi.advanceTimersByTimeAsync(backoffDelay(1) - 1);
    expect(MockWebSocket.instances).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(MockWebSocket.instances).toHaveLength(3);

    // Socket opens → attempt counter resets.
    const s2 = MockWebSocket.instances[2];
    s2.onopen?.();
    expect(client.getState()).toBe('connected');

    s2.onclose?.({ code: 1006 });
    await vi.advanceTimersByTimeAsync(backoffDelay(0) - 1);
    expect(MockWebSocket.instances).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(MockWebSocket.instances).toHaveLength(4);

    client.disconnect();
  });

  it('never gives up — drops to the floor interval after MAX_RECONNECT_ATTEMPTS', async () => {
    const client = makeClient({ enableGapReplay: false });
    const states: string[] = [];
    client.onStateChange((s) => states.push(s));

    await client.connect();
    let last = MockWebSocket.instances[0];
    last.onopen?.();

    // Exhaust the exponential phase: 50 scheduled reconnects consume
    // attempts 0..49.
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const before = MockWebSocket.instances.length;
      last.onclose?.({ code: 1006 });
      await vi.advanceTimersByTimeAsync(backoffDelay(attempt));
      expect(MockWebSocket.instances).toHaveLength(before + 1);
      last = MockWebSocket.instances[MockWebSocket.instances.length - 1];
    }

    // Attempt 50 → floor interval. The client must stay 'reconnecting',
    // never park in 'disconnected' waiting for an external poll.
    const before = MockWebSocket.instances.length;
    last.onclose?.({ code: 1006 });
    expect(client.getState()).toBe('reconnecting');

    await vi.advanceTimersByTimeAsync(FLOOR_DELAY - 1);
    expect(MockWebSocket.instances).toHaveLength(before);
    await vi.advanceTimersByTimeAsync(1);
    expect(MockWebSocket.instances).toHaveLength(before + 1);
    expect(client.getState()).toBe('reconnecting');

    // And it keeps retrying — the floor is a cadence, not a one-shot.
    last = MockWebSocket.instances[MockWebSocket.instances.length - 1];
    last.onclose?.({ code: 1006 });
    await vi.advanceTimersByTimeAsync(FLOOR_DELAY);
    expect(MockWebSocket.instances).toHaveLength(before + 2);

    expect(states).not.toContain('disconnected');
    client.disconnect();
  });

  it('ignores connect() while a reconnect is already scheduled', async () => {
    const client = makeClient({ enableGapReplay: false });
    await client.connect();
    const s0 = MockWebSocket.instances[0];
    s0.onopen?.();
    s0.onclose?.({ code: 1006 }); // schedules attempt-0 retry in 100ms
    expect(client.getState()).toBe('reconnecting');

    // The provider's auth poll calls connect() — it must not bypass the
    // scheduled backoff with an immediate extra socket.
    await client.connect();
    await vi.advanceTimersByTimeAsync(50);
    expect(MockWebSocket.instances).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(50);
    expect(MockWebSocket.instances).toHaveLength(2);
    client.disconnect();
  });

  it('still honours an explicit connect() from disconnected (e.g. new token after 4401)', async () => {
    const client = makeClient({ enableGapReplay: false });
    await client.connect();
    const s0 = MockWebSocket.instances[0];
    s0.onopen?.();
    s0.onclose?.({ code: 4401 }); // unauthorized — intentional stop
    expect(client.getState()).toBe('disconnected');

    await vi.advanceTimersByTimeAsync(120_000);
    expect(MockWebSocket.instances).toHaveLength(1);

    // A fresh connect() (auth poll saw a new session) re-opens immediately.
    await client.connect();
    expect(MockWebSocket.instances).toHaveLength(2);
    client.disconnect();
  });

  it('drops a socket stuck in CONNECTING after the connect timeout', async () => {
    const client = makeClient({ enableGapReplay: false });
    await client.connect();
    const s0 = MockWebSocket.instances[0];
    expect(client.getState()).toBe('connecting');

    // Never opens, never closes — half-open handshake.
    await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT - 1);
    expect(MockWebSocket.instances).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1); // connect timeout fires
    expect(s0.closedWith).toContainEqual({ code: 4000, reason: 'connect_timeout' });
    expect(client.getState()).toBe('reconnecting');

    // forceClose scheduled the next attempt on the normal backoff (100ms).
    await vi.advanceTimersByTimeAsync(backoffDelay(0));
    expect(MockWebSocket.instances).toHaveLength(2);
    client.disconnect();
  });

  it('keeps retrying when the token read comes back empty — never parks in disconnected', async () => {
    // A transiently unavailable token (session mid-refresh, secure-store
    // read in flight) must not kill the retry loop: the client drops onto
    // the same backoff schedule and recovers on its own.
    const getAccessToken = vi
      .fn<() => Promise<string | null>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValue('token');
    const client = makeClient({ getAccessToken, enableGapReplay: false });
    const states: string[] = [];
    client.onStateChange((s) => states.push(s));

    await client.connect();
    await flushMicrotasks();
    // First attempt found no token — a retry is scheduled, not abandoned.
    expect(getAccessToken).toHaveBeenCalledTimes(1);
    expect(client.getState()).toBe('reconnecting');
    expect(MockWebSocket.instances).toHaveLength(0);

    // Attempt-0 backoff fires → second token read succeeds → socket opens.
    await vi.advanceTimersByTimeAsync(backoffDelay(0));
    await flushMicrotasks();
    expect(getAccessToken).toHaveBeenCalledTimes(2);
    expect(MockWebSocket.instances).toHaveLength(1);

    const s0 = MockWebSocket.instances[0];
    s0.onopen?.();
    expect(client.getState()).toBe('connected');
    expect(states).not.toContain('disconnected');
    client.disconnect();
  });

  it('retries when the token read rejects instead of dying on the rejection', async () => {
    const getAccessToken = vi
      .fn<() => Promise<string | null>>()
      .mockRejectedValueOnce(new Error('keystore locked'))
      .mockResolvedValue('token');
    const client = makeClient({ getAccessToken, enableGapReplay: false });

    await client.connect();
    await flushMicrotasks();
    expect(client.getState()).toBe('reconnecting');

    await vi.advanceTimersByTimeAsync(backoffDelay(0));
    await flushMicrotasks();
    expect(MockWebSocket.instances).toHaveLength(1);
    client.disconnect();
  });

  it('does not open a socket when disconnect() lands during the token read', async () => {
    // Logout/unmount while getAccessToken is in flight: the resolved token
    // must not produce a live connection the caller already tore down.
    let resolveToken: (value: string | null) => void = () => undefined;
    const getAccessToken = vi.fn(
      () => new Promise<string | null>((resolve) => { resolveToken = resolve; }),
    );
    const client = makeClient({ getAccessToken, enableGapReplay: false });

    const connectPromise = client.connect();
    await flushMicrotasks();
    expect(client.getState()).toBe('connecting');

    client.disconnect();
    expect(client.getState()).toBe('disconnected');

    resolveToken('token');
    await connectPromise;
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(120_000);
    await flushMicrotasks();

    expect(MockWebSocket.instances).toHaveLength(0);
    expect(client.getState()).toBe('disconnected');
  });

  it('ignores events from a socket superseded by a newer connect()', async () => {
    // disconnect() → connect() while the first token read was still in
    // flight leaves two sockets alive briefly; the superseded one must stay
    // inert so its events cannot double-dispatch or flip state.
    const resolvers: Array<(value: string | null) => void> = [];
    const getAccessToken = vi.fn(
      () => new Promise<string | null>((resolve) => { resolvers.push(resolve); }),
    );
    const client = makeClient({ getAccessToken, enableGapReplay: false });

    const firstConnect = client.connect();
    await flushMicrotasks();
    client.disconnect();
    const secondConnect = client.connect();
    await flushMicrotasks();

    // Resolve both token reads — two sockets get created; the second is
    // the tracked one.
    resolvers.forEach((resolve) => resolve('token'));
    await Promise.all([firstConnect, secondConnect]);
    await flushMicrotasks();
    expect(MockWebSocket.instances).toHaveLength(2);

    const [stale, live] = MockWebSocket.instances;
    // The stale socket opens late — it must not mark the client connected
    // or arm its heartbeat while the live socket is still CONNECTING.
    stale.onopen?.();
    expect(client.getState()).not.toBe('connected');

    live.onopen?.();
    expect(client.getState()).toBe('connected');

    // Events on the superseded socket are dropped; the live one dispatches.
    const received: unknown[] = [];
    client.on('chat.conversation:c1', (envelope) => received.push(envelope));
    const envelope = JSON.stringify({
      id: 'e1', topic: 'chat.conversation:c1', type: 'chat.message.created',
      payload: {}, timestamp: new Date(0).toISOString(),
    });
    stale.onmessage?.({ data: envelope });
    expect(received).toHaveLength(0);
    live.onmessage?.({ data: envelope });
    expect(received).toHaveLength(1);

    client.disconnect();
  });

  it('does not let a stale socket close schedule a second reconnect', async () => {
    const client = makeClient({ enableGapReplay: false });
    await client.connect();
    const s0 = MockWebSocket.instances[0];
    s0.onopen?.();

    // Heartbeat path equivalent: force the tracked socket away, then let
    // its close event arrive late — it must be ignored because this.ws no
    // longer points at it.
    (client as unknown as { forceClose: (r?: string) => void }).forceClose('heartbeat_timeout');
    s0.onclose?.({ code: 4000, reason: 'heartbeat_timeout' });

    // Exactly one reconnect should be pending: attempt-0 delay is 100ms.
    await vi.advanceTimersByTimeAsync(backoffDelay(0));
    expect(MockWebSocket.instances).toHaveLength(2);
    client.disconnect();
  });
});

describe('RealtimeClient gap-check fetches', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(1);
    MockWebSocket.instances = [];
    vi.stubGlobal('WebSocket', MockWebSocket);
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('times out a hung gap-check fetch and still checks the next topic', async () => {
    const signals: AbortSignal[] = [];
    fetchMock.mockImplementation((_input, init) => {
      const signal = init?.signal;
      if (signal) signals.push(signal);
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }));
        });
      });
    });

    const client = makeClient({ enableGapReplay: true });
    client.subscribe(['chat.conversation:c1', 'chat.conversation:c2']);
    await client.connect();
    const socket = MockWebSocket.instances[0];
    socket.onopen?.();
    socket.onmessage?.({ data: serverConnectedMessage(['chat.conversation:c1', 'chat.conversation:c2']) });
    await flushMicrotasks();

    // First topic's sequence check is in flight and hung.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/realtime/seq?topic=chat.conversation%3Ac1');

    // After the gap-check timeout the hung check aborts and the loop
    // proceeds to the second topic instead of stalling forever.
    await vi.advanceTimersByTimeAsync(GAP_CHECK_TIMEOUT);
    await flushMicrotasks();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain('/realtime/seq?topic=chat.conversation%3Ac2');
    expect(signals[0]?.aborted).toBe(true);

    // Second topic's check times out on its own schedule.
    await vi.advanceTimersByTimeAsync(GAP_CHECK_TIMEOUT);
    await flushMicrotasks();
    expect(signals[1]?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2); // no replay fetch — seq never answered

    client.disconnect();
  });

  it('still completes a normal gap replay through the timed fetch path', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/realtime/seq')) {
        return new Response(JSON.stringify({ ok: true, topic: 'chat.conversation:c1', seq: 5 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/realtime/replay')) {
        return new Response(
          JSON.stringify({
            ok: true,
            topic: 'chat.conversation:c1',
            canReplay: true,
            currentSeq: 5,
            events: [
              {
                id: 'm1',
                topic: 'chat.conversation:c1',
                type: 'chat.message.created',
                payload: { id: 'srv-1', body: 'missed while offline' },
                timestamp: new Date(0).toISOString(),
                seq: 4,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const setSequence = vi.fn();
    const client = makeClient({
      enableGapReplay: true,
      sequenceStorage: { get: () => undefined, set: setSequence },
    });
    const received: unknown[] = [];
    client.on('chat.conversation:c1', (envelope) => received.push(envelope));
    client.subscribe(['chat.conversation:c1']);
    await client.connect();
    const socket = MockWebSocket.instances[0];
    socket.onopen?.();
    socket.onmessage?.({ data: serverConnectedMessage(['chat.conversation:c1']) });
    await flushMicrotasks();

    expect(fetchMock).toHaveBeenCalledTimes(2); // seq check + replay
    expect(received).toHaveLength(1);
    expect((received[0] as { id: string }).id).toBe('m1');
    // The replayed sequence is persisted so the next reconnect doesn't
    // re-request the same window.
    expect(setSequence).toHaveBeenCalledWith('chat.conversation:c1', 4);

    client.disconnect();
  });

  /**
   * The unreplayable-gap degradation path — the backend replay ring is
   * per-instance (documented in lib/realtime.ts), so a socket rerouted to
   * an instance that never saw the events, or a gap larger than the ring,
   * comes back `canReplay: false`. The client's contract there: emit the
   * resnapshot signal so the caller refetches canonical state, and advance
   * the last-seen sequence so the same gap is not re-reported on the next
   * check. This is the designed degradation, not a failure — locked here
   * so a refactor cannot silently drop the signal.
   */
  it('emits resnapshot when the gap exceeds the replay ring, and does not re-emit', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/realtime/seq')) {
        return new Response(
          JSON.stringify({ ok: true, topic: 'chat.conversation:c1', seq: 900 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/realtime/replay')) {
        return new Response(
          JSON.stringify({
            ok: true,
            topic: 'chat.conversation:c1',
            canReplay: false,
            currentSeq: 900,
            events: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const setSequence = vi.fn();
    const client = makeClient({
      enableGapReplay: true,
      sequenceStorage: { get: () => 3, set: setSequence },
    });
    const resnapshots: string[] = [];
    client.onResnapshot((topic) => resnapshots.push(topic));
    const received: unknown[] = [];
    client.on('chat.conversation:c1', (envelope) => received.push(envelope));
    client.subscribe(['chat.conversation:c1']);
    await client.connect();
    const socket = MockWebSocket.instances[0];
    socket.onopen?.();
    socket.onmessage?.({ data: serverConnectedMessage(['chat.conversation:c1']) });
    await flushMicrotasks();

    // The gap (3 → 900) exceeds the ring: the resnapshot signal fires for
    // the topic, and no events are dispatched (there are none to dispatch).
    expect(resnapshots).toEqual(['chat.conversation:c1']);
    expect(received).toHaveLength(0);
    // The last-seen sequence advances to the server's current sequence —
    // persisted, so a later reconnect against the same gap does not
    // re-emit the signal.
    expect(setSequence).toHaveBeenCalledWith('chat.conversation:c1', 900);

    client.disconnect();
  });

  it('gap-checks the re-offered topics on the same pass', async () => {
    // The connect bound confirmed 50 of 51 desired topics; the 51st was
    // re-offered through a subscribe frame. Its sequence check must still
    // run on this pass — a gap on a just-re-offered topic is recoverable
    // even though its subscription has not been acked yet.
    fetchMock.mockImplementation(async () =>
      new Response(JSON.stringify({ ok: false }), { status: 200 }),
    );

    const client = makeClient({ enableGapReplay: true });
    const topics = Array.from({ length: 51 }, (_, i) => `chat.conversation:g${i}`);
    client.subscribe(topics);
    await client.connect();
    const socket = MockWebSocket.instances[0];
    socket.onopen?.();
    socket.onmessage?.({ data: serverConnectedMessage(topics.slice(0, 50)) });
    await flushMicrotasks(400);

    // 50 confirmed + 1 re-offered = every desired topic checked.
    expect(fetchMock).toHaveBeenCalledTimes(51);
    const lastUrl = String(fetchMock.mock.calls[50][0]);
    expect(lastUrl).toContain('chat.conversation%3Ag50');

    client.disconnect();
  });
});

/**
 * The connect-query bound (the client mirror of the backend's
 * MAX_REALTIME_TOPICS_PER_REQUEST): the connect URL carries at most the
 * bound's worth of desired topics, and the remainder is re-offered through
 * subscribe frames — batched to the same bound — once the server confirms
 * the connection. Without this the backend's cap would silently drop
 * everything past the bound for a deep desired set (an inbox with more
 * conversations than the bound), and the connect URL itself could outgrow
 * what proxies accept.
 */
describe('RealtimeClient connect-query bound', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(1);
    MockWebSocket.instances = [];
    vi.stubGlobal('WebSocket', MockWebSocket);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('caps the connect query at the bound and re-offers the overflow as subscribe frames', async () => {
    const client = makeClient({ enableGapReplay: false });
    const topics = Array.from({ length: 60 }, (_, i) => `chat.conversation:c${i}`);
    client.subscribe(topics);
    await client.connect();
    const socket = MockWebSocket.instances[0];

    // The connect query carries at most the bound's worth of topics...
    const queryParams = new URL(socket.url).searchParams;
    const connectTopics = (queryParams.get('topics') ?? '').split(',').filter(Boolean);
    expect(connectTopics).toHaveLength(50);
    expect(connectTopics).toEqual(topics.slice(0, 50));

    socket.onopen?.();
    // The server confirms the bound's worth — the client re-offers the
    // remaining 10 as ONE subscribe frame (within the per-frame bound)
    // instead of silently dropping them.
    socket.onmessage?.({ data: serverConnectedMessage(topics.slice(0, 50)) });

    const frames = sentControlFrames(socket).filter((frame) => frame.action === 'subscribe');
    expect(frames).toHaveLength(1);
    expect(frames[0].topics).toEqual(topics.slice(50));

    client.disconnect();
  });

  it('re-offers the overflow in bound-sized batches when it exceeds one frame', async () => {
    // 120 desired: 50 ride the query, the remaining 70 re-offer as
    // 50 + 20 — two frames, each within the bound the server enforces.
    const client = makeClient({ enableGapReplay: false });
    const topics = Array.from({ length: 120 }, (_, i) => `chat.conversation:c${i}`);
    client.subscribe(topics);
    await client.connect();
    const socket = MockWebSocket.instances[0];

    socket.onopen?.();
    socket.onmessage?.({ data: serverConnectedMessage(topics.slice(0, 50)) });

    const frames = sentControlFrames(socket).filter((frame) => frame.action === 'subscribe');
    expect(frames.map((frame) => frame.topics?.length)).toEqual([50, 20]);
    expect(frames[0].topics).toEqual(topics.slice(50, 100));
    expect(frames[1].topics).toEqual(topics.slice(100, 120));

    client.disconnect();
  });

  it('re-offers topics that were desired only after the query was built', async () => {
    // A subscribe that lands while the socket is still CONNECTING never
    // rode the query (the URL was already built) and sends no frame yet —
    // the connected handler must still re-offer it, or the topic is
    // silently lost for the whole connection.
    const client = makeClient({ enableGapReplay: false });
    await client.connect();
    const socket = MockWebSocket.instances[0];
    // State is 'connecting': the subscribe records the desire but cannot
    // send a frame, and the connect query is already built without it.
    client.subscribe(['chat.conversation:late']);
    socket.onopen?.();
    socket.onmessage?.({ data: serverConnectedMessage([]) });

    const frames = sentControlFrames(socket).filter((frame) => frame.action === 'subscribe');
    expect(frames).toHaveLength(1);
    expect(frames[0].topics).toEqual(['chat.conversation:late']);

    client.disconnect();
  });
});
