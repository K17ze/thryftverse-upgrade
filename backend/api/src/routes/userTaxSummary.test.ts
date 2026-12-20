/**
 * GET /users/me/tax-summary — the seller's annual money statement (commerce leg),
 * and the years-with-activity leg added to the co-own tax document.
 *
 * Locks the aggregation's honesty rules:
 *
 *   zero rows     — an honest empty document: every figure 0, no fabricated
 *                   number, years empty. The document never invents activity.
 *   leg mapping   — each figure is the SUM the ledger states for its own
 *                   line family; netToWallet is the trading identity
 *                   gross − refunds − platformFees + shippingCollected −
 *                   shippingPaid, and payout legs ride beside it, never
 *                   folded into it.
 *   separation    — the commerce document never reads a co-own table, and
 *                   buyer-side / platform-owned legs never enter it: the
 *                   scope is the bearer's own seller accounts.
 *   fee statement — payout fees come from the persisted payout_requests fee
 *                   columns (migration 411). A year whose payouts all lack a
 *                   statement reports null — unknown — never a fabricated
 *                   zero; a partially stated year sums the stated rows and
 *                   discloses the missing count.
 *   years leg     — the picker lists real years: the probe binds the SAME
 *                   ukTaxYearPeriod instants the statement binds (DST-correct
 *                   6 April London boundaries), and the cap truncates to the
 *                   most recent years with the flag stated.
 *
 * Dialect: node:test, stubbed app + stubbed Pool — the sellerAnalyticsNetTrend
 * convention extended with the coOwnStatements route-harvest pattern. The
 * stub cannot execute SQL, so the route logic is exercised end-to-end against
 * SQL-fragment-matched fake rows, and the query shapes themselves are locked
 * by fragment assertions on the recorded calls.
 *
 * Run standalone with:
 *   node --import tsx --test --test-force-exit --test-timeout 60000 \
 *     src/routes/userTaxSummary.test.ts
 */
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { registerUserRoutes } from './users.js';
import { currentUkTaxYear, ukTaxYearPeriod } from '../lib/ukTaxYear.js';
import { closeBackgroundQueues } from '../lib/queues.js';
import { closeRedis } from '../lib/redis.js';
import { closeRedisClient } from '../lib/redisClient.js';

// Defensive: the users.ts import chain must not open a Redis connection, but
// if one ever appears, close it so the process can exit without live infra.
after(() => {
  void closeBackgroundQueues().catch(() => {});
  void closeRedis().catch(() => {});
  void closeRedisClient().catch(() => {});
});

const USER = 'seller-tax-1';

// ── Harness ────────────────────────────────────────────────────────────────

type ReplyStub = { code(code: number): ReplyStub; statusCode?: number };

function makeReply(): ReplyStub {
  const reply: ReplyStub = {
    code(code: number) {
      reply.statusCode = code;
      return reply;
    },
  };
  return reply;
}

function registerRoutes(db: Pool): Map<string, (request: any, reply: any) => Promise<any>> {
  const routes = new Map<string, (request: any, reply: any) => Promise<any>>();
  const app = {
    get(path: string, handler: (request: any, reply: any) => Promise<any>) { routes.set(`GET ${path}`, handler); },
    post() {}, patch() {}, put() {}, delete() {},
    log: { error() {}, warn() {} },
  } as unknown as FastifyInstance;
  registerUserRoutes({
    app, db, readDb: db,
    resolveAuthenticatedUserId: (request: FastifyRequest) => (request as any).authUser.userId,
    ensureUserExists: async () => {},
    toProfilePayload: (row) => row as unknown as Record<string, unknown>,
    toPublicProfilePayload: (row) => row as unknown as Record<string, unknown>,
    queueUserNotification: async () => null,
  });
  return routes;
}

// ── Commerce tax-summary fake pool ─────────────────────────────────────────

type Tape = {
  gross: number;
  refunds: number;
  platformFee: number;
  shippingCollected: number;
  shippingPaid: number;
  payoutsPaid: number;
};

type Payouts = { count: number; missing: number; feesMinor: number };

type CommerceOptions = {
  tape: Tape;
  payouts: Payouts;
  /** The bearer's posted money-tape time span (MIN/MAX created_at). */
  earliest: string | null;
  latest: string | null;
  /** Tax-year start years that actually hold a posted row. */
  activityYears: number[];
};

