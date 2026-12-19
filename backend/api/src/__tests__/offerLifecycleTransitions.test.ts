/**
 * offerLifecycleTransitions — regression coverage for the offer-lifecycle
 * truthfulness wave:
 *
 *  1. executeOfferAcceptance performs the FULL durable transition (order +
 *     reservation + offer flip + sibling declines + listing pause +
 *     offer.accepted + order_events) — the Smart Sell auto-accept path
 *     previously only stamped metadata and dead-lettered.
 *  2. mapRow computes effective status: a 'pending' row past expires_at
 *     must read 'expired' — reads must not claim an overdue offer is
 *     actionable — and it carries the checkout hold an accepted offer owns
 *     (three nulls when the offer never placed an order).
 *  3. offerStatusFilterClause keeps filtered lists consistent with that
 *     computed status (pending excludes overdue; expired includes them).
 *  4. executeOfferAcceptance authors the hold deadline from the database clock
 *     and the same TTL knob POST /orders uses, so one clock sets a window the
 *     database then measures against itself.
 *  5. Source-level guards for the seams that can't be faked cheaply:
 *     participant-scoped realtime topics, authorship-aware notification
 *     recipients, Smart Sell expiry/away guards, conversation membership
 *     validation, the 23505 idempotent-replay race, and the offers list reads
 *     carrying liveness, the hold, and their own instant in one statement.
 *  6. The offer-notification routing matrix (conversation → Chat, no
 *     conversation → the Offers segment that contains the row for the
 *     recipient) and the fan-out copy contract: the terminal events carry
 *     the offer_to_likers discriminator so a seller's private offer is
 *     never announced as a counter-offer.
 *  7. The offers list read pages by keyset cursor (updated_at, id) with a
 *     truthful LIMIT+1 hasMore, rejects a malformed cursor instead of
 *     restarting from page 1, and honours the 'closed' family filter —
 *     the exact complement of 'pending', decided by the same predicate
 *     mapRow derives a row's status from.
 *  8. Smart Sell's counter deadline is anchored by Postgres (an INTERVAL
 *     over NOW()), never by the host clock, and the offer.countered event
 *     carries the deadline as the database wrote it.
 *  9. A reprice re-anchors the listing's Smart Sell policy in the same
 *     transaction that cancels its offers: the gradual counter then anchors
 *     on the LIVE price (midpoint toward £50, not a stale £100), and a
 *     floor the new price breaks pauses the policy — fail-closed.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import Fastify from 'fastify';
import type { Pool, QueryResultRow } from 'pg';
import { ZodError } from 'zod';

import { executeOfferAcceptance } from '../lib/offerAcceptance.js';
import { config } from '../config.js';
import {
  offerNotificationRoute,
  resolveOfferAcceptedNotice,
  resolveOfferCancelledNotice,
} from '../workers/handlers/outboxDrainHandler.js';
import {
  mapRow,
  offerStatusFilterClause,
  encodeOfferListCursor,
  decodeOfferListCursor,
  registerListingOfferRoutes,
  type ListingOfferRow,
} from '../routes/listingOffers.js';
import {
  registerSmartSellPolicyRoutes,
  resyncSmartSellPoliciesForListing,
} from '../routes/smartSellPolicy.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(here, '..');
const repoSrc = (rel: string) =>
  readFileSync(path.join(srcRoot, rel), 'utf8').replace(/\s+/g, ' ');

interface FakeResult {
  rows: Record<string, unknown>[];
  rowCount?: number;
}

function fakeClient(handlers: Array<{ match: string; result: FakeResult }>) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const query = async <T = unknown>(text: string, params?: unknown[]) => {
    calls.push({ text, params });
    const normalized = text.replace(/\s+/g, ' ');
    const handler = handlers.find((h) => normalized.includes(h.match));
    const result = handler?.result ?? { rows: [], rowCount: 0 };
    return { rows: result.rows, rowCount: result.rowCount ?? result.rows.length } as {
      rows: T[];
      rowCount: number;
    };
  };
  return { calls, query };
}

// ── executeOfferAcceptance ──────────────────────────────────────────────────

test('executeOfferAcceptance creates order + reservation + sibling declines + events', async () => {
  const { calls, query } = fakeClient([
    // The database clock, deliberately a different instant from the host's. The
    // reservation deadline has to come from this value, not from Date.now():
    // `expires_at` is judged by Postgres (`status = 'active' AND expires_at <=
    // NOW()`) and enforced by the pay path, so an app-server-authored deadline
    // is a second clock setting a window the database measures on its own.
    {
      match: 'SELECT NOW()::timestamptz AS now',
      result: { rows: [{ now: '2020-01-01 00:00:00.000+00' }] },
    },
    {
      // Sibling sweep returns one SELLER-authored counter — its event must
      // carry offeredByUserId so the drain notifies the seller, not the buyer.
      match: "SET status = 'declined'",
      result: {
        rows: [{
          id: 'offer_sibling',
          buyer_id: 'buyer_2',
          offer_price_gbp: '40.00',
          conversation_id: null,
          offered_by_user_id: 'seller_1',
        }],
      },
    },
    { match: 'INSERT INTO domain_outbox', result: { rows: [{ id: 'evt_x' }] } },
  ]);

  const client = { query } as unknown as Parameters<typeof executeOfferAcceptance>[0];
  const result = await executeOfferAcceptance(client, {
    offerId: 'offer_1',
    listingId: 'listing_1',
    buyerId: 'buyer_1',
    sellerId: 'seller_1',
    offerPriceGbp: 50,
    actorUserId: 'seller_1',
    correlationId: 'req_1',
    calculatePlatformChargeGbp: (s) => Math.round(s * 0.1 * 100) / 100,
  });

  assert.ok(result.orderId.startsWith('ord_offer_'));
  assert.ok(result.reservationId.startsWith('lres_'));
  assert.equal(result.subtotalGbp, 50);
  assert.equal(result.platformChargeGbp, 5);
  assert.equal(result.totalGbp, 55);

  const normalized = calls.map((c) => c.text.replace(/\s+/g, ' '));

  // Order row binds buyer + seller + listing with the offer quote.
  const orderInsert = calls[normalized.findIndex((t) => t.includes('INSERT INTO orders'))];
  assert.ok(orderInsert, 'order insert missing');
  assert.deepEqual(
    [orderInsert.params?.[1], orderInsert.params?.[2], orderInsert.params?.[3]],
    ['buyer_1', 'seller_1', 'listing_1'],
  );

  // Reservation binds the offer to the new order.
  const reservationInsert = calls[
    normalized.findIndex((t) => t.includes('INSERT INTO listing_checkout_reservations'))
  ];
  assert.ok(reservationInsert, 'reservation insert missing');
  assert.equal(reservationInsert.params?.[1], 'offer_1');
  assert.equal(reservationInsert.params?.[5], result.orderId);

  // The hold deadline is authored from the database clock the fake returned
  // (2020-01-01), offset by the one TTL knob POST /orders also uses. A host
  // `Date.now()` here would land in 2026 and fail this.
  const expectedExpiry = new Date(
    Date.parse('2020-01-01T00:00:00.000Z') + config.checkoutReservationTtlSeconds * 1000,
  ).toISOString();
  assert.equal(result.reservationExpiresAt, expectedExpiry);
  assert.equal(reservationInsert.params?.[6], expectedExpiry);
  assert.equal(
    orderInsert.params?.[7],
    expectedExpiry,
    'the order row and the reservation row must carry the same hold deadline',
  );

  // Offer flipped to accepted with order + reservation linkage.
  assert.ok(
    normalized.some((t) => t.includes("SET status = 'accepted'")),
    'offer accept flip missing',
  );

  // Listing paused with checkout_reservation provenance (never an
  // unscoped pause the sweeper could mis-restore).
  const pause = calls[normalized.findIndex((t) => t.includes('UPDATE listings'))];
  assert.ok(pause?.text.includes("pause_source = 'checkout_reservation'"));

  // Outbox events: offer.accepted + one offer.sibling_declined per loser.
  const outboxCalls = calls.filter((c) => c.text.includes('INSERT INTO domain_outbox'));
  const eventTypes = outboxCalls.map((c) => c.params?.[3]);
  assert.ok(eventTypes.includes('offer.accepted'));
  assert.ok(eventTypes.includes('offer.sibling_declined'));

  // The sibling event must carry the real author so the drain notifies the
  // seller whose counter lost — not the buyer of the winning negotiation.
  const siblingEvent = outboxCalls.find((c) => c.params?.[3] === 'offer.sibling_declined');
  const siblingPayload = JSON.parse(siblingEvent?.params?.[5] as string);
  assert.equal(siblingPayload.offeredByUserId, 'seller_1');
  assert.equal(siblingPayload.buyerId, 'buyer_2');
  assert.equal(siblingPayload.acceptedOfferId, 'offer_1');
  assert.equal(siblingPayload.orderId, result.orderId);

  // Order events: order.created + payment.required, deduped.
  const orderEvents = calls.find((c) => c.text.includes('INSERT INTO order_events'));
  assert.ok(orderEvents, 'order_events insert missing');
  assert.ok(orderEvents.text.includes('order.created'));
  assert.ok(orderEvents.text.includes('payment.required'));
});

test("executeOfferAcceptance carries the accepted offer's authorship on the offer.accepted event", async () => {
  const { calls, query } = fakeClient([
    {
      match: 'SELECT NOW()::timestamptz AS now',
      result: { rows: [{ now: '2020-01-01 00:00:00.000+00' }] },
    },
    { match: 'INSERT INTO domain_outbox', result: { rows: [{ id: 'evt_x' }] } },
  ]);

  const client = { query } as unknown as Parameters<typeof executeOfferAcceptance>[0];
  await executeOfferAcceptance(client, {
    offerId: 'offer_1',
    listingId: 'listing_1',
    buyerId: 'buyer_1',
    sellerId: 'seller_1',
    offerPriceGbp: 45,
    // The buyer accepted the seller's fan-out private offer — the accept
    // route passes the row's authorship and the discriminator it read.
    actorUserId: 'buyer_1',
    offeredByUserId: 'seller_1',
    source: 'offer_to_likers',
    calculatePlatformChargeGbp: (s) => Math.round(s * 0.1 * 100) / 100,
  });

  const acceptedEvent = calls.find(
    (c) => c.text.includes('INSERT INTO domain_outbox') && c.params?.[3] === 'offer.accepted',
  );
  assert.ok(acceptedEvent, 'offer.accepted event missing');
  const payload = JSON.parse(acceptedEvent.params?.[5] as string) as {
    subtotalGbp: number;
    offeredByUserId?: string;
    source?: string;
  };
  // The authorship rides on the terminal event — without it the drain can
  // only fall back to the buyer-authored default and misattribute the copy.
  assert.equal(payload.offeredByUserId, 'seller_1');
  assert.equal(payload.source, 'offer_to_likers');

  // Fed these fields, the copy resolver addresses the buyer as the ACCEPTING
  // party and names the seller's private offer — never "your offer".
  const notice = resolveOfferAcceptedNotice({
    buyerId: 'buyer_1',
    sellerId: 'seller_1',
    subtotalGbp: payload.subtotalGbp,
    offeredByUserId: payload.offeredByUserId,
    source: payload.source,
  });
  assert.equal(
    notice.buyerBody,
    "You accepted the seller's £45.00 private offer. Complete checkout before the reservation expires.",
  );
});

// ── mapRow computed status ──────────────────────────────────────────────────

function baseRow(overrides: Partial<ListingOfferRow>): ListingOfferRow {
  return {
    id: 'offer_1',
    listing_id: 'listing_1',
    buyer_id: 'buyer_1',
    seller_id: 'seller_1',
    offer_price_gbp: '50.00',
    original_price_gbp: '80.00',
    counter_round: 0,
    status: 'pending',
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
    // Postgres answers this for every read that maps an offer
    // (`(status = 'pending' AND expires_at <= NOW())::boolean`); a fixture has
    // to carry the same answer the row would carry.
    expired_now: false,
    accepted_at: null,
    declined_at: null,
    expired_at: null,
    cancelled_at: null,
    conversation_id: null,
    parent_offer_id: null,
    metadata: null,
    offered_by_user_id: 'buyer_1',
    order_id: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

test('mapRow reports expiry from the database answer, not from a second clock', () => {
  const overdue = mapRow(baseRow({ expired_now: true }));
  assert.equal(overdue.status, 'expired');

  const live = mapRow(baseRow({}));
  assert.equal(live.status, 'pending');

  // The projection is defined over `status = 'pending'` rows only, so a
  // persisted terminal state can never be rewritten by the read path.
  const accepted = mapRow(baseRow({ status: 'accepted', expired_now: false }));
  assert.equal(accepted.status, 'accepted');

  // The offers path must not judge liveness against the Node process clock at
  // all: `NOW()` in the sweep, the list filters and the mutation guards is one
  // instant, and a host clock ahead of it would expire offers the same request
  // still returned from a `status=pending` filter.
  const routes = repoSrc('routes/listingOffers.ts');
  assert.ok(
    routes.includes("((status = 'pending' AND expires_at <= NOW()))::boolean AS expired_now"),
    'liveness must be projected by the same statement that reads the offer',
  );
  assert.ok(
    !/Date\.parse\([^)]*expires_at\)[\s\S]{0,40}Date\.now\(\)/.test(routes),
    'no offer liveness decision may read the host clock',
  );
});

// Source-level guard (the convention this file's header documents for seams
// that are not cheap to fake): an offers list read must carry, in one
// statement, the offer's own liveness answer, the checkout hold its acceptance
// created, and the instant both were computed at. Those three are exactly what
// the app renders and counts down against; split them across statements or
// across clocks and a second authority is back in charge of what a row means.
test('offers list reads carry liveness, the checkout hold, and their own instant', () => {
  const routes = repoSrc('routes/listingOffers.ts');
  const projection = 'SELECT id, listing_id, buyer_id, seller_id,';
  const facts = [
    "((status = 'pending' AND expires_at <= NOW()))::boolean AS expired_now",
    'NOW()::text AS server_now',
    "(r.status = 'active' AND r.expires_at <= NOW()) AS reservation_expired",
    'checkout_hold.reservation_expired::boolean AS reservation_expired',
    'TO_CHAR(checkout_hold.reservation_expires_at AT TIME ZONE',
  ];

  for (const marker of [
    'checkout_hold ON TRUE WHERE listing_id = $1',
    'checkout_hold ON TRUE WHERE (buyer_id = $1 OR seller_id = $1)',
  ]) {
    const at = routes.indexOf(marker);
    assert.ok(at >= 0, `offers list read ${marker} not found`);
    const start = routes.lastIndexOf(projection, at);
    assert.ok(start >= 0 && start < at, `${marker} is not served by an offer read`);
    const statement = routes.slice(start, at + marker.length);
    for (const fact of facts) {
      assert.ok(statement.includes(fact), `${marker} is missing ${fact}`);
    }
  }

  assert.equal(
    (routes.match(/serverNow: firstRow \? toIsoUtc\(firstRow\.server_now\) : null/g) ?? []).length,
    2,
    'neither offers list response hands the instant back to the app',
  );
});

test('mapRow hands clients ISO-8601 timestamps, never Postgres ::text', () => {
  // The offers reads cast with `::text`, which Postgres renders as
  // '2026-07-28 12:34:56.789+00'. Hermes parses that as NaN, so the offer
  // countdown, the chat card and the accepted-offer checkout would each silently
  // lose the deadline they are built to show. The chat-card path already formats
  // with TO_CHAR(... AT TIME ZONE 'UTC') and the order read path converts
  // checkout_expires_at to ISO; offers go through mapRow, so the same guarantee
  // is asserted here.
  const pgText = '2026-07-28 12:34:56.789+00';
  const isoShape = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  const mapped = mapRow(baseRow({ expires_at: pgText, created_at: pgText }));
  assert.match(mapped.expiresAt, isoShape);
  assert.match(mapped.createdAt, isoShape);
  assert.equal(Number.isNaN(Date.parse(mapped.expiresAt)), false);
  // A value this server cannot parse is passed through, not invented.
  assert.equal(mapRow(baseRow({ expires_at: 'not a deadline' })).expiresAt, 'not a deadline');
});

test('mapRow carries the checkout hold an accepted offer owns, and nothing when there is none', () => {
  // An offer that never placed an order has no hold, and the payload must say
  // that rather than imply one: "no reservation" and "the reservation is live"
  // are different facts to a client.
  const none = mapRow(baseRow({ status: 'accepted' }));
  assert.equal(none.reservationStatus, null);
  assert.equal(none.reservationExpiresAt, null);
  assert.equal(none.reservationExpired, null);

  // The hold deadline arrives through the same cast the offer's own timestamps
  // do, so it leaves through the same ISO guarantee.
  const held = mapRow({
    ...baseRow({ status: 'accepted' }),
    reservation_status: 'active',
    reservation_expires_at: '2026-07-28 12:34:56.789+00',
    reservation_expired: false,
  });
  assert.equal(held.reservationStatus, 'active');
  assert.match(held.reservationExpiresAt!, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.equal(held.reservationExpired, false);

  // A hold the database says has lapsed stays lapsed in the payload. The offer
  // itself still reads 'accepted' — 'expired_now' only ever applies to pending
  // rows — so the hold facts are the only thing that tells a reader the deal is
  // no longer standing.
  const lapsed = mapRow({
    ...baseRow({ status: 'accepted' }),
    reservation_status: 'active',
    reservation_expires_at: '2026-07-28T12:34:56.789Z',
    reservation_expired: true,
  });
  assert.equal(lapsed.status, 'accepted');
  assert.equal(lapsed.reservationExpired, true);
});

test('mapRow defaults offeredByUserId to the buyer on legacy rows', () => {
  const row = mapRow(baseRow({ offered_by_user_id: null }));
  assert.equal(row.offeredByUserId, 'buyer_1');
});

// ── offerStatusFilterClause ─────────────────────────────────────────────────

test('offerStatusFilterClause aligns filters with computed status', () => {
  const pendingParams: unknown[] = [];
  const pendingClause = offerStatusFilterClause('pending', pendingParams);
  assert.ok(pendingClause.includes("status = 'pending'"));
  assert.ok(pendingClause.includes('expires_at > NOW()'));
  assert.equal(pendingParams.length, 0);

  const expiredParams: unknown[] = [];
  const expiredClause = offerStatusFilterClause('expired', expiredParams);
  assert.ok(expiredClause.includes("status = 'expired'"));
  assert.ok(expiredClause.includes("status = 'pending' AND expires_at <= NOW()"));

  const acceptedParams: unknown[] = [];
  const acceptedClause = offerStatusFilterClause('accepted', acceptedParams);
  assert.ok(acceptedClause.includes('status = $1'));
  assert.deepEqual(acceptedParams, ['accepted']);

  assert.equal(offerStatusFilterClause(undefined, []), '');
});

// ── Source-level seam guards ────────────────────────────────────────────────

test('offer realtime publishes are participant-scoped, never listing topics', () => {
  const drain = repoSrc('workers/handlers/outboxDrainHandler.ts');
  assert.ok(
    drain.includes('topic: `chat.user:${userId}`'),
    'offer events must publish on chat.user topics',
  );
  assert.ok(
    !drain.includes('topic: `listing:'),
    'offer events must not publish on public listing topics',
  );
});

test('drain routes cancel/expire/sibling notifications to the right party', () => {
  const drain = repoSrc('workers/handlers/outboxDrainHandler.ts');
  // Buyer-initiated cancel notifies the seller, not the actor.
  assert.ok(drain.includes('cancelledByUserId === payload.buyerId'));
  // Expiry + sibling-decline notify the offer AUTHOR (seller-authored
  // counters must not land on the buyer as "your offer").
  assert.ok(drain.includes('payload.offeredByUserId ?? payload.buyerId'));
  // Smart Sell decisions drain instead of dead-lettering.
  assert.ok(drain.includes("event.eventType.startsWith('smart_sell_decision.')"));
  // Lapsed accepted-offer checkouts notify BOTH parties.
  assert.ok(drain.includes("event.eventType === 'offer.checkout_expired'"));
});

test('listing.price_changed invalidates pending offers via offer.cancelled', () => {
  const drain = repoSrc('workers/handlers/outboxDrainHandler.ts');
  // R35: a reprice must not leave pending offers actionable — they were
  // negotiated against the previous price. The drain branch cancels them
  // (an existing terminal status) and emits the standard offer.cancelled
  // event so notification, realtime and chat-card flip reuse one path.
  const priceBranch = drain.slice(
    drain.indexOf("event.eventType === 'listing.price_changed'"),
    drain.indexOf("event.eventType === 'offer.accepted'"),
  );
  assert.ok(
    priceBranch.includes('UPDATE listing_offers')
      && priceBranch.includes("SET status = 'cancelled'")
      && priceBranch.includes("AND status = 'pending'"),
    'price_changed must cancel pending offers on the listing',
  );
  assert.ok(
    priceBranch.includes("eventType: 'offer.cancelled'"),
    'cancelled offers must emit offer.cancelled so the fan-out is uniform',
  );
  assert.ok(
    priceBranch.includes("cancellationReason: 'listing_terms_changed'"),
    'the cancel reason must be terms-changed, not listing_unavailable',
  );
  // Buyer-facing copy must not claim the listing is gone or that the
  // seller pressed cancel — it must name the price change.
  assert.ok(
    drain.includes("payload.cancellationReason === 'listing_terms_changed'")
      && drain.includes('price changed'),
    'offer.cancelled copy must explain the material change',
  );
});

test('smart sell evaluate guards expiry and seller-away before binding', () => {
  const smartSell = repoSrc('routes/smartSellPolicy.ts');
  assert.ok(
    smartSell.includes("((status = 'pending' AND expires_at <= NOW()))::boolean AS expired_now")
      && smartSell.includes('if (offer.expired_now)'),
    'expired offers must not be auto-accepted, and the decision must be the database\'s — '
      + 'automation and the expiry sweep must answer from one clock',
  );
  assert.ok(
    smartSell.includes('fetchSellerAwayState'),
    'away sellers must not be bound by automation',
  );
  assert.ok(
    smartSell.includes('getSellerReach'),
    'suspended sellers must not be auto-bound — same SELLER_RESTRICTED gate as manual accept',
  );
  assert.ok(
    smartSell.includes('executeOfferAcceptance'),
    'smart sell accept must run the real durable transition',
  );
  assert.ok(
    smartSell.includes('emitOrderCommerceCard'),
    'auto-accept must emit the order commerce card post-commit',
  );
});

test('offer routes keep the hardened mutation contract', () => {
  const routes = repoSrc('routes/listingOffers.ts');
  // Concurrent same-key requests recover the committed winner instead of 500.
  assert.ok(routes.includes('23505'));
  // Client-supplied conversation ids are validated against membership.
  assert.ok(routes.includes('chat_members'));
  // Author cannot accept their own offer (seller self-accept poison).
  assert.ok(routes.includes('OFFER_AUTHOR_CANNOT_ACCEPT'));
  // Deadlock/serialization conflicts surface as retryable 409s.
  assert.ok(routes.includes('OFFER_CONFLICT'));
});

test('accept idempotent replay only expires truly terminal reservations', () => {
  const routes = repoSrc('routes/listingOffers.ts');
  // A 'converted' or 'paid' reservation means checkout completed — the
  // accept replay must return the bound checkout payload, not expire a
  // paid order's offer. The whitelist must name the terminal statuses.
  assert.ok(
    routes.includes("['expired', 'cancelled', 'released'].includes(reservation.rows[0].status)"),
    'replay self-heal must whitelist terminal reservation statuses, not blacklist active',
  );
});

test('checkout sweep covers trigger-flipped offers and pending-offer lapses', () => {
  const index = repoSrc('index.ts');
  // Non-sweep cancel paths flip the bound offer via the reconcile trigger
  // with no domain event — the sweep must emit offer.checkout_expired for
  // them or the lapse is silent.
  assert.ok(
    index.includes("o.metadata->>'checkoutStatus' IN ('cancelled', 'payment_failed')"),
    'sweep must find trigger-flipped offers missing their checkout_expired event',
  );
  // Pending offers that lapse with no mutation traffic must still notify —
  // expireOverdueOffers + appendOfferExpiredEvents run inside the sweep.
  assert.ok(
    index.includes('expireOverdueOffers(client)') && index.includes('appendOfferExpiredEvents(client'),
    'sweep must expire overdue pending offers and emit their events',
  );
});

test('offers-to-likers route is seller-scoped, liker-sourced, and idempotent', () => {
  const routes = repoSrc('routes/listingOffers.ts');
  assert.ok(
    routes.includes("'/listings/:listingId/offers-to-likers'"),
    'offer-to-likers route missing',
  );
  // Seller-scoped: only the listing owner may fan out.
  assert.ok(routes.includes('Only the listing owner can send offers to likers'));
  // Likers come from the wishlist heart (user_saved_listings, migration
  // 306) — the product's real "like" — not a fabricated source.
  assert.ok(routes.includes("usl.list = 'wishlist'"));
  // A liker already holding a live pending offer is skipped, not clobbered.
  assert.ok(routes.includes("o.status = 'pending'"));
  // Fan-out is capped per batch.
  assert.ok(routes.includes('MAX_LIKERS_PER_BATCH'));
  // Batch idempotency: offerBatchKey in metadata + row-level conflict
  // dedup on (offered_by_user_id, idempotency_key).
  assert.ok(routes.includes("metadata->>'offerBatchKey'"));
  assert.ok(routes.includes('ON CONFLICT DO NOTHING'));
});

test('drain notifies the liker for seller-authored offer.created events', () => {
  const drain = repoSrc('workers/handlers/outboxDrainHandler.ts');
  // offer.created with offeredByUserId === sellerId (offer-to-likers) must
  // land on the buyer — the liker is the one who responds. Telling the
  // seller "you got an offer" about their own send would be false.
  assert.ok(drain.includes('payload.offeredByUserId === payload.sellerId'));
  assert.ok(drain.includes('sellerAuthored ? payload.buyerId : payload.sellerId'));
  // Buyer-authored notification keys keep their historical shape.
  assert.ok(drain.includes('offer_created_${sellerAuthored ? \'buyer\' : \'seller\'}'));
});

test('offer chat card emits ISO expiresAt, not raw Postgres text', () => {
  const cards = repoSrc('lib/offerChatCards.ts');
  // Raw expires_at::text ('2026-07-28 12:34:56.789+00') parses to NaN on
  // Hermes — expired offers kept live Accept buttons on Android.
  assert.ok(
    cards.includes("TO_CHAR(o.expires_at AT TIME ZONE 'UTC'"),
    'expiresAt must be formatted as ISO-8601 at the source',
  );
  assert.ok(
    !cards.includes('o.expires_at::text'),
    'raw Postgres ::text timestamp must not reach the card payload',
  );
});

// ── Notification routing matrix ─────────────────────────────────────────────

test('offer notifications deep-link to the actionable surface', () => {
  // Conversation exists → the thread: the listing context bar renders the
  // live offer state there, and the partner is the counterparty.
  assert.deepEqual(
    offerNotificationRoute({
      conversationId: 'conv_1',
      recipientUserId: 'buyer_1',
      counterpartyUserId: 'seller_1',
      listingId: 'listing_1',
      offeredByUserId: 'buyer_1',
    }),
    { screen: 'Chat', params: { conversationId: 'conv_1', partnerUserId: 'seller_1' } },
  );

  // No conversation — every offer-to-likers fan-out row carries
  // conversation_id NULL — the destination is the Offers list, scoped to
  // the listing, on the segment that contains the row FOR THE RECIPIENT.
  // The buyer receiving the seller's private offer lands on Received:
  // "The seller sent you a private offer" must not dead-end on a product
  // page with no offer affordance.
  assert.deepEqual(
    offerNotificationRoute({
      conversationId: null,
      recipientUserId: 'buyer_1',
      counterpartyUserId: 'seller_1',
      listingId: 'listing_1',
      offeredByUserId: 'seller_1',
    }),
    { screen: 'Offers', params: { listingId: 'listing_1', segment: 'received' } },
  );

  // The author lands on their own send — the seller's fan-out row and a
  // seller's counter are rows the seller authored.
  assert.deepEqual(
    offerNotificationRoute({
      conversationId: undefined,
      recipientUserId: 'seller_1',
      counterpartyUserId: 'buyer_1',
      listingId: 'listing_1',
      offeredByUserId: 'seller_1',
    }),
    { screen: 'Offers', params: { listingId: 'listing_1', segment: 'sent' } },
  );

  // A buyer's own offer with no thread: the SELLER is notified and lands
  // on Received — the offer's actionable home, not the product page.
  assert.deepEqual(
    offerNotificationRoute({
      conversationId: null,
      recipientUserId: 'seller_1',
      counterpartyUserId: 'buyer_1',
      listingId: 'listing_1',
      offeredByUserId: 'buyer_1',
    }),
    { screen: 'Offers', params: { listingId: 'listing_1', segment: 'received' } },
  );

  // The seller-authored conversation-targeted private offer ('private_offer'
  // rows): composed from the thread, so the buyer's notification deep-links
  // back to it — the same thread the in-thread offer card lands in.
  assert.deepEqual(
    offerNotificationRoute({
      conversationId: 'conv_9',
      recipientUserId: 'buyer_1',
      counterpartyUserId: 'seller_1',
      listingId: 'listing_1',
      offeredByUserId: 'seller_1',
    }),
    { screen: 'Chat', params: { conversationId: 'conv_9', partnerUserId: 'seller_1' } },
  );

  // …and with no thread on the row (the API caller omitted conversationId):
  // the buyer lands on Offers · Received — the segment that holds the
  // seller's private offer for them, per the authorship-keyed split.
  assert.deepEqual(
    offerNotificationRoute({
      conversationId: null,
      recipientUserId: 'buyer_1',
      counterpartyUserId: 'seller_1',
      listingId: 'listing_1',
      offeredByUserId: 'seller_1',
    }),
    { screen: 'Offers', params: { listingId: 'listing_1', segment: 'received' } },
  );
});

// ── Fan-out discriminator + private-offer copy ──────────────────────────────

test('terminal offer events carry the fan-out discriminator', () => {
  // The drain's copy can only tell a seller's fan-out private offer from
  // a counter-offer when the terminal event carries the same
  // 'offer_to_likers' discriminator offer.created always has. Every
  // emitter of the terminal events reads it off the row's metadata.
  const routes = repoSrc('routes/listingOffers.ts');
  assert.ok(
    routes.includes("metadata->>'source' AS source"),
    'decline/cancel/expiry reads must project metadata.source',
  );
  const commandService = repoSrc('lib/listingCommandService.ts');
  assert.ok(
    commandService.includes("metadata->>'source' AS source"),
    'listing delete/mark-sold cancels must carry the discriminator',
  );
  const acceptance = repoSrc('lib/offerAcceptance.ts');
  assert.ok(
    acceptance.includes("metadata->>'source' AS source"),
    'first-accept-wins sibling declines must carry the discriminator',
  );
  const drain = repoSrc('workers/handlers/outboxDrainHandler.ts');
  assert.ok(
    drain.includes("metadata->>'source' AS source"),
    'the reprice cancel must carry the discriminator',
  );
  // The payloads hand it to the drain under the additive `source` key.
  assert.ok(routes.includes('source: offer.source ?? undefined'));
  assert.ok(commandService.includes('source: cancelledOffer.source ?? undefined'));
  assert.ok(acceptance.includes('source: sibling.source ?? undefined'));
  assert.ok(drain.includes('source: cancelledOffer.source ?? undefined'));
});

test('fan-out notifications say "private offer", never "counter-offer"', () => {
  const drain = repoSrc('workers/handlers/outboxDrainHandler.ts');
  // The noun is chosen from the event's own discriminator — the catalogue's
  // established term for a seller-authored private offer ("Private offer" on
  // the created notification and the row label). Both discriminators name
  // that fact: 'offer_to_likers' (the fan-out) and 'private_offer' (a
  // conversation-targeted send) — one predicate, one noun.
  assert.ok(
    drain.includes("source === 'offer_to_likers' || source === 'private_offer'"),
    'the copy must branch on the private-offer discriminator (both forms)',
  );
  assert.ok(
    drain.includes('isPrivateOfferSource(payload.source)'),
    'every terminal-copy branch must route through the one predicate',
  );
  // Every seller-authored branch of the terminal copy family interpolates
  // the noun instead of hardcoding "counter-offer" — a private-offer row is
  // the seller's private offer, and calling it a counter-offer is false.
  assert.ok(
    drain.includes('withdrew their ${formatGbpAmount(payload.offerPriceGbp)} ${sellerMoveNoun}'),
    'the decline/cancel withdrawal copy must use the row\'s noun',
  );
  assert.ok(
    drain.includes('declined your ${formatGbpAmount(payload.offerPriceGbp)} ${sellerMoveNoun}'),
    'the buyer-declined-your-move cancel copy must use the row\'s noun',
  );
  assert.ok(
    drain.includes('${formatGbpAmount(payload.offerPriceGbp)} ${sellerMoveNoun} was withdrawn'),
    'the reprice-withdrawn cancel copy must use the row\'s noun',
  );
  assert.ok(
    drain.includes('${expiredMoveNoun} expired without a response'),
    'the expiry copy must use the row\'s noun',
  );
  assert.ok(
    drain.includes('Your ${siblingMoveNoun} was declined'),
    'the sibling-decline copy must use the row\'s noun',
  );
  // The hardcoded false forms are gone: a template may not end its noun
  // with a literal "counter-offer." (the old withdrawal/decline bodies) or
  // run it into "counter-offer expired" (the old expiry body). Comments
  // mentioning the word are fine — these substrings only occur in bodies.
  assert.ok(
    !drain.includes("counter-offer.`") && !drain.includes('counter-offer expired'),
    'no terminal notification body may hardcode counter-offer for a seller-authored row',
  );
});

// ── Offers list pagination (GET /users/me/offers) ───────────────────────────
//
// The screen's 50-row cap made a seller's older rows physically unreachable
// (two 100-recipient fan-outs = 200 seller-authored rows). The read now
// keyset-paginates on its own sort order — (updated_at, id) DESC — with the
// LIMIT+1 probe every feed in this repo uses, and the 'closed' family filter
// gives the screen's Pending/All/Closed chips one server-side vocabulary.

type ListedOfferQueryRow = ListingOfferRow & { server_now: string };

const AUTH = { authorization: 'Bearer test' };

function offerListRow(id: string, overrides: Partial<ListedOfferQueryRow> = {}): ListedOfferQueryRow {
  return {
    id,
    listing_id: 'listing_1',
    buyer_id: 'buyer_1',
    seller_id: 'seller_1',
    offer_price_gbp: '40.00',
    original_price_gbp: '50.00',
    counter_round: 0,
    status: 'pending',
    expires_at: '2099-01-01 00:00:00.00+00',
    expired_now: false,
    server_now: '2026-12-17 00:00:00.00+00',
    accepted_at: null,
    declined_at: null,
    expired_at: null,
    cancelled_at: null,
    conversation_id: null,
    parent_offer_id: null,
    metadata: null,
    offered_by_user_id: 'buyer_1',
    order_id: null,
    created_at: '2026-12-01 00:00:00.00+00',
    updated_at: '2026-12-02 00:00:00.00+00',
    ...overrides,
  };
}

function fakeOffersListDb(rows: ListedOfferQueryRow[]) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const query = async <T extends QueryResultRow>(text: string, params?: unknown[]) => {
    calls.push({ text, params });
    const normalized = text.replace(/\s+/g, ' ');
    if (normalized.includes('FROM listing_offers')) {
      return { rows: rows as unknown as T[], rowCount: rows.length };
    }
    return { rows: [] as T[], rowCount: 0 };
  };
  const client = { query, release() {} };
  return {
    calls,
    query,
    async connect() {
      return client;
    },
  };
}

async function buildMyOffersApp(rows: ListedOfferQueryRow[]) {
  const db = fakeOffersListDb(rows);
  const app = Fastify();
  app.addHook('preHandler', async (request, reply) => {
    if (!request.headers.authorization) {
      reply.code(401).send({ ok: false, error: 'Unauthorized' });
      return reply;
    }
    (request as { authUser?: { userId: string } }).authUser = { userId: 'buyer_1' };
  });
  // Mirrors production: schema (zod) violations surface as 400s.
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) {
      reply.code(400).send({ ok: false, error: 'Invalid request' });
      return;
    }
    reply.code(500).send({ ok: false, error: 'Internal error' });
  });
  registerListingOfferRoutes({
    app,
    db: db as unknown as Pool,
    resolveAuthenticatedUserId: (request) =>
      (request as { authUser?: { userId: string } }).authUser?.userId ?? 'buyer_1',
    calculatePlatformChargeGbp: (s) => Math.round(s * 0.1 * 100) / 100,
    enqueueOutboxDrain: async () => {},
  });
  await app.ready();
  return { app, db };
}

test('the offers list cursor round-trips the (updated_at, id) pair', () => {
  // The cursor carries Postgres's own ::text rendering — the notifications
  // feed and the co-own distributions ledger encode the same pair the same
  // way, and the keyset comparison hands it straight back to timestamptz.
  const pgText = '2026-12-02 14:23:45.123456+00';
  const cursor = encodeOfferListCursor(pgText, 'offer_9');
  assert.deepEqual(decodeOfferListCursor(cursor), { updatedAt: pgText, id: 'offer_9' });

  // Malformed cursors are null, not throws — the route answers them 400.
  assert.equal(decodeOfferListCursor(''), null);
  assert.equal(decodeOfferListCursor(Buffer.from('no-separator').toString('base64')), null);
  assert.equal(decodeOfferListCursor(Buffer.from('2026-12-02 00:00:00.00+00|').toString('base64')), null);
  assert.equal(decodeOfferListCursor(Buffer.from('not-a-timestamp|offer_9').toString('base64')), null);
});

test('offerStatusFilterClause closed is the exact complement of pending', () => {
  const params: unknown[] = [];
  const closed = offerStatusFilterClause('closed', params);
  // The same predicate mapRow derives a row's rendered status from: a
  // 'pending' row past its deadline renders 'expired' and is closed; every
  // terminal status is closed; nothing live is.
  assert.equal(closed, "AND NOT (status = 'pending' AND expires_at > NOW())");
  assert.equal(params.length, 0);

  const pendingParams: unknown[] = [];
  const pending = offerStatusFilterClause('pending', pendingParams);
  assert.ok(pending.includes("status = 'pending'"));
  assert.ok(pending.includes('expires_at > NOW()'));
});

test('GET /users/me/offers pages by keyset and answers hasMore truthfully', async () => {
  // Three rows come back for a limit=2 request: the LIMIT+1 probe. The page
  // carries two; the probe row only proves a next page exists.
  const rows = [
    offerListRow('offer_c', { updated_at: '2026-12-03 00:00:00.00+00' }),
    offerListRow('offer_b', { updated_at: '2026-12-02 00:00:00.00+00' }),
    offerListRow('offer_a', { updated_at: '2026-12-01 00:00:00.00+00' }),
  ];
  const { app, db } = await buildMyOffersApp(rows);
  try {
    const res = await app.inject({ method: 'GET', url: '/users/me/offers?limit=2', headers: AUTH });
    assert.equal(res.statusCode, 200);
    const body = res.json() as {
      ok: boolean;
      offers: Array<{ id: string }>;
      hasMore: boolean;
      nextCursor: string | null;
      serverNow: string | null;
    };
    assert.equal(body.ok, true);
    assert.equal(body.offers.length, 2);
    assert.deepEqual(body.offers.map((o) => o.id), ['offer_c', 'offer_b']);
    assert.equal(body.hasMore, true);
    assert.ok(body.nextCursor, 'a page with a proven next row must offer a cursor');
    // The cursor names the last row the page actually carried.
    const decoded = decodeOfferListCursor(body.nextCursor);
    assert.ok(decoded);
    assert.equal(decoded.id, 'offer_b');
    assert.equal(decoded.updatedAt, '2026-12-02 00:00:00.00+00');

    const listCall = db.calls.find((c) => c.text.includes('FROM listing_offers'));
    assert.ok(listCall);
    const normalized = listCall.text.replace(/\s+/g, ' ');
    // The ordering lock: recency first, id tiebreak — a fan-out batch inserts
    // every row in one transaction and NOW() is constant inside it, so ties
    // are real and a cursor boundary lands mid-tie without the tiebreak.
    assert.ok(normalized.includes('ORDER BY updated_at DESC, id DESC'));
    // The probe: limit + 1, never exactly limit.
    assert.equal(listCall.params?.[listCall.params.length - 1], 3);
    // First page: no keyset clause.
    assert.ok(!normalized.includes('(updated_at, id) <'));
  } finally {
    await app.close();
  }
});

test('GET /users/me/offers says so when the list ends', async () => {
  // A short page is the server stating there is nothing more — no cursor is
  // offered, so the client never spends a request on an empty page.
  const { app } = await buildMyOffersApp([offerListRow('offer_a')]);
  try {
    const res = await app.inject({ method: 'GET', url: '/users/me/offers?limit=2', headers: AUTH });
    const body = res.json() as { offers: unknown[]; hasMore: boolean; nextCursor: string | null };
    assert.equal(body.hasMore, false);
    assert.equal(body.nextCursor, null);
  } finally {
    await app.close();
  }
});

test('GET /users/me/offers continues strictly below the cursor and honours the status filter', async () => {
  const rows = [
    offerListRow('offer_b', {
      updated_at: '2026-12-02 00:00:00.00+00',
      status: 'accepted',
    }),
  ];
  const { app, db } = await buildMyOffersApp(rows);
  try {
    const cursor = encodeOfferListCursor('2026-12-03 00:00:00.00+00', 'offer_c');
    const res = await app.inject({
      method: 'GET',
      url: `/users/me/offers?limit=2&status=closed&cursor=${encodeURIComponent(cursor)}`,
      headers: AUTH,
    });
    assert.equal(res.statusCode, 200);
    const listCall = db.calls.find((c) => c.text.includes('FROM listing_offers'));
    assert.ok(listCall);
    const normalized = listCall.text.replace(/\s+/g, ' ');
    // The keyset continues strictly below the cursor pair...
    assert.ok(normalized.includes('AND (updated_at, id) < ($'));
    // ...and the status filter is the closed family arm, not a literal.
    assert.ok(normalized.includes("AND NOT (status = 'pending' AND expires_at > NOW())"));
    // Param order: actor, cursor timestamp, cursor id, probe count.
    assert.deepEqual(listCall.params, ['buyer_1', '2026-12-03 00:00:00.00+00', 'offer_c', 3]);
  } finally {
    await app.close();
  }
});

test('GET /users/me/offers rejects a malformed cursor instead of restarting from page 1', async () => {
  // A silent fallback would re-serve page 1 forever to a buggy client; the
  // honest 400 names the bug (the same contract the notifications feed has).
  const { app } = await buildMyOffersApp([offerListRow('offer_a')]);
  try {
    const res = await app.inject({ method: 'GET', url: '/users/me/offers?cursor=not-a-cursor', headers: AUTH });
    assert.equal(res.statusCode, 400);
    const body = res.json() as { ok: boolean; code?: string };
    assert.equal(body.ok, false);
    assert.equal(body.code, 'INVALID_OFFER_CURSOR');
  } finally {
    await app.close();
  }
});

// ── Smart Sell: database-clock deadline + reprice re-anchor ─────────────────

test('resyncSmartSellPoliciesForListing re-anchors the price and pauses a broken floor', async () => {
  const { calls, query } = fakeClient([
    {
      // The reprice UPDATE returns the listing's live policies; the RETURNING
      // carries each row's pre-pause status.
      match: 'UPDATE smart_sell_policies',
      result: {
        rows: [
          { id: 'ssp_broken', seller_id: 'seller_1', floor_price_gbp: '60.00', listing_price_gbp: '50.00', status: 'active' },
          { id: 'ssp_fits', seller_id: 'seller_1', floor_price_gbp: '42.00', listing_price_gbp: '50.00', status: 'active' },
          { id: 'ssp_paused', seller_id: 'seller_1', floor_price_gbp: '60.00', listing_price_gbp: '50.00', status: 'paused' },
        ],
      },
    },
  ]);

  // The acceptance case's mechanism: the listing was created at £100 with a
  // £60 floor and repriced to £50. The £60 floor no longer fits, so that
  // policy pauses (fail-closed); the £42 floor re-anchors and stays active;
  // an already-paused policy keeps its pause.
  const result = await resyncSmartSellPoliciesForListing({ query } as never, 'listing_1', 50);
  assert.equal(result.resynced.length, 3);
  assert.deepEqual(result.paused.map((p) => p.policyId), ['ssp_broken']);

  const reanchor = calls[0];
  assert.ok(reanchor);
  assert.ok(reanchor.text.includes('SET listing_price_gbp = $2'));
  // Cancelled policies are never touched — a dead policy stays dead.
  assert.ok(reanchor.text.replace(/\s+/g, ' ').includes("AND status <> 'cancelled'"));
  assert.deepEqual(reanchor.params, ['listing_1', 50]);

  // The broken floor's pause is durable, not a guess.
  const pause = calls.find((c) => c.text.includes("SET status = 'paused'"));
  assert.ok(pause, 'the broken-floor policy must be paused');
  assert.deepEqual(pause?.params, ['ssp_broken']);
});

test('smart sell counters toward the live price and anchors the deadline on the database clock', async () => {
  // The acceptance case: the listing was created at £100, repriced to £50
  // (the drain re-anchored the policy snapshot — the test above), and a
  // buyer now offers £40 against a £42 floor. The gradual round-1 anchor is
  // the listing's CURRENT price: midpoint(40, 50) = 45. A stale £100
  // snapshot would author £70 — a counter above the asking price.
  const { calls, query } = fakeClient([
    {
      // The pending buyer-authored offer under evaluation.
      match: 'FROM listing_offers',
      result: {
        rows: [{
          id: 'offer_1',
          listing_id: 'listing_1',
          seller_id: 'seller_1',
          buyer_id: 'buyer_1',
          offer_price_gbp: '40.00',
          original_price_gbp: '50.00',
          counter_round: 0,
          status: 'pending',
          expires_at: '2099-01-01 00:00:00.00+00',
          expired_now: false,
          offered_by_user_id: 'buyer_1',
          conversation_id: null,
        }],
      },
    },
    {
      // The policy: gradual, £42 floor, snapshot re-anchored to £50 by the
      // reprice drain.
      match: 'FROM smart_sell_policies',
      result: {
        rows: [{
          id: 'ssp_1',
          listing_id: 'listing_1',
          seller_id: 'seller_1',
          floor_price_gbp: '42.00',
          listing_price_gbp: '50.00',
          status: 'active',
          policy_version: 1,
          version: 1,
          max_counter_rounds: 3,
          counter_strategy: 'gradual',
          created_at: '2026-12-01 00:00:00.00+00',
          updated_at: '2026-12-01 00:00:00.00+00',
          paused_at: null,
          cancelled_at: null,
        }],
      },
    },
    { match: 'FROM smart_sell_decisions', result: { rows: [] } },
    {
      // The counter row as Postgres wrote it — the deadline the event must
      // carry, deliberately an instant no host clock would produce.
      match: 'INSERT INTO listing_offers',
      result: { rows: [{ expires_at: '2026-12-19 09:30:00.00+00' }] },
    },
    { match: 'INSERT INTO domain_outbox', result: { rows: [{ id: 'evt_x' }] } },
  ]);
  const client = { query, release() {} };
  const app = Fastify();
  registerSmartSellPolicyRoutes({
    app,
    db: { connect: async () => client } as unknown as Pool,
    resolveAuthenticatedUserId: () => 'seller_1',
    calculatePlatformChargeGbp: (s) => Math.round(s * 0.1 * 100) / 100,
    authorizeInternalServiceRequest: () => true,
    enqueueOutboxDrain: async () => {},
  });
  await app.ready();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/smart-sell/evaluate',
      payload: { offerId: 'offer_1' },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { ok: boolean; decision: string; counterPriceGbp: number | null };
    assert.equal(body.ok, true);
    assert.equal(body.decision, 'counter');
    // midpoint(40, 50) toward the LIVE price — never 70 toward a stale £100.
    assert.equal(body.counterPriceGbp, 45);

    const counterInsert = calls.find((c) => c.text.includes('INSERT INTO listing_offers'));
    assert.ok(counterInsert);
    const normalizedInsert = counterInsert.text.replace(/\s+/g, ' ');
    // The deadline is authored by Postgres — an INTERVAL over NOW(), with the
    // hour count as the param. Never a JS-computed timestamp.
    assert.ok(normalizedInsert.includes("NOW() + (CAST($8 AS integer) * INTERVAL '1 hour')"));
    assert.equal(counterInsert.params?.[7], 48);
    assert.equal(counterInsert.params?.[4], 45);

    // The offer.countered event carries the deadline as the database wrote it.
    const countered = calls.find(
      (c) => c.text.includes('INSERT INTO domain_outbox') && c.params?.[3] === 'offer.countered',
    );
    assert.ok(countered);
    const payload = JSON.parse(countered.params?.[5] as string) as { expiresAt: string };
    assert.equal(payload.expiresAt, '2026-12-19T09:30:00.000Z');
  } finally {
    await app.close();
  }
});

test('smart sell evaluate rejects user authentication without the internal service identity', async () => {
  // Re-homed from the retired POST /offers/sweep-expired route: the
  // internal-worker endpoints must reject an ordinary user identity before
  // touching the database, whatever module they live in.
  let connected = false;
  const db = {
    async connect() {
      connected = true;
      throw new Error('database must not be reached');
    },
  } as unknown as Pool;
  const app = Fastify();
  registerSmartSellPolicyRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'ordinary_user',
    calculatePlatformChargeGbp: () => 0,
    authorizeInternalServiceRequest: () => false,
    enqueueOutboxDrain: async () => {},
  });
  await app.ready();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/smart-sell/evaluate',
      payload: { offerId: 'offer_1' },
    });
    assert.equal(res.statusCode, 401);
    const body = res.json() as { code?: string };
    assert.equal(body.code, 'INTERNAL_SERVICE_AUTH_REQUIRED');
    assert.equal(connected, false);
  } finally {
    await app.close();
  }
});

test('smart sell never authors a deadline from the host clock', () => {
  const smartSell = repoSrc('routes/smartSellPolicy.ts');
  // The one-clock standard: the counter window is an INTERVAL over NOW().
  assert.ok(
    smartSell.includes("NOW() + (CAST($8 AS integer) * INTERVAL '1 hour')"),
    'the counter deadline must be anchored by Postgres',
  );
  assert.ok(
    !smartSell.includes('Date.now() + 48 * 3600_000'),
    'no host-clock deadline may remain on the Smart Sell counter path',
  );
  // The event carries the deadline as the database wrote it, not a value the
  // process computed.
  assert.ok(smartSell.includes('inserted.rows[0].expires_at'));
});

test('the reprice drain re-anchors the Smart Sell policy inside the cancel transaction', () => {
  const drain = repoSrc('workers/handlers/outboxDrainHandler.ts');
  const priceBranch = drain.slice(
    drain.indexOf("event.eventType === 'listing.price_changed'"),
    drain.indexOf("event.eventType === 'offer.accepted'"),
  );
  // The policy re-anchor rides the same transaction as the offer cancels —
  // one propagation, one commit, no window where the offers are cancelled
  // but the policy still anchors on the old price.
  assert.ok(
    priceBranch.includes('resyncSmartSellPoliciesForListing(')
      && priceBranch.includes('payload.newPriceGbp'),
    'the reprice branch must re-anchor the listing policy at the new price',
  );
  const at = priceBranch.indexOf('resyncSmartSellPoliciesForListing(');
  const begin = priceBranch.lastIndexOf('BEGIN');
  const commit = priceBranch.indexOf('COMMIT');
  assert.ok(begin >= 0 && begin < at && at < commit, 'the re-anchor must run inside the transaction');
});

// ── Seller-authored targeted offers (POST /listings/:id/offers + targetUserId) ──
//
// The seller's single-recipient lever: one private-offer row authored by the
// listing's seller to one conversation participant, reusing the fan-out's row
// semantics (offered_by_user_id = seller, buyer_id = the target) so the whole
// lifecycle — accept/decline/counter, expiry, order-on-acceptance — runs
// unchanged. The gates: ownership, no self-target, conversation-participant
// membership, one-pending-per-buyer/listing (the fan-out's skip logic as a
// 409), the 2x cap, seller-reach suspension, and idempotency with the target
// inside the request hash. The seller-authored exemptions (the counter
// route's rules): the seller-declared floor and the inbound accepts-offers
// opt-out never bind the seller's own send, and holiday mode exempts the
// author — they are demonstrably active in the app.

type TargetedListingRow = {
  id: string;
  seller_id: string;
  price_gbp: string;
  status: string;
  min_offer_pct: number | null;
  accepts_offers: boolean;
};

type TargetedOfferFixture = {
  listing?: TargetedListingRow | null;
  /** null = no users row (reach snapshot absent → not gated). */
  sellerReach?: { reach_state: string | null } | null;
  /** The seller's holiday-mode flags — served only when the route asks. */
  sellerHolidayMode?: boolean;
  /** Membership DM exists between seller and target (no-conversationId path). */
  dmExists?: boolean;
  /** The supplied conversationId is a valid thread between them. */
  conversationValid?: boolean;
  /** The target already holds a live pending offer on the listing. */
  pendingTarget?: boolean;
  /** A prior row under the same idempotency key (replay path). */
  replay?: (ListingOfferRow & { request_hash: string | null }) | null;
  /** The row the INSERT ... RETURNING hands back. */
  inserted?: ListingOfferRow;
  /** Rows the create route's superseded-cancel UPDATE returns — the prior
   *  pending offers on the listing this buyer's new offer replaces. */
  supersededOffers?: Array<{
    id: string;
    buyer_id: string;
    seller_id: string;
    offer_price_gbp: string;
    conversation_id: string | null;
    offered_by_user_id: string | null;
    source: string | null;
  }>;
};

