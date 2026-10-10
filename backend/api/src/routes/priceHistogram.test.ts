/**
 * GET /search/price-histogram — route tests (W29-B).
 *
 * Registers the real `registerSearchExtendedRoutes` against a minimal
 * Fastify app with a scripted `pg.Pool` and the in-memory mock Redis from
 * searchCache.ts (same pattern as searchExtended.test.ts). The pool
 * answers the MIN/MAX stats aggregate and the GROUP BY bucket_index
 * count query from scripts, and records every SQL statement so tests can
 * assert which match leg and which filters ran.
 *
 * Covered:
 *   - empty set → { buckets: [] }
 *   - degenerate domain (single price / min == max) → { buckets: [] }
 *     with the observed min/max still reported honestly
 *   - integer-pence contiguous buckets with truthful per-bucket counts
 *   - a >30 bucket request collapses to the 30-bucket ceiling
 *   - structured filters and the FTS predicate reach the aggregate
 *   - a zero-match primary escalates to the trgm/substring fallback leg
 *     (and the response discloses it), browse requests run ILIKE
 *   - the result cache serves the second identical request
 */

import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import type { Pool, QueryResult, QueryResultRow } from "pg";

import { registerSearchExtendedRoutes } from "./searchExtended.js";
import { createMockRedis, getCachedPriceHistogram, setCachedPriceHistogram } from "../lib/searchCache.js";

function empty<T extends QueryResultRow>(): QueryResult<T> {
  return { rows: [] as T[], rowCount: 0 } as QueryResult<T>;
}

function rows<T extends QueryResultRow>(r: T[]): QueryResult<T> {
  return { rows: r, rowCount: r.length } as QueryResult<T>;
}

// The two aggregates the endpoint runs per match leg.
const isStatsQuery = (text: string) =>
  text.includes("MIN(ROUND(l.price_gbp * 100))");
const isBucketQuery = (text: string) => text.includes("GROUP BY bucket_index");
const isTaxonomyQuery = (text: string) => text.includes("FROM taxonomy_nodes");
const isPrimaryLeg = (text: string) => text.includes("l.search_vector @@");
const isFallbackLeg = (text: string) =>
  !isPrimaryLeg(text) && text.includes("POSITION(f_unaccent(lower(");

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
    statsCalls() {
      return calls.filter((c) => isStatsQuery(c.text));
    },
    bucketCalls() {
      return calls.filter((c) => isBucketQuery(c.text));
    },
  };
  return db;
}

async function buildApp(db: ReturnType<typeof fakeDb>, redis = createMockRedis()) {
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

test("shared predicate policy isolates histogram caches while preserving legacy keys", async (t) => {
  const redis = createMockRedis();
  const params = { q: "nike", buckets: 20, filters: { includeSold: false, sustainableOnly: false } };
  await setCachedPriceHistogram(redis, params, {
    ok: true, currency: "GBP", minPence: 99999, maxPence: 99999,
    bucketWidthPence: null, buckets: [],
  });
  assert.equal((await getCachedPriceHistogram(redis, { ...params, policyVersion: undefined }))?.minPence, 99999);
  assert.equal(await getCachedPriceHistogram(redis, { ...params, policyVersion: "listing-predicate-v1" }), null);
  const db = fakeDb((sql) => isStatsQuery(sql)
    ? rows([{ min_pence: "1000", max_pence: "1000", n: 3 }]) : undefined);
  const app = await buildApp(db, redis);
  t.after(() => app.close());
  const response = await app.inject('/search/price-histogram?q=nike');
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().minPence, 1000);
  assert.equal(db.statsCalls().length, 1);
  const next = await app.inject('/search/price-histogram?q=nike');
  assert.equal(next.json().fromCache, true);
  assert.equal(await getCachedPriceHistogram(redis, { ...params, policyVersion: "listing-predicate-v2" }), null);
  assert.equal((await getCachedPriceHistogram(redis, params))?.minPence, 99999);
});

interface HistogramBody {
  ok: boolean;
  currency: string;
  minPence: number | null;
  maxPence: number | null;
  bucketWidthPence: number | null;
  buckets: Array<{ startPence: number; endPence: number; count: number }>;
  fallback?: boolean;
  fromCache?: boolean;
}

test("an empty filtered set returns no buckets", async () => {
  const db = fakeDb((text) => {
    if (isStatsQuery(text)) return rows([{ min_pence: null, max_pence: null, n: 0 }]);
    return undefined;
  });
  const app = await buildApp(db);

  const res = await app.inject({
    method: "GET",
    url: "/search/price-histogram?q=nothingmatches",
  });
  assert.equal(res.statusCode, 200);
  const body = res.json() as HistogramBody;
  assert.equal(body.ok, true);
  assert.deepEqual(body.buckets, []);
  assert.equal(body.minPence, null);
  assert.equal(body.maxPence, null);
  assert.equal(body.bucketWidthPence, null);
  // No set → no bucket-count aggregate either (the primary leg ran, the
  // fallback leg found nothing, and bucketing never started).
  assert.equal(db.bucketCalls().length, 0);
});

