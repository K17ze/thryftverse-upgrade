/**
 * GET /search — deep-pagination + total-count contract tests (audit R98).
 *
 * Registers the real `registerSearchRoutes` against a minimal Fastify app
 * with a scripted `pg.Pool` (same pattern as searchScoped.test.ts). The item
 * leg runs on the in-memory SearchAdapter (Meilisearch env is cleared before
 * the route module is imported), seeded through the exported `searchIndex`
 * singleton.
 *
 * Covered:
 *   - an offset past the adapter-window ceiling is a 400 OFFSET_TOO_LARGE
 *     naming maxOffset, rejected before any retrieval work
 *   - the deepest legal page (offset=150, limit=100) is served in full from
 *     the enlarged fetch window — the pre-fix handler silently emptied every
 *     page at offset >= 200
 *   - `total` is the true catalogue match count (postgres COUNT), not the
 *     page length, and names its provenance via `totalSource`
 *   - that COUNT carries the same structured filters, active-status gate and
 *     bidirectional block exclusion as the page
 *   - people/boards totals come from their COUNT mirrors, not the page
 *   - scope=all reports the summed per-scope match counts and actually pages
 *     the fused window with `offset` instead of ignoring it
 */

import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import type { Pool, QueryResult, QueryResultRow } from "pg";
import { createMockRedis } from "../lib/searchCache.js";

// Force the in-memory adapter before the route module resolves its backend.
delete process.env.MEILISEARCH_URL;
delete process.env.MEILISEARCH_KEY;
process.env.SEARCH_ALLOW_IN_MEMORY = "true";

const { registerSearchRoutes } = await import("../routes/search.js");
const { searchIndex } = await import("../lib/searchIndex.js");

// ── Fixtures ─────────────────────────────────────────────────────────────────

function seedListing(id: string, title: string): void {
  searchIndex.addListing({
    id,
    sellerId: "usr_seed",
    title,
    description: "Seeded pagination contract fixture",
    category: "Jackets",
    brand: "Seedbrand",
    size: "M",
    condition: "good",
    priceGbp: 40,
    imageUrl: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    sellerRating: null,
    viewCount: 0,
    saleCount: 0,
    sellerUsername: "seederseller",
  });
}

// Deep-page corpus: 260 adapter matches, more than the old 200-row fetch cap
// and more than offset 150 + limit 100 needs to prove a full final page.
const DEEP_TOKEN = "deepseekpagination";
const DEEP_COUNT = 260;
const deepIds: string[] = [];
for (let i = 0; i < DEEP_COUNT; i += 1) {
  const id = `lst_deep_${i}`;
  deepIds.push(id);
  seedListing(id, `Deep ${DEEP_TOKEN} archive piece ${i}`);
}

// Page-length-vs-total corpus: 30 matches, so a default page (24) is shorter
// than the reported catalogue count.
const TOTAL_TOKEN = "totalfidelity";
const totalIds: string[] = [];
for (let i = 0; i < 30; i += 1) {
  const id = `lst_total_${i}`;
  totalIds.push(id);
  seedListing(id, `Total ${TOTAL_TOKEN} coat ${i}`);
}

// Fused-scope corpus: exactly one item so the fused ranking is predictable.
const FUSED_TOKEN = "fusionterm";
seedListing("lst_fused_1", `Fusion ${FUSED_TOKEN} archival coat`);

const BOARD_ROW = {
  id: "mbd_1",
  creator_id: "usr_creator",
  title: "Denim moodboard",
  description: "Denim inspiration",
  cover_image_url: "https://cdn.example.com/mbd_1.jpg",
  theme: "theme-linen",
  item_count: 4,
  created_at: "2026-01-10T00:00:00.000Z",
  updated_at: "2026-01-12T00:00:00.000Z",
  curator_username: "curatorone",
  curator_name: "Curator One",
  curator_avatar: "https://cdn.example.com/av_1.jpg",
  score: 0.6,
};

const PERSON_ROW = {
  id: "usr_p1",
  username: "vintagevicky",
  display_name: "Vicky V",
  avatar: "https://cdn.example.com/av_p1.jpg",
  is_following: false,
  score: 0.8,
};

