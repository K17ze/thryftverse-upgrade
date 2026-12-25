/**
 * GET /search/listings — pg_trgm fallback tests (migration 298).
 *
 * Registers the real `registerSearchExtendedRoutes` against a minimal
 * Fastify app with a scripted `pg.Pool` and the in-memory mock Redis from
 * searchCache.ts (same pattern as savedSearches.test.ts). The pool script
 * answers "0 rows" to the FTS query so the trigram/substring fallback
 * path is exercised, and records every SQL statement so tests can assert
 * which clauses the fallback query actually contained.
 *
 * Covered:
 *   - typo-length queries (>= 3 chars) get trgm similarity clauses and
 *     report fallbackReason 'fts_no_matches_trgm'
 *   - 2-char queries stay substring-only and keep reporting
 *     'fts_no_matches_ilike_fallback' (trgm on short strings is garbage)
 *   - relevance sort ranks fallback hits by GREATEST(title, brand)
 *     similarity; non-relevance sorts keep the caller's ORDER BY
 *   - status='active' and structured filters carry into the fallback
 *   - fallbackReason survives the results-cache round trip
 *   - a successful FTS query never reports a fallback
 */

import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import type { Pool, QueryResult, QueryResultRow } from "pg";

import { registerSearchExtendedRoutes } from "./searchExtended.js";
import { createMockRedis, setCachedSearchResult } from "../lib/searchCache.js";

const LISTING_ROW = {
  id: "lst_1",
  seller_id: "usr_1",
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
};

function empty<T extends QueryResultRow>(): QueryResult<T> {
  return { rows: [] as T[], rowCount: 0 } as QueryResult<T>;
}

function rows<T extends QueryResultRow>(r: T[]): QueryResult<T> {
  return { rows: r, rowCount: r.length } as QueryResult<T>;
}

const isFtsQuery = (text: string) => text.includes("l.search_vector @@");
const isFallbackQuery = (text: string) =>
  text.includes("POSITION(f_unaccent(lower($1)) IN f_unaccent(lower(l.title)))");
const isMediaQuery = (text: string) => text.includes("FROM listing_images");

function fakeDb(matcher: (text: string, params?: unknown[]) => QueryResult | undefined) {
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
    fallbackCalls() {
      return calls.filter((c) => isFallbackQuery(c.text));
    },
  };
  return db;
}

async function buildApp(
  db: ReturnType<typeof fakeDb>,
  redis = createMockRedis(),
  viewerId?: string,
) {
  const app = Fastify();
  if (viewerId) {
    // /search/listings is a public route with optional auth — the harness
    // stands in for optionalAuthenticate attaching the viewer.
    app.addHook("preHandler", async (request) => {
      (request as { authUser?: { userId: string; role: string; sessionId: string } }).authUser = {
        userId: viewerId,
        role: "user",
        sessionId: "sess_test",
      };
    });
  }
  registerSearchExtendedRoutes({
    app,
    db: db as unknown as Pool,
    readDb: db as unknown as Pool,
    redis,
  });
  await app.ready();
  return app;
}

// ── Trigram fallback ──────────────────────────────────────────────────────────

test("typo query falls back to trgm similarity and discloses the reason", async () => {
  const db = fakeDb((text) => {
    if (isFtsQuery(text)) return empty(); // FTS misses on "nikee"
    if (isFallbackQuery(text)) return rows([LISTING_ROW]);
    if (isMediaQuery(text)) return empty();
    return undefined;
  });
  const app = await buildApp(db);

  const res = await app.inject({ method: "GET", url: "/search/listings?q=nikee" });
  assert.equal(res.statusCode, 200);

  const body = res.json() as {
    ok: boolean;
    fallback?: boolean;
    retrievalMeta?: { method: string; fallbackReason?: string };
    items: Array<{ id: string; title: string }>;
  };
  assert.equal(body.ok, true);
  assert.equal(body.fallback, true);
  assert.equal(body.retrievalMeta?.method, "lexical");
  assert.equal(body.retrievalMeta?.fallbackReason, "fts_no_matches_trgm");
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].title, LISTING_ROW.title);

  const fallbackSql = db.fallbackCalls()[0]?.text ?? "";
  // Accent-folding predicates (migration 327): the query text and columns
  // both pass through f_unaccent so "cafe" matches "café" and the folded
  // trigram expression indexes serve the scan.
  assert.match(fallbackSql, /f_unaccent\(l\.title\) % f_unaccent\(\$1\)/);
  assert.match(fallbackSql, /similarity\(f_unaccent\(l\.title\), f_unaccent\(\$1\)\) > 0\.2/);
  assert.match(fallbackSql, /f_unaccent\(COALESCE\(l\.brand, ''\)\) % f_unaccent\(\$1\)/);
  assert.match(fallbackSql, /similarity\(f_unaccent\(COALESCE\(l\.brand, ''\)\), f_unaccent\(\$1\)\) > 0\.25/);
  // Substring clauses are preserved alongside the trigram ones.
  assert.match(fallbackSql, /POSITION\(f_unaccent\(lower\(\$1\)\) IN f_unaccent\(lower\(l\.title\)\)\) > 0/);
  // Same visibility/scope filters as the primary query.
  assert.match(fallbackSql, /l\.status = 'active'/);
  // Relevance sort ranks by best title/brand similarity, demoted by the
  // seller-reach multiplier for 'limited' sellers.
  assert.match(fallbackSql, /ORDER BY GREATEST\(similarity\(f_unaccent\(l\.title\), f_unaccent\(\$1\)\), similarity\(f_unaccent\(COALESCE\(l\.brand, ''\)\), f_unaccent\(\$1\)\)\) \* CASE COALESCE\(u\.reach_state, 'normal'\)/);
});

