/**
 * GET /sellers/:sellerId/analytics — net-sales daily trend (analytics wave).
 *
 * Locks the daily trend's netting contract:
 *
 *   net trend      — when the ledger tables exist the daily series is net of
 *                    refunds and fees: per-day gross (orders.paid_at) minus
 *                    per-day refunds and platform fees, both bucketed on
 *                    ledger_entries.created_at — the same anchor and the
 *                    same account/source_type/direction/line_type filters the
 *                    period-level net-sales figure uses. The daily net series
 *                    therefore sums to the hero netSalesGbpMinor for the
 *                    same period (the invariant, locked below).
 *   gross fallback — a database without the ledger tables stays gross: the
 *                    metric label stays 'revenue', netSalesGbpMinor stays
 *                    null, and no query may touch ledger_entries. A silent
 *                    net mislabel is the failure this branch prevents.
 *   honest signs   — a day whose refunds exceed its gross stays negative on
 *                    the wire; the route never clamps it to a zero.
 *
 * Dialect: node:test, Fastify inject, stubbed Pool — the
 * sellerAnalyticsTraffic convention. The fake pool answers each query family
 * by a unique SQL fragment, so the tests exercise the real route logic. The
 * stub cannot execute SQL, so the invariant is locked in two halves: the
 * route's pass-through + metric flag (values it must not transform), and the
 * trend SQL's shape (the netting filters, the created_at anchor, and the
 * per-day grouping that make the sum equal the hero figure).
 *
 * Run standalone with:
 *   node --import tsx --test --test-force-exit --test-timeout 60000 \
 *     src/routes/sellerAnalyticsNetTrend.test.ts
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

// ── Fake pool ───────────────────────────────────────────────────────────────

type FakeOptions = {
  /** ledger_accounts + ledger_entries tables present. */
  hasLedger: boolean;
  /** Period gross revenue (orders, GBP minor). */
  revenueGbpMinor: number;
  /** Period refunds (ledger, GBP minor). */
  refundsGbpMinor: number;
  /** Period platform fees (ledger, GBP minor). */
  feesGbpMinor: number;
  /** Daily trend rows the CURRENT period's trend query returns. */
  currentTrendRows: Array<{ date: string; value: number }>;
  /** Daily trend rows the PREVIOUS period's trend query returns. */
  previousTrendRows: Array<{ date: string; value: number }>;
};

function defaultOptions(overrides: Partial<FakeOptions> = {}): FakeOptions {
  return {
    hasLedger: true,
    revenueGbpMinor: 24500,
    refundsGbpMinor: 2000,
    feesGbpMinor: 1500,
    // Two selling days that net to exactly the hero figure:
    // 24500 − 2000 − 1500 = 21000 = 7000 + 14000.
    currentTrendRows: [
      { date: '2026-11-20', value: 7000 },
      { date: '2026-11-28', value: 14000 },
    ],
    previousTrendRows: [{ date: '2026-10-21', value: 9800 }],
    ...overrides,
  };
}

type FakeDb = {
  calls: Array<{ text: string; params: unknown[] }>;
};

