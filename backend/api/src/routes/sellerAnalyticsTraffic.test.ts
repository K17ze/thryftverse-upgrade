/**
 * GET /sellers/:sellerId/analytics — traffic-source breakdown, honest CTR,
 * followers and mid-funnel inquiries (analytics wave 1).
 *
 * Locks the contracts added with migration 407 (interactions.source) and
 * the funnel repairs:
 *
 *   trafficBySource  — per-source current + previous totals from
 *                      interactions.source rows; NULL-source history is
 *                      counted and labelled (unsourcedViews), never
 *                      backfilled into a guessed bucket; a database without
 *                      the column reports trafficBySource: null.
 *   CTR numerator    — funnel.recommendationViews attributes views to a
 *                      recommendation impression (same viewer + listing,
 *                      same window), keeping the ratio a single population
 *                      instead of all-views ÷ impressions.
 *   offers stage     — reads listing_offers restricted to buyer-initiated
 *                      rows (offered_by_user_id = buyer_id), replacing the
 *                      interactions 'offer_submitted' read that no write
 *                      path in the repository emits.
 *   inquiries        — buyer-initiated listing-linked DMs from
 *                      chat_conversations (the table the message-seller
 *                      flow actually writes).
 *   followers        — aggregate counts from user_follows; `lost` stays
 *                      null (no write path emits unfollow_seller).
 *
 * Dialect: node:test, Fastify inject, stubbed Pool — the engagementDedupe
 * / reportSafetyBridge convention. The fake pool answers each query family
 * by a unique SQL fragment, so the tests exercise the real route logic.
 *
 * Run standalone with:
 *   node --import tsx --test --test-force-exit --test-timeout 60000 \
 *     src/routes/sellerAnalyticsTraffic.test.ts
 */
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { registerSellerRoutes } from './sellers.js';
import { closeRedisClient } from '../lib/redisClient.js';

// Defensive: sellers.ts's import chain must not open a Redis connection, but
// if one ever appears, close it so the process can exit without a live
// Redis (the engagementDedupe.test.ts boundary).
after(() => {
  void closeRedisClient().catch(() => {});
});

const SELLER = 'seller-1';
const OTHER = 'seller-2';

// ── Fake pool ───────────────────────────────────────────────────────────────

type FakeOptions = {
  /** recommendation_impressions table present (migration 077). */
  hasImpressionsTable: boolean;
  /** interactions.source column present (migration 407). */
  hasSourceColumn: boolean;
  /** Per-source view counts for the CURRENT period. */
  currentSourceRows: Array<{ source: string; views: number }>;
  /** Per-source view counts for the PREVIOUS period. */
  previousSourceRows: Array<{ source: string; views: number }>;
  /** instant source tracking began (schema_migrations applied_at). */
  sourceTrackingStartedAt: Date | null;
  /** funnel scalars */
  funnel: {
    impressions: number | null;
    recommendationViews: number | null;
    views: number;
    saves: number;
    offers: number;
    inquiries: number;
    purchases: number;
  };
  /** engagement rollup (drives totalViews — the unsourced remainder). */
  totalViews: number;
  followers: { total: number; gained: number };
};