test("categorical columns use word-boundary matching, not substring (W33)", async () => {
  const db = fakeDb((text) => {
    if (isFtsQuery(text)) return empty();
    if (isFallbackQuery(text)) return rows([LISTING_ROW]);
    if (isMediaQuery(text)) return empty();
    return undefined;
  });
  const app = await buildApp(db);

  const res = await app.inject({ method: "GET", url: "/search/listings?q=men" });
  assert.equal(res.statusCode, 200);

  // Both the primary FTS leg (select + count) and the fallback leg must
  // anchor categorical columns on \m…\M word boundaries — 'men' must not
  // match inside 'women', 'tote' not inside 'Toteme'.
  const organicSql = db.calls
    .filter((c) => isFtsQuery(c.text) || isFallbackQuery(c.text))
    .map((c) => c.text);
  assert.ok(organicSql.length >= 3, "primary select, count and fallback should have run");
  for (const sql of organicSql) {
    for (const col of ["l.brand", "l.category", "l.size", "l.condition"]) {
      assert.ok(
        !sql.includes(`POSITION(f_unaccent(lower($1)) IN f_unaccent(lower(COALESCE(${col}`),
        `categorical column ${col} must not use raw POSITION substring matching`,
      );
      assert.ok(
        sql.includes(`f_unaccent(lower(COALESCE(${col}, ''))) ~* ('\\m' || regexp_replace(`),
        `categorical column ${col} must use the word-boundary regex leg`,
      );
    }
    // The query text is regexp-escaped before the anchors are applied —
    // a q of '.*' can only match a literal '.*'.
    assert.ok(sql.includes("regexp_replace(f_unaccent(lower($1))"));
    assert.ok(sql.includes("'(e?s)?\\M')"));
  }
  // Long-text columns keep substring matching on the fallback leg.
  const fallbackSql = db.fallbackCalls()[0]?.text ?? "";
  assert.match(fallbackSql, /POSITION\(f_unaccent\(lower\(\$1\)\) IN f_unaccent\(lower\(l\.title\)\)\) > 0/);
  assert.match(fallbackSql, /POSITION\(f_unaccent\(lower\(\$1\)\) IN f_unaccent\(lower\(l\.description\)\)\) > 0/);
});

test("2-char query stays substring-only and keeps the ilike fallback reason", async () => {
  const db = fakeDb((text) => {
    if (isFtsQuery(text)) return empty();
    if (isFallbackQuery(text)) return rows([LISTING_ROW]);
    return undefined;
  });
  const app = await buildApp(db);

  const res = await app.inject({ method: "GET", url: "/search/listings?q=ni" });
  assert.equal(res.statusCode, 200);

  const body = res.json() as {
    retrievalMeta?: { fallbackReason?: string };
  };
  assert.equal(body.retrievalMeta?.fallbackReason, "fts_no_matches_ilike_fallback");

  const fallbackSql = db.fallbackCalls()[0]?.text ?? "";
  assert.ok(fallbackSql.length > 0, "fallback query should have run");
  assert.ok(!fallbackSql.includes("similarity("), "short queries must not emit similarity()");
  assert.ok(!fallbackSql.includes("% $1"), "short queries must not emit the % operator");
  assert.ok(!fallbackSql.includes("GREATEST(similarity"), "short queries must not rank by similarity");
});

test("non-relevance sort keeps the caller's ORDER BY in the trgm fallback", async () => {
  const db = fakeDb((text) => {
    if (isFtsQuery(text)) return empty();
    if (isFallbackQuery(text)) return rows([LISTING_ROW]);
    return undefined;
  });
  const app = await buildApp(db);

  const res = await app.inject({
    method: "GET",
    url: "/search/listings?q=nikee&sort=price_asc",
  });
  assert.equal(res.statusCode, 200);

  const fallbackSql = db.fallbackCalls()[0]?.text ?? "";
  // Trigram matching still applies to WHERE…
  assert.match(fallbackSql, /f_unaccent\(l\.title\) % f_unaccent\(\$1\)/);
  // …but ordering stays the requested price sort, not similarity.
  assert.match(fallbackSql, /ORDER BY l\.price_gbp ASC, l\.id DESC/);
  assert.ok(!fallbackSql.includes("GREATEST(similarity"));
});

