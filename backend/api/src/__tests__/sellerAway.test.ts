import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { isEffectivelyAway, fetchSellerAwayState } from '../lib/sellerAway.js';
import { registerListingOfferRoutes } from '../routes/listingOffers.js';
import { registerUserRoutes } from '../routes/users.js';
import { registerSellerHubRoutes, returnCaseWindowBoundsDuringAway } from '../routes/sellerHub.js';
import { registerReturnRoutes, RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES, RETURN_REQUEST_REASONS, SELLER_RESPONSE_WINDOW_MS, describeReturnCaseNotice, returnCaseAwaitingPartySql, returnCaseEvidenceAskOpenSql, returnCaseOpenSql, returnCaseOwesBuyerWorkSql } from '../routes/returns.js';

/**
 * Holiday mode is a hard pause — the product tells buyers "listings are
 * paused" on the away seller's profile, so commerce must refuse new
 * purchase intent (409 SELLER_AWAY) rather than queue it silently.
 * These tests pin the effective-away definition (a published return date
 * auto-expires the pause) and the offer-create gate.
 */

type RouteHandler = (request: any, reply: any) => Promise<any>;

function createRouteHarness() {
  const handlers = new Map<string, RouteHandler>();
  const app = {
    post(path: string, handler: RouteHandler) {
      handlers.set(`POST ${path}`, handler);
    },
    get(path: string, handler: RouteHandler) {
      handlers.set(`GET ${path}`, handler);
    },
    patch(path: string, handler: RouteHandler) {
      handlers.set(`PATCH ${path}`, handler);
    },
    put(path: string, handler: RouteHandler) {
      handlers.set(`PUT ${path}`, handler);
    },
    delete(path: string, handler: RouteHandler) {
      handlers.set(`DELETE ${path}`, handler);
    },
    log: { error() {} },
  } as unknown as FastifyInstance;
  return { app, handlers };
}

function createReply() {
  return {
    statusCode: 200,
    code(statusCode: number) {
      this.statusCode = statusCode;
      return this;
    },
  };
}

// ── isEffectivelyAway — the single definition shared by gates + projections ──

test('away state requires holiday_mode on and an unexpired return date', () => {
  const now = new Date('2026-03-01T12:00:00Z');
  // Flag off — never away, even with a future return date.
  assert.equal(isEffectivelyAway(false, null, now), false);
  assert.equal(isEffectivelyAway(false, '2026-03-10T00:00:00Z', now), false);
  assert.equal(isEffectivelyAway(null, null, now), false);
  // Flag on, no declared return — open-ended pause.
  assert.equal(isEffectivelyAway(true, null, now), true);
  // Flag on, future return — away until that instant.
  assert.equal(isEffectivelyAway(true, '2026-03-10T00:00:00Z', now), true);
  // Flag on, return date in the past — the pause already ended; a stale
  // flag can never hold the shop closed past the published date.
  assert.equal(isEffectivelyAway(true, '2026-02-20T00:00:00Z', now), false);
  assert.equal(
    isEffectivelyAway(true, new Date('2026-02-20T00:00:00Z'), now),
    false,
  );
});

// ── POST /listings/:listingId/offers — SELLER_AWAY gate ──

function buildOfferClient(usersRow: Record<string, unknown> | null) {
  const statements: string[] = [];
  const client = {
    async query(sql: string) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push(normalized);
      if (normalized.startsWith('SELECT id, seller_id, price_gbp::text, status, min_offer_pct, accepts_offers FROM listings')) {
        return {
          rowCount: 1,
          rows: [{
            id: 'listing_1',
            seller_id: 'seller_1',
            price_gbp: '100.00',
            status: 'active',
            min_offer_pct: 20,
            accepts_offers: true,
          }],
        };
      }
      if (normalized.startsWith('SELECT holiday_mode, holiday_mode_until::text, away_message FROM users')) {
        return usersRow
          ? { rowCount: 1, rows: [usersRow] }
          : { rowCount: 0, rows: [] };
      }
      if (normalized.startsWith('INSERT INTO domain_outbox')) {
        return { rowCount: 1, rows: [{ id: 'evt_1' }] };
      }
      if (normalized.startsWith('INSERT INTO listing_offers')) {
        return {
          rowCount: 1,
          rows: [{
            id: 'offer_1',
            listing_id: 'listing_1',
            buyer_id: 'buyer_1',
            seller_id: 'seller_1',
            offer_price_gbp: '80.00',
            original_price_gbp: '100.00',
            counter_round: 0,
            status: 'pending',
            expires_at: new Date(Date.now() + 3_600_000).toISOString(),
            accepted_at: null,
            declined_at: null,
            expired_at: null,
            cancelled_at: null,
            conversation_id: null,
            parent_offer_id: null,
            metadata: {},
            offered_by_user_id: 'buyer_1',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }],
        };
      }
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  const db = { async connect() { return client; } } as unknown as Pool;
  return { db, statements };
}

test('offer creation is rejected with SELLER_AWAY while the seller is away', async () => {
  const { app, handlers } = createRouteHarness();
  const awayUntil = new Date(Date.now() + 48 * 3_600_000).toISOString();
  const { db, statements } = buildOfferClient({
    holiday_mode: true,
    holiday_mode_until: awayUntil,
    away_message: 'Back Monday',
  });

  registerListingOfferRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'buyer_1',
    calculatePlatformChargeGbp: () => 0,
    authorizeInternalServiceRequest: () => true,
    enqueueOutboxDrain: async () => {},
  });

  const handler = handlers.get('POST /listings/:listingId/offers');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler(
    {
      params: { listingId: 'listing_1' },
      body: { offerPriceGbp: 80 },
    },
    reply,
  );

  assert.equal(reply.statusCode, 409);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'SELLER_AWAY');
  assert.equal(result.sellerAwayUntil, new Date(awayUntil).toISOString());
  assert.equal(result.awayMessage, 'Back Monday');
  // Rolled back before any offer write — nothing was queued for a seller
  // who is not watching.
  assert.equal(statements.at(-1), 'ROLLBACK');
  assert.equal(statements.some((sql) => sql.startsWith('INSERT INTO listing_offers')), false);
});

test('offer creation proceeds when the seller away flag is off', async () => {
  const { app, handlers } = createRouteHarness();
  const { db, statements } = buildOfferClient({
    holiday_mode: false,
    holiday_mode_until: null,
    away_message: null,
  });

  registerListingOfferRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'buyer_1',
    calculatePlatformChargeGbp: () => 0,
    authorizeInternalServiceRequest: () => true,
    enqueueOutboxDrain: async () => {},
  });

  const handler = handlers.get('POST /listings/:listingId/offers');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler(
    { params: { listingId: 'listing_1' }, body: { offerPriceGbp: 80 } },
    reply,
  );

  assert.equal(result.ok, true);
  assert.equal(reply.statusCode, 201);
  assert.ok(statements.some((sql) => sql.startsWith('INSERT INTO listing_offers')));
});

test('a published return date in the past ends the away state — offers proceed', async () => {
  const { app, handlers } = createRouteHarness();
  const { db, statements } = buildOfferClient({
    holiday_mode: true,
    holiday_mode_until: new Date(Date.now() - 60_000).toISOString(),
    away_message: 'Back Monday',
  });

  registerListingOfferRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'buyer_1',
    calculatePlatformChargeGbp: () => 0,
    authorizeInternalServiceRequest: () => true,
    enqueueOutboxDrain: async () => {},
  });

  const handler = handlers.get('POST /listings/:listingId/offers');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler(
    { params: { listingId: 'listing_1' }, body: { offerPriceGbp: 80 } },
    reply,
  );

  assert.equal(result.ok, true);
  assert.equal(reply.statusCode, 201);
  assert.ok(statements.some((sql) => sql.startsWith('INSERT INTO listing_offers')));
});

// ── PATCH /users/me/preferences — holidayModeUntil contract ──

function buildPreferencesDb(updateCapture: { sql?: string; params?: unknown[] }) {
  const db = {
    async query(sql: string, params?: unknown[]) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('UPDATE users')) {
        updateCapture.sql = normalized;
        updateCapture.params = params;
        return {
          rowCount: 1,
          rows: [{
            holiday_mode: true,
            private_profile: false,
            holiday_mode_until: '2026-03-10T00:00:00.000Z',
            away_message: 'Back Monday',
          }],
        };
      }
      return { rowCount: 0, rows: [] };
    },
  } as unknown as Pool;
  return db;
}

function registerUserRoutesForPreferences(app: FastifyInstance, db: Pool) {
  registerUserRoutes({
    app,
    db,
    readDb: db,
    resolveAuthenticatedUserId: (request) => request.authUser!.userId,
    ensureUserExists: async () => {},
    toProfilePayload: (row) => row,
    toPublicProfilePayload: (row) => row,
    queueUserNotification: async () => null,
  });
}

test('PATCH preferences stores a future holidayModeUntil and returns it', async () => {
  const { app, handlers } = createRouteHarness();
  const capture: { sql?: string; params?: unknown[] } = {};
  const db = buildPreferencesDb(capture);
  registerUserRoutesForPreferences(app, db);

  const handler = handlers.get('PATCH /users/me/preferences');
  assert.ok(handler);
  const until = new Date(Date.now() + 72 * 3_600_000).toISOString();
  const result = await handler(
    {
      authUser: { userId: 'seller_1' },
      body: { holidayMode: true, holidayModeUntil: until, awayMessage: 'Back Monday' },
    },
    createReply(),
  );

  assert.equal(result.ok, true);
  assert.equal(result.preferences.holidayMode, true);
  assert.equal(result.preferences.holidayModeUntil, '2026-03-10T00:00:00.000Z');
  assert.equal(result.preferences.awayMessage, 'Back Monday');
  assert.ok(capture.sql?.includes('holiday_mode_until'));
  assert.ok(capture.sql?.includes('away_message'));
  // The stored value is the normalised ISO instant, not the raw input.
  // Params are bound as [userId, ...values] so $N resolves to params[N-1].
  const untilParamIdx = capture.sql!.indexOf('holiday_mode_until = $');
  const paramPosition = Number(
    capture.sql!.slice(untilParamIdx).match(/\$(\d+)/)![1],
  );
  assert.equal(capture.params![paramPosition - 1], new Date(until).toISOString());
});

test('PATCH preferences rejects a past holidayModeUntil — a past date can never hold the shop paused', async () => {
  const { app, handlers } = createRouteHarness();
  const capture: { sql?: string; params?: unknown[] } = {};
  const db = buildPreferencesDb(capture);
  registerUserRoutesForPreferences(app, db);

  const handler = handlers.get('PATCH /users/me/preferences');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler(
    {
      authUser: { userId: 'seller_1' },
      body: { holidayMode: true, holidayModeUntil: '2020-01-01T00:00:00Z' },
    },
    reply,
  );

  assert.equal(reply.statusCode, 400);
  assert.equal(result.ok, false);
  assert.equal(capture.sql, undefined);
});

test('PATCH preferences with holidayMode:false clears the stored return date', async () => {
  const { app, handlers } = createRouteHarness();
  const capture: { sql?: string; params?: unknown[] } = {};
  const db = buildPreferencesDb(capture);
  registerUserRoutesForPreferences(app, db);

  const handler = handlers.get('PATCH /users/me/preferences');
  assert.ok(handler);
  const result = await handler(
    { authUser: { userId: 'seller_1' }, body: { holidayMode: false } },
    createReply(),
  );

  assert.equal(result.ok, true);
  assert.ok(capture.sql?.includes('holiday_mode = $2'));
  assert.ok(capture.sql?.includes('holiday_mode_until = $'));
  // The until clause binds NULL — leaving holiday mode always clears the
  // return date so it cannot resurrect a stale away state.
  const untilParamIdx = capture.sql!.indexOf('holiday_mode_until = $');
  const paramPosition = Number(
    capture.sql!.slice(untilParamIdx).match(/\$(\d+)/)![1],
  );
  assert.equal(capture.params![paramPosition - 1], null);
});

// ── POST /orders — SELLER_AWAY gate wiring ──
// The order route is registered inline in the monolithic index.ts, so it
// cannot be route-harnessed like the extracted routers. The gate itself is
// covered by the offer-route tests above (same fetchSellerAwayState call);
// this pins the wiring: the check must run inside the transaction, after
// the listing seller is known, and before the order row is written —
// rolling back so nothing is queued for a seller who is not watching.

test('POST /orders consults the shared away gate before inserting the order', () => {
  const indexPath = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    'index.ts',
  );
  const source = fs.readFileSync(indexPath, 'utf8');
  const handlerStart = source.indexOf("app.post('/orders'");
  assert.ok(handlerStart >= 0, 'POST /orders handler not found');
  // Bound the scan to the orders handler: up to the next top-level route.
  const handlerEnd = source.indexOf("\napp.post('/orders/", handlerStart);
  const handler = source.slice(
    handlerStart,
    handlerEnd > handlerStart ? handlerEnd : source.length,
  );

  const awayGate = handler.indexOf('fetchSellerAwayState(client, listing.seller_id)');
  assert.ok(awayGate >= 0, 'orders handler does not call fetchSellerAwayState');
  const selfPurchaseCheck = handler.indexOf('Buyer cannot purchase their own listing');
  assert.ok(selfPurchaseCheck >= 0 && selfPurchaseCheck < awayGate,
    'away gate must run after the seller id is known (self-purchase check)');
  const orderInsert = handler.indexOf('INSERT INTO orders');
  assert.ok(orderInsert >= 0 && awayGate < orderInsert,
    'away gate must run before the order row is inserted');

  // The rejection is a real rollback + 409 + stable code, not a silent skip.
  const gateBlock = handler.slice(awayGate, awayGate + 1200);
  assert.match(gateBlock, /ROLLBACK/);
  assert.match(gateBlock, /reply\.code\(409\)/);
  assert.match(gateBlock, /code:\s*'SELLER_AWAY'/);
  // The wire payload exposes the real return date for buyer-facing copy.
  assert.match(gateBlock, /sellerAwayUntil/);
});

// ── POST /auctions/:auctionId/buy-now — SELLER_AWAY gate wiring ──
// Buy Now creates an order directly inside the auction transaction — new
// purchase intent identical to POST /orders, so it must consult the same
// gate before the bid/order rows are written. The handler is inline in
// index.ts, so this pins the wiring by source scan (same convention as
// the POST /orders pin above).

test('POST /auctions/:auctionId/buy-now consults the shared away gate before inserting the order', () => {
  const indexPath = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    'index.ts',
  );
  const source = fs.readFileSync(indexPath, 'utf8');
  const handlerStart = source.indexOf("app.post('/auctions/:auctionId/buy-now'");
  assert.ok(handlerStart >= 0, 'buy-now handler not found');
  // Bound the scan to the buy-now handler: up to the next top-level route.
  const handlerEnd = source.indexOf("\napp.get('/auctions/:auctionId'", handlerStart);
  const handler = source.slice(
    handlerStart,
    handlerEnd > handlerStart ? handlerEnd : source.length,
  );

  const awayGate = handler.indexOf('fetchSellerAwayState(client, auction.seller_id)');
  assert.ok(awayGate >= 0, 'buy-now handler does not call fetchSellerAwayState');
  const bidInsert = handler.indexOf('INSERT INTO auction_bids');
  assert.ok(bidInsert >= 0 && awayGate < bidInsert,
    'away gate must run before the buy-now bid row is inserted');
  const orderInsert = handler.indexOf('INSERT INTO orders');
  assert.ok(orderInsert >= 0 && awayGate < orderInsert,
    'away gate must run before the order row is inserted');

  // The rejection is a real rollback + 409 + stable code, not a silent skip.
  const gateBlock = handler.slice(awayGate, awayGate + 1200);
  assert.match(gateBlock, /ROLLBACK/);
  assert.match(gateBlock, /reply\.code\(409\)/);
  assert.match(gateBlock, /code:\s*'SELLER_AWAY'/);
  assert.match(gateBlock, /sellerAwayUntil/);
  assert.match(gateBlock, /awayMessage/);
});

// ── POST /auctions/:auctionId/bids — SELLER_AWAY gate wiring ──
// A bid is a binding commitment to purchase — new purchase intent that can
// bind an away seller to fulfil once the lot is won. Same gate, same
// source-scan pinning.

