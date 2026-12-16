/**
 * DM send-path privacy gate — "Who can message me" is enforced on every send,
 * not only at DM creation.
 *
 * Registers the real `registerChatRoutes` module against a minimal Fastify
 * app with a fake `pg.Pool`, exercising the actual send-route logic:
 *
 *   POST /chat/conversations/:cid/messages — text send in a DM or group
 *
 * Contract under test (the send path mirrors POST /chat/dm's evaluation):
 *  - a DM send is refused 403 + `MESSAGING_NOT_ALLOWED` when the recipient's
 *    `allow_messages_from` does not admit the sender ('nobody', or 'following'
 *    without the recipient-follows-sender edge) and the recipient's
 *    per-conversation state is accepted — i.e. the message would land in the
 *    recipient's main inbox. No chat_messages row is written.
 *  - the follow edge is one-directional and matches creation exactly: the
 *    RECIPIENT following the sender admits them; the sender following the
 *    recipient does not.
 *  - the gate guards the main inbox only: when the recipient's own state is
 *    already 'pending' or 'declined' the sender's messages belong to the
 *    established message-request flow (creation routes gated senders there
 *    deliberately) and are allowed to land in requests.
 *  - group threads are out of scope: membership is an explicit invitation and
 *    creation never applied this setting to groups, so a group send never
 *    consults any member's allow_messages_from.
 *  - 'everyone' admits every sender (control).
 *
 * Tightening the setting deliberately does NOT demote existing threads (the
 * restrict precedent demotes, but per-person moderation does not generalize to
 * a global setting): refusing the send performs the setting's action outright
 * and leaves the owner's conversations answerable, while a demote would move
 * the owner's whole inbox to requests where the actor-state check blocks the
 * owner's own replies. That decision is pinned by the absence of any state
 * mutation in the refused path below.
 */

import assert from "node:assert/strict";
import test, { after } from "node:test";
import Fastify from "fastify";
import type { Pool, QueryResult, QueryResultRow } from "pg";
import type { Redis } from "ioredis";
import { registerChatRoutes } from "./chat.js";
import { getRedisClient } from "../lib/redisClient.js";

const ME = "user-me";
const OTHER = "user-other";
const CONV = "conv-1";

interface FakeDbOptions {
  /** Conversation type returned by the access check. */
  conversationType?: "dm" | "group";
  /** Who owns the conversation — the actor passes the group capability gate. */
  conversationOwnerId?: string;
  /** The recipient's allow_messages_from value (default 'everyone'). */
  allowMessagesFrom?: string;
  /** The recipient's request_status in this conversation (default none). */
  recipientRequestStatus?: string | null;
  /** Rows returned by the user_follows edge check (default none). */
  followEdges?: Array<{ follower_id: string; following_id: string }>;
}

