/**
 * Counterparty commerce context — Depop "You've sold to this buyer
 * before" parity. The conversation context payload gains
 * `context.counterparty.priorCompletedOrders`: the count of
 * delivered/completed orders where the VIEWER was the seller and the DM
 * counterparty the buyer.
 *
 * Contract under test:
 *   GET /chat/conversations/:conversationId → conversation.context
 *   GET /chat/conversations                 → items[].context
 *
 * Privacy scoping: the count is always seller-scoped to the requesting
 * user — a viewer only ever sees commerce history they were party to as
 * the seller. Buyers see nothing (their seller-direction count is 0) and
 * group conversations never emit the field. In-flight orders
 * ('paid'/'shipped') don't count — they already read as "in flight" via
 * context.order.
 *
 * Registers the real `registerChatRoutes` against a fake `pg.Pool` that
 * faithfully emulates the batched counterparty query
 * (seller_id = $1, buyer_id = other DM member, status delivered/completed).
 *
 * The fake also emulates the detail projection the route composes in one SELECT - the
 * conversation row plus its per-viewer `media_count` subquery - because the group is only a
 * guard if it matches the SQL the route actually issues. It can also remove a conversation
 * between the permission read and that projection, which is the concurrent-delete case the
 * route must answer with 404 rather than a crash.
 */

import assert from "node:assert/strict";
import test, { after } from "node:test";
import Fastify from "fastify";
import type { Pool, QueryResult, QueryResultRow } from "pg";
import type { Redis } from "ioredis";
import { registerChatRoutes } from "./chat.js";
import { getRedisClient } from "../lib/redisClient.js";

const SELLER = "user-seller";
const REPEAT_BUYER = "user-repeat-buyer";
const STRANGER = "user-stranger";
const REVERSE_SELLER = "user-reverse-seller";

const DM_REPEAT = "conv-dm-repeat"; // seller ↔ repeat buyer (2 completed + 1 in-flight)
const DM_NEVER = "conv-dm-never"; // seller ↔ stranger, no shared orders
const DM_REVERSE = "conv-dm-reverse"; // seller bought FROM reverse-seller once
const GROUP = "conv-group";

/** The item the repeat-buyer thread is about. A marketplace DM is bound to a listing, and
 *  the context card the client renders for it states that item's facts. */
const ITEM_ID = "l-item";
const CONTEXT_LISTING = {
  id: ITEM_ID,
  title: "Barbour Bedale Waxed Cotton Jacket",
  price_gbp: "120.00",
  image_url: null,
  status: "available",
  condition: null,
  seller_id: SELLER,
};

interface FakeConversation {
  id: string;
  type: "dm" | "group";
  owner_id: string;
  item_id: string | null;
}

interface FakeOrder {
  id: string;
  buyer_id: string;
  seller_id: string;
  listing_id: string;
  status: string;
}