test('POST /auctions/:auctionId/bids consults the shared away gate before inserting the bid', () => {
  const indexPath = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    'index.ts',
  );
  const source = fs.readFileSync(indexPath, 'utf8');
  const handlerStart = source.indexOf("app.post('/auctions/:auctionId/bids'");
  assert.ok(handlerStart >= 0, 'bids handler not found');
  // Bound the scan to the bids handler: up to the next top-level route.
  const handlerEnd = source.indexOf("\napp.post('/auctions/:auctionId/buy-now'", handlerStart);
  const handler = source.slice(
    handlerStart,
    handlerEnd > handlerStart ? handlerEnd : source.length,
  );

  const awayGate = handler.indexOf('fetchSellerAwayState(client, auction.seller_id)');
  assert.ok(awayGate >= 0, 'bids handler does not call fetchSellerAwayState');
  const bidInsert = handler.indexOf('INSERT INTO auction_bids');
  assert.ok(bidInsert >= 0 && awayGate < bidInsert,
    'away gate must run before the bid row is inserted');

  const gateBlock = handler.slice(awayGate, awayGate + 1200);
  assert.match(gateBlock, /ROLLBACK/);
  assert.match(gateBlock, /reply\.code\(409\)/);
  assert.match(gateBlock, /code:\s*'SELLER_AWAY'/);
  assert.match(gateBlock, /sellerAwayUntil/);
  assert.match(gateBlock, /awayMessage/);
});

// ── GET /seller-hub/overview — dispatch deadline shift ──
// An order paid inside the away window (holiday_mode_since <= paid_at <=
// holiday_mode_until) is due return-date + ship_within_days. An order paid
// before the seller left keeps paid_at + ship_within_days — going away
// does not excuse orders already sold. A NULL since (pre-migration 293
// rows) counts as "away since before the payment". The dueAt math runs in
// JS; the overdue count runs in SQL. Both are pinned here.

function buildSellerHubReadDb(opts: {
  shipWithinDays: number | null;
  holidayModeUntil: string | null;
  holidayModeSince?: string | null;
  /** holiday_mode as stored on the user row. Unset means the shop is not paused. */
  holidayMode?: boolean;
  oldestPaid: string | null;
  /** Open return cases for this seller, oldest-stalled first. */
  returnCases?: Array<{
    id: string;
    orderId: string;
    status: string;
    updatedAt: string;
    orderTotalGbp: string;
    createdAt?: string;
    listingId?: string;
    title?: string;
    imageUrl?: string | null;
    /** What the buyer asked for. Null means they asked for the paid total. */
    requestedAmountGbp?: string | null;
    /**
     * What the seller offered and its figure. Both null until a remedy is recorded;
     * a replacement or a repair carries no figure. These are what the hub's rows
     * and its money-at-stake aggregate price a answered claim on, so a fixture that
     * left them out could not show the agreed figure being ignored.
     */
    proposedRemedy?: string | null;
    remedyAmountGbp?: string | null;
    /**
     * What this case records about the parcel that carries the item back. The hub's
     * list read selects these columns because its queue holds the states a seller
     * acts on a delivery in, so a fixture that left them out could not show the
     * tracking reaching the row that asks about that delivery.
     */
    returnCarrier?: string | null;
    returnTrackingNumber?: string | null;
    returnLabelUrl?: string | null;
    /**
     * Whether the read says a request for more evidence stands on this case unanswered. The hub
     * computes it with the shared predicate rather than receiving it as a column, so a fixture that
     * left it out could not show the seller's queue describing a paused case as a case quietly
     * awaiting a decision.
     */
    evidenceRequested?: boolean;
  }>;
  /** Tables this fixture reports as absent, so a source reads as unavailable. */
  unavailableTables?: string[];
  /** Override the SQL money-at-stake aggregate when a buyer asked for a partial amount. */
  returnCaseAtStakeGbp?: string;
}) {
  const statements: string[] = [];
  const statementParams: unknown[][] = [];
  const readDb = {
    async query(sql: string, params?: unknown[]) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push(normalized);
      statementParams.push(params ?? []);
      if (normalized.includes('information_schema.tables')) {
        const probed = String((params ?? [])[0] ?? '');
        if ((opts.unavailableTables ?? []).includes(probed)) {
          return { rowCount: 1, rows: [{ exists: false }] };
        }
        return { rowCount: 1, rows: [{ exists: true }] };
      }
      // Trust + away-window read (users LEFT JOIN seller_trust).
      if (normalized.startsWith('SELECT st.ship_within_days, u.holiday_mode_until')) {
        return {
          rowCount: 1,
          rows: [{
            ship_within_days: opts.shipWithinDays,
            holiday_mode: opts.holidayMode ?? null,
             holiday_mode_until: opts.holidayModeUntil,
            holiday_mode_since: opts.holidayModeSince ?? null,
          }],
        };
      }
      // Ship-orders aggregate (orders o LEFT JOIN users u LEFT JOIN seller_trust st).
      if (normalized.startsWith('SELECT COUNT(*) AS count, MIN(o.paid_at)::text AS oldest_paid')) {
        return {
          rowCount: 1,
          rows: [{
            count: '1',
            oldest_paid: opts.oldestPaid,
            overdue_count: '0',
          }],
        };
      }
      // Inventory aggregate.
      if (normalized.startsWith('SELECT COUNT(*) FILTER (WHERE status = ')) {
        return {
          rowCount: 1,
          rows: [{ active: '1', drafts: '0', paused: '0', sold: '0', active_value: '100' }],
        };
      }
      // Open return cases: the count/money aggregate, then the stalled rows the
      // hub hands to the returns module's own response-window function. The
      // status filter is applied from the parameters the hub itself passed, so a
      // status the hub does not treat as "waiting on the seller" never reaches
      // the fixture — the shared definition is what is under test.
      if (normalized.includes('FROM return_cases rc')) {
        const waiting = new Set((params ?? []).slice(1).map(String));
        const cases = (opts.returnCases ?? []).filter((c) => waiting.has(c.status));
        if (normalized.startsWith('SELECT COUNT(*) AS count, COALESCE(SUM(')) {
        // The hub hands SQL a date range derived from the returns module's
        // response window (routes/sellerHub.ts returnCaseWindowBoundsDuringAway).
        // Evaluating that range here — rather than returning a fixed number — is
        // what tests the derivation: which cases the hub counts as having passed
        // the seller during a declared absence is decided by the bounds it sent.
        const range = (params ?? []).slice(1).map(String).filter((v) => /^\d{4}-\d{2}-\d{2}T/.test(v));
        const fromIso = range[0];
        const toIso = range[1];
        const closedWhileAway = normalized.includes('closed_while_away') && fromIso && toIso
          ? cases.filter((c) => {
              const entered = Date.parse(c.updatedAt);
              return entered >= Date.parse(fromIso) && entered <= Date.parse(toIso);
            }).length
          : null;
          return {
            rowCount: 1,
            rows: [{
              count: String(cases.length),
              // What the money-at-stake aggregate is worth follows the same rule the
              // hub's SQL states: an agreed or offered figure first, then what the
              // buyer asked for, then the paid total. A fixture that always summed
              // order totals would hide a claim that has already been answered.
              at_stake: opts.returnCaseAtStakeGbp
                ?? String(cases.reduce(
                  (sum, c) => sum + Number(c.remedyAmountGbp ?? c.requestedAmountGbp ?? c.orderTotalGbp),
                  0,
                )),
              closed_while_away: closedWhileAway === null ? undefined : String(closedWhileAway),
            }],
          };
        }
        return {
          rowCount: cases.length,
          rows: cases.map((c) => ({
            id: c.id,
            order_id: c.orderId,
            status: c.status,
            updated_at: c.updatedAt,
            created_at: c.createdAt ?? c.updatedAt,
            listing_id: c.listingId ?? `listing_${c.id}`,
            title: c.title ?? `Item ${c.id}`,
            image_url: c.imageUrl ?? null,
            total_gbp: c.orderTotalGbp,
            requested_amount_gbp: c.requestedAmountGbp ?? null,
            proposed_remedy: c.proposedRemedy ?? null,
            remedy_amount_gbp: c.remedyAmountGbp ?? null,
            return_carrier: c.returnCarrier ?? null,
            return_tracking_number: c.returnTrackingNumber ?? null,
            return_label_url: c.returnLabelUrl ?? null,
            evidence_ask_open: c.evidenceRequested === true,
          })),
        };
      }
      return { rowCount: 0, rows: [] };
    },
  } as unknown as Pool;
  return { readDb, statements, statementParams };
}

async function fetchSellerHubOverview(readDb: Pool) {
  const { app, handlers } = createRouteHarness();
  registerSellerHubRoutes({ app, readDb, db: readDb });
  const handler = handlers.get('GET /seller-hub/overview');
  assert.ok(handler);
  const result = await handler(
    { authUser: { userId: 'seller_1' }, log: { error() {}, warn() {} } },
    createReply(),
  );
  return result.overview as {
    tasks: Array<{
      type: string;
      dueAt: string | null;
      priority: string;
      count: number;
      consequence: { kind: string; amountGbp?: number } | null;
      actionRoute: string;
      actionParams?: Record<string, unknown>;
    }>;
    away: {
      active: boolean;
      until: string | null;
      message: string | null;
      returnWindowsClosedWhileAway: number | null;
    } | null;
    returnCases: Array<{
      returnCaseId: string;
      orderId: string;
      listingId: string;
      title: string;
      imageUrl: string | null;
      status: string;
      requestedAmountGbp: number | null;
      proposedRemedy: string | null;
      remedyAmountGbp: number | null;
      orderTotalGbp: number;
      openedAt: string;
      stepInEligibleAt: string | null;
      returnCarrier: string | null;
      returnTrackingNumber: string | null;
      returnLabelUrl: string | null;
      evidenceRequested: boolean;
    }> | null;
  };
}

test('seller hub shifts the dispatch deadline to the seller return date when it is later', async () => {
  const paidAt = '2026-02-20T10:00:00.000Z';
  const until = '2026-03-05T10:00:00.000Z';
  const { readDb, statements } = buildSellerHubReadDb({
    shipWithinDays: 3,
    holidayModeUntil: until,
    oldestPaid: paidAt,
  });

  const overview = await fetchSellerHubOverview(readDb);
  const shipTask = overview.tasks.find((task) => task.type === 'ship_order');
  assert.ok(shipTask, 'ship_order task expected for a paid unshipped order');
  // NULL since = away before the payment — until + 3d wins because the
  // away seller cannot ship before returning.
  assert.equal(shipTask!.dueAt, '2026-03-08T10:00:00.000Z');
  // The SQL overdue count uses the same shifted deadline — pinned so the
  // count and dueAt can never disagree. The shift is gated on the away
  // window: paid_at <= until AND (since IS NULL OR paid_at >= since).
  const ordersAggregate = statements.find((sql) => sql.includes('AS overdue_count'));
  assert.ok(ordersAggregate);
  assert.match(ordersAggregate!, /holiday_mode_until/);
  assert.match(ordersAggregate!, /holiday_mode_since/);
  assert.match(ordersAggregate!, /o\.paid_at <= u\.holiday_mode_until/);
});

test('seller hub keeps paid_at + handling for an order paid before the seller went away', async () => {
  // Seller left on 2026-03-01, back 2026-03-05 — but this order was paid
  // on 2026-02-20, before the pause began. Its deadline was already
  // running; going away must not move it.
  const { readDb } = buildSellerHubReadDb({
    shipWithinDays: 3,
    holidayModeUntil: '2026-03-05T10:00:00.000Z',
    holidayModeSince: '2026-03-01T10:00:00.000Z',
    oldestPaid: '2026-02-20T10:00:00.000Z',
  });

  const overview = await fetchSellerHubOverview(readDb);
  const shipTask = overview.tasks.find((task) => task.type === 'ship_order');
  assert.ok(shipTask);
  assert.equal(shipTask!.dueAt, '2026-02-23T10:00:00.000Z');
});

test('seller hub shifts the deadline for an order paid inside the away window', async () => {
  // Same window, but the order was paid while the seller was away — the
  // deadline rebases to return-date + handling.
  const { readDb } = buildSellerHubReadDb({
    shipWithinDays: 3,
    holidayModeUntil: '2026-03-05T10:00:00.000Z',
    holidayModeSince: '2026-03-01T10:00:00.000Z',
    oldestPaid: '2026-03-03T10:00:00.000Z',
  });

  const overview = await fetchSellerHubOverview(readDb);
  const shipTask = overview.tasks.find((task) => task.type === 'ship_order');
  assert.ok(shipTask);
  assert.equal(shipTask!.dueAt, '2026-03-08T10:00:00.000Z');
});

test('seller hub keeps paid_at + handling when the return date is earlier or absent', async () => {
  const paidAt = '2026-03-20T10:00:00.000Z';
  // Case A: return date already passed relative to payment — paid_at wins.
  const earlier = buildSellerHubReadDb({
    shipWithinDays: 3,
    holidayModeUntil: '2026-03-01T10:00:00.000Z',
    oldestPaid: paidAt,
  });
  const overviewA = await fetchSellerHubOverview(earlier.readDb);
  const shipTaskA = overviewA.tasks.find((task) => task.type === 'ship_order');
  assert.ok(shipTaskA);
  assert.equal(shipTaskA!.dueAt, '2026-03-23T10:00:00.000Z');

  // Case B: no declared return date — no fabricated extension.
  const none = buildSellerHubReadDb({
    shipWithinDays: 2,
    holidayModeUntil: null,
    oldestPaid: paidAt,
  });
  const overviewB = await fetchSellerHubOverview(none.readDb);
  const shipTaskB = overviewB.tasks.find((task) => task.type === 'ship_order');
  assert.ok(shipTaskB);
  assert.equal(shipTaskB!.dueAt, '2026-03-22T10:00:00.000Z');
});

// ── GET /seller-hub/overview — the return case the seller still owes ──
// A return case in a waiting status is unfinished seller work: the buyer cannot
// move it forward, and once the response window closes the buyer can ask the
// platform to decide the case without the seller (routes/returns.ts:185-215).
// The hub must count that obligation with the returns module's own definition of
// "waiting on the seller" and its own window, otherwise the hub tells a seller
// they are caught up while a buyer is still blocked. eBay names these
// obligations in the same vocabulary as its shipping actions:
// com.ebay.mobile.sellerhub.lists.data.types.OrderActionEnum carries
// VIEW_RETURN_CASE and VIEW_RETURN_DETAILS beside MARK_SHIPPED / MARK_PICKED /
// PRINT_POSTAGE (evidence ev_5191ca120bde5863baf87ad454cb1205d197ed71c315cac896e4f2808182e5b8),
// each paired with a com.ebay.mobile.experience.data.type.base.CallToAction on
// OrderAction (evidence ev_15e81fc5d215f2ef658bbe9265b0f98d37823a9030fa575a25cb96c3a6afdcd1).

const HOUR_MS = 60 * 60 * 1000;

