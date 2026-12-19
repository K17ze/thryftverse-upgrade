import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { registerCreatorDocumentRoutes } from '../routes/creatorDocuments.js';
import {
  appendOfferExpiredEvents,
  expireOverdueOffers,
  registerListingOfferRoutes,
} from '../routes/listingOffers.js';
import { registerChatComposerStateRoutes } from '../routes/chatComposerState.js';
import { evaluatePriceAlertsForListing } from '../routes/priceAlerts.js';
import { COOWN_POLICY, COMMERCE_POLICY_VERSION } from '../lib/commercePolicies.js';
import { compensateTerminalCommercePayment } from '../lib/commerceCheckoutLifecycle.js';
import {
  assertMediaAssetTransition,
  mediaKindForContentType,
  resolveMediaProcessingOutcome,
} from '../lib/mediaLifecycle.js';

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
    put(path: string, handler: RouteHandler) {
      handlers.set(`PUT ${path}`, handler);
    },
    delete(path: string, handler: RouteHandler) {
      handlers.set(`DELETE ${path}`, handler);
    },
    log: {
      error() {},
    },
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
    header(_name: string, _value: string) {
      return this;
    },
  };
}

test('accepted listing offers atomically create a protected checkout order and reservation', async () => {
  const { app, handlers } = createRouteHarness();
  const statements: string[] = [];
  let outboxDrainQueued = false;
  const client = {
    async query(sql: string) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push(normalized);
      // The hold deadline is authored from the database clock
      // (`readDatabaseNow`), and the service refuses to invent one when the
      // clock cannot be read. A fake that does not answer this query never
      // reaches the transition the test is about.
      if (normalized.startsWith('SELECT NOW()::timestamptz AS now')) {
        return { rowCount: 1, rows: [{ now: new Date().toISOString() }] };
      }
      if (normalized.includes('SELECT seller_id, buyer_id, listing_id')) {
        return {
          rowCount: 1,
          rows: [{
            seller_id: 'seller_1',
            buyer_id: 'buyer_1',
            listing_id: 'listing_1',
            offer_price_gbp: '80.00',
            status: 'pending',
            expires_at: new Date(Date.now() + 60_000).toISOString(),
            order_id: null,
            reservation_id: null,
          }],
        };
      }
      if (normalized.startsWith('SELECT status FROM listings')) {
        return { rowCount: 1, rows: [{ status: 'active' }] };
      }
      if (normalized.startsWith('INSERT INTO domain_outbox')) {
        return { rowCount: 1, rows: [{ id: 'evt_offer_accepted' }] };
      }
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  const db = {
    async connect() {
      return client;
    },
  } as unknown as Pool;

  registerListingOfferRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'seller_1',
    calculatePlatformChargeGbp: () => 4.7,
    enqueueOutboxDrain: async () => {
      outboxDrainQueued = true;
    },
  });

  const handler = handlers.get('POST /offers/:offerId/accept');
  assert.ok(handler);
  const result = await handler(
    { params: { offerId: 'offer_1' } },
    createReply(),
  );

  assert.equal(result.ok, true);
  assert.equal(result.status, 'accepted');
  assert.equal(result.idempotentReplay, false);
  assert.equal(result.checkout.subtotalGbp, 80);
  assert.equal(result.checkout.platformChargeGbp, 4.7);
  assert.equal(result.checkout.totalGbp, 84.7);
  // The hold deadline the app is handed must be a timestamp it can parse, and it
  // must sit ahead of the instant the accept happened — a deadline a client
  // cannot read is a hold the buyer cannot act on.
  assert.match(result.checkout.expiresAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.ok(Date.parse(result.checkout.expiresAt) > Date.now() - 60_000);
  assert.equal(result.checkout.reservationStatus, 'active');
  assert.ok(statements.some((sql) => sql.startsWith('INSERT INTO orders')));
  assert.ok(statements.some((sql) => sql.startsWith('INSERT INTO listing_checkout_reservations')));
  assert.ok(statements.some((sql) => sql.startsWith('INSERT INTO domain_outbox')));
  assert.ok(statements.some((sql) => sql.startsWith("UPDATE listings SET status = 'paused'")));
  assert.equal(statements.at(-1), 'COMMIT');
  assert.equal(outboxDrainQueued, true);
});

// ── Offer accept: only the counterparty may accept ────────────────
// offered_by_user_id records who authored the current pending offer.
// Accepting executes the author's terms against the other participant, so
// the author must never accept their own offer — a seller who countered
// would otherwise bind the buyer to the seller's price without consent.