function fakeDb(
  options: {
    removedBetweenReads?: Set<string>;
    /** How the seller-standing read answers: scored, unscored, or not at all. */
    sellerStanding?: "scored" | "unscored" | "unreadable";
  } = {},
) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const sellerStanding = options.sellerStanding ?? "scored";
  // Ids whose conversation row is gone by the time the detail projection runs while the
  // membership row was still there for the permission query — the shape a disband or a
  // delete by the other side leaves mid-request.
  const removedBetweenReads = options.removedBetweenReads ?? new Set<string>();

  const conversations = new Map<string, FakeConversation>([
    [DM_REPEAT, { id: DM_REPEAT, type: "dm", owner_id: SELLER, item_id: ITEM_ID }],
    [DM_NEVER, { id: DM_NEVER, type: "dm", owner_id: SELLER, item_id: null }],
    [DM_REVERSE, { id: DM_REVERSE, type: "dm", owner_id: REVERSE_SELLER, item_id: null }],
    [GROUP, { id: GROUP, type: "group", owner_id: SELLER, item_id: null }],
  ]);

  const members = new Map<string, string[]>([
    [DM_REPEAT, [SELLER, REPEAT_BUYER]],
    [DM_NEVER, [SELLER, STRANGER]],
    [DM_REVERSE, [SELLER, REVERSE_SELLER]],
    [GROUP, [SELLER, REPEAT_BUYER, STRANGER]],
  ]);

  // The inbox orders by recent activity, so the fake gives each conversation an
  // activity time — and gives two of them the SAME one, which is exactly the
  // case the `c.id` tiebreaker in the list's ORDER BY exists for.
  const activity = new Map<string, string>([
    [DM_REPEAT, "2026-01-05T00:00:00.000Z"],
    [DM_NEVER, "2026-01-04T00:00:00.000Z"],
    [DM_REVERSE, "2026-01-04T00:00:00.000Z"],
    [GROUP, "2026-01-03T00:00:00.000Z"],
  ]);

  const orders: FakeOrder[] = [
    // The repeat-buyer dyad: two terminal successes + one in-flight.
    { id: "o-1", buyer_id: REPEAT_BUYER, seller_id: SELLER, listing_id: "l-1", status: "completed" },
    { id: "o-2", buyer_id: REPEAT_BUYER, seller_id: SELLER, listing_id: "l-2", status: "delivered" },
    { id: "o-3", buyer_id: REPEAT_BUYER, seller_id: SELLER, listing_id: "l-3", status: "paid" },
    // Reverse dyad: the seller here was the BUYER — viewing user-reverse-seller
    // must surface the seller's perspective only to that seller.
    { id: "o-4", buyer_id: SELLER, seller_id: REVERSE_SELLER, listing_id: "l-4", status: "completed" },
  ];

  const db = {
    calls,
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ): Promise<QueryResult<T>> {
      calls.push({ text, params });

      // ── Counterparty aggregate (the query under test). Emulates the
      //    INNER JOIN semantics: only DM conversations with ≥1 matching
      //    order produce a row. ──
      if (/prior_completed_orders/.test(text)) {
        const [actor, convIds] = params as [string, string[]];
        const rows = (convIds ?? [])
          .filter((cid) => conversations.get(cid)?.type === "dm")
          .map((cid) => {
            const others = (members.get(cid) ?? []).filter((u) => u !== actor);
            const count = orders.filter(
              (o) =>
                o.seller_id === actor &&
                others.includes(o.buyer_id) &&
                (o.status === "delivered" || o.status === "completed"),
            ).length;
            return { conversation_id: cid, prior_completed_orders: String(count) };
          })
          .filter((r) => Number(r.prior_completed_orders) > 0);
        return { rows: rows as unknown as T[], rowCount: rows.length } as QueryResult<T>;
      }

      // ── ensureChatConversationAccess — singled out by its WHERE clause;
      //    the inbox list query shares the same FROM/JOIN prefix. ──
      if (/FROM chat_conversations c\s+INNER JOIN chat_members cm[\s\S]*?WHERE c\.id = \$1/.test(text)) {
        const [conversationId, userId] = params as [string, string];
        const conv = conversations.get(conversationId);
        const ok = conv !== undefined && (members.get(conversationId) ?? []).includes(userId);
        return {
          rows: (ok
            ? [{ id: conv!.id, type: conv!.type, title: null, owner_id: conv!.owner_id, item_id: conv!.item_id }]
            : []) as unknown as T[],
          rowCount: ok ? 1 : 0,
        } as QueryResult<T>;
      }

      // ── GET /chat/conversations — inbox list main query (LATERAL last
      //    message join is the distinguishing marker). Emulates the ordering
      //    the query declares — activity DESC with an id tiebreaker — the
      //    keyset predicate when a cursor is passed, and the LIMIT the route
      //    asks for, so `hasMore`/`nextCursor` are tested against a database
      //    that honours them rather than against the SQL text. ──
      if (/LEFT JOIN LATERAL/.test(text)) {
        const [actor, second, third, fourth] = params as [
          string,
          string | number,
          string | undefined,
          number | undefined,
        ];
        const hasCursor = typeof second === "string";
        const limit = Number(hasCursor ? fourth : second);
        const cursorKey = hasCursor ? (second as string) : null;
        const cursorId = hasCursor ? String(third) : null;

        const rows = [...conversations.values()]
          .filter((c) => (members.get(c.id) ?? []).includes(actor))
          .map((c) => ({
            id: c.id,
            type: c.type,
            title: null,
            owner_id: c.owner_id,
            item_id: c.item_id,
            metadata: null,
            updated_at: activity.get(c.id) ?? "2026-01-01T00:00:00.000Z",
            last_message: null,
            last_message_created_at: null,
            last_message_id: null,
            last_message_ciphertext: null,
            last_message_key_version: null,
            sort_key: activity.get(c.id) ?? "2026-01-01T00:00:00.000Z",
          }))
          .filter(
            (r) =>
              !cursorKey ||
              r.sort_key < cursorKey ||
              (r.sort_key === cursorKey && r.id < String(cursorId)),
          )
          .sort((a, b) =>
            a.sort_key === b.sort_key
              ? a.id < b.id
                ? 1
                : -1
              : a.sort_key < b.sort_key
                ? 1
                : -1,
          )
          .slice(0, limit);
        return { rows: rows as unknown as T[], rowCount: rows.length } as QueryResult<T>;
      }

      // ── Inbox member-profile join ──
      if (/FROM chat_members cm\s+INNER JOIN users u/.test(text)) {
        const [convIds] = params as [string[]];
        const rows = (convIds ?? []).flatMap((cid) =>
          (members.get(cid) ?? []).map((userId) => ({
            conversation_id: cid,
            user_id: userId,
            role: userId === conversations.get(cid)?.owner_id ? "owner" : "member",
            username: userId,
            display_name: null,
            avatar: null,
            email_verified_at: null,
          })),
        );
        return { rows: rows as unknown as T[], rowCount: rows.length } as QueryResult<T>;
      }

      // ── GET /chat/conversations/:id — conversation row fetch, including the
      //    per-viewer media_count subquery the route composes in the same SELECT. ──
      if (/FROM chat_conversations c\s+WHERE c\.id = \$1/.test(text)) {
        const conv = removedBetweenReads.has(String(params?.[0]))
          ? undefined
          : conversations.get(String(params?.[0]));
        return {
          rows: (conv
            ? [{
                id: conv.id,
                type: conv.type,
                title: null,
                owner_id: conv.owner_id,
                item_id: conv.item_id,
                metadata: null,
                created_at: "2026-01-01T00:00:00.000Z",
                updated_at: "2026-01-03T00:00:00.000Z",
                media_count: "0",
              }]
            : []) as unknown as T[],
          rowCount: conv ? 1 : 0,
        } as QueryResult<T>;
      }

      // ── Member list for the detail payload ──
      if (/FROM chat_members\s+WHERE conversation_id = \$1/.test(text)) {
        const cid = String(params?.[0]);
        const rows = (members.get(cid) ?? []).map((userId) => ({
          user_id: userId,
          role: userId === conversations.get(cid)?.owner_id ? "owner" : "member",
          joined_at: "2026-01-01T00:00:00.000Z",
        }));
        return { rows: rows as unknown as T[], rowCount: rows.length } as QueryResult<T>;
      }

      // ── Context batch: the item a thread is bound to ──
      if (/FROM listings WHERE id = ANY\(\$1/.test(text)) {
        const ids = (params?.[0] as string[]) ?? [];
        const rows = ids.includes(ITEM_ID) ? [CONTEXT_LISTING] : [];
        return { rows: rows as unknown as T[], rowCount: rows.length } as QueryResult<T>;
      }

      // ── Context batch: the standing of that item's seller ──
      if (/l\.id AS listing_id/.test(text)) {
        if (sellerStanding === "unreadable") {
          throw new Error('relation "review_publication_state" does not exist');
        }
        const rows =
          sellerStanding === "scored"
            ? [
                {
                  listing_id: ITEM_ID,
                  seller_id: SELLER,
                  seller_username: "thrift_repairs",
                  avg_rating: "4.80",
                  review_count: "34",
                },
              ]
            : [
                {
                  listing_id: ITEM_ID,
                  seller_id: SELLER,
                  seller_username: "thrift_repairs",
                  avg_rating: null,
                  review_count: "0",
                },
              ];
        return { rows: rows as unknown as T[], rowCount: rows.length } as QueryResult<T>;
      }

      // ── Context batch side-queries: offers/orders-by-listing,
      //    bot installs, per-user state, blocks, relationship states,
      //    unread counts — none of them feed the counterparty field. ──
      return { rows: [] as T[], rowCount: 0 } as QueryResult<T>;
    },
  };
  return db;
}

