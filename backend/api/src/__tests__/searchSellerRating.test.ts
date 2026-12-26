/**
 * Seller reputation on `/search/listings` item cards.
 *
 * Gap being pinned: search-result cards carried no seller rating/feedback
 * count, so a buyer could not see (or filter by) seller standing on the grid —
 * a `minSellerRating` facet had no field to filter on. The fix joins the ONE
 * published-review aggregate the seller profile and chat cards already share
 * (`lib/listingChatCardFacts.ts`) into the search statement and emits
 * `sellerRating` + `sellerFeedbackCount` on every card, organic and sponsored.
 *
 * These are source-guard / mapper-level tests in this repo's convention — a
 * scripted `pg.Pool`, no live database (same pattern as
 * `routes/searchExtended.test.ts`). They pin:
 *   - the two emitted fields, one-decimal rating, null-for-unrated
 *   - the aggregate read: exactly one join per result set (no N+1)
 *   - `minSellerRating` is a truthful WHERE predicate on the page, its count
 *     and the fallback leg; unrated sellers never pass, even at floor 0
 *   - sponsored units carry the same standing (one batched resolver) and obey
 *     the floor
 *   - the floor rides the results cache key, so floors never share a page
 */

import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import type { Pool, QueryResult, QueryResultRow } from "pg";

import {
  computeSearchResults,
  minSellerRatingPredicate,
  registerSearchExtendedRoutes,
  searchListingsQuerySchema,
  sellerStandingForCard,
} from "../routes/searchExtended.js";
import { publishedReviewJoinSql } from "../lib/listingChatCardFacts.js";
import {
  createMockRedis,
  getCachedSearchResult,
  setCachedSearchResult,
} from "../lib/searchCache.js";

// ── Fixtures ─────────────────────────────────────────────────────────────────

const BASE_ROW = {
  seller_id: "usr_s1",
  title: "Nike Air Max 90 — barely worn",
  description: "Classic sneakers, great condition.",
  price_gbp: "45.00",
  image_url: "https://cdn.example.com/lst_1.jpg",
  created_at: "2026-01-10T00:00:00.000Z",
  rank_score: "0.12",
  seller_username: "sellerone",
  brand: "Nike",
  size: "UK 9",
  condition: "good",
  category: "Shoes",
  auction_ends_at: null,
  auction_bid_count: null,
  auction_current_bid_gbp: null,
  shipping_method: null,
  shipping_payer: null,
  accepts_offers: null,
};

/** Seller with a scored published review: 4.60 average over 12 reviews. */
const ratedRow = (id: string) => ({
  ...BASE_ROW,
  id,
  seller_rating: "4.60",
  seller_feedback_count: "12",
});

/** Seller with no published review at all — NULL rating, zero count. */
const unratedRow = (id: string) => ({
  ...BASE_ROW,
  id,
  seller_rating: null,
  seller_feedback_count: "0",
});

/** Every field an item card carried before this change — additive contract. */
const PRE_EXISTING_FIELDS = [
  "id", "sellerId", "title", "description", "priceGbp", "imageUrl", "images",
  "media", "rank", "createdAt", "brand", "size", "condition", "category",
  "auctionEndsAt", "bidCount", "currentBidGbp", "shippingMethod",
  "shippingPayer", "openToOffers", "seller",
] as const;

// ── SQL-shape helpers (same discriminator style as searchExtended.test.ts) ──

const isPageQuery = (text: string) =>
  (text.includes("l.search_vector @@") ||
    text.includes("POSITION(f_unaccent(lower($1)) IN f_unaccent(lower(l.title)))")) &&
  /LIMIT \$\d+ OFFSET \$\d+/.test(text);
const isPrimaryPage = (text: string) =>
  isPageQuery(text) && text.includes("l.search_vector @@");
const isFallbackPage = (text: string) =>
  isPageQuery(text) &&
  text.includes("POSITION(f_unaccent(lower($1)) IN f_unaccent(lower(l.title)))");
const isCountQuery = (text: string) => text.includes("COUNT(DISTINCT l.id)");
const isPrimaryCount = (text: string) =>
  isCountQuery(text) && text.includes("l.search_vector @@");
