/**
 * Realtime contract — the envelope version stamp, the control-frame
 * budget, and the connect-time topic bound (charter §37.8: every event
 * carries seq + v; control frames and connect queries are bounded).
 *
 * Exercises the real `lib/realtime` module (and the real connect route's
 * handler) against fake WebSocket sockets:
 *
 *  - `publishChatRealtimeEvent` stamps the chat payload schema version on
 *    the delivered envelope (and the sequence number rides with it); the
 *    plain publisher leaves `v` unset — the version is a property of the
 *    chat family, not of every event.
 *  - A socket exceeding the subscribe/unsubscribe frame budget is closed
 *    (4429) instead of being throttled, and the authorization queries it
 *    would have triggered are bounded — the frame counter is checked
 *    BEFORE any authz query, so the amplification stops at the cap.
 *  - One frame carrying more topics than the per-frame bound processes at
 *    most the bound; the overflow rides the existing rejectedTopics ack
 *    channel — the client is told exactly what was not accepted.
 *  - A connect query carrying more topics than the shared per-request
 *    bound authorizes at most the bound (the overflow costs zero authz
 *    queries) and reports the overflow on the connected envelope's
 *    rejectedTopics — the same grammar the subscribe ack uses. The bound
 *    constant is pinned so the frame and connect paths cannot drift.
 *  - Legitimate rates stay open: a handful of control frames across a
 *    session are answered with acks and never close the socket.
 *
 * The sequence store is Redis-backed and unreachable here; the instance's
 * INCR is pinned so envelope creation completes (the sequence VALUE is
 * incidental — the contracts under test are the version stamp and the
 * frame/connect budgets).
 */

import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  MAX_REALTIME_TOPICS_PER_REQUEST,
  publishChatRealtimeEvent,
  publishRealtimeEvent,
  registerWsClient,
  closeRealtimeConnections,
  CHAT_EVENT_SCHEMA_VERSION,
} from '../lib/realtime.js';
import { registerRealtimeRoutes } from '../routes/realtime.js';
import { getRedisClient } from '../lib/redisClient.js';

const TOPIC = 'chat.conversation:conv-1';

interface FakeSocket {
  readyState: number;
  send: (data: string) => void;
  close: (code?: number, reason?: string) => void;
  on: (event: 'close' | 'message', listener: (payload: unknown) => void) => void;
  /** Emit a raw control frame into the registered message listener. */
  frame: (payload: unknown) => Promise<void>;
  sent: string[];
  closedWith: Array<{ code?: number; reason?: string }>;
}

function makeSocket(): FakeSocket {
  const sent: string[] = [];
  const closedWith: Array<{ code?: number; reason?: string }> = [];
  const listeners: Record<string, Array<(payload: unknown) => void>> = {};
  const socket: FakeSocket = {
    readyState: 1,
    send: (data) => {
      sent.push(data);
    },
    close: (code, reason) => {
      closedWith.push({ code, reason });
    },
    on: (event, listener) => {
      (listeners[event] ??= []).push(listener);
    },
    frame: async (payload) => {
      const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
      for (const listener of listeners.message ?? []) {
        await listener(body);
      }
    },
    sent,
    closedWith,
  };
  return socket;
}

const envelopes = (socket: FakeSocket): Array<Record<string, unknown>> =>
  socket.sent.map((raw) => JSON.parse(raw) as Record<string, unknown>);

const lastAck = (socket: FakeSocket): Record<string, unknown> | undefined =>
  envelopes(socket)
    .filter((e) => e.type === 'subscription_ack')
    .pop();

beforeEach(() => {
  // The sequence store is Redis-backed; with no Redis reachable the INCR
  // queues offline and envelope creation never completes. Pin it — the
  // sequence value is incidental to these contracts.
  const sequenceStore = getRedisClient() as unknown as { incr: unknown };
  sequenceStore.incr = async () => 7;
});

after(async () => {
  await closeRealtimeConnections();
  try {
    getRedisClient().disconnect();
  } catch {
    // No client was ever created — nothing to close.
  }
});

// ── 1. The chat family stamps the payload schema version ──

test('publishChatRealtimeEvent delivers an envelope stamped with the chat schema version', async () => {
  const socket = makeSocket();
  await registerWsClient({
    socket,
    topics: [TOPIC],
    userId: 'peer-1',
    authorizeTopic: async () => true,
  });

  await publishChatRealtimeEvent({
    topic: TOPIC,
    type: 'chat.message.created',
    payload: { id: 'm1' },
  });

  const delivered = envelopes(socket).find((e) => e.type === 'chat.message.created');
  assert.ok(delivered, 'the subscriber received the event');
  assert.equal(delivered.v, CHAT_EVENT_SCHEMA_VERSION);
  assert.equal(typeof delivered.seq, 'number');
  assert.ok((delivered.seq as number) >= 1);
});

