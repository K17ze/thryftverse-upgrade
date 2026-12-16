/**
 * Chat push identity — the fan-out carries who wrote and what it
 * says, and the lock-screen preview policy still decides what is displayed.
 *
 * Registers the real `registerChatRoutes` module against a minimal Fastify
 * app with a fake `pg.Pool` (the chat.dmPrivacy harness pattern), capturing
 * every `queueUserNotification` input the fan-out sites produce:
 *
 *   POST /chat/conversations/:cid/messages — text / media / voice / poll sends
 *   POST /chat/dm                          — DM-created signal
 *   POST /chat/groups                      — group-added signal
 *
 * Contract under test:
 *  - The push TITLE carries the sender's identity (display name first,
 *    username fallback, neutral 'Someone' when the row is missing) and the
 *    fan-out passes `actorUserId` + the sender's avatar as `imageUrl` — the
 *    streaming live_started convention. The in-app feed resolves the actor's
 *    live name/avatar from `actor_user_id`, so the queued row is the anchor.
 *  - The push BODY carries the message preview: the text for text sends,
 *    the poll question for polls, and an honest type descriptor for
 *    messages with no previewable body (media-only, voice, document) —
 *    never a fabricated preview.
 *  - The sibling fan-outs (DM-created, group-added) carry no message
 *    content: the sender/creator still leads the title with actorUserId +
 *    avatar on the queue, and the body is an honest description of the
 *    event — the group title (a real row) for group-adds, a plain event
 *    line for DMs. Pending DM requests notify nobody.
 *  - The preview policy composition: `projectPushPreview` (the same
 *    projection pushHandler applies at send time) keeps the sender title
 *    under 'sender_only' and replaces both under 'hidden' — so a recipient
 *    who restricted previews never sees message content on the lock screen,
 *    and one who allows them sees sender + preview.
 *  - Suppression paths are unchanged: a muted, archived, or
 *    request-pending recipient is notified by nobody, and the whole fan-out
 *    (including the sender-identity lookup) is skipped when every recipient
 *    is suppressed.
 */

import assert from "node:assert/strict";
import test, { after } from "node:test";
import Fastify from "fastify";
import type { Pool, QueryResult, QueryResultRow } from "pg";
import type { Redis } from "ioredis";
import { registerChatRoutes } from "./chat.js";
import { getRedisClient } from "../lib/redisClient.js";
import { projectPushPreview } from "../lib/workerHelpers.js";

const ME = "user-me";
const OTHER = "user-other";
const CONV = "conv-1";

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

interface FakeDbOptions {
  /** Conversation type returned by the access check. */
  conversationType?: "dm" | "group";
  /** The sender's users row returned by the identity lookup. */
  sender?: { display_name: string | null; username: string; avatar: string | null } | null;
  /** Per-recipient suppression states for the notifiable filter. */
  suppressedRecipientIds?: string[];
  /** The recipient's allow_messages_from setting (DM-created route). */
  recipientAllowMessages?: "everyone" | "following" | "nobody";
  /** Makes the sender-identity lookup fail — the group fan-out must degrade
   *  to the neutral label instead of failing a committed creation. */
  senderLookupFails?: boolean;
}

