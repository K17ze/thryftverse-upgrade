import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';

/**
 * The bid, Buy Now and co-own-order by-key lookups answered 404
 * 'safe_to_retry' whenever no committed row was visible — the same defect
 * class the payout lookup carried before 60e5096e ("absence is never
 * proof"). All three POSTs write their claim/commit record inside a
 * transaction AHEAD of a FOR UPDATE lock that a concurrent writer can
 * hold past the client's request timeout:
 *
 *   - POST /auctions/:auctionId/bids — claims bid:<key> then locks the
 *     auction row (FOR UPDATE OF a); a concurrent bid, Buy Now or
 *     settlement can hold that lock through the client's timeout, and the
 *     bid row is invisible until commit.
 *   - POST /auctions/:auctionId/buy-now — claims buy_now:<key> then locks
 *     the auction row; an invisible claim is a still-running purchase,
 *     not an absent one.
 *   - POST /co-own/assets/:assetId/orders — inserts its pending command
 *     row and the order in ONE transaction, command ahead of the asset
 *     FOR UPDATE lock; a still-committing order is invisible to the
 *     lookup and can still land.
 *
 * A 404 mid-stall told each client "nothing was created" and its sheet
 * cleared the idempotency key — a retry under a freshly minted key could
 * commit a second bid / second purchase / second order beside the first
 * (the (bidder|user|asset, key) dedupe cannot help a different key).
 *
 * The seller launch lookup (GET /users/me/auctions/lookup-by-key) joined
 * this family as the 90de5316b residual: POST /auctions inserts its keyed
 * row and pauses the listing in one transaction that takes the listing
 * FOR UPDATE first, so a stalled launch is invisible AND can still commit.
 *
 * These assertions pin the repaired contract — the payout lookup grammar
 * (payoutRecoveryLookup.test.ts): an invisible row is 'processing'; the
 * routes never answer a safe-retry claim from a plain SELECT. The
 * behavioral locks fail against the old sources (404 + safe_to_retry).
 */

const auctionsSource = readFileSync(
  fileURLToPath(new URL('../routes/auctions.ts', import.meta.url)),
  'utf8',
);
const coOwnSource = readFileSync(
  fileURLToPath(new URL('../routes/coOwn.ts', import.meta.url)),
  'utf8',
);

function sectionBetween(source: string, startSignature: string, endSignature: string, label: string): string {
  const start = source.indexOf(startSignature);
  assert.ok(start >= 0, `the ${label} route must exist`);
  const end = source.indexOf(endSignature, start);
  assert.ok(end > start, `the ${label} route must be followed by the ${endSignature} route`);
  return source.slice(start, end);
}

const BID_LOOKUP_SIGNATURE = "app.get('/users/me/auction-bids/lookup-by-key/:idempotencyKey'";
// The bid section ends at the launch route's own comment block. The launch
// lookup was the residual this family flagged in 90de5316b — it is pinned
// below, between its comment block and the Buy Now lookup.
const LAUNCH_COMMENT_SIGNATURE = '// ── Unknown-outcome reconciliation for auction launches';
const LAUNCH_LOOKUP_SIGNATURE = "app.get('/users/me/auctions/lookup-by-key/:idempotencyKey'";
const BUY_NOW_LOOKUP_SIGNATURE = "app.get('/users/me/auction-purchases/lookup-by-key/:idempotencyKey'";
const CANCEL_SIGNATURE = "app.post('/auctions/:auctionId/cancel'";
const CO_OWN_ORDER_LOOKUP_SIGNATURE = "app.get('/co-own/assets/:assetId/orders/lookup-by-key/:idempotencyKey'";
const CO_OWN_CANCEL_SIGNATURE = "app.post('/co-own/assets/:assetId/orders/:orderId/cancel'";