function defaultOptions(overrides: Partial<CommerceOptions> = {}): CommerceOptions {
  return {
    tape: { gross: 0, refunds: 0, platformFee: 0, shippingCollected: 0, shippingPaid: 0, payoutsPaid: 0 },
    payouts: { count: 0, missing: 0, feesMinor: 0 },
    earliest: null,
    latest: null,
    activityYears: [],
    ...overrides,
  };
}

type FakeDb = { calls: Array<{ text: string; params: unknown[] }>; pool: Pool };

function createCommerceDb(options: CommerceOptions): FakeDb {
  const calls: Array<{ text: string; params: unknown[] }> = [];
  const pool = {
    async query(text: string, params: unknown[] = []) {
      calls.push({ text, params });

      // 1. The seller money tape — one statement of FILTERed sums.
      if (text.includes('seller_payable_release') && text.includes('FILTER (')) {
        return {
          rows: [{
            gross_gbp_minor: String(options.tape.gross),
            refunds_gbp_minor: String(options.tape.refunds),
            platform_fee_gbp_minor: String(options.tape.platformFee),
            shipping_collected_gbp_minor: String(options.tape.shippingCollected),
            shipping_paid_gbp_minor: String(options.tape.shippingPaid),
            payouts_paid_gbp_minor: String(options.tape.payoutsPaid),
          }],
          rowCount: 1,
        };
      }

      // 2. The payout fee statement (migration 411 columns).
      if (text.includes('FROM payout_requests') && text.includes('fee_amount_gbp')) {
        return {
          rows: [{
            payout_requests_count: options.payouts.count,
            fee_missing_count: options.payouts.missing,
            fees_gbp_minor: String(options.payouts.feesMinor),
          }],
          rowCount: 1,
        };
      }

      // 3. Years-with-activity span probe (MIN/MAX over the tape).
      if (text.includes('MIN(le.created_at)')) {
        return { rows: [{ earliest: options.earliest, latest: options.latest }], rowCount: 1 };
      }

      // 4. Years-with-activity probe over the candidate bounds. The fake
      //    answers with the candidate years that actually hold a row: the
      //    candidate start years ride the params every third slot.
      if (text.includes('start_inclusive') && text.includes('EXISTS')) {
        const candidates: number[] = [];
        for (let i = 1; i < params.length; i += 3) {
          const startYear = Number(params[i]);
          if (Number.isFinite(startYear)) candidates.push(startYear);
        }
        return {
          rows: candidates
            .filter((startYear) => options.activityYears.includes(startYear))
            .map((startYear) => ({ start_year: startYear })),
          rowCount: 0,
        };
      }

      throw new Error(`unexpected SQL in tax-summary test:\n${text}`);
    },
  } as unknown as Pool;
  return { calls, pool };
}

async function getTaxSummary(
  options: CommerceOptions,
  query: Record<string, unknown> = {},
  authUser: { userId: string } | null = { userId: USER },
) {
  const fake = createCommerceDb(options);
  const routes = registerRoutes(fake.pool);
  const route = routes.get('GET /users/me/tax-summary');
  assert.ok(route, 'tax-summary route is registered');
  const reply = makeReply();
  const result = await route({ authUser, query }, reply);
  return { result, reply, calls: fake.calls };
}

// ── Commerce tax-summary tests ─────────────────────────────────────────────

test('unauthenticated callers are rejected', async () => {
  const { result, reply } = await getTaxSummary(defaultOptions(), {}, null);
  assert.equal(reply.statusCode, 401);
  assert.equal(result.ok, false);
});

test('an invalid tax year is rejected rather than silently reframed', async () => {
  await assert.rejects(() => getTaxSummary(defaultOptions(), { taxYear: '2025-2027' }));
  await assert.rejects(() => getTaxSummary(defaultOptions(), { taxYear: '2025-26' }));
  await assert.rejects(() => getTaxSummary(defaultOptions(), { taxYear: 'garbage' }));
});

test('the period binds ukTaxYearPeriod instants — DST-correct 6 April London boundaries', async () => {
  // Explicit year: the bound instants are the library's, not a calendar guess.
  const { calls } = await getTaxSummary(defaultOptions(), { taxYear: '2025-2026' });
  const tape = calls.find((c) => c.text.includes('seller_payable_release'));
  assert.ok(tape);
  assert.deepEqual(tape.params, [USER, '2025-04-05T23:00:00.000Z', '2026-04-05T23:00:00.000Z']);

  // Default: the CURRENT UK tax year, judged on the London clock.
  const current = currentUkTaxYear();
  const { result, calls: defaultCalls } = await getTaxSummary(defaultOptions());
  const period = ukTaxYearPeriod(current);
  assert.equal(result.taxSummary.taxYear, period.taxYear);
  assert.equal(result.taxSummary.startDate, `${current}-04-06`);
  assert.equal(result.taxSummary.endDate, `${current + 1}-04-06`);
  assert.equal(result.taxSummary.timezone, 'Europe/London');
  assert.equal(result.taxSummary.currency, 'GBP');
  const defaultTape = defaultCalls.find((c) => c.text.includes('seller_payable_release'));
  assert.deepEqual(defaultTape!.params, [USER, period.startInclusive, period.endExclusive]);
});

