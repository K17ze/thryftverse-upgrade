import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import { config } from '../config.js';
import { appendDomainEvent } from './domainOutbox.js';
import { readDatabaseNow } from './auctionClock.js';
// One quote-policy stamp for every order this service creates. The constant names
// the rule a quote_snapshot was produced under, so carrying a superseded literal
// here (this file had 'commerce-gbp-2026-07-28.1' while direct checkout stamps
// COMMERCE_CHECKOUT_QUOTE_VERSION) wrote an accepted-offer order whose audit
// record named an old rule. bundleDiscountPricing.test.ts already guards index.ts
// against the stale stamp; this is the same rule at the other door.
import { COMMERCE_CHECKOUT_QUOTE_VERSION as CHECKOUT_QUOTE_VERSION } from './orderPricing.js';

export type OfferAcceptanceResult = {
  orderId: string;
  reservationId: string;
  reservationExpiresAt: string;
  subtotalGbp: number;
  platformChargeGbp: number;
  totalGbp: number;
  quoteHash: string;
};

/**
 * Executes the accept transition for a locked `pending` listing offer inside
 * the caller's transaction: creates the order + checkout reservation, flips
 * the offer to `accepted`, declines sibling pending offers (each with its own
 * domain event), pauses the listing, and appends the `offer.accepted` +
 * order_events rows.
 *
 * Shared by POST /offers/:offerId/accept (routes/listingOffers.ts) and the
 * Smart Sell evaluate path (routes/smartSellPolicy.ts) — a Smart Sell
 * `accept` decision must perform the same durable transition, not just stamp
 * metadata. The caller owns BEGIN/COMMIT, the offer/listing row locks, the
 * participant + status guards, and post-commit effects
 * (emitOrderCommerceCard, enqueueOutboxDrain).
 */