test("a degenerate single-price domain returns buckets: [] but reports the price", async () => {
  const db = fakeDb((text) => {
    if (isStatsQuery(text)) return rows([{ min_pence: "1200", max_pence: "1200", n: 1 }]);
    return undefined;
  });
  const app = await buildApp(db);

  const res = await app.inject({
    method: "GET",
    url: "/search/price-histogram",
  });
  assert.equal(res.statusCode, 200);
  const body = res.json() as HistogramBody;
  assert.deepEqual(body.buckets, []);
  assert.equal(body.minPence, 1200);
  assert.equal(body.maxPence, 1200);
  assert.equal(body.bucketWidthPence, null);
  assert.equal(db.bucketCalls().length, 0, "no distribution → no count query");
});

test("buckets cover the domain with contiguous integer-pence spans and honest counts", async () => {
  const db = fakeDb((text) => {
    if (isStatsQuery(text)) return rows([{ min_pence: "500", max_pence: "9499", n: 42 }]);
    if (isBucketQuery(text)) {
      return rows([
        { bucket_index: 0, count: 12 },
        { bucket_index: 3, count: 5 },
        { bucket_index: 19, count: 7 },
      ]);
    }
    return undefined;
  });
  const app = await buildApp(db);

  const res = await app.inject({
    method: "GET",
    url: "/search/price-histogram?buckets=20",
  });
  assert.equal(res.statusCode, 200);
  const body = res.json() as HistogramBody;

  // positions = 9499 - 500 + 1 = 9000 → width ceil(9000/20) = 450p,
  // 20 buckets exactly.
  assert.equal(body.bucketWidthPence, 450);
  assert.equal(body.buckets.length, 20);
  assert.deepEqual(body.buckets[0], { startPence: 500, endPence: 949, count: 12 });
  assert.deepEqual(body.buckets[1], { startPence: 950, endPence: 1399, count: 0 });
  assert.deepEqual(body.buckets[3], { startPence: 1850, endPence: 2299, count: 5 });
  assert.deepEqual(body.buckets[19], { startPence: 9050, endPence: 9499, count: 7 });
  // Interior gaps are real zeros, not omissions.
  assert.equal(body.buckets.reduce((sum, b) => sum + b.count, 0), 24);
});

test("a >30 bucket request collapses to the 30-bucket ceiling", async () => {
  const db = fakeDb((text) => {
    if (isStatsQuery(text)) return rows([{ min_pence: "0", max_pence: "9000", n: 500 }]);
    if (isBucketQuery(text)) return rows([{ bucket_index: 0, count: 500 }]);
    return undefined;
  });
  const app = await buildApp(db);

  const res = await app.inject({
    method: "GET",
    url: "/search/price-histogram?buckets=100",
  });
  assert.equal(res.statusCode, 200);
  const body = res.json() as HistogramBody;
  assert.equal(body.buckets.length, 30);
  assert.equal(body.bucketWidthPence, Math.ceil(9001 / 30)); // 301

  // The planned width rides the count query as a bound parameter —
  // SQL never derives its own layout.
  const countCall = db.bucketCalls()[0];
  const params = (countCall.params ?? []) as unknown[];
  assert.ok(params.includes(0), "domain min is bound for the index math");
  assert.ok(params.includes(301), "planned pence width is bound");
});

test("structured filters and the FTS match predicate reach the aggregate", async () => {
  const db = fakeDb((text) => {
    if (isTaxonomyQuery(text)) return empty();
    if (isStatsQuery(text)) return rows([{ min_pence: "1000", max_pence: "5000", n: 9 }]);
    if (isBucketQuery(text)) return rows([{ bucket_index: 2, count: 9 }]);
    return undefined;
  });
  const app = await buildApp(db);

  const res = await app.inject({
    method: "GET",
    url: "/search/price-histogram?q=nike&categories=Shoes&priceMin=10&includeSold=true&sustainableOnly=true",
  });
  assert.equal(res.statusCode, 200);

  const statsSql = db.statsCalls()[0]?.text ?? "";
  // q ≥ 2 runs the search contract's compound FTS predicate.
  assert.match(statsSql, /l\.search_vector @@ websearch_to_tsquery\('simple', f_unaccent\(\$1\)\)/);
  assert.ok(!statsSql.includes("l.title ILIKE"), "search leg never falls back to browse ILIKE");
  // Every structured facet is part of the distribution's scope.
  assert.match(statsSql, /LOWER\(l\.category\) = ANY\(\$\d+\)/);
  assert.match(statsSql, /l\.price_gbp >= \$\d+/);
  assert.match(statsSql, /l\.status IN \('active', 'sold'\)/);
  assert.match(statsSql, /sustainability_grade IN \('A', 'B'\)/);
  assert.match(statsSql, /reach_state.*<> 'suspended'/);

  const params = (db.statsCalls()[0]?.params ?? []) as unknown[];
  assert.ok(params.includes("nike"));
  assert.ok(
    params.some((p) => Array.isArray(p) && p.includes("shoes")),
    "category resolves to lowercase storable spellings",
  );
  assert.ok(params.includes(10));
});