test('seller hub counts a return case the seller has not answered, on the window the returns module owns', async () => {
  const stalledLong = new Date(Date.now() - 80 * HOUR_MS).toISOString();
  const stalledRecently = new Date(Date.now() - 10 * HOUR_MS).toISOString();
  const { readDb, statements, statementParams } = buildSellerHubReadDb({
    shipWithinDays: null,
    holidayModeUntil: null,
    oldestPaid: null,
    returnCases: [
      // reverse_shipped is a waiting status too — approval is not a response, it
      // is the start of the seller's work. A hub that only looked at 'requested'
      // would call this seller caught up.
      {
        id: 'rc_1',
        orderId: 'order_1',
        status: 'reverse_shipped',
        updatedAt: stalledLong,
        orderTotalGbp: '40.00',
        listingId: 'listing_satchel',
        title: 'Hand-stitched leather satchel',
        imageUrl: 'https://cdn.thryftverse.test/satchel-1.jpg',
      },
      // This buyer asked for 12.50 of a 61.50 order, not the whole of it.
      {
        id: 'rc_2',
        orderId: 'order_2',
        status: 'requested',
        updatedAt: stalledRecently,
        orderTotalGbp: '61.50',
        requestedAmountGbp: '12.50',
      },
      { id: 'rc_3', orderId: 'order_3', status: 'refund_confirmed', updatedAt: stalledLong, orderTotalGbp: '10.00' },
    ],
    // SQL sums COALESCE(requested_amount_gbp, orders.total_gbp): this seller's
    // buyer asked for 12.50 of the 61.50 order, so the aggregate reports 52.50
    // and the hub states that figure rather than re-deriving it.
    returnCaseAtStakeGbp: '52.50',
  });

  const overview = await fetchSellerHubOverview(readDb);
  const task = overview.tasks.find((t) => t.type === 'respond_return_case');
  assert.ok(task, 'an open return case must surface as a seller obligation');
  // Only the two waiting cases count; the confirmed refund is not seller work.
  assert.equal(task!.count, 2);
  // The reverse_shipped case's 72-hour window closed eight hours ago, so the
  // buyer can escalate now — that is what critical means here.
  assert.equal(task!.priority, 'critical');
  // The deadline is the window that closes first, computed by the returns module
  // from the time the case entered the stalled status — not a hub-invented SLA.
  assert.equal(
    task!.dueAt,
    new Date(new Date(stalledLong).getTime() + 72 * HOUR_MS).toISOString(),
  );
  // Money at stake is the amount actually claimable, exactly as SQL summed it.
  assert.equal(task!.consequence?.amountGbp, 52.5);
  // Answered where the case lives: the order surface carries the return-case
  // card and the seller's controls, and it is opened on the case due next.
  assert.equal(task!.actionRoute, 'OrderDetail');
  assert.deepEqual(task!.actionParams, { orderId: 'order_1' });

  // The window is not restated in SQL, and the status set is the shared one.
  const aggregateNeedle = 'COALESCE(SUM( CASE';
  const aggregateIndex = statements.findIndex((sql) => sql.includes(aggregateNeedle));
  assert.ok(aggregateIndex >= 0, 'money at stake must be summed in SQL, as every other task does');
  const aggregateSql = statements[aggregateIndex];
  const aggregateParams = statementParams[aggregateIndex] ?? [];
  assert.doesNotMatch(aggregateSql, /interval|72 hour/i);
  // What a case is worth is what was asked for or, when nothing was asked, the
  // paid total — and once a figure is recorded on the case, that figure: the hub
  // must not keep quoting a request the seller has already answered.
  assert.ok(
    aggregateSql.includes('COALESCE(rc.requested_amount_gbp, o.total_gbp)'),
    'an unanswered claim is priced on the request or the paid total',
  );
  assert.ok(
    aggregateSql.includes('WHEN rc.remedy_amount_gbp IS NOT NULL THEN rc.remedy_amount_gbp'),
    'a claim with a figure recorded on it is priced on that figure',
  );
  const statuses = aggregateParams.slice(1).map(String);
  assert.ok(statuses.includes('requested'));
  assert.ok(statuses.includes('reverse_shipped'));
  assert.equal(statuses.includes('refund_confirmed'), false);

  // A count alone is not an obligation a seller can act on. The hub names the
  // cases behind it, joined to the order and the listing they were raised
  // against, so the seller recognises the piece they sold.
  assert.ok(overview.returnCases, 'the cases behind a return obligation must be named');
  // No absence was declared by this seller, so the hub makes no claim about one.
  assert.equal(overview.away?.returnWindowsClosedWhileAway ?? null, null);
  const queue = overview.returnCases!;
  assert.equal(queue.length, 2);
  assert.deepEqual(queue.map((c) => c.returnCaseId), ['rc_1', 'rc_2']);
  assert.equal(queue[0]!.orderId, 'order_1');
  assert.equal(queue[0]!.title, 'Hand-stitched leather satchel');
  assert.equal(queue[0]!.imageUrl, 'https://cdn.thryftverse.test/satchel-1.jpg');
  assert.equal(queue[0]!.listingId, 'listing_satchel');
  assert.equal(queue.some((c) => c.returnCaseId === 'rc_3'), false);

  // What a case is worth to the seller is what the buyer asked for; a null
  // requested amount means the paid total, which the row states directly.
  assert.equal(queue[0]!.requestedAmountGbp, null);
  assert.equal(queue[0]!.orderTotalGbp, 40);
  assert.equal(queue[1]!.requestedAmountGbp, 12.5);

  // Every case carries the returns module's window unchanged, so the client has
  // nothing to compute and no way to disagree with the order page about a
  // deadline. The task row's dueAt is the earliest of the same values.
  for (const entry of queue) {
    const entered = entry.returnCaseId === 'rc_1' ? stalledLong : stalledRecently;
    assert.equal(
      entry.stepInEligibleAt,
      new Date(new Date(entered).getTime() + 72 * HOUR_MS).toISOString(),
    );
  }
});

// A seller who has asked for a photograph has paused the case they were asked to answer. The hub is
// the surface they triage their selling from, so a row there has to say what it is waiting on - and
// saying it must not move the decision or stop the clock on it.

test('the seller hub states a case it asked about as waiting on the buyer, with the seller’s window intact', async () => {
  const askedAt = new Date(Date.now() - 30 * HOUR_MS).toISOString();
  const untouched = new Date(Date.now() - 5 * HOUR_MS).toISOString();
  const { readDb, statements } = buildSellerHubReadDb({
    shipWithinDays: null,
    holidayModeUntil: null,
    oldestPaid: null,
    returnCases: [
      {
        id: 'rc_asked',
        orderId: 'order_asked',
        status: 'evidence_review',
        updatedAt: askedAt,
        orderTotalGbp: '40.00',
        // The read says the request stands unanswered on this case.
        evidenceRequested: true,
      },
      {
        id: 'rc_plain',
        orderId: 'order_plain',
        status: 'requested',
        updatedAt: untouched,
        orderTotalGbp: '20.00',
      },
    ],
  });

  const overview = await fetchSellerHubOverview(readDb);
  const queue = overview.returnCases;
  assert.ok(queue, 'both cases are open work the seller can see');
  const asked = queue.find((entry) => entry.returnCaseId === 'rc_asked');
  const plain = queue.find((entry) => entry.returnCaseId === 'rc_plain');
  assert.ok(asked && plain);

  // The row carries the server's answer, from the same expression the seller's own returns ledger
  // ranks and counts with. And it carries it beside the unchanged decision window: the seller who
  // asked is still the party with a deadline to miss, and the buyer's right to escalate is still
  // running on them.
  assert.equal(asked.evidenceRequested, true);
  assert.equal(asked.stepInEligibleAt, new Date(Date.parse(askedAt) + 72 * HOUR_MS).toISOString());
  assert.equal(plain.evidenceRequested, false);

  const rowsSql = statements.find((s) => s.includes('FROM return_cases rc') && s.includes('LIMIT 10'));
  assert.ok(rowsSql, 'expected the hub case-row statement');
  assert.ok(
    rowsSql.includes(oneLine(returnCaseEvidenceAskOpenSql('rc'))),
    'the hub must ask the shared question rather than invent its own reading of a paused case',
  );

  // A paused case is still the seller's obligation. Counting it away is how a hub tells a seller
  // they are caught up while a claim is open against something they sold.
  const task = overview.tasks.find((entry) => entry.type === 'respond_return_case');
  assert.ok(task, 'the paused case must still surface as a seller obligation');
  assert.equal(task.count, 2);
});

test('seller hub prices an answered return case on the figure recorded on it, not on the request it replaced', async () => {
  const agreedEarlier = new Date(Date.now() - 60 * HOUR_MS).toISOString();
  const askedLater = new Date(Date.now() - 4 * HOUR_MS).toISOString();
  const { readDb } = buildSellerHubReadDb({
    shipWithinDays: null,
    holidayModeUntil: null,
    oldestPaid: null,
    returnCases: [
      // The buyer asked for 60.00 of a 100.00 order; the seller offered 25.00 and
      // the buyer accepted. What is at stake now is 25.00.
      {
        id: 'rc_agreed',
        orderId: 'order_agreed',
        status: 'remedy_accepted',
        updatedAt: agreedEarlier,
        orderTotalGbp: '100.00',
        requestedAmountGbp: '60.00',
        proposedRemedy: 'partial_refund',
        remedyAmountGbp: '25.00',
      },
      // Inspected, and the seller's remedy is a replacement: a real remedy that
      // carries no figure. The claim is still the paid total.
      {
        id: 'rc_replace',
        orderId: 'order_replace',
        status: 'inspected',
        updatedAt: askedLater,
        orderTotalGbp: '30.00',
        proposedRemedy: 'replacement',
        remedyAmountGbp: null,
      },
    ],
  });

  const overview = await fetchSellerHubOverview(readDb);
  const queue = overview.returnCases;
  assert.ok(queue, 'both cases are still open work the seller can see');
  assert.deepEqual(queue.map((entry) => entry.returnCaseId), ['rc_agreed', 'rc_replace']);

  // A seller who has already answered a claim has to be able to see what they
  // answered with. Without the recorded remedy the hub can only repeat the request,
  // which is how the seller's queue and the buyer's ledger came to quote different
  // figures for one case.
  assert.equal(queue[0]!.status, 'remedy_accepted');
  assert.equal(queue[0]!.proposedRemedy, 'partial_refund');
  assert.equal(queue[0]!.remedyAmountGbp, 25);
  assert.equal(queue[0]!.requestedAmountGbp, 60);
  // A remedy with no figure is stated as having no figure rather than as zero.
  assert.equal(queue[1]!.proposedRemedy, 'replacement');
  assert.equal(queue[1]!.remedyAmountGbp, null);
  assert.equal(queue[1]!.orderTotalGbp, 30);

  // The obligation states the figure SQL summed — 25.00 for the answered case plus
  // the 30.00 still claimable on the replacement — and not a figure it derived by
  // adding up the rows it also sends, which would have been 90.00.
  const task = overview.tasks.find((entry) => entry.type === 'respond_return_case');
  assert.ok(task, 'two open cases must surface as one seller obligation');
  assert.equal(task!.count, 2);
  assert.equal(task!.consequence?.amountGbp, 55);
});

test('the seller hub carries the parcel a return case records', async () => {
  const { readDb, statements } = buildSellerHubReadDb({
    shipWithinDays: null,
    holidayModeUntil: null,
    oldestPaid: null,
    returnCases: [
      // Approved, then posted back with a carrier and a reference: the case whose
      // next step is the seller confirming that a specific delivery arrived.
      {
        id: 'rc_shipped',
        orderId: 'order_shipped',
        status: 'reverse_shipped',
        updatedAt: new Date(Date.now() - 20 * HOUR_MS).toISOString(),
        orderTotalGbp: '48.00',
        requestedAmountGbp: '48.00',
        returnCarrier: 'Royal Mail',
        returnTrackingNumber: 'RM123456789GB',
        returnLabelUrl: 'https://cdn.test/return-label.pdf',
      },
      // Opened and not yet sent: the record carries no parcel, and the queue has
      // to be able to say nothing rather than imply one.
      {
        id: 'rc_nothing',
        orderId: 'order_nothing',
        status: 'requested',
        updatedAt: new Date(Date.now() - 60 * HOUR_MS).toISOString(),
        orderTotalGbp: '20.00',
      },
    ],
  });

  const overview = await fetchSellerHubOverview(readDb);
  const queue = overview.returnCases;
  assert.ok(queue);
  const shipped = queue.find((entry) => entry.returnCaseId === 'rc_shipped');
  const nothing = queue.find((entry) => entry.returnCaseId === 'rc_nothing');
  assert.ok(shipped && nothing, 'both cases are open work the seller can see');

  // Carried in the same shape every buyer-side read of the same case carries them
  // in. The hub does not reword a carrier or a reference and does not decide what
  // the state means — that is the returns vocabulary's job — so the seller's queue
  // and the buyer's ledger describe one parcel one way.
  assert.equal(shipped!.returnCarrier, 'Royal Mail');
  assert.equal(shipped!.returnTrackingNumber, 'RM123456789GB');
  assert.equal(shipped!.returnLabelUrl, 'https://cdn.test/return-label.pdf');
  assert.equal(nothing!.returnCarrier, null);
  assert.equal(nothing!.returnTrackingNumber, null);
  assert.equal(nothing!.returnLabelUrl, null);

  // Read from the columns, not assembled from something else the row already
  // carries: a queue holding only the order total could not name the delivery it
  // is asking the seller to confirm. This is the hub's own list read — the
  // aggregate that sums the money beside it is a different statement, and mixing
  // them up is how a guard passes while the row itself stopped carrying a column.
  const listSql = (statements.find(
    (sql) => sql.includes('FROM return_cases rc') && sql.includes('ORDER BY rc.updated_at ASC'),
  ) ?? '').replace(/\s+/g, ' ');
  assert.ok(listSql.length > 0, 'the queue must read its cases from return_cases');
  for (const column of [
    'rc.return_carrier',
    'rc.return_tracking_number',
    'rc.return_label_url',
  ]) {
    assert.ok(listSql.includes(column), `the queue read must select ${column}`);
  }
});

test('seller hub does not invent a seller obligation from a case nobody is waiting on', async () => {
  const closed = new Date(Date.now() - 200 * HOUR_MS).toISOString();
  const { readDb } = buildSellerHubReadDb({
    shipWithinDays: 2,
    holidayModeUntil: null,
    oldestPaid: '2026-03-20T10:00:00.000Z',
    returnCases: [
      { id: 'rc_9', orderId: 'order_9', status: 'closed', updatedAt: closed, orderTotalGbp: '20.00' },
      { id: 'rc_10', orderId: 'order_10', status: 'rejected', updatedAt: closed, orderTotalGbp: '25.00' },
    ],
  });

  const overview = await fetchSellerHubOverview(readDb);
  assert.equal(
    overview.tasks.some((task) => task.type === 'respond_return_case'),
    false,
    'a closed or rejected case is not an open seller obligation',
  );
  // The rest of the radar is untouched by the new obligation.
  assert.ok(overview.tasks.find((task) => task.type === 'ship_order'));
  // And the queue is an empty list, not a null and not an invented row: the
  // seller has no case open against them, and the hub says that by showing
  // nothing next to a task row that is also absent.
  assert.deepEqual(overview.returnCases, []);
});

test('seller hub treats an unreadable return-case source as unknown, not as no cases', async () => {
  const { readDb } = buildSellerHubReadDb({
    shipWithinDays: 2,
    holidayModeUntil: null,
    oldestPaid: '2026-03-20T10:00:00.000Z',
    returnCases: [
      { id: 'rc_11', orderId: 'order_11', status: 'requested', updatedAt: new Date().toISOString(), orderTotalGbp: '30.00' },
    ],
    unavailableTables: ['return_cases'],
  });

  const overview = await fetchSellerHubOverview(readDb);
  // Unknown is not empty: null is what tells the client to render nothing for
  // this source instead of claiming the seller has nothing open. The matching
  // task row is absent for the same reason, so the two cannot contradict.
  assert.equal(overview.returnCases, null);
  // The same rule on the absence fact: with the case source unreadable the hub
  // has no basis to say anything passed the seller, so it says nothing.
  assert.equal(overview.away?.returnWindowsClosedWhileAway ?? null, null);
  assert.equal(overview.tasks.some((task) => task.type === 'respond_return_case'), false);
  // The other obligations still work — one unreadable source does not take the
  // rest of the radar down with it.
  assert.ok(overview.tasks.find((task) => task.type === 'ship_order'));
});

// ── GET /seller-hub/overview — what a declared absence does to a reply window ──
// Holiday mode pauses new orders; it does not pause a claim a buyer has already
// opened against something the seller sold. The hub already knew the order half of
// that (the paid_at / return-date dispatch cases above) and knew nothing of the
// returns half, so a seller who set a return date came back to return cases that
// had already passed them, presented as ordinary overdue work.
// eBay models the absence as a surface that explains itself:
// com.ebay.mobile.sellerhub.dashboard.timeawayV2.data.TimeAwayOptionDomainData is
// a schedule option carrying label/value/selected beside an `infoText` string and a
// TimeAwayOptionContentDomainData (confidence: observed, evidence
// ev_950c611a1cbd631189acdb26ba273c5d64c237bf8a5688bef21aec733bdf35b6), its
// controls are TimeAwayActions.getApply() / getEdit() (confidence: observed,
// evidence ev_0815eb265a719cf88b900fd2f0bf485e372d0632a55ce7fac0e3d97ac48844f5),
// and the same package holds AutoResponseDomainData and NoticeDomainData — the
// absence is modelled with what it covers and what keeps running through it.
// Thryftverse has the pause, the auto-response equivalent (away_message) and the
// order extension; this is the missing half.