test('zero rows produce an honest empty document — every figure zero, nothing fabricated', async () => {
  const { result } = await getTaxSummary(defaultOptions());
  const summary = result.taxSummary.summary;
  assert.equal(summary.grossSaleProceedsGbpMinor, 0);
  assert.equal(summary.refundsNetGbpMinor, 0);
  assert.equal(summary.platformFeesGbpMinor, 0);
  assert.equal(summary.shippingFeesCollectedGbpMinor, 0);
  assert.equal(summary.shippingFeesPaidGbpMinor, 0);
  assert.equal(summary.payoutsPaidGbpMinor, 0);
  assert.equal(summary.netToWalletGbpMinor, 0);
  // No payouts at all: the fee is honestly zero, not "unknown".
  assert.equal(summary.payoutFeesGbpMinor, 0);
  assert.equal(summary.payoutFeeStatementsMissingCount, 0);
  assert.deepEqual(result.taxSummary.years, []);
  assert.equal(result.taxSummary.yearsTruncated, false);
  assert.ok(Number.isFinite(Date.parse(result.taxSummary.generatedAt)));
});

test('each figure maps its own persisted leg; net is the stated trading identity', async () => {
  const { result } = await getTaxSummary(defaultOptions({
    tape: { gross: 250_000, refunds: 12_050, platformFee: 7_500, shippingCollected: 3_200, shippingPaid: 900, payoutsPaid: 180_000 },
    payouts: { count: 2, missing: 0, feesMinor: 0 },
  }));
  const summary = result.taxSummary.summary;
  assert.equal(summary.grossSaleProceedsGbpMinor, 250_000);
  assert.equal(summary.refundsNetGbpMinor, 12_050);
  assert.equal(summary.platformFeesGbpMinor, 7_500);
  assert.equal(summary.shippingFeesCollectedGbpMinor, 3_200);
  assert.equal(summary.shippingFeesPaidGbpMinor, 900);
  assert.equal(summary.payoutsPaidGbpMinor, 180_000);
  assert.equal(summary.payoutFeesGbpMinor, 0);
  // net = 250000 − 12050 − 7500 + 3200 − 900 = 232750. Payout legs ride
  // beside the identity, never folded into it.
  assert.equal(summary.netToWalletGbpMinor, 232_750);
});

test('the commerce document never reads a co-own table and never aggregates buyer or platform legs', async () => {
  const { calls } = await getTaxSummary(defaultOptions({
    tape: { gross: 1000, refunds: 0, platformFee: 0, shippingCollected: 0, shippingPaid: 0, payoutsPaid: 0 },
  }));
  for (const call of calls) {
    // Co-own is a different document with its own route — its tables must
    // not appear anywhere in this route's SQL.
    assert.ok(!call.text.includes('coown'), `co-own table leaked into commerce SQL:\n${call.text}`);
    // Buyer-side and platform-owned legs are not the seller's tape.
    assert.ok(!call.text.includes('buyer_charge'), `buyer leg leaked:\n${call.text}`);
    assert.ok(!call.text.includes('buyer_refund'), `buyer leg leaked:\n${call.text}`);
    assert.ok(!call.text.includes('buyer_spend'), `buyer account leaked:\n${call.text}`);
    assert.ok(!call.text.includes('platform_revenue'), `platform account leaked:\n${call.text}`);
    // Everything is scoped to the bearer's own accounts — either the ledger
    // owner projection or the payout_requests user column.
    assert.ok(
      call.text.includes("owner_type = 'user'") || call.text.includes('user_id = $1'),
      `unscoped query:\n${call.text}`,
    );
    assert.ok(call.params[0] === USER, `query not owner-bound:\n${call.text}`);
  }
  // The tape statement itself scopes to the seller accounts the legs live on.
  const tape = calls.find((c) => c.text.includes('seller_payable_release'))!;
  assert.ok(tape.text.includes("account_code IN ('seller_payable', 'withdrawal_pending')"));
  // reserve_hold is a timing move of money already counted as gross — its
  // line family must not ride any figure's filter.
  assert.ok(!tape.text.includes('reserve_hold'));
});