function createFakeDb(options: FakeOptions): FakeDb {
  const calls: Array<{ text: string; params: unknown[] }> = [];

  /** True when this query's $2 is the previous period's start (~60d ago for
   *  a 30d window) — the route passes the period bounds as $2/$3. */
  const isPreviousPeriod = (params: unknown[]): boolean =>
    params[1] instanceof Date && params[1].getTime() < Date.now() - 45 * 86400000;

  const pool = {
    async query(text: string, params: unknown[] = []) {
      calls.push({ text, params });

      // Schema guards (run before the main batch).
      if (text.includes("to_regclass('public.recommendation_impressions')")) {
        return { rows: [{ exists: true }], rowCount: 1 };
      }
      if (text.includes('information_schema.columns')) {
        return { rows: [{ exists: false }], rowCount: 1 };
      }
      if (text.includes("to_regclass('public.ledger_accounts')")) {
        return { rows: [{ exists: options.hasLedger }], rowCount: 1 };
      }

      // 1. Engagement rollup — listings + interactions.
      if (text.includes('COUNT(DISTINCT l.id) AS total_listings')) {
        return {
          rows: [{
            total_listings: 10,
            active_listings: 8,
            total_views: 400,
            total_likes: 12,
            total_saves: 30,
          }],
          rowCount: 1,
        };
      }

      // 2. Funnel — matched BEFORE the orders families: it also contains
      //    `FROM orders o`, so a generic fragment would mis-capture it.
      if (text.includes('AS recommendation_views')) {
        return {
          rows: [{
            impressions: 1000,
            recommendation_views: 120,
            views: 400,
            saves: 30,
            offers: 12,
            inquiries: 5,
            purchases: 4,
          }],
          rowCount: 1,
        };
      }

      // 3. Daily trend (generate_series) — current + previous. Matched
      //    BEFORE `FROM orders`: the net variant contains `FROM orders o`
      //    inside its gross CTE.
      if (text.includes('generate_series')) {
        const rows = isPreviousPeriod(params) ? options.previousTrendRows : options.currentTrendRows;
        return {
          rows: rows.map((r) => ({ date: r.date, value: String(r.value) })),
          rowCount: rows.length,
        };
      }

      // 4. Orders (current period) — carries repeat_orders.
      if (text.includes('repeat_orders')) {
        return {
          rows: [{ items_sold: 4, revenue_gbp_minor: String(options.revenueGbpMinor), repeat_orders: 1 }],
          rowCount: 1,
        };
      }
      // 4b. Orders (previous period) — no repeat_orders column.
      if (text.includes('FROM orders')) {
        return {
          rows: [{ items_sold: 2, revenue_gbp_minor: '9800' }],
          rowCount: 1,
        };
      }

      // 5. Ledger period refunds (current + previous) — single scalar row.
      if (text.includes('AS refunds')) {
        return {
          rows: [{ refunds: String(isPreviousPeriod(params) ? 900 : options.refundsGbpMinor) }],
          rowCount: 1,
        };
      }
      // 6. Ledger period fees (current + previous).
      if (text.includes('AS fees')) {
        return {
          rows: [{ fees: String(isPreviousPeriod(params) ? 700 : options.feesGbpMinor) }],
          rowCount: 1,
        };
      }

      // 7. Reviews.
      if (text.includes('FROM order_reviews')) {
        return { rows: [{ avg_rating: '4.8', review_count: 9 }], rowCount: 1 };
      }

      // 8. Trust projection.
      if (text.includes('FROM seller_trust')) {
        return {
          rows: [{ response_rate: '96', ship_within_days: 1, total_sales: '40', positive_rating_pct: '98' }],
          rowCount: 1,
        };
      }

      // 9. Followers.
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
  // Owner auth: `x-test-user` acts as the signed-in seller.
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
    // The analytics route never notifies; the stub satisfies the dependency
    // type (notification id or null) without doing work.
    queueUserNotification: async () => null,
  });
  await app.ready();
  return app;
}

async function getAnalytics(app: FastifyInstance, sellerId = SELLER, period = '30d') {
  return app.inject({
    method: 'GET',
    url: `/sellers/${sellerId}/analytics?period=${period}`,
    headers: { 'x-test-user': sellerId },
  });
}

const analyticsOf = (res: Awaited<ReturnType<FastifyInstance['inject']>>) =>
  (res.json() as { ok: boolean; analytics: Record<string, unknown> }).analytics;

const sumTrend = (rows: Array<{ value: number }>): number =>
  rows.reduce((sum, r) => sum + r.value, 0);

// ═══════════════════════════════════════════════════════════════════════════
// Net trend — the invariant
// ═══════════════════════════════════════════════════════════════════════════