const FUSED_CARD_ROW = {
  id: "lst_fused_1",
  seller_id: "usr_seed",
  image_url: "https://cdn.example.com/lst_fused_1.jpg",
  seller_username: "seederseller",
};

// ── Fake pool ────────────────────────────────────────────────────────────────

const isBlocksQuery = (text: string) => text.includes("FROM user_blocks");
const isItemCountQuery = (text: string) =>
  text.includes("SELECT COUNT(*)::int AS total") && text.includes("FROM listings l");
const isBoardCountQuery = (text: string) =>
  text.includes("SELECT COUNT(*)::int AS total") && text.includes("FROM moodboards m");
const isPersonCountQuery = (text: string) =>
  text.includes("SELECT COUNT(*)::int AS total") && text.includes("FROM users u");
const isListingRecheckQuery = (text: string) =>
  text.includes("SELECT id, seller_id FROM listings") &&
  text.includes("id = ANY($1::text[])");
const isListingCardQuery = (text: string) =>
  text.includes("FROM listings l") &&
  text.includes("LEFT JOIN users u") &&
  text.includes("l.id = ANY($1::text[])");
const isBoardsQuery = (text: string) =>
  text.includes("FROM moodboards m") && !isBoardCountQuery(text);
const isPeopleQuery = (text: string) =>
  text.includes("FROM users u") && !isPersonCountQuery(text);

function empty<T extends QueryResultRow>(): QueryResult<T> {
  return { rows: [] as T[], rowCount: 0 } as QueryResult<T>;
}

function rows<T extends QueryResultRow>(r: T[]): QueryResult<T> {
  return { rows: r, rowCount: r.length } as QueryResult<T>;
}

function fakeDb(matcher: (text: string) => QueryResult | undefined) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const db = {
    calls,
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ): Promise<QueryResult<T>> {
      calls.push({ text, params });
      return (matcher(text) ?? empty()) as QueryResult<T>;
    },
  };
  return db;
}

async function buildApp(db: ReturnType<typeof fakeDb>) {
  const app = Fastify();
  // `x-test-user` marks the request authenticated, mirroring the real
  // optionalAuthenticate hook — absent header means anonymous viewer.
  app.addHook("preHandler", async (request) => {
    const userId = request.headers["x-test-user"] as string | undefined;
    if (userId) {
      request.authUser = { userId, role: "user", sessionId: "s1" } as never;
    }
  });
  registerSearchRoutes({
    app,
    db: db as unknown as Pool,
    redis: createMockRedis(),
    createApiError: (code: string, message: string) =>
      Object.assign(new Error(message), { code }),
    resolveAuthenticatedUserId: (request) => request.authUser?.userId ?? "user_1",
  });
  await app.ready();
  return app;
}

// ── Offset ceiling ───────────────────────────────────────────────────────────

test("an offset past the adapter window is a 400 OFFSET_TOO_LARGE naming maxOffset", async () => {
  const db = fakeDb(() => undefined);
  const app = await buildApp(db);

  for (const offset of [151, 200, 500]) {
    const res = await app.inject({
      method: "GET",
      url: `/search?q=vintage&offset=${offset}`,
    });
    assert.equal(res.statusCode, 400, `offset=${offset} must be rejected`);

    const body = res.json() as {
      ok: boolean;
      error: string;
      code?: string;
      maxOffset?: number;
    };
    assert.equal(body.ok, false);
    assert.equal(body.code, "OFFSET_TOO_LARGE");
    assert.equal(body.maxOffset, 150);
    assert.match(body.error, /150/, "the error must name the offset ceiling");
  }

  // The guard runs before the block lookup / adapter fetch: a rejected page
  // costs no retrieval work.
  assert.equal(db.calls.length, 0);
});