function buildOfferAcceptClient(offerRow: Record<string, unknown>) {
  const statements: string[] = [];
  const client = {
    async query(sql: string) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push(normalized);
      // Same reason as above: the accept transition takes its hold deadline from
      // the database clock rather than from the app server's.
      if (normalized.startsWith('SELECT NOW()::timestamptz AS now')) {
        return { rowCount: 1, rows: [{ now: new Date().toISOString() }] };
      }
      if (normalized.includes('FROM listing_offers') && normalized.includes('FOR UPDATE')) {
        return { rowCount: 1, rows: [offerRow] };
      }
      if (normalized.startsWith('SELECT status FROM listings')) {
        return { rowCount: 1, rows: [{ status: 'active' }] };
      }
      if (normalized.startsWith('INSERT INTO domain_outbox')) {
        return { rowCount: 1, rows: [{ id: 'evt_1' }] };
      }
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  const db = {
    async connect() {
      return client;
    },
  } as unknown as Pool;
  return { db, statements };
}

function pendingOfferRow(offeredBy: string | null) {
  return {
    seller_id: 'seller_1',
    buyer_id: 'buyer_1',
    listing_id: 'listing_1',
    offer_price_gbp: '90.00',
    status: 'pending',
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    order_id: null,
    reservation_id: null,
    conversation_id: 'conversation_1',
    offered_by_user_id: offeredBy,
  };
}

test('a seller cannot accept their own counter-offer — it would bind the buyer without consent', async () => {
  const { app, handlers } = createRouteHarness();
  const { db, statements } = buildOfferAcceptClient(pendingOfferRow('seller_1'));

  registerListingOfferRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'seller_1',
    calculatePlatformChargeGbp: () => 0,
    enqueueOutboxDrain: async () => {},
  });

  const handler = handlers.get('POST /offers/:offerId/accept');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler({ params: { offerId: 'offer_counter' } }, reply);

  assert.equal(reply.statusCode, 409);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'OFFER_AUTHOR_CANNOT_ACCEPT');
  assert.equal(statements.some((sql) => sql.startsWith('INSERT INTO orders')), false);
  assert.equal(
    statements.some((sql) => sql.startsWith('INSERT INTO listing_checkout_reservations')),
    false,
  );
  assert.equal(statements.at(-1), 'ROLLBACK');
});

test('a buyer cannot accept their own pending offer', async () => {
  const { app, handlers } = createRouteHarness();
  const { db, statements } = buildOfferAcceptClient(pendingOfferRow('buyer_1'));

  registerListingOfferRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'buyer_1',
    calculatePlatformChargeGbp: () => 0,
    enqueueOutboxDrain: async () => {},
  });

  const handler = handlers.get('POST /offers/:offerId/accept');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler({ params: { offerId: 'offer_1' } }, reply);

  assert.equal(reply.statusCode, 409);
  assert.equal(result.code, 'OFFER_AUTHOR_CANNOT_ACCEPT');
  assert.equal(statements.some((sql) => sql.startsWith('INSERT INTO orders')), false);
});

test('a non-participant cannot accept an offer', async () => {
  const { app, handlers } = createRouteHarness();
  const { db } = buildOfferAcceptClient(pendingOfferRow('buyer_1'));

  registerListingOfferRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'intruder_1',
    calculatePlatformChargeGbp: () => 0,
    enqueueOutboxDrain: async () => {},
  });

  const handler = handlers.get('POST /offers/:offerId/accept');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler({ params: { offerId: 'offer_1' } }, reply);

  assert.equal(reply.statusCode, 403);
  assert.equal(result.ok, false);
});

test('a buyer can accept a seller-authored counter-offer', async () => {
  const { app, handlers } = createRouteHarness();
  const { db, statements } = buildOfferAcceptClient(pendingOfferRow('seller_1'));
  let outboxDrainQueued = false;

  registerListingOfferRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'buyer_1',
    calculatePlatformChargeGbp: () => 4.5,
    enqueueOutboxDrain: async () => {
      outboxDrainQueued = true;
    },
  });

  const handler = handlers.get('POST /offers/:offerId/accept');
  assert.ok(handler);
  const result = await handler({ params: { offerId: 'offer_counter' } }, createReply());

  assert.equal(result.ok, true);
  assert.equal(result.status, 'accepted');
  assert.equal(result.idempotentReplay, false);
  assert.equal(result.checkout.subtotalGbp, 90);
  assert.equal(result.checkout.platformChargeGbp, 4.5);
  assert.ok(statements.some((sql) => sql.startsWith('INSERT INTO orders')));
  assert.ok(statements.some((sql) => sql.startsWith('INSERT INTO listing_checkout_reservations')));
  assert.equal(statements.at(-1), 'COMMIT');
  assert.equal(outboxDrainQueued, true);
});

test('terminal commerce payment failure cancels the order and records compensation once', async () => {
  const statements: string[] = [];
  const client = {
    async query(sql: string, values?: unknown[]) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push(normalized);
      if (normalized.startsWith('UPDATE orders')) {
        assert.deepEqual(values, ['order_1', 'failed']);
        return { rowCount: 1, rows: [{ id: 'order_1' }] };
      }
      if (normalized.startsWith('INSERT INTO order_events')) {
        assert.equal(values?.[0], 'order_1');
        assert.equal(values?.[1], 'payment.failed');
        assert.equal(values?.[3], 'payment.failed:intent_1');
        return { rowCount: 1, rows: [] };
      }
      return { rowCount: 0, rows: [] };
    },
  };

  const result = await compensateTerminalCommercePayment(client as any, {
    orderId: 'order_1',
    intentId: 'intent_1',
    actorUserId: 'buyer_1',
    status: 'failed',
    failureCode: 'card_declined',
  });

  assert.equal(result.orderCancelled, true);
  assert.equal(statements.length, 2);
});