test("structured filters carry into the fallback query", async () => {
  const db = fakeDb((text) => {
    if (isFtsQuery(text)) return empty();
    if (isFallbackQuery(text)) return rows([LISTING_ROW]);
    return undefined;
  });
  const app = await buildApp(db);

  const res = await app.inject({
    method: "GET",
    url: "/search/listings?q=nikee&category=Shoes&priceMax=100",
  });
  assert.equal(res.statusCode, 200);

  const fallbackCall = db.fallbackCalls()[0];
  assert.ok(fallbackCall, "fallback query should have run");
  assert.match(fallbackCall.text, /LOWER\(l\.category\) = ANY\(\$\d+\)/);
  assert.match(fallbackCall.text, /l\.price_gbp <= \$\d+/);
  const params = (fallbackCall.params ?? []) as unknown[];
  assert.ok(
    params.some((p) => Array.isArray(p) && p.includes("shoes")),
    "category is bound as a resolved lowercase storable set",
  );
  assert.ok(params.includes(100));
});

test("fallbackReason survives the results-cache round trip", async () => {
  const db = fakeDb((text) => {
    if (isFtsQuery(text)) return empty();
    if (isFallbackQuery(text)) return rows([LISTING_ROW]);
    return undefined;
  });
  const app = await buildApp(db);

  const first = await app.inject({ method: "GET", url: "/search/listings?q=nikee" });
  assert.equal(first.statusCode, 200);
  const callsAfterMiss = db.calls.length;
  assert.ok(callsAfterMiss > 0);

  // setCachedSearchResult is fire-and-forget on a miss — flush microtasks
  // before the second request so the cache write has landed.
  await new Promise((resolve) => setImmediate(resolve));

  const second = await app.inject({ method: "GET", url: "/search/listings?q=nikee" });
  assert.equal(second.statusCode, 200);
  const body = second.json() as {
    fromCache?: boolean;
    fallback?: boolean;
    retrievalMeta?: { fallbackReason?: string };
  };
  assert.equal(body.fromCache, true);
  assert.equal(body.fallback, true);
  assert.equal(
    body.retrievalMeta?.fallbackReason,
    "fts_no_matches_trgm",
    "cached payload must still disclose the trgm fallback",
  );
  // Promoted-slot serving queries (listing_promotions etc.) legitimately run
  // per-request even on cache hits — daily-fee settlement and impression
  // eligibility are not cacheable. The assertion is about organic search
  // queries (FTS / fallback / media), which must not re-run.
  const organicCalls = (cs: typeof db.calls) =>
    cs.filter((c) => isFtsQuery(c.text) || isFallbackQuery(c.text) || isMediaQuery(c.text));
  assert.equal(
    organicCalls(db.calls).length,
    organicCalls(db.calls.slice(0, callsAfterMiss)).length,
    "cache hit must not re-run organic search queries",
  );
});

test("successful FTS results report no fallback", async () => {
  const db = fakeDb((text) => {
    if (isFtsQuery(text)) return rows([LISTING_ROW]);
    if (isMediaQuery(text)) return empty();
    return undefined;
  });
  const app = await buildApp(db);

  const res = await app.inject({ method: "GET", url: "/search/listings?q=nike" });
  assert.equal(res.statusCode, 200);

  const body = res.json() as {
    fallback?: boolean;
    retrievalMeta?: { method: string; fallbackReason?: string };
    items: Array<{ id: string; rank: number }>;
  };
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].rank, 0.12);
  assert.equal(body.fallback, undefined);
  assert.equal(body.retrievalMeta?.fallbackReason, undefined);
  assert.equal(
    db.fallbackCalls().length,
    0,
    "fallback query must not run when FTS produced rows",
  );
});

// ── Promoted slots honour the buyer's explicit filters ──────────────────────

test("an empty later page retains the exact search set and its total across cache reads", async () => {
  const db = fakeDb((text) => {
    if (isFtsQuery(text) && text.includes('COUNT(DISTINCT l.id)')) return rows([{ total: 25 }]);
    if (isFtsQuery(text)) return empty();
    if (isFallbackQuery(text)) return rows([LISTING_ROW]);
    return undefined;
  });
  const app = await buildApp(db);
  try {
    const url = '/search/listings?q=nike&page=3&limit=24';
    const first = await app.inject({ method: 'GET', url });
    assert.equal(first.statusCode, 200);
    const body = first.json();
    assert.equal(body.total, 25);
    assert.deepEqual(body.items, []);
    assert.equal(body.decision.fallback, false);
    assert.equal(body.retrievalMeta.fallbackReason, undefined);
    assert.equal(db.fallbackCalls().length, 0);
    const pageCall = db.calls.find((call) => isFtsQuery(call.text) && call.text.includes('LIMIT'));
    assert.deepEqual(pageCall?.params?.slice(-2), [24, 48]);
    await new Promise((resolve) => setImmediate(resolve));
    const second = await app.inject({ method: 'GET', url });
    const cached = second.json();
    assert.equal(cached.fromCache, true);
    assert.equal(cached.total, 25);
    assert.deepEqual(cached.items, []);
    assert.equal(cached.decision.fallback, false);
    assert.equal(db.fallbackCalls().length, 0);
  } finally {
    await app.close();
  }
});