export async function executeOfferAcceptance(
  client: PoolClient,
  params: {
    offerId: string;
    listingId: string;
    buyerId: string;
    sellerId: string;
    offerPriceGbp: number;
    actorUserId: string;
    correlationId?: string;
    /** Who authored the accepted offer — buyer for ordinary offers and
     *  buyer counters, seller for seller counters and the private-offer
     *  family. Rides on the `offer.accepted` event so the drain's copy
     *  addresses the right agency (the buyer did not author a seller's
     *  private offer). Callers that guard buyer authorship (Smart Sell)
     *  may omit it — the pre-change default was buyer-authored. */
    offeredByUserId?: string | null;
    /** The private-offer discriminator ('offer_to_likers' | 'private_offer')
     *  so the accepted copy keeps the private-offer noun. */
    source?: string | null;
    calculatePlatformChargeGbp: (subtotalGbp: number) => number;
  },
): Promise<OfferAcceptanceResult> {
  const subtotalGbp = params.offerPriceGbp;
  const platformChargeGbp = params.calculatePlatformChargeGbp(subtotalGbp);
  const totalGbp = Number((subtotalGbp + platformChargeGbp).toFixed(2));
  const orderId = `ord_offer_${crypto.randomUUID()}`;
  const reservationId = `lres_${crypto.randomUUID()}`;
  // The hold deadline is authored by the same clock that enforces it.
  // `listing_checkout_reservations.expires_at` is judged in SQL
  // (`status = 'active' AND expires_at <= NOW()`) and enforced by the pay path
  // (410 CHECKOUT_RESERVATION_EXPIRED), so a deadline produced from the app
  // server's `Date.now()` is a second clock setting a window the database then
  // measures against its own — the exact drift this service removed from
  // offer expiry, order creation and the auction paths. Postgres `NOW()` is
  // `transaction_timestamp()`, so inside the caller's transaction this is the
  // same instant the `orders`/reservation rows below are written at.
  // The window is `config.checkoutReservationTtlSeconds` — the same knob that
  // POST /orders uses, so an offer-bound hold and a Buy-Now hold cannot drift
  // apart when an operator tunes one.
  const reservationExpiresAt = new Date(
    (await readDatabaseNow(client)).getTime() + config.checkoutReservationTtlSeconds * 1000,
  ).toISOString();
  const quoteSnapshot = {
    source: 'accepted_offer',
    offerId: params.offerId,
    listingId: params.listingId,
    subtotalGbp,
    platformChargeGbp,
    postageFeeGbp: 0,
    totalGbp,
    currency: 'GBP',
    expiresAt: reservationExpiresAt,
    policyVersion: CHECKOUT_QUOTE_VERSION,
  };
  const quoteHash = crypto
    .createHash('sha256')
    .update(JSON.stringify(quoteSnapshot))
    .digest('hex');

  await client.query(
    `INSERT INTO orders (
       id, buyer_id, seller_id, listing_id,
       subtotal_gbp, buyer_protection_fee_gbp,
       postage_fee_gbp, total_gbp, status,
       checkout_expires_at, quote_version, quote_hash, quote_snapshot
     )
     VALUES ($1, $2, $3, $4, $5, $6, 0, $7, 'created', $8, $9, $10, $11::jsonb)`,
    [
      orderId,
      params.buyerId,
      params.sellerId,
      params.listingId,
      subtotalGbp,
      platformChargeGbp,
      totalGbp,
      reservationExpiresAt,
      CHECKOUT_QUOTE_VERSION,
      quoteHash,
      JSON.stringify(quoteSnapshot),
    ],
  );

  await client.query(
    `INSERT INTO listing_checkout_reservations (
       id, offer_id, listing_id, buyer_id, seller_id,
       order_id, source, status, expires_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, 'offer', 'active', $7)`,
    [
      reservationId,
      params.offerId,
      params.listingId,
      params.buyerId,
      params.sellerId,
      orderId,
      reservationExpiresAt,
    ],
  );

  await client.query(
    `UPDATE listing_offers
     SET status = 'accepted',
         accepted_at = NOW(),
         order_id = $2,
         reservation_id = $3,
         metadata = COALESCE(metadata, '{}'::jsonb)
           || '{"checkoutStatus":"accepted_pending_checkout"}'::jsonb,
         updated_at = NOW()
     WHERE id = $1`,
    [params.offerId, orderId, reservationId],
  );
  // Decline other pending offers on the same listing — once one is accepted
  // the rest are moot.
  const siblingResult = await client.query<{
    id: string;
    buyer_id: string;
    offer_price_gbp: string;
    conversation_id: string | null;
    offered_by_user_id: string | null;
    /** The fan-out discriminator ('offer_to_likers'); null on ordinary
     *  offers and counters. */
    source: string | null;
  }>(
    `UPDATE listing_offers
     SET status = 'declined', declined_at = NOW(), updated_at = NOW()
     WHERE listing_id = $2
       AND id <> $1 AND status = 'pending'
     RETURNING id, buyer_id, offer_price_gbp::text, conversation_id,
               offered_by_user_id, metadata->>'source' AS source`,
    [params.offerId, params.listingId],
  );
  await client.query(
    `UPDATE listings
     SET status = 'paused', pause_source = 'checkout_reservation', updated_at = NOW()
     WHERE id = $1`,
    [params.listingId],
  );
  const acceptedEventId = await appendDomainEvent(client, {
    aggregateType: 'offer',
    aggregateId: params.offerId,
    eventType: 'offer.accepted',
    actorId: params.actorUserId,
    correlationId: params.correlationId,
    idempotencyKey: params.offerId,
    deduplicationKey: `offer.accepted:${params.offerId}`,
    payload: {
      offerId: params.offerId,
      listingId: params.listingId,
      orderId,
      reservationId,
      buyerId: params.buyerId,
      sellerId: params.sellerId,
      subtotalGbp,
      platformChargeGbp,
      totalGbp,
      reservationExpiresAt,
      // Additive authorship fields for the drain's accepted-copy branch —
      // undefined on callers that guard buyer authorship, which keeps the
      // pre-change (buyer-authored) copy for those events.
      offeredByUserId: params.offeredByUserId ?? undefined,
      source: params.source ?? undefined,
    },
  });
  // First-accept-wins: every sibling declined as a side effect gets its own
  // domain event so the losing buyers are notified.
  for (const sibling of siblingResult.rows) {
    await appendDomainEvent(client, {
      aggregateType: 'offer',
      aggregateId: sibling.id,
      eventType: 'offer.sibling_declined',
      actorId: params.actorUserId,
      correlationId: params.correlationId,
      causationId: acceptedEventId,
      deduplicationKey: `offer.sibling_declined:${sibling.id}`,
      payload: {
        offerId: sibling.id,
        listingId: params.listingId,
        buyerId: sibling.buyer_id,
        sellerId: params.sellerId,
        offerPriceGbp: Number(sibling.offer_price_gbp),
        conversationId: sibling.conversation_id,
        offeredByUserId: sibling.offered_by_user_id ?? sibling.buyer_id,
        // Additive: the fan-out discriminator so the drain's copy names a
        // seller's private offer instead of calling it a counter-offer when
        // first-accept-wins declines a fan-out row.
        source: sibling.source ?? undefined,
        acceptedOfferId: params.offerId,
        orderId,
      },
    });
  }
  await client.query(
    `INSERT INTO order_events (
       order_id, event_type, actor_id, source, deduplication_key, metadata
     )
     VALUES
       ($1, 'order.created', $2, 'accepted_offer', $3, $4::jsonb),
       ($1, 'payment.required', $2, 'accepted_offer', $5, $6::jsonb)
     ON CONFLICT (order_id, deduplication_key)
       WHERE deduplication_key IS NOT NULL
     DO NOTHING`,
    [
      orderId,
      params.actorUserId,
      `order.created:${orderId}`,
      JSON.stringify({ offerId: params.offerId, reservationId, quoteHash }),
      `payment.required:${orderId}`,
      JSON.stringify({ expiresAt: reservationExpiresAt, totalGbp }),
    ],
  );

  return {
    orderId,
    reservationId,
    reservationExpiresAt,
    subtotalGbp,
    platformChargeGbp,
    totalGbp,
    quoteHash,
  };
}
