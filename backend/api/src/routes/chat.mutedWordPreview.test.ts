/**
 * Receiver-side muted words — push/in-app preview suppression (wave 98).
 *
 * Registers the real `registerChatRoutes` module against a minimal Fastify
 * app with a fake `pg.Pool` (the chat.dmPrivacy harness pattern), capturing
 * every `queueUserNotification` input the fan-out produces:
 *
 *   POST /chat/conversations/:cid/messages — text sends
 *
 * Contract under test:
 *  - A receiver whose muted words the message body hits gets the NEUTRAL
 *    preview line ("New message") on the queued notification — the lock
 *    screen never previews muted content. The notification still fires and
 *    the title still carries the sender: muting hides CONTENT, never the
 *    sender's existence.
 *  - A receiver with no muted words (or a non-matching list) gets the full
 *    text preview — the default 'full' policy behavior is unchanged.
 *  - Per-recipient: in a thread with several notifiable receivers, the
 *    suppression is decided per person, not per message.
 *  - A message with no previewable body (media-only) keeps its honest type
 *    descriptor — "Sent a photo" names the kind, it is not content, and it
 *    is not suppressible.
 *  - The matcher itself: case-insensitive substring fold, empty list and
 *    null text never match (lib/chatMutedWords).
 */

import assert from "node:assert/strict";
import test, { after } from "node:test";
import Fastify from "fastify";
import type { Pool, QueryResult, QueryResultRow } from "pg";
import type { Redis } from "ioredis";
import { registerChatRoutes } from "./chat.js";
import { getRedisClient } from "../lib/redisClient.js";
import { messageMatchesMutedWords } from "../lib/chatMutedWords.js";

const ME = "user-me";
const OTHER = "user-other";
const THIRD = "user-third";
const CONV = "conv-1";

interface QueuedNotification {
  userId: string;
  title: string;
  body: string;
}

interface FakeDbOptions {
  /** Participants returned for the thread (sender first). */
  participants?: string[];
  /** Per-recipient muted word lists. */
  recipientMutedWords?: Record<string, string[]>;
}

function fakeDb(options: FakeDbOptions = {}) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const participants = options.participants ?? [ME, OTHER];
  const recipientMutedWords = options.recipientMutedWords ?? {};

  const queryFn = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> => {
    calls.push({ text, params });

    const ok = <T2 extends QueryResultRow>(rows: T2[]): QueryResult<T> =>
      ({ rows: rows as unknown as T[], rowCount: rows.length }) as QueryResult<T>;

    // ── Recipient muted words (the preview suppression lookup) ──
    if (/SELECT id, muted_words FROM users WHERE id = ANY/i.test(text)) {
      const ids = (params as [string[]])[0] ?? [];
      return ok(
        ids.map((id) => ({ id, muted_words: recipientMutedWords[id] ?? [] })),
      );
    }

    // ── Sender identity lookup ──
    if (/SELECT display_name, username, avatar FROM users/i.test(text)) {
      return ok([{ display_name: "Sarah", username: "sarah", avatar: null }]);
    }

    // ── Recipient privacy + request state ──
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
      return ok([{ user_id: participants.find((p) => p !== ME) ?? OTHER }]);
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
      return ok(participants.map((user_id) => ({ user_id })));
    }

    // ── Sender's own request state ──
    if (/SELECT request_status FROM chat_conversation_user_state/i.test(text)) {
      return ok([]);
    }

    // ── Idempotency replay lookup ──
    if (/FROM chat_messages\s+WHERE conversation_id = \$1\s+AND sender_user_id/i.test(text)) {
      return ok([]);
    }

    // ── Forward source validation ──
    if (/FROM chat_messages src/i.test(text)) {
      return ok([]);
    }

    // ── Forward window count ──
    if (/SELECT count\(\*\)::int AS n/i.test(text)) {
      return ok([{ n: 0 }]);
    }

    // ── Message INSERT ──
    if (/INSERT INTO chat_messages\b/i.test(text)) {
      const [id] = params as [string];
      return ok([{ id, created_at: "2026-01-05T00:00:00.000Z" }]);
    }

    // ── Media asset resolution ──
    if (/FROM media_assets WHERE canonical_url/i.test(text)) {
      return ok([{
        id: "asset_1",
        owner_id: ME,
        canonical_url: (params as [string])[0],
        status: "ready",
        media_kind: "image",
        poster_url: null,
      }]);
    }

    return ok([]);
  };

  const db = {
    calls,
    query: queryFn,
    connect: async () => ({
      query: queryFn,
      release: () => undefined,
    }),
  };
  return db;
}

