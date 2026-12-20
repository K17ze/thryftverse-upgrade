/**
 * Chat message metadata is written by the server — media posters and shared
 * listings.
 *
 * Registers the real `registerChatRoutes` module against a minimal Fastify
 * app with a fake `pg.Pool`, exercising the actual route logic:
 *
 *   POST /chat/conversations/:cid/messages — media send (video/voice)
 *   GET  /chat/conversations/:cid/messages — serialization poster backfill
 *   GET  /chat/conversations/:cid/media    — shared-media listing
 *
 * Contract under test:
 *  - a canonical `/media/` video URI is resolved against media_assets BEFORE
 *    the chat_messages INSERT (a failed lookup leaves no orphan row);
 *  - the resolved asset's `metadata->>'posterUrl'` is merged into message
 *    metadata as `posterUri` so image-context bubbles never receive the HLS
 *    playlist;
 *  - voice messages reject non-audio assets;
 *  - legacy video messages without `posterUri` are backfilled via
 *    chat_message_attachments → media_assets on both read paths.
 *
 * The second contract is the same rule applied to the shared-listing card
 * (lib/listingChatCardFacts.ts):
 *  - a send that names a listing stores the title, price, sold state, cover and
 *    seller standing the database holds, not the values the sending app claimed;
 *  - a send that names a listing stores the title, price, sold state, cover and
 *    seller standing the database holds, not the values the sending app claimed;
 *  - every shared card is re-read from the listings table on read, in one batch, so
 *    a card states what the item and its seller are now rather than what was true
 *    when the card was written;
 *  - when that read cannot be made, the card keeps the copy both people were shown
 *    instead of disappearing from the conversation it is part of.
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
const VIDEO_ASSET = "asset-video-1";
const VIDEO_URI = "https://cdn.test/media/asset-video-1/master.m3u8";
const POSTER_URL = "https://cdn.test/media/asset-video-1/poster.jpg";
const AUDIO_URI = "https://cdn.test/media/asset-video-1/audio.m4a";

const LISTING_ID = "listing-1";
const SELLER_NAME = "vintage_leeds";
/**
 * What the listings table actually holds for the item the test shares: £42.00,
 * sold, cover on a video poster, 12 published reviews averaging 4.6. The send in
 * test 7 claims a different title, price, sold state and standing; the point of
 * the test is that the claimed values are not what gets stored.
 */
const LISTING_ROW = {
  id: LISTING_ID,
  title: "Carhartt WIP Chase Collar Chore Jacket",
  price_gbp: "42.00",
  original_price_gbp: "180.00",
  brand: "Carhartt WIP",
  size: "M",
  condition: "Used — Excellent",
  status: "sold",
  seller_id: OTHER,
  seller_username: SELLER_NAME,
  cover_image: "https://cdn.test/listing-1/cover.jpg",
  avg_rating: "4.60",
  review_count: "12",
};

/** A second listing in the same conversation, with its own current facts. Read tests
 *  use it to prove one batch serves every card in the page. */
const LISTING_ID_2 = "listing-2";
const LISTING_ROW_2 = {
  id: LISTING_ID_2,
  title: "Barbour Bedale Waxed Cotton Jacket",
  price_gbp: "139.50",
  original_price_gbp: null,
  brand: "Barbour",
  size: "L",
  condition: "Used — Good",
  status: "available",
  seller_id: OTHER,
  seller_username: SELLER_NAME,
  cover_image: "https://cdn.test/listing-2/cover.jpg",
  avg_rating: "4.90",
  review_count: "208",
};

interface FakeAsset {  id: string;
  owner_id: string;
  canonical_url: string;
  status: string;
  media_kind: string;
  poster_url: string | null;
}

interface FakeDbOptions {
  /** Assets keyed by canonical_url — drives the pre-insert ownership check. */
  assets?: Map<string, FakeAsset>;
  /** Poster resolved via chat_message_attachments → media_assets joins. */
  attachmentPosters?: Map<string, string>;
  /** Live attachments visible to a user: `${messageId}|${assetId}|${userId}`. */
  forwardableAttachments?: Set<string>;
  /** Listings keyed by id — drives the shared-listing card fact lookup. */
  listings?: Map<string, Record<string, unknown>>;
  /** When true the card-facts read fails outright, the way an older schema without
   *  the review lifecycle tables or listing_images would fail it. */
  listingFactsUnavailable?: boolean;
}

