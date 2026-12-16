/**
 * Secure-message push identity — the sibling the e8010dc41 wave flagged.
 *
 * The secure-message send queued "New message / You have a new secure
 * message in Thryftverse." with no sender. It now follows the family
 * grammar (lib/chatPushIdentity): the sender in the title, actorUserId +
 * avatar on the queue, and — unlike the DM-created/group-added siblings —
 * this event DOES carry message content, so the body carries the preview
 * through the same builder the chat-message fan-out uses (capped, single
 * line), gated downstream by the recipient's preview preference.
 *
 * Registers the real `registerSecureMessagesRoutes` module against a minimal
 * Fastify app with a fake `pg.Pool`, stubbing the key-service fetch (the
 * route encrypts before insert) and capturing every queued notification.
 * One test also registers a realtime subscriber and asserts the delivered
 * `chat.message.created` envelope carries the chat schema version — the
 * route-level half of the R01 contract.
 */

import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import Fastify from "fastify";
import type { Pool, QueryResult, QueryResultRow } from "pg";
import { registerSecureMessagesRoutes } from "./secureMessages.js";
import {
  registerWsClient,
  closeRealtimeConnections,
  CHAT_EVENT_SCHEMA_VERSION,
} from "../lib/realtime.js";
import { getRedisClient } from "../lib/redisClient.js";

const ME = "user-me";
const OTHER = "user-other";
const CONV = "conv-secure-1";
const MESSAGE = "Here is the tracking number";

interface QueuedNotification {
  userId: string;
  title: string;
  body: string;
  eventType?: string;
  actorUserId?: string;
  imageUrl?: string;
  payload?: Record<string, unknown>;
  route?: Record<string, unknown>;
}

function fakeDb(sender: {
  display_name: string | null;
  username: string;
  avatar: string | null;
} | null) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> => {
    calls.push({ text, params });
    const ok = <T2 extends QueryResultRow>(rows: T2[]): QueryResult<T> =>
      ({ rows: rows as unknown as T[], rowCount: rows.length }) as QueryResult<T>;

    // ── Conversation membership (the access check) ──
    if (/SELECT 1 AS exists\s+FROM chat_members/i.test(text)) {
      return ok([{ exists: 1 }]);
    }

    // ── Sender identity lookup (the push fan-out) ──
    if (/SELECT display_name, username, avatar FROM users/i.test(text)) {
      return ok(sender ? [sender] : []);
    }

    // ── Secure message INSERT ──
    if (/INSERT INTO secure_messages/i.test(text)) {
      return ok([{ id: 42, created_at: "2026-01-05T00:00:00.000Z" }]);
    }

    return ok([]);
  };
  return { calls, query } as unknown as Pool & { calls: typeof calls };
}

/** The key service is an HTTP boundary — stub the fetch so the route's
 *  encrypt step completes without a live service. */