test('counter-offer derives the next round and participant roles from the locked parent', async () => {
  const { app, handlers } = createRouteHarness();
  const statements: string[] = [];
  const client = {
    async query(sql: string) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push(normalized);
      if (normalized.includes('WHERE offered_by_user_id = $1 AND idempotency_key = $2')) {
        return { rowCount: 0, rows: [] };
      }
      if (normalized.includes('FROM listing_offers') && normalized.includes('WHERE id = $1')) {
        return {
          rowCount: 1,
          rows: [{
            id: 'offer_parent',
            listing_id: 'listing_1',
            buyer_id: 'buyer_1',
            seller_id: 'seller_1',
            offer_price_gbp: '75.00',
            original_price_gbp: '100.00',
            counter_round: 0,
            status: 'pending',
            expires_at: new Date(Date.now() + 60_000).toISOString(),
            accepted_at: null,
            declined_at: null,
            expired_at: null,
            cancelled_at: null,
            conversation_id: 'conversation_1',
            parent_offer_id: null,
            metadata: {},
            offered_by_user_id: 'buyer_1',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }],
        };
      }
      // Same reason as the create path's lock read: the counter route carries
      // the offer-floor column since the floor feature landed, and a fake keyed
      // on the older list answers nothing.
      if (normalized.startsWith('SELECT status, price_gbp::text')) {
        return { rowCount: 1, rows: [{ status: 'active', price_gbp: '100.00', min_offer_pct: 0 }] };
      }
      if (normalized.startsWith('INSERT INTO listing_offers')) {
        return {
          rowCount: 1,
          rows: [{
            id: 'offer_counter',
            listing_id: 'listing_1',
            buyer_id: 'buyer_1',
            seller_id: 'seller_1',
            offer_price_gbp: '85.00',
            original_price_gbp: '100.00',
            counter_round: 1,
            status: 'pending',
            expires_at: new Date(Date.now() + 60_000).toISOString(),
            accepted_at: null,
            declined_at: null,
            expired_at: null,
            cancelled_at: null,
            conversation_id: 'conversation_1',
            parent_offer_id: 'offer_parent',
            metadata: {},
            offered_by_user_id: 'seller_1',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }],
        };
      }
      if (normalized.startsWith('INSERT INTO domain_outbox')) {
        return { rowCount: 1, rows: [{ id: 'evt_counter' }] };
      }
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  const db = {
    async connect() {
      return client;
    },
  } as unknown as Pool;

  registerListingOfferRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'seller_1',
    calculatePlatformChargeGbp: () => 0,
    enqueueOutboxDrain: async () => {},
  });

  const handler = handlers.get('POST /offers/:offerId/counter');
  assert.ok(handler);
  const result = await handler(
    {
      params: { offerId: 'offer_parent' },
      body: {
        offerPriceGbp: 85,
        expiryHours: 48,
        idempotencyKey: 'counter_attempt_1',
      },
    },
    createReply(),
  );

  assert.equal(result.ok, true);
  assert.equal(result.offer.counterRound, 1);
  assert.equal(result.offer.offeredByUserId, 'seller_1');
  assert.ok(statements.some((sql) => sql.startsWith("UPDATE listing_offers SET status = 'countered'")));
});

test('creating a listing offer emits a durable offer.created domain event', async () => {
  const { app, handlers } = createRouteHarness();
  const domainEventParams: unknown[][] = [];
  let outboxDrainQueued = false;
  const client = {
    async query(sql: string, params?: unknown[]) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('INSERT INTO domain_outbox')) {
        domainEventParams.push(params ?? []);
        return { rowCount: 1, rows: [{ id: 'evt_offer_created' }] };
      }
      // Match the statement the route actually issues. The seller offer-floor /
      // opt-out feature carries min_offer_pct and accepts_offers in this lock
      // read; a fake keyed on the older column list answers nothing, and the
      // route is left with no listing row to act on and answers 404.
      if (normalized.startsWith('SELECT id, seller_id, price_gbp::text, status')) {
        return {
          rowCount: 1,
          rows: [{
            id: 'listing_1',
            seller_id: 'seller_1',
            price_gbp: '100.00',
            status: 'active',
            min_offer_pct: 0,
            accepts_offers: true,
          }],
        };
      }
      // The create path verifies a client-supplied conversationId is a real
      // thread between buyer and seller before binding it to the offer.
      if (normalized.includes('FROM chat_conversations')) {
        return { rowCount: 1, rows: [{ '?column?': 1 }] };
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
            conversation_id: 'conversation_1',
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
  const db = {
    async connect() {
      return client;
    },
  } as unknown as Pool;

  registerListingOfferRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'buyer_1',
    calculatePlatformChargeGbp: () => 0,
    enqueueOutboxDrain: async () => {
      outboxDrainQueued = true;
    },
  });

  const handler = handlers.get('POST /listings/:listingId/offers');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler(
    {
      params: { listingId: 'listing_1' },
      body: { offerPriceGbp: 80, conversationId: 'conversation_1' },
    },
    reply,
  );

  assert.equal(result.ok, true);
  assert.equal(reply.statusCode, 201);
  const created = domainEventParams.find((params) => params[3] === 'offer.created');
  assert.ok(created);
  const eventPayload = JSON.parse(String(created[5]));
  assert.match(String(eventPayload.offerId), /^offer_/);
  assert.equal(created[2], eventPayload.offerId);
  assert.equal(created[10], `offer.created:${eventPayload.offerId}`);
  assert.equal(eventPayload.listingId, 'listing_1');
  assert.equal(eventPayload.buyerId, 'buyer_1');
  assert.equal(eventPayload.sellerId, 'seller_1');
  assert.equal(eventPayload.amountGbp, 80);
  assert.equal(eventPayload.counterRound, 0);
  assert.equal(eventPayload.conversationId, 'conversation_1');
  assert.equal(outboxDrainQueued, true);
});