function fakeDb(options: FakeDbOptions = {}) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const assets = options.assets ?? new Map<string, FakeAsset>();
  const attachmentPosters = options.attachmentPosters ?? new Map<string, string>();
  const listings = options.listings ?? new Map<string, Record<string, unknown>>();
  const members = new Set([ME, OTHER]);
  const messages = new Map<string, Record<string, unknown>>();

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

      // ── Media asset canonical-URL lookup (pre-insert validation) ──
      if (/FROM media_assets WHERE canonical_url = \$1/i.test(text)) {
        const asset = assets.get(String(params?.[0]));
        return ok(asset ? [asset] : []);
      }

      // ── Forward source check: attachment ⋈ message ⋈ membership ──
      if (/JOIN chat_members cm ON cm\.conversation_id = m\.conversation_id/i.test(text)) {
        const [messageId, assetId, userId] = params as [string, string, string];
        const visible = options.forwardableAttachments?.has(`${messageId}|${assetId}|${userId}`) ?? false;
        return ok(visible ? [{ "?column?": 1 }] : []);
      }

      // ── Forward source validation (wave 98): the named source message is
      // live and sits in a conversation the sender belongs to. The same
      // forwardableAttachments set models visibility — an entry for this
      // message+user means the sender can see the source. ──
      if (/FROM chat_messages src/i.test(text)) {
        const [messageId, userId] = params as [string, string];
        const visible = [...(options.forwardableAttachments ?? [])].some(
          (entry) => entry.startsWith(`${messageId}|`) && entry.endsWith(`|${userId}`),
        );
        return ok(visible ? [{ id: messageId }] : []);
      }

      // ── Conversation access: chat_conversations ⋈ chat_members ──
      if (/INNER JOIN chat_members/.test(text)) {
        const [conversationId, userId] = params as [string, string];
        const allowed = conversationId === CONV && members.has(userId);
        return ok(
          allowed
            ? [{ id: CONV, type: "dm", title: null, owner_id: ME, item_id: null }]
            : [],
        );
      }

      // ── DM recipient lookup ──
      if (/FROM chat_members\s+WHERE conversation_id = \$1 AND user_id <> \$2/i.test(text)) {
        return ok([{ user_id: OTHER }]);
      }

      // ── Participant list (listChatParticipantIds) ──
      if (/FROM chat_members\s+WHERE conversation_id = \$1\s+ORDER BY joined_at/i.test(text)) {
        return ok([{ user_id: ME }, { user_id: OTHER }]);
      }

      // ── Message INSERT — capture the stored row ──
      if (/INSERT INTO chat_messages\b/i.test(text)) {
        const [id, conversationId, senderId, body, ciphertext, keyVersion, metadataJson, clientMessageId, replyTo] =
          params as [string, string, string, string, string | null, number | null, string, string | null, string | null];
        const row = {
          id,
          conversation_id: conversationId,
          sender_type: "user",
          sender_user_id: senderId,
          sender_bot_id: null,
          body,
          body_ciphertext: ciphertext,
          key_version: keyVersion,
          metadata: metadataJson ? JSON.parse(metadataJson) : {},
          created_at: "2026-01-05T00:00:00.000Z",
          client_message_id: clientMessageId,
          reply_to_message_id: replyTo,
          deleted_for_everyone_at: null,
          edit_version: 0,
          edited_at: null,
        };
        messages.set(id, row);
        return ok([{ id, created_at: row.created_at }]);
      }

      // ── Attachment INSERT ──
      if (/INSERT INTO chat_message_attachments/i.test(text)) {
        return ok([]);
      }

      // ── Message list (GET messages) ──
      if (/FROM chat_messages m\s+WHERE m\.conversation_id = \$1/i.test(text)) {
        return ok([...messages.values()]);
      }

      // ── Attachment → media_assets poster join (backfill) ──
      if (/FROM chat_message_attachments att\s+JOIN media_assets ma/i.test(text)) {
        const ids = (params?.[0] as string[]) ?? [];
        const rows = ids
          .filter((id) => attachmentPosters.has(id))
          .map((id) => ({ message_id: id, poster_url: attachmentPosters.get(id)! }));
        return ok(rows);
      }

      // ── Shared-listing card facts (lib/listingChatCardFacts) ──
      if (/FROM listings l\s+LEFT JOIN users u/i.test(text)) {
        if (options.listingFactsUnavailable) {
          throw new Error('relation "listing_images" does not exist');
        }
        const ids = (params?.[0] as string[]) ?? [];
        const resolved = ids
          .map((id) => listings.get(id))
          .filter((row): row is Record<string, unknown> => Boolean(row));
        return ok(resolved);
      }

      return ok([]);
    },
  };
  return db;
}