test("an older-policy cached fallback page is recomputed before it can reach the buyer", async () => {
  const redis = createMockRedis();
  await setCachedSearchResult(redis, { q: 'nike', page: 3, limit: 24 }, {
    ok: true,
    query: 'nike',
    total: 500,
    fallback: true,
    decision: { policyVersion: 'listing-search-postgres-v3.1', capabilityLevel: 'postgres_lexical', fallback: true },
    items: [LISTING_ROW],
  });
  const db = fakeDb((text) => {
    if (isFtsQuery(text) && text.includes('COUNT(DISTINCT l.id)')) return rows([{ total: 25 }]);
    return undefined;
  });
  const app = await buildApp(db, redis);
  try {
    const result = await app.inject({ method: 'GET', url: '/search/listings?q=nike&page=3&limit=24' });
    assert.equal(result.statusCode, 200);
    const body = result.json();
    assert.equal(body.fromCache, false);
    assert.equal(body.total, 25);
    assert.deepEqual(body.items, []);
    assert.equal(body.decision.fallback, false);
    assert.equal(body.decision.policyVersion, 'listing-search-postgres-v3.2');
    assert.equal(db.fallbackCalls().length, 0);
  } finally {
    await app.close();
  }
});

test("the promoted-slot fetch receives the full explicit filter set", async () => {
  const db = fakeDb((text) => {
    if (isFtsQuery(text)) return rows([LISTING_ROW]);
    if (isMediaQuery(text)) return empty();
    return undefined;
  });
  const app = await buildApp(db);

  const res = await app.inject({
    method: "GET",
    url: "/search/listings?q=nike&category=Shoes&condition=good&brands=Nike,Adidas&sizes=UK%209&priceMin=10&priceMax=100&sustainableOnly=true",
  });
  assert.equal(res.statusCode, 200);

  // The shop-boost enrolment sweep INSERT also references
  // `listing_promotions p` and JOINs listings — discriminate on the
  // serving SELECT's paid-today clause, which only it carries.
  const promotedCall = db.calls.find((c) =>
    c.text.includes("FROM listing_promotions p") &&
    c.text.includes("spend_day = CURRENT_DATE"),
  );
  assert.ok(promotedCall, "the promoted serving query should run");
  // Every explicit filter is translated into a clause on the sponsored
  // candidate set — a Sponsored unit can never bypass them.
  assert.match(promotedCall.text, /LOWER\(l\.category\) = \$\d+/);
  assert.match(promotedCall.text, /l\.condition = \$\d+/);
  assert.match(promotedCall.text, /l\.brand = ANY\(\$\d+\)/);
  assert.match(promotedCall.text, /l\.size = ANY\(\$\d+\)/);
  assert.match(promotedCall.text, /l\.price_gbp >= \$\d+/);
  assert.match(promotedCall.text, /l\.price_gbp <= \$\d+/);
  assert.match(promotedCall.text, /sustainability_grade IN \('A', 'B'\)/);

  const params = (promotedCall.params ?? []) as unknown[];
  assert.ok(params.includes("shoes"));
  assert.ok(params.includes("good"));
  assert.ok(params.includes(10));
  assert.ok(params.includes(100));
  assert.ok(
    params.some((p) => Array.isArray(p) && p.includes("Nike") && p.includes("Adidas")),
    "brands[] is bound as an array param",
  );
  assert.ok(
    params.some((p) => Array.isArray(p) && p.includes("UK 9")),
    "sizes[] is bound as an array param",
  );
});

// ── Viewer hard exclusion (search-department closure) ───────────────────────
//
// The not_interested control must bind where it was exercised: a viewer who
// hid a listing no longer receives it from /search/listings, the match count
// describes the excluded set, and the response cache can never serve a page
// computed under a different exclusion set. The scripted pool stands in for
// Postgres honouring the bound `NOT (l.id = ANY($n))` clause — when the
// served SQL carries the exclusion, hidden ids are dropped from the returned
// rows; without the clause they would all be served, which is exactly the
// regression these locks fail on. Live Postgres behaviour remains pending
// (the clause binding is asserted; row-dropping is simulated).

const isExclusionInteractionsQuery = (text: string) =>
  text.includes("FROM interactions") &&
  text.includes("'not_interested', 'report_content'");
const isItemMutationQuery = (text: string) =>
  text.includes("FROM user_intent_mutations") && text.includes("ROW_NUMBER");
const hasExclusionClause = (text: string) => text.includes("NOT (l.id = ANY(");

/** True when this call's bound params include the exclusion array holding `id`. */
function callBindsExclusion(
  call: { text: string; params?: unknown[] },
  id: string,
): boolean {
  return (
    hasExclusionClause(call.text) &&
    (call.params ?? []).some(
      (p) => Array.isArray(p) && p.includes(id),
    )
  );
}