const isFallbackCount = (text: string) =>
  isCountQuery(text) &&
  text.includes("POSITION(f_unaccent(lower($1)) IN f_unaccent(lower(l.title)))");
const isMediaQuery = (text: string) => text.includes("FROM listing_images");
// The batched promotion read (migration 423 listing_bumps) — one statement
// for the whole page, the same no-N+1 discipline as the like counts.
const isBumpQuery = (text: string) =>
  text.includes("FROM listing_bumps") &&
  text.includes("listing_id = ANY");
// GAP-SOCIAL-01: the batched tile like-count read (lib/wishlistLikeCounts.ts).
const isLikeCountQuery = (text: string) =>
  text.includes("FROM interactions") &&
  text.includes("action = 'wishlist'") &&
  text.includes("listing_id = ANY");

function empty<T extends QueryResultRow>(): QueryResult<T> {
  return { rows: [] as T[], rowCount: 0 } as QueryResult<T>;
}

function rows<T extends QueryResultRow>(r: T[]): QueryResult<T> {
  return { rows: r, rowCount: r.length } as QueryResult<T>;
}

function fakeDb(
  matcher: (text: string, params?: unknown[]) => QueryResult | undefined,
) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const db = {
    calls,
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ): Promise<QueryResult<T>> {
      calls.push({ text, params });
      return (matcher(text, params) ?? empty()) as QueryResult<T>;
    },
  };
  return db;
}

async function buildApp(
  db: ReturnType<typeof fakeDb>,
  redis = createMockRedis(),
) {
  const app = Fastify();
  registerSearchExtendedRoutes({
    app,
    db: db as unknown as Pool,
    readDb: db as unknown as Pool,
    redis,
  });
  await app.ready();
  return app;
}

/** The 15 positional arguments before the reputation floor. */
function compute(
  db: ReturnType<typeof fakeDb>,
  q: string,
  minSellerRating?: number,
) {
  return computeSearchResults(
    db as unknown as Pool,
    q,
    24,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    "relevance",
    1,
    "search-seller-rating-test",
    false,
    undefined,
    undefined,
    false,
    false,
    minSellerRating,
  );
}

// ── Card projection ──────────────────────────────────────────────────────────

test("sellerStandingForCard: one-decimal rating, integer count, null for unrated", () => {
  assert.deepEqual(
    sellerStandingForCard({ seller_rating: "4.60", seller_feedback_count: "12" }),
    { sellerRating: 4.6, sellerFeedbackCount: 12 },
    "a numeric(3,2) average projects as a number with one decimal",
  );
  assert.deepEqual(
    sellerStandingForCard({ seller_rating: "4.333", seller_feedback_count: "3" }),
    { sellerRating: 4.3, sellerFeedbackCount: 3 },
    "the card shows one decimal (the filter compares the unrounded average)",
  );
  assert.deepEqual(
    sellerStandingForCard({ seller_rating: null, seller_feedback_count: "0" }),
    { sellerRating: null, sellerFeedbackCount: 0 },
    "no scored review is NULL, never a fabricated 0.0",
  );
  assert.deepEqual(
    sellerStandingForCard({}),
    { sellerRating: null, sellerFeedbackCount: 0 },
    "a payload without the joined columns degrades to the honest unrated signal",
  );
});

// ── Aggregate reuse (one source of truth) ───────────────────────────────────

test("the joined aggregate is the canonical published-review rule", () => {
  const join = publishedReviewJoinSql("l.seller_id");
  assert.equal(
    (join.match(/FROM order_reviews/g) ?? []).length,
    1,
    "one aggregate read for the whole result set — never one subquery per card",
  );
  assert.match(join, /LEFT JOIN LATERAL/, "the aggregate is a single joined subquery");
  assert.match(join, /seller_reviews ON true/);
  assert.match(
    join,
    /AVG\(r\.rating\) FILTER \(WHERE NOT r\.is_auto\)::numeric\(3,2\)/,
    "auto feedback must never move the average",
  );
  assert.match(
    join,
    /COUNT\(\*\)::text/,
    "the count includes auto feedback (it renders in the review list)",
  );
  assert.match(
    join,
    /COALESCE\(ps\.state, 'published'\) IN \('published', 'restored'\)/,
    "only published/restored reviews are public",
  );
  assert.match(join, /r\.seller_id = l\.seller_id/, "correlated on the listed seller");
});