function targetedOfferInsertRow(overrides: Partial<ListingOfferRow> = {}): ListingOfferRow {
  return {
    id: 'offer_targeted_1',
    listing_id: 'listing_1',
    buyer_id: 'buyer_1',
    seller_id: 'seller_1',
    offer_price_gbp: '45.00',
    original_price_gbp: '50.00',
    counter_round: 0,
    status: 'pending',
    expires_at: '2099-01-01 00:00:00.00+00',
    expired_now: false,
    accepted_at: null,
    declined_at: null,
    expired_at: null,
    cancelled_at: null,
    conversation_id: null,
    parent_offer_id: null,
    metadata: { source: 'private_offer' },
    offered_by_user_id: 'seller_1',
    order_id: null,
    created_at: '2026-12-17 00:00:00.00+00',
    updated_at: '2026-12-17 00:00:00.00+00',
    ...overrides,
  };
}

/** The route's own request-hash computation — the test recomputes it so a
 *  replay fixture can carry the hash a real retry would present. */
function targetedRequestHash(overrides: {
  listingId?: string;
  offerPriceGbp?: number;
  expiryHours?: number;
  conversationId?: string | null;
  targetUserId?: string | null;
} = {}): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({
      listingId: overrides.listingId ?? 'listing_1',
      offerPriceGbp: overrides.offerPriceGbp ?? 45,
      expiryHours: overrides.expiryHours ?? 48,
      conversationId: overrides.conversationId ?? null,
      targetUserId: overrides.targetUserId === undefined ? 'buyer_1' : overrides.targetUserId,
    }))
    .digest('hex');
}