test('declining a listing offer emits a durable offer.declined domain event', async () => {
  const { app, handlers } = createRouteHarness();
  const domainEventParams: unknown[][] = [];
  let outboxDrainQueued = false;
  const client = {
    async query(sql: string, params?: unknown[]) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('INSERT INTO domain_outbox')) {
        domainEventParams.push(params ?? []);
        return { rowCount: 1, rows: [{ id: 'evt_offer_declined' }] };
      }
      if (normalized.includes('FROM listing_offers') && normalized.includes('FOR UPDATE')) {
        return {
          rowCount: 1,
          rows: [{
            seller_id: 'seller_1',
            buyer_id: 'buyer_1',
            listing_id: 'listing_1',
            offer_price_gbp: '80.00',
            conversation_id: 'conversation_1',
            status: 'pending',
          }],
        };
      }
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  const db = {
    async connect() {
      return client;
    },
  } as unknown as Pool;

  registerListingOfferRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'seller_1',
    calculatePlatformChargeGbp: () => 0,
    enqueueOutboxDrain: async () => {
      outboxDrainQueued = true;
    },
  });

  const handler = handlers.get('POST /offers/:offerId/decline');
  assert.ok(handler);
  const result = await handler(
    { params: { offerId: 'offer_1' } },
    createReply(),
  );

  assert.equal(result.ok, true);
  assert.equal(result.status, 'declined');
  const declined = domainEventParams.find((params) => params[3] === 'offer.declined');
  assert.ok(declined);
  assert.equal(declined[10], 'offer.declined:offer_1');
  const eventPayload = JSON.parse(String(declined[5]));
  assert.equal(eventPayload.offerId, 'offer_1');
  assert.equal(eventPayload.buyerId, 'buyer_1');
  assert.equal(eventPayload.sellerId, 'seller_1');
  assert.equal(outboxDrainQueued, true);
});

test('the offer expiry helpers emit one offer.expired event per expired offer', async () => {
  // The HTTP sweep endpoint this test once drove was retired (zero callers —
  // the periodic reservation sweep owns offer expiry in-process and is
  // source-locked in offerLifecycleTransitions.test.ts). The behaviour worth
  // pinning is the shared helper pair the sweep runs: expireOverdueOffers
  // flips the overdue rows and appendOfferExpiredEvents emits exactly one
  // deduped offer.expired event per row, so both parties hear the lapse.
  const domainEventParams: unknown[][] = [];
  const client = {
    async query(sql: string, params?: unknown[]) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('INSERT INTO domain_outbox')) {
        domainEventParams.push(params ?? []);
        return { rowCount: 1, rows: [{ id: 'evt_offer_expired' }] };
      }
      if (normalized.startsWith("UPDATE listing_offers SET status = 'expired'")) {
        return {
          rowCount: 2,
          rows: [
            {
              id: 'offer_exp_1',
              listing_id: 'listing_1',
              buyer_id: 'buyer_1',
              seller_id: 'seller_1',
              offer_price_gbp: '80.00',
              conversation_id: null,
              expires_at: new Date(Date.now() - 60_000).toISOString(),
              offered_by_user_id: 'buyer_1',
              source: null,
            },
            {
              id: 'offer_exp_2',
              listing_id: 'listing_2',
              buyer_id: 'buyer_2',
              seller_id: 'seller_2',
              offer_price_gbp: '45.00',
              conversation_id: 'conversation_2',
              expires_at: new Date(Date.now() - 60_000).toISOString(),
              offered_by_user_id: 'seller_2',
              source: 'offer_to_likers',
            },
          ],
        };
      }
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };

  const queryable = client as unknown as Parameters<typeof expireOverdueOffers>[0];
  const expired = await expireOverdueOffers(queryable);
  assert.equal(expired.length, 2);
  // Same correlation the reservation sweep passes (the sweep is the caller,
  // not a request).
  await appendOfferExpiredEvents(queryable, expired, null);

  const expiredEvents = domainEventParams.filter((params) => params[3] === 'offer.expired');
  assert.equal(expiredEvents.length, 2);
  assert.deepEqual(
    expiredEvents.map((params) => params[10]).sort(),
    ['offer.expired:offer_exp_1', 'offer.expired:offer_exp_2'],
  );
  // The event carries the authorship so the drain's copy addresses the
  // right party for a seller-authored fan-out row.
  const fanoutEvent = expiredEvents.find((params) => params[10] === 'offer.expired:offer_exp_2');
  const fanoutPayload = JSON.parse(String(fanoutEvent?.[5]));
  assert.equal(fanoutPayload.offeredByUserId, 'seller_2');
  assert.equal(fanoutPayload.source, 'offer_to_likers');
});

test('Co-Own commerce policy exposes one versioned 20-unit boundary', () => {
  assert.match(COMMERCE_POLICY_VERSION, /^\d{4}-\d{2}-\d{2}\.\d+$/);
  assert.equal(COOWN_POLICY.maxIssuanceUnits, 20);
  assert.equal(COOWN_POLICY.maxOrderUnits, 20);
  assert.equal(COOWN_POLICY.maxBuyoutUnits, 20);
});

// The retired POST /offers/sweep-expired route's internal-service auth test
// is not re-homed here: that route was the only internal endpoint in the
// offers module and had zero callers (the periodic reservation sweep runs
// the same expiry logic in-process). The internal-service gate pattern it
// locked stays covered where a live route still uses it — the media worker
// boundary test below, and the Smart Sell evaluate rejection test in
// offerLifecycleTransitions.test.ts.