test('the plain publisher leaves the version unset — v belongs to the chat family', async () => {
  const socket = makeSocket();
  await registerWsClient({
    socket,
    topics: [TOPIC],
    userId: 'peer-1',
    authorizeTopic: async () => true,
  });

  await publishRealtimeEvent({
    topic: TOPIC,
    type: 'chat.message.created',
    payload: { id: 'm1' },
  });

  const delivered = envelopes(socket).find((e) => e.type === 'chat.message.created');
  assert.ok(delivered, 'the subscriber received the event');
  assert.equal(delivered.v, undefined);
});

// ── 2. The control-frame budget ──

test('a socket exceeding the frame budget is closed and its authz queries stop at the cap', async () => {
  const socket = makeSocket();
  let authzCalls = 0;
  await registerWsClient({
    socket,
    topics: [TOPIC],
    userId: 'peer-1',
    authorizeTopic: async () => {
      authzCalls += 1;
      return true;
    },
  });

  // One frame per iteration — each subscribe would trigger one authz query.
  for (let i = 0; i < 31; i += 1) {
    await socket.frame({ action: 'subscribe', topics: [TOPIC] });
  }

  // The 31st frame crosses the budget: the socket is closed with the
  // rate-limit code, and the authorization query it would have run never
  // fired — the cap is checked before any authz work.
  assert.ok(
    socket.closedWith.some((entry) => entry.code === 4429),
    `expected a 4429 close, got ${JSON.stringify(socket.closedWith)}`,
  );
  assert.equal(authzCalls, 30);
});

test('malformed frames count against the budget too — flooding invalid JSON is flooding', async () => {
  const socket = makeSocket();
  await registerWsClient({
    socket,
    topics: [TOPIC],
    userId: 'peer-1',
    authorizeTopic: async () => true,
  });

  for (let i = 0; i < 31; i += 1) {
    await socket.frame('{not json');
  }

  assert.ok(
    socket.closedWith.some((entry) => entry.code === 4429),
    'a flood of malformed frames is still a flood',
  );
});

test('one frame with more topics than the per-frame bound is capped and the overflow is rejected', async () => {
  const socket = makeSocket();
  let authzCalls = 0;
  await registerWsClient({
    socket,
    topics: [TOPIC],
    userId: 'peer-1',
    authorizeTopic: async () => {
      authzCalls += 1;
      return true;
    },
  });

  const topics = Array.from({ length: 60 }, (_, i) => `chat.conversation:t${i}`);
  await socket.frame({ action: 'subscribe', topics });

  // At most the per-frame bound of authorization queries ran...
  assert.equal(authzCalls, 50);
  // ...and the overflow came back through the existing rejectedTopics
  // channel — the client is told exactly what was not accepted.
  const ack = lastAck(socket);
  assert.ok(ack, 'the subscribe was acked');
  const rejected = (ack.payload as { rejectedTopics?: string[] }).rejectedTopics;
  assert.ok(Array.isArray(rejected), 'the ack names the rejected topics');
  assert.equal(rejected.length, 10);
  assert.deepEqual(rejected, topics.slice(50));
});

test('a legitimate control rate stays open — frames are answered with acks', async () => {
  const socket = makeSocket();
  await registerWsClient({
    socket,
    topics: [TOPIC],
    userId: 'peer-1',
    authorizeTopic: async () => true,
  });

  // Screen-transition pace: subscribe on open, unsubscribe on close, a
  // couple of re-subscribes — far under the budget.
  await socket.frame({ action: 'subscribe', topics: ['chat.conversation:conv-2'] });
  await socket.frame({ action: 'unsubscribe', topics: ['chat.conversation:conv-2'] });
  await socket.frame({ action: 'subscribe', topics: ['chat.conversation:conv-3'] });

  assert.equal(socket.closedWith.length, 0);
  assert.equal(envelopes(socket).filter((e) => e.type === 'subscription_ack').length, 3);
});

// ── 3. The connect-time topic bound ──
//
// The connect analog of the per-frame cap: the `?topics=` query string is
// unbounded client input, and the connect route awaits one authorization
// check per requested topic before the socket is even registered. The
// shared per-request bound (MAX_REALTIME_TOPICS_PER_REQUEST — the same
// constant the frame handler uses) caps what one connection can buy, and
// the overflow is reported on the connected envelope's rejectedTopics —
// never silently dropped, never authorized.
//
// Drives the REAL route handler: a fake Fastify app captures the
// registered handlers, a fake pool counts the authorization queries, and
// the fake socket receives the real connected envelope.

const CONNECT_USER = 'user-connect';

interface CapturedRoute {
  path: string;
  handler: (connection: unknown, request: unknown) => Promise<void>;
}