async function buildTargetedOfferApp(fixture: TargetedOfferFixture = {}, actorUserId = 'seller_1') {
  const listing: TargetedListingRow | null = fixture.listing === undefined
    ? {
        id: 'listing_1',
        seller_id: 'seller_1',
        price_gbp: '50.00',
        status: 'active',
        min_offer_pct: null,
        accepts_offers: true,
      }
    : fixture.listing;

  const handlers: Array<{ match: string; result: FakeResult }> = [];
  if (fixture.supersededOffers !== undefined) {
    // The superseded-cancel UPDATE — must precede the generic
    // 'UPDATE listing_offers' sweep handler below, which would otherwise
    // match this SQL first and serve the sweep's empty rows.
    handlers.push({
      match: "SET status = 'cancelled'",
      result: { rows: fixture.supersededOffers },
    });
  }
  handlers.push(
    // The inline expiry sweep at transaction start.
    { match: 'UPDATE listing_offers', result: { rows: [] } },
  );
  if (fixture.replay !== undefined) {
    handlers.push({
      match: 'offered_by_user_id = $1 AND idempotency_key = $2',
      result: { rows: fixture.replay ? [fixture.replay] : [] },
    });
  }
  handlers.push(
    { match: 'FROM listings', result: { rows: listing ? [listing] : [] } },
    {
      match: 'reach_state',
      result: {
        rows: fixture.sellerReach === null
          ? []
          : [fixture.sellerReach ?? { reach_state: 'normal', reach_reason: null, reach_set_at: null }],
      },
    },
    // holiday_mode is only queried when the route checks away state — serving
    // an away seller here is what makes the exemption testable: if the
    // seller-authored branch ever grows an away gate, this fixture 409s.
    {
      match: 'holiday_mode',
      result: {
        rows: [{
          holiday_mode: fixture.sellerHolidayMode === true,
          holiday_mode_until: null,
          away_message: null,
        }],
      },
    },
    {
      match: "WHERE c.id = $1",
      result: { rows: fixture.conversationValid === false ? [] : [{ ok: 1 }] },
    },
    {
      match: "c.type = 'dm'",
      result: { rows: fixture.dmExists === false ? [] : [{ ok: 1 }] },
    },
    {
      match: "buyer_id = $2 AND status = 'pending'",
      result: { rows: fixture.pendingTarget === true ? [{ ok: 1 }] : [] },
    },
    {
      match: 'INSERT INTO listing_offers',
      result: { rows: [fixture.inserted ?? targetedOfferInsertRow()] },
    },
    { match: 'INSERT INTO domain_outbox', result: { rows: [{ id: 'evt_x' }] } },
  );

  const { calls, query } = fakeClient(handlers);
  const client = { query, release() {} };
  const app = Fastify();
  app.addHook('preHandler', async (request, reply) => {
    if (!request.headers.authorization) {
      reply.code(401).send({ ok: false, error: 'Unauthorized' });
      return reply;
    }
    (request as { authUser?: { userId: string } }).authUser = { userId: actorUserId };
  });
  // Mirrors production: schema (zod) violations surface as 400s.
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) {
      reply.code(400).send({ ok: false, error: 'Invalid request' });
      return;
    }
    reply.code(500).send({ ok: false, error: 'Internal error' });
  });
  registerListingOfferRoutes({
    app,
    db: { connect: async () => client } as unknown as Pool,
    resolveAuthenticatedUserId: (request) =>
      (request as { authUser?: { userId: string } }).authUser?.userId ?? actorUserId,
    calculatePlatformChargeGbp: (s) => Math.round(s * 0.1 * 100) / 100,
    enqueueOutboxDrain: async () => {},
  });
  await app.ready();
  return { app, calls };
}