test('creator publish replays an existing idempotency key without allocating another revision', async () => {
  const { app, handlers } = createRouteHarness();
  const statements: string[] = [];
  const document = {
    id: 'doc_1',
    type: 'look',
    version: 1,
    canvas: {
      aspectRatio: 1,
      background: { type: 'color', value: '#000000' },
    },
    pages: [{
      id: 'page_1',
      layers: [{
        id: 'media_1',
        type: 'media',
        x: 0.5,
        y: 0.5,
        width: 1,
        height: 1,
        scale: 1,
        rotation: 0,
        zIndex: 0,
        locked: false,
        hidden: false,
        opacity: 1,
        payload: {
          mediaUri: 'https://cdn.example.test/media.jpg',
          mediaType: 'image',
          contentFit: 'cover',
          opacity: 1,
        },
      }],
    }],
    metadata: {
      title: 'Published look',
      caption: '',
      visibility: 'public',
      allowReplies: true,
      allowReactions: true,
      allowRemix: false,
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const client = {
    async query(sql: string) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push(normalized);
      // R102 role resolution runs before the document fetch — the owner
      // resolves from creator_id, no collaborator row needed.
      if (normalized.startsWith('SELECT creator_id FROM creator_documents')) {
        return { rowCount: 1, rows: [{ creator_id: 'creator_1' }] };
      }
      if (normalized.startsWith('SELECT creator_id, document_json')) {
        return {
          rowCount: 1,
          rows: [{ creator_id: 'creator_1', document_json: JSON.stringify(document) }],
        };
      }
      if (normalized.startsWith('SELECT id, revision_number')) {
        return { rowCount: 1, rows: [{ id: 'rev_3', revision_number: 3 }] };
      }
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  const db = {
    async connect() {
      return client;
    },
  } as unknown as Pool;

  registerCreatorDocumentRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'creator_1',
  });

  const handler = handlers.get('POST /creator/documents/:documentId/publish');
  assert.ok(handler);
  const result = await handler(
    {
      params: { documentId: 'doc_1' },
      body: { idempotencyKey: 'publish-key-0001' },
      headers: {},
    },
    createReply(),
  );

  assert.equal(result.ok, true);
  assert.equal(result.revisionNumber, 3);
  assert.equal(result.idempotentReplay, true);
  assert.equal(statements.some((sql) => sql.startsWith('INSERT INTO creator_document_revisions')), false);
  assert.equal(statements.at(-1), 'COMMIT');
});

test('published creator documents reject draft overwrite attempts', async () => {
  const { app, handlers } = createRouteHarness();
  const statements: string[] = [];
  const client = {
    async query(sql: string) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push(normalized);
      if (normalized.startsWith('SELECT creator_id FROM creator_documents')) {
        return { rowCount: 1, rows: [{ creator_id: 'creator_1' }] };
      }
      if (normalized.startsWith('SELECT creator_id, status, lock_version')) {
        return {
          rowCount: 1,
          rows: [{ creator_id: 'creator_1', status: 'published', lock_version: 4 }],
        };
      }
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  const db = {
    async connect() {
      return client;
    },
  } as unknown as Pool;
  registerCreatorDocumentRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'creator_1',
  });

  const handler = handlers.get('POST /creator/documents');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler({
    headers: { 'if-match': '"4"' },
    body: {
      id: 'doc_published',
      type: 'look',
      version: 1,
      canvas: {
        aspectRatio: 1,
        background: { type: 'color', value: '#000000' },
      },
      pages: [{ id: 'page_1', layers: [] }],
      metadata: {
        title: '',
        caption: '',
        visibility: 'public',
        allowReplies: true,
        allowReactions: true,
        allowRemix: false,
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  }, reply);

  assert.equal(reply.statusCode, 409);
  assert.equal(result.code, 'CREATOR_DOCUMENT_IMMUTABLE');
  assert.equal(statements.some((sql) => sql.startsWith('UPDATE creator_documents')), false);
  assert.equal(statements.at(-1), 'ROLLBACK');
});

test('creator document save rejects device-local media URIs', async () => {
  const { app, handlers } = createRouteHarness();
  let connected = false;
  const db = {
    async connect() {
      connected = true;
      return { async query() { return { rowCount: 0, rows: [] }; }, release() {} };
    },
  } as unknown as Pool;
  registerCreatorDocumentRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'creator_1',
  });

  const handler = handlers.get('POST /creator/documents');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler({
    headers: {},
    body: {
      id: 'doc_local_media',
      type: 'look',
      version: 1,
      canvas: {
        aspectRatio: 1,
        background: { type: 'color', value: '#000000' },
      },
      pages: [{
        id: 'page_1',
        layers: [{
          id: 'media_1',
          type: 'media',
          x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0,
          zIndex: 0, locked: false, hidden: false, opacity: 1,
          payload: {
            mediaUri: 'file:///private/device/photo.jpg',
            mediaType: 'image',
            contentFit: 'cover',
            opacity: 1,
          },
        }],
      }],
      metadata: {
        title: '',
        caption: '',
        visibility: 'public',
        allowReplies: true,
        allowReactions: true,
        allowRemix: false,
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  }, reply);

  // Rejected before any DB work — a local URI in the canonical row would be
  // unrenderable on every other device and for the publisher.
  assert.equal(reply.statusCode, 422);
  assert.equal(result.error, 'Document contains local media URIs');
  assert.equal(connected, false);
});

test('price alert evaluation emits one durable notification only when a threshold is crossed', async () => {
  const updates: unknown[][] = [];
  const client = {
    async query(sql: string, params?: unknown[]) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.includes('FROM price_alerts pa')) {
        return {
          rowCount: 2,
          rows: [
            {
              id: 'alert_crossed',
              user_id: 'user_1',
              trigger_price: '90.00',
              last_observed_price: '100.00',
              listing_title: 'Archive jacket',
            },
            {
              id: 'alert_not_crossed',
              user_id: 'user_2',
              trigger_price: '70.00',
              last_observed_price: '100.00',
              listing_title: 'Archive jacket',
            },
          ],
        };
      }
      if (normalized.startsWith('UPDATE price_alerts')) {
        updates.push(params ?? []);
      }
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  const db = {
    async connect() {
      return client;
    },
  } as unknown as Pool;
  const notifications: any[] = [];

  const outcome = await evaluatePriceAlertsForListing({
    db,
    listingId: 'listing_1',
    priceEventId: 42,
    previousPriceGbp: 100,
    newPriceGbp: 85,
    queueNotification: async (notification) => {
      notifications.push(notification);
      return 'notification_1';
    },
  });

  assert.deepEqual(outcome, { evaluated: 2, triggered: 1 });
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].userId, 'user_1');
  assert.equal(notifications[0].eventType, 'price_drop');
  assert.equal(notifications[0].idempotencyKey, 'price-alert:alert_crossed:event:42');
  assert.equal(updates.length, 2);
  assert.equal(updates[0][3], true);
  assert.equal(updates[1][3], false);
});