test("minSellerRating excludes sellers with no rating — even at a floor of 0", () => {
  assert.equal(
    minSellerRatingPredicate("$3"),
    "seller_reviews.avg_rating IS NOT NULL AND seller_reviews.avg_rating >= $3",
    "no rating is not a high rating: the IS NOT NULL leg is the honest half",
  );
});

test("the wire contract accepts 0-5 and rejects out-of-range floors", () => {
  const parse = (value: string) =>
    searchListingsQuerySchema.safeParse({ q: "nike", minSellerRating: value });

  const zero = parse("0");
  assert.equal(zero.success, true);
  if (zero.success) assert.equal(zero.data.minSellerRating, 0);

  const fourPointFive = parse("4.5");
  assert.equal(fourPointFive.success, true);
  if (fourPointFive.success) {
    assert.equal(fourPointFive.data.minSellerRating, 4.5, "coerced from the query string");
  }

  assert.equal(parse("5").success, true);
  assert.equal(parse("6").success, false, "the scale ends at 5");
  assert.equal(parse("-1").success, false, "a negative floor is not a rating");

  // An empty wire value means "no floor": coercing it to 0 would silently
  // drop every unrated seller from the page.
  for (const blank of ["", "   "]) {
    const parsed = parse(blank);
    assert.equal(parsed.success, true);
    if (parsed.success) assert.equal(parsed.data.minSellerRating, undefined);
  }

  const absent = searchListingsQuerySchema.safeParse({ q: "nike" });
  assert.equal(absent.success, true);
  if (absent.success) assert.equal(absent.data.minSellerRating, undefined);
});

// ── Emitted fields + one join, not N+1 ─────────────────────────────────────

test("every card carries the two reputation fields from ONE joined aggregate read", async () => {
  const pageRows = [ratedRow("lst_1"), unratedRow("lst_2")];
  const db = fakeDb((text) => {
    if (isPrimaryCount(text)) return rows([{ total: 2 }]);
    if (isPrimaryPage(text)) return rows(pageRows);
    return undefined;
  });

  const out = await compute(db, "nike");
  const items = out.items as Array<Record<string, unknown>>;
  assert.equal(items.length, 2);

  // Pinned field 1: sellerRating — one decimal, numeric.
  assert.equal(items[0]!.sellerRating, 4.6);
  // Pinned field 2: sellerFeedbackCount — integer.
  assert.equal(items[0]!.sellerFeedbackCount, 12);
  // Null-for-unrated, with the honest zero count.
  assert.equal(items[1]!.sellerRating, null, "an unreviewed seller is null, never 0");
  assert.equal(items[1]!.sellerFeedbackCount, 0);

  // The existing seller block's rating/reviewCount slots state the SAME
  // standing — a card cannot disagree with itself.
  const seller = items[0]!.seller as Record<string, unknown>;
  assert.equal(seller.rating, 4.6);
  assert.equal(seller.reviewCount, 12);

  // Additive: every pre-existing card field survives.
  for (const field of PRE_EXISTING_FIELDS) {
    assert.ok(field in items[0]!, `existing card field "${field}" must stay`);
  }

  // One aggregate join per result set: the page statement reads order_reviews
  // exactly once and no per-listing query is issued.
  const aggregateCalls = db.calls.filter((call) => call.text.includes("FROM order_reviews"));
  assert.equal(aggregateCalls.length, 1, "the aggregate is read once for the page");
  const pageCall = db.calls.find((call) => isPrimaryPage(call.text));
  assert.ok(pageCall, "the joined page statement ran");
  assert.equal(
    pageCall!.text,
    aggregateCalls[0]!.text,
    "the single aggregate read rides the page statement, not a separate query",
  );
  // Five reads for the whole page: page + truthful count + media projection
  // + batched like counts + the batched promotion status (migration 423
  // listing_bumps — the promoted-card marker reads active bumps in ONE
  // statement). No query per card.
  assert.equal(
    db.calls.length,
    5,
    "page + truthful count + media projection + batched like counts + batched bump status — no query per card",
  );
  // GAP-SOCIAL-01: the tile like-count read is ONE batched statement for the
  // whole page (interactions, action='wishlist', listing_id = ANY(...)) — it
  // must never become a per-card query.
  const likeCountCalls = db.calls.filter((call) => isLikeCountQuery(call.text));
  assert.equal(likeCountCalls.length, 1, "the like counts ride one batched read");
  // The promotion read carries the same discipline: ONE batched statement for
  // the whole page, never a per-card probe.
  const bumpCalls = db.calls.filter((call) => isBumpQuery(call.text));
  assert.equal(bumpCalls.length, 1, "the bump status rides one batched read");

  // The join sits above the page's LIMIT for an unfiltered read, so at most
  // `limit` sellers are probed; the plan note in the route documents the
  // order_reviews_seller_idx dependency.
  assert.match(pageCall!.text, /seller_reviews\.avg_rating AS seller_rating/);
  assert.match(pageCall!.text, /seller_reviews\.review_count AS seller_feedback_count/);
});