const TARGETED_PAYLOAD = {
  offerPriceGbp: 45,
  expiryHours: 48,
  targetUserId: 'buyer_1',
  idempotencyKey: 'targeted_key_1',
};

test('the seller-targeted create authors a private offer row for the conversation participant', async () => {
  const { app, calls } = await buildTargetedOfferApp({});
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/listings/listing_1/offers',
      headers: AUTH,
      payload: { ...TARGETED_PAYLOAD, conversationId: 'conv_9' },
    });
    assert.equal(res.statusCode, 201);
    const body = res.json() as {
      ok: boolean;
      offer: {
        offeredByUserId: string;
        buyerId: string;
        sellerId: string;
        metadata: Record<string, unknown>;
      };
    };
    assert.equal(body.ok, true);
    // The row IS the fan-out's row shape: seller-authored, buyer-targeted.
    assert.equal(body.offer.offeredByUserId, 'seller_1');
    assert.equal(body.offer.buyerId, 'buyer_1');
    assert.equal(body.offer.sellerId, 'seller_1');
    assert.equal(body.offer.metadata.source, 'private_offer');

    const normalized = calls.map((c) => c.text.replace(/\s+/g, ' '));
    const insert = calls[normalized.findIndex((t) => t.includes('INSERT INTO listing_offers'))];
    assert.ok(insert, 'the targeted insert is missing');
    // buyer_id = the target; seller_id (and offered_by_user_id via $4) = the author.
    assert.equal(insert.params?.[2], 'buyer_1');
    assert.equal(insert.params?.[3], 'seller_1');
    // The deadline is anchored by Postgres, same as every other create.
    assert.ok(normalized.find((t) => t.includes('INSERT INTO listing_offers'))
      ?.includes("NOW() + (CAST($7 AS integer) * INTERVAL '1 hour')"));

    // The offer.created event carries the authorship + the discriminator —
    // the drain's seller-authored branch notifies the buyer and the copy
    // names a private offer, never a counter-offer.
    const created = calls.find(
      (c) => c.text.includes('INSERT INTO domain_outbox') && c.params?.[3] === 'offer.created',
    );
    assert.ok(created, 'the offer.created event is missing');
    const payload = JSON.parse(created.params?.[5] as string) as {
      buyerId: string;
      sellerId: string;
      offeredByUserId: string;
      source: string;
      conversationId: string | null;
    };
    assert.equal(payload.buyerId, 'buyer_1');
    assert.equal(payload.sellerId, 'seller_1');
    assert.equal(payload.offeredByUserId, 'seller_1');
    assert.equal(payload.source, 'private_offer');
    assert.equal(payload.conversationId, 'conv_9');
  } finally {
    await app.close();
  }
});