test('upload finalization ignores client metadata and verifies the canonical presign intent', async () => {
  process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';
  const { registerUploadRoutes } = await import('../routes/uploads.js');
  const { app, handlers } = createRouteHarness();
  const verified: unknown[][] = [];
  const canonical = {
    id: 'intent_1',
    object_key: 'listings/user_1/object.jpg',
    bucket: 'media',
    owner_id: 'user_1',
    folder: 'listings',
    file_name: 'object.jpg',
    content_type: 'image/jpeg',
    size_bytes: '2048',
    public_url: 'https://cdn.example.test/media/listings/user_1/object.jpg',
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    finalized_at: null,
  };
  const client = {
    async query(sql: string, _params?: unknown[]) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      // The pre-transaction intent read and any in-transaction refetch both
      // resolve to the canonical presign row.
      if (normalized.includes('FROM upload_intents')) {
        return { rowCount: 1, rows: [canonical] };
      }
      if (normalized.includes('FROM upload_finalizations')) {
        return { rowCount: 0, rows: [] };
      }
      if (normalized.startsWith('INSERT INTO upload_finalizations')) {
        return {
          rowCount: 1,
          rows: [{
            ...canonical,
            id: 'finalization_1',
            status: 'finalized',
            scope: 'listing_media',
            scope_ref_id: 'listing_1',
            head_checked_at: new Date().toISOString(),
            failure_reason: null,
            metadata: {},
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }],
        };
      }
      if (normalized.startsWith('INSERT INTO media_assets')) {
        return {
          rowCount: 1,
          rows: [{
            id: 'media_asset_1',
            status: 'integrity_verified',
            media_kind: 'image',
            canonical_url: null,
          }],
        };
      }
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  const db = {
    async connect() {
      return client;
    },
    // The route's pre-transaction phase (intent read, existing-finalization
    // read, S3 HEAD) runs pool-direct queries before db.connect() is called.
    async query(sql: string, params?: unknown[]) {
      return client.query(sql, params);
    },
  } as unknown as Pool;

  registerUploadRoutes({
    app,
    db,
    createApiError: (_code, message) => new Error(message),
    resolveAuthenticatedUserId: () => 'user_1',
    verifyUploadedObject: async (...args) => {
      verified.push(args);
    },
    // No Redis in the unit harness — the enqueue seam is stubbed so the
    // handler resolves instead of waiting on a broker connection.
    enqueueMediaIngest: async () => {},
  });

  const handler = handlers.get('POST /uploads/finalize');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler(
    {
      body: {
        objectKey: canonical.object_key,
        bucket: canonical.bucket,
        fileName: 'forged.exe',
        contentType: 'video/mp4',
        sizeBytes: 999_999,
        publicUrl: 'https://attacker.invalid/file',
        folder: 'uploads',
        scope: 'listing_media',
        scopeRefId: 'listing_1',
        metadata: {},
        verifyObject: false,
      },
    },
    reply,
  );

  assert.equal(result.ok, true);
  assert.equal(reply.statusCode, 201);
  assert.deepEqual(verified, [[canonical.object_key, canonical.content_type, 2048]]);
  assert.equal(result.finalization.fileName, canonical.file_name);
  assert.equal(result.finalization.contentType, canonical.content_type);
  assert.equal(result.finalization.sizeBytes, 2048);
  assert.equal(result.finalization.publicUrl, canonical.public_url);
  assert.equal(result.finalization.deliveryStatus, 'unmoderated_source_object');
  assert.deepEqual(result.mediaAsset, {
    id: 'media_asset_1',
    status: 'integrity_verified',
    mediaKind: 'image',
    canonicalUrl: null,
    publishable: false,
    processingRequired: true,
  });
});

test('media lifecycle never treats storage verification as publication approval', () => {
  assert.equal(mediaKindForContentType('image/jpeg'), 'image');
  assert.equal(mediaKindForContentType('video/mp4; codecs=h264'), 'video');
  assert.equal(mediaKindForContentType('application/pdf'), 'document');
  assert.throws(
    () => assertMediaAssetTransition('integrity_verified', 'published'),
    /MEDIA_INVALID_TRANSITION/,
  );

  const safe = resolveMediaProcessingOutcome({
    declaredContentType: 'image/jpeg',
    declaredSizeBytes: 2048,
    detectedContentType: 'image/jpeg',
    detectedSizeBytes: 2048,
    scanStatus: 'clean',
    moderationStatus: 'approved',
    processingSucceeded: true,
  });
  assert.equal(safe.status, 'publishable');
  assert.equal(safe.processingStatus, 'completed');

  const mismatched = resolveMediaProcessingOutcome({
    declaredContentType: 'image/jpeg',
    declaredSizeBytes: 2048,
    detectedContentType: 'image/png',
    detectedSizeBytes: 2048,
    scanStatus: 'clean',
    moderationStatus: 'approved',
    processingSucceeded: true,
  });
  assert.equal(mismatched.status, 'integrity_failed');
});

test('infected or moderation-rejected media cannot become publishable', () => {
  const infected = resolveMediaProcessingOutcome({
    declaredContentType: 'video/mp4',
    declaredSizeBytes: 4096,
    detectedContentType: 'video/mp4',
    detectedSizeBytes: 4096,
    scanStatus: 'infected',
    moderationStatus: 'approved',
    processingSucceeded: true,
  });
  assert.equal(infected.status, 'quarantined');
  assert.equal(infected.processingStatus, 'failed');

  const rejected = resolveMediaProcessingOutcome({
    declaredContentType: 'image/webp',
    declaredSizeBytes: 1024,
    detectedContentType: 'image/webp',
    detectedSizeBytes: 1024,
    scanStatus: 'clean',
    moderationStatus: 'rejected',
    processingSucceeded: true,
  });
  assert.equal(rejected.status, 'rejected');
});

test('media worker and orphan cleanup boundaries reject ordinary user authentication', async () => {
  const { registerMediaAssetRoutes } = await import('../routes/mediaAssets.js');
  const { app, handlers } = createRouteHarness();
  let connected = false;
  const db = {
    async connect() {
      connected = true;
      throw new Error('database must not be reached');
    },
  } as unknown as Pool;

  registerMediaAssetRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'ordinary_user',
    authorizeInternalServiceRequest: () => false,
    deleteStoredObject: async () => {
      throw new Error('storage must not be reached');
    },
  });

  for (const [route, body] of [
    ['POST /internal/media/processing/jobs/claim', { workerId: 'worker_1' }],
    ['POST /internal/media/orphans/cleanup', { workerId: 'worker_1' }],
  ] as const) {
    const handler = handlers.get(route);
    assert.ok(handler);
    const reply = createReply();
    const result = await handler({ headers: {}, body }, reply);
    assert.equal(reply.statusCode, 401);
    assert.equal(result.ok, false);
  }
  assert.equal(connected, false);
});

