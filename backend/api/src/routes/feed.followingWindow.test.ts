import assert from "node:assert/strict";
import test from "node:test";

import Fastify, { type FastifyInstance } from "fastify";
import type { Pool } from "pg";

import { registerFeedRoutes } from "./feed.js";

/**
 * `GET /feed/following/listings` is the Home "Following" tab's only data
 * source: the client pages it and renders what it says, so the window itself is
 * the product contract. These tests run the route against a database that
 * answers what it is actually asked, which is the only way to test a keyset
 * cursor rather than a description of one.
 */

interface AuthenticatedUser {
  userId: string;
  role: "user" | "seller" | "moderator" | "admin";
  sessionId: string;
}

interface ListingRow extends Record<string, unknown> {
  id: string;
  seller_id: string;
  created_at: string;
}

// ── Fixture ────────────────────────────────────────────────────────────────────
// Two rows share a timestamp on purpose. A feed ordered on the timestamp alone
// loses or repeats one of them across a page boundary; ordering on
// (created_at, id) is what makes the boundary exact.

const FIXTURE: ListingRow[] = [
  listing("listing_1", "2026-01-05T00:00:00.000Z"),
  listing("listing_3", "2026-01-04T00:00:00.000Z"),
  listing("listing_2", "2026-01-04T00:00:00.000Z"),
  listing("listing_4", "2026-01-03T00:00:00.000Z"),
];

function listing(id: string, created_at: string): ListingRow {
  return {
    id,
    seller_id: "seller-followed",
    title: `Item ${id}`,
    description: `Description for ${id}`,
    price_gbp: "42.00",
    image_url: `https://cdn.test/${id}.jpg`,
    status: "active",
    category: "clothing",
    subcategory: null,
    brand: null,
    size: null,
    condition: "Good",
    original_price_gbp: null,
    shipping_method: null,
    shipping_payer: null,
    created_at,
    seller_username: "followedseller",
    like_count: 0,
    auction_ends_at: null,
    auction_bid_count: null,
    auction_current_bid_gbp: null,
  };
}

// ── Database stub ──────────────────────────────────────────────────────────────
// Answers the feed query the way Postgres would: apply the keyset predicate,
// order it the way the SQL orders it, and hand back the probe row the route
// asked for.

const isFeedQuery = (text: string) =>
  text.includes("FROM listings l") &&
  text.includes("JOIN user_follows uf ON uf.following_id = l.seller_id");

function answerFeedQuery(sql: string, params: unknown[]) {
  const hasKeyset = sql.includes("AND (l.created_at, l.id) <");
  let rows = [...FIXTURE];

  if (hasKeyset) {
    const cursorCreatedAt = String(params[1]);
    const cursorId = String(params[2]);
    rows = rows.filter((row) => isBeforeCursor(row, cursorCreatedAt, cursorId));
  }

  rows.sort((a, b) => {
    const byTime = Date.parse(b.created_at) - Date.parse(a.created_at);
    if (byTime !== 0) return byTime;
    return b.id.localeCompare(a.id);
  });

  // The last bound parameter is always the LIMIT, which the route sets to
  // limit + 1 so the existence of a next page is a finding rather than a guess.
  const limit = Number(params[params.length - 1]);
  const page = rows.slice(0, limit);
  return { rows: page, rowCount: page.length };
}

/** Postgres row-tuple comparison against `ORDER BY created_at DESC, id DESC`. */
function isBeforeCursor(row: ListingRow, cursorCreatedAt: string, cursorId: string): boolean {
  const rowTime = Date.parse(row.created_at);
  const cursorTime = Date.parse(cursorCreatedAt);
  if (rowTime !== cursorTime) return rowTime < cursorTime;
  return row.id.localeCompare(cursorId) < 0;
}

function createMockDb(calls: Array<{ sql: string; params: unknown[] }>): Pool {
  return {
    query: async (text: string, params?: unknown[]) => {
      const bound = params ?? [];
      calls.push({ sql: text, params: bound });
      if (isFeedQuery(text)) return answerFeedQuery(text, bound);
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Pool;
}

// ── Test app ───────────────────────────────────────────────────────────────────

async function createTestApp(db: Pool): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });

  app.addHook("preHandler", async (request) => {
    const userId = request.headers["x-test-user-id"] as string | undefined;
    if (userId) {
      (request as unknown as { authUser?: AuthenticatedUser }).authUser = {
        userId,
        role: "user",
        sessionId: "test-session",
      };
    }
  });

  registerFeedRoutes({ app, db, readDb: db });
  await app.ready();
  return app;
}

