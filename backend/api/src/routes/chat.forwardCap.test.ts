/**
 * Forward anti-spam cap + forward source validation (wave 98).
 *
 * Registers the real `registerChatRoutes` module against a minimal Fastify
 * app with a fake `pg.Pool` (the chat.dmPrivacy harness pattern), exercising
 * the actual send-route logic for forwarded messages:
 *
 *   POST /chat/conversations/:cid/messages — with forwardOfMessageId
 *
 * Contract under test:
 *  - A forward whose source message is live and in a conversation the sender
 *    belongs to is accepted, and the insert carries the SERVER-OWNED
 *    `forwardedFromMessageId` metadata stamp the window count reads.
 *  - A forged or stale source name (no row) is refused 400 with the definite
 *    code FORWARD_SOURCE_UNAVAILABLE — never a silently accepted forward.
 *  - The cap: 10 forwards per rolling 10-minute window per user. At the cap
 *    the send is refused 429 with FORWARD_LIMIT_REACHED (a definite denial,
 *    the syndicate lesson — never an ambiguous 403) and NOTHING is inserted.
 *  - The cap is forwarding-only: a normal text send never consults the
 *    window count, so ordinary commerce messaging is unaffected.
 *  - Retry safety: an idempotent replay of a forward the server already
 *    accepted returns the original row even at the cap — the cap sits AFTER
 *    the replay lookup, so a dropped-response retry is never a false refusal.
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
const FORWARD_CAP = 10;

interface FakeDbOptions {
  /** Whether the named forward source resolves to a live row. */
  forwardSourceAvailable?: boolean;
  /** How many forwarded rows the user already has in the window. */
  forwardCountInWindow?: number;
  /** An existing row for the idempotency replay lookup. */
  replayRow?: { id: string; body: string } | null;
}

function fakeDb(options: FakeDbOptions = {}) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const forwardSourceAvailable = options.forwardSourceAvailable ?? true;
  const forwardCountInWindow = options.forwardCountInWindow ?? 0;
  const replayRow = options.replayRow ?? null;
  const inserted: Array<{ id: string; metadata: unknown }> = [];

  const queryFn = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> => {
    calls.push({ text, params });

    const ok = <T2 extends QueryResultRow>(rows: T2[]): QueryResult<T> =>
      ({ rows: rows as unknown as T[], rowCount: rows.length }) as QueryResult<T>;

    // ── Forward source validation (wave 98) ──
    if (/FROM chat_messages src/i.test(text)) {
      return ok(forwardSourceAvailable ? [{ id: "src_1" }] : []);
    }

    // ── Forward window count (wave 98) ──
    if (/SELECT count\(\*\)::int AS n/i.test(text)) {
      return ok([{ n: forwardCountInWindow }]);
    }

    // ── Recipient muted words (preview suppression lookup) ──
    if (/SELECT id, muted_words FROM users/i.test(text)) {
      return ok([]);
    }

    // ── Sender identity lookup (the push fan-out) ──
    if (/SELECT display_name, username, avatar FROM users/i.test(text)) {
      return ok([{ display_name: "Sarah", username: "sarah", avatar: null }]);
    }

    // ── Recipient privacy + request state (the send-path gate) ──
    if (/SELECT u\.allow_messages_from/i.test(text)) {
      return ok([{ allow_messages_from: "everyone", request_status: null }]);
    }

    // ── Block check ──
    if (/FROM user_blocks\s+WHERE blocker_id/i.test(text)) {
      return ok([]);
    }

    // ── Follow edge ──
    if (/FROM user_follows\s+WHERE follower_id/i.test(text)) {
      return ok([]);
    }

    // ── DM recipient lookup ──
    if (/FROM chat_members\s+WHERE conversation_id = \$1 AND user_id <> \$2/i.test(text)) {
      return ok([{ user_id: OTHER }]);
    }

    // ── Recipient suppression states ──
    if (/FROM chat_conversation_user_state\s+WHERE conversation_id = \$1 AND user_id = ANY/i.test(text)) {
      return ok([]);
    }

    // ── Author-mute relationship states ──
    if (/FROM user_relationship_states/i.test(text)) {
      return ok([]);
    }

    // ── Conversation access ──
    if (/INNER JOIN chat_members/.test(text)) {
      const [conversationId, userId] = params as [string, string];
      const allowed = conversationId === CONV && userId === ME;
      return ok(
        allowed
          ? [{ id: CONV, type: "dm", title: null, owner_id: ME, item_id: null }]
          : [],
      );
    }

    // ── Participant list ──
    if (/FROM chat_members\s+WHERE conversation_id = \$1\s+ORDER BY joined_at/i.test(text)) {
      return ok([{ user_id: ME }, { user_id: OTHER }]);
    }

    // ── Sender's own request state ──
    if (/SELECT request_status FROM chat_conversation_user_state/i.test(text)) {
      return ok([]);
    }

    // ── Idempotency replay lookup ──
    if (/FROM chat_messages\s+WHERE conversation_id = \$1\s+AND sender_user_id/i.test(text)) {
      return ok(replayRow ? [replayRow] : []);
    }

    // ── Message INSERT — capture the stored metadata ──
    if (/INSERT INTO chat_messages\b/i.test(text)) {
      const [id, , , , , , metadata] = params as [string, string, string, string, string, string, string];
      inserted.push({ id, metadata: JSON.parse(metadata) });
      return ok([{ id, created_at: "2026-01-05T00:00:00.000Z" }]);
    }

    return ok([]);
  };

  const db = {
    calls,
    inserted,
    query: queryFn,
    connect: async () => ({
      query: queryFn,
      release: () => undefined,
    }),
  };
  return db;
}