test('the seller-targeted create is owner-only and never self-targeted', async () => {
  // A buyer (or any non-owner) targeting a user is refused — the targeted
  // create exists only for the listing's own seller.
  const { app } = await buildTargetedOfferApp({}, 'buyer_2');
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/listings/listing_1/offers',
      headers: AUTH,
      payload: TARGETED_PAYLOAD,
    });
    assert.equal(res.statusCode, 403);
    const body = res.json() as { ok: boolean; error: string };
    assert.equal(body.ok, false);
    assert.match(body.error, /listing owner/i);
  } finally {
    await app.close();
  }

  // The seller cannot target themself.
  const selfApp = await buildTargetedOfferApp({}, 'seller_1');
  try {
    const res = await selfApp.app.inject({
      method: 'POST',
      url: '/listings/listing_1/offers',
      headers: AUTH,
      payload: { ...TARGETED_PAYLOAD, targetUserId: 'seller_1' },
    });
    assert.equal(res.statusCode, 400);
    const body = res.json() as { ok: boolean; error: string };
    assert.equal(body.ok, false);
    assert.match(body.error, /yourself/i);
  } finally {
    await selfApp.app.close();
  }
});

test('targeting without a shared conversation is refused', async () => {
  // The membership gate: a DM must exist between the seller and the target.
  const { app } = await buildTargetedOfferApp({ dmExists: false });
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/listings/listing_1/offers',
      headers: AUTH,
      payload: TARGETED_PAYLOAD,
    });
    assert.equal(res.statusCode, 422);
    const body = res.json() as { ok: boolean; code?: string };
    assert.equal(body.ok, false);
    assert.equal(body.code, 'OFFER_TARGET_NOT_PERMITTED');
  } finally {
    await app.close();
  }

  // A supplied conversationId must be a thread between the two participants.
  const convoApp = await buildTargetedOfferApp({ conversationValid: false });
  try {
    const res = await convoApp.app.inject({
      method: 'POST',
      url: '/listings/listing_1/offers',
      headers: AUTH,
      payload: { ...TARGETED_PAYLOAD, conversationId: 'conv_9' },
    });
    assert.equal(res.statusCode, 422);
    const body = res.json() as { ok: boolean; code?: string };
    assert.equal(body.code, 'OFFER_CONVERSATION_INVALID');
  } finally {
    await convoApp.app.close();
  }
});