test('chat composer persistence rejects device-local attachment references', async () => {
  const { app, handlers } = createRouteHarness();
  let connected = false;
  const db = {
    async connect() {
      connected = true;
      throw new Error('database must not be reached');
    },
  } as unknown as Pool;
  registerChatComposerStateRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'user_1',
  });

  const handler = handlers.get('PUT /chat/conversations/:conversationId/composer-state');
  assert.ok(handler);
  await assert.rejects(
    handler({
      params: { conversationId: 'conversation_1' },
      body: {
        draftText: 'Draft',
        pendingAttachments: [{
          kind: 'image',
          objectKey: 'chat/user_1/photo.jpg',
          finalizationId: 'finalization_1',
          localUri: 'file:///private/device/photo.jpg',
        }],
      },
    }, createReply()),
  );
  assert.equal(connected, false);
});

test('chat composer persists only a finalized attachment owned by the conversation member', async () => {
  const { app, handlers } = createRouteHarness();
  const statements: string[] = [];
  const client = {
    async query(sql: string) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push(normalized);
      if (normalized.startsWith('SELECT 1 FROM chat_members')) {
        return { rowCount: 1, rows: [{ exists: 1 }] };
      }
      if (normalized.includes('FROM upload_finalizations finalization')) {
        return {
          rowCount: 1,
          rows: [{
            object_key: 'chat/user_1/photo.jpg',
            owner_id: 'user_1',
            status: 'finalized',
            scope: 'general',
            scope_ref_id: null,
            media_status: 'integrity_verified',
          }],
        };
      }
      if (normalized.startsWith('INSERT INTO chat_composer_state')) {
        return {
          rowCount: 1,
          rows: [{
            draft_text: 'Draft',
            reply_to_message_id: null,
            pending_attachments: [{
              kind: 'image',
              objectKey: 'chat/user_1/photo.jpg',
              finalizationId: 'finalization_1',
            }],
            active_bot_id: null,
            linked_listing_id: null,
            schema_version: 1,
            metadata: {},
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }],
        };
      }
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  const db = {
    async connect() {
      return client;
    },
  } as unknown as Pool;
  registerChatComposerStateRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'user_1',
  });

  const handler = handlers.get('PUT /chat/conversations/:conversationId/composer-state');
  assert.ok(handler);
  const result = await handler({
    params: { conversationId: 'conversation_1' },
    body: {
      draftText: 'Draft',
      pendingAttachments: [{
        kind: 'image',
        objectKey: 'chat/user_1/photo.jpg',
        finalizationId: 'finalization_1',
      }],
    },
  }, createReply());

  assert.equal(result.ok, true);
  assert.ok(
    statements.some((sql) =>
      sql.startsWith("UPDATE upload_finalizations SET scope = 'chat_attachment'")),
  );
  assert.equal(statements.at(-1), 'COMMIT');
});