test('the auction bid lookup reports an invisible bid as processing, never a safe retry', () => {
  const section = sectionBetween(auctionsSource, BID_LOOKUP_SIGNATURE, LAUNCH_COMMENT_SIGNATURE, 'bid by-key lookup');
  assert.match(
    section,
    /status: 'processing' as const/,
    'a missing bid row must keep the caller polling with its key',
  );
  assert.ok(
    !/reply\.code\(404\)/.test(section),
    'a 404 mid-stall tells the client its key is spent while the bid transaction may still commit',
  );
  assert.ok(
    !/'safe_to_retry'/.test(section),
    'absence of the bid row is never proof that no bid was placed',
  );
});

test('the auction launch lookup reports an invisible lot as processing, never a safe retry', () => {
  // The 90de5316b residual: POST /auctions inserts its keyed row (and the
  // listing pause) in a transaction that takes the listing FOR UPDATE first,
  // so a stalled launch is invisible AND can still commit — the old 404
  // answered mid-stall while the lot could still be created.
  const section = sectionBetween(auctionsSource, LAUNCH_COMMENT_SIGNATURE, BUY_NOW_LOOKUP_SIGNATURE, 'launch by-key lookup');
  assert.match(
    section,
    /status: 'processing' as const/,
    'a missing lot row must keep the caller polling with its key',
  );
  assert.ok(
    !/reply\.code\(404\)/.test(section),
    'a 404 mid-stall tells the seller the launch did not happen while the launch transaction may still commit',
  );
  assert.ok(
    !/'safe_to_retry'/.test(section),
    'absence of the lot row is never proof that no lot was created',
  );
});

test('the Buy Now lookup reports an invisible purchase as processing, never a safe retry', () => {
  const section = sectionBetween(auctionsSource, BUY_NOW_LOOKUP_SIGNATURE, CANCEL_SIGNATURE, 'Buy Now by-key lookup');
  assert.match(
    section,
    /status: 'processing' as const/,
    'a missing claim row must keep the caller polling with its key',
  );
  assert.ok(
    !/reply\.code\(404\)/.test(section),
    'a 404 mid-stall tells the buyer nothing was bought while the purchase transaction may still commit',
  );
  assert.ok(
    !/'safe_to_retry'/.test(section),
    'absence of the buy_now claim row is never proof that nothing was bought',
  );
});

test('the co-own order lookup reports an invisible order as processing, never a safe retry', () => {
  const section = sectionBetween(coOwnSource, CO_OWN_ORDER_LOOKUP_SIGNATURE, CO_OWN_CANCEL_SIGNATURE, 'co-own order by-key lookup');
  assert.match(
    section,
    /status: 'processing'/,
    'a missing order/command row must keep the caller polling with its key',
  );
  assert.ok(
    !/reply\.code\(404\)/.test(section),
    'a 404 mid-stall tells the client no order exists while the order transaction may still commit',
  );
  assert.ok(
    !/'safe_to_retry'/.test(section),
    'absence of the co-own order rows is never proof that no order was placed',
  );
});

// ── Behavioral locks — the handlers' actual answers ─────────────────
//
// The route modules are imported INSIDE each test, not at module level:
// a top-level await here suspends the file while the tests registered
// after it are still unknown, and `--test-force-exit` (the repo's run
// command) then kills the process before any behavioral lock runs —
// measured at HEAD, where the whole behavioral section was silently
// skipped. Registering every test synchronously keeps the standard
// command honest; the env default still lands before the first import
// because module-level statements run before any test callback.

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';

type RouteHandler = (request: any, reply: any) => Promise<any>;

function reply() {
  return {
    statusCode: 200,
    code(code: number) {
      this.statusCode = code;
      return this;
    },
  };
}