test('a target with a live pending offer is not clobbered', async () => {
  // The fan-out's skip logic, as a refusal: an open negotiation is answered
  // through the counter route, not overwritten by a fresh targeted send.
  const { app, calls } = await buildTargetedOfferApp({ pendingTarget: true });
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/listings/listing_1/offers',
      headers: AUTH,
      payload: TARGETED_PAYLOAD,
    });
    assert.equal(res.statusCode, 409);
    const body = res.json() as { ok: boolean; code?: string };
    assert.equal(body.ok, false);
    assert.equal(body.code, 'OFFER_ALREADY_PENDING');
    // The refusal happens before any insert — the open row survives.
    const normalized = calls.map((c) => c.text.replace(/\s+/g, ' '));
    assert.ok(
      !normalized.some((t) => t.includes('INSERT INTO listing_offers')),
      'a refused targeted send must not insert',
    );
  } finally {
    await app.close();
  }
});

test('a suspended seller cannot author a targeted offer', async () => {
  // Seller reach has no "demonstrably active" exemption (the accept route's
  // own rule): the restriction is on the seller's ability to sell.
  const { app } = await buildTargetedOfferApp({ sellerReach: { reach_state: 'suspended' } });
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/listings/listing_1/offers',
      headers: AUTH,
      payload: TARGETED_PAYLOAD,
    });
    assert.equal(res.statusCode, 409);
    const body = res.json() as { ok: boolean; code?: string };
    assert.equal(body.ok, false);
    assert.equal(body.code, 'SELLER_RESTRICTED');
  } finally {
    await app.close();
  }
});