test('a reply window that closed during a declared absence is stated while the seller is away', async () => {
  const now = Date.now();
  const awaySince = new Date(now - 100 * HOUR_MS).toISOString();
  const awayUntil = new Date(now + 100 * HOUR_MS).toISOString();
  const { readDb, statements, statementParams } = buildSellerHubReadDb({
    shipWithinDays: 2,
    holidayMode: true,
    holidayModeSince: awaySince,
    holidayModeUntil: awayUntil,
    oldestPaid: null,
    returnCases: [
      // Entered 200h ago. Its window closed 128h ago — before this seller went
      // away. They could have answered it and did not, so the absence is not
      // what passed them, and the hub must not claim it was.
      { id: 'rc_before', orderId: 'order_b', status: 'requested', updatedAt: new Date(now - 200 * HOUR_MS).toISOString(), orderTotalGbp: '20.00' },
      // Entered 160h ago. Window closed 88h ago, inside the absence.
      { id: 'rc_inside', orderId: 'order_i', status: 'requested', updatedAt: new Date(now - 160 * HOUR_MS).toISOString(), orderTotalGbp: '35.00' },
      // Opened the moment the seller went away. Window closed 28h ago, inside the absence.
      { id: 'rc_at_start', orderId: 'order_s', status: 'reverse_shipped', updatedAt: awaySince, orderTotalGbp: '15.00' },
      // Opened 40h ago, during the absence, still inside its window.
      { id: 'rc_open', orderId: 'order_o', status: 'received', updatedAt: new Date(now - 40 * HOUR_MS).toISOString(), orderTotalGbp: '25.00' },
    ],
  });

  const overview = await fetchSellerHubOverview(readDb);
  assert.ok(overview.away?.active, 'the fixture declares an effective absence');
  const task = overview.tasks.find((t) => t.type === 'respond_return_case');
  assert.ok(task);
  // All four are waiting work; none of them stops being an obligation because
  // the seller is away.
  assert.equal(task!.count, 4);

  const queue = overview.returnCases!;
  assert.equal(queue.length, 4);
  const sinceMs = Date.parse(awaySince);
  const expected = queue
    .filter((entry) => entry.stepInEligibleAt !== null
      && Date.parse(entry.stepInEligibleAt) >= sinceMs
      && Date.parse(entry.stepInEligibleAt) <= Math.min(now, Date.parse(awayUntil)))
    .map((entry) => entry.returnCaseId)
    .sort();
  assert.deepEqual(expected, ['rc_at_start', 'rc_inside']);
  // The number the seller is shown is exactly that set, derived from the same
  // window values the queue carries — not a second calendar in the hub.
  assert.equal(overview.away!.returnWindowsClosedWhileAway, expected.length);

  // It is an aggregate, so it counts cases the ten-row queue may not carry.
  const aggregateIndex = statements.findIndex((sql) => sql.includes('closed_while_away'));
  assert.ok(aggregateIndex >= 0, 'the count must come from SQL over all waiting cases, not from the queued rows');
  const aggregateSql = statements[aggregateIndex];
  assert.doesNotMatch(aggregateSql, /interval|72 hour/i);
  const isoParams = (statementParams[aggregateIndex] ?? []).filter(
    (param): param is string => typeof param === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(param),
  );
  assert.equal(isoParams.length, 2);
  // The bound handed to SQL is the absence shifted back by the window, which is
  // what keeps the deadline rule in routes/returns.ts instead of duplicated here.
  assert.equal(isoParams[0], new Date(sinceMs - 72 * HOUR_MS).toISOString());
  assert.ok(Math.abs(Date.parse(isoParams[1]) - (now - 72 * HOUR_MS)) < 10_000);
});

test('an unreadable return-case source keeps the absence claim unknown rather than zero', async () => {
  const now = Date.now();
  const { readDb } = buildSellerHubReadDb({
    shipWithinDays: 2,
    holidayMode: true,
    holidayModeSince: new Date(now - 100 * HOUR_MS).toISOString(),
    holidayModeUntil: new Date(now + 100 * HOUR_MS).toISOString(),
    oldestPaid: null,
    returnCases: [
      { id: 'rc_hidden', orderId: 'order_h', status: 'requested', updatedAt: new Date(now - 160 * HOUR_MS).toISOString(), orderTotalGbp: '30.00' },
    ],
    unavailableTables: ['return_cases'],
  });

  const overview = await fetchSellerHubOverview(readDb);
  // The absence itself is evidenced by the user row, so the away notice still
  // renders. What is unknown is only what passed the seller inside it.
  assert.equal(overview.away?.active, true);
  assert.equal(overview.returnCases, null);
  assert.equal(overview.away!.returnWindowsClosedWhileAway, null);
});

test('the absence bound refuses to claim anything its timestamps cannot evidence', () => {
  const since = '2026-03-01T10:00:00.000Z';
  const until = '2026-03-10T10:00:00.000Z';
  const now = new Date('2026-03-05T10:00:00.000Z');
  const hour = 60 * 60 * 1000;

  // Holiday mode on but the pause already expired — isEffectivelyAway says the
  // seller is back, so no absence fact may be reported.
  assert.equal(returnCaseWindowBoundsDuringAway({
    awayActive: false,
    holidayModeSince: since,
    holidayModeUntil: '2026-03-02T10:00:00.000Z',
    now,
  }), null);
  // A seller who went away before holiday_mode_since was ever recorded has no
  // evidenced start, so nothing can honestly be counted from it.
  assert.equal(returnCaseWindowBoundsDuringAway({
    awayActive: true,
    holidayModeSince: null,
    holidayModeUntil: until,
    now,
  }), null);
  assert.equal(returnCaseWindowBoundsDuringAway({
    awayActive: true,
    holidayModeSince: 'not a date',
    holidayModeUntil: until,
    now,
  }), null);
  // A declared return date that cannot be read is not the same as no return
  // date: 'no date' is an open-ended pause, an unreadable one is a defect.
  assert.equal(returnCaseWindowBoundsDuringAway({
    awayActive: true,
    holidayModeSince: since,
    holidayModeUntil: 'sometime after',
    now,
  }), null);

  // Bounded absence: the range is the absence, shifted back by the window, and
  // capped at now so a window that has not closed yet is never counted.
  assert.deepEqual(returnCaseWindowBoundsDuringAway({
    awayActive: true,
    holidayModeSince: since,
    holidayModeUntil: until,
    now,
  }), {
    fromIso: new Date(Date.parse(since) - 72 * hour).toISOString(),
    toIso: new Date(now.getTime() - 72 * hour).toISOString(),
  });
  // Open-ended absence (no return date published) ends at now for the same
  // reason: only closed windows are a fact.
  assert.deepEqual(returnCaseWindowBoundsDuringAway({
    awayActive: true,
    holidayModeSince: since,
    holidayModeUntil: null,
    now,
  }), {
    fromIso: new Date(Date.parse(since) - 72 * hour).toISOString(),
    toIso: new Date(now.getTime() - 72 * hour).toISOString(),
  });
});

// ── GET /orders/:orderId/return-case — the counterparty on a claim already opened ──
//
// Going away is a hard pause on new purchase intent, and buyers are told about it
// on the away seller's profile. It is not a pause on a claim the buyer has already
// opened: the response window in routes/returns.ts runs from when the case became
// stalled, exactly as the seller hub now states for the seller. The gap this
// closes is the buyer's inference — a paused shop reads as a paused request. The
// case read resolves the seller's state in the same statement that reads the
// case, and the payload states it, so the surface can say plainly that the
// buyer's own date is unaffected.

type CaseSellerState =
  | { resolveSeller: false }
  | {
      resolveSeller: true;
      holidayMode: boolean | null;
      holidayModeUntil: string | null;
    };

/**
 * The case fixture's attachments, held the way the record holds them: one row each,
 * with an id, an address, a position and a time it is dated from
 * (`return_case_evidence`, 381_return_case_evidence_identity.sql). A test that wants a
 * case holding attachments asks for their addresses and gets rows in that order — the
 * same shape the migration's backfill gave the addresses the old column held, including
 * `added_at` attributed to the case's own creation time, because nothing here records a
 * per-attachment moment either.
 */
type SeededAttachment = {
  id: string;
  return_case_id: string;
  media_url: string;
  added_at: string;
  ordinal: number;
};

/**
 * The id this file's fixtures give the attachment they seed at a given position, and the
 * name tests use for it. A test names an attachment this way rather than inventing an id,
 * because the id belongs to the row (381_return_case_evidence_identity.sql) and is what the
 * case read would have answered with for an attachment backfilled out of the old column.
 */
const seededAttachmentId = (position: number) => `rcev_seed_${position + 1}`;

/**
 * What a case fixture is asked for: any column of the case row, plus the two things
 * only the attachment table can express — the addresses it holds, and an attachment
 * belonging to another case (the only way to test that a removal acts on the case it
 * was addressed to).
 */
type ReturnCaseFixture = {
  evidence?: string[];
  foreignEvidence?: { id: string; mediaUrl: string };
} & Record<string, unknown>;

function buildReturnCaseDb(
  seller: CaseSellerState,
  stalledAt: Date,
  over: ReturnCaseFixture = {},
) {
  const { evidence: seededEvidence, foreignEvidence, ...columnOverrides } = over;
  const statements: string[] = [];
  // Parameters are recorded alongside every statement: which attachment a removal acted on, and
  // which position an append gave a new one, are facts that exist only in what was bound.
  const paramSets: unknown[][] = [];
  const row: Record<string, unknown> = {
    id: 'rc_1',
    order_id: 'order_1',
    buyer_id: 'buyer_1',
    seller_id: 'seller_1',
    basis: 'statutory',
    status: 'requested',
    reason: 'Not as described',
    description: null,
    return_window_deadline: null,
    return_carrier: null,
    return_tracking_number: null,
    return_label_url: null,
    inspection_notes: null,
    inspection_condition: null,
    proposed_remedy: null,
    remedy_amount_gbp: null,
    requested_amount_gbp: null,
    resolution_notes: null,
    resolved_at: null,
    appeal_reason: null,
    appealed_at: null,
    operator_id: null,
    operator_reason: null,
    created_at: stalledAt.toISOString(),
    updated_at: stalledAt.toISOString(),
  };
  if (seller.resolveSeller) {
    row.seller_holiday_mode = seller.holidayMode;
    row.seller_holiday_mode_until = seller.holidayModeUntil;
  }
  // One row serves the reads and the mutations: a test that wants the case at a
  // different state asks for it here rather than growing a second fixture that the
  // two would disagree with.
  Object.assign(row, columnOverrides);

  // The attachments are rows, not a column (381_return_case_evidence_identity.sql), so the
  // fixture answers them from a table the route statements can actually run against: a
  // seeded address becomes a row with the id, position and creation-attributed date the
  // backfill gave the addresses the old column held.
  const attachmentRows: SeededAttachment[] = (seededEvidence ?? []).map((media_url, ordinal) => ({
    id: seededAttachmentId(ordinal),
    return_case_id: String(row.id),
    media_url,
    added_at: stalledAt.toISOString(),
    ordinal,
  }));
  if (foreignEvidence) {
    attachmentRows.push({
      id: foreignEvidence.id,
      return_case_id: 'rc_other_case',
      media_url: foreignEvidence.mediaUrl,
      added_at: stalledAt.toISOString(),
      ordinal: 0,
    });
  }
  // What one case's read sees: its own rows, in the position order the record lists them in
  // (returnCaseEvidenceItemsSql, routes/returns.ts). An attachment belonging to another case
  // is not visible here and is not this case's to take off.
  const attachmentsOf = (caseId: unknown): SeededAttachment[] =>
    attachmentRows
      .filter((attachment) => attachment.return_case_id === caseId)
      .sort((left, right) => left.ordinal - right.ordinal);

  const client = {
    async query(sql: string, params: unknown[] = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push(normalized);
      paramSets.push(params);
      if (normalized.includes('FROM return_case_events')) {
        return { rowCount: 0, rows: [] };
      }
      // The position an append continues from. Answering it from the rows rather than their
      // count is what makes a test of "the tiles that stay stay put" possible at all.
      if (normalized.startsWith('SELECT COALESCE(MAX(ordinal), -1)')) {
        const maxOrdinal = attachmentsOf(row.id).reduce((highest, a) => Math.max(highest, a.ordinal), -1);
        return { rowCount: 1, rows: [{ max_ordinal: maxOrdinal }] };
      }
      if (normalized.startsWith('INSERT INTO return_case_evidence')) {
        const [id, returnCaseId, mediaUrl, ordinal] = params as [string, string, string, number];
        // UNIQUE (return_case_id, ordinal) — no two attachments share a position on one case
        // (381_return_case_evidence_identity.sql). Continuing from the count of what a case
        // holds instead of from the highest position it holds collides here the moment one has
        // been taken back off, which is exactly the error this guard exists to raise.
        const clash = attachmentRows.find(
          (attachment) => attachment.return_case_id === returnCaseId && attachment.ordinal === ordinal,
        );
        if (clash) {
          throw new Error(
            `duplicate key value violates unique constraint "return_case_evidence_return_case_id_ordinal_key": position ${ordinal} on ${returnCaseId} is held by ${clash.id}`,
          );
        }
        attachmentRows.push({ id, return_case_id: returnCaseId, media_url: mediaUrl, added_at: new Date().toISOString(), ordinal });
        return { rowCount: 1, rows: [] };
      }
      // id AND return_case_id, the shape the route writes: an id this case does not hold
      // removes nothing, whoever it belongs to.
      if (normalized.startsWith('DELETE FROM return_case_evidence')) {
        const [id, returnCaseId] = params as [string, string];
        const index = attachmentRows.findIndex(
          (attachment) => attachment.id === id && attachment.return_case_id === returnCaseId,
        );
        if (index === -1) return { rowCount: 0, rows: [] };
        attachmentRows.splice(index, 1);
        return { rowCount: 1, rows: [] };
      }
      if (normalized.includes('FROM return_cases')) {
        return {
          rowCount: 1,
          rows: [{
            ...row,
            evidence_items: attachmentsOf(row.id).map(({ id, media_url, added_at }) => ({
              id,
              media_url,
              added_at,
            })),
          }],
        };
      }
      // appendDomainEvent reads back the row it wrote (lib/domainOutbox.ts,
      // RETURNING id), so a harness that lets a route write has to answer it.
      if (normalized.startsWith('INSERT INTO domain_outbox')) {
        return { rowCount: 1, rows: [{ id: 'evt_1' }] };
      }
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  return {
    db: { async connect() { return client; } } as unknown as Pool,
    statements,
    paramSets,
  };
}

function registerReturnCaseReads(app: FastifyInstance, db: Pool) {
  registerReturnRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'buyer_1',
    ensureUserExists: async () => {},
  });
}

async function readOrderReturnCase(
  seller: CaseSellerState,
  stalledAt: Date,
  over: ReturnCaseFixture = {},
) {
  const { app, handlers } = createRouteHarness();
  const built = buildReturnCaseDb(seller, stalledAt, over);
  registerReturnCaseReads(app, built.db);
  const handler = handlers.get('GET /orders/:orderId/return-case');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler(
    { params: { orderId: 'order_1' } },
    reply,
  );
  return { result, reply, statements: built.statements };
}

async function readReturnCaseById(seller: CaseSellerState, stalledAt: Date) {
  const { app, handlers } = createRouteHarness();
  const built = buildReturnCaseDb(seller, stalledAt);
  registerReturnCaseReads(app, built.db);
  const handler = handlers.get('GET /return-cases/:returnCaseId');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler({ params: { returnCaseId: 'rc_1' } }, reply);
  return { result, reply, statements: built.statements };
}