function fakeApp(): { app: FastifyInstance; routes: CapturedRoute[] } {
  const routes: CapturedRoute[] = [];
  const app = {
    // Fastify accepts both (path, handler) and (path, opts, handler);
    // the websocket route uses the three-argument form.
    get: (
      path: string,
      optsOrHandler: unknown,
      maybeHandler?: unknown,
    ) => {
      const handler = typeof optsOrHandler === 'function' ? optsOrHandler : maybeHandler;
      routes.push({ path, handler: handler as CapturedRoute['handler'] });
    },
  };
  return { app: app as unknown as FastifyInstance, routes };
}

function countingAuthzDb(): { db: Pool; queries: Array<{ text: string; params: unknown[] }> } {
  const queries: Array<{ text: string; params: unknown[] }> = [];
  const db = {
    query: async (text: string, params?: unknown[]) => {
      queries.push({ text, params: params ?? [] });
      // Every authorization check answers "allowed" — the contract under
      // test is the COUNT of checks and the overflow reporting, not the
      // membership rules (locked by realtimeAuthorization.test.ts).
      return { rows: [{ allowed: true }], rowCount: 1 };
    },
  };
  return { db: db as unknown as Pool, queries };
}

async function connectWithTopics(topicsParam: string): Promise<{
  socket: FakeSocket;
  queries: Array<{ text: string; params: unknown[] }>;
}> {
  const { app, routes } = fakeApp();
  const { db, queries } = countingAuthzDb();
  registerRealtimeRoutes({ app, db });

  const wsRoute = routes.find((route) => route.path === '/realtime/ws');
  assert.ok(wsRoute, 'the /realtime/ws route is registered');

  const socket = makeSocket();
  // The fake socket has no OPEN constant, so the route's presence-tracking
  // isClosed probe reads closed and returns immediately — the presence
  // path stays out of this contract (it has its own family).
  await wsRoute.handler(
    { socket },
    { query: { topics: topicsParam }, authUser: { userId: CONNECT_USER } },
  );
  return { socket, queries };
}

const connectedEnvelope = (socket: FakeSocket): Record<string, unknown> | undefined =>
  envelopes(socket).find((e) => e.type === 'connected');

const connectedPayload = (socket: FakeSocket): { topics?: string[]; rejectedTopics?: string[] } =>
  (connectedEnvelope(socket)?.payload ?? {}) as { topics?: string[]; rejectedTopics?: string[] };

test('the per-request topic bound is pinned — one grammar for frames and connects', () => {
  // Pinned so the frame path and the connect path cannot drift apart:
  // both must keep authorizing at most this many topics per request.
  assert.equal(MAX_REALTIME_TOPICS_PER_REQUEST, 50);
});

test('an over-cap connect authorizes at most the bound and reports the overflow', async () => {
  const topics = Array.from({ length: 60 }, (_, i) => `chat.conversation:t${i}`);
  const { socket, queries } = await connectWithTopics(topics.join(','));

  // The authorization loop stopped at the bound: the 10 overflow topics
  // cost zero queries, so one connection can no longer buy an unbounded
  // awaited authorization loop.
  assert.equal(queries.length, MAX_REALTIME_TOPICS_PER_REQUEST);

  const connected = connectedEnvelope(socket);
  assert.ok(connected, 'the socket received the connected envelope');
  const payload = connectedPayload(socket);
  // The bound's worth of requested topics plus the server-injected own
  // notifications topic — the injection rides outside the bound (it is
  // the subscriber's own topic and costs no authorization query).
  assert.equal(payload.topics?.length, MAX_REALTIME_TOPICS_PER_REQUEST + 1);
  assert.ok(payload.topics?.includes(`notifications.user:${CONNECT_USER}`));
  // The overflow came back through the rejectedTopics channel — the same
  // grammar the subscribe ack uses. The client is told exactly what was
  // not accepted and can re-offer it through the frame path.
  assert.deepEqual(payload.rejectedTopics, topics.slice(MAX_REALTIME_TOPICS_PER_REQUEST));
});

test('a connect at exactly the bound is fully accepted — no false rejections', async () => {
  const topics = Array.from({ length: MAX_REALTIME_TOPICS_PER_REQUEST }, (_, i) => `chat.conversation:b${i}`);
  const { socket, queries } = await connectWithTopics(topics.join(','));

  assert.equal(queries.length, MAX_REALTIME_TOPICS_PER_REQUEST);
  const payload = connectedPayload(socket);
  assert.equal(payload.topics?.length, MAX_REALTIME_TOPICS_PER_REQUEST + 1);
  assert.deepEqual(payload.rejectedTopics, []);
});

test('an under-cap connect is unchanged — everything requested is authorized', async () => {
  const { socket, queries } = await connectWithTopics(
    'chat.conversation:one,chat.conversation:two',
  );

  assert.equal(queries.length, 2);
  const payload = connectedPayload(socket);
  assert.equal(payload.topics?.length, 3);
  assert.deepEqual(payload.rejectedTopics, []);
});