test('payout fees come from the persisted statement columns; unknown is null, never zero', async () => {
  // A year whose payouts ALL predate the fee statement: unknown, not £0.00.
  const unknown = await getTaxSummary(defaultOptions({
    tape: { gross: 50_000, refunds: 0, platformFee: 0, shippingCollected: 0, shippingPaid: 0, payoutsPaid: 40_000 },
    payouts: { count: 3, missing: 3, feesMinor: 0 },
  }));
  assert.equal(unknown.result.taxSummary.summary.payoutFeesGbpMinor, null);
  assert.equal(unknown.result.taxSummary.summary.payoutFeeStatementsMissingCount, 3);
  assert.equal(unknown.result.taxSummary.summary.payoutRequestsCount, 3);

  // A partially stated year: the stated rows sum, the missing count discloses.
  const partial = await getTaxSummary(defaultOptions({
    payouts: { count: 4, missing: 1, feesMinor: 250 },
  }));
  assert.equal(partial.result.taxSummary.summary.payoutFeesGbpMinor, 250);
  assert.equal(partial.result.taxSummary.summary.payoutFeeStatementsMissingCount, 1);

  // No payouts: honestly zero.
  const none = await getTaxSummary(defaultOptions({ payouts: { count: 0, missing: 0, feesMinor: 0 } }));
  assert.equal(none.result.taxSummary.summary.payoutFeesGbpMinor, 0);

  // The fee leg reads the persisted columns, not a client-side constant.
  const { calls } = await getTaxSummary(defaultOptions({ payouts: { count: 1, missing: 0, feesMinor: 100 } }));
  const payoutSql = calls.find((c) => c.text.includes('FROM payout_requests'))!;
  assert.ok(payoutSql.text.includes('fee_amount_gbp'));
  assert.ok(payoutSql.text.includes('fee_currency'));
});

test('years-with-activity reflects real data: real years, DST-correct bounds, newest first', async () => {
  const { result, calls } = await getTaxSummary(defaultOptions({
    earliest: '2024-08-01T12:00:00.000Z',
    latest: '2026-08-01T12:00:00.000Z',
    activityYears: [2024, 2025],
  }));
  assert.deepEqual(result.taxSummary.years, ['2025-2026', '2024-2025']);
  assert.equal(result.taxSummary.yearsTruncated, false);

  // The probe binds the SAME ukTaxYearPeriod instants the statement binds.
  const probe = calls.find((c) => c.text.includes('start_inclusive') && c.text.includes('EXISTS'))!;
  assert.ok(probe, 'the years probe ran only because real activity exists');
  const p2024 = ukTaxYearPeriod(2024);
  const p2025 = ukTaxYearPeriod(2025);
  const p2026 = ukTaxYearPeriod(2026);
  assert.deepEqual(probe.params, [
    USER,
    2024, p2024.startInclusive, p2024.endExclusive,
    2025, p2025.startInclusive, p2025.endExclusive,
    2026, p2026.startInclusive, p2026.endExclusive,
  ]);
  // The span probe itself is owner-bound too.
  const range = calls.find((c) => c.text.includes('MIN(le.created_at)'))!;
  assert.ok(range.text.includes("owner_type = 'user'"));
  assert.deepEqual(range.params, [USER]);
});

test('a history beyond the cap truncates to the most recent years and says so', async () => {
  // 2000-01-01 spans tax years 1999/2000 … 2025/26 — far beyond the 20-year cap.
  const { result } = await getTaxSummary(defaultOptions({
    earliest: '2000-01-01T00:00:00.000Z',
    latest: '2026-01-01T00:00:00.000Z',
    activityYears: Array.from({ length: 27 }, (_, i) => 2000 + i),
  }));
  assert.equal(result.taxSummary.yearsTruncated, true);
  assert.equal(result.taxSummary.years.length, 20);
  // Newest first, and the cap kept the MOST RECENT years.
  assert.equal(result.taxSummary.years[0], '2025-2026');
  assert.equal(result.taxSummary.years[19], '2006-2007');
});

test('no activity means no years and no probe — an empty picker, not a fabricated year', async () => {
  const { result, calls } = await getTaxSummary(defaultOptions());
  assert.deepEqual(result.taxSummary.years, []);
  assert.ok(!calls.some((c) => c.text.includes('start_inclusive')), 'the probe must not run without a span');
});

// ── Co-own document: the years-with-activity leg ───────────────────────────