test('an away seller is named on the case read without moving the buyer\'s own date', async () => {
  const stalledAt = new Date(Date.now() - 80 * 3_600_000);
  const awayUntil = new Date(Date.now() + 40 * 3_600_000).toISOString();
  const { result, reply, statements } = await readOrderReturnCase(
    { resolveSeller: true, holidayMode: true, holidayModeUntil: awayUntil },
    stalledAt,
  );

  assert.equal(reply.statusCode, 200);
  assert.equal(result.ok, true);
  assert.deepEqual(result.returnCase.sellerAway, { active: true, until: awayUntil });

  // The reason the fact is safe to state: the buyer's escalation date is
  // unchanged by the seller being away. Drift here means the pause leaked into a
  // claim that was already opened.
  assert.equal(
    result.returnCase.stepInEligibleAt,
    new Date(stalledAt.getTime() + SELLER_RESPONSE_WINDOW_MS).toISOString(),
  );

  // Resolved by the statement that already reads the case — no second lookup, and
  // nothing the client is left to infer about a person it cannot see.
  assert.ok(statements.some((sql) => sql.includes('LEFT JOIN users u ON u.id = rc.seller_id')));
  assert.equal(statements.filter((sql) => sql.includes('FROM users')).length, 0);
});

test('a seller who is present is stated as present, whether the flag is off or the pause has run out', async () => {
  const stalledAt = new Date(Date.now() - 80 * 3_600_000);

  const flagOff = await readOrderReturnCase(
    { resolveSeller: true, holidayMode: null, holidayModeUntil: null },
    stalledAt,
  );
  assert.deepEqual(flagOff.result.returnCase.sellerAway, { active: false, until: null });

  // A stale flag whose published date has passed is not a current absence: the
  // shared predicate already released the shop, and the case read says the same.
  const expired = await readOrderReturnCase(
    { resolveSeller: true, holidayMode: true, holidayModeUntil: new Date(Date.now() - 20 * 3_600_000).toISOString() },
    stalledAt,
  );
  assert.deepEqual(expired.result.returnCase.sellerAway, { active: false, until: null });
});

test('an absence with no published return date is said as that, never as a date', async () => {
  const stalledAt = new Date(Date.now() - 80 * 3_600_000);

  const openEnded = await readOrderReturnCase(
    { resolveSeller: true, holidayMode: true, holidayModeUntil: null },
    stalledAt,
  );
  assert.deepEqual(openEnded.result.returnCase.sellerAway, { active: true, until: null });

  // A published date the server cannot read is the same defect the shared
  // predicate already treats as an undeclared return date. It must not become a
  // fabricated date, and it must not throw on the way out of either reader.
  const unreadable = await readOrderReturnCase(
    { resolveSeller: true, holidayMode: true, holidayModeUntil: 'sometime after' },
    stalledAt,
  );
  assert.deepEqual(unreadable.result.returnCase.sellerAway, { active: true, until: null });

  const client = {
    async query() {
      return {
        rowCount: 1,
        rows: [{
          holiday_mode: true,
          holiday_mode_until: 'sometime after',
          away_message: 'Back soon',
        }],
      };
    },
  } as unknown as PoolClient;
  assert.deepEqual(await fetchSellerAwayState(client, 'seller_1'), {
    away: true,
    awayUntil: null,
    awayMessage: 'Back soon',
  });
});

test('a read that does not resolve the seller leaves the absence unknown, not absent', async () => {
  const stalledAt = new Date(Date.now() - 80 * 3_600_000);
  const { app, handlers } = createRouteHarness();
  const built = buildReturnCaseDb({ resolveSeller: false }, stalledAt);
  registerReturnCaseReads(app, built.db);

  const handler = handlers.get('GET /return-cases/:returnCaseId');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler({ params: { returnCaseId: 'rc_1' } }, reply);

  assert.equal(reply.statusCode, 200);
  assert.equal(result.returnCase.status, 'requested');
  // Unknown is not 'the seller is present'. Defaulting this to {active:false}
  // would let a surface assert a thing no row was read to support.
  assert.equal(result.returnCase.sellerAway, null);
});

test('the case read carries the seller absence the order read already carries', async () => {
  const stalledAt = new Date(Date.now() - 80 * 3_600_000);
  const awayUntil = new Date(Date.now() + 40 * 3_600_000).toISOString();
  const sellerState = { resolveSeller: true, holidayMode: true, holidayModeUntil: awayUntil };

  const byId = await readReturnCaseById(sellerState, stalledAt);
  const byOrder = await readOrderReturnCase(sellerState, stalledAt);

  assert.equal(byId.reply.statusCode, 200);
  // Same case, same sentence about the person it is waiting on. Reaching a case
  // through its order must not explain it better than reaching it directly - the
  // reader who arrives from their own list of returns is the one least able to
  // infer why a claim has stalled.
  assert.deepEqual(byId.result.returnCase.sellerAway, { active: true, until: awayUntil });
  assert.deepEqual(byId.result.returnCase.sellerAway, byOrder.result.returnCase.sellerAway);
  assert.ok(
    byId.statements.some((sql) => sql.includes('LEFT JOIN users u ON u.id = rc.seller_id')),
    'the absence is resolved by the statement that already reads the case',
  );
  // And the history belongs to the case itself, not to whichever case the order
  // happens to point at today.
  assert.ok(Array.isArray(byId.result.events));
  assert.equal(byId.result.returnCase.id, 'rc_1');
});

test('the order case read answers the case with consequences, not merely the newest', async () => {
  const stalledAt = new Date(Date.now() - 80 * 3_600_000);
  const { statements } = await readOrderReturnCase({ resolveSeller: false }, stalledAt);
  const sql = statements.find((s) => s.includes('rc.order_id = $1'));
  assert.ok(sql, 'expected the order-side case read');
  // A withdrawn request frees the order's return slot (returnCaseOccupiesOrderSql),
  // so an order can hold a settled case and an open one. Whichever a reader came
  // for, the one still in front of both parties is the one the order page shows.
  assert.ok(
    sql.includes(`ORDER BY ${returnCaseOpenSql('rc')} DESC NULLS LAST, rc.created_at DESC`),
    'a settled case must not displace an open one on the same order',
  );
});

// ── GET /users/me/return-cases — the buyer's own list, same facts as the case ──
//
// A buyer could always open the one case attached to one order. What no surface
// read was the set: which of their purchases is in a returns process, where each
// stands, and which of them is waiting on the buyer. The list read is the owner
// of that answer, and it has to carry the same two facts the single-case read
// already resolves — the item the claim came from, and whether the seller has
// told buyers they are away. A list that names neither would be a list of
// case IDs, and a list that shows an away seller on the order page but not on
// the list would be two surfaces describing one case differently.
//
// Ordering and counting come from the same expression the orders list classifies
// with (returnCaseAwaitingPartySql). Where the reader's side is known, the
// cases waiting on them come first, then open cases, then settled ones. Where it
// is not, the read declines to invent a side and says nothing about waiting.

/**
 * A row as the list read projects it. `evidence_items` is in the shape
 * `returnCaseEvidenceItemsSql` returns it — the same projection the single-case read
 * runs — because the list serialises a case through the same function
 * (`serializeReturnCase`), and asking this fixture for attachments by address is how a test
 * checks the two agree.
 */
function buildReturnCaseListRow(
  stalledAt: Date,
  overrides: { evidence?: string[] } & Record<string, unknown> = {},
): Record<string, unknown> {
  const { evidence: seededEvidence, ...columns } = overrides;
  return {
    id: 'rc_1',
    order_id: 'order_1',
    buyer_id: 'buyer_1',
    seller_id: 'seller_1',
    basis: 'statutory',
    status: 'requested',
    reason: 'not_as_described',
    description: null,
    evidence_items: (seededEvidence ?? []).map((media_url, ordinal) => ({
      id: `rcev_seed_${ordinal + 1}`,
      media_url,
      added_at: stalledAt.toISOString(),
    })),
    return_window_deadline: null,
    return_carrier: null,
    return_tracking_number: null,
    return_label_url: null,
    inspection_notes: null,
    inspection_condition: null,
    proposed_remedy: null,
    remedy_amount_gbp: null,
    requested_amount_gbp: null,
    resolution_notes: null,
    resolved_at: null,
    appeal_reason: null,
    appealed_at: null,
    operator_id: null,
    operator_reason: null,
    created_at: stalledAt.toISOString(),
    updated_at: stalledAt.toISOString(),
    item_title: 'Danish Leather Chelsea Boot',
    item_image_url: 'https://cdn.test/boot.jpg',
    order_total_gbp: '56.70',
    buyer_username: 'buyer_1',
    seller_username: 'northline',
    awaiting: 'seller',
    // The boolean the list read computes with returnCaseEvidenceAskOpenSql. A fixture row states
    // it rather than leaving it absent, so a mapping that reads the column wrong shows up here
    // instead of quietly reading as "nothing was asked".
    evidence_ask_open: false,
    seller_holiday_mode: true,
    seller_holiday_mode_until: new Date(Date.now() + 40 * 3_600_000).toISOString(),
    ...columns,
  };
}