function fakeDb(options: FakeDbOptions = {}) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const conversationType = options.conversationType ?? "dm";
  const sender = options.sender === undefined
    ? { display_name: "Sarah Connor", username: "sarah", avatar: "https://cdn.example/sarah.jpg" }
    : options.sender;
  const suppressedRecipientIds = new Set(options.suppressedRecipientIds ?? []);

  const queryFn = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> => {
    calls.push({ text, params });

    const ok = <T2 extends QueryResultRow>(rows: T2[]): QueryResult<T> =>
      ({ rows: rows as unknown as T[], rowCount: rows.length }) as QueryResult<T>;

    // ── Sender identity lookup (the push fan-out) ──
    if (/SELECT display_name, username, avatar FROM users/i.test(text)) {
      if (options.senderLookupFails) {
        throw new Error("identity lookup unavailable");
      }
      return ok(sender ? [sender] : []);
    }

    // ── Recipient privacy setting (DM-created route) ──
    if (/SELECT allow_messages_from FROM users/i.test(text)) {
      return ok([{ allow_messages_from: options.recipientAllowMessages ?? "everyone" }]);
    }

    // ── Recipient suppression states (mute / archive / request state) ──
    if (/FROM chat_conversation_user_state\s+WHERE conversation_id = \$1 AND user_id = ANY/i.test(text)) {
      return ok(
        [...suppressedRecipientIds].map((user_id) => ({
          user_id,
          is_muted: true,
          is_archived: false,
          request_status: null,
        })),
      );
    }

    // ── Author-mute relationship states ──
    if (/FROM user_relationship_states/i.test(text)) {
      return ok([]);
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
              owner_id: ME,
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

    // ── Message INSERT ──
    if (/INSERT INTO chat_messages\b/i.test(text)) {
      const [id] = params as [string];
      return ok([{ id, created_at: "2026-01-05T00:00:00.000Z" }]);
    }

    // ── Media asset resolution (media/voice/document sends) ──
    if (/FROM media_assets WHERE canonical_url/i.test(text)) {
      const [uri] = params as [string];
      const kind = /\.(jpg|jpeg|png|webp|heic)$/i.test(uri)
        ? "image"
        : /\.(mp4|mov|webm)$/i.test(uri)
          ? "video"
          : /\.(m4a|ogg|mp3|wav|webm)$/i.test(uri)
            ? "audio"
            : "document";
      return ok([{
        id: "asset_1",
        owner_id: ME,
        canonical_url: uri,
        status: "ready",
        media_kind: kind,
        poster_url: null,
      }]);
    }

    return ok([]);
  };

  const db = {
    calls,
    query: queryFn,
    // The DM-created and group-created routes run inside a transaction —
    // the same dispatcher serves the client so their queries are captured
    // by the same call log.
    connect: async () => ({
      query: queryFn,
      release: () => undefined,
    }),
  };
  return db;
}

/**
 * A permissive Redis stub for the send path's risk evaluation.
 *
 * `evaluateRisk` fails safe: with no reachable Redis the rule engine reports
 * `unavailable`, the policy maps that to `manual_review`, and the fan-out is
 * suppressed — by design ("unavailable evaluations never collapse to allow").
 * A unit test that wants to observe the fan-out therefore needs an evaluation
 * that COMPLETES: this stub answers every command the rule engine issues with
 * zero velocity counts, so the engine evaluates the message on a clean slate
 * and decides `allow`. It is deliberately not a Redis simulation — only the
 * call surface the engine touches is faked.
 */