test("the page cost does not grow with the number of cards", async () => {
  const oneCard = fakeDb((text) => {
    if (isPrimaryCount(text)) return rows([{ total: 1 }]);
    if (isPrimaryPage(text)) return rows([ratedRow("lst_1")]);
    return undefined;
  });
  const manyCards = fakeDb((text) => {
    const cards = Array.from({ length: 5 }, (_, index) => ratedRow(`lst_${index}`));
    if (isPrimaryCount(text)) return rows([{ total: 5 }]);
    if (isPrimaryPage(text)) return rows(cards);
    return undefined;
  });

  await compute(oneCard, "nike");
  await compute(manyCards, "nike");
  assert.equal(
    oneCard.calls.length,
    manyCards.calls.length,
    "5 cards cost the same statements as 1 — the aggregate is joined, not looped",
  );
});

test("the unfiltered COUNT does not join the review aggregate", async () => {
  const db = fakeDb((text) => {
    if (isPrimaryPage(text)) return rows([ratedRow("lst_1")]);
    if (isPrimaryCount(text)) return rows([{ total: 1 }]);
    return undefined;
  });
  await compute(db, "nike");

  const countCall = db.calls.find((call) => isPrimaryCount(call.text));
  assert.ok(countCall);
  assert.ok(
    !countCall!.text.includes("FROM order_reviews"),
    "an ordinary total must not pay for a projection it does not read",
  );
});

// ── minSellerRating filter semantics ────────────────────────────────────────

test("minSellerRating is a WHERE predicate on the page and its count", async () => {
  const db = fakeDb((text) => {
    if (isPrimaryCount(text)) return rows([{ total: 1 }]);
    if (isPrimaryPage(text)) return rows([ratedRow("lst_1")]);
    return undefined;
  });

  await compute(db, "nike", 4.5);

  const pageCall = db.calls.find((call) => isPrimaryPage(call.text));
  assert.ok(pageCall);
  // Truthful filter: applied before LIMIT, with the explicit no-rating guard.
  assert.match(
    pageCall!.text,
    /seller_reviews\.avg_rating IS NOT NULL AND seller_reviews\.avg_rating >= \$2/,
  );
  assert.match(pageCall!.text, /seller_reviews ON true/);
  assert.deepEqual(
    (pageCall!.params ?? []).slice(0, 4),
    ["nike", 4.5, 24, 0],
    "the floor is bound before LIMIT/OFFSET",
  );

  const countCall = db.calls.find((call) => isPrimaryCount(call.text));
  assert.ok(countCall);
  assert.match(
    countCall!.text,
    /seller_reviews\.avg_rating IS NOT NULL AND seller_reviews\.avg_rating >= \$2/,
    "the total must be counted under the same floor, or it would lie",
  );
  assert.deepEqual((countCall!.params ?? [])[0], "nike");
  assert.deepEqual((countCall!.params ?? [])[1], 4.5);
});