function defaultOptions(overrides: Partial<FakeOptions> = {}): FakeOptions {
  return {
    hasImpressionsTable: true,
    hasSourceColumn: true,
    currentSourceRows: [],
    previousSourceRows: [],
    sourceTrackingStartedAt: null,
    funnel: {
      impressions: 1000,
      recommendationViews: 120,
      views: 400,
      saves: 30,
      offers: 12,
      inquiries: 5,
      purchases: 4,
    },
    totalViews: 400,
    followers: { total: 25, gained: 6 },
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

      // Schema guards (run before the main batch).
      if (text.includes("to_regclass('public.recommendation_impressions')")) {
        return { rows: [{ exists: options.hasImpressionsTable }], rowCount: 1 };
      }
      if (text.includes('information_schema.columns')) {
        return { rows: [{ exists: options.hasSourceColumn }], rowCount: 1 };
      }
      if (text.includes("to_regclass('public.ledger_accounts')")) {
        // Ledger absent → completeness 'partial', ledger queries skipped.
        return { rows: [{ exists: false }], rowCount: 1 };
      }

      // 1. Engagement rollup — listings + interactions.
      if (text.includes('COUNT(DISTINCT l.id) AS total_listings')) {
        return {
          rows: [{
            total_listings: 10,
            active_listings: 8,
            total_views: options.totalViews,
            total_likes: 12,
            total_saves: options.funnel.saves,
          }],
          rowCount: 1,
        };
      }

      // 2. Funnel — matched FIRST: it also contains `FROM orders o` and
      //    `FROM interactions i`, so a generic fragment would mis-capture it.
      if (text.includes('AS recommendation_views')) {
        return {
          rows: [{
            impressions: options.funnel.impressions,
            recommendation_views: options.funnel.recommendationViews,
            views: options.funnel.views,
            saves: options.funnel.saves,
            offers: options.funnel.offers,
            inquiries: options.funnel.inquiries,
            purchases: options.funnel.purchases,
          }],
          rowCount: 1,
        };
      }

      // 3. Orders (current period) — carries repeat_orders.
      if (text.includes('repeat_orders')) {
        return {
          rows: [{ items_sold: 4, revenue_gbp_minor: '24500', repeat_orders: 1 }],
          rowCount: 1,
        };
      }
      // 3b. Orders (previous period) — no repeat_orders column.
      if (text.includes('FROM orders')) {
        return {
          rows: [{ items_sold: 2, revenue_gbp_minor: '9800' }],
          rowCount: 1,
        };
      }

      // 4. Reviews.
      if (text.includes('FROM order_reviews')) {
        return { rows: [{ avg_rating: '4.8', review_count: 9 }], rowCount: 1 };
      }

      // 5. Trust projection.
      if (text.includes('FROM seller_trust')) {
        return {
          rows: [{ response_rate: '96', ship_within_days: 1, total_sales: '40', positive_rating_pct: '98' }],
          rowCount: 1,
        };
      }

      // 6. Daily trend (generate_series) — current + previous.
      if (text.includes('generate_series')) {
        return { rows: [{ date: '2026-12-01', value: '100' }], rowCount: 1 };
      }

      // 7. Followers (user_follows).
      if (text.includes('FROM user_follows')) {
        return {
          rows: [{ total: options.followers.total, gained: options.followers.gained }],
          rowCount: 1,
        };
      }

      // 8. Traffic by source — current + previous. The route passes the
      //    period start as $2: for a 30d window the current start is ~30d
      //    ago and the previous start ~60d ago, so a 45-day threshold
      //    separates them.
      if (text.includes('GROUP BY i.source')) {
        const startParam = params[1];
        const isPreviousPeriod =
          startParam instanceof Date && startParam.getTime() < Date.now() - 45 * 86400000;
        const rows = isPreviousPeriod ? options.previousSourceRows : options.currentSourceRows;
        return {
          rows: rows.map((r) => ({ source: r.source, views: String(r.views) })),
          rowCount: rows.length,
        };
      }

      // 9. Source tracking start (schema_migrations).
      if (text.includes('FROM schema_migrations')) {
        return {
          rows: options.sourceTrackingStartedAt
            ? [{ applied_at: options.sourceTrackingStartedAt }]
            : [],
          rowCount: options.sourceTrackingStartedAt ? 1 : 0,
        };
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

// ═══════════════════════════════════════════════════════════════════════════
// trafficBySource — migration 407 breakdown
// ═══════════════════════════════════════════════════════════════════════════

test('trafficBySource computes per-source current + previous totals from source rows', async () => {
  const db = createFakeDb(defaultOptions({
    currentSourceRows: [
      { source: 'search', views: 40 },
      { source: 'recommendations', views: 60 },
    ],
    previousSourceRows: [{ source: 'search', views: 20 }],
    totalViews: 150,
  }));
  const app = await buildApp(db);
  const res = await getAnalytics(app);
  assert.equal(res.statusCode, 200);

  const analytics = analyticsOf(res);
  const tbs = analytics.trafficBySource as {
    sources: Array<{ source: string; views: number; previousViews: number }>;
    previousPeriodTracked: boolean;
    unsourcedViews: number;
  } | null;
  assert.ok(tbs, 'trafficBySource must be present when the source column exists');
  // Allow-list order, only sources with rows; a source with no rows is
  // absent, never a zero row.
  assert.deepEqual(tbs.sources, [
    { source: 'search', views: 40, previousViews: 20 },
    { source: 'recommendations', views: 60, previousViews: 0 },
  ]);
  // 150 total views − 100 sourced = 50 views whose origin was never recorded.
  assert.equal(tbs.unsourcedViews, 50);
});

test('NULL-source history is labelled via unsourcedViews, never backfilled into a bucket', async () => {
  const db = createFakeDb(defaultOptions({
    currentSourceRows: [],
    previousSourceRows: [],
    totalViews: 400,
  }));
  const app = await buildApp(db);
  const res = await getAnalytics(app);

  const tbs = analyticsOf(res).trafficBySource as {
    sources: unknown[];
    unsourcedViews: number;
  } | null;
  assert.ok(tbs, 'the column exists, so the block is present');
  // No source rows at all: the breakdown carries no sources (the client
  // renders nothing) and every view is honestly labelled unsourced.
  assert.deepEqual(tbs.sources, []);
  assert.equal(tbs.unsourcedViews, 400);
});

test('a database without the source column reports trafficBySource: null and fires no source query', async () => {
  const db = createFakeDb(defaultOptions({ hasSourceColumn: false }));
  const app = await buildApp(db);
  const res = await getAnalytics(app);

  assert.equal(analyticsOf(res).trafficBySource, null);
  assert.equal(
    db.calls.filter((c) => c.text.includes('GROUP BY i.source')).length,
    0,
    'no per-source query may run against a column that does not exist',
  );
});

test('previous-period per-source counts are marked untracked when the period predates source tracking', async () => {
  const db = createFakeDb(defaultOptions({
    currentSourceRows: [{ source: 'search', views: 40 }],
    previousSourceRows: [{ source: 'search', views: 20 }],
    // Source tracking began 5 days ago — the 30-day previous period
    // (days −60..−30) lies entirely before it.
    sourceTrackingStartedAt: new Date(Date.now() - 5 * 86400000),
  }));
  const app = await buildApp(db);
  const res = await getAnalytics(app);

  const tbs = analyticsOf(res).trafficBySource as { previousPeriodTracked: boolean };
  assert.equal(tbs.previousPeriodTracked, false, 'an untracked previous period must not drive a growth claim');
});

test('previous-period per-source counts are tracked when the period lies entirely after source tracking began', async () => {
  const db = createFakeDb(defaultOptions({
    currentSourceRows: [{ source: 'search', views: 40 }],
    previousSourceRows: [{ source: 'search', views: 20 }],
    // Source tracking began 90 days ago — the previous period (days −60..−30)
    // lies entirely after it.
    sourceTrackingStartedAt: new Date(Date.now() - 90 * 86400000),
  }));
  const app = await buildApp(db);
  const res = await getAnalytics(app);

  const tbs = analyticsOf(res).trafficBySource as { previousPeriodTracked: boolean };
  assert.equal(tbs.previousPeriodTracked, true);
});

// ═══════════════════════════════════════════════════════════════════════════
// CTR — single population
// ═══════════════════════════════════════════════════════════════════════════

test('the funnel reports recommendationViews as the CTR numerator with an impression-attributed count', async () => {
  const db = createFakeDb(defaultOptions());
  const app = await buildApp(db);
  const res = await getAnalytics(app);

  const funnel = analyticsOf(res).funnel as Record<string, unknown>;
  assert.equal(funnel.recommendationViews, 120);

  // The numerator must attribute each view to a recommendation impression of
  // the same viewer + listing — not count all views (the mixed-population
  // defect that let CTR exceed 100%).
  const funnelSql = db.calls.find((c) => c.text.includes('AS recommendation_views'))?.text;
  assert.ok(funnelSql, 'the funnel query must compute recommendation_views');
  assert.match(funnelSql, /EXISTS \(\s*SELECT 1 FROM recommendation_impressions ri/s);
  assert.match(funnelSql, /ri\.user_id = i\.user_id/);
  assert.match(funnelSql, /ri\.listing_id = i\.listing_id/);
});

test('without the impressions table both sides of the CTR ratio are null, not zero', async () => {
  const db = createFakeDb(defaultOptions({
    hasImpressionsTable: false,
    funnel: {
      impressions: null,
      recommendationViews: null,
      views: 400,
      saves: 30,
      offers: 12,
      inquiries: 5,
      purchases: 4,
    },
  }));
  const app = await buildApp(db);
  const res = await getAnalytics(app);

  const funnel = analyticsOf(res).funnel as Record<string, unknown>;
  assert.equal(funnel.impressions, null);
  assert.equal(funnel.recommendationViews, null, 'no impressions source → no CTR numerator');
});

// ═══════════════════════════════════════════════════════════════════════════
// Mid-funnel stages — read the tables that are actually written
// ═══════════════════════════════════════════════════════════════════════════

test('the offers stage reads buyer-initiated listing_offers rows, not the never-written offer_submitted interaction', async () => {
  const db = createFakeDb(defaultOptions());
  const app = await buildApp(db);
  const res = await getAnalytics(app);

  const funnelSql = db.calls.find((c) => c.text.includes('AS recommendation_views'))?.text;
  assert.ok(funnelSql);
  // Buyer-initiated only: the seller's offer-to-likers fan-out writes offers
  // on the seller's behalf and must not inflate the buyer funnel.
  assert.match(funnelSql, /FROM listing_offers lo/);
  assert.match(funnelSql, /lo\.offered_by_user_id = lo\.buyer_id/);
  assert.ok(
    !funnelSql.includes("'offer_submitted'"),
    'no write path emits offer_submitted into interactions — the stage must not read it',
  );
  assert.equal((analyticsOf(res).funnel as Record<string, unknown>).offers, 12);
});

test('inquiries count buyer-initiated listing-linked DMs from chat_conversations', async () => {
  const db = createFakeDb(defaultOptions());
  const app = await buildApp(db);
  const res = await getAnalytics(app);

  const funnelSql = db.calls.find((c) => c.text.includes('AS recommendation_views'))?.text;
  assert.ok(funnelSql);
  assert.match(funnelSql, /FROM chat_conversations c/);
  // Buyer-initiated: a seller-authored DM about their own listing is not an
  // inquiry. Aggregate only — no participant identities leave the route.
  assert.match(funnelSql, /c\.owner_id <> \$1/);
  assert.equal((analyticsOf(res).inquiries as number), 5);
});

// ═══════════════════════════════════════════════════════════════════════════
// Followers — aggregate counts, lost stays null
// ═══════════════════════════════════════════════════════════════════════════

test('followers report aggregate totals from user_follows and never assert a lost count', async () => {
  const db = createFakeDb(defaultOptions({ followers: { total: 25, gained: 6 } }));
  const app = await buildApp(db);
  const res = await getAnalytics(app);

  const followers = analyticsOf(res).followers as { total: number; gained: number; lost: unknown };
  assert.deepEqual(followers, { total: 25, gained: 6, lost: null });

  const sql = db.calls.find((c) => c.text.includes('FROM user_follows'))?.text;
  assert.ok(sql, 'followers must read user_follows');
  assert.match(sql, /following_id = \$1/);
  // Aggregate projections only — the query must not select follower ids.
  assert.ok(!/follower_id/i.test(sql.replace(/following_id/g, '')), 'no follower identities may leave the route');
});

// ═══════════════════════════════════════════════════════════════════════════
// Route hygiene
// ═══════════════════════════════════════════════════════════════════════════

test('another seller cannot read these analytics (owner gate unchanged)', async () => {
  const db = createFakeDb(defaultOptions());
  const app = await buildApp(db);
  const res = await app.inject({
    method: 'GET',
    url: `/sellers/${OTHER}/analytics?period=30d`,
    headers: { 'x-test-user': SELLER },
  });
  assert.equal(res.statusCode, 403);
});