test("offset=150 serves the deepest full page from the bounded fetch window", async () => {
  const db = fakeDb((text) => {
    if (isItemCountQuery(text)) return rows([{ total: DEEP_COUNT }]);
    if (isListingRecheckQuery(text)) {
      return rows(deepIds.map((id) => ({ id, seller_id: "usr_seed" })));
    }
    return undefined;
  });
  const app = await buildApp(db);

  const res = await app.inject({
    method: "GET",
    url: `/search?q=${DEEP_TOKEN}&offset=150&limit=100`,
  });
  assert.equal(res.statusCode, 200);

  const body = res.json() as {
    ok: boolean;
    total: number;
    totalSource?: string;
    items: Array<{ id: string }>;
  };
  assert.equal(body.ok, true);
  // Pre-fix this page sliced [150, 250) out of a 200-row fetch and returned
  // 50 rows at best; the ceiling now guarantees the whole page.
  assert.equal(body.items.length, 100);
  assert.equal(body.total, DEEP_COUNT);
  assert.equal(body.totalSource, "postgres_count");

  // The adapter was allowed to return the whole 260-document corpus — the
  // old `Math.min(limit + offset + 50, 200)` cap would have handed the
  // live-row re-check only 200 ids.
  const recheck = db.calls.find((call) => isListingRecheckQuery(call.text));
  assert.ok(recheck, "the item page must re-check hits against live listings");
  assert.equal((recheck.params?.[0] as string[]).length, DEEP_COUNT);
});

// ── Truthful totals ──────────────────────────────────────────────────────────

test("items total is the catalogue match count, never the page length", async () => {
  const db = fakeDb((text) => {
    if (isItemCountQuery(text)) return rows([{ total: 457 }]);
    if (isListingRecheckQuery(text)) {
      return rows(totalIds.map((id) => ({ id, seller_id: "usr_seed" })));
    }
    return undefined;
  });
  const app = await buildApp(db);

  const res = await app.inject({ method: "GET", url: `/search?q=${TOTAL_TOKEN}` });
  assert.equal(res.statusCode, 200);

  const body = res.json() as {
    ok: boolean;
    total: number;
    totalSource?: string;
    items: Array<{ id: string }>;
  };
  assert.equal(body.ok, true);
  assert.equal(body.items.length, 24, "the page is the default 24 rows");
  // The pre-fix response said 24 here — the page length masquerading as a
  // match total.
  assert.equal(body.total, 457);
  assert.equal(body.totalSource, "postgres_count");
});

test("the item total COUNT mirrors the page filters, status gate and blocks", async () => {
  const db = fakeDb((text) => {
    if (isBlocksQuery(text)) return rows([{ other_id: "usr_blocked" }]);
    if (isItemCountQuery(text)) return rows([{ total: 2 }]);
    return undefined;
  });
  const app = await buildApp(db);

  const res = await app.inject({
    method: "GET",
    url:
      `/search?q=filterscope&category=Jackets&condition=good&size=M` +
      `&minPrice=10&maxPrice=100&acceptsOffers=true`,
    headers: { "x-test-user": "viewer_1" },
  });
  assert.equal(res.statusCode, 200);

  const body = res.json() as { total: number; totalSource?: string };
  assert.equal(body.total, 2);
  assert.equal(body.totalSource, "postgres_count");

  const countCall = db.calls.find((call) => isItemCountQuery(call.text));
  assert.ok(countCall, "the items leg must run a COUNT for the true total");
  assert.match(countCall.text, /l\.status = 'active'/);
  assert.match(countCall.text, /l\.category = \$/);
  assert.match(countCall.text, /l\.condition = \$/);
  assert.match(countCall.text, /l\.size = \$/);
  assert.match(countCall.text, /l\.price_gbp >= \$/);
  assert.match(countCall.text, /l\.price_gbp <= \$/);
  assert.match(countCall.text, /l\.accepts_offers = TRUE/);
  assert.match(countCall.text, /NOT \(l\.seller_id = ANY\(\$\d+::text\[\]\)\)/);
  assert.match(countCall.text, /unnest\(\$1::text\[\]\)/);
  assert.match(countCall.text, /l\.title ILIKE/);
  // Bound in predicate order: terms, category, condition, size, price min,
  // price max, blocked sellers (the accepts-offers filter binds no value).
  assert.deepEqual(countCall.params, [
    ["filterscope"],
    "Jackets",
    "good",
    "M",
    10,
    100,
    ["usr_blocked"],
  ]);
});