test("the floor carries into the trgm/substring fallback leg and its count", async () => {
  const db = fakeDb((text) => {
    if (isPrimaryCount(text)) return rows([{ total: 0 }]);
    if (isFallbackCount(text)) return rows([{ total: 1 }]);
    if (isFallbackPage(text)) return rows([ratedRow("lst_1")]);
    return undefined; // primary page empty → the fallback leg runs
  });

  const out = await compute(db, "nikee", 4.5);
  assert.equal(out.fallback, true);
  const items = out.items as Array<Record<string, unknown>>;
  assert.equal(items[0]!.sellerRating, 4.6);

  const fallbackPage = db.calls.find((call) => isFallbackPage(call.text));
  assert.ok(fallbackPage, "the fallback page ran");
  assert.match(
    fallbackPage!.text,
    /seller_reviews\.avg_rating IS NOT NULL AND seller_reviews\.avg_rating >= \$2/,
    "a typo query must not drop the seller-reputation filter",
  );
  assert.ok(
    (fallbackPage!.params ?? []).includes(4.5),
    "the floor is bound on the fallback leg",
  );

  const fallbackCount = db.calls.find((call) => isFallbackCount(call.text));
  assert.ok(fallbackCount);
  assert.match(
    fallbackCount!.text,
    /seller_reviews\.avg_rating IS NOT NULL AND seller_reviews\.avg_rating >= \$2/,
  );
});

// ── Route wire contract + cache key ────────────────────────────────────────

test("GET /search/listings emits reputation and keys the results cache by the floor", async () => {
  const db = fakeDb((text) => {
    if (isPrimaryCount(text)) return rows([{ total: 1 }]);
    if (isPrimaryPage(text)) return rows([ratedRow("lst_1")]);
    return undefined;
  });
  const redis = createMockRedis();
  const app = await buildApp(db, redis);
  try {
    const first = await app.inject({ method: "GET", url: "/search/listings?q=nike" });
    assert.equal(first.statusCode, 200);
    const firstBody = first.json() as {
      fromCache: boolean;
      items: Array<Record<string, unknown>>;
    };
    assert.equal(firstBody.fromCache, false);
    assert.equal(firstBody.items[0]!.sellerRating, 4.6);
    assert.equal(firstBody.items[0]!.sellerFeedbackCount, 12);

    // Cache writes are fire-and-forget on a miss — flush before reading back.
    await new Promise((resolve) => setImmediate(resolve));

    // A different floor is a different result set: it must not be served the
    // unfiltered page from cache.
    const floored = await app.inject({
      method: "GET",
      url: "/search/listings?q=nike&minSellerRating=4.5",
    });
    assert.equal(floored.statusCode, 200);
    assert.equal((floored.json() as { fromCache: boolean }).fromCache, false);

    await new Promise((resolve) => setImmediate(resolve));
    const repeated = await app.inject({
      method: "GET",
      url: "/search/listings?q=nike&minSellerRating=4.5",
    });
    assert.equal(
      (repeated.json() as { fromCache: boolean }).fromCache,
      true,
      "the same floor must hit its own cache entry",
    );
  } finally {
    await app.close();
  }
});

test("a pre-deploy cache entry without reputation is recomputed, never served blind", async () => {
  const redis = createMockRedis();
  // The same key the route builds for ?q=nike: false booleans survive hashing.
  const cacheParams = {
    q: "nike",
    filters: { acceptsOffers: false, includeSold: false, sustainableOnly: false },
    sort: "relevance" as const,
    page: 1,
    limit: 24,
  };
  await setCachedSearchResult(redis, cacheParams, {
    ok: true,
    query: "nike",
    total: 1,
    decision: {
      policyVersion: "listing-search-postgres-v3.2",
      capabilityLevel: "postgres_lexical",
      fallback: false,
    },
    // A card cached before this deploy: no sellerRating/sellerFeedbackCount.
    items: [{ ...BASE_ROW, id: "lst_legacy" }],
  });
  assert.ok(
    await getCachedSearchResult(redis, cacheParams),
    "the seeded entry must be findable under the route's own key",
  );

  const db = fakeDb((text) => {
    if (isPrimaryCount(text)) return rows([{ total: 1 }]);
    if (isPrimaryPage(text)) return rows([ratedRow("lst_1")]);
    return undefined;
  });
  const app = await buildApp(db, redis);
  try {
    const res = await app.inject({ method: "GET", url: "/search/listings?q=nike" });
    assert.equal(res.statusCode, 200);
    const body = res.json() as {
      fromCache: boolean;
      items: Array<Record<string, unknown>>;
    };
    assert.equal(
      body.fromCache,
      false,
      "a card missing its seller standing must be recomputed, not served",
    );
    assert.equal(body.items[0]!.sellerRating, 4.6);
  } finally {
    await app.close();
  }
});