test('the targeted offer respects the 2x cap but never the floor or the inbound opt-out', async () => {
  // The cap: same as the buyer create and the fan-out.
  const capApp = await buildTargetedOfferApp({});
  try {
    const res = await capApp.app.inject({
      method: 'POST',
      url: '/listings/listing_1/offers',
      headers: AUTH,
      payload: { ...TARGETED_PAYLOAD, offerPriceGbp: 150 },
    });
    assert.equal(res.statusCode, 422);
    const body = res.json() as { ok: boolean; error: string };
    assert.match(body.error, /unreasonably high/i);
  } finally {
    await capApp.app.close();
  }

  // The floor: the seller's own floor does not bind their own price move —
  // a £40 send against a £45 floor (90% of £50) succeeds where the buyer
  // path would 422 OFFER_BELOW_FLOOR.
  const floorApp = await buildTargetedOfferApp({
    listing: {
      id: 'listing_1',
      seller_id: 'seller_1',
      price_gbp: '50.00',
      status: 'active',
      min_offer_pct: 90,
      accepts_offers: true,
    },
  });
  try {
    const res = await floorApp.app.inject({
      method: 'POST',
      url: '/listings/listing_1/offers',
      headers: AUTH,
      payload: TARGETED_PAYLOAD,
    });
    assert.equal(res.statusCode, 201);
  } finally {
    await floorApp.app.close();
  }

  // The accepts-offers opt-out gates INBOUND offers only — the seller's own
  // send is not inbound.
  const optOutApp = await buildTargetedOfferApp({
    listing: {
      id: 'listing_1',
      seller_id: 'seller_1',
      price_gbp: '50.00',
      status: 'active',
      min_offer_pct: null,
      accepts_offers: false,
    },
  });
  try {
    const res = await optOutApp.app.inject({
      method: 'POST',
      url: '/listings/listing_1/offers',
      headers: AUTH,
      payload: TARGETED_PAYLOAD,
    });
    assert.equal(res.statusCode, 201);
  } finally {
    await optOutApp.app.close();
  }
});

test('a seller-authored offer is not blocked by the author\'s own holiday mode', async () => {
  // The counter route's rule: a seller-authored move is allowed while the
  // seller is away — they are demonstrably active in the app. The buyer's
  // eventual accept is the conversion gate and re-checks it there.
  const { app } = await buildTargetedOfferApp({ sellerHolidayMode: true });
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/listings/listing_1/offers',
      headers: AUTH,
      payload: TARGETED_PAYLOAD,
    });
    assert.equal(res.statusCode, 201);
  } finally {
    await app.close();
  }
});

test('the targeted create is idempotent, and the hash names the target', async () => {
  // A replay under the same key with the same payload returns the original
  // row — the seller never double-sends to the buyer.
  const replayRow = targetedOfferInsertRow({ id: 'offer_replay_1' });
  const { app } = await buildTargetedOfferApp({
    replay: { ...replayRow, request_hash: targetedRequestHash() },
  });
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/listings/listing_1/offers',
      headers: AUTH,
      payload: TARGETED_PAYLOAD,
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { ok: boolean; idempotent: boolean; offer: { id: string } };
    assert.equal(body.ok, true);
    assert.equal(body.idempotent, true);
    assert.equal(body.offer.id, 'offer_replay_1');
  } finally {
    await app.close();
  }

  // The same key with a DIFFERENT target is a different offer — the hash
  // carries targetUserId, so the replay is refused instead of silently
  // returning the original row's recipient.
  const mismatchApp = await buildTargetedOfferApp({
    replay: { ...targetedOfferInsertRow(), request_hash: 'a-different-hash' },
  });
  try {
    const res = await mismatchApp.app.inject({
      method: 'POST',
      url: '/listings/listing_1/offers',
      headers: AUTH,
      payload: TARGETED_PAYLOAD,
    });
    assert.equal(res.statusCode, 409);
    const body = res.json() as { ok: boolean; code?: string };
    assert.equal(body.code, 'IDEMPOTENCY_PAYLOAD_MISMATCH');
  } finally {
    await mismatchApp.app.close();
  }
});

test('the buyer create path is unchanged by the seller-authored branch', async () => {
  // No targetUserId: the listing's seller still cannot offer on their own
  // listing — the branch split preserved the buyer path's own guard.
  const { app } = await buildTargetedOfferApp({});
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/listings/listing_1/offers',
      headers: AUTH,
      payload: { offerPriceGbp: 45, expiryHours: 48, idempotencyKey: 'buyer_key_1' },
    });
    assert.equal(res.statusCode, 400);
    const body = res.json() as { ok: boolean; error: string };
    assert.equal(body.ok, false);
    assert.match(body.error, /own listing/i);
  } finally {
    await app.close();
  }
});

// ── Superseded-cancel attribution (wave e6ca6050 residual) ────────────────
//
// A buyer who supersedes their own pending offer by making a new one
// cancels the prior row inside the create transaction. That cancel must
// carry the SAME actor fields every other cancel emitter carries
// (offeredByUserId / source / cancelledByUserId): without them the drain
// defaulted to the seller-cancelled copy and told the buyer their own
// offer "was cancelled by the seller" — false attribution — while the
// seller heard nothing. The supersede is buyer-initiated, so the
// cancel-route precedent applies: the counterparty (the seller) is
// notified, and the copy names the buyer as the actor.

const BUYER_CREATE_INSERTED: ListingOfferRow = {
  ...targetedOfferInsertRow(),
  id: 'offer_new_1',
  metadata: {},
  offered_by_user_id: 'buyer_1',
};

async function runBuyerCreateWithSuperseded(
  supersededOffers: NonNullable<TargetedOfferFixture['supersededOffers']>,
) {
  const { app, calls } = await buildTargetedOfferApp(
    { supersededOffers, inserted: BUYER_CREATE_INSERTED },
    'buyer_1',
  );
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/listings/listing_1/offers',
      headers: AUTH,
      payload: { offerPriceGbp: 45, expiryHours: 48 },
    });
    assert.equal(res.statusCode, 201);
    return calls;
  } finally {
    await app.close();
  }
}