async function buildApp(
  options: {
    removedBetweenReads?: Set<string>;
    sellerStanding?: "scored" | "unscored" | "unreadable";
  } = {},
) {
  const db = fakeDb(options);
  const app = Fastify();

  // Minimal auth stub — mirrors the production preHandler contract. The
  // `x-test-user` header lets a test act as the conversation counterparty.
  app.addHook("preHandler", async (request, reply) => {
    if (!request.headers.authorization) {
      reply.code(401).send({ ok: false, error: "Unauthorized" });
      return reply;
    }
    const userId = (request.headers["x-test-user"] as string | undefined) ?? SELLER;
    request.authUser = { userId, role: "user", sessionId: "s1" } as never;
  });

  registerChatRoutes({
    app,
    db: db as unknown as Pool,
    redis: {} as unknown as Redis,
    resolveAuthenticatedUserId: (request) => request.authUser?.userId ?? SELLER,
    createApiError: (code: string, message: string, details?: Record<string, unknown>) =>
      Object.assign(new Error(message), {
        code,
        details,
        // Same mapping `statusCodeForApiError` applies in the real server:
        // _NOT_FOUND 404, the forbidden-context code 403, a rejected request
        // (_INVALID/_MISMATCH/_REQUIRED) 400, otherwise a conflict.
        statusCode: code.endsWith("_NOT_FOUND")
          ? 404
          : code === "FORBIDDEN_USER_CONTEXT"
            ? 403
            : code.endsWith("_INVALID") || code.endsWith("_MISMATCH") || code.endsWith("_REQUIRED")
              ? 400
              : 409,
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
// publishRealtimeEvent runs — disconnect so the test process can exit.
after(() => {
  try {
    getRedisClient().disconnect();
  } catch {
    // No client was ever created — nothing to close.
  }
});

test("seller viewing a repeat buyer sees priorCompletedOrders on the detail payload", async () => {
  const { app } = await buildApp();
  const res = await app.inject({
    method: "GET",
    url: `/chat/conversations/${DM_REPEAT}`,
    headers: auth,
  });
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json() as {
    conversation: { context?: { counterparty?: { priorCompletedOrders: number } } | null };
  };
  assert.equal(body.conversation.context?.counterparty?.priorCompletedOrders, 2);
});

test("in-flight orders never inflate the count (paid/shipped excluded)", async () => {
  const { app } = await buildApp();
  const res = await app.inject({
    method: "GET",
    url: `/chat/conversations/${DM_REPEAT}`,
    headers: auth,
  });
  const body = res.json() as {
    conversation: { context?: { counterparty?: { priorCompletedOrders: number } } | null };
  };
  // o-3 is 'paid' — the count stays 2, not 3.
  assert.equal(body.conversation.context?.counterparty?.priorCompletedOrders, 2);
});

test("the counterparty sees only THEIR seller-direction history (privacy scoping)", async () => {
  const { app } = await buildApp();
  // REPEAT_BUYER viewing the same thread: they never sold to SELLER,
  // so the field must be absent — never the seller's count.
  const res = await app.inject({
    method: "GET",
    url: `/chat/conversations/${DM_REPEAT}`,
    headers: { ...auth, "x-test-user": REPEAT_BUYER },
  });
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json() as {
    conversation: { context?: { counterparty?: unknown } | null };
  };
  assert.equal(body.conversation.context?.counterparty, undefined);
});

test("reverse dyad: the buyer-side viewer sees nothing, the seller sees 1", async () => {
  const { app } = await buildApp();

  // SELLER bought from REVERSE_SELLER — viewing that thread surfaces nothing.
  const buyerSide = await app.inject({
    method: "GET",
    url: `/chat/conversations/${DM_REVERSE}`,
    headers: auth,
  });
  const buyerBody = buyerSide.json() as {
    conversation: { context?: { counterparty?: unknown } | null };
  };
  assert.equal(buyerBody.conversation.context?.counterparty, undefined);

  // REVERSE_SELLER viewing it sees their own completed sale to SELLER.
  const sellerSide = await app.inject({
    method: "GET",
    url: `/chat/conversations/${DM_REVERSE}`,
    headers: { ...auth, "x-test-user": REVERSE_SELLER },
  });
  const sellerBody = sellerSide.json() as {
    conversation: { context?: { counterparty?: { priorCompletedOrders: number } } | null };
  };
  assert.equal(sellerBody.conversation.context?.counterparty?.priorCompletedOrders, 1);
});

test("group conversations never emit counterparty commerce context", async () => {
  const { app } = await buildApp();
  const res = await app.inject({
    method: "GET",
    url: `/chat/conversations/${GROUP}`,
    headers: auth,
  });
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json() as {
    conversation: { context?: { counterparty?: unknown } | null };
  };
  assert.equal(body.conversation.context?.counterparty, undefined);
});

test("inbox list payload carries the same counterparty field per item", async () => {
  const { app } = await buildApp();
  const res = await app.inject({
    method: "GET",
    url: "/chat/conversations",
    headers: auth,
  });
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json() as {
    items: Array<{ id: string; context?: { counterparty?: { priorCompletedOrders: number } } | null }>;
  };
  const byId = new Map(body.items.map((i) => [i.id, i]));
  assert.equal(byId.get(DM_REPEAT)?.context?.counterparty?.priorCompletedOrders, 2);
  assert.equal(byId.get(DM_NEVER)?.context?.counterparty, undefined);
  assert.equal(byId.get(GROUP)?.context?.counterparty, undefined);
});

// A conversation can stop existing between the membership check and the detail projection.
// The route read both rows and then dereferenced the second one: a removed conversation came
// back as a 500 with "Cannot read properties of undefined". The answer to a conversation that
// is not there is the same answer either way round.
test("a conversation removed between the access check and the detail read answers 404, not 500", async () => {
  const { app } = await buildApp({ removedBetweenReads: new Set([DM_REPEAT]) });
  const res = await app.inject({
    method: "GET",
    url: `/chat/conversations/${DM_REPEAT}`,
    headers: auth,
  });
  assert.equal(res.statusCode, 404, res.body);
  const body = res.json() as Record<string, unknown>;
  // Not a payload with an empty context: the client is told this conversation is gone, so it
  // leaves the screen instead of rendering a header with nothing in it.
  assert.equal(body.conversation, undefined);
  assert.ok(/NOT_FOUND/i.test(JSON.stringify(body)), res.body);
});

// The conversation item card is the surface both people keep looking at while they talk about an
// item, and it states a price and a status for that item. It stated nothing about the person the
// reader is trading with, however many published reviews they had. eBay's conversation object
// carries the item card as part of the conversation (MemberConversation.itemCard,
// ev_60cb0403e2ce020480185d43621b3c9994690aaf6e35109820f7e37a86836125) and its header carries
// identity and a transient signal only — TitleBar, 12 fields, no reputation field
// (ev_8358d1922512131f88124d28d8bc5470c6637385bc16264f811d729f8332ea79). Trust belongs on the
// card. The standing here is read with the same published-review rule the shared-listing card
// uses, so the two cannot disagree about one seller.
interface DetailPayload {
  conversation: {
    context?: {
      listing?: {
        id: string;
        title: string;
        price: number;
        sellerId?: string;
        sellerUsername?: string;
        sellerRating?: number | null;
        sellerReviewCount?: number;
      };
    } | null;
  };
}

test("a thread bound to a listing states its seller's published standing", async () => {
  const { app } = await buildApp();
  const res = await app.inject({
    method: "GET",
    url: `/chat/conversations/${DM_REPEAT}`,
    headers: auth,
  });
  assert.equal(res.statusCode, 200, res.body);
  const listing = (res.json() as DetailPayload).conversation.context?.listing;
  assert.ok(listing, res.body);
  assert.equal(listing.id, ITEM_ID);
  assert.equal(listing.sellerId, SELLER);
  assert.equal(listing.sellerUsername, "thrift_repairs");
  assert.equal(listing.sellerRating, 4.8);
  assert.equal(listing.sellerReviewCount, 34);
});

test("a seller with no published review is stated without a rating, never a zero", async () => {
  const { app } = await buildApp({ sellerStanding: "unscored" });
  const res = await app.inject({
    method: "GET",
    url: `/chat/conversations/${DM_REPEAT}`,
    headers: auth,
  });
  assert.equal(res.statusCode, 200, res.body);
  const listing = (res.json() as DetailPayload).conversation.context?.listing;
  assert.ok(listing, res.body);
  // null is the answer "no scored review exists": the client renders no star. A 0.0 would read
  // as the worst possible score.
  assert.equal(listing.sellerRating, null);
  assert.equal(listing.sellerReviewCount, 0);
  assert.equal(listing.price, 120);
});

test("a standing that cannot be read costs the card its standing line, not the conversation", async () => {
  const { app } = await buildApp({ sellerStanding: "unreadable" });
  const res = await app.inject({
    method: "GET",
    url: `/chat/conversations/${DM_REPEAT}`,
    headers: auth,
  });
  // The review lifecycle tables are not this route's subject; an older schema must not turn a
  // thread into a 500.
  assert.equal(res.statusCode, 200, res.body);
  const listing = (res.json() as DetailPayload).conversation.context?.listing;
  assert.ok(listing, res.body);
  assert.equal(listing.title, CONTEXT_LISTING.title);
  assert.equal(listing.price, 120);
  assert.equal(listing.sellerRating, undefined);
  assert.equal(listing.sellerReviewCount, undefined);
});

test("the inbox list resolves every thread's seller standing in one read", async () => {
  const { app, db } = await buildApp();
  const res = await app.inject({
    method: "GET",
    url: "/chat/conversations",
    headers: auth,
  });
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json() as {
    items: Array<{
      id: string;
      context?: { listing?: { sellerRating?: number | null } } | null;
    }>;
  };
  const byId = new Map(body.items.map((i) => [i.id, i]));
  assert.equal(byId.get(DM_REPEAT)?.context?.listing?.sellerRating, 4.8);
  // Threads with no item of their own ask for no standing: only one batch runs, for the item
  // ids the list actually names.
  const standingQueries = db.calls.filter((c) => /AS listing_id/.test(c.text));
  assert.equal(standingQueries.length, 1);
  assert.deepEqual(standingQueries[0]?.params, [[ITEM_ID]]);
});

// ── The inbox window ──────────────────────────────────────────────────────
// The conversation list used to answer with its first 40 rows and no way
// deeper. Four conversations in the fixture, a window of two: a boundary is
// where an offset pager skips or repeats a row, so the boundary is what is
// asserted.
test("the inbox window names its last row and says honestly whether more exists", async () => {
  const { app, db } = await buildApp();
  const res = await app.inject({
    method: "GET",
    url: "/chat/conversations?limit=2",
    headers: auth,
  });
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json() as {
    items: Array<{ id: string }>;
    hasMore: boolean;
    nextCursor: string | null;
  };

  // Activity order, with the two threads that share an activity time separated
  // by the id tiebreaker the ORDER BY now carries.
  assert.deepEqual(
    body.items.map((i) => i.id),
    [DM_REPEAT, DM_REVERSE],
  );
  assert.equal(body.hasMore, true);
  assert.equal(body.nextCursor, `2026-01-04T00:00:00.000Z|${DM_REVERSE}`);

  // The probe row is asked for and never serialized: the query is issued with
  // limit + 1, the response carries exactly limit items.
  const listQuery = db.calls.find((c) => /LEFT JOIN LATERAL/.test(c.text));
  assert.equal(listQuery?.params?.[1], 3);
  assert.equal(body.items.length, 2);
});

test("the next window continues after the cursor - nothing skipped, nothing repeated", async () => {
  const { app, db } = await buildApp();
  const first = await app.inject({
    method: "GET",
    url: "/chat/conversations?limit=2",
    headers: auth,
  });
  const cursor = (first.json() as { nextCursor: string | null }).nextCursor;
  assert.ok(cursor, first.body);

  const second = await app.inject({
    method: "GET",
    url: `/chat/conversations?limit=2&before=${encodeURIComponent(cursor!)}`,
    headers: auth,
  });
  assert.equal(second.statusCode, 200, second.body);
  const body = second.json() as {
    items: Array<{ id: string }>;
    hasMore: boolean;
    nextCursor: string | null;
  };

  // DM_NEVER shares DM_REVERSE's activity timestamp. A cursor carrying only the
  // timestamp would land on the same row again; one carrying the id continues
  // past it. Neither half of that is optional.
  assert.deepEqual(body.items.map((i) => i.id), [DM_NEVER, GROUP]);
  assert.equal(body.hasMore, false);
  assert.equal(body.nextCursor, null);

  const secondQuery = db.calls.filter((c) => /LEFT JOIN LATERAL/.test(c.text)).at(-1);
  assert.deepEqual(secondQuery?.params, [
    SELLER,
    "2026-01-04T00:00:00.000Z",
    DM_REVERSE,
    3,
  ]);
});

test("a cursor this endpoint cannot place is rejected, not answered with the first page", async () => {
  const { app, db } = await buildApp();
  const res = await app.inject({
    method: "GET",
    url: "/chat/conversations?before=not-a-cursor",
    headers: auth,
  });
  // Re-serving page one on a dead cursor makes a pager loop on rows it already
  // has, so the answer is a rejected request.
  assert.equal(res.statusCode, 400, res.body);
  assert.ok(/CURSOR_INVALID/.test(JSON.stringify(res.json())), res.body);
  assert.equal(db.calls.length, 0);
});

