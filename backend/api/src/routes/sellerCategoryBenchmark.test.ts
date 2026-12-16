/**
 * GET /sellers/:sellerId/analytics — category benchmark "how you compare"
 * (analytics close-out, Item 8).
 *
 * Locks the store-level category positioning contract:
 *
 *   anonymity floor  — a category whose marketplace settled orders in the
 *                      fixed 90-day window fall below the minimum sample
 *                      does not render (categoryBenchmark: null). Below the
 *                      floor the "marketplace median" can be one seller's
 *                      own pricing — the comparison would be circular.
 *   aggregate only   — the benchmark queries select counts, distinct
 *                      listings and a percentile: no seller identity
 *                      column, so none can leave the route.
 *   honest sides     — the seller's own medians stay null until they have
 *                      sales in the category; the row then states the
 *                      market alone, never an invented comparison.
 *   no inventory     — a seller with no categorised real inventory gets
 *                      null and pays nothing for the benchmark queries.
 *   fixed window     — both sides share the 90-day benchmark window
 *                      regardless of the selected period; the contract
 *                      carries benchmarkWindowDays so the client labels
 *                      the row from the payload.
 *
 * Dialect: node:test, Fastify inject, stubbed Pool — the
 * sellerAnalyticsTraffic convention. The fake pool answers each query
 * family by a unique SQL fragment, so the tests exercise the real route
 * logic.
 *
 * Run standalone with:
 *   node --import tsx --test --test-force-exit --test-timeout 60000 \
 *     src/routes/sellerCategoryBenchmark.test.ts
 */
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { registerSellerRoutes } from './sellers.js';
import { closeRedisClient } from '../lib/redisClient.js';

// Defensive: sellers.ts's import chain must not open a Redis connection, but
// if one ever appears, close it so the process can exit without a live
// Redis (the sellerAnalyticsTraffic boundary).
after(() => {
  void closeRedisClient().catch(() => {});
});

const SELLER = 'seller-1';
const OTHER = 'seller-2';

// ── Fake pool ───────────────────────────────────────────────────────────────

type BenchmarkSide = {
  soldOrders: number;
  soldListings: number;
  /** GBP major units — the route converts to minor. */
  medianPriceGbp: number | null;
};

type FakeOptions = {
  /** The seller's dominant category token; null = no categorised inventory. */
  dominantCategory: string | null;
  marketplace: BenchmarkSide;
  seller: BenchmarkSide;
};

function defaultOptions(overrides: Partial<FakeOptions> = {}): FakeOptions {
  return {
    dominantCategory: 'Outerwear',
    marketplace: { soldOrders: 128, soldListings: 90, medianPriceGbp: 42.5 },
    seller: { soldOrders: 6, soldListings: 5, medianPriceGbp: 38 },
    ...overrides,
  };
}

type FakeDb = {
  calls: Array<{ text: string; params: unknown[] }>;
};