/**
 * The scripted-pool stand-in for the DB honouring the bound NOT clause:
 * hidden ids bound in the exclusion are dropped from the fixture rows.
 */
function serveHonouringExclusion(
  call: { text: string; params?: unknown[] },
  allRows: Array<{ id: string }>,
): Array<{ id: string }> {
  if (!hasExclusionClause(call.text)) return allRows;
  const bound = new Set(
    (call.params ?? []).flatMap((p) => (Array.isArray(p) ? (p as string[]) : [])),
  );
  return allRows.filter((row) => !bound.has(row.id));
}

const HIDDEN_INTERACTION = {
  listing_id: "lst_1",
  action: "not_interested",
  created_at: "2026-12-01T00:00:00.000Z",
};

function listingRow(id: string, title: string) {
  return { ...LISTING_ROW, id, title };
}

/** A cache payload the route's freshness guard accepts (current policy +
 *  reputation + like-count facts), so a fromCache assertion can only pass because the
 *  cache identity matched — not because the guard forced a recompute. */
function cachePayload(items: unknown[], total: number) {
  return {
    ok: true,
    query: "nike",
    total,
    decision: {
      policyVersion: "listing-search-postgres-v3.2",
      capabilityLevel: "postgres_lexical",
      fallback: false,
    },
    items: items.map((item) => ({
      ...(item as object),
      sellerRating: 4.5,
      sellerFeedbackCount: 12,
      likes: 7,
    })),
  };
}

const isCountQuery = (text: string) => text.includes("COUNT(DISTINCT l.id)");

test("a viewer who hid a listing does not receive it — the exclusion binds the page, the count and the served set", async () => {
  const db = fakeDb((text, params) => {
    if (isExclusionInteractionsQuery(text)) return rows([HIDDEN_INTERACTION]);
    if (isItemMutationQuery(text)) return empty();
    if (isFtsQuery(text)) {
      if (isCountQuery(text)) return rows([{ total: 1 }]);
      const fixture = [listingRow("lst_1", "hidden jacket"), listingRow("lst_2", "visible jacket")];
      return rows(serveHonouringExclusion({ text, params }, fixture));
    }
    if (isMediaQuery(text)) return empty();
    return undefined;
  });
  const app = await buildApp(db, createMockRedis(), "usr_viewer");
  try {
    const res = await app.inject({ method: "GET", url: "/search/listings?q=nike" });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { total: number; items: Array<{ id: string }> };

    // The hidden listing is not served, and the total describes the set
    // that actually is (the count ran under the same exclusion).
    assert.equal(body.total, 1);
    assert.deepEqual(body.items.map((i) => i.id), ["lst_2"]);

    // The exclusion bound the page SELECT and the match COUNT — no
    // post-cache filtering anywhere, so the count cannot desync the page.
    const pageCall = db.calls.find((c) => isFtsQuery(c.text) && !isCountQuery(c.text));
    assert.ok(pageCall, "the page query should have run");
    assert.ok(
      callBindsExclusion(pageCall, "lst_1"),
      "the organic page SQL must bind the viewer's exclusion set",
    );
    const countCall = db.calls.find((c) => isFtsQuery(c.text) && isCountQuery(c.text));
    assert.ok(countCall, "the match count should have run");
    assert.ok(
      callBindsExclusion(countCall, "lst_1"),
      "the match count must run under the same exclusion — truthful total",
    );
  } finally {
    await app.close();
  }
});

test("the trgm fallback leg carries the exclusion — a hidden listing cannot re-enter via the typo path", async () => {
  const db = fakeDb((text, params) => {
    if (isExclusionInteractionsQuery(text)) return rows([HIDDEN_INTERACTION]);
    if (isItemMutationQuery(text)) return empty();
    if (isFtsQuery(text)) {
      // Primary matched nothing → the fallback leg runs.
      if (isCountQuery(text)) return rows([{ total: 0 }]);
      return empty();
    }
    if (isFallbackQuery(text)) {
      if (isCountQuery(text)) return rows([{ total: 1 }]);
      const fixture = [listingRow("lst_1", "hidden jacket"), listingRow("lst_2", "visible jacket")];
      return rows(serveHonouringExclusion({ text, params }, fixture));
    }
    if (isMediaQuery(text)) return empty();
    return undefined;
  });
  const app = await buildApp(db, createMockRedis(), "usr_viewer");
  try {
    const res = await app.inject({ method: "GET", url: "/search/listings?q=nikee" });
    assert.equal(res.statusCode, 200);
    const body = res.json() as {
      fallback?: boolean;
      total: number;
      items: Array<{ id: string }>;
    };
    assert.equal(body.fallback, true);
    assert.deepEqual(body.items.map((i) => i.id), ["lst_2"]);
    assert.equal(body.total, 1);

    const fallbackPage = db.fallbackCalls().find((c) => !isCountQuery(c.text));
    assert.ok(fallbackPage, "the fallback page query should have run");
    assert.ok(
      callBindsExclusion(fallbackPage, "lst_1"),
      "the fallback leg must bind the exclusion too",
    );
    const fallbackCount = db.fallbackCalls().find((c) => isCountQuery(c.text));
    assert.ok(fallbackCount, "the fallback count should have run");
    assert.ok(
      callBindsExclusion(fallbackCount, "lst_1"),
      "the fallback count must run under the same exclusion",
    );
  } finally {
    await app.close();
  }
});