test('AI deploy readiness rejects a non-admin caller before probing providers', async () => {
  const { registerAiTruthRoutes } = await import('../routes/aiTruth.js');
  const { app, handlers } = createRouteHarness();
  registerAiTruthRoutes({
    app,
    authorizeAdminRequest: () => false,
  });

  const handler = handlers.get('GET /ai/deploy-readiness');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler({ headers: {} }, reply);

  assert.equal(reply.statusCode, 403);
  assert.equal(result.code, 'AI_DEPLOY_READINESS_FORBIDDEN');
});

test('AI quota reservation uses one atomic Redis operation for both hourly limits', async () => {
  const { reserveAiUsageQuota } = await import('../lib/aiUsage.js');
  const calls: unknown[][] = [];
  const fakeRedis = {
    async eval(...args: unknown[]) {
      calls.push(args);
      return [1, 4, 9, 0, 0];
    },
  };
  const now = new Date('2026-07-28T12:15:00.000Z');

  const result = await reserveAiUsageQuota({
    userId: 'user_1',
    conversationId: 'conversation_1',
    now,
  }, fakeRedis);

  assert.equal(result.allowed, true);
  assert.equal(result.userCount, 4);
  assert.equal(result.conversationCount, 9);
  assert.equal(result.userRemaining, 26);
  assert.equal(result.conversationRemaining, 51);
  assert.equal(result.resetsAt, '2026-07-28T13:00:00.000Z');
  assert.equal(result.budgetExceeded, false);
  assert.equal(calls.length, 1);
  // Three keys: user quota, conversation quota, daily spend bucket (R113).
  assert.equal(calls[0][1], 3);
  assert.match(String(calls[0][2]), /ai:quota:user:user_1:2026-07-28T12/);
  assert.match(String(calls[0][3]), /ai:quota:conversation:conversation_1:2026-07-28T12/);
  assert.match(String(calls[0][4]), /ai:spend:daily:2026-07-28/);
});

test('AI quota reservation reports a daily-budget block distinctly from the rate quota', async () => {
  const { reserveAiUsageQuota } = await import('../lib/aiUsage.js');
  const fakeRedis = {
    async eval() {
      // allowed=0, userCount=2, conversationCount=3, dailySpend, budgetExceeded=1
      return [0, 2, 3, 999_000_000, 1];
    },
  };

  const result = await reserveAiUsageQuota({
    userId: 'user_1',
    conversationId: 'conversation_1',
    now: new Date('2026-07-28T12:15:00.000Z'),
  }, fakeRedis);

  assert.equal(result.allowed, false);
  assert.equal(result.budgetExceeded, true);
  assert.equal(result.dailySpendMicrousd, 999_000_000);
  // Rate-quota remainders still report truthfully (not zeroed by the budget block).
  assert.equal(result.userRemaining, 28);
});

test('backend source content carries no double-encoded currency or mojibake punctuation', () => {
  // The validation sweep found UTF-8 copy read as cp1252 and re-encoded:
  // double-encoded currency/symbols carry the U+00C2 (A-circumflex) prefix
  // (£, §, ·), accented letters carry the U+00C3 prefix, and punctuation
  // carries the U+00E2 prefix — the em-dash/quote family (U+00E2 U+20AC),
  // arrows (U+00E2 U+2020) and the >=/<= family (U+00E2 U+2030). None of
  // these sequences can be legitimate content, so a regression is
  // corruption, full stop. The sequences are spelled as escapes so this
  // lock never contains the corruption it forbids.
  //
  // Comment segments are excluded deliberately: the box-drawing section
  // chrome (U+00E2 U+201D …) is a separate cosmetic class this lock does
  // not gate, and a line-level comment cut keeps the lock
  // false-positive-free while covering every string position — response
  // copy, notification bodies, email bodies, persisted notes, and log
  // lines alike.
  const banned = ['\u00c2', '\u00c3', '\u00e2\u20ac', '\u00e2\u2020', '\u00e2\u2030'];
  const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const offenders: string[] = [];

  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const entryPath = path.join(dir, entry);
      if (statSync(entryPath).isDirectory()) {
        walk(entryPath);
        continue;
      }
      if (!entry.endsWith('.ts')) continue;
      const lines = readFileSync(entryPath, 'utf8').split('\n');
      lines.forEach((line, index) => {
        const trimmed = line.replace(/^[ \t]+/, '');
        if (
          trimmed.startsWith('//')
          || trimmed.startsWith('/*')
          || trimmed.startsWith('*')
        ) {
          return;
        }
        // Scan only the code segment — anything from the first inline
        // comment marker onward is comment chrome, not content.
        const codeEnd = Math.min(
          line.indexOf('//') === -1 ? line.length : line.indexOf('//'),
          line.indexOf('/*') === -1 ? line.length : line.indexOf('/*'),
        );
        const code = line.slice(0, codeEnd);
        for (const sequence of banned) {
          if (code.includes(sequence)) {
            offenders.push(
              `${path.relative(srcRoot, entryPath)}:${index + 1} contains ${JSON.stringify(sequence)}`,
            );
          }
        }
      });
    }
  };
  walk(srcRoot);

  assert.deepEqual(
    offenders,
    [],
    'double-encoded currency or mojibake punctuation reappeared in backend source content',
  );
});