function createFakeDb(options: FakeOptions): FakeDb {
  const calls: Array<{ text: string; params: unknown[] }> = [];

  const pool = {
    async query(text: string, params: unknown[] = []) {
      calls.push({ text, params });

      // Schema guards — all absent keeps the route on its simplest path
      // (no impressions table, no source column, no ledger).
      if (text.includes('to_regclass')) {
        return { rows: [{ exists: false }], rowCount: 1 };
      }
      if (text.includes('information_schema.columns')) {
        return { rows: [{ exists: false }], rowCount: 1 };
      }

      // ── Benchmark family — matched BEFORE any generic `FROM orders`
      //    branch: the benchmark queries also read orders. ──

      // Dominant category over the seller's real inventory.
      if (text.includes('GROUP BY l.category')) {
        return options.dominantCategory
          ? { rows: [{ category: options.dominantCategory }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }

      // Marketplace side — every seller's settled orders in the category.
      // Distinguished from the seller side by the absence of o.seller_id.
      if (
        text.includes('percentile_cont') &&
        !text.includes('o.seller_id')
      ) {
        const m = options.marketplace;
        return {
          rows: [{
            sold_orders: String(m.soldOrders),
            sold_listings: String(m.soldListings),
            median_price_gbp: m.medianPriceGbp === null ? null : String(m.medianPriceGbp),
          }],
          rowCount: 1,
        };
      }

      // The seller's own side — same window, same category.
      if (text.includes('percentile_cont') && text.includes('o.seller_id')) {
        const s = options.seller;
        return {
          rows: [{
            sold_orders: String(s.soldOrders),
            sold_listings: String(s.soldListings),
            median_price_gbp: s.medianPriceGbp === null ? null : String(s.medianPriceGbp),
          }],
          rowCount: 1,
        };
      }

      // ── Main-batch families (fixed rows — not what these tests assert) ──

      if (text.includes('COUNT(DISTINCT l.id) AS total_listings')) {
        return {
          rows: [{
            total_listings: 10, active_listings: 8,
            total_views: 400, total_likes: 12, total_saves: 30,
          }],
          rowCount: 1,
        };
      }
      if (text.includes('AS recommendation_views')) {
        return {
          rows: [{
            impressions: null, recommendation_views: null,
            views: 400, saves: 30, offers: 12, inquiries: 5, purchases: 4,
          }],
          rowCount: 1,
        };
      }
      if (text.includes('repeat_orders')) {
        return {
          rows: [{ items_sold: 6, revenue_gbp_minor: '22800', repeat_orders: 1 }],
          rowCount: 1,
        };
      }
      if (text.includes('FROM orders')) {
        return {
          rows: [{ items_sold: 4, revenue_gbp_minor: '15200' }],
          rowCount: 1,
        };
      }
      if (text.includes('FROM order_reviews')) {
        return { rows: [{ avg_rating: '4.8', review_count: 9 }], rowCount: 1 };
      }
      if (text.includes('FROM seller_trust')) {
        return {
          rows: [{ response_rate: '96', ship_within_days: 1, total_sales: '40', positive_rating_pct: '98' }],
          rowCount: 1,
        };
      }
      if (text.includes('generate_series')) {
        return { rows: [], rowCount: 0 };
      }
      if (text.includes('FROM user_follows')) {
        return { rows: [{ total: 25, gained: 6 }], rowCount: 1 };
      }

      return { rows: [], rowCount: 0 };
    },
  };

  return { ...pool, calls };
}

async function buildApp(db: FakeDb): Promise<FastifyInstance> {
  const app = Fastify();
  app.addHook('preHandler', async (request) => {
    const userId = request.headers['x-test-user'] as string | undefined;
    if (userId) {
      request.authUser = { userId, role: 'user', sessionId: 's1' } as never;
    }
  });
  registerSellerRoutes({
    app,
    db: db as unknown as Pool,
    readDb: db as unknown as Pool,
    queueUserNotification: async () => null,
  });
  await app.ready();
  return app;
}

async function getAnalytics(app: FastifyInstance, sellerId = SELLER) {
  return app.inject({
    method: 'GET',
    url: `/sellers/${sellerId}/analytics?period=30d`,
    headers: { 'x-test-user': sellerId },
  });
}

const benchmarkOf = (res: Awaited<ReturnType<FastifyInstance['inject']>>) =>
  (res.json() as { ok: boolean; analytics: { categoryBenchmark: unknown } }).analytics
    .categoryBenchmark;

// ═══════════════════════════════════════════════════════════════════════════
// The benchmark renders — real aggregates on both sides
// ═══════════════════════════════════════════════════════════════════════════

test('the benchmark renders both sides when the marketplace clears the anonymity floor', async () => {
  const db = createFakeDb(defaultOptions());
  const app = await buildApp(db);
  const res = await getAnalytics(app);
  assert.equal(res.statusCode, 200);

  const benchmark = benchmarkOf(res) as {
    category: string;
    benchmarkWindowDays: number;
    marketplace: { soldOrders: number; medianSoldPriceGbpMinor: number | null; soldVelocityPerListing: number | null };
    seller: { soldOrders: number; medianSoldPriceGbpMinor: number | null; soldVelocityPerListing: number | null };
  } | null;
  assert.ok(benchmark, 'a category above the floor renders the row');
  assert.equal(benchmark.category, 'Outerwear');
  // The window is the benchmark's own — 90 days, not the selected period.
  assert.equal(benchmark.benchmarkWindowDays, 90);
  assert.equal(benchmark.marketplace.soldOrders, 128);
  assert.equal(benchmark.marketplace.medianSoldPriceGbpMinor, 4250);
  // 128 orders ÷ 90 distinct sold listings.
  assert.equal(benchmark.marketplace.soldVelocityPerListing, 1.42);
  assert.equal(benchmark.seller.soldOrders, 6);
  assert.equal(benchmark.seller.medianSoldPriceGbpMinor, 3800);
  assert.equal(benchmark.seller.soldVelocityPerListing, 1.2);
});

// ═══════════════════════════════════════════════════════════════════════════
// Anonymity floor — below it the row does not render
// ═══════════════════════════════════════════════════════════════════════════

test('the anonymity floor suppresses the row below the minimum sample', async () => {
  const db = createFakeDb(defaultOptions({
    marketplace: { soldOrders: 9, soldListings: 8, medianPriceGbp: 42.5 },
  }));
  const app = await buildApp(db);
  const res = await getAnalytics(app);

  assert.equal(benchmarkOf(res), null, '9 marketplace sales is below the floor — no row');
});

test('the anonymity floor is inclusive at exactly the minimum sample', async () => {
  const db = createFakeDb(defaultOptions({
    marketplace: { soldOrders: 10, soldListings: 9, medianPriceGbp: 40 },
  }));
  const app = await buildApp(db);
  const res = await getAnalytics(app);

  const benchmark = benchmarkOf(res) as { marketplace: { soldOrders: number } } | null;
  assert.ok(benchmark, '10 marketplace sales clears the floor');
  assert.equal(benchmark.marketplace.soldOrders, 10);
});

// ═══════════════════════════════════════════════════════════════════════════
// No categorised inventory — null, and no benchmark queries fire
// ═══════════════════════════════════════════════════════════════════════════

test('a seller with no categorised inventory gets null and pays nothing for the benchmark', async () => {
  const db = createFakeDb(defaultOptions({ dominantCategory: null }));
  const app = await buildApp(db);
  const res = await getAnalytics(app);

  assert.equal(benchmarkOf(res), null);
  assert.equal(
    db.calls.filter((c) => c.text.includes('percentile_cont')).length,
    0,
    'no category → no benchmark aggregate may run',
  );
});

// ═══════════════════════════════════════════════════════════════════════════
// Honest sides — the seller's own medians stay null until they have sales
// ═══════════════════════════════════════════════════════════════════════════

test('a seller with no sales in the category states the market alone — medians stay null', async () => {
  const db = createFakeDb(defaultOptions({
    seller: { soldOrders: 0, soldListings: 0, medianPriceGbp: null },
  }));
  const app = await buildApp(db);
  const res = await getAnalytics(app);

  const benchmark = benchmarkOf(res) as {
    marketplace: { soldOrders: number };
    seller: { soldOrders: number; medianSoldPriceGbpMinor: number | null; soldVelocityPerListing: number | null };
  } | null;
  assert.ok(benchmark, 'the market side measured — the row renders');
  assert.equal(benchmark.marketplace.soldOrders, 128);
  assert.equal(benchmark.seller.soldOrders, 0);
  assert.equal(benchmark.seller.medianSoldPriceGbpMinor, null);
  assert.equal(benchmark.seller.soldVelocityPerListing, null);
});

// ═══════════════════════════════════════════════════════════════════════════
// Privacy — aggregate projections only, no seller identity
// ═══════════════════════════════════════════════════════════════════════════

test('the benchmark queries select counts, distinct listings and a percentile — no seller identity', async () => {
  const db = createFakeDb(defaultOptions());
  const app = await buildApp(db);
  await getAnalytics(app);

  const benchmarkSql = db.calls.filter((c) => c.text.includes('percentile_cont'));
  assert.equal(benchmarkSql.length, 2, 'marketplace + seller side');
  for (const call of benchmarkSql) {
    const selectList = call.text.slice(0, call.text.indexOf('FROM orders'));
    const aliases = [...selectList.matchAll(/AS (\w+)/g)].map((m) => m[1]).sort();
    assert.deepEqual(aliases, [
      'median_price_gbp',
      'sold_listings',
      'sold_orders',
    ], 'every selected column is an aggregate — no identity column');
    // The seller's own id parameterises the WHERE; it is never selected.
    assert.ok(!/seller_id\s+AS/i.test(call.text));
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// Route hygiene — owner gate unchanged
// ═══════════════════════════════════════════════════════════════════════════

test('another seller cannot read the benchmark (owner gate unchanged)', async () => {
  const db = createFakeDb(defaultOptions());
  const app = await buildApp(db);
  const res = await app.inject({
    method: 'GET',
    url: `/sellers/${OTHER}/analytics?period=30d`,
    headers: { 'x-test-user': SELLER },
  });
  assert.equal(res.statusCode, 403);
});