test("people and boards totals come from their COUNT mirrors, not the page", async () => {
  const db = fakeDb((text) => {
    if (isBoardCountQuery(text)) return rows([{ total: 41 }]);
    if (isPersonCountQuery(text)) return rows([{ total: 12 }]);
    if (isBoardsQuery(text)) return rows([BOARD_ROW]);
    if (isPeopleQuery(text)) return rows([PERSON_ROW]);
    return undefined;
  });
  const app = await buildApp(db);

  const boards = await app.inject({
    method: "GET",
    url: "/search?q=denim&scope=boards",
  });
  assert.equal(boards.statusCode, 200);
  const boardsBody = boards.json() as {
    total: number;
    totalSource?: string;
    items: unknown[];
  };
  assert.equal(boardsBody.items.length, 1);
  assert.equal(boardsBody.total, 41);
  assert.equal(boardsBody.totalSource, "postgres_count");

  const people = await app.inject({
    method: "GET",
    url: "/search?q=vicky&scope=people",
  });
  assert.equal(people.statusCode, 200);
  const peopleBody = people.json() as {
    total: number;
    totalSource?: string;
    items: unknown[];
  };
  assert.equal(peopleBody.items.length, 1);
  assert.equal(peopleBody.total, 12);
  assert.equal(peopleBody.totalSource, "postgres_count");

  // The COUNT mirrors run the same visibility/block predicate as the page.
  const boardCount = db.calls.find((call) => isBoardCountQuery(call.text));
  assert.ok(boardCount);
  assert.match(boardCount.text, /m\.visibility = 'public'/);
  assert.match(boardCount.text, /m\.deleted_at IS NULL/);
  assert.match(boardCount.text, /NOT \(m\.creator_id = ANY\(\$2::text\[\]\)\)/);

  const personCount = db.calls.find((call) => isPersonCountQuery(call.text));
  assert.ok(personCount);
  assert.match(personCount.text, /u\.search_visibility = 'visible'/);
  assert.match(personCount.text, /u\.is_erased = FALSE/);
  assert.match(personCount.text, /NOT \(u\.id = ANY\(\$3::text\[\]\)\)/);
});

// ── Fused scope ──────────────────────────────────────────────────────────────

test("scope=all reports summed true counts and applies offset to the fused window", async () => {
  const db = fakeDb((text) => {
    if (isItemCountQuery(text)) return rows([{ total: 500 }]);
    if (isPersonCountQuery(text)) return rows([{ total: 7 }]);
    if (isBoardCountQuery(text)) return rows([{ total: 3 }]);
    if (isListingCardQuery(text)) return rows([FUSED_CARD_ROW]);
    if (isPeopleQuery(text)) return rows([PERSON_ROW]);
    if (isBoardsQuery(text)) return rows([BOARD_ROW]);
    return undefined;
  });
  const app = await buildApp(db);

  const first = await app.inject({
    method: "GET",
    url: `/search?q=${FUSED_TOKEN}&scope=all&limit=2`,
  });
  assert.equal(first.statusCode, 200);
  const firstBody = first.json() as {
    total: number;
    totalSource?: string;
    counts: { items: number; people: number; boards: number };
    results: Array<{ type: string }>;
  };
  // 500 items + 7 people + 3 boards: the fused page length (2) must never be
  // reported as the total.
  assert.equal(firstBody.total, 510);
  assert.equal(firstBody.totalSource, "postgres_count");
  assert.equal(firstBody.results.length, 2);
  assert.deepEqual(
    firstBody.results.map((hit) => hit.type),
    ["item", "person"],
  );
  // counts stays the per-scope contribution to the fused window, before the
  // page slice.
  assert.deepEqual(firstBody.counts, { items: 1, people: 1, boards: 1 });

  // The pre-fix route ignored `offset` for scope=all and answered page 1 for
  // every request; the fusion now pages by rank (RRF over the top
  // offset+limit entries of each scope).
  const second = await app.inject({
    method: "GET",
    url: `/search?q=${FUSED_TOKEN}&scope=all&limit=2&offset=1`,
  });
  assert.equal(second.statusCode, 200);
  const secondBody = second.json() as {
    total: number;
    results: Array<{ type: string }>;
  };
  assert.equal(secondBody.total, 510);
  assert.equal(secondBody.results.length, 2);
  assert.deepEqual(
    secondBody.results.map((hit) => hit.type),
    ["person", "board"],
    "offset must page the fused ranking instead of repeating page 1",
  );
});