test('a superseded buyer offer cancels with the buyer as the actor — no false seller attribution', async () => {
  const calls = await runBuyerCreateWithSuperseded([
    {
      id: 'offer_prior',
      buyer_id: 'buyer_1',
      seller_id: 'seller_1',
      offer_price_gbp: '40.00',
      conversation_id: null,
      offered_by_user_id: 'buyer_1',
      source: null,
    },
  ]);

  const cancelled = calls.find(
    (c) => c.text.includes('INSERT INTO domain_outbox') && c.params?.[3] === 'offer.cancelled',
  );
  assert.ok(cancelled, 'the superseded offer must emit offer.cancelled');
  const payload = JSON.parse(cancelled.params?.[5] as string) as {
    offerId: string;
    buyerId: string;
    sellerId: string;
    offerPriceGbp: number;
    offeredByUserId: string;
    cancelledByUserId: string;
  };
  // The buyer pressing submit IS the cancelling actor, and the superseded
  // row is the buyer's own — the drain's buyer-initiated branch fires.
  assert.equal(payload.offerId, 'offer_prior');
  assert.equal(payload.buyerId, 'buyer_1');
  assert.equal(payload.sellerId, 'seller_1');
  assert.equal(payload.offeredByUserId, 'buyer_1');
  assert.equal(payload.cancelledByUserId, 'buyer_1');

  // The copy names the buyer as the actor and never blames the seller —
  // and the notification reaches the counterparty, not the actor.
  const notice = resolveOfferCancelledNotice(payload);
  assert.equal(notice.recipientUserId, 'seller_1');
  assert.equal(notice.body, 'The buyer withdrew their £40.00 offer.');
  assert.ok(!notice.body.includes('by the seller'));
});

test('a buyer superseding the seller\'s fan-out row notifies the seller per the cancel-route precedent', async () => {
  const calls = await runBuyerCreateWithSuperseded([
    {
      id: 'offer_fanout',
      buyer_id: 'buyer_1',
      seller_id: 'seller_1',
      offer_price_gbp: '45.00',
      conversation_id: null,
      offered_by_user_id: 'seller_1',
      source: 'offer_to_likers',
    },
  ]);

  const cancelled = calls.find(
    (c) => c.text.includes('INSERT INTO domain_outbox') && c.params?.[3] === 'offer.cancelled',
  );
  assert.ok(cancelled, 'the superseded fan-out row must emit offer.cancelled');
  const payload = JSON.parse(cancelled.params?.[5] as string) as {
    offerId: string;
    buyerId: string;
    sellerId: string;
    offerPriceGbp: number;
    offeredByUserId: string;
    cancelledByUserId: string;
    source?: string;
  };
  // The seller's own row, cancelled by the buyer's action: the authorship
  // and the discriminator ride along so the copy keeps the private-offer
  // noun and the actor stays the buyer.
  assert.equal(payload.offerId, 'offer_fanout');
  assert.equal(payload.offeredByUserId, 'seller_1');
  assert.equal(payload.cancelledByUserId, 'buyer_1');
  assert.equal(payload.source, 'offer_to_likers');

  const notice = resolveOfferCancelledNotice(payload);
  assert.equal(notice.recipientUserId, 'seller_1');
  assert.equal(notice.body, 'The buyer declined your £45.00 private offer.');
});

test('resolveOfferCancelledNotice attributes the copy to the actor across the matrix', () => {
  const base = {
    buyerId: 'buyer_1',
    sellerId: 'seller_1',
    offerPriceGbp: 40,
  };

  // Buyer-initiated (cancel route + superseded create): the SELLER is
  // notified and the copy names the buyer — for their own offer and for
  // the seller's private offer alike.
  assert.deepEqual(
    resolveOfferCancelledNotice({
      ...base,
      offeredByUserId: 'buyer_1',
      cancelledByUserId: 'buyer_1',
    }),
    { recipientUserId: 'seller_1', body: 'The buyer withdrew their £40.00 offer.' },
  );
  assert.deepEqual(
    resolveOfferCancelledNotice({
      ...base,
      offerPriceGbp: 45,
      offeredByUserId: 'seller_1',
      source: 'offer_to_likers',
      cancelledByUserId: 'buyer_1',
    }),
    { recipientUserId: 'seller_1', body: 'The buyer declined your £45.00 private offer.' },
  );
  // A conversation-targeted row carries the same noun as the fan-out.
  assert.deepEqual(
    resolveOfferCancelledNotice({
      ...base,
      offerPriceGbp: 45,
      offeredByUserId: 'seller_1',
      source: 'private_offer',
      cancelledByUserId: 'buyer_1',
    }),
    { recipientUserId: 'seller_1', body: 'The buyer declined your £45.00 private offer.' },
  );

  // Seller/system cancels reach the BUYER, with the reason the seller's
  // move ended stated when one is carried.
  assert.deepEqual(
    resolveOfferCancelledNotice({ ...base, offeredByUserId: 'buyer_1' }),
    { recipientUserId: 'buyer_1', body: 'Your £40.00 offer was cancelled by the seller.' },
  );
  assert.deepEqual(
    resolveOfferCancelledNotice({
      ...base,
      offeredByUserId: 'buyer_1',
      cancelledByUserId: 'seller_1',
      cancellationReason: 'listing_terms_changed',
    }),
    {
      recipientUserId: 'buyer_1',
      body: "Your £40.00 offer was cancelled — the listing's price changed. You can send a new offer on the updated terms.",
    },
  );
  assert.deepEqual(
    resolveOfferCancelledNotice({
      ...base,
      offeredByUserId: 'buyer_1',
      cancelledByUserId: 'seller_1',
      cancellationReason: 'listing_unavailable',
    }),
    {
      recipientUserId: 'buyer_1',
      body: 'Your £40.00 offer was cancelled — the listing is no longer available.',
    },
  );
  // A seller-authored row withdrawn by the seller keeps its own noun.
  assert.deepEqual(
    resolveOfferCancelledNotice({
      ...base,
      offerPriceGbp: 52,
      offeredByUserId: 'seller_1',
      cancelledByUserId: 'seller_1',
    }),
    { recipientUserId: 'buyer_1', body: 'The seller withdrew their £52.00 counter-offer.' },
  );
  assert.deepEqual(
    resolveOfferCancelledNotice({
      ...base,
      offerPriceGbp: 52,
      offeredByUserId: 'seller_1',
      source: 'offer_to_likers',
      cancelledByUserId: 'seller_1',
    }),
    { recipientUserId: 'buyer_1', body: "The seller withdrew their £52.00 private offer." },
  );
});

test('resolveOfferAcceptedNotice claims the offer for the buyer only when the buyer authored it', () => {
  const base = {
    buyerId: 'buyer_1',
    sellerId: 'seller_1',
    subtotalGbp: 45,
  };
  const sellerBody = 'The item is reserved while the buyer completes checkout.';

  // Buyer-authored offer accepted by the seller: the offer IS the buyer's —
  // the original copy stays.
  assert.deepEqual(
    resolveOfferAcceptedNotice({ ...base, offeredByUserId: 'buyer_1' }),
    {
      buyerBody: 'Your offer was accepted. Complete checkout before the reservation expires.',
      sellerBody,
    },
  );
  // Pre-change events carry no author — every such row was buyer-authored,
  // so the fallback keeps their copy.
  assert.deepEqual(
    resolveOfferAcceptedNotice(base),
    {
      buyerBody: 'Your offer was accepted. Complete checkout before the reservation expires.',
      sellerBody,
    },
  );

  // Seller-authored private offers (fan-out + conversation send) accepted
  // by the buyer: the buyer is the ACCEPTING party and the offer keeps the
  // private-offer noun — "your offer" is false agency on a money surface.
  assert.equal(
    resolveOfferAcceptedNotice({
      ...base,
      offeredByUserId: 'seller_1',
      source: 'offer_to_likers',
    }).buyerBody,
    "You accepted the seller's £45.00 private offer. Complete checkout before the reservation expires.",
  );
  assert.equal(
    resolveOfferAcceptedNotice({
      ...base,
      offeredByUserId: 'seller_1',
      source: 'private_offer',
    }).buyerBody,
    "You accepted the seller's £45.00 private offer. Complete checkout before the reservation expires.",
  );
  // A seller-authored counter (no discriminator) keeps the counter-offer
  // noun — same grammar the cancel family uses.
  assert.equal(
    resolveOfferAcceptedNotice({ ...base, offeredByUserId: 'seller_1' }).buyerBody,
    "You accepted the seller's £45.00 counter-offer. Complete checkout before the reservation expires.",
  );

  // The seller's copy is agency-neutral in every direction — it names no
  // offer owner and stays true for both authorship paths.
  assert.equal(
    resolveOfferAcceptedNotice({
      ...base,
      offeredByUserId: 'seller_1',
      source: 'private_offer',
    }).sellerBody,
    sellerBody,
  );
});

test('the accepted branch routes copy through the authorship resolver, never a hardcoded claim', () => {
  const drain = repoSrc('workers/handlers/outboxDrainHandler.ts');
  assert.ok(
    drain.includes('resolveOfferAcceptedNotice({'),
    'the accepted branch must resolve its copy via the authorship resolver',
  );
  // The branch's event schema carries the fields the resolver reads.
  const acceptedBranch = drain.slice(
    drain.indexOf("event.eventType === 'offer.accepted'"),
    drain.indexOf("event.eventType === 'offer.countered'"),
  );
  assert.ok(
    acceptedBranch.includes('offeredByUserId') && acceptedBranch.includes('source'),
    'the accepted event schema must parse the authorship + discriminator fields',
  );
  // The accept route projects the discriminator and passes both fields, so
  // the event is authored truthfully at the source of the transition.
  const routes = repoSrc('routes/listingOffers.ts');
  assert.ok(
    routes.includes("offeredByUserId: offer.offered_by_user_id")
      && routes.includes('source: offer.source'),
    'the accept route must pass the offer authorship to the acceptance service',
  );
  assert.ok(
    routes.includes("offered_by_user_id, metadata->>'source' AS source"),
    "the accept route's locked read must project the source discriminator",
  );
  // The acceptance service rides them on the offer.accepted payload.
  const acceptance = repoSrc('lib/offerAcceptance.ts');
  assert.ok(
    acceptance.includes('offeredByUserId: params.offeredByUserId ?? undefined'),
    'the offer.accepted event must carry the authorship the accept route passed',
  );
});