function emptyDb() {
  return {
    async query() {
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Pool;
}

test('an invisible auction bid answers 200 processing, not 404 safe_to_retry', async () => {
  const { registerAuctionLifecycleRoutes } = await import('../routes/auctions.js');
  const handlers = new Map<string, RouteHandler>();
  const app = {
    get(path: string, handler: RouteHandler) { handlers.set(`GET ${path}`, handler); },
    post(path: string, _opts: unknown, handler?: RouteHandler) {
      handlers.set(`POST ${path}`, (handler ?? _opts) as RouteHandler);
    },
    patch() {}, put() {}, delete() {},
    log: { error() {}, warn() {} },
  } as unknown as FastifyInstance;
  registerAuctionLifecycleRoutes({
    app,
    db: emptyDb(),
    queueUserNotification: async () => 'notification_test',
  });

  const lookup = handlers.get('GET /users/me/auction-bids/lookup-by-key/:idempotencyKey');
  assert.ok(lookup, 'the bid by-key lookup route is not registered');

  const response = reply();
  const result = await lookup(
    { authUser: { userId: 'bidder_1' }, params: { idempotencyKey: 'bid-key-1234' } },
    response,
  );

  assert.equal(response.statusCode, 200, 'a mid-stall lookup must not answer 404');
  assert.deepEqual(result, { ok: true, status: 'processing' });
});

test('an invisible auction launch answers 200 processing, not 404 safe_to_retry', async () => {
  const { registerAuctionLifecycleRoutes } = await import('../routes/auctions.js');
  const handlers = new Map<string, RouteHandler>();
  const app = {
    get(path: string, handler: RouteHandler) { handlers.set(`GET ${path}`, handler); },
    post(path: string, _opts: unknown, handler?: RouteHandler) {
      handlers.set(`POST ${path}`, (handler ?? _opts) as RouteHandler);
    },
    patch() {}, put() {}, delete() {},
    log: { error() {}, warn() {} },
  } as unknown as FastifyInstance;
  registerAuctionLifecycleRoutes({
    app,
    db: emptyDb(),
    queueUserNotification: async () => 'notification_test',
  });

  const lookup = handlers.get('GET /users/me/auctions/lookup-by-key/:idempotencyKey');
  assert.ok(lookup, 'the launch by-key lookup route is not registered');

  const response = reply();
  const result = await lookup(
    { authUser: { userId: 'seller_1' }, params: { idempotencyKey: 'launch-key-1234' } },
    response,
  );

  assert.equal(response.statusCode, 200, 'a mid-stall lookup must not answer 404');
  assert.deepEqual(result, { ok: true, status: 'processing' });
});

test('an invisible co-own order answers 200 processing, not 404 safe_to_retry', async () => {
  const { registerCoOwnRoutes } = await import('../routes/coOwn.js');
  const handlers = new Map<string, RouteHandler>();
  const app = {
    get(path: string, handler: RouteHandler) { handlers.set(`GET ${path}`, handler); },
    post(path: string, optionsOrHandler: unknown, handler?: RouteHandler) {
      handlers.set(`POST ${path}`, (handler ?? optionsOrHandler) as RouteHandler);
    },
    patch() {}, put() {}, delete() {},
    log: { error() {}, warn() {} },
  } as unknown as FastifyInstance;
  registerCoOwnRoutes({
    app,
    db: emptyDb(),
    resolveAuthenticatedUserId: () => 'bidder_a',
    ensureUserExists: async () => {},
    createApiError: (code: string, message: string) => Object.assign(new Error(message), { code }),
    getApiError: () => null,
    createRuntimeId: (prefix: string) => `${prefix}_test`,
    toJsonString: (value: unknown) => JSON.stringify(value),
    roundTo: (value: number, decimals: number) => {
      const factor = 10 ** decimals;
      return Math.round(value * factor) / factor;
    },
    parseQueryBoolean: () => false,
    appendComplianceAuditSafe: async () => {},
    queueUserNotification: async () => 'notification_test',
    getOnezeMintBurnHaltState: async () => ({ halted: false }),
    ledgerTablesAvailable: async () => false,
    ensureLedgerAccount: async () => 1,
    appendLedgerEntry: async () => {},
  });

  const lookup = handlers.get('GET /co-own/assets/:assetId/orders/lookup-by-key/:idempotencyKey');
  assert.ok(lookup, 'the co-own order by-key lookup route is not registered');

  const response = reply();
  const result = await lookup(
    { authUser: { userId: 'bidder_a' }, params: { assetId: 'asset_1', idempotencyKey: 'order-key-1234' } },
    response,
  );

  assert.equal(response.statusCode, 200, 'a mid-stall lookup must not answer 404');
  assert.deepEqual(result, { ok: true, status: 'processing' });
});