/**
 * Money-integrity audit regression coverage.
 *
 * Each test pins one audited defect (each fails on the pre-fix source):
 *
 *   A (P0) — portfolio projection: a fully allocated offering with no
 *     settled secondary trade and no appraisal must stay unpriced
 *     (markBasis 'none', null mark fields, unpriced: true) rather than
 *     falling back to a non-realizable issue price — the client renders
 *     "Unpriced", never a fabricated £0.00 / −100% P&L.
 *   B (P1) — the projection must select coown_holdings.realized_pnl_gbp
 *     through the CTE and emit it as realizedPnlGbp (number | null).
 *   C (P1) — the order-book CTE must exclude the requesting user's own
 *     resting orders (o.user_id <> $1) so best-bid / sale depth cannot be
 *     backed by the viewer's own liquidity.
 *   D (P1) — /users/:userId/wallet/balances pendingGbp must come from an
 *     unbounded SQL SUM over the same pending predicate, not a JS reduce
 *     over the LIMIT 50 breakdown rows.
 *   E (P1) — /wallet/1ze/:userId/ledger must keyset-paginate on the
 *     BIGSERIAL id (id < cursor) and emit hasMore + nextCursor.
 *   F (P2) — /users/:userId/payout-requests must keyset-paginate on
 *     (created_at, id) with the cursorTs/cursorId pair contract.
 *   G (P0-2) — /wallet/buy-1ze must check sufficiency against the fiat
 *     pocket the debit consumes (computeSpendableFiatMinor on
 *     payload.fiatCurrency), not the legacy wallets.fiat_balance_minor
 *     single-currency mirror.
 *   H (P1) — the same balances read must state, in the statement that lists
 *     the money, WHY each held amount is held and whether its release window
 *     has closed, judged by NOW() — the clock the escrow release sweep judges
 *     with — and not left to the client to infer from an order status and its
 *     own clock. Money held by a failed delivery must be its own stated total,
 *     never folded into pendingGbp.
 *
 * Harnesses: recording-db SQL capture against getPortfolioProjection
 * (coownClaimProvenance dialect) plus whitespace-normalised source-slice
 * asserts on index.ts (orderCheckoutReadContract dialect).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';

const { db } = await import('../db/pool.js');
const { redis, closeRedis } = await import('../lib/redis.js');
const { getPortfolioProjection } = await import(
  '../lib/coOwnPortfolioProjection.js'
);

// The redis singleton dials on construction; nothing here needs a live
// connection (get is stubbed below), so swallow reconnect noise and let
// the runner's --test-force-exit reap any lingering handle.
redis.on('error', () => {});
redis.disconnect();

test.after(async () => {
  delete (db as unknown as Record<string, unknown>).query;
  delete (redis as unknown as Record<string, unknown>).get;
  try {
    await closeRedis();
  } finally {
    await db.end().catch(() => undefined);
  }
});

// ── Recording-db harness (coownClaimProvenance dialect) ──────────────────

type CapturedQuery = { sql: string; params: unknown[] | undefined };
const capturedQueries: CapturedQuery[] = [];
let stagedRows: Record<string, unknown>[] = [];
// The lifetime-distributions scalar read is staged separately so the
// projection rows above stay the only holdings fixture.
let stagedDistributionRows: Record<string, unknown>[] = [];
let failDistributionsQuery = false;

(db as unknown as Record<string, unknown>).query = async (
  sql: string,
  params?: unknown[],
) => {
  const normalized = sql.replace(/\s+/g, ' ').trim();
  capturedQueries.push({ sql: normalized, params });
  if (normalized.includes('FROM coown_distributions')) {
    if (failDistributionsQuery) {
      throw new Error('distributions_unavailable');
    }
    return { rows: stagedDistributionRows, rowCount: stagedDistributionRows.length };
  }
  return { rows: stagedRows, rowCount: stagedRows.length };
};

// Halt flag off by default — tests that care stage their own value.
let stagedHaltFlag = false;
(redis as unknown as Record<string, unknown>).get = async () =>
  stagedHaltFlag ? JSON.stringify({ halted: true }) : null;

function projectionRow(overrides: Record<string, unknown>) {
  return {
    asset_id: 'asset_1',
    title: 'Allocated Asset',
    image_url: null,
    total_units: '10',
    reserved_units: '0',
    last_trade_price_gbp: null,
    last_trade_at: null,
    offering_price_gbp: '25',
    reference_price_gbp: null,
    reference_price_at: null,
    is_open: true,
    available_units: '0',
    best_bid_gbp: null,
    best_ask_gbp: null,
    bid_depth_units: '0',
    ask_depth_units: '0',
    has_exit: false,
    avg_entry_price_gbp: '25',
    realized_pnl_gbp: '0',
    lockup_end_date: null,
    ...overrides,
  };
}

function projectionQuery(): CapturedQuery {
  const call = capturedQueries.find((c) => c.sql.includes('FROM user_holdings'));
  assert.ok(call, 'the projection must issue its aggregate query');
  return call;
}

// ── Findings A + B + C — portfolio projection honesty ─────────────────────

test('projection: allocated-never-traded position stays unpriced, carries realized P&L', async () => {
  capturedQueries.length = 0;
  stagedRows = [
    projectionRow({
      realized_pnl_gbp: '17.5',
    }),
  ];

  const result = await getPortfolioProjection('user_1');

  assert.equal(result.partial, false, result.error);
  assert.equal(result.holdings.length, 1);
  const holding = result.holdings[0];

  // No last trade, no appraisal, allocation closed → 'none', NOT an
  // offering-price fallback dressed up as a realizable mark.
  assert.equal(holding.markBasis, 'none');
  assert.equal(holding.unitPriceGbp, null);
  assert.equal(holding.marketValueGbp, null);
  assert.equal(holding.unrealisedPnlGbp, null);
  assert.equal(holding.unpriced, true);
  // Cost basis stays truthful — the client can show what was paid.
  assert.equal(holding.costBasisGbp, 250);
  // realized_pnl_gbp flows through as camelCase number | null.
  assert.equal(holding.realizedPnlGbp, 17.5);
});

test('projection: live offering still marks at issue price and is priced', async () => {
  capturedQueries.length = 0;
  stagedRows = [
    projectionRow({
      is_open: true,
      available_units: '50',
      offering_price_gbp: '30',
      avg_entry_price_gbp: '30',
    }),
  ];

  const result = await getPortfolioProjection('user_1');
  const holding = result.holdings[0];

  assert.equal(holding.markBasis, 'offering');
  assert.equal(holding.unitPriceGbp, 30);
  assert.equal(holding.unpriced, false);
  assert.equal(holding.unrealisedPnlGbp, 0);
});

test('projection: settled secondary trade wins the mark ladder', async () => {
  capturedQueries.length = 0;
  stagedRows = [
    projectionRow({
      last_trade_price_gbp: '40',
      last_trade_at: '2026-01-01T00:00:00.000Z',
      reference_price_gbp: '35',
      offering_price_gbp: '25',
    }),
  ];

  const result = await getPortfolioProjection('user_1');
  const holding = result.holdings[0];

  assert.equal(holding.markBasis, 'last_trade');
  assert.equal(holding.unitPriceGbp, 40);
  assert.equal(holding.unpriced, false);
});

test('projection SQL: realized_pnl_gbp selected through the holdings CTE', async () => {
  capturedQueries.length = 0;
  stagedRows = [];
  await getPortfolioProjection('user_9');

  const { sql, params } = projectionQuery();
  assert.equal(params?.[0], 'user_9');
  const cte = sql.slice(sql.indexOf('user_holdings AS ('), sql.indexOf('last_trades AS'));
  assert.ok(
    cte.includes('h.realized_pnl_gbp'),
    'user_holdings CTE must select h.realized_pnl_gbp',
  );
  assert.ok(
    sql.includes('uh.realized_pnl_gbp'),
    'the outer SELECT must project uh.realized_pnl_gbp',
  );
});

test('projection SQL: order book excludes the viewer’s own resting orders', async () => {
  capturedQueries.length = 0;
  stagedRows = [];
  await getPortfolioProjection('user_9');

  const { sql } = projectionQuery();
  const bookCte = sql.slice(sql.indexOf('book AS ('), sql.indexOf('exits AS'));
  assert.ok(
    bookCte.includes('o.user_id <> $1'),
    'book CTE must exclude the requesting user — own orders cannot back ' +
      'bestBid/saleDepth for the viewer',
  );
});

// ── Lifetime distributions total (Phase-3 field fed by real rows) ───────

function distributionsQuery(): CapturedQuery {
  const call = capturedQueries.find((c) => c.sql.includes('FROM coown_distributions'));
  assert.ok(call, 'the projection must issue its distributions read');
  return call;
}

test('projection: totalDistributionsGbp sums the user’s real distribution rows', async () => {
  capturedQueries.length = 0;
  stagedRows = [];
  stagedDistributionRows = [{ total_gbp_minor: '12345' }];
  failDistributionsQuery = false;

  const result = await getPortfolioProjection('user_1');

  assert.equal(result.partial, false, result.error);
  // GBP minor units → major units: 12345 / 100 = £123.45.
  assert.equal(result.totalDistributionsGbp, 123.45);

  const { sql, params } = distributionsQuery();
  assert.equal(params?.[0], 'user_1');
  // The declared-income status set the tax statements use — money actually
  // owed or delivered. Scheduled/pending have not paid; reversed was
  // cancelled. Neither may count.
  const statusParam = params?.[1] as string[] | undefined;
  assert.deepEqual(
    [...(statusParam ?? [])].sort(),
    ['reinvest_failed', 'reinvested', 'retained_cash', 'settled'],
  );
  assert.ok(
    sql.includes('recipient_user_id = $1'),
    'the distributions read must be recipient-scoped',
  );
});

test('projection: no distribution rows is a truthful £0, not an unknown', async () => {
  capturedQueries.length = 0;
  stagedRows = [];
  stagedDistributionRows = [];

  const result = await getPortfolioProjection('user_1');

  assert.equal(result.partial, false, result.error);
  // A user who never received a distribution genuinely has £0 distributed
  // — unlike a missing mark (unknown), the absence of rows IS the truth.
  assert.equal(result.totalDistributionsGbp, 0);
});

test('projection: a failed distributions read degrades the whole projection — the field stays absent', async () => {
  capturedQueries.length = 0;
  stagedRows = [];
  stagedDistributionRows = [{ total_gbp_minor: '12345' }];
  failDistributionsQuery = true;

  const result = await getPortfolioProjection('user_1');

  // Fail-closed: the client hides the Distributions row rather than
  // showing a figure the failed query never produced.
  assert.equal(result.partial, true);
  assert.equal(result.holdings.length, 0);
  assert.equal(result.totalDistributionsGbp, undefined);
  failDistributionsQuery = false;
});

// ── Source-slice asserts (orderCheckoutReadContract dialect) ──────────────

const here = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(here, '..');
const repoSrc = (rel: string) =>
  readFileSync(path.join(srcRoot, rel), 'utf8').replace(/\s+/g, ' ');

const index = repoSrc('index.ts');
const projectionSrc = repoSrc('lib/coOwnPortfolioProjection.ts');

const balancesSection = index.slice(
  index.indexOf("app.get('/users/:userId/wallet/balances'"),
  index.indexOf("app.get('/wallets/:userId/snapshot'"),
);
assert.ok(balancesSection.length > 0, 'wallet balances section must be locatable');

const ledgerSection = index.slice(
  index.indexOf("app.get('/wallet/1ze/:userId/ledger'"),
  index.indexOf("app.get('/wallet/1ze/:userId/transfers'"),
);
assert.ok(ledgerSection.length > 0, 'wallet ledger section must be locatable');

const payoutListSection = index.slice(
  index.indexOf("app.get('/users/:userId/payout-requests'"),
  index.indexOf("app.get('/users/:userId/payout-requests/:requestId'"),
);
assert.ok(payoutListSection.length > 0, 'payout-requests list section must be locatable');

const buyOnezeSection = index.slice(
  index.indexOf("app.post('/wallet/buy-1ze'"),
  index.indexOf("app.post('/wallet/1ze/transfer'"),
);
assert.ok(buyOnezeSection.length > 0, 'buy-1ze section must be locatable');

// ── Finding A — unpriced contract ──────────────────────────────────────────

test('projection payload emits the machine-readable unpriced flag', () => {
  assert.ok(
    projectionSrc.includes('unpriced: unitPriceGbp === null'),
    'rowToProjection must emit unpriced derived from the resolved mark',
  );
  assert.ok(
    projectionSrc.includes('unpriced: boolean'),
    'PortfolioProjectionRow must declare unpriced',
  );
  // The ladder must NOT fall back to offering price for 'allocated'
  // assets — only a live 'offering' rung may use the issue price.
  assert.ok(
    projectionSrc.includes("offeringStatus === 'offering' && offeringPrice !== null"),
    'the issue-price rung stays gated on a still-open offering',
  );
});

test('projection payload emits realizedPnlGbp as number | null', () => {
  assert.ok(
    projectionSrc.includes('realizedPnlGbp: toNumber(row.realized_pnl_gbp)'),
    'rowToProjection must emit realizedPnlGbp from realized_pnl_gbp',
  );
  assert.ok(
    projectionSrc.includes('realizedPnlGbp: number | null'),
    'the contract is number | null — null when unknown, never fabricated',
  );
});

// ── Finding D — pendingGbp is an unbounded SUM, not the capped-page sum ───

test('wallet balances: pendingGbp comes from a SQL SUM over the full pending set', () => {
  assert.ok(
    balancesSection.includes('COALESCE(SUM(o.subtotal_gbp), 0)::text AS pending_gbp'),
    'pending total must be a SQL SUM over all pending orders',
  );
  assert.ok(
    balancesSection.includes('Number(pendingAggregate.rows[0]?.pending_gbp'),
    'pendingGbp must read the aggregate, not the page rows',
  );
  assert.ok(
    !balancesSection.includes('pendingOrders.rows.reduce'),
    'pendingGbp must no longer reduce over the LIMIT 50 breakdown rows',
  );
});

test('wallet balances: the aggregate repeats the exact pending predicate, unbounded', () => {
  const aggregate = balancesSection.slice(
    balancesSection.indexOf('const pendingAggregate'),
    balancesSection.indexOf('const pendingGbp'),
  );
  assert.ok(aggregate.includes("o.status IN ('paid', 'shipped', 'delivered')"));
  assert.ok(aggregate.includes('o.escrow_released_at IS NULL'));
  assert.ok(
    aggregate.includes('NOT EXISTS')
      && aggregate.includes("le.line_type = 'seller_payable_release'"),
    'the SUM must keep the seller_payable_release exclusion',
  );
  assert.ok(
    !aggregate.includes('LIMIT'),
    'the pending aggregate must be unbounded — LIMIT belongs to the breakdown only',
  );
  // The breakdown keeps its 50-row page cap and the client can now see
  // the true total beside it.
  assert.ok(balancesSection.includes('LIMIT 50'));
  assert.ok(
    balancesSection.includes('COUNT(*)::int AS pending_count')
      && balancesSection.includes('pendingOrderCount,'),
    'the true pending count ships so the client can render "50 of N"',
  );
});

// ── Finding H — held money states why it is held, judged by the database clock ──
//
// The client used to answer this itself: it read orderStatus, compared
// releaseScheduledAt against Date.now(), and called a negative number of days
// "Releasing soon". Two of its branches keyed on `disputed` and `under_review`,
// neither of which `orders_status_check` admits (migration 313: created, paid,
// shipped, delivered, completed, cancelled, refunded, refunding, delivery_failed,
// returned), and `delivery_failed` — the one held-money status in that list that
// the read was already excluding — was invisible to the seller. PostgreSQL
// date/time functions return the start-of-transaction value (PG 18 §9.9.5: NOW()
// is transaction_timestamp()), so both facts have to be projected inside the same
// statement that lists the money, or a row could age between the listing and the
// judgement. Depop states its holds the same way: isOnHold plus onHoldReason on
// the money object, a reason only when something says the money is on hold,
// z1l.UNKNOWN when nothing matches (com/depop/dz5.java:30-64).
//
// The judgement is now defined once, in src/lib/escrowRelease.ts, because the
// buyer's order detail needs the same two facts: the seller's balances read, the
// buyer's order read and the escrow release sweep all call the same two
// functions. So the assertions below are no longer "index.ts contains this CASE":
// they generate the SQL from the definitions and pin every site to the call.
// A second copy of the rule is now a test failure rather than a review finding.

const {
  escrowReleaseStateSql,
  escrowReleaseWindowClosedSql,
} = await import('../lib/escrowRelease.js');

test('the escrow-release judgement is defined once, in lib/escrowRelease.ts', () => {
  const sql = escrowReleaseStateSql({ orderAlias: 'o' });
  for (const rung of [
    "WHEN o.status IN ('paid', 'shipped') THEN 'awaiting_delivery'",
    "WHEN o.status = 'delivery_failed' THEN 'delivery_exception'",
    "WHEN o.delivered_at IS NULL THEN 'unknown'",
    "WHEN o.escrow_release_scheduled_at IS NULL THEN 'release_not_scheduled'",
    "WHEN o.escrow_release_scheduled_at > NOW() THEN 'protection_window'",
    "ELSE 'release_due'",
  ]) {
    assert.ok(sql.includes(rung), `the judgement must state ${rung}`);
  }

  // Rung order is the semantics: a row is classified by the first thing that is
  // true about it, so the status rungs precede the schedule rungs, and the
  // unexplainable rung precedes the ones that assume a schedule exists.
  const order = [
    "THEN 'awaiting_delivery'",
    "THEN 'delivery_exception'",
    "THEN 'unknown'",
    "THEN 'release_not_scheduled'",
    "THEN 'protection_window'",
    "ELSE 'release_due'",
  ].map((rung) => sql.indexOf(rung));
  assert.ok(
    order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])),
    `hold rungs must be evaluated in order, found at ${JSON.stringify(order)}`,
  );
  assert.ok(
    sql.startsWith('CASE') && sql.endsWith('END'),
    'the judgement is one closed CASE, not a fragment a caller has to complete',
  );

  assert.equal(
    escrowReleaseWindowClosedSql({ orderAlias: 'o' }),
    '(o.escrow_release_scheduled_at IS NOT NULL '
      + 'AND o.escrow_release_scheduled_at <= NOW())::boolean',
    'the window test is a stated boolean, cast in SQL, on the reading statement\'s clock',
  );
  assert.ok(
    escrowReleaseStateSql().includes('orders.escrow_release_scheduled_at > NOW()'),
    'the default alias is the table itself, so a site cannot silently target another relation',
  );
});

test('wallet balances: the read composes that judgement, and no site keeps a private copy', () => {
  assert.ok(
    balancesSection.includes("${escrowReleaseStateSql({ orderAlias: 'o' })} AS hold_reason"),
    'the reason must be projected in the listing statement, not computed after it',
  );
  assert.ok(
    balancesSection.includes("${escrowReleaseWindowClosedSql({ orderAlias: 'o' })} AS release_window_closed"),
    'the window flag must be projected in the same statement that lists the money',
  );

  // The sweep that actually pays the seller out composes the same definition, so
  // the agreement between what a surface says and what the worker does is
  // structural rather than a coincidence of two hand-written predicates.
  assert.ok(
    index.includes(
      "WHERE escrow_released_at IS NULL AND status = 'delivered' "
        + "AND ${escrowReleaseWindowClosedSql({ orderAlias: 'orders' })}",
    ),
    'the escrow release sweep must act on the same window the reads describe',
  );
  const privateCopies = (index.match(/escrow_release_scheduled_at <= NOW\(\)/g) ?? []).length;
  assert.equal(
    privateCopies,
    0,
    'no window predicate may be written out again in index.ts — the definition lives in lib/escrowRelease.ts',
  );

  // And the read makes no time judgement in JavaScript at all.
  assert.ok(!balancesSection.includes('Date.now()'), 'no wall clock in this read');
  assert.ok(!balancesSection.includes('new Date('), 'no date arithmetic in this read');
});

test('wallet balances: both facts reach the client per row, and the totals stay two totals', () => {
  assert.ok(
    balancesSection.includes('holdReason: row.hold_reason'),
    'the stated reason must reach the client unchanged',
  );
  assert.ok(
    balancesSection.includes('releaseWindowClosed: row.release_window_closed === true'),
    'the window flag is a server boolean, and absence stays absence',
  );

  // The breakdown admits the orders it used to drop; the pending total keeps the
  // predicate that defines it. Two categories, two totals.
  assert.ok(
    balancesSection.includes("AND o.status IN ('paid', 'shipped', 'delivered', 'delivery_failed')"),
    'held-by-exception orders must appear in the breakdown at all',
  );
  assert.ok(
    balancesSection.includes("o.status IN ('paid', 'shipped', 'delivered')"),
    'pendingGbp keeps its own predicate — the widened list belongs to the breakdown only',
  );

  const exception = balancesSection.slice(
    balancesSection.indexOf('const exceptionAggregate'),
    balancesSection.indexOf('const exceptionHeldGbp'),
  );
  assert.ok(exception.length > 200, 'the exception aggregate must be locatable');
  assert.ok(exception.includes("o.status = 'delivery_failed'"));
  assert.ok(exception.includes('o.escrow_released_at IS NULL'));
  assert.ok(
    exception.includes('NOT EXISTS')
      && exception.includes("le.line_type = 'seller_payable_release'")
      && exception.includes("direction = 'credit'"),
    'the exception total carries the same release exclusion, so no order counts in both totals',
  );
  assert.ok(
    !exception.includes('LIMIT'),
    'the exception aggregate is a total over the set, not a sum of the page',
  );
  assert.ok(
    balancesSection.includes('exception_held_gbp')
      && balancesSection.includes('exceptionHeldGbp: roundTo(exceptionHeldGbp, 2)'),
    'the held-by-exception figure is stated as its own balance, which the client must not add to pending',
  );
  assert.ok(
    balancesSection.includes('COUNT(*)::int AS exception_count')
      && balancesSection.includes('exceptionHeldCount,'),
    'its count ships beside the capped breakdown, as the pending count already does',
  );
});

// ── Finding E — wallet ledger keyset pagination ───────────────────────────

test('wallet ledger: keyset cursor bound on the BIGSERIAL id', () => {
  assert.ok(
    ledgerSection.includes('cursor: z.string().regex(/^\\d+$/).optional()'),
    'the ledger must accept an opaque numeric cursor',
  );
  // The query carries the wl alias since the withdrawals LEFT JOIN (G1
  // settlement projection) — the keyset contract is unchanged: a strict
  // id < cursor bound on the BIGSERIAL id, no offset.
  assert.ok(
    ledgerSection.includes('AND ($4::bigint IS NULL OR wl.id < $4::bigint)'),
    'the ledger must bound id < cursor — a strict keyset, no offset',
  );
  assert.ok(
    ledgerSection.includes('ORDER BY wl.id DESC'),
    'descending id order must hold for the keyset bound to work',
  );
  assert.ok(
    ledgerSection.includes('[wallet.id, asset, limit + 1, cursor ?? null]'),
    'fetch limit + 1 row as the hasMore probe',
  );
});

test('wallet ledger: emits hasMore + opaque nextCursor', () => {
  assert.ok(ledgerSection.includes('const hasMore = result.rows.length > limit'));
  assert.ok(
    ledgerSection.includes('String(lastRow.id)'),
    'nextCursor carries the last row id as an opaque string',
  );
  assert.ok(
    ledgerSection.includes('nextCursor,') || ledgerSection.includes('nextCursor:'),
    'the response must emit nextCursor',
  );
  assert.ok(
    ledgerSection.includes('hasMore,') || ledgerSection.includes('hasMore:'),
    'the response must emit hasMore',
  );
  assert.ok(
    ledgerSection.includes('hasMore && lastRow ? String(lastRow.id) : null'),
    'nextCursor is null when the ledger is exhausted',
  );
});

// ── Finding F — payout-requests pagination ────────────────────────────────

test('payout-requests: cursorTs/cursorId keyset pair, bounded page', () => {
  assert.ok(
    payoutListSection.includes('cursorTs: z.string().datetime().optional()')
      && payoutListSection.includes('cursorId: z.string().min(1).optional()'),
    'must accept the cursorTs/cursorId pair like market-history',
  );
  assert.ok(
    payoutListSection.includes('cursorTs and cursorId must be provided together'),
    'a half-cursor must 400, same as market-history',
  );
  assert.ok(
    payoutListSection.includes(
      'AND ($3::timestamptz IS NULL OR (created_at, id) < ($3::timestamptz, $4::text))',
    ),
    'the list must keyset on the (created_at, id) tuple — id is TEXT, not monotonic',
  );
  assert.ok(
    payoutListSection.includes('ORDER BY created_at DESC, id DESC'),
    'id tiebreaker keeps the keyset deterministic',
  );
  assert.ok(
    payoutListSection.includes('const fetchLimit = limit + 1')
      && payoutListSection.includes('LIMIT $2'),
    'limit+1 probe keeps the page bounded (max 200)',
  );
  assert.ok(
    payoutListSection.includes('hasMore,') && payoutListSection.includes('nextCursor,'),
    'the response must emit hasMore + nextCursor',
  );
});

// ── Finding G — buy-1ze checks the pocket it debits ───────────────────────

test('buy-1ze: sufficiency reads the debited fiat pocket, not the legacy mirror', () => {
  assert.ok(
    index.includes('computeSpendableFiatMinor,'),
    'computeSpendableFiatMinor must be imported from walletMoneyPath',
  );
  assert.ok(
    buyOnezeSection.includes('computeSpendableFiatMinor(client, {')
      && buyOnezeSection.includes('currency: fiatCurrency'),
    'the check must read the same currency pocket applyWalletLedgerDelta debits',
  );
  assert.ok(
    !buyOnezeSection.includes('wallet.fiat_balance_minor'),
    'the legacy single-currency mirror must not feed the sufficiency check — ' +
      'it is the wrong account/units for foreign-currency buys',
  );
  assert.ok(
    buyOnezeSection.includes('fiatFunds.spendableMinor'),
    'the insufficient-funds decision runs on the pocket spendable balance',
  );
});