interface FeedResponse {
  ok: boolean;
  items?: Array<{
    id: string;
    createdAt: string;
    seller: { id: string; username: string | null } | null;
  }>;
  nextCursor?: string | null;
  error?: string;
}

const decodeCursor = (cursor: string) =>
  JSON.parse(Buffer.from(cursor, "base64").toString("utf-8")) as { createdAt: string; id: string };
const encodeCursor = (createdAt: string, id: string) =>
  Buffer.from(JSON.stringify({ createdAt, id })).toString("base64");

async function getFeed(app: FastifyInstance, query: string, userId = "buyer-1"): Promise<FeedResponse> {
  const response = await app.inject({
    method: "GET",
    url: `/feed/following/listings${query}`,
    headers: { "x-test-user-id": userId },
  });
  return response.json() as FeedResponse;
}

const feedCalls = (calls: Array<{ sql: string; params: unknown[] }>) =>
  calls.filter((call) => isFeedQuery(call.sql));

test("the first window is ordered on (created_at, id) and offers a cursor for the rest", async () => {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const app = await createTestApp(createMockDb(calls));

  const body = await getFeed(app, "?limit=2");

  assert.equal(body.ok, true);
  assert.deepEqual(body.items?.map((item) => item.id), ["listing_1", "listing_3"]);
  assert.ok(body.nextCursor, "a truncated window must offer a cursor");
  assert.deepEqual(decodeCursor(body.nextCursor!), {
    createdAt: "2026-01-04T00:00:00.000Z",
    id: "listing_3",
  });

  // One row beyond the window is asked for so `hasMore` is measured, and the
  // probe row is never serialised.
  assert.deepEqual(feedCalls(calls)[0]!.params, ["buyer-1", 3]);
  assert.equal(body.items!.length, 2);

  await app.close();
});

test("the cursor resumes exactly where the window stopped, including inside a shared timestamp", async () => {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const app = await createTestApp(createMockDb(calls));

  const first = await getFeed(app, "?limit=2");
  const second = await getFeed(app, `?limit=2&cursor=${encodeURIComponent(first.nextCursor!)}`);

  // listing_2 shares listing_3's timestamp. A cursor carrying only the
  // timestamp would serve it twice; a cursor carrying (createdAt, id) does not.
  assert.deepEqual(second.items?.map((item) => item.id), ["listing_2", "listing_4"]);
  assert.deepEqual(feedCalls(calls)[1]!.params, [
    "buyer-1",
    "2026-01-04T00:00:00.000Z",
    "listing_3",
    3,
  ]);

  // The probe row was asked for and did not exist, so the feed says it ended.
  assert.equal(second.nextCursor, null);
  await app.close();
});

test("a feed that ends exactly at the requested window still stops offering a next page", async () => {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const app = await createTestApp(createMockDb(calls));

  const body = await getFeed(app, "?limit=4");

  assert.equal(body.items?.length, 4);
  assert.equal(body.nextCursor, null, "a full window with no probe row is the end, not a pause");
  assert.equal(feedCalls(calls)[0]!.params[1], 5);

  await app.close();
});

test("the window carries the facts a tile renders instead of a bare identity", async () => {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const app = await createTestApp(createMockDb(calls));

  const body = await getFeed(app, "?limit=1");
  const item = body.items![0]!;

  assert.equal(item.id, "listing_1");
  assert.equal(item.createdAt, "2026-01-05T00:00:00.000Z");
  // The join is what makes this one query instead of one request per seller, so
  // the seller identity has to survive serialization.
  assert.equal(item.seller?.id, "seller-followed");
  assert.equal(item.seller?.username, "followedseller");

  await app.close();
});

test("an unreadable cursor falls back to the first window rather than a partial slice", async () => {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const app = await createTestApp(createMockDb(calls));

  const body = await getFeed(app, "?limit=2&cursor=not-a-cursor");

  assert.deepEqual(body.items?.map((item) => item.id), ["listing_1", "listing_3"]);
  assert.equal(feedCalls(calls).length, 1);
  assert.deepEqual(feedCalls(calls)[0]!.params, ["buyer-1", 3]);

  await app.close();
});

test("the follow join is scoped to the caller, and an unauthenticated caller gets nothing", async () => {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const app = await createTestApp(createMockDb(calls));

  await getFeed(app, "?limit=2", "buyer-9");
  assert.equal(feedCalls(calls)[0]!.params[0], "buyer-9");

  const anonymous = await app.inject({ method: "GET", url: "/feed/following/listings" });
  assert.equal(anonymous.statusCode, 401);
  assert.equal(anonymous.json().ok, false);

  await app.close();
});