test('the daily net series sums to the hero net-sales figure for the same period', async () => {
  const db = createFakeDb(defaultOptions());
  const app = await buildApp(db);
  const res = await getAnalytics(app);
  assert.equal(res.statusCode, 200);

  const analytics = analyticsOf(res);
  const trend = analytics.trend as {
    metric: string;
    current: Array<{ date: string; value: number }>;
    previous: Array<{ date: string; value: number }>;
  };

  // The ledger exists, so the series is net — and the label says so.
  assert.equal(trend.metric, 'netSales');

  // The invariant: Σ daily values === hero net sales.
  // Hero net = 24500 − 2000 − 1500 = 21000; daily = 7000 + 14000 = 21000.
  assert.equal(analytics.netSalesGbpMinor, 21000);
  assert.equal(sumTrend(trend.current), analytics.netSalesGbpMinor as number);
  // The route passes the series through — no clamping, no re-grossing, no
  // dropped days (the values above are exactly what the trend query returns).
  assert.deepEqual(trend.current.map((r) => r.value), [7000, 14000]);
});

test('the net trend SQL nets refunds and fees with the period-level filters on the created_at anchor', async () => {
  const db = createFakeDb(defaultOptions());
  const app = await buildApp(db);
  await getAnalytics(app);

  const trendSql = db.calls.find(
    (c) => c.text.includes('generate_series') && c.text.includes('ledger_entries'),
  )?.text;
  assert.ok(trendSql, 'with the ledger present the trend query must net');

  // Gross side: orders by paid_at, the settled statuses only — the same
  // population as the revenue query.
  assert.match(trendSql, /FROM orders o/);
  assert.match(trendSql, /date_trunc\('day', o\.paid_at\)::date/);
  assert.match(trendSql, /o\.status IN \('paid', 'shipped', 'delivered', 'completed'\)/);

  // Refunds side: the seller_payable account, source_type 'refund',
  // direction 'debit' — verbatim the period-level refunds filters.
  assert.match(trendSql, /account_code = 'seller_payable'/);
  assert.match(trendSql, /le\.source_type = 'refund'/);
  assert.match(trendSql, /le\.direction = 'debit'/);

  // Fees side: order_payment debits restricted to platform_fee lines —
  // verbatim the period-level fees filters.
  assert.match(trendSql, /le\.source_type = 'order_payment'/);
  assert.match(trendSql, /le\.line_type = 'platform_fee'/);

  // The anchoring decision: refunds/fees bucket on ledger created_at over
  // the same window the period-level net figure filters — this is what makes
  // the daily series sum to the hero figure.
  assert.match(trendSql, /date_trunc\('day', le\.created_at\)::date/);
  assert.match(trendSql, /le\.created_at >= \$2 AND le\.created_at < \$3/);

  // Per-day netting: each side aggregates per day, then joins onto the
  // zero-filled date range — never a cross join of raw rows.
  assert.match(trendSql, /LEFT JOIN gross g ON g\.d = dr\.d/);
  assert.match(trendSql, /LEFT JOIN refunds r ON r\.d = dr\.d/);
  assert.match(trendSql, /LEFT JOIN fees f ON f\.d = dr\.d/);
  assert.match(trendSql, /COALESCE\(g\.value, 0\) - COALESCE\(r\.value, 0\) - COALESCE\(f\.value, 0\)/);

  // The period-level queries the invariant is stated against must use the
  // same filters — a drift between the two would break the sum silently.
  const periodRefundsSql = db.calls.find((c) => c.text.includes('AS refunds'))?.text;
  const periodFeesSql = db.calls.find((c) => c.text.includes('AS fees'))?.text;
  assert.ok(periodRefundsSql && periodFeesSql);
  for (const fragment of [
    "account_code = 'seller_payable'",
    "source_type = 'refund'",
    "direction = 'debit'",
  ]) {
    assert.ok(periodRefundsSql!.includes(fragment), `period refunds must use ${fragment}`);
  }
  for (const fragment of [
    "account_code = 'seller_payable'",
    "source_type = 'order_payment'",
    "direction = 'debit'",
    "line_type = 'platform_fee'",
  ]) {
    assert.ok(periodFeesSql!.includes(fragment), `period fees must use ${fragment}`);
    assert.ok(trendSql.includes(fragment), `net trend must use ${fragment}`);
  }
});