test("anonymous and exclusion-free viewers keep sharing the global cache entry", async () => {
  const redis = createMockRedis();
  // The route's filter bag carries the wire defaults (includeSold /
  // sustainableOnly / acceptsOffers / freeDelivery all default to false, and
  // `false` survives the hash normaliser — only undefined/null/'' drop), so
  // the seed must carry them too or the keys diverge for an unrelated reason.
  await setCachedSearchResult(
    redis,
    {
      q: "nike",
      page: 1,
      limit: 24,
      filters: { includeSold: false, sustainableOnly: false, acceptsOffers: false, freeDelivery: false },
    },
    cachePayload([listingRow("lst_1", "shared jacket")], 40),
  );
  // No exclusion rows for the authenticated viewer — the resolver runs and
  // comes back empty.
  const db = fakeDb((text) => {
    if (isExclusionInteractionsQuery(text)) return empty();
    if (isItemMutationQuery(text)) return empty();
    if (isFtsQuery(text)) return rows([listingRow("lst_1", "shared jacket")]);
    if (isMediaQuery(text)) return empty();
    return undefined;
  });
  const app = await buildApp(db, redis);
  try {
    // Anonymous: no viewer identity → no exclusion reads at all.
    const anon = await app.inject({ method: "GET", url: "/search/listings?q=nike" });
    assert.equal(anon.statusCode, 200);
    const anonBody = anon.json() as { fromCache?: boolean; total: number };
    assert.equal(anonBody.fromCache, true);
    assert.equal(anonBody.total, 40);
    assert.equal(
      db.calls.filter((c) => isExclusionInteractionsQuery(c.text) || isItemMutationQuery(c.text)).length,
      0,
      "anonymous viewers must not pay for viewer-exclusion reads",
    );

    // Authenticated but exclusion-free: the resolver runs (empty set), and
    // the request still reads the SAME global entry — the no-exclusion key
    // is byte-identical to the pre-exclusion key.
    const viewerApp = await buildApp(db, redis, "usr_plain");
    try {
      const viewer = await viewerApp.inject({ method: "GET", url: "/search/listings?q=nike" });
      const viewerBody = viewer.json() as { fromCache?: boolean; total: number };
      assert.equal(viewerBody.fromCache, true);
      assert.equal(viewerBody.total, 40);
      assert.equal(
        db.calls.filter((c) => isExclusionInteractionsQuery(c.text)).length >= 1,
        true,
        "authenticated viewers resolve their exclusion set (empty here)",
      );
      assert.equal(
        db.calls.filter((c) => hasExclusionClause(c.text)).length,
        0,
        "an empty exclusion set binds no clause — the shared SQL is unchanged",
      );
    } finally {
      await viewerApp.close();
    }
  } finally {
    await app.close();
  }
});

test("a hide-active viewer never reads the shared no-exclusion cache entry", async () => {
  const redis = createMockRedis();
  // The global entry contains the listing this viewer hid. Seeded under
  // the route's exact no-exclusion key (wire defaults included) so the
  // ONLY reason for the miss below is the exclusion-set hash.
  await setCachedSearchResult(
    redis,
    {
      q: "nike",
      page: 1,
      limit: 24,
      filters: { includeSold: false, sustainableOnly: false, acceptsOffers: false },
    },
    cachePayload([listingRow("lst_1", "hidden jacket")], 40),
  );
  const db = fakeDb((text, params) => {
    if (isExclusionInteractionsQuery(text)) return rows([HIDDEN_INTERACTION]);
    if (isItemMutationQuery(text)) return empty();
    if (isFtsQuery(text)) {
      if (isCountQuery(text)) return rows([{ total: 39 }]);
      const fixture = [listingRow("lst_1", "hidden jacket"), listingRow("lst_2", "visible jacket")];
      return rows(serveHonouringExclusion({ text, params }, fixture));
    }
    if (isMediaQuery(text)) return empty();
    return undefined;
  });
  const app = await buildApp(db, redis, "usr_viewer");
  try {
    const res = await app.inject({ method: "GET", url: "/search/listings?q=nike" });
    assert.equal(res.statusCode, 200);
    const body = res.json() as {
      fromCache?: boolean;
      total: number;
      items: Array<{ id: string }>;
    };
    // A page computed without the viewer's exclusions must never be served
    // to them: the set-keyed entry missed and the page was recomputed.
    assert.equal(body.fromCache, false);
    assert.equal(body.total, 39);
    assert.deepEqual(body.items.map((i) => i.id), ["lst_2"]);
  } finally {
    await app.close();
  }
});