function fakeDb(options: FakeDbOptions = {}) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const conversationType = options.conversationType ?? "dm";
  const conversationOwnerId = options.conversationOwnerId ?? ME;
  const allowMessagesFrom = options.allowMessagesFrom ?? "everyone";
  const recipientRequestStatus = options.recipientRequestStatus ?? null;
  const followEdges = options.followEdges ?? [];
  const messages: Array<{ id: string; body: string }> = [];

  const db = {
    calls,
    messages,
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ): Promise<QueryResult<T>> {
      calls.push({ text, params });

      const ok = <T2 extends QueryResultRow>(rows: T2[]): QueryResult<T> =>
        ({ rows: rows as unknown as T[], rowCount: rows.length }) as QueryResult<T>;

      // ── Recipient privacy + request state (the send-path gate) ──
      if (/SELECT u\.allow_messages_from/i.test(text)) {
        const [recipientId, conversationId] = params as [string, string];
        const rows = recipientId === OTHER && conversationId === CONV
          ? [{ allow_messages_from: allowMessagesFrom, request_status: recipientRequestStatus }]
          : [];
        return ok(rows);
      }

      // ── Block check (recipient blocks sender) ──
      if (/FROM user_blocks\s+WHERE blocker_id/i.test(text)) {
        return ok([]);
      }

      // ── Follow edge: recipient follows sender ──
      if (/FROM user_follows\s+WHERE follower_id/i.test(text)) {
        const [followerId, followingId] = params as [string, string];
        const rows = followEdges.filter(
          (edge) => edge.follower_id === followerId && edge.following_id === followingId,
        );
        return ok(rows);
      }

      // ── DM recipient lookup ──
      if (/FROM chat_members\s+WHERE conversation_id = \$1 AND user_id <> \$2/i.test(text)) {
        return ok([{ user_id: OTHER }]);
      }

      // ── Conversation access: chat_conversations ⋈ chat_members ──
      if (/INNER JOIN chat_members/.test(text)) {
        const [conversationId, userId] = params as [string, string];
        const allowed = conversationId === CONV && userId === ME;
        return ok(
          allowed
            ? [{
                id: CONV,
                type: conversationType,
                title: conversationType === "group" ? "Test group" : null,
                owner_id: conversationOwnerId,
                item_id: null,
              }]
            : [],
        );
      }

      // ── Participant list (listChatParticipantIds) ──
      if (/FROM chat_members\s+WHERE conversation_id = \$1\s+ORDER BY joined_at/i.test(text)) {
        return ok([{ user_id: ME }, { user_id: OTHER }]);
      }

      // ── Sender's own request state ──
      if (/SELECT request_status FROM chat_conversation_user_state/i.test(text)) {
        return ok([]);
      }

      // ── Idempotency replay lookup ──
      if (/FROM chat_messages\s+WHERE conversation_id = \$1\s+AND sender_user_id/i.test(text)) {
        return ok([]);
      }

      // ── Message INSERT — capture the stored row ──
      if (/INSERT INTO chat_messages\b/i.test(text)) {
        const [id, , senderId, body] = params as [string, string, string, string];
        messages.push({ id, body });
        return ok([{ id, created_at: "2026-01-05T00:00:00.000Z" }]);
      }

      return ok([]);
    },
  };
  return db;
}

async function buildApp(dbOptions: FakeDbOptions = {}) {
  const db = fakeDb(dbOptions);
  const app = Fastify();

  // Minimal auth stub — mirrors the production preHandler contract: requests
  // without an Authorization header are 401 before the route runs. The
  // `x-test-user` header lets a test act as a second participant.
  app.addHook("preHandler", async (request, reply) => {
    if (!request.headers.authorization) {
      reply.code(401).send({ ok: false, error: "Unauthorized" });
      return reply;
    }
    const userId = (request.headers["x-test-user"] as string | undefined) ?? ME;
    request.authUser = { userId, role: "user", sessionId: "s1" } as never;
  });

  registerChatRoutes({
    app,
    db: db as unknown as Pool,
    redis: {} as unknown as Redis,
    resolveAuthenticatedUserId: (request) => request.authUser?.userId ?? ME,
    createApiError: (code: string, message: string, details?: Record<string, unknown>) =>
      Object.assign(new Error(message), {
        code,
        details,
        statusCode: code.endsWith("_NOT_FOUND") ? 404 : code === "FORBIDDEN_USER_CONTEXT" ? 403 : 409,
      }),
    ensureUserExists: async () => {},
    createRuntimeId: (prefix: string) => `${prefix}_test`,
    toJsonString: (value: unknown) => JSON.stringify(value),
    resolveHeaderString: (value: string | string[] | undefined) =>
      Array.isArray(value) ? value[0] ?? null : value ?? null,
    asObject: (value: unknown) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {},
    queueUserNotification: async () => null,
  });

  await app.ready();
  return { app, db };
}

const auth = { authorization: "Bearer test" };

// The realtime sequence helper lazily creates a shared Redis client when
// publishRealtimeEvent runs. `quit()` can hang on a never-connected client
// holding queued commands — `disconnect()` force-closes it so the test
// process can exit.
after(() => {
  try {
    getRedisClient().disconnect();
  } catch {
    // No client was ever created — nothing to close.
  }
});

const sendText = (app: Awaited<ReturnType<typeof buildApp>>["app"]) =>
  app.inject({
    method: "POST",
    url: `/chat/conversations/${CONV}/messages`,
    headers: { ...auth, "content-type": "application/json" },
    payload: { text: "hello" },
  });

const insertedRows = (db: ReturnType<typeof fakeDb>) =>
  db.calls.filter((c) => /INSERT INTO chat_messages\b/i.test(c.text));

// ── 1. 'nobody' refuses the send on an accepted thread ──

