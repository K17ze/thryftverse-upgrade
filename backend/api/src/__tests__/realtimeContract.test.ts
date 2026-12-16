/**
 * Realtime contract — the envelope version stamp and the control-frame
 * budget (charter §37.8: every event carries seq + v; control frames are
 * bounded).
 *
 * Exercises the real `lib/realtime` module against fake WebSocket
 * sockets:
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
 *  - Legitimate rates stay open: a handful of control frames across a
 *    session are answered with acks and never close the socket.
 *
 * The sequence store is Redis-backed and unreachable here; the instance's
 * INCR is pinned so envelope creation completes (the sequence VALUE is
 * incidental — the contracts under test are the version stamp and the
 * frame budget).
 */

import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import {
  publishChatRealtimeEvent,
  publishRealtimeEvent,
  registerWsClient,
  closeRealtimeConnections,
  CHAT_EVENT_SCHEMA_VERSION,
} from '../lib/realtime.js';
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