// ── Sponsored units: same standing, one batched resolver, floor applies ────
const PROMOTED_ROW = {
  promotion_id: "prm_1",
  id: "lst_ad",
  seller_id: "usr_ad",
  title: "Sponsored archival coat",
  description: null,
  price_gbp: "80.00",
  image_url: null,
  status: "active",
  category: "Coats",
  brand: "Acme",
  size: "M",
  condition: "good",
  original_price_gbp: null,
  shipping_method: null,
  shipping_payer: null,
  accepts_offers: null,
  auction_ends_at: null,
  auction_bid_count: null,
  auction_current_bid_gbp: null,
  created_at: "2026-01-01T00:00:00.000Z",
};

const PROMOTED_STANDING = {
  listing_id: "lst_ad",
  seller_id: "usr_ad",
  seller_username: "adseller",
  avg_rating: "4.20",
  review_count: "5",
};

function promotedDb(organicCount: number) {
  const organic = Array.from({ length: organicCount }, (_, index) => ratedRow(`lst_o${index}`));
  return fakeDb((text) => {
    if (isMediaQuery(text)) return empty();
    if (isPrimaryCount(text)) return rows([{ total: organicCount }]);
    if (isPrimaryPage(text)) return rows(organic);
    // The paid-serving SELECT (the only statement carrying this clause).
    if (text.includes("FROM listing_promotions p") && text.includes("spend_day = CURRENT_DATE")) {
      return rows([PROMOTED_ROW]);
    }
    // The shared batched seller-standing resolver.
    if (text.includes("l.id AS listing_id")) return rows([PROMOTED_STANDING]);
    return undefined;
  });
}

test("a sponsored card states the same reputation from ONE batched standing query", async () => {
  // Six organic rows reach the first sponsored slot boundary.
  const db = promotedDb(6);
  const app = await buildApp(db);
  try {
    const res = await app.inject({ method: "GET", url: "/search/listings?q=nike" });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { items: Array<Record<string, unknown>> };

    const sponsored = body.items.find((item) => item.promoted === true);
    assert.ok(sponsored, "the sponsored unit reached a real slot boundary");
    assert.equal(sponsored!.sellerRating, 4.2);
    assert.equal(sponsored!.sellerFeedbackCount, 5);
    const sponsoredSeller = sponsored!.seller as Record<string, unknown>;
    assert.equal(sponsoredSeller.username, "adseller");
    assert.equal(sponsoredSeller.rating, 4.2);
    assert.equal(sponsoredSeller.reviewCount, 5);

    const standingCalls = db.calls.filter((call) => call.text.includes("l.id AS listing_id"));
    assert.equal(
      standingCalls.length,
      1,
      "one batched standing query — never one query per sponsored unit",
    );
    assert.deepEqual(
      (standingCalls[0]!.params ?? [])[0],
      ["lst_ad"],
      "the resolver is keyed by the candidate ids",
    );
  } finally {
    await app.close();
  }
});

test("a below-floor sponsor is dropped instead of bypassing the rating filter", async () => {
  // The sponsored seller averages 4.20; the buyer asked for 4.5+.
  const db = promotedDb(6);
  const app = await buildApp(db);
  try {
    const res = await app.inject({
      method: "GET",
      url: "/search/listings?q=nike&minSellerRating=4.5",
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { items: Array<Record<string, unknown>> };
    assert.equal(body.items.length, 6, "only the six organic cards remain");
    assert.ok(
      !body.items.some((item) => item.promoted === true),
      "a paid unit may not violate the buyer's rating floor",
    );
  } finally {
    await app.close();
  }
});