test("DM send is refused 403 MESSAGING_NOT_ALLOWED when the recipient set 'nobody'", async () => {
  const { app, db } = await buildApp({ allowMessagesFrom: "nobody" });
  try {
    const res = await sendText(app);
    assert.equal(res.statusCode, 403, res.body);
    const body = res.json() as { ok: boolean; error?: string; code?: string };
    assert.equal(body.ok, false);
    assert.equal(body.code, "MESSAGING_NOT_ALLOWED");
    // The refusal is terminal and pre-insert — nothing is stored, and no
    // thread state is mutated (the don't-demote decision: the send-path
    // gate performs the action; nothing moves the thread to requests).
    assert.equal(insertedRows(db).length, 0);
    assert.equal(
      db.calls.some((c) => /UPDATE chat_conversation_user_state/i.test(c.text)),
      false,
      "a refused send must not mutate conversation state",
    );
  } finally {
    await app.close();
  }
});

// ── 2. 'everyone' admits every sender (control) ──

test("DM send proceeds when the recipient's setting is 'everyone'", async () => {
  const { app, db } = await buildApp({ allowMessagesFrom: "everyone" });
  try {
    const res = await sendText(app);
    assert.notEqual(res.statusCode, 403, res.body);
    assert.equal(insertedRows(db).length, 1);
  } finally {
    await app.close();
  }
});

// ── 3. 'following' + the recipient follows the sender → admitted ──

test("'following' admits a sender the recipient follows", async () => {
  const { app, db } = await buildApp({
    allowMessagesFrom: "following",
    followEdges: [{ follower_id: OTHER, following_id: ME }],
  });
  try {
    const res = await sendText(app);
    assert.notEqual(res.statusCode, 403, res.body);
    assert.equal(insertedRows(db).length, 1);
  } finally {
    await app.close();
  }
});

// ── 4. 'following' without the edge refuses — and the edge is
//       one-directional: the sender following the recipient does not count ──

test("'following' refuses when the recipient does not follow the sender, even if the sender follows the recipient", async () => {
  const { app, db } = await buildApp({
    allowMessagesFrom: "following",
    // Wrong direction: the sender follows the recipient. Creation's edge is
    // follower_id = recipient, following_id = sender — this must not admit.
    followEdges: [{ follower_id: ME, following_id: OTHER }],
  });
  try {
    const res = await sendText(app);
    assert.equal(res.statusCode, 403, res.body);
    const body = res.json() as { ok: boolean; code?: string };
    assert.equal(body.code, "MESSAGING_NOT_ALLOWED");
    assert.equal(insertedRows(db).length, 0);
  } finally {
    await app.close();
  }
});

// ── 5. The request flow is preserved: a pending recipient state means the
//       sender's messages belong to the established request ──

test("'nobody' still lets a sender write into the recipient's pending message request", async () => {
  const { app, db } = await buildApp({
    allowMessagesFrom: "nobody",
    recipientRequestStatus: "pending",
  });
  try {
    const res = await sendText(app);
    assert.notEqual(res.statusCode, 403, res.body);
    // The message lands in the request (notifications/read receipts stay
    // suppressed by the existing pending-state rules), not refused.
    assert.equal(insertedRows(db).length, 1);
  } finally {
    await app.close();
  }
});

test("'nobody' still lets a sender re-surface a declined request", async () => {
  const { app, db } = await buildApp({
    allowMessagesFrom: "nobody",
    recipientRequestStatus: "declined",
  });
  try {
    const res = await sendText(app);
    assert.notEqual(res.statusCode, 403, res.body);
    assert.equal(insertedRows(db).length, 1);
  } finally {
    await app.close();
  }
});

// ── 6. Group threads are out of scope ──

test("a group send never consults any member's allow_messages_from", async () => {
  const { app, db } = await buildApp({
    conversationType: "group",
    conversationOwnerId: ME,
    allowMessagesFrom: "nobody",
  });
  try {
    const res = await sendText(app);
    assert.notEqual(res.statusCode, 403, res.body);
    assert.equal(insertedRows(db).length, 1);
    // Scope lock: the privacy evaluation is DM-only — a group send issues no
    // users-table privacy query at all.
    assert.equal(
      db.calls.some((c) => /SELECT u\.allow_messages_from/i.test(c.text)),
      false,
      "group sends must not run the DM privacy gate",
    );
  } finally {
    await app.close();
  }
});