function fakeRedis(): Redis {
  const makePipeline = (): Redis => {
    const commands: unknown[] = [];
    const proxy: Record<string, unknown> = new Proxy({}, {
      get(_target, prop: string) {
        if (prop === "exec") return async () => commands.map(() => [null, 0]);
        // Awaiting the pipeline itself must not hang.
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
      Object.assign(new Error(message), { code, statusCode: code.endsWith("_NOT_FOUND") ? 404 : 400 }),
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

// ── 1. Sender identity on the push ──

test("the chat push carries the sender's display name as the title, with actorUserId and avatar", async () => {
  const { app, queued } = await buildApp();
  try {
    const res = await send(app, { text: "See you at 5" });
    assert.notEqual(res.statusCode, 403, res.body);
    assert.equal(queued.length, 1);
    const note = queued[0];
    assert.equal(note.userId, OTHER);
    assert.equal(note.title, "Sarah Connor");
    assert.equal(note.actorUserId, ME);
    assert.equal(note.imageUrl, "https://cdn.example/sarah.jpg");
    assert.equal(note.eventType, "chat_message");
    assert.deepEqual(note.route, { screen: "Chat", params: { conversationId: CONV } });
  } finally {
    await app.close();
  }
});

test("the sender label falls back to username, then to a neutral name when the row is missing", async () => {
  const noDisplayName = await buildApp({
    sender: { display_name: null, username: "sarah_j", avatar: null },
  });
  try {
    await send(noDisplayName.app, { text: "hello" });
    assert.equal(noDisplayName.queued[0].title, "sarah_j");
    assert.equal(noDisplayName.queued[0].imageUrl, undefined);
  } finally {
    await noDisplayName.app.close();
  }

  const missingRow = await buildApp({ sender: null });
  try {
    await send(missingRow.app, { text: "hello" });
    // No fabricated identity: a neutral label, no avatar, send unaffected.
    assert.equal(missingRow.queued[0].title, "Someone");
    assert.equal(missingRow.queued[0].imageUrl, undefined);
  } finally {
    await missingRow.app.close();
  }
});

// ── 2. Message preview on the push body ──

test("a text send previews the message text in the push body", async () => {
  const { app, queued } = await buildApp();
  try {
    await send(app, { text: "The invoice is attached" });
    assert.equal(queued[0].body, "The invoice is attached");
  } finally {
    await app.close();
  }
});

test("a long text preview is collapsed to one line and capped", async () => {
  const { app, queued } = await buildApp();
  try {
    const long = `line one\n${"x".repeat(300)}`;
    await send(app, { text: long });
    const body = queued[0].body;
    assert.ok(!body.includes("\n"), "preview must be a single line");
    assert.ok(body.length <= 200, `preview must be capped, got ${body.length}`);
    assert.ok(body.endsWith("…"), "a truncated preview ends with an ellipsis");
    assert.ok(body.startsWith("line one x"), "the preview keeps the message's start");
  } finally {
    await app.close();
  }
});

test("messages without a previewable body name their type instead of fabricating content", async () => {
  const cases: Array<{ payload: Record<string, unknown>; expected: string }> = [
    { payload: { type: "image", mediaUri: "https://cdn.example/media/a.jpg" }, expected: "Sent a photo" },
    { payload: { type: "video", mediaUri: "https://cdn.example/media/b.mp4" }, expected: "Sent a video" },
    { payload: { type: "voice", mediaUri: "https://cdn.example/media/c.m4a", metadata: { durationMs: 5000, container: "m4a", codec: "mp3" } }, expected: "Sent a voice message" },
    { payload: { type: "document", mediaUri: "https://cdn.example/media/d.pdf" }, expected: "Sent a document" },
    { payload: { type: "poll", metadata: { question: "Which colorway?", options: ["Black", "Cream"] } }, expected: "Poll: Which colorway?" },
  ];
  for (const { payload, expected } of cases) {
    const { app, queued } = await buildApp();
    try {
      const res = await send(app, payload);
      assert.notEqual(res.statusCode, 400, `${JSON.stringify(payload)}: ${res.body}`);
      assert.equal(queued.length, 1, JSON.stringify(payload));
      assert.equal(queued[0].body, expected);
    } finally {
      await app.close();
    }
  }
});

// ── 3. The preview policy composition (what pushHandler projects) ──

test("the preview policy keeps the sender identity and gates the content", async () => {
  const { app, queued } = await buildApp();
  try {
    await send(app, { text: "Here is the tracking number" });
    const { title, body } = queued[0];

    // 'full' (the default) — sender + preview, exactly as queued.
    assert.deepEqual(projectPushPreview(title, body, "full"), { title, body });
    // 'sender_only' — the title (the sender) survives; the content does not.
    assert.deepEqual(projectPushPreview(title, body, "sender_only"), {
      title: "Sarah Connor",
      body: "New message",
    });
    // 'hidden' — both replaced; nothing about the sender or the message.
    assert.deepEqual(projectPushPreview(title, body, "hidden"), {
      title: "New notification",
      body: "Tap to view",
    });
  } finally {
    await app.close();
  }
});

// ── 4. Suppression paths unchanged ──

test("a muted recipient is notified by nobody and the fan-out lookup is skipped", async () => {
  const { app, db, queued } = await buildApp({ suppressedRecipientIds: [OTHER] });
  try {
    const res = await send(app, { text: "hello" });
    assert.notEqual(res.statusCode, 403, res.body);
    // The message still lands — suppression is a notification concern.
    assert.equal(
      db.calls.filter((c) => /INSERT INTO chat_messages\b/i.test(c.text)).length,
      1,
    );
    assert.equal(queued.length, 0);
    // The whole fan-out block is skipped: no sender-identity lookup either.
    assert.equal(
      db.calls.filter((c) => /SELECT display_name, username, avatar FROM users/i.test(c.text)).length,
      0,
    );
  } finally {
    await app.close();
  }
});

test("a group send carries the same sender identity and preview", async () => {
  const { app, queued } = await buildApp({ conversationType: "group" });
  try {
    const res = await send(app, { text: "Dinner at 7?" });
    assert.notEqual(res.statusCode, 403, res.body);
    assert.equal(queued.length, 1);
    // One grammar for DMs and groups: the title is the sender, the body the
    // preview. The conversation identity rides the route and thread id.
    assert.equal(queued[0].title, "Sarah Connor");
    assert.equal(queued[0].body, "Dinner at 7?");
    assert.equal(queued[0].actorUserId, ME);
  } finally {
    await app.close();
  }
});

// ── 5. The sibling fan-outs: DM-created and group-added ──
// The e8010dc41 wave flagged these as identity-less siblings. They carry no
// message content, so the grammar is: the sender/creator in the title,
// actorUserId + avatar on the queue, and an honest event body — never a
// fabricated message preview.

const createDm = (
  app: Awaited<ReturnType<typeof buildApp>>["app"],
  payload: Record<string, unknown> = { recipientUserId: OTHER },
) =>
  app.inject({
    method: "POST",
    url: "/chat/dm",
    headers: { ...auth, "content-type": "application/json" },
    payload,
  });

const createGroup = (
  app: Awaited<ReturnType<typeof buildApp>>["app"],
  payload: Record<string, unknown>,
) =>
  app.inject({
    method: "POST",
    url: "/chat/groups",
    headers: { ...auth, "content-type": "application/json" },
    payload,
  });

test("the DM-created push carries the initiator's identity, not an anonymous 'someone'", async () => {
  const { app, queued } = await buildApp();
  try {
    const res = await createDm(app);
    assert.equal(res.statusCode, 201, res.body);
    assert.equal(queued.length, 1);
    const note = queued[0];
    assert.equal(note.userId, OTHER);
    assert.equal(note.title, "Sarah Connor");
    assert.equal(note.body, "Started a conversation with you.");
    assert.equal(note.actorUserId, ME);
    assert.equal(note.imageUrl, "https://cdn.example/sarah.jpg");
    assert.equal(note.eventType, "chat_message");
    assert.deepEqual(note.route, { screen: "Chat", params: { conversationId: note.payload?.conversationId } });
    assert.equal((note.payload as { event?: string }).event, "chat_dm_created");
  } finally {
    await app.close();
  }
});

test("the DM-created push falls back to a neutral label when the users row is missing", async () => {
  const { app, queued } = await buildApp({ sender: null });
  try {
    const res = await createDm(app);
    assert.equal(res.statusCode, 201, res.body);
    // No fabricated identity: a neutral label, no avatar, creation unaffected.
    assert.equal(queued.length, 1);
    assert.equal(queued[0].title, "Someone");
    assert.equal(queued[0].imageUrl, undefined);
  } finally {
    await app.close();
  }
});

test("a pending DM request (recipient allow_messages_from = nobody) notifies nobody", async () => {
  const { app, queued } = await buildApp({ recipientAllowMessages: "nobody" });
  try {
    const res = await createDm(app);
    assert.equal(res.statusCode, 201, res.body);
    // Pending requests land in the Requests inbox, not as pushes.
    assert.equal(queued.length, 0);
  } finally {
    await app.close();
  }
});

test("the group-added push carries the creator's identity and names the group", async () => {
  const { app, queued } = await buildApp();
  try {
    const res = await createGroup(app, { title: "Sneakerheads", memberIds: [OTHER] });
    assert.equal(res.statusCode, 201, res.body);
    assert.equal(queued.length, 1);
    const note = queued[0];
    assert.equal(note.userId, OTHER);
    assert.equal(note.title, "Sarah Connor");
    // The group title is a real row, not a fabrication — it is the
    // informative content of this event, the way a preview is for a message.
    assert.equal(note.body, "Added you to Sneakerheads.");
    assert.equal(note.actorUserId, ME);
    assert.equal(note.imageUrl, "https://cdn.example/sarah.jpg");
    assert.equal(note.eventType, "chat_message");
    assert.equal((note.payload as { event?: string }).event, "chat_group_added");
  } finally {
    await app.close();
  }
});

test("a group with no other members skips the fan-out and its identity lookup", async () => {
  const { app, db, queued } = await buildApp();
  try {
    const res = await createGroup(app, { title: "Solo" });
    assert.equal(res.statusCode, 201, res.body);
    assert.equal(queued.length, 0);
    // The sender lookup only runs when there is someone to notify.
    assert.equal(
      db.calls.filter((c) => /SELECT display_name, username, avatar FROM users/i.test(c.text)).length,
      0,
    );
  } finally {
    await app.close();
  }
});
test("a failed creator-identity lookup degrades the group fan-out instead of failing the committed creation", async () => {
  const { app, queued } = await buildApp({ senderLookupFails: true });
  try {
    const res = await createGroup(app, { title: "Sneakerheads", memberIds: [OTHER] });
    // The group is created — the response is not a 500 over a cosmetic
    // post-commit read.
    assert.equal(res.statusCode, 201, res.body);
    assert.equal(queued.length, 1);
    // The neutral label the resolver itself uses for a missing row — no
    // fabricated identity, no avatar.
    assert.equal(queued[0].title, "Someone");
    assert.equal(queued[0].imageUrl, undefined);
    assert.equal(queued[0].body, "Added you to Sneakerheads.");
  } finally {
    await app.close();
  }
});