/** The permissive risk stub the chat.pushIdentity harness uses — the engine
 *  evaluates on a clean slate and decides `allow`, so the fan-out runs. */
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
  const queued: QueuedNotification[] = [];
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
    queueUserNotification: async (input) => {
      queued.push(input as QueuedNotification);
      return "notif_test";
    },
  });

  await app.ready();
  return { app, db, queued };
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

// ── The matcher itself ──

test("the muted-word matcher folds case and treats empty inputs as no match", () => {
  assert.equal(messageMatchesMutedWords("This comes with a WARRANTY card", ["warranty"]), true);
  assert.equal(messageMatchesMutedWords("totally fine", ["warranty"]), false);
  assert.equal(messageMatchesMutedWords("anything", []), false);
  assert.equal(messageMatchesMutedWords(null, ["warranty"]), false);
  assert.equal(messageMatchesMutedWords(undefined, undefined), false);
  assert.equal(messageMatchesMutedWords("wholesale prices", ["sale"]), true, "substring fold — 'sale' hides 'wholesale'");
});

// ── 1. A muted receiver gets the neutral preview, sender identity intact ──

test("a receiver whose muted word the body hits gets the neutral preview with the sender title", async () => {
  const { app, queued } = await buildApp({
    recipientMutedWords: { [OTHER]: ["warranty"] },
  });
  try {
    const res = await send(app, { text: "This comes with a WARRANTY card" });
    assert.equal(res.statusCode, 201, res.body);
    const forOther = queued.filter((n) => n.userId === OTHER);
    assert.equal(forOther.length, 1);
    assert.equal(forOther[0].body, "New message");
    // Muting hides CONTENT, never the sender's existence: the notification
    // fires and the title still carries who wrote.
    assert.equal(forOther[0].title, "Sarah");
  } finally {
    await app.close();
  }
});

// ── 2. The default policy is unchanged for everyone else ──

test("a receiver with no muted words gets the full text preview", async () => {
  const { app, queued } = await buildApp({
    recipientMutedWords: { [OTHER]: ["refund"] },
  });
  try {
    const res = await send(app, { text: "Hey, is this still available?" });
    assert.equal(res.statusCode, 201, res.body);
    const forOther = queued.filter((n) => n.userId === OTHER);
    assert.equal(forOther[0].body, "Hey, is this still available?");
  } finally {
    await app.close();
  }
});

// ── 3. Suppression is per-recipient, not per-message ──

test("in a thread with several receivers the muted one is neutral while the others keep the preview", async () => {
  const { app, queued } = await buildApp({
    participants: [ME, OTHER, THIRD],
    recipientMutedWords: { [OTHER]: ["warranty"], [THIRD]: [] },
  });
  try {
    const res = await send(app, { text: "the WARRANTY terms apply" });
    assert.equal(res.statusCode, 201, res.body);
    const other = queued.find((n) => n.userId === OTHER);
    const third = queued.find((n) => n.userId === THIRD);
    assert.equal(other?.body, "New message");
    assert.equal(third?.body, "the WARRANTY terms apply");
  } finally {
    await app.close();
  }
});

// ── 4. Content-free previews name the kind — nothing to suppress ──

test("a media-only message keeps its honest type descriptor even for a muted receiver", async () => {
  const { app, queued } = await buildApp({
    recipientMutedWords: { [OTHER]: ["photo"] },
  });
  try {
    const res = await send(app, {
      type: "image",
      mediaUri: "https://cdn.example/media/photo.jpg",
    });
    assert.equal(res.statusCode, 201, res.body);
    const forOther = queued.find((n) => n.userId === OTHER);
    // "Sent a photo" names the message kind — it is not content, and the
    // receiver's list does not suppress what the message does not say.
    assert.equal(forOther?.body, "Sent a photo");
  } finally {
    await app.close();
  }
});