test("show_fewer never excludes — dampening stays in ranking, the control read never selects it", async () => {
  const db = fakeDb((text, params) => {
    if (isExclusionInteractionsQuery(text)) {
      // Fed through even though the SQL filters on the action: the JS
      // guard is the backstop, the SQL filter is the primary lock.
      return rows([{ listing_id: "lst_1", action: "show_fewer", created_at: "2026-12-01T00:00:00.000Z" }]);
    }
    if (isItemMutationQuery(text)) return empty();
    if (isFtsQuery(text)) {
      if (isCountQuery(text)) return rows([{ total: 2 }]);
      return rows([listingRow("lst_1", "dampened jacket"), listingRow("lst_2", "other jacket")]);
    }
    if (isMediaQuery(text)) return empty();
    return undefined;
  });
  const app = await buildApp(db, createMockRedis(), "usr_viewer");
  try {
    const res = await app.inject({ method: "GET", url: "/search/listings?q=nike" });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { items: Array<{ id: string }> };
    // Both listings still served — show_fewer is a ranking signal, not a
    // hard exclusion, and this change must not have turned it into one.
    assert.deepEqual(body.items.map((i) => i.id), ["lst_1", "lst_2"]);
    assert.equal(
      db.calls.filter((c) => hasExclusionClause(c.text)).length,
      0,
      "a show_fewer-only viewer binds no exclusion clause",
    );
    const interactionQuery = db.calls.find((c) => isExclusionInteractionsQuery(c.text));
    assert.ok(interactionQuery, "the exclusion read should have run");
    assert.ok(
      !interactionQuery.text.includes("show_fewer"),
      "the exclusion read must not select show_fewer rows",
    );
  } finally {
    await app.close();
  }
});

test("a late undo lifts the exclusion — the ledger restore reverses the hide in search too", async () => {
  const db = fakeDb((text, params) => {
    if (isExclusionInteractionsQuery(text)) {
      // The hide committed first...
      return rows([{ listing_id: "lst_1", action: "not_interested", created_at: "2026-12-01T00:00:00.000Z" }]);
    }
    if (isItemMutationQuery(text)) {
      // ...and the undo (item-scope 'usual') committed after it (S21-03).
      return rows([{ target_id: "lst_1", direction: "usual", created_at: "2026-12-02T00:00:00.000Z" }]);
    }
    if (isFtsQuery(text)) {
      if (isCountQuery(text)) return rows([{ total: 2 }]);
      return rows([listingRow("lst_1", "restored jacket"), listingRow("lst_2", "other jacket")]);
    }
    if (isMediaQuery(text)) return empty();
    return undefined;
  });
  const app = await buildApp(db, createMockRedis(), "usr_viewer");
  try {
    const res = await app.inject({ method: "GET", url: "/search/listings?q=nike" });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { items: Array<{ id: string }> };
    // The restored listing is served again — the resolver's reversal
    // semantics are wired into the route, not just unit-tested.
    assert.deepEqual(body.items.map((i) => i.id), ["lst_1", "lst_2"]);
    assert.equal(
      db.calls.filter((c) => callBindsExclusion(c, "lst_1")).length,
      0,
      "a superseded hide must not bind any clause",
    );
  } finally {
    await app.close();
  }
});

test("pagination stays truthful with exclusions — count, pages and the cached re-serve all describe the excluded set", async () => {
  const db = fakeDb((text, params) => {
    if (isExclusionInteractionsQuery(text)) return rows([HIDDEN_INTERACTION]);
    if (isItemMutationQuery(text)) return empty();
    if (isFtsQuery(text)) {
      if (isCountQuery(text)) return rows([{ total: 25 }]);
      const fixture = [listingRow("lst_1", "hidden jacket"), listingRow("lst_2", "page-two jacket")];
      return rows(serveHonouringExclusion({ text, params }, fixture));
    }
    if (isMediaQuery(text)) return empty();
    return undefined;
  });
  const redis = createMockRedis();
  const app = await buildApp(db, redis, "usr_viewer");
  try {
    const url = "/search/listings?q=nike&page=2&limit=24";
    const first = await app.inject({ method: "GET", url });
    assert.equal(first.statusCode, 200);
    const body = first.json() as { total: number; items: Array<{ id: string }> };
    assert.equal(body.total, 25);
    assert.deepEqual(body.items.map((i) => i.id), ["lst_2"]);

    const pageCall = db.calls.find((c) => isFtsQuery(c.text) && !isCountQuery(c.text) && c.text.includes("LIMIT"));
    assert.ok(pageCall, "the page query should have run");
    assert.ok(callBindsExclusion(pageCall, "lst_1"), "the page must bind the exclusion");
    assert.deepEqual(pageCall.params?.slice(-2), [24, 24], "page 2 of 24 offsets by 24");
    const countCall = db.calls.find((c) => isFtsQuery(c.text) && isCountQuery(c.text));
    assert.ok(countCall, "the count should have run");
    assert.ok(callBindsExclusion(countCall, "lst_1"), "the count must bind the exclusion");

    // The set-keyed entry round-trips: the same page re-serves with the
    // same truthful total and the same excluded page.
    await new Promise((resolve) => setImmediate(resolve));
    const second = await app.inject({ method: "GET", url });
    const cached = second.json() as { fromCache?: boolean; total: number; items: Array<{ id: string }> };
    assert.equal(cached.fromCache, true);
    assert.equal(cached.total, 25);
    assert.deepEqual(cached.items.map((i) => i.id), ["lst_2"]);
  } finally {
    await app.close();
  }
});