const realFetch = globalThis.fetch;
before(() => {
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    if (url.includes("/encrypt")) {
      return new Response(
        JSON.stringify({
          ok: true,
          ciphertext: "ct_test",
          keyVersion: 1,
          algorithm: "aes-256-gcm",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return realFetch(input as never);
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  try {
    getRedisClient().disconnect();
  } catch {
    // No client was ever created — nothing to close.
  }
});

async function buildApp(sender: {
  display_name: string | null;
  username: string;
  avatar: string | null;
} | null = { display_name: "Sarah Connor", username: "sarah", avatar: "https://cdn.example/sarah.jpg" }) {
  const db = fakeDb(sender);
  const queued: QueuedNotification[] = [];
  const app = Fastify();

  app.addHook("preHandler", async (request, reply) => {
    if (!request.headers.authorization) {
      reply.code(401).send({ ok: false, error: "Unauthorized" });
      return reply;
    }
    request.authUser = { userId: ME, role: "user", sessionId: "s1" } as never;
  });

  registerSecureMessagesRoutes({
    app,
    db,
    ensureUserExists: async () => {},
    queueUserNotification: async (input) => {
      queued.push(input as QueuedNotification);
      return "notif_test";
    },
  });

  await app.ready();
  return { app, db, queued };
}

const send = (
  app: Awaited<ReturnType<typeof buildApp>>["app"],
  message = MESSAGE,
) =>
  app.inject({
    method: "POST",
    url: "/secure-messages",
    headers: { authorization: "Bearer test", "content-type": "application/json" },
    payload: { conversationId: CONV, recipientId: OTHER, message },
  });

// ── 1. Sender identity + preview on the push ──

test("the secure-message push carries the sender's identity and the message preview", async () => {
  const { app, queued } = await buildApp();
  try {
    const res = await send(app);
    assert.equal(res.statusCode, 201, res.body);
    assert.equal(queued.length, 1);
    const note = queued[0];
    assert.equal(note.userId, OTHER);
    assert.equal(note.title, "Sarah Connor");
    assert.equal(note.body, MESSAGE);
    assert.equal(note.actorUserId, ME);
    assert.equal(note.imageUrl, "https://cdn.example/sarah.jpg");
    assert.equal(note.eventType, "chat_message");
    assert.deepEqual(note.route, { screen: "Chat", params: { conversationId: CONV } });
    assert.equal((note.payload as { event?: string }).event, "chat_message");
  } finally {
    await app.close();
  }
});

test("a long secure-message body is collapsed to one line and capped", async () => {
  const { app, queued } = await buildApp();
  try {
    const long = `line one\n${"x".repeat(300)}`;
    const res = await send(app, long);
    assert.equal(res.statusCode, 201, res.body);
    const body = queued[0].body;
    assert.ok(!body.includes("\n"), "preview must be a single line");
    assert.ok(body.length <= 200, `preview must be capped, got ${body.length}`);
    assert.ok(body.endsWith("…"), "a truncated preview ends with an ellipsis");
  } finally {
    await app.close();
  }
});

test("a message to yourself queues no push", async () => {
  const { app, queued } = await buildApp();
  try {
    const res = await app.inject({
      method: "POST",
      url: "/secure-messages",
      headers: { authorization: "Bearer test", "content-type": "application/json" },
      payload: { conversationId: CONV, recipientId: ME, message: MESSAGE },
    });
    assert.equal(res.statusCode, 201, res.body);
    assert.equal(queued.length, 0);
  } finally {
    await app.close();
  }
});

// ── 2. The realtime envelope carries the chat schema version ──
// Route-level evidence for the R01 contract: a chat-family publish site
// delivers envelopes stamped with CHAT_EVENT_SCHEMA_VERSION.

test("the secure-message realtime event carries the chat schema version", async () => {
  const { app } = await buildApp();
  const sent: string[] = [];
  const socket = {
    readyState: 1,
    send: (data: string) => {
      sent.push(data);
    },
    close: () => undefined,
    on: (_event: "close" | "message", _listener: (payload: unknown) => void) => undefined,
  };
  try {
    // The sequence store is Redis-backed; with no Redis reachable the
    // command queues offline and the envelope never forms. Pin the
    // instance's INCR so the sequence step completes — the sequence VALUE
    // is incidental here; the contract under test is the version stamp.
    const sequenceStore = getRedisClient() as unknown as { incr: unknown };
    sequenceStore.incr = async () => 7;
    await registerWsClient({
      socket,
      topics: [`chat.conversation:${CONV}`],
      userId: OTHER,
      authorizeTopic: async () => true,
    });

    const res = await send(app);
    assert.equal(res.statusCode, 201, res.body);

    // The publish is fire-and-forget — give the envelope creation (sequence
    // fetch + delivery) a bounded window to land.
    let envelope: Record<string, unknown> | null = null;
    for (let i = 0; i < 100 && !envelope; i += 1) {
      const candidate = sent
        .map((raw) => JSON.parse(raw) as Record<string, unknown>)
        .find((e) => e.type === "chat.message.created");
      if (candidate) envelope = candidate;
      else await new Promise((resolve) => setTimeout(resolve, 10));
    }

    assert.ok(envelope, "the conversation subscriber received the event");
    assert.equal(envelope.v, CHAT_EVENT_SCHEMA_VERSION);
    assert.equal(typeof envelope.seq, "number");
    assert.ok((envelope.seq as number) >= 1);
  } finally {
    await closeRealtimeConnections();
    await app.close();
  }
});