type CoOwnOptions = {
  earliest: string | null;
  latest: string | null;
  activityYears: number[];
};

function createCoOwnDb(options: CoOwnOptions): FakeDb {
  const calls: Array<{ text: string; params: unknown[] }> = [];
  const pool = {
    async query(text: string, params: unknown[] = []) {
      calls.push({ text, params });

      // The years probe is matched FIRST: its SQL references the co-own
      // tables too, and the table matchers below would otherwise swallow it.
      if (text.includes('start_inclusive') && text.includes('EXISTS')) {
        const candidates: number[] = [];
        for (let i = 1; i < params.length; i += 3) {
          const startYear = Number(params[i]);
          if (Number.isFinite(startYear)) candidates.push(startYear);
        }
        return {
          rows: candidates
            .filter((startYear) => options.activityYears.includes(startYear))
            .map((startYear) => ({ start_year: startYear })),
          rowCount: 0,
        };
      }

      if (text.includes('cost_walk')) {
        return { rows: [{ realized_pnl_gbp_minor: '0' }], rowCount: 1 };
      }
      // The span probe is matched before the bare table matchers: its SQL
      // references both co-own tables inside a subquery.
      if (text.includes('MIN(legs.ts)')) {
        return { rows: [{ earliest: options.earliest, latest: options.latest }], rowCount: 1 };
      }
      if (text.includes('FROM coown_distributions')) {
        return { rows: [], rowCount: 0 };
      }
      if (text.includes('FROM coown_trades') && text.includes('GROUP BY asset_id')) {
        return { rows: [], rowCount: 0 };
      }

      throw new Error(`unexpected SQL in co-own years test:\n${text}`);
    },
  } as unknown as Pool;
  return { calls, pool };
}

async function getCoOwnStatement(options: CoOwnOptions, query: Record<string, unknown> = {}) {
  const fake = createCoOwnDb(options);
  const routes = registerRoutes(fake.pool);
  const route = routes.get('GET /users/me/co-own/tax-documents');
  assert.ok(route, 'co-own tax-documents route is registered');
  const result = await route({ authUser: { userId: USER }, query }, makeReply());
  return { result, calls: fake.calls };
}

test('the co-own document lists its own years of settled activity, newest first', async () => {
  const { result, calls } = await getCoOwnStatement({
    earliest: '2025-01-01T00:00:00.000Z',
    latest: '2026-06-01T00:00:00.000Z',
    activityYears: [2024, 2025],
  }, { taxYear: '2025-2026' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.taxDocument.years, ['2025-2026', '2024-2025']);
  assert.equal(result.taxDocument.yearsTruncated, false);

  // The co-own span probe covers trades as buyer or seller and distributions
  // as recipient — the document's own statuses, bound to the bearer.
  const range = calls.find((c) => c.text.includes('MIN(legs.ts)'))!;
  assert.ok(range.text.includes("buyer_id = $1 OR seller_id = $1"));
  assert.ok(range.text.includes('recipient_user_id = $1'));
  assert.ok(range.text.includes("'settled'"));
  const probe = calls.find((c) => c.text.includes('start_inclusive') && c.text.includes('EXISTS'))!;
  assert.ok(probe.text.includes('coown_trades'));
  assert.ok(probe.text.includes('coown_distributions'));
  // The probe reuses the library instants, DST-correct. The span runs to the
  // tax year of the latest row (2026-06-01 → 2026-2027), whether or not that
  // year holds a row — the probe decides, not the picker.
  const p2024 = ukTaxYearPeriod(2024);
  const p2025 = ukTaxYearPeriod(2025);
  const p2026 = ukTaxYearPeriod(2026);
  assert.deepEqual(probe.params, [
    USER,
    2024, p2024.startInclusive, p2024.endExclusive,
    2025, p2025.startInclusive, p2025.endExclusive,
    2026, p2026.startInclusive, p2026.endExclusive,
  ]);
});

test('the co-own document with no settled activity reports an honest empty years list', async () => {
  const { result, calls } = await getCoOwnStatement({ earliest: null, latest: null, activityYears: [] }, { taxYear: '2025-2026' });
  assert.deepEqual(result.taxDocument.years, []);
  assert.equal(result.taxDocument.yearsTruncated, false);
  assert.ok(!calls.some((c) => c.text.includes('start_inclusive')), 'no span, no probe');
  // The statement itself is unchanged by the addition.
  assert.equal(result.taxDocument.taxYear, '2025-2026');
  assert.equal(result.taxDocument.summary.totalPurchasesGbpMinor, 0);
});