/**
 * The send path's risk evaluation must COMPLETE for the fan-out to run.
 * Same permissive stub the chat.pushIdentity harness uses: every command
 * the rule engine issues answers with zero velocity, so the engine decides
 * `allow` on a clean slate.
 */
function fakeRedis(): Redis {
  const makePipeline = (): Redis => {
    const commands: unknown[] = [];
    const proxy: Record<string, unknown> = new Proxy({}, {
      get(_target, prop: string) {
        if (prop === "exec") return async () => commands.map(() => [null, 0]);
        if (prop === "then") return undefined;
        return (..._args: unknown[]) => {
          commands.push(null);
          return proxy;
        };
      },
    });
    return proxy as unknown as Redis;
  };
  const stub: Record<string, unknown> = {
    multi: () => makePipeline(),
    sadd: async () => 1,
    expire: async () => 1,
    smembers: async () => [],
    lpush: async () => 1,
    ltrim: async () => "OK",
    get: async () => null,
    set: async () => "OK",
    lrange: async () => [],
    incr: async () => 1,
    zcount: async () => 0,
    zadd: async () => 1,
  };
  return stub as unknown as Redis;
}

async function buildApp(options: FakeDbOptions = {}) {
  const db = fakeDb(options);
  const app = Fastify();

  app.addHook("preHandler", async (request, reply) => {
    if (!request.headers.authorization) {
      reply.code(401).send({ ok: false, error: "Unauthorized" });
      return reply;
    }
    request.authUser = { userId: ME, role: "user", sessionId: "s1" } as never;
  });

  registerChatRoutes({
    app,
    db: db as unknown as Pool,
    redis: fakeRedis(),
    resolveAuthenticatedUserId: (request) => request.authUser?.userId ?? ME,
    createApiError: (code: string, message: string) =>
      Object.assign(new Error(message), { code, statusCode: 400 }),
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

after(() => {
  try {
    getRedisClient().disconnect();
  } catch {
    // No client was ever created — nothing to close.
  }
});

const send = (
  app: Awaited<ReturnType<typeof buildApp>>["app"],
  payload: Record<string, unknown>,
) =>
  app.inject({
    method: "POST",
    url: `/chat/conversations/${CONV}/messages`,
    headers: { ...auth, "content-type": "application/json" },
    payload,
  });

const countQueries = (db: ReturnType<typeof fakeDb>) =>
  db.calls.filter((c) => /SELECT count\(\*\)::int AS n/i.test(c.text));

// ── 1. A validated forward is stored with the server-owned stamp ──

test("a forward with a live source is accepted and stamped forwardedFromMessageId", async () => {
  const { app, db } = await buildApp();
  try {
    const res = await send(app, { text: "look at this", forwardOfMessageId: "src_1" });
    assert.equal(res.statusCode, 201, res.body);
    assert.equal(db.inserted.length, 1);
    assert.equal(
      (db.inserted[0].metadata as Record<string, unknown>).forwardedFromMessageId,
      "src_1",
    );
    // The window was consulted exactly once for this forward.
    assert.equal(countQueries(db).length, 1);
  } finally {
    await app.close();
  }
});

// ── 2. A forged or stale source name is a definite refusal ──

test("a forward whose source does not resolve is refused 400 FORWARD_SOURCE_UNAVAILABLE", async () => {
  const { app, db } = await buildApp({ forwardSourceAvailable: false });
  try {
    const res = await send(app, { text: "look at this", forwardOfMessageId: "ghost" });
    assert.equal(res.statusCode, 400, res.body);
    const body = res.json() as { ok: boolean; code?: string };
    assert.equal(body.ok, false);
    assert.equal(body.code, "FORWARD_SOURCE_UNAVAILABLE");
    assert.equal(db.inserted.length, 0, "a refused forward is never stored");
  } finally {
    await app.close();
  }
});

// ── 3. The cap refuses the burst with the definite denial code ──

test("the 11th forward in the window is refused 429 FORWARD_LIMIT_REACHED with nothing stored", async () => {
  const { app, db } = await buildApp({ forwardCountInWindow: FORWARD_CAP });
  try {
    const res = await send(app, { text: "burst", forwardOfMessageId: "src_1" });
    assert.equal(res.statusCode, 429, res.body);
    const body = res.json() as { ok: boolean; code?: string };
    assert.equal(body.ok, false);
    assert.equal(body.code, "FORWARD_LIMIT_REACHED");
    assert.equal(db.inserted.length, 0, "a capped forward is never stored");
  } finally {
    await app.close();
  }
});

test("one forward under the cap proceeds", async () => {
  const { app, db } = await buildApp({ forwardCountInWindow: FORWARD_CAP - 1 });
  try {
    const res = await send(app, { text: "sharing to a friend", forwardOfMessageId: "src_1" });
    assert.equal(res.statusCode, 201, res.body);
    assert.equal(db.inserted.length, 1);
  } finally {
    await app.close();
  }
});

// ── 4. The cap is forwarding-only: normal sends never consult it ──

test("a normal text send is unaffected and never runs the window count", async () => {
  const { app, db } = await buildApp({ forwardCountInWindow: FORWARD_CAP });
  try {
    const res = await send(app, { text: "just a message" });
    assert.equal(res.statusCode, 201, res.body);
    assert.equal(db.inserted.length, 1);
    assert.equal(countQueries(db).length, 0, "the cap is forwarding-only");
  } finally {
    await app.close();
  }
});

// ── 5. Retry safety: an accepted forward's replay bypasses the cap ──

test("an idempotent replay of a forward returns the original even at the cap", async () => {
  const { app, db } = await buildApp({
    forwardCountInWindow: FORWARD_CAP,
    replayRow: { id: "msg_orig", body: "already sent" },
  });
  try {
    const res = await send(app, {
      text: "already sent",
      forwardOfMessageId: "src_1",
      clientMessageId: "cm_1",
    });
    // The replay lookup runs before the cap: a dropped-response retry of a
    // forward the server already accepted is not a false refusal.
    assert.equal(res.statusCode, 201, res.body);
    assert.equal(db.inserted.length, 0, "the replay returns the stored row");
    const body = res.json() as { ok: boolean; message?: { id: string } };
    assert.equal(body.message?.id, "msg_orig");
  } finally {
    await app.close();
  }
});