// ── Served-set impressions exclude hidden listings ─────────────────────────

const promotedRow = (n: number, id: string) => ({
  promotion_id: `prm_${n}`,
  id,
  seller_id: "usr_ad",
  title: `Sponsored jacket ${n}`,
  description: "Paid placement.",
  price_gbp: "60.00",
  image_url: null,
  status: "active",
  category: "Shoes",
  brand: "Nike",
  size: "UK 9",
  condition: "good",
  original_price_gbp: null,
  shipping_method: null,
  shipping_payer: null,
  auction_ends_at: null,
  auction_bid_count: null,
  auction_current_bid_gbp: null,
  created_at: "2026-01-11T00:00:00.000Z",
});

const isPromotedServingQuery = (text: string) =>
  text.includes("FROM listing_promotions p") && text.includes("spend_day = CURRENT_DATE");
const isSellerStandingQuery = (text: string) =>
  text.includes("FROM listings l") && text.includes("INNER JOIN users u") && text.includes("ANY($1::text[])");
const isImpressionInsert = (text: string) => text.includes("INSERT INTO promotion_impressions");

test("a hidden listing is never a paid candidate — the promoted query binds the exclusion and no impression names it", async () => {
  // The viewer hid lst_ad_1, which is also a promoted placement.
  const HIDDEN_PROMOTED = "lst_ad_1";
  const organicFixture = Array.from({ length: 7 }, (_, i) =>
    listingRow(`lst_o${i + 1}`, `Organic jacket ${i + 1}`),
  );
  const promotedFixture = [promotedRow(1, HIDDEN_PROMOTED), promotedRow(2, "lst_ad_2")];
  const db = fakeDb((text, params) => {
    if (isExclusionInteractionsQuery(text)) {
      return rows([{ listing_id: HIDDEN_PROMOTED, action: "not_interested", created_at: "2026-12-01T00:00:00.000Z" }]);
    }
    if (isItemMutationQuery(text)) return empty();
    if (isFtsQuery(text)) {
      if (isCountQuery(text)) return rows([{ total: 7 }]);
      return rows(serveHonouringExclusion({ text, params }, organicFixture));
    }
    if (isMediaQuery(text)) return empty();
    if (isPromotedServingQuery(text)) {
      return rows(serveHonouringExclusion({ text, params }, promotedFixture));
    }
    if (isSellerStandingQuery(text)) {
      const ids = Array.isArray(params?.[0]) ? (params[0] as string[]) : [];
      return rows(
        ids.map((id) => ({
          listing_id: id,
          seller_id: "usr_ad",
          seller_username: "sponsored_seller",
          avg_rating: "4.80",
          review_count: "120",
        })),
      );
    }
    return undefined;
  });
  const app = await buildApp(db, createMockRedis(), "usr_viewer");
  try {
    const res = await app.inject({ method: "GET", url: "/search/listings?q=nike" });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { items: Array<{ id: string; promoted?: boolean }> };

    // The promoted serving query bound the hidden listing out of the
    // candidate set at the source — exclusion composes with the blend.
    const promotedCall = db.calls.find((c) => isPromotedServingQuery(c.text));
    assert.ok(promotedCall, "the promoted serving query should have run");
    assert.ok(
      callBindsExclusion(promotedCall, HIDDEN_PROMOTED),
      "the promoted candidate query must bind the viewer's exclusion set",
    );

    // 7 organics reach the slot-6 boundary: one slotted unit (the only
    // surviving candidate) — the hidden listing is not in the page.
    const promoted = body.items.filter((i) => i.promoted);
    assert.equal(promoted.length, 1);
    assert.equal(promoted[0]!.id, "lst_ad_2");
    assert.equal(body.items.some((i) => i.id === HIDDEN_PROMOTED), false);

    // Served-impression discipline: the recorded impression names only the
    // unit the response actually carried — never the hidden listing.
    const inserts = db.calls.filter((c) => isImpressionInsert(c.text));
    assert.equal(inserts.length, 1);
    const impressionParams = (inserts[0]!.params ?? []) as unknown[];
    assert.ok(!impressionParams.includes(HIDDEN_PROMOTED), "no impression may name a hidden listing");
    assert.deepEqual(impressionParams, ["prm_2", "lst_ad_2", "usr_viewer", "search"]);
  } finally {
    await app.close();
  }
});