test('the previous-period series is net too when the ledger is present', async () => {
  const db = createFakeDb(defaultOptions());
  const app = await buildApp(db);
  const res = await getAnalytics(app);

  const trend = analyticsOf(res).trend as {
    metric: string;
    previous: Array<{ date: string; value: number }>;
  };
  assert.equal(trend.metric, 'netSales');
  // The previous series carries the previous period's rows, not the current
  // period's — the two series stay disjoint.
  assert.deepEqual(trend.previous.map((r) => r.value), [9800]);
});

test('a day whose refunds exceed its gross stays negative on the wire — never clamped to a zero', async () => {
  const db = createFakeDb(defaultOptions({
    // One heavy refund day (−500) and one normal day (21500): the sum still
    // equals the hero net figure, and the negative day survives as −500.
    currentTrendRows: [
      { date: '2026-11-20', value: -500 },
      { date: '2026-11-28', value: 21500 },
    ],
  }));
  const app = await buildApp(db);
  const res = await getAnalytics(app);

  const trend = analyticsOf(res).trend as { current: Array<{ value: number }> };
  assert.deepEqual(trend.current.map((r) => r.value), [-500, 21500]);
  assert.equal(sumTrend(trend.current), analyticsOf(res).netSalesGbpMinor as number);
});

// ═══════════════════════════════════════════════════════════════════════════
// Gross fallback — fail-closed labelling
// ═══════════════════════════════════════════════════════════════════════════

test('a database without the ledger tables stays gross — metric revenue, no ledger query runs', async () => {
  const db = createFakeDb(defaultOptions({ hasLedger: false }));
  const app = await buildApp(db);
  const res = await getAnalytics(app);
  assert.equal(res.statusCode, 200);

  const analytics = analyticsOf(res);
  const trend = analytics.trend as { metric: string; current: Array<{ value: number }> };

  // The honest fallback: gross series, gross label, null net figure.
  assert.equal(trend.metric, 'revenue');
  assert.equal(analytics.netSalesGbpMinor, null);
  assert.equal(analytics.refundsGbpMinor, null);
  assert.equal(analytics.feesGbpMinor, null);
  assert.equal(analytics.completeness, 'partial');
  // The trend query must not reference tables that may not exist. (The
  // to_regclass schema guard names the table in a check — that is not a
  // read; `FROM ledger_entries` is.)
  assert.ok(
    !db.calls.some((c) => c.text.includes('FROM ledger_entries')),
    'no ledger_entries read may run against a database without the ledger',
  );
  const trendSql = db.calls.find((c) => c.text.includes('generate_series'))?.text;
  assert.ok(trendSql, 'the gross trend query still runs');
  assert.ok(!trendSql.includes('ledger_entries'), 'the gross variant must not net');
  // The gross series is still the zero-filled daily revenue series.
  assert.deepEqual(trend.current.map((r) => r.value), [7000, 14000]);
});

test('the hero and the trend agree on the label basis — net figure with net series, gross with gross', async () => {
  // Complete ledger: hero shows net AND the series is net.
  const withLedger = await buildApp(createFakeDb(defaultOptions({ hasLedger: true })));
  const a = analyticsOf(await getAnalytics(withLedger));
  assert.equal(a.netSalesGbpMinor, 21000);
  assert.equal((a.trend as { metric: string }).metric, 'netSales');

  // Absent ledger: hero shows gross (net null) AND the series is gross.
  const withoutLedger = await buildApp(createFakeDb(defaultOptions({ hasLedger: false })));
  const b = analyticsOf(await getAnalytics(withoutLedger));
  assert.equal(b.netSalesGbpMinor, null);
  assert.equal((b.trend as { metric: string }).metric, 'revenue');
});