test("a zero-match primary escalates to the trgm fallback leg and discloses it", async () => {
  const db = fakeDb((text) => {
    if (isStatsQuery(text)) {
      if (isPrimaryLeg(text)) return rows([{ min_pence: null, max_pence: null, n: 0 }]);
      if (isFallbackLeg(text)) return rows([{ min_pence: "100", max_pence: "200", n: 5 }]);
    }
    if (isBucketQuery(text)) return rows([{ bucket_index: 0, count: 5 }]);
    return undefined;
  });
  const app = await buildApp(db);

  const res = await app.inject({
    method: "GET",
    url: "/search/price-histogram?q=nikee",
  });
  assert.equal(res.statusCode, 200);
  const body = res.json() as HistogramBody;
  assert.equal(body.fallback, true, "the trgm leg is disclosed, never hidden");
  assert.equal(body.minPence, 100);
  assert.equal(body.maxPence, 200);

  const statsCalls = db.statsCalls();
  assert.equal(statsCalls.length, 2, "primary then fallback — no third leg");
  const fallbackSql = statsCalls[1].text;
  assert.match(fallbackSql, /POSITION\(f_unaccent\(lower\(\$1\)\) IN f_unaccent\(lower\(l\.title\)\)\) > 0/);
  // "nikee" is 5 chars — the trgm similarity clauses are in the leg.
  assert.match(fallbackSql, /similarity\(f_unaccent\(l\.title\), f_unaccent\(\$1\)\) > 0\.2/);
  // And the count query ran under the same fallback predicate.
  assert.match(db.bucketCalls()[0]?.text ?? "", /POSITION\(f_unaccent\(lower\(\$1\)\)/);
});

test("browse scope (no q) runs the /listings ILIKE predicate", async () => {
  const db = fakeDb((text) => {
    if (isStatsQuery(text)) return rows([{ min_pence: "300", max_pence: "800", n: 4 }]);
    if (isBucketQuery(text)) return rows([{ bucket_index: 0, count: 4 }]);
    return undefined;
  });
  const app = await buildApp(db);

  const res = await app.inject({
    method: "GET",
    url: "/search/price-histogram?category=women&subcategory=women-dresses",
  });
  assert.equal(res.statusCode, 200);

  const statsSql = db.statsCalls()[0]?.text ?? "";
  assert.ok(!statsSql.includes("l.search_vector"), "no FTS leg without a search query");
  assert.match(statsSql, /l\.status = 'active'/);
  assert.match(statsSql, /l\.subcategory ILIKE ANY\(\$\d+\)/);
});

test("an inverted price range is rejected like GET /listings", async () => {
  const db = fakeDb(() => undefined);
  const app = await buildApp(db);

  const res = await app.inject({
    method: "GET",
    url: "/search/price-histogram?priceMin=50&priceMax=10",
  });
  assert.equal(res.statusCode, 400);
  assert.equal((res.json() as { code?: string }).code, "INVALID_PRICE_RANGE");
  assert.equal(db.statsCalls().length, 0, "no aggregate runs on an invalid range");
});

test("the second identical request is served from the histogram cache", async () => {
  const db = fakeDb((text) => {
    if (isStatsQuery(text)) return rows([{ min_pence: "100", max_pence: "500", n: 3 }]);
    if (isBucketQuery(text)) return rows([{ bucket_index: 0, count: 3 }]);
    return undefined;
  });
  const app = await buildApp(db);

  const first = await app.inject({
    method: "GET",
    url: "/search/price-histogram?category=women",
  });
  assert.equal(first.statusCode, 200);
  assert.equal((first.json() as HistogramBody).fromCache, false);
  const callsAfterMiss = db.calls.length;
  // setCachedPriceHistogram is fire-and-forget — flush microtasks so the
  // write lands before the second read.
  await new Promise((resolve) => setImmediate(resolve));

  const second = await app.inject({
    method: "GET",
    url: "/search/price-histogram?category=women",
  });
  assert.equal(second.statusCode, 200);
  const body = second.json() as HistogramBody;
  assert.equal(body.fromCache, true);
  assert.equal(body.minPence, 100);
  // No aggregate re-ran — the cached payload served verbatim.
  assert.equal(db.calls.length, callsAfterMiss);
});