function buildReturnCaseListDb(rows: Record<string, unknown>[]) {
  const statements: string[] = [];
  // Parameters are recorded alongside each statement: whether a page read asks
  // for one row more than it returns is only visible in what it binds.
  const paramSets: unknown[][] = [];
  const client = {
    async query(sql: string, params?: unknown[]) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push(normalized);
      paramSets.push(params ?? []);
      if (normalized.includes('COUNT(*)::text AS count')) {
        return {
          rowCount: 1,
          rows: [{
            count: String(rows.length),
            open_count: '2',
            awaiting_viewer_count: '1',
          }],
        };
      }
      if (normalized.includes('FROM return_cases rc')) {
        return { rowCount: rows.length, rows };
      }
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  return {
    db: { async connect() { return client; } } as unknown as Pool,
    statements,
    paramSets,
  };
}

/** The parameters bound to the list read — the only place a page's fetch size
 *  is visible, since the SQL itself carries placeholders. */
function listParamsOf(statements: string[], paramSets: unknown[][]): unknown[] {
  const index = statements.findIndex(
    (s) => s.includes('FROM return_cases rc') && !s.includes('COUNT(*)::text AS count'),
  );
  assert.ok(index >= 0, 'expected the list statement');
  return paramSets[index] ?? [];
}

function listSqlOf(statements: string[]): string {
  const sql = statements.find((s) => s.includes('FROM return_cases rc') && !s.includes('COUNT(*)::text AS count'));
  assert.ok(sql, 'expected the list statement');
  return sql;
}

/** The recorded statements are recorded collapsed to one line (that is how the fake client keeps
 *  them), so a multi-line shared expression has to be collapsed the same way before it is compared
 *  with them. Comparing the expression itself rather than a transcription of it is the point: if
 *  the definition changes and the read does not follow it, these assertions fail. */
function oneLine(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim();
}

async function readReturnsList(query: Record<string, unknown>, rows: Record<string, unknown>[]) {
  const { app, handlers } = createRouteHarness();
  const built = buildReturnCaseListDb(rows);
  registerReturnCaseReads(app, built.db);
  const handler = handlers.get('GET /users/me/return-cases');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler({ params: {}, query }, reply);
  return { result, reply, statements: built.statements, paramSets: built.paramSets };
}

test('the returns list carries the item, the counterparty and the away seller the case already named', async () => {
  const stalledAt = new Date(Date.now() - 80 * 3_600_000);
  const row = buildReturnCaseListRow(stalledAt);
  const { result, reply, statements } = await readReturnsList({ role: 'buyer' }, [row]);

  assert.equal(reply.statusCode, 200);
  assert.equal(result.items.length, 1);
  const item = result.items[0];

  // Recognisability, not decoration: without the item and the other party these
  // are case IDs, and a buyer with claims on two orders cannot tell them apart.
  assert.deepEqual(item.listContext, {
    itemTitle: 'Danish Leather Chelsea Boot',
    itemImageUrl: 'https://cdn.test/boot.jpg',
    orderTotalGbp: 56.7,
    awaiting: 'seller',
    evidenceRequested: false,
    buyerUsername: 'buyer_1',
    sellerUsername: 'northline',
  });

  // The same fact the order-side case read states, resolved by the same
  // predicate in the same statement that reads the case. A buyer who is told
  // the seller is away on one surface and not the other has to work out which
  // one to believe.
  assert.deepEqual(item.sellerAway, { active: true, until: row.seller_holiday_mode_until });

  // The buyer's own escalation window travels with the row, so the list and the
  // order page state one deadline for one case.
  assert.equal(
    item.stepInEligibleAt,
    new Date(stalledAt.getTime() + SELLER_RESPONSE_WINDOW_MS).toISOString(),
  );

  const listSql = listSqlOf(statements);
  // The reader's side first, using the very expression the orders list counts
  // needs_action with; then open before settled, so history reads as history.
  // The reader's own work first - and for a buyer that is not only the cases waiting on them for
  // a decision, but the cases that have asked them for evidence and have not been given it. Ranked
  // by the very expression the orders list classifies needs_action with, so a case counted as a
  // buyer's work on one surface cannot be filed below their feet on the other.
  assert.ok(
    listSql.includes(oneLine(`ORDER BY (${returnCaseOwesBuyerWorkSql('rc')}) DESC NULLS LAST`)),
    'cases the reader owes a move on must sort first, using the predicate the orders list counts with',
  );
  // The expectation is the shared predicate itself, not a transcription of it:
  // if the returns list and the definition of an open case ever drift apart, this
  // fails instead of two surfaces quietly disagreeing about one case.
  assert.ok(
    listSql.includes(`${returnCaseOpenSql('rc')} DESC NULLS LAST`),
    'open cases must sort before settled ones, with the same predicate the orders list counts with',
  );
  assert.ok(listSql.includes('rc.buyer_id = $1'), 'the role filter must scope to the reader as buyer');
  assert.ok(listSql.includes('LEFT JOIN listings'), 'the row must carry the listing it came from');
});

test('the returns list states only the counts it counted, and none for a side it was not told', async () => {
  const stalledAt = new Date(Date.now() - 80 * 3_600_000);
  const scoped = await readReturnsList({ role: 'seller' }, [
    buildReturnCaseListRow(stalledAt, { awaiting: 'buyer' }),
  ]);
  assert.equal(scoped.result.openTotal, 2);
  assert.equal(scoped.result.awaitingViewerCount, 1);
  const scopedList = listSqlOf(scoped.statements);
  assert.ok(scopedList.includes('rc.seller_id = $1'), 'role=seller must scope to the reader as seller');
  assert.ok(
    scopedList.includes(oneLine(`ORDER BY ((${returnCaseAwaitingPartySql('rc')}) = 'seller') DESC NULLS LAST`)),
    'the ordering must follow the side asked for, with the awaiting-party predicate alone on the seller side',
  );

  // No role, no side: the read keeps plain open-then-recent order and reports
  // no 'waiting on you' figure rather than assuming the caller is one party.
  const unscoped = await readReturnsList({}, [buildReturnCaseListRow(stalledAt)]);
  assert.equal(unscoped.result.awaitingViewerCount, null);
  const unscopedList = listSqlOf(unscoped.statements);
  assert.ok(!unscopedList.includes("= 'buyer' DESC") && !unscopedList.includes("= 'seller' DESC"));
  assert.ok(
    unscopedList.includes(`${returnCaseOpenSql('rc')} DESC NULLS LAST`),
    'the ordering without a role still uses the shared open predicate',
  );
  const countSql = scoped.statements.find((s) => s.includes('COUNT(*)::text AS count'));
  assert.ok(countSql?.includes('awaiting_viewer_count'));
  // The header's open figure and the list it counts must be built from one
  // definition, or the screen says "3 open" above a list that renders four.
  assert.ok(
    countSql?.includes(`COUNT(*) FILTER (WHERE ${returnCaseOpenSql('rc')})::text AS open_count`),
    'the open count must use the same predicate the list is ordered by',
  );
  const unscopedCount = unscoped.statements.find((s) => s.includes('COUNT(*)::text AS count'));
  assert.ok(unscopedCount && !unscopedCount.includes('awaiting_viewer_count'));
});

// A seller asking for more evidence puts a specific thing on the other side of the case, and the
// list that both parties triage their returns from has to carry that fact on the row - not leave
// it to be inferred from a status code, which says the same thing whether or not anything was
// asked. The same expression ranks the list, counts it, and answers the row.

test('a return case a seller has asked about is the buyer’s work on the read that lists it', async () => {
  const stalledAt = new Date(Date.now() - 80 * 3_600_000);
  const asked = await readReturnsList({ role: 'buyer' }, [
    buildReturnCaseListRow(stalledAt, { evidence_ask_open: true }),
  ]);
  assert.equal(asked.reply.statusCode, 200);
  const item = asked.result.items[0];

  // The row carries the server's answer rather than an inference the client would have to make
  // from a status it cannot read that way. And it carries it beside the unchanged decision clock:
  // the case is still waiting on the seller, and asking for evidence did not change that.
  assert.equal(item.listContext.evidenceRequested, true);
  assert.equal(item.listContext.awaiting, 'seller');

  const listSql = listSqlOf(asked.statements);
  assert.ok(
    listSql.includes(oneLine(returnCaseEvidenceAskOpenSql('rc'))),
    'the row must carry the same outstanding-request predicate the list is ranked by',
  );
  const countSql = asked.statements.find((s) => s.includes('COUNT(*)::text AS count'));
  assert.ok(
    countSql?.includes(oneLine(`COUNT(*) FILTER (WHERE ${returnCaseOwesBuyerWorkSql('rc')})::text AS awaiting_viewer_count`)),
    'the waiting-on-you figure must count the cases the list ranks first, not a narrower set',
  );

  // Nothing asked, nothing stated.
  const plain = await readReturnsList({ role: 'buyer' }, [buildReturnCaseListRow(stalledAt)]);
  assert.equal(plain.result.items[0].listContext.evidenceRequested, false);

  // A row from a build that did not carry the column is read as nothing outstanding, never as
  // something that might be - the same fail-closed rule every other optional field on this
  // contract follows.
  const legacyRow = buildReturnCaseListRow(stalledAt);
  delete legacyRow.evidence_ask_open;
  const legacy = await readReturnsList({ role: 'buyer' }, [legacyRow]);
  assert.equal(legacy.result.items[0].listContext.evidenceRequested, false);
});

test('the returns list answers its own continuation instead of leaving the reader to find the end', async () => {
  const stalledAt = new Date(Date.now() - 80 * 3_600_000);
  const rows = ['rc_1', 'rc_2', 'rc_3'].map((id) =>
    buildReturnCaseListRow(stalledAt, { id, order_id: `order_${id}` }),
  );

  const page = await readReturnsList({ role: 'buyer', limit: 2 }, rows);
  const bound = listParamsOf(page.statements, page.paramSets);
  // The read asks for one row past the page and binds that as its limit. The
  // extra row is the evidence that more exists and is never handed to the
  // reader, so 'hasMore' comes from the read rather than from a count the
  // caller would have to trust.
  assert.ok(
    bound.includes(3) && bound.includes(0),
    'the page read must fetch limit + 1 from the offset it was given',
  );
  assert.equal(page.result.items.length, 2, 'the probe row must not reach the reader');
  assert.equal(page.result.hasMore, true);
  assert.equal(page.result.nextOffset, 2, 'continuation is the next offset, not a guess');

  // At the end of the list there is nothing to continue to, and the read says
  // so: a load-more control must not appear above a list whose end is unknown.
  const last = await readReturnsList({ role: 'buyer', limit: 2, offset: 2 }, [rows[2]]);
  assert.equal(last.result.items.length, 1);
  assert.equal(last.result.hasMore, false);
  assert.equal(last.result.nextOffset, null);
});

// ── POST /return-cases/:id/evidence — an append is recorded, not only applied ──
// A return is decided on its evidence, and both parties read that decision back from
// the case's own account. The route wrote the photographs into the row, but wrote
// them into the account only when a status happened to change. That is exactly the
// state a buyer is *not* in when they add a second lot — already at evidence_review
// because the first was not enough — so the upload applied, recorded nothing the
// seller could read, and emitted no outbox event for the party who is being asked to
// decide on evidence that changed under them. The notice policy in routes/returns.ts
// already says the seller should hear ("later uploads stay put. Either way the seller
// has new evidence to read"); these read the statements the route issues, because
// whether a fact reaches a record is decided there.

/**
 * A fixture with the return routes registered on it, so one test can read a case and then
 * take the act that read offered. This is the shape the surfaces actually have: a removal is
 * addressed to the id the read answered with, so the two halves of it cannot be built from
 * two different fixtures.
 *
 * The statement counts are functions rather than values because the point of them is what a
 * route wrote *after* the act the test asked for.
 */
function openReturnCaseSurface(
  fixture: ReturnCaseFixture,
  actorId = 'buyer_1',
) {
  const { app, handlers } = createRouteHarness();
  const built = buildReturnCaseDb({ resolveSeller: false }, new Date(), fixture);
  registerReturnRoutes({
    app,
    db: built.db,
    resolveAuthenticatedUserId: () => actorId,
    ensureUserExists: async () => {},
  });
  const call = async (route: string, request: Record<string, unknown>) => {
    const handler = handlers.get(route);
    assert.ok(handler, `${route} must be registered`);
    const reply = createReply();
    let result: any = null;
    let error: unknown = null;
    try {
      result = await handler(request, reply);
    } catch (caught) {
      // A contract refusal throws before the case is opened, and a test that reads what a
      // route wrote has to be able to tell that apart from a refusal the record answers.
      error = caught;
    }
    return { result, error, reply };
  };
  const startedWith = (prefix: string) => built.statements.filter((sql) => sql.startsWith(prefix));
  return {
    built,
    statements: built.statements,
    paramSets: built.paramSets,
    readCase: () => call('GET /orders/:orderId/return-case', { params: { orderId: 'order_1' } }),
    appendEvidence: (evidenceMediaUrls: string[]) => call(
      'POST /return-cases/:returnCaseId/evidence',
      { params: { returnCaseId: 'rc_1' }, body: { evidenceMediaUrls } },
    ),
    removeEvidence: (evidenceId: string) => call(
      'DELETE /return-cases/:returnCaseId/evidence/:evidenceId',
      { params: { returnCaseId: 'rc_1', evidenceId } },
    ),
    /** The statements that would change the attachments the record holds. */
    attachmentWrites: () => [
      ...startedWith('INSERT INTO return_case_evidence'),
      ...startedWith('DELETE FROM return_case_evidence'),
    ],
    caseUpdates: () => startedWith('UPDATE return_cases'),
    accountLines: () => startedWith('INSERT INTO return_case_events'),
    outboxEvents: () => startedWith('INSERT INTO domain_outbox'),
    /** The counts each evidence route writes for the case's account and for the notice policy
     *  to resolve a delivery from (recordTransition, routes/returns.ts): metadata is what was
     *  bound last, and it is the only place those numbers exist. */
    accountMetadata: () => built.statements.flatMap((sql, index) =>
      sql.startsWith('INSERT INTO return_case_events')
        ? [JSON.parse(String((built.paramSets[index] ?? []).at(-1) ?? '{}')) as Record<string, unknown>]
        : [],
    ),
  };
}

async function runEvidenceRoute(
  act: 'append' | 'remove',
  status: string,
  held: string[],
  argument: string[] | string,
  over: ReturnCaseFixture = {},
) {
  const surface = openReturnCaseSurface({ status, evidence: held, ...over });
  const outcome = act === 'append'
    ? await surface.appendEvidence(argument as string[])
    : await surface.removeEvidence(argument as string);
  return {
    ...outcome,
    statements: surface.statements,
    paramSets: surface.paramSets,
    attachmentWrites: surface.attachmentWrites(),
    caseUpdates: surface.caseUpdates(),
    accountLines: surface.accountLines(),
    outboxEvents: surface.outboxEvents(),
    accountMetadata: surface.accountMetadata(),
  };
}

async function appendReturnEvidence(
  status: string,
  held: string[],
  evidenceMediaUrls: string[],
  over: ReturnCaseFixture = {},
) {
  return runEvidenceRoute('append', status, held, evidenceMediaUrls, over);
}

async function removeReturnEvidence(
  status: string,
  held: string[],
  evidenceId: string,
  over: ReturnCaseFixture = {},
) {
  return runEvidenceRoute('remove', status, held, evidenceId, over);
}

test('a first upload writes one account line and one notice, not a pair of each', async () => {
  const { result, attachmentWrites, accountLines, outboxEvents } = await appendReturnEvidence(
    'requested',
    [],
    ['https://cdn.test/seam.jpg'],
  );
  assert.equal(result.ok, true);
  assert.equal(result.status, 'evidence_review');
  assert.deepEqual(result.evidence.map((item: { mediaUrl: string }) => item.mediaUrl), ['https://cdn.test/seam.jpg']);
  // The answer names the attachment it wrote with the id its row carries. Every removal
  // control on every surface is addressed to that id, so an append that answered with
  // addresses alone would leave the new attachment un-removable until the next read.
  assert.match(result.evidence[0].id, /^rcev_/);
  assert.equal(attachmentWrites.length, 1);
  assert.equal(accountLines.length, 1);
  assert.equal(outboxEvents.length, 1);
});

test('an upload at evidence_review is recorded too, so the seller is not deciding on evidence nobody wrote down', async () => {
  const { result, accountLines, outboxEvents } = await appendReturnEvidence(
    'evidence_review',
    ['https://cdn.test/first.jpg'],
    ['https://cdn.test/second.jpg', 'https://cdn.test/lining.mp4'],
  );
  assert.equal(result.ok, true);
  assert.equal(result.status, 'evidence_review');
  assert.deepEqual(result.evidence.map((item: { mediaUrl: string }) => item.mediaUrl), [
    'https://cdn.test/first.jpg',
    'https://cdn.test/second.jpg',
    'https://cdn.test/lining.mp4',
  ]);
  // Each attachment the case holds now has its own identity, which is what lets a surface put
  // a removal control on all three instead of one control over the list.
  assert.equal(new Set(result.evidence.map((item: { id: string }) => item.id)).size, 3);

  // The state is the same and the case is not: two attachments have arrived. A
  // record of a case is a record of what was done to it, and this is the only
  // place either party can see that it changed.
  assert.equal(accountLines.length, 1);
  assert.equal(outboxEvents.length, 1);
});

test('an append that names nothing is refused before the case is opened', async () => {
  const { error, statements, attachmentWrites } = await appendReturnEvidence(
    'requested',
    ['https://cdn.test/keep.jpg'],
    [],
  );
  // Taking an attachment back is a different route now (DELETE, below), so an empty list has
  // no meaning left here, and a record should not be opened to be told nothing.
  assert.ok(error);
  assert.match(String((error as { issues?: { message: string }[] }).issues?.[0]?.message ?? ''), /at least one attachment/);
  assert.equal(statements.length, 0, 'a request the contract refuses leaves no trace on the case it was made against');
  assert.equal(attachmentWrites.length, 0);
});

test('the attachments a case holds is a ceiling on the record, not on one request', async () => {
  const full = Array.from(
    { length: 20 },
    (_unused, index) => `https://cdn.test/attachment-${index}.jpg`,
  );
  const { result, reply, accountLines, attachmentWrites } = await appendReturnEvidence(
    'evidence_review',
    full,
    ['https://cdn.test/one-more.jpg'],
  );
  // The old body cap counted this request. A case already holding twenty could take another
  // twenty, while every client of this route already behaves as though twenty were the limit
  // the record holds - including the one that tells the buyer how much room they have left.
  assert.equal(reply.statusCode, 409);
  assert.equal(result.ok, false);
  assert.match(String(result.error ?? ''), /at most 20/);
  assert.equal(accountLines.length, 0);
  assert.equal(attachmentWrites.length, 0);
});

test('a seller is not offered the buyer\'s upload: the append stays the buyer\'s act', async () => {
  const surface = openReturnCaseSurface({ status: 'evidence_review' }, 'seller_1');
  const { result, reply } = await surface.appendEvidence(['https://cdn.test/x.jpg']);
  assert.equal(reply.statusCode, 403);
  assert.equal(result.ok, false);
  assert.equal(result.error, 'Only the buyer can upload evidence');
  // A refusal records nothing: the seller did not add anything, and an account of a
  // case is not allowed to contain a thing that did not happen.
  assert.equal(surface.accountLines().length, 0);
  assert.equal(surface.attachmentWrites().length, 0);
});

// ── DELETE /return-cases/:id/evidence/:id — an attachment comes back off the record ──
//
// A buyer who attached the wrong photograph can now say which one they meant, and the record
// can act on that sentence. Until 381_return_case_evidence_identity.sql a case's evidence was
// a text[], which made the only available verb "restate the whole list minus the first address
// match" (withoutReturnCaseEvidenceAttachment, the app's ReturnCaseActionSheet) — the
// workaround a missing identity forces, and only half right: the same address held twice
// describes two attachments, and a match by value removes whichever one a scan reaches first.
// The reference never had that problem. eBay's return photo cell has an identity of its own
// (aftersales.rtn.wiremodel.ReturnPhotoCellComponent.getUniqueId(): java.lang.String,
// ev_3d3944807063a7e4e48c032715b82a062f840f83c56b11632f09564185fa6a76) and its cell state
// holds a removal in flight beside the action it offers
// (aftersales.common.ui.compose.photo.PhotoCellUxState field _removeLoadingState, method
// updateRemoveLoadingState(boolean), ev_33746e008c6dc907fc880fc59edc038eac5c7281013418bbaa8ddfb6417ac4e5).
// These read the statements the route issues, because whether a change reaches the record is
// decided there.

test('an attachment comes off a case by the id the record gave it, and the account says so', async () => {
  const surface = openReturnCaseSurface({
    status: 'evidence_review',
    evidence: ['https://cdn.test/first.jpg', 'https://cdn.test/wrong.jpg'],
  });
  // The id used here is the one the case read answered with, which is the only way it could
  // reach a reader: the app's tile shows an attachment, and a removal is addressed to it.
  const read = await surface.readCase();
  const held = read.result.returnCase.evidence as { id: string; mediaUrl: string }[];
  assert.deepEqual(held.map((item) => item.mediaUrl), [
    'https://cdn.test/first.jpg',
    'https://cdn.test/wrong.jpg',
  ]);

  const { result, reply } = await surface.removeEvidence(held[1].id);
  assert.equal(reply.statusCode, 200);
  assert.equal(result.ok, true);
  assert.deepEqual(result.evidence.map((item: { mediaUrl: string }) => item.mediaUrl), [
    'https://cdn.test/first.jpg',
  ]);
  // The attachment that stayed keeps its own identity rather than being renumbered into a new
  // one, so a control a reader already has is still pointing at the thing it was drawn for.
  assert.equal(result.evidence[0].id, held[0].id);

  // Taking evidence back is not a step backwards on the state table. The seller has already
  // been asked, so the case stays where it is - with less in it, which the account line and
  // the shortfall every read carries both say.
  assert.equal(result.status, 'evidence_review');
  assert.equal(surface.accountLines().length, 1);
  assert.equal(surface.outboxEvents().length, 1);
  assert.deepEqual(surface.accountMetadata()[0], {
    addedCount: 0,
    removedCount: 1,
    heldCount: 1,
    evidenceAdded: 0,
    evidenceRemoved: 1,
  });
});

test('a removal does not move the case or restart the window it is held to', async () => {
  const surface = openReturnCaseSurface({
    status: 'evidence_review',
    evidence: ['https://cdn.test/one.jpg', 'https://cdn.test/two.jpg'],
  });
  const before = await surface.readCase();
  const { result } = await surface.removeEvidence(
    (before.result.returnCase.evidence as { id: string }[])[0].id,
  );
  assert.equal(result.status, 'evidence_review');
  // The case row is not written to at all. `updated_at` and the status both stay where they
  // were, so a buyer cannot delay their own step-in date by taking a photograph back, and a
  // seller gets no fresh material with which to buy time. The append route does the opposite,
  // because new evidence is a new thing to decide on.
  assert.deepEqual(surface.caseUpdates(), []);
  const after = await surface.readCase();
  assert.equal(after.result.returnCase.updatedAt, before.result.returnCase.updatedAt);
  assert.equal(after.result.returnCase.stepInEligibleAt, before.result.returnCase.stepInEligibleAt);
});

test('the same photograph attached twice is two attachments, and the removal takes the one it was sent', async () => {
  const surface = openReturnCaseSurface({
    status: 'evidence_review',
    evidence: ['https://cdn.test/same.jpg', 'https://cdn.test/same.jpg'],
  });
  const read = await surface.readCase();
  const held = read.result.returnCase.evidence as { id: string; mediaUrl: string }[];
  // Two rows, two ids, one address. This is the state the match-by-value workaround could not
  // answer: it removed whichever copy a scan reached first, whichever one the buyer meant.
  assert.equal(held.length, 2);
  assert.notEqual(held[0].id, held[1].id);
  assert.equal(held[0].mediaUrl, held[1].mediaUrl);

  const { result } = await surface.removeEvidence(held[1].id);
  // The one the reader did not point at is the one left in front of the seller.
  assert.deepEqual(result.evidence.map((item: { id: string }) => item.id), [held[0].id]);
  assert.deepEqual(result.evidence.map((item: { mediaUrl: string }) => item.mediaUrl), [
    'https://cdn.test/same.jpg',
  ]);
  assert.equal(surface.accountMetadata()[0].heldCount, 1);
});

test('the tiles that stay stay put: a removal leaves the positions the record already held', async () => {
  const surface = openReturnCaseSurface({
    status: 'evidence_review',
    evidence: [
      'https://cdn.test/one.jpg',
      'https://cdn.test/two.jpg',
      'https://cdn.test/three.jpg',
    ],
  });
  const read = await surface.readCase();
  const held = read.result.returnCase.evidence as { id: string }[];
  await surface.removeEvidence(held[1].id);

  const appended = await surface.appendEvidence(['https://cdn.test/four.jpg']);
  assert.equal(appended.reply.statusCode, 200);
  assert.deepEqual(appended.result.evidence.map((item: { mediaUrl: string }) => item.mediaUrl), [
    'https://cdn.test/one.jpg',
    'https://cdn.test/three.jpg',
    'https://cdn.test/four.jpg',
  ]);
  // The new attachment took the position after the highest one the case holds (3), not the one
  // its count would suggest (2). The insert below either lands there or collides on
  // UNIQUE (return_case_id, ordinal) and throws, which is what continuing from a count would do.
  const insertIndex = surface.statements.findIndex((sql) => sql.startsWith('INSERT INTO return_case_evidence'));
  assert.ok(insertIndex >= 0);
  assert.equal(surface.paramSets[insertIndex]?.[3], 3);
});

test('a removal answers with what the case is now short of, in the state it stayed in', async () => {
  const { result, reply, caseUpdates, accountLines } = await removeReturnEvidence(
    'requested',
    ['https://cdn.test/only.jpg'],
    seededAttachmentId(0),
    { reason: 'damaged' },
  );
  assert.equal(reply.statusCode, 200);
  // A case holding nothing is a state this record has to be able to hold — it is what the
  // shortfall line exists to describe — and the reader who just took the last attachment off is
  // exactly the one entitled to be told what that leaves the case short of.
  assert.deepEqual(result.evidence, []);
  assert.deepEqual(result.evidenceExpectation, { minimumCount: 2 });
  assert.equal(result.status, 'requested');
  assert.deepEqual(caseUpdates, []);
  assert.equal(accountLines.length, 1);
});

test('a removal the buyer is not the one who took is refused, and records nothing', async () => {
  const surface = openReturnCaseSurface(
    { status: 'evidence_review', evidence: ['https://cdn.test/buyers.jpg'] },
    'seller_1',
  );
  const { result, reply } = await surface.removeEvidence(seededAttachmentId(0));
  assert.equal(reply.statusCode, 403);
  assert.equal(result.error, 'Only the buyer can change evidence on this case');
  assert.equal(surface.accountLines().length, 0);
  // A seller cannot un-attach the buyer's photographs. They can ask for more of them, which is
  // the seller's verb on this case and is a different route (below).
  assert.equal(surface.attachmentWrites().length, 0);
});

test('an id this case does not hold is refused, and the attachments it does hold are untouched', async () => {
  const surface = openReturnCaseSurface({
    status: 'evidence_review',
    evidence: ['https://cdn.test/keep.jpg'],
  });
  const { result, reply } = await surface.removeEvidence('rcev_not_on_this_case');
  assert.equal(reply.statusCode, 404);
  assert.equal(result.error, 'No attachment with that id is on this case');
  assert.equal(surface.accountLines().length, 0);
  assert.equal(surface.outboxEvents().length, 0);
  const after = await surface.readCase();
  assert.deepEqual(after.result.returnCase.evidence.map((item: { mediaUrl: string }) => item.mediaUrl), [
    'https://cdn.test/keep.jpg',
  ]);
});

test("another case's attachment is not this case's to take back off", async () => {
  const surface = openReturnCaseSurface({
    status: 'evidence_review',
    evidence: ['https://cdn.test/this-case.jpg'],
    foreignEvidence: { id: 'rcev_other_case', mediaUrl: 'https://cdn.test/other-case.jpg' },
  });
  // The id exists. It belongs to a different case, which is the whole reason the removal is
  // addressed by id AND case, and why the read never showed that attachment in the first place.
  const read = await surface.readCase();
  assert.deepEqual(
    (read.result.returnCase.evidence as { mediaUrl: string }[]).map((item) => item.mediaUrl),
    ['https://cdn.test/this-case.jpg'],
  );

  const { result, reply } = await surface.removeEvidence('rcev_other_case');
  assert.equal(reply.statusCode, 404);
  assert.equal(result.error, 'No attachment with that id is on this case');
  assert.equal(surface.accountLines().length, 0);
});

test('a case the record will not accept an edit in refuses a removal as it refuses an addition', async () => {
  const added = await appendReturnEvidence(
    'approved',
    ['https://cdn.test/keep.jpg'],
    ['https://cdn.test/late.jpg'],
  );
  assert.equal(added.reply.statusCode, 409);
  assert.equal(added.result.error, "Cannot change evidence from status 'approved'");
  assert.equal(added.accountLines.length, 0);
  assert.equal(added.attachmentWrites.length, 0);

  const removed = await removeReturnEvidence(
    'approved',
    ['https://cdn.test/keep.jpg'],
    seededAttachmentId(0),
  );
  assert.equal(removed.reply.statusCode, 409);
  assert.equal(removed.result.error, "Cannot change evidence from status 'approved'");
  assert.equal(removed.accountLines.length, 0);
  assert.equal(removed.attachmentWrites.length, 0);
  // Evidence belongs to a case whose facts are still open to change (RETURN_CASE_EVIDENCE_
  // ACCEPTING_STATUSES), and both verbs refuse outside it with the same sentence. What a seller
  // decided on stays what they decided on, in either direction.
});

test('a removal is told to the seller as the change it was, whichever open state it happened in', () => {
  // The notice is resolved from the counts recordTransition wrote (the account metadata the
  // tests above read), so this is the other half of the same pair: what the seller is told.
  // A removal does not move the case, so the state carried by the event is whichever one the
  // case was already in - and 'requested' is where a policy written per-state would re-announce
  // a return the seller was told about the day it opened instead of naming the photograph that
  // just came off it.
  for (const status of RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES) {
    const notice = describeReturnCaseNotice({
      fromStatus: status,
      toStatus: status,
      actorRole: 'buyer',
      evidenceChange: { added: 0, removed: 1 },
    });
    assert.equal(notice?.audience, 'seller', `${status}: the seller is deciding on what the record holds`);
    assert.equal(notice?.title, 'Return evidence changed');
    assert.match(notice!.body, /removed 1 attachment/);
    assert.equal(notice?.requiresAction, true, `${status}: the decision still waits on them`);
  }

  // An append is still an append: there the move onto evidence_review is the news, and the
  // copy names what arrived.
  const added = describeReturnCaseNotice({
    fromStatus: 'requested',
    toStatus: 'evidence_review',
    actorRole: 'buyer',
    evidenceChange: { added: 2, removed: 0 },
  });
  assert.equal(added?.title, 'New return evidence');

  // And a case newly opened is still told as one. Nothing here changed what the other
  // branches say.
  const opened = describeReturnCaseNotice({ fromStatus: null, toStatus: 'requested', actorRole: 'buyer' });
  assert.equal(opened?.title, 'Return requested');
});

// ── POST /return-cases/:id/evidence-request — the other party's verb on the same state ──
// 'evidence_review' is a return waiting on evidence, and the only thing that could reach it was
// the buyer uploading, so the state named a request this application could not make. A case that
// is short of what its own reason asks for already says so on every read; the seller reading it
// was offered Approve and Decline, which are the two answers that never needed the evidence.
// These read the statements the route issues, because whether an ask reaches the record of a case
// is decided there — and the record is the only place the other party can see it.

async function askReturnCaseEvidence(
  status: string,
  body: Record<string, unknown>,
  actorId = 'seller_1',
  authUser?: { role: string },
) {
  const { app, handlers } = createRouteHarness();
  const built = buildReturnCaseDb({ resolveSeller: false }, new Date(), { status });
  registerReturnRoutes({
    app,
    db: built.db,
    resolveAuthenticatedUserId: () => actorId,
    ensureUserExists: async () => {},
  });
  const handler = handlers.get('POST /return-cases/:returnCaseId/evidence-request');
  assert.ok(handler, 'the evidence-request route must be registered');
  const request: Record<string, unknown> = { params: { returnCaseId: 'rc_1' }, body };
  if (authUser) request.authUser = authUser;
  const reply = createReply();
  // The validation path and the refused path both stop before the case is written to, and the
  // test that wants to see what a route wrote has to be able to tell them apart rather than
  // assume which one it is in.
  let result: any = null;
  let error: unknown = null;
  try {
    result = await handler(request, reply);
  } catch (caught) {
    error = caught;
  }
  return {
    result,
    error,
    reply,
    statements: built.statements,
    accountLines: built.statements.filter((sql) => sql.startsWith('INSERT INTO return_case_events')),
    outboxEvents: built.statements.filter((sql) => sql.startsWith('INSERT INTO domain_outbox')),
    /** Statements that would change the attachments the case holds (return_case_evidence,
     *  migration 381). An ask asks for evidence; it does not add or remove any. */
    evidenceWrites: built.statements.filter(
      (sql) => sql.startsWith('INSERT INTO return_case_evidence')
        || sql.startsWith('DELETE FROM return_case_evidence'),
    ),
  };
}

test('the seller can ask for the evidence a case is already waiting on', async () => {
  const { result, accountLines, outboxEvents, evidenceWrites } = await askReturnCaseEvidence(
    'requested',
    { note: 'A photograph of the sole, please.' },
  );
  assert.equal(result.ok, true);
  // The state this lands on is one the case's own state table already permits
  // (VALID_TRANSITIONS: requested -> evidence_review). Nothing new was invented: the request the
  // state describes can now be made by the party the state is waiting for.
  assert.equal(result.status, 'evidence_review');
  assert.equal(result.evidenceRequested, true);
  assert.equal(accountLines.length, 1, 'an ask the record does not hold is an ask nobody can answer');
  assert.equal(outboxEvents.length, 1, 'the party who can answer it is the one the notice is for');
  // An ask asks. It does not touch what the case holds.
  assert.equal(evidenceWrites.length, 0);
});

test('the ask is the seller\'s verb: a buyer is not asked to ask for their own evidence', async () => {
  const { result, reply, accountLines, outboxEvents } = await askReturnCaseEvidence(
    'evidence_review',
    { note: 'Any photo of the label?' },
    'buyer_1',
  );
  assert.equal(reply.statusCode, 403);
  assert.equal(result.error, 'Only the seller or an operator can ask for more evidence');
  assert.equal(accountLines.length, 0, 'a refusal writes no act into a case that did not happen');
  assert.equal(outboxEvents.length, 0);
});

test('a case that has moved on is not waiting for evidence', async () => {
  for (const status of ['approved', 'reverse_shipped', 'received', 'closed']) {
    const { result, reply, accountLines } = await askReturnCaseEvidence(
      status,
      { note: 'One more photograph of the lining.' },
    );
    assert.equal(reply.statusCode, 409, `${status} must not accept an evidence request`);
    assert.equal(result.error, `Cannot ask for more evidence from status '${status}'`);
    assert.equal(accountLines.length, 0, `${status} records no ask`);
  }
});

test('an ask that does not say what is needed writes nothing at all', async () => {
  const { result, error, statements, accountLines } = await askReturnCaseEvidence(
    'requested',
    { note: '   ' },
  );
  assert.equal(result, null);
  assert.ok(error, 'the note is what the buyer would answer, so the route does not accept an empty one');
  assert.match(String((error as { issues?: { path: string[] }[] }).issues?.[0]?.path ?? ''), /note/);
  // Rejected before the case was opened: a request this application would not let a reader make
  // leaves no trace on the case it was made against.
  assert.equal(statements.length, 0);
  assert.equal(accountLines.length, 0);
});

test('an operator may ask on a case nobody is answering', async () => {
  const { result, accountLines, outboxEvents } = await askReturnCaseEvidence(
    'evidence_review',
    { note: 'Please attach the photograph the seller describes.' },
    'mod_1',
    { role: 'moderator' },
  );
  assert.equal(result.ok, true);
  assert.equal(result.status, 'evidence_review');
  assert.equal(accountLines.length, 1);
  assert.equal(outboxEvents.length, 1);
});

test('a second ask at evidence_review records the request and leaves the case where it is', async () => {
  const { result, accountLines, outboxEvents, evidenceWrites } = await askReturnCaseEvidence(
    'evidence_review',
    { note: 'The same detail, closer to the stitching.' },
  );
  assert.equal(result.ok, true);
  assert.equal(result.status, 'evidence_review');
  // A same-state record is not new to this file: a corrected tracking number is written exactly
  // this way, and so is an attachment taken back off. The state is not the news here - the
  // request is, and the seller restating what they need with more precision is a fact the buyer
  // acts on.
  assert.equal(accountLines.length, 1);
  assert.equal(outboxEvents.length, 1);
  assert.equal(evidenceWrites.length, 0);
});

// ── The reason a return is opened: a category the record can be read back through ──
//
// return_cases.reason is NOT NULL and used to hold whatever a client put there. The
// creation route accepted z.string().max(200); the merchant dashboard sent a category id
// from the picker its buyers already use (web RETURN_REASONS -> reason: input.reasonId);
// the mobile app sent the literal string 'return' for every case it opened. A case opened
// because an item arrived damaged and a case opened because a size was wrong were filed
// identically, so the field that exists to say what a case is about said nothing about
// any of them. These tests sit at the route, which is where the vocabulary is decided:
// RETURN_REQUEST_REASONS is what a request has to name, the buyer's own account stays in
// description, and the catch-all is the one category that cannot be filed without it.

/**
 * The creation route reads an order, checks that nothing is already occupying it, and
 * writes a case. The case-read fixture above answers FROM return_cases with the case it
 * is describing, which is the opposite of what creation needs - an order and no case - so
 * this fixture is its own. It records parameters, because the fact being tested is what
 * lands in the column.
 */
function buildReturnRequestDb(
  order: Record<string, unknown> = {},
  existingCase: { id: string; status: string } | null = null,
) {
  const statements: { sql: string; params: unknown[] }[] = [];
  const createdCases = new Map<string, Record<string, unknown>>();
  const creationHashes = new Map<string, string>();
  const row: Record<string, unknown> = {
    id: 'order_1',
    buyer_id: 'buyer_1',
    seller_id: 'seller_1',
    buyer_protection_fee_gbp: 0,
    total_gbp: 42.5,
    status: 'delivered',
    delivered_at: new Date(Date.now() - 2 * 24 * 3_600_000).toISOString(),
    created_at: new Date(Date.now() - 9 * 24 * 3_600_000).toISOString(),
  };
  Object.assign(row, order);
  const client = {
    async query(sql: string, params: unknown[] = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push({ sql: normalized, params });
      if (normalized.includes('FROM orders')) {
        return { rowCount: 1, rows: [row] };
      }
      if (normalized.includes('FROM return_cases rc')) {
        const [id, buyerId] = params as [string, string];
        const replay = createdCases.get(id);
        return replay && replay.buyer_id === buyerId
          ? {
              rowCount: 1,
              rows: [{ ...replay, request_payload_hash: creationHashes.get(id) ?? null }],
            }
          : { rowCount: 0, rows: [] };
      }
      if (normalized.includes('FROM return_cases')) {
        // Mirror returnCaseOccupiesOrderSql: a withdrawn case frees the order,
        // while settled-but-not-withdrawn cases still occupy it.
        const occupiesOrder = existingCase !== null && existingCase.status !== 'closed';
        return occupiesOrder
          ? { rowCount: 1, rows: [existingCase] }
          : { rowCount: 0, rows: [] };
      }
      if (normalized.startsWith('INSERT INTO return_cases')) {
        const [id, orderId, buyerId, sellerId, basis, reason, description, deadline, amount] = params;
        createdCases.set(String(id), {
          id,
          order_id: orderId,
          buyer_id: buyerId,
          seller_id: sellerId,
          basis,
          status: 'requested',
          reason,
          description,
          requested_amount_gbp: amount,
          return_window_deadline: new Date(String(deadline)).toISOString(),
          updated_at: new Date().toISOString(),
        });
        return { rowCount: 1, rows: [] };
      }
      if (normalized.startsWith('INSERT INTO return_case_events')) {
        const [, caseId, fromStatus, toStatus, , actorRole, , metadata] = params;
        if (fromStatus === null && toStatus === 'requested' && actorRole === 'buyer') {
          const decoded = typeof metadata === 'string'
            ? JSON.parse(metadata) as Record<string, unknown>
            : metadata as Record<string, unknown>;
          if (typeof decoded.requestPayloadHash === 'string') {
            creationHashes.set(String(caseId), decoded.requestPayloadHash);
          }
        }
        return { rowCount: 1, rows: [] };
      }
      if (normalized.startsWith('INSERT INTO domain_outbox')) {
        return { rowCount: 1, rows: [{ id: 'evt_1' }] };
      }
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  return {
    db: { async connect() { return client; } } as unknown as Pool,
    statements,
  };
}

async function openReturnRequest(
  body: Record<string, unknown>,
  options: {
    order?: Record<string, unknown>;
    existingCase?: { id: string; status: string } | null;
    idempotencyKey?: string;
  } = {},
) {
  const built = buildReturnRequestDb(options.order, options.existingCase);
  const { app, handlers } = createRouteHarness();
  registerReturnRoutes({
    app,
    db: built.db,
    resolveAuthenticatedUserId: () => 'buyer_1',
    ensureUserExists: async () => {},
  });
  const handler = handlers.get('POST /orders/:orderId/return-request');
  assert.ok(handler);
  const reply = createReply();
  const invoke = async (
    requestBody: Record<string, unknown>,
    key: string | undefined,
    requestOrderId = 'order_1',
  ) => {
    const invokeReply = createReply();
    const result = await handler(
      {
        params: { orderId: requestOrderId },
        body: requestBody,
        headers: key === undefined ? {} : { 'idempotency-key': key },
      },
      invokeReply,
    );
    return { result, reply: invokeReply };
  };
  return {
    run: () => handler({
      params: { orderId: 'order_1' },
      body,
      headers: options.idempotencyKey === undefined
        ? {}
        : { 'idempotency-key': options.idempotencyKey },
    }, reply),
    invoke,
    reply,
    statements: built.statements,
  };
}

test('a retry resolves the buyer-owned occupying case before current order eligibility', async () => {
  const { run, reply, statements } = await openReturnRequest(
    { reason: 'damaged', description: 'The item arrived damaged.' },
    {
      // The original request may have committed before its response was lost;
      // today the window can be over and the order may have advanced.
      order: {
        status: 'refunded',
        delivered_at: new Date(Date.now() - 30 * 24 * 3_600_000).toISOString(),
      },
      existingCase: { id: 'rc_canonical', status: 'requested' },
    },
  );
  const result = await run();

  assert.equal(reply.statusCode, 409);
  assert.deepEqual(result, {
    ok: false,
    error: 'An active return case already exists for this order',
    code: 'RETURN_ALREADY_OPEN',
    returnCaseId: 'rc_canonical',
    status: 'requested',
  });
  const orderLock = statements.findIndex((entry) => entry.sql.includes('FROM orders'));
  const caseLookup = statements.findIndex((entry) => entry.sql.includes('FROM return_cases'));
  assert.ok(orderLock >= 0 && caseLookup > orderLock, 'order ownership is read and locked first');
  assert.ok(statements[orderLock].sql.includes('FOR UPDATE'));
  assert.equal(statements.some((entry) => entry.sql.startsWith('INSERT INTO return_cases')), false);
});

test('a closed withdrawn case frees the slot but does not bypass an expired window', async () => {
  const { run, reply, statements } = await openReturnRequest(
    { reason: 'damaged', description: 'The item arrived damaged.' },
    {
      order: { delivered_at: new Date(Date.now() - 30 * 24 * 3_600_000).toISOString() },
      existingCase: { id: 'rc_withdrawn', status: 'closed' },
    },
  );
  const result = await run();

  assert.equal(reply.statusCode, 409);
  assert.equal(result.code, 'RETURN_WINDOW_EXPIRED');
  assert.equal('returnCaseId' in result, false);
  assert.equal(statements.some((entry) => entry.sql.startsWith('INSERT INTO return_cases')), false);
});

test('a refund-confirmed case continues to occupy the order on a later retry', async () => {
  const { run, reply } = await openReturnRequest(
    { reason: 'damaged', description: 'The item arrived damaged.' },
    {
      order: { status: 'refunded' },
      existingCase: { id: 'rc_settled', status: 'refund_confirmed' },
    },
  );
  const result = await run();

  assert.equal(reply.statusCode, 409);
  assert.equal(result.code, 'RETURN_ALREADY_OPEN');
  assert.equal(result.returnCaseId, 'rc_settled');
  assert.equal(result.status, 'refund_confirmed');
});

test('return creation replays a buyer-keyed case from its immutable creation receipt', async () => {
  const key = '550E8400-E29B-41D4-A716-446655440000';
  const original = {
    reason: 'damaged',
    description: '  The item arrived damaged.  ',
    requestedAmountGbp: 42.504,
    evidenceMediaUrls: ['https://cdn.test/first.jpg', 'https://cdn.test/second.jpg'],
  };
  const harness = await openReturnRequest(original, { idempotencyKey: key });
  const created = await harness.run();
  const createdResult = created as {
    ok: boolean;
    returnCaseId: string;
    status: string;
    basis: string;
    requestedAmountGbp: number | null;
  };

  assert.equal(harness.reply.statusCode, 200);
  assert.equal(createdResult.ok, true);
  assert.equal(createdResult.returnCaseId.length, 64);
  assert.match(createdResult.returnCaseId, /^rc_i_[0-9a-f]{59}$/);

  const eventInsert = harness.statements.find((entry) =>
    entry.sql.startsWith('INSERT INTO return_case_events'),
  );
  assert.ok(eventInsert, 'the idempotency receipt is committed with the creation event');
  const metadata = JSON.parse(String(eventInsert.params[7])) as Record<string, unknown>;
  assert.match(String(metadata.requestPayloadHash), /^[0-9a-f]{64}$/);

  const replay = await harness.invoke({
    ...original,
    description: 'The item arrived damaged.',
    requestedAmountGbp: 42.5,
  }, key.toLowerCase());
  assert.equal(replay.reply.statusCode, 200);
  assert.equal(replay.result.returnCaseId, createdResult.returnCaseId);
  assert.equal(replay.result.status, createdResult.status);
  assert.equal(
    harness.statements.filter((entry) => entry.sql.startsWith('INSERT INTO return_cases')).length,
    1,
  );
  assert.equal(
    harness.statements.filter((entry) => entry.sql.startsWith('INSERT INTO return_case_events')).length,
    1,
  );
});

test('return creation rejects reuse of a key for any changed request field', async () => {
  const key = '550e8400-e29b-41d4-a716-446655440001';
  const original = {
    reason: 'damaged',
    description: 'The item arrived damaged.',
    requestedAmountGbp: 21.25,
    evidenceMediaUrls: ['https://cdn.test/first.jpg'],
  };
  const harness = await openReturnRequest(original, { idempotencyKey: key });
  await harness.run();

  const mismatches: Array<{ body: Record<string, unknown>; orderId?: string }> = [
    { body: { ...original, reason: 'wrong_item' } },
    { body: { ...original, description: 'The item is missing.' } },
    { body: { ...original, requestedAmountGbp: 21.5 } },
    { body: { ...original, evidenceMediaUrls: ['https://cdn.test/other.jpg'] } },
    { body: original, orderId: 'order_2' },
  ];

  for (const mismatch of mismatches) {
    const replay = await harness.invoke(mismatch.body, key, mismatch.orderId);
    assert.equal(replay.reply.statusCode, 409);
    assert.equal(replay.result.code, 'IDEMPOTENCY_KEY_REUSED');
  }
  assert.equal(
    harness.statements.filter((entry) => entry.sql.startsWith('INSERT INTO return_cases')).length,
    1,
  );
});

test('return creation rejects a malformed Idempotency-Key before opening a transaction', async () => {
  const { run, reply, statements } = await openReturnRequest(
    { reason: 'damaged', description: 'The item arrived damaged.' },
    { idempotencyKey: 'not-a-uuid' },
  );
  const result = await run();

  assert.equal(reply.statusCode, 400);
  assert.equal(result.code, 'INVALID_IDEMPOTENCY_KEY');
  assert.equal(statements.length, 0);
});

function reasonColumn(params: unknown[]): unknown {
  // INSERT INTO return_cases (id, order_id, buyer_id, seller_id, basis, status, reason,
  //   description, evidence_media_urls, return_window_deadline, requested_amount_gbp)
  // VALUES ($1..$5, 'requested', $6, $7, $8, $9, $10): 'requested' is a literal in the
  // statement, so the reason column is bound at $6, which is index 5 of the parameters.
  return params[5];
}

test('a return request names a reason from the servers list, and that is what the case is filed under', async () => {
  for (const code of RETURN_REQUEST_REASONS) {
    const { run, reply, statements } = await openReturnRequest({
      reason: code,
      description: 'The item is not what the listing described.',
    });
    const result = await run();
    assert.equal(reply.statusCode, 200, code);
    assert.equal(result.ok, true, code);

    const caseInsert = statements.find((entry) => entry.sql.startsWith('INSERT INTO return_cases'));
    assert.ok(caseInsert, code);
    assert.equal(reasonColumn(caseInsert.params), code, code);

    // The same category is what the account of a case opens with. A reason stated to
    // the record and invented differently for the reader is the drift this contract
    // exists to prevent. recordTransition writes the metadata as $8, JSON-encoded
    // (returns.ts), so the fact is read back as the fact was written.
    const eventInsert = statements.find((entry) =>
      entry.sql.startsWith('INSERT INTO return_case_events'),
    );
    assert.ok(eventInsert, code);
    const metadata = eventInsert.params[7];
    assert.equal(typeof metadata, 'string', code);
    assert.equal(
      (JSON.parse(metadata as string) as Record<string, unknown>).reason,
      code,
      code,
    );
  }
});

test('a reason typed as prose is refused before the order is touched', async () => {
  const { run, statements } = await openReturnRequest({
    reason: 'Arrived damaged and the sleeve was torn',
    description: 'The sleeve was torn on arrival.',
  });
  // zod reports this as invalid_enum_value, which is the stable part of it.
  await assert.rejects(run, /invalid_enum_value/i);
  // Nothing reached the database: the refusal is the contract holding, not a write that
  // was later unwound. The column stops being a place sentences go.
  assert.equal(statements.length, 0);
});

test('the word return is not a reason: every case the app used to open said nothing', async () => {
  const { run, statements } = await openReturnRequest({
    reason: 'return',
    description: 'It is the wrong size for me.',
  });
  // zod reports this as invalid_enum_value, which is the stable part of it.
  await assert.rejects(run, /invalid_enum_value/i);
  assert.equal(statements.length, 0);
});

test('the catch-all cannot file a case with nothing said about it', async () => {
  const blank = await openReturnRequest({ reason: 'changed_mind' });
  await assert.rejects(blank.run, /description is required/i);
  assert.equal(blank.statements.length, 0);

  const whitespace = await openReturnRequest({ reason: 'changed_mind', description: '   ' });
  await assert.rejects(whitespace.run, /description is required/i);

  const stated = await openReturnRequest({
    reason: 'changed_mind',
    description: 'It turned out to be the wrong size, and I would rather keep the money.',
  });
  const result = await stated.run();
  assert.equal(stated.reply.statusCode, 200);
  assert.equal(result.ok, true);
  assert.equal(reasonColumn(stated.statements.find(
    (entry) => entry.sql.startsWith('INSERT INTO return_cases'),
  )!.params), 'changed_mind');
});

// ── What a reason asks for as evidence ──
//
// Naming the category only pays for itself if the record can say what would decide it. The
// reference states that on the server: eBay's return evidence module carries
// getMinimumPhotosRequired() as a nullable Integer - a flow may require none - beside
// getPhotoRequiredReturnReasons(), the reasons it applies to, and getPhotoRequiredMessage()
// for a case that is short of it (PhotoModule, ev_105b4798c0680bd2fe23bad782d6824b68cb560be405dfa607c80b5a11b1b379).
// Thryftverse had the requirement in a screen instead, and had it backwards: the app's
// evidence map said `return: { needsPhotos: false }` while showing a photograph picker for a
// complaint about the same damage, so no return this app opened carried any evidence at all.

test('a case read states the evidence its own reason asks for', async () => {
  const stalledAt = new Date(Date.now() - 30 * 60_000);

  const damaged = await readOrderReturnCase(
    { resolveSeller: false },
    stalledAt,
    { reason: 'damaged' },
  );
  assert.equal(damaged.reply.statusCode, 200);
  assert.deepEqual(damaged.result.returnCase.evidenceExpectation, { minimumCount: 2 });

  const notAsDescribed = await readOrderReturnCase(
    { resolveSeller: false },
    stalledAt,
    { reason: 'not_as_described' },
  );
  assert.deepEqual(notAsDescribed.result.returnCase.evidenceExpectation, { minimumCount: 1 });
});

test('a reason that asks for nothing, or a reason the record cannot name, is stated as asking for nothing', async () => {
  const stalledAt = new Date(Date.now() - 30 * 60_000);

  // The catch-all disputes nothing about the item. A nullable minimum is how the reference
  // says the same thing, and an absent entry is how this vocabulary does.
  const changedMind = await readOrderReturnCase(
    { resolveSeller: false },
    stalledAt,
    { reason: 'changed_mind' },
  );
  assert.equal(changedMind.result.returnCase.evidenceExpectation, null);

  // A case filed before the taxonomy existed keeps the prose it was given. The read neither
  // invents a category for it nor invents a requirement for it (§11).
  for (const unclassifiable of ['return', 'Not as described', 'arrived damaged yesterday', '']) {
    const legacy = await readOrderReturnCase(
      { resolveSeller: false },
      stalledAt,
      { reason: unclassifiable },
    );
    assert.equal(legacy.result.returnCase.evidenceExpectation, null, unclassifiable);
  }
});

test('a case opened short of what its reason asks for is told so by the record it just created', async () => {
  const short = await openReturnRequest({
    reason: 'damaged',
    description: 'The sleeve was torn in transit.',
    evidenceMediaUrls: ['https://cdn.test/torn-sleeve.jpg'],
  });
  const created = await short.run();
  assert.equal(short.reply.statusCode, 200);
  // The requirement travels with the case that now holds it. A client is left nothing to
  // work out on its own, which is exactly the mistake the app's local evidence map made.
  assert.deepEqual(created.evidenceExpectation, { minimumCount: 2 });

  const optional = await openReturnRequest({
    reason: 'changed_mind',
    description: 'It was the wrong size and I would rather have the money back.',
  });
  assert.equal((await optional.run()).evidenceExpectation, null);
});

test('the evidence append answers with what the case still needs, not only with what it now holds', async () => {
  const short = await appendReturnEvidence(
    'requested',
    ['https://cdn.test/tear.jpg', 'https://cdn.test/tag.jpg'],
    ['https://cdn.test/sleeve.jpg'],
    { reason: 'wrong_item' },
  );
  assert.equal(short.reply.statusCode, 200);
  assert.equal(short.result.evidence.length, 3);
  // A case holding three attachments and a reason that asks for two is not short of anything,
  // and the response says so with the same number every other read of this case carries. The
  // removal route states the same number after taking one back off — see the removal tests
  // above, where a case left short of a damaged-item requirement is told so.
  assert.deepEqual(short.result.evidenceExpectation, { minimumCount: 2 });

  // A dispute the buyer is entitled to open without a photograph of the item stays that way
  // after an upload: the response states no requirement it did not state before.
  const nothingRequired = await appendReturnEvidence(
    'requested',
    [],
    ['https://cdn.test/size-label.jpg'],
    { reason: 'changed_mind' },
  );
  assert.equal(nothingRequired.result.evidenceExpectation, null);
});