async function buildApp(dbOptions: FakeDbOptions = {}) {
  const db = fakeDb(dbOptions);
  const app = Fastify();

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

after(() => {
  try {
    getRedisClient().disconnect();
  } catch {
    // No client was ever created — nothing to close.
  }
});

// ── 1. Video send: poster merged, insert happens after validation ──

test("POST messages with a canonical video URI merges posterUri into stored metadata", async () => {
  const { app, db } = await buildApp({
    assets: new Map([
      [VIDEO_URI, {
        id: VIDEO_ASSET,
        owner_id: ME,
        canonical_url: VIDEO_URI,
        status: "published",
        media_kind: "video",
        poster_url: POSTER_URL,
      }],
    ]),
  });
  try {
    const res = await app.inject({
      method: "POST",
      url: `/chat/conversations/${CONV}/messages`,
      headers: { ...auth, "content-type": "application/json" },
      payload: { type: "video", mediaUri: VIDEO_URI },
    });
    assert.notEqual(res.statusCode, 401, res.body);
    assert.notEqual(res.statusCode, 403, res.body);
    const body = res.json() as {
      ok: boolean;
      message?: { metadata?: Record<string, unknown> };
    };
    // Whether the send completes (201) or the risk engine downgrades it, the
    // INSERT's metadata param is the deterministic contract point.
    const insert = db.calls.find((c) => /INSERT INTO chat_messages\b/i.test(c.text));
    assert.ok(insert, "expected chat_messages INSERT");
    const stored = JSON.parse(String(insert.params?.[6])) as Record<string, unknown>;
    assert.equal(stored.mediaUri, VIDEO_URI);
    assert.equal(stored.mediaType, "video");
    assert.equal(stored.posterUri, POSTER_URL);
    if (body.message) {
      assert.equal(body.message.metadata?.posterUri, POSTER_URL);
    }
    // Attachment row binds the message to the video asset.
    const attach = db.calls.find((c) => /INSERT INTO chat_message_attachments/i.test(c.text));
    assert.ok(attach, "expected chat_message_attachments INSERT");
    assert.equal(attach.params?.[2], VIDEO_ASSET);
    assert.equal(attach.params?.[3], "video");
  } finally {
    await app.close();
  }
});

// ── 2. Validation before insert: unknown asset → 403, no orphan row ──

test("POST messages with an unknown canonical media URI returns 403 and inserts nothing", async () => {
  const { app, db } = await buildApp({ assets: new Map() });
  try {
    const res = await app.inject({
      method: "POST",
      url: `/chat/conversations/${CONV}/messages`,
      headers: { ...auth, "content-type": "application/json" },
      payload: { type: "video", mediaUri: VIDEO_URI },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(
      db.calls.some((c) => /INSERT INTO chat_messages\b/i.test(c.text)),
      false,
      "media validation must run before chat_messages INSERT — no orphan row",
    );
  } finally {
    await app.close();
  }
});

// ── 3. Validation before insert: wrong owner → 403, no orphan row ──

test("POST messages with a media asset owned by another user returns 403 and inserts nothing", async () => {
  const { app, db } = await buildApp({
    assets: new Map([
      [VIDEO_URI, {
        id: VIDEO_ASSET,
        owner_id: OTHER,
        canonical_url: VIDEO_URI,
        status: "published",
        media_kind: "video",
        poster_url: POSTER_URL,
      }],
    ]),
  });
  try {
    const res = await app.inject({
      method: "POST",
      url: `/chat/conversations/${CONV}/messages`,
      headers: { ...auth, "content-type": "application/json" },
      payload: { type: "video", mediaUri: VIDEO_URI },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(
      db.calls.some((c) => /INSERT INTO chat_messages\b/i.test(c.text)),
      false,
      "ownership check must run before chat_messages INSERT",
    );
  } finally {
    await app.close();
  }
});

// ── 3b. Forwarding media received in a thread the sender belongs to ──

const foreignVideo = (): Map<string, FakeAsset> => new Map([
  [VIDEO_URI, {
    id: VIDEO_ASSET,
    owner_id: OTHER,
    canonical_url: VIDEO_URI,
    status: "published",
    media_kind: "video",
    poster_url: POSTER_URL,
  }],
]);

async function forward(dbOptions: FakeDbOptions, forwardOfMessageId?: string) {
  const { app, db } = await buildApp(dbOptions);
  try {
    const res = await app.inject({
      method: "POST",
      url: `/chat/conversations/${CONV}/messages`,
      headers: { ...auth, "content-type": "application/json" },
      payload: { type: "video", mediaUri: VIDEO_URI, ...(forwardOfMessageId ? { forwardOfMessageId } : {}) },
    });
    return {
      status: res.statusCode,
      body: res.body,
      inserted: db.calls.some((c) => /INSERT INTO chat_messages\b/i.test(c.text)),
      attachment: db.calls.find((c) => /INSERT INTO chat_message_attachments/i.test(c.text)),
    };
  } finally {
    await app.close();
  }
}

test("forwarding another user's video from a message the sender can see is sent and binds the same asset", async () => {
  const result = await forward(
    { assets: foreignVideo(), forwardableAttachments: new Set([`msg-src|${VIDEO_ASSET}|${ME}`]) },
    "msg-src",
  );
  assert.notEqual(result.status, 403, result.body);
  assert.equal(result.inserted, true);
  assert.equal(result.attachment?.params?.[2], VIDEO_ASSET);
});

test("a forward naming a message the sender cannot see, or a different asset, is still refused", async () => {
  // Source message exists, but only for a user other than the sender.
  const notMember = await forward(
    { assets: foreignVideo(), forwardableAttachments: new Set([`msg-src|${VIDEO_ASSET}|${OTHER}`]) },
    "msg-src",
  );
  assert.equal(notMember.status, 403);
  assert.equal(notMember.inserted, false);

  // Sender can see msg-src, but it carries a different asset than the one claimed.
  const wrongAsset = await forward(
    { assets: foreignVideo(), forwardableAttachments: new Set([`msg-src|asset-other|${ME}`]) },
    "msg-src",
  );
  assert.equal(wrongAsset.status, 403);
  assert.equal(wrongAsset.inserted, false);
});

// ── 4. Voice send with a non-audio asset → 422, no orphan row ──

test("POST voice message whose asset is not audio-kind returns 422 and inserts nothing", async () => {
  const { app, db } = await buildApp({
    assets: new Map([
      [AUDIO_URI, {
        id: VIDEO_ASSET,
        owner_id: ME,
        canonical_url: AUDIO_URI,
        status: "published",
        media_kind: "video", // misclassified — the kind gate must reject it
        poster_url: POSTER_URL,
      }],
    ]),
  });
  try {
    const res = await app.inject({
      method: "POST",
      url: `/chat/conversations/${CONV}/messages`,
      headers: { ...auth, "content-type": "application/json" },
      payload: {
        type: "voice",
        mediaUri: AUDIO_URI,
        metadata: { durationMs: 1200, container: "m4a", codec: "aac" },
      },
    });
    assert.equal(res.statusCode, 422);
    assert.equal(
      db.calls.some((c) => /INSERT INTO chat_messages\b/i.test(c.text)),
      false,
      "kind check must run before chat_messages INSERT",
    );
  } finally {
    await app.close();
  }
});

// ── 5. GET messages backfills posterUri for legacy video rows ──

test("GET messages backfills posterUri from chat_message_attachments → media_assets", async () => {
  const { app, db } = await buildApp({
    attachmentPosters: new Map([["msg-v1", POSTER_URL]]),
  });
  try {
    // Seed a legacy video message: metadata has no posterUri.
    db.messages.set("msg-v1", {
      id: "msg-v1",
      conversation_id: CONV,
      sender_type: "user",
      sender_user_id: OTHER,
      sender_bot_id: null,
      body: "",
      body_ciphertext: null,
      key_version: null,
      metadata: { mediaUri: VIDEO_URI, mediaType: "video" },
      created_at: "2026-01-04T00:00:00.000Z",
      client_message_id: null,
      reply_to_message_id: null,
      deleted_for_everyone_at: null,
      edit_version: 0,
      edited_at: null,
    });
    const res = await app.inject({
      method: "GET",
      url: `/chat/conversations/${CONV}/messages`,
      headers: auth,
    });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json() as {
      ok: boolean;
      items: Array<{ id: string; metadata?: Record<string, unknown> }>;
    };
    const item = body.items.find((i) => i.id === "msg-v1");
    assert.ok(item, "expected the seeded video message in the list");
    assert.equal(item!.metadata?.posterUri, POSTER_URL);
  } finally {
    await app.close();
  }
});

// ── 6. GET shared media emits posterUri for video items ──

test("GET .../media returns posterUri for video items via attachment backfill", async () => {
  const { app, db } = await buildApp({
    attachmentPosters: new Map([["msg-v2", POSTER_URL]]),
  });
  try {
    db.messages.set("msg-v2", {
      id: "msg-v2",
      conversation_id: CONV,
      sender_type: "user",
      sender_user_id: OTHER,
      sender_bot_id: null,
      body: "",
      body_ciphertext: null,
      key_version: null,
      metadata: { mediaUri: VIDEO_URI, mediaType: "video" },
      created_at: "2026-01-04T00:00:00.000Z",
      client_message_id: null,
      reply_to_message_id: null,
      deleted_for_everyone_at: null,
      edit_version: 0,
      edited_at: null,
    });
    const res = await app.inject({
      method: "GET",
      url: `/chat/conversations/${CONV}/media`,
      headers: auth,
    });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json() as {
      ok: boolean;
      items: Array<{ id: string; mediaType: string; posterUri?: string }>;
    };
    const item = body.items.find((i) => i.id === "msg-v2");
    assert.ok(item, "expected the video message in shared media");
    assert.equal(item!.mediaType, "video");
    assert.equal(item!.posterUri, POSTER_URL);
  } finally {
    await app.close();
  }
});

// ── 7. Shared-listing send: the card's facts are read, not claimed ──

test("POST messages with a listingShare stores the listing's own facts, not the sender's", async () => {
  const { app, db } = await buildApp({ listings: new Map([[LISTING_ID, LISTING_ROW]]) });
  try {
    const res = await app.inject({
      method: "POST",
      url: `/chat/conversations/${CONV}/messages`,
      headers: { ...auth, "content-type": "application/json" },
      payload: {
        text: "Shared a listing: a title the sender typed",
        metadata: {
          listingShare: {
            listingId: LISTING_ID,
            title: "A title the sender typed",
            price: 1,
            originalPrice: 9999,
            image: "https://cdn.test/sender-claim.jpg",
            brand: "A brand that is not on this item",
            size: "XL",
            condition: "New with tags",
            sellerUsername: "someone_else",
            sellerRating: 5.0,
            sellerReviewCount: 1,
            isSold: false,
          },
        },
      },
    });
    assert.notEqual(res.statusCode, 401, res.body);
    assert.notEqual(res.statusCode, 403, res.body);

    const factsCall = db.calls.findIndex((c) => /FROM listings l\s+LEFT JOIN users u/i.test(c.text));
    const insertIndex = db.calls.findIndex((c) => /INSERT INTO chat_messages\b/i.test(c.text));
    assert.ok(insertIndex >= 0, "expected chat_messages INSERT");
    // Same rule as the video asset lookup: the facts are resolved before the row
    // is written, so no message is stored describing an item nobody checked.
    assert.ok(factsCall >= 0 && factsCall < insertIndex, "facts resolved before the INSERT");
    assert.deepEqual(db.calls[factsCall]!.params?.[0], [LISTING_ID]);

    const insert = db.calls[insertIndex]!;
    const stored = JSON.parse(String(insert.params?.[6])) as {
      listingShare?: Record<string, unknown>;
    };
    const share = stored.listingShare;
    assert.ok(share, "expected the server to author the shared-listing card");
    assert.equal(share!.listingId, LISTING_ID);
    assert.equal(share!.title, LISTING_ROW.title);
    assert.equal(share!.price, 4200);
    assert.equal(share!.originalPrice, 18000);
    assert.equal(share!.image, LISTING_ROW.cover_image);
    assert.equal(share!.brand, LISTING_ROW.brand);
    assert.equal(share!.size, LISTING_ROW.size);
    assert.equal(share!.condition, LISTING_ROW.condition);
    assert.equal(share!.sellerId, OTHER);
    assert.equal(share!.sellerUsername, SELLER_NAME);
    assert.equal(share!.sellerRating, 4.6);
    assert.equal(share!.sellerReviewCount, 12);
    assert.equal(share!.isSold, true);
    // Replaced, not merged: a card carries one version of this item, and it is
    // the one the listings table holds.
    assert.notEqual(share!.title, "A title the sender typed");
    assert.notEqual(share!.sellerRating, 5.0);
    assert.notEqual(share!.sellerReviewCount, 1);
  } finally {
    await app.close();
  }
});

test("POST messages with an unknown listingId stores no card rather than an unverifiable one", async () => {
  const { app, db } = await buildApp({ listings: new Map([[LISTING_ID, LISTING_ROW]]) });
  try {
    const res = await app.inject({
      method: "POST",
      url: `/chat/conversations/${CONV}/messages`,
      headers: { ...auth, "content-type": "application/json" },
      payload: {
        text: "Look at this one",
        metadata: { listingShare: { listingId: "listing-never-listed" } },
      },
    });
    assert.notEqual(res.statusCode, 401, res.body);
    const insert = db.calls.find((c) => /INSERT INTO chat_messages\b/i.test(c.text));
    assert.ok(insert, "expected chat_messages INSERT");
    const stored = JSON.parse(String(insert!.params?.[6])) as Record<string, unknown>;
    assert.equal(stored.listingShare, undefined);
    // The unknown card is discarded. When the key service is reachable the
    // dual-write stores only the encrypted marker; its documented fallback
    // preserves plaintext for backfill rather than dropping the message.
    const storedBody = stored.text ?? insert!.params?.[3];
    if (insert!.params?.[4] !== null && insert!.params?.[4] !== undefined) {
      assert.equal(storedBody, "[encrypted]");
    } else {
      assert.equal(storedBody, "Look at this one");
    }
  } finally {
    await app.close();
  }
});

// ── 8. Every shared card is re-read from current facts, in one batch ──

test("GET messages re-reads shared listing cards from what the item is now, not from what a card once said", async () => {
  const { app, db } = await buildApp({
    listings: new Map<string, Record<string, unknown>>([
      [LISTING_ID, LISTING_ROW],
      [LISTING_ID_2, LISTING_ROW_2],
    ]),
  });
  const seed = (id: string, listingShare: Record<string, unknown>) => {
    db.messages.set(id, {
      id,
      conversation_id: CONV,
      sender_type: "user",
      sender_user_id: OTHER,
      sender_bot_id: null,
      body: "Shared a listing",
      body_ciphertext: null,
      key_version: null,
      metadata: { listingShare },
      created_at: "2026-01-03T00:00:00.000Z",
      client_message_id: null,
      reply_to_message_id: null,
      deleted_for_everyone_at: null,
      edit_version: 0,
      edited_at: null,
    });
  };
  try {
    // A card written before the server owned card facts: one client's description of the item.
    seed("msg-share-legacy", {
      listingId: LISTING_ID,
      title: "A title one client wrote",
      price: 1,
      sellerRating: 5.0,
      sellerReviewCount: 1,
    });
    // A card the server itself authored earlier - and the listing has since been repriced,
    // sold, and gathered reviews. A stored copy of an out-of-date truth is still out of date:
    // the card claims a price and a sold state to a buyer reading it today.
    seed("msg-share-stale", {
      listingId: LISTING_ID,
      title: LISTING_ROW.title,
      price: 3900,
      image: "https://cdn.test/listing-1/cover-2024.jpg",
      sellerId: OTHER,
      sellerUsername: SELLER_NAME,
      sellerRating: 4.1,
      sellerReviewCount: 9,
      isSold: false,
    });
    // A different listing shared in the same page of messages.
    seed("msg-share-other", {
      listingId: LISTING_ID_2,
      title: "A second typed title",
      price: 1,
      isSold: false,
    });

    const res = await app.inject({
      method: "GET",
      url: `/chat/conversations/${CONV}/messages`,
      headers: auth,
    });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json() as {
      ok: boolean;
      items: Array<{ id: string; metadata?: Record<string, unknown> }>;
    };
    const shareOf = (id: string): Record<string, unknown> => {
      const item = body.items.find((i) => i.id === id);
      assert.ok(item, `expected ${id} in the list`);
      const share = item!.metadata?.listingShare as Record<string, unknown>;
      assert.ok(share, `expected a card on ${id}`);
      return share;
    };

    const legacy = shareOf("msg-share-legacy");
    assert.equal(legacy.title, LISTING_ROW.title);
    assert.equal(legacy.price, 4200);
    assert.equal(legacy.sellerId, OTHER);
    assert.equal(legacy.sellerRating, 4.6);
    assert.equal(legacy.sellerReviewCount, 12);
    assert.equal(legacy.isSold, true);

    const stale = shareOf("msg-share-stale");
    assert.equal(stale.price, 4200, "the repriced listing, not the price the card stored");
    assert.equal(stale.originalPrice, 18000);
    assert.equal(stale.image, LISTING_ROW.cover_image, "the cover the listing carries now");
    assert.equal(stale.sellerRating, 4.6, "the standing the seller has now");
    assert.equal(stale.sellerReviewCount, 12);
    assert.equal(stale.isSold, true, "the listing sold after the card was written");

    const other = shareOf("msg-share-other");
    assert.equal(other.title, LISTING_ROW_2.title);
    assert.equal(other.price, 13950);
    assert.equal(other.sellerRating, 4.9);
    assert.equal(other.sellerReviewCount, 208);
    assert.equal(other.isSold, false);

    // Three cards, two listings, one query.
    const factsCalls = db.calls.filter((c) => /FROM listings l\s+LEFT JOIN users u/i.test(c.text));
    assert.equal(factsCalls.length, 1);
    assert.deepEqual(
      [...new Set((factsCalls[0]!.params?.[0] as string[]) ?? [])].sort(),
      [LISTING_ID, LISTING_ID_2],
    );
  } finally {
    await app.close();
  }
});

// A card is part of the conversation whether or not its facts can be read today. When the
// lookup fails - an older schema without listing_images or the review lifecycle tables - the
// card keeps the copy both people were shown rather than disappearing, and nothing is invented
// in its place.
test("a shared card whose facts cannot be read keeps the copy both people were shown", async () => {
  const { app, db } = await buildApp({
    listings: new Map([[LISTING_ID, LISTING_ROW]]),
    listingFactsUnavailable: true,
  });
  db.messages.set("msg-share-unreadable", {
    id: "msg-share-unreadable",
    conversation_id: CONV,
    sender_type: "user",
    sender_user_id: OTHER,
    sender_bot_id: null,
    body: "Shared a listing",
    body_ciphertext: null,
    key_version: null,
    metadata: {
      listingShare: {
        listingId: LISTING_ID,
        title: LISTING_ROW.title,
        price: 4200,
        sellerId: OTHER,
        sellerUsername: SELLER_NAME,
        sellerRating: 4.6,
        sellerReviewCount: 12,
        isSold: true,
      },
    },
    created_at: "2026-01-03T00:00:00.000Z",
    client_message_id: null,
    reply_to_message_id: null,
    deleted_for_everyone_at: null,
    edit_version: 0,
    edited_at: null,
  });
  try {
    const res = await app.inject({
      method: "GET",
      url: `/chat/conversations/${CONV}/messages`,
      headers: auth,
    });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json() as {
      ok: boolean;
      items: Array<{ id: string; metadata?: Record<string, unknown> }>;
    };
    const item = body.items.find((i) => i.id === "msg-share-unreadable");
    assert.ok(item, "the message and its card survive an unreadable fact");
    const share = item!.metadata?.listingShare as Record<string, unknown>;
    assert.equal(share.sellerRating, 4.6);
    assert.equal(share.sellerReviewCount, 12);
    assert.equal(share.isSold, true);
    // The read was attempted; the fallback is a recovery, not a skipped lookup.
    assert.ok(
      db.calls.some((c) => /FROM listings l\s+LEFT JOIN users u/i.test(c.text)),
      "expected the card-facts read to be attempted",
    );
  } finally {
    await app.close();
  }
});
