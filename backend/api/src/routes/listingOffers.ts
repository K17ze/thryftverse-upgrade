import crypto from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { appendDomainEvent } from '../lib/domainOutbox.js';
import { emitOrderCommerceCard } from '../lib/orderChatCards.js';
import { fetchSellerAwayState } from '../lib/sellerAway.js';
import { getSellerReach } from '../lib/sellerReach.js';
import { cancelOrderOnReservationExpiry } from '../lib/commerceCheckoutLifecycle.js';
import { executeOfferAcceptance } from '../lib/offerAcceptance.js';
import { queueOrderCancelledNotification } from '../lib/orderLifecycleNotifications.js';

type ListingOffersRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string;
  calculatePlatformChargeGbp: (subtotalGbp: number) => number;
  authorizeInternalServiceRequest: (request: FastifyRequest) => boolean;
  enqueueOutboxDrain: () => Promise<void>;
  /**
   * Fire-and-forget Smart Sell evaluation trigger. Called after an offer is
   * committed. If the listing has an active Smart Sell policy, the evaluation
   * worker will decide whether to accept, counter, or escalate. This is
   * non-blocking — the offer is already durable when this is called.
   */
  triggerSmartSellEvaluation?: (offerId: string) => void;
};

const MAX_OFFER_HOURS = 168; // 7 days
const MIN_OFFER_HOURS = 1;
const createOfferSchema = z.object({
  listingId: z.string().min(2).max(120).optional(),
  offerPriceGbp: z.number().positive().max(1_000_000),
  expiryHours: z.number().int().min(MIN_OFFER_HOURS).max(MAX_OFFER_HOURS).default(48),
  conversationId: z.string().min(2).max(120).optional(),
  idempotencyKey: z.string().min(8).max(140).optional(),
  // Optional note the offer card renders (eBay "add a message" parity).
  // Stored on the offer row's metadata.offerMessage — never a separate
  // channel — so it travels with the negotiation record.
  message: z.string().trim().min(1).max(500).optional(),
  // Seller-authored targeting: when present the actor must be the listing's
  // seller, and the offer is authored TO this user — one private-offer row
  // (offered_by_user_id = seller, buyer_id = the target) that reuses the
  // offer-to-likers fan-out's row semantics and the whole lifecycle. Gated
  // to conversation participants (a DM must exist between the two — see the
  // create route). Absent on every buyer-authored create.
  targetUserId: z.string().min(2).max(120).optional(),
  metadata: z.record(z.unknown()).default({}),
});

/**
 * The private-offer source discriminator a seller-authored, conversation-
 * targeted offer row carries in `metadata.source` — the same fact
 * 'offer_to_likers' carries for the fan-out, so the drain's terminal copy,
 * the Offers row label and the notification routing all name the row a
 * private offer instead of a counter-offer. Server-owned: the create route
 * stamps it after any client-supplied metadata, so a client can never
 * relabel its own row.
 */
const PRIVATE_OFFER_SOURCE = 'private_offer';

const counterOfferSchema = z.object({
  offerPriceGbp: z.number().positive().max(1_000_000),
  expiryHours: z.number().int().min(MIN_OFFER_HOURS).max(MAX_OFFER_HOURS).default(48),
  conversationId: z.string().min(2).max(120).optional(),
  idempotencyKey: z.string().min(8).max(140),
  message: z.string().trim().min(1).max(500).optional(),
});

const offerIdParamsSchema = z.object({
  offerId: z.string().min(2).max(120),
});

/**
 * Offer-to-likers fan-out cap. A single batch can never exceed this many
 * recipients regardless of what the client asks for — keeps a malicious or
 * buggy caller from turning one request into an unbounded notification
 * storm.
 */
const MAX_LIKERS_PER_BATCH = 100;

/**
 * Seller-authored targeted offers ("offer to likers"). Either an explicit
 * GBP price or a discount percentage off the current list price must be
 * supplied; when both arrive, offerPriceGbp wins (the sheet computes both
 * from the same value, so they cannot disagree meaningfully).
 */
const offersToLikersSchema = z
  .object({
    offerPriceGbp: z.number().positive().max(1_000_000).optional(),
    discountPercent: z.number().min(1).max(95).optional(),
    expiryHours: z.number().int().min(MIN_OFFER_HOURS).max(MAX_OFFER_HOURS).default(48),
    includeFreeShipping: z.boolean().default(false),
    message: z.string().trim().max(500).optional(),
    maxRecipients: z.number().int().min(1).max(MAX_LIKERS_PER_BATCH).default(MAX_LIKERS_PER_BATCH),
    idempotencyKey: z.string().min(8).max(140).optional(),
  })
  .refine((v) => v.offerPriceGbp !== undefined || v.discountPercent !== undefined, {
    message: 'offerPriceGbp or discountPercent is required',
  });

const listQuerySchema = z.object({
  status: z
    .enum(['pending', 'accepted', 'declined', 'expired', 'cancelled', 'countered', 'closed'])
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/**
 * The offers-list read (GET /users/me/offers) pages by keyset cursor; the
 * per-listing read does not — a listing's offers are one negotiation
 * surface — and ignores the param (zod strips unknown keys, so a cursor
 * sent there is dropped, not paged from).
 */
const myOffersQuerySchema = listQuerySchema.extend({
  cursor: z.string().max(500).optional(),
});

const offerQuoteQuerySchema = z.object({
  amount: z.coerce.number().positive().max(1_000_000),
});

/**
 * Seller-declared offer floor (migration 362): `listings.min_offer_pct` is a
 * percentage of the CURRENT list price, so the floor tracks repricing
 * automatically. Returns the floor in GBP rounded half-up to pence, or null
 * when the listing carries no floor (0 and NULL are equivalent — any
 * positive offer is admissible).
 */
export function computeOfferFloorGbp(
  priceGbp: number,
  minOfferPct: number | null | undefined,
): number | null {
  if (!Number.isFinite(priceGbp) || priceGbp <= 0) return null;
  if (minOfferPct == null || !Number.isFinite(minOfferPct) || minOfferPct <= 0) {
    return null;
  }
  const pct = Math.min(minOfferPct, 100);
  return Math.round(priceGbp * pct) / 100;
}

export type ListingOfferRow = {
  id: string;
  listing_id: string;
  buyer_id: string;
  seller_id: string;
  offer_price_gbp: string;
  original_price_gbp: string;
  counter_round: number;
  status: string;
  expires_at: string;
  accepted_at: string | null;
  declined_at: string | null;
  expired_at: string | null;
  cancelled_at: string | null;
  conversation_id: string | null;
  parent_offer_id: string | null;
  metadata: unknown;
  offered_by_user_id?: string | null;
  order_id?: string | null;
  created_at: string;
  updated_at: string;
  /**
   * Postgres's own answer about this row's liveness, projected by every read
   * that maps a listing offer:
   * `((status = 'pending' AND expires_at <= NOW()))::boolean AS expired_now`.
   * `expires_at` is compared by Postgres everywhere - the inline expiry sweep
   * (`WHERE status = 'pending' AND expires_at <= NOW()`), the list filters
   * (`offerStatusFilterClause`), the checkout-reservation sweep - and inside a
   * transaction `NOW()` is that transaction's single instant. This column is
   * how a read path gets the same answer the sweep and the filters acted on,
   * instead of re-deriving it against the Node process clock.
   */
  expired_now: boolean;
};

/**
 * The checkout hold an accepted offer created, projected by the offers list
 * reads in the same statement as the offer itself:
 *
 * ```
 * LEFT JOIN LATERAL (
 *   SELECT r.status AS reservation_status,
 *          r.expires_at AS reservation_expires_at,
 *          (r.status = 'active' AND r.expires_at <= NOW()) AS reservation_expired
 *   FROM listing_checkout_reservations r
 *   WHERE r.offer_id = listing_offers.id
 * ) checkout_hold ON TRUE
 * ```
 *
 * `listing_checkout_reservations.offer_id` is `NOT NULL UNIQUE`
 * (db/migrations/067_backend_workflow_closure.sql:6), so one offer owns at most
 * one hold and the join cannot duplicate a listing-offer row. All three are
 * null when the offer never placed an order: a pending offer has no hold, and
 * "no hold" is a different fact from "the hold is live", which is why
 * `reservation_expired` is deliberately three-valued instead of a comfortable
 * false. Liveness is judged by Postgres against the same `NOW()` that produced
 * `expired_now`, never by a second clock.
 */
type ListingReservationFacts = {
  reservation_status: string | null;
  reservation_expires_at: string | null;
  reservation_expired: boolean | null;
};

/** An offers-list row: the offer, Postgres's answer about its liveness, the
 *  instant that answer was computed at, and the checkout hold it owns. */
type ListedOfferRow = ListingOfferRow &
  { server_now: string } &
  Partial<ListingReservationFacts>;

/**
 * Timestamps leave this file as ISO-8601. Postgres `::text` renders
 * '2026-07-28 12:34:56.789+00', which is not an ISO-8601 string and hands any
 * client that passes it to `Date.parse` a NaN — the chat-card path already
 * formats it as `TO_CHAR(o.expires_at AT TIME ZONE 'UTC', ...)` and the order
 * read path converts `checkout_expires_at` to ISO before responding, both
 * because of that. Every offer response is built by `mapRow`, so the
 * conversion belongs here. A value this server cannot parse is passed through
 * unchanged rather than invented.
 */
function toIsoUtc(value: string): string;
function toIsoUtc(value: string | null): string | null;
function toIsoUtc(value: string | null): string | null {
  if (value === null) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? value : new Date(parsed).toISOString();
}

export function mapRow(row: ListingOfferRow & Partial<ListingReservationFacts>) {
  return {
    id: row.id,
    listingId: row.listing_id,
    buyerId: row.buyer_id,
    sellerId: row.seller_id,
    offerPriceGbp: Number(row.offer_price_gbp),
    originalPriceGbp: Number(row.original_price_gbp),
    counterRound: row.counter_round,
    // Read-path lazy expiry: a `pending` row past its deadline reports
    // 'expired' even before a mutation sweeps it — the API must not claim an
    // expired offer is actionable. The durable flip stays owned by
    // expireOverdueOffers (which emits the domain event); this is computed
    // status only, and it is the database's computation: `expired_now` is
    // projected by the same statement that read the row, so the status a
    // client sees and the rows a `status=pending` filter returns are decided
    // by one clock.
    status: row.expired_now ? 'expired' : row.status,
    expiresAt: toIsoUtc(row.expires_at),
    acceptedAt: toIsoUtc(row.accepted_at),
    declinedAt: toIsoUtc(row.declined_at),
    expiredAt: toIsoUtc(row.expired_at),
    cancelledAt: toIsoUtc(row.cancelled_at),
    conversationId: row.conversation_id,
    parentOfferId: row.parent_offer_id,
    metadata: row.metadata,
    offeredByUserId: row.offered_by_user_id ?? row.buyer_id,
    // The order an accepted offer is bound to — lets the Offers surface
    // deep-link straight to OrderDetail instead of the negotiation thread.
    orderId: row.order_id ?? null,
    // The checkout hold this accepted offer owns, stated by the database in the
    // same statement that read the offer. Null on every offer that never placed
    // an order, which is what a pending or declined offer is. `status:
    // 'accepted'` on a row whose hold has lapsed is not a deal any more, and a
    // client cannot see that from the offer's own fields.
    reservationStatus: row.reservation_status ?? null,
    reservationExpiresAt: toIsoUtc(row.reservation_expires_at ?? null),
    reservationExpired: row.reservation_expired ?? null,
    createdAt: toIsoUtc(row.created_at),
    updatedAt: toIsoUtc(row.updated_at),
  };
}

type ExpiredOfferRow = {
  id: string;
  listing_id: string;
  buyer_id: string;
  seller_id: string;
  offer_price_gbp: string;
  conversation_id: string | null;
  expires_at: string;
  offered_by_user_id: string | null;
  /** The fan-out discriminator ('offer_to_likers') offer.created carries;
   *  null on ordinary offers and counters. */
  source: string | null;
};

/**
 * Marks offers past their `expires_at` as expired. Called inline before any
 * offer read/write so the server-authoritative expiry is always reflected
 * without needing a separate sweep job for correctness. Returns the rows
 * that transitioned so the caller can append `offer.expired` domain events
 * inside the same transaction — the outbox then drives notifications.
 */
export async function expireOverdueOffers(
  client: { query: Pool['query'] },
): Promise<ExpiredOfferRow[]> {
  const result = await client.query<ExpiredOfferRow>(
    `UPDATE listing_offers
     SET status = 'expired', expired_at = NOW(), updated_at = NOW()
     WHERE status = 'pending' AND expires_at <= NOW()
     RETURNING id, listing_id, buyer_id, seller_id, offer_price_gbp::text,
               conversation_id, expires_at::text, offered_by_user_id,
               metadata->>'source' AS source`,
  );
  return result.rows;
}

/**
 * Status filter for offer list reads, aligned with mapRow's computed
 * expiry: 'pending' must exclude overdue rows and 'expired' must include
 * them, or a filtered list contradicts the row statuses it returns.
 * `params` is mutated only for literal-status matches.
 */
export function offerStatusFilterClause(
  status: string | undefined,
  params: unknown[],
): string {
  if (!status) return '';
  if (status === 'pending') {
    return `AND status = 'pending' AND expires_at > NOW()`;
  }
  if (status === 'expired') {
    return `AND (status = 'expired' OR (status = 'pending' AND expires_at <= NOW()))`;
  }
  if (status === 'closed') {
    // The family filter for every row that is NOT live-pending: the terminal
    // statuses plus pending rows past their deadline — the exact complement
    // of the 'pending' arm, and the same predicate mapRow derives a row's
    // rendered status from, so a filtered list can never contradict the
    // statuses it returns.
    return `AND NOT (status = 'pending' AND expires_at > NOW())`;
  }
  params.push(status);
  return `AND status = $${params.length}`;
}

/**
 * Keyset cursor for the offers list read — the (updated_at, id) pair the
 * ORDER BY compares, base64-encoded exactly like the notifications feed and
 * the co-own distributions ledger. The cursor names the last row the
 * response actually carried; the next page continues strictly below it.
 *
 * The tiebreak is not decorative: a fan-out batch inserts every row in one
 * transaction, and `NOW()` is constant inside a transaction — a 100-recipient
 * batch shares one `updated_at`. Without `id` in the key the pages between
 * those ties are not orderable, and a cursor boundary lands mid-tie.
 */
export function encodeOfferListCursor(updatedAt: string, id: string): string {
  return Buffer.from(`${updatedAt}|${id}`).toString('base64');
}

export function decodeOfferListCursor(
  cursor: string,
): { updatedAt: string; id: string } | null {
  try {
    const decoded = Buffer.from(cursor, 'base64').toString('utf8');
    const separator = decoded.lastIndexOf('|');
    if (separator <= 0 || separator === decoded.length - 1) {
      return null;
    }
    const updatedAt = decoded.slice(0, separator);
    const id = decoded.slice(separator + 1);
    // PG `::text` emits '2026-01-05 14:23:45.123456+00' — normalise to ISO
    // before Date.parse so a parser regression can't 400 every page-2. The
    // space becomes 'T' AND a bare hour offset ('+00') gains its minutes:
    // Date.parse rejects '+00' (NaN), which would reject every real cursor.
    const normalized = updatedAt
      .replace(' ', 'T')
      .replace(/([+-]\d{2})$/, '$1:00');
    if (!Number.isFinite(Date.parse(normalized)) || id.length > 128) {
      return null;
    }
    return { updatedAt, id };
  } catch {
    return null;
  }
}

/**
 * Sub-millisecond-race fallback for the mutation routes: expireOverdueOffers
 * sweeps in bulk at transaction start, but an offer can cross expires_at
 * between that sweep and its row read. Whether it did is answered by Postgres -
 * `expired_now` is projected by the same SELECT that read the row under
 * FOR UPDATE, so the guard, the sweep and the list filters all act on one
 * `NOW()` instead of the guard re-deriving the answer from the Node process
 * clock. This performs the durable flip and appends the event (deduped by
 * `offer.expired:{id}`) for the row the database has just released.
 */
async function expireOfferNowInTransaction(
  client: { query: Pool['query'] },
  offer: {
    listing_id: string;
    buyer_id: string;
    seller_id: string;
    offer_price_gbp: string;
    conversation_id: string | null;
    expires_at: string;
    offered_by_user_id?: string | null;
    source?: string | null;
  },
  offerId: string,
  correlationId: string | null,
): Promise<void> {
  await client.query(
    `UPDATE listing_offers SET status = 'expired', expired_at = NOW(), updated_at = NOW() WHERE id = $1`,
    [offerId],
  );
  await appendDomainEvent(client, {
    aggregateType: 'offer',
    aggregateId: offerId,
    eventType: 'offer.expired',
    correlationId,
    deduplicationKey: `offer.expired:${offerId}`,
    payload: {
      offerId,
      listingId: offer.listing_id,
      buyerId: offer.buyer_id,
      sellerId: offer.seller_id,
      offerPriceGbp: Number(offer.offer_price_gbp),
      conversationId: offer.conversation_id,
      offeredByUserId: offer.offered_by_user_id ?? offer.buyer_id,
      // Additive: the fan-out discriminator so the expiry copy names a
      // seller's private offer instead of calling it a counter-offer.
      source: offer.source ?? undefined,
      // expires_at::text renders Postgres format ('2026-07-28 12:34:56.789+00')
      // which the drain handler's z.string().datetime() schema rejects —
      // normalise to ISO-8601 so the event does not dead-letter.
      expiresAt: new Date(offer.expires_at).toISOString(),
    },
  });
}

/**
 * Appends one `offer.expired` domain event per offer that just transitioned.
 * An offer can only leave `pending` once, and the deduplication key is
 * derived from the offer id, so each event is appended exactly once even if
 * the caller transaction is retried.
 */
export async function appendOfferExpiredEvents(
  client: { query: Pool['query'] },
  expiredOffers: ExpiredOfferRow[],
  correlationId: string | null,
): Promise<void> {
  for (const expiredOffer of expiredOffers) {
    await appendDomainEvent(client, {
      aggregateType: 'offer',
      aggregateId: expiredOffer.id,
      eventType: 'offer.expired',
      correlationId,
      deduplicationKey: `offer.expired:${expiredOffer.id}`,
      payload: {
        offerId: expiredOffer.id,
        listingId: expiredOffer.listing_id,
        buyerId: expiredOffer.buyer_id,
        sellerId: expiredOffer.seller_id,
        offerPriceGbp: Number(expiredOffer.offer_price_gbp),
        conversationId: expiredOffer.conversation_id,
        offeredByUserId: expiredOffer.offered_by_user_id ?? expiredOffer.buyer_id,
        // Additive: the fan-out discriminator so the expiry copy names a
        // seller's private offer instead of calling it a counter-offer.
        source: expiredOffer.source ?? undefined,
        // expires_at::text renders Postgres format ('2026-07-28 12:34:56.789+00')
        // which the drain handler's z.string().datetime() schema rejects —
        // normalise to ISO-8601 here so the event does not dead-letter.
        expiresAt: new Date(expiredOffer.expires_at).toISOString(),
      },
    });
  }
}

type OfferReplayRow = ListingOfferRow & { request_hash: string | null };

const OFFER_REPLAY_SELECT = `SELECT id, listing_id, buyer_id, seller_id,
       offer_price_gbp::text, original_price_gbp::text,
       counter_round, status, expires_at::text,
       ((status = 'pending' AND expires_at <= NOW()))::boolean AS expired_now,
       accepted_at::text, declined_at::text, expired_at::text, cancelled_at::text, order_id,
       conversation_id, parent_offer_id, metadata, offered_by_user_id,
       request_hash, created_at::text, updated_at::text
FROM listing_offers
WHERE offered_by_user_id = $1 AND idempotency_key = $2
LIMIT 1`;

/**
 * Looks up an offer by its author's idempotency key — used both for the
 * in-transaction replay pre-check (FOR UPDATE) and the post-rollback 23505
 * recovery path (plain read; the aborted transaction cannot query).
 */
async function lookupOfferByIdempotencyKey(
  queryable: { query: Pool['query'] },
  actorUserId: string,
  idempotencyKey: string,
  forUpdate: boolean,
): Promise<OfferReplayRow | null> {
  const result = await queryable.query<OfferReplayRow>(
    `${OFFER_REPLAY_SELECT}${forUpdate ? '\nFOR UPDATE' : ''}`,
    [actorUserId, idempotencyKey],
  );
  return result.rows[0] ?? null;
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null
    && (error as { code?: string }).code === '23505';
}

/**
 * Serialization failure (40001) or deadlock (40P01) — transient contention
 * between concurrent offer mutations (e.g. create's listing→offer lock
 * order vs accept's offer→listing order). Same contract as the bid path:
 * 409 OFFER_CONFLICT tells the client the write is retryable.
 */
function isSerializationConflict(error: unknown): boolean {
  const code = typeof error === 'object' && error !== null
    ? (error as { code?: string }).code
    : undefined;
  return code === '40001' || code === '40P01';
}

export const registerListingOfferRoutes = ({
  app,
  db,
  resolveAuthenticatedUserId,
  calculatePlatformChargeGbp,
  authorizeInternalServiceRequest,
  enqueueOutboxDrain,
  triggerSmartSellEvaluation,
}: ListingOffersRouteDependencies) => {
  app.post('/listings/:listingId/offers', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { listingId } = z
      .object({ listingId: z.string().min(2).max(120) })
      .parse(request.params);
    const payload = createOfferSchema.parse(request.body);
    if (payload.listingId && payload.listingId !== listingId) {
      reply.code(422);
      return { ok: false, error: 'Listing ID does not match the route' };
    }

    const requestHash = crypto
      .createHash('sha256')
      .update(JSON.stringify({
        listingId,
        offerPriceGbp: payload.offerPriceGbp,
        expiryHours: payload.expiryHours,
        conversationId: payload.conversationId ?? null,
        // A replay under the same key with a DIFFERENT target is a different
        // offer — the hash must name the target or the replay would silently
        // return the original row's recipient.
        targetUserId: payload.targetUserId ?? null,
      }))
      .digest('hex');
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const expiredOffers = await expireOverdueOffers(client);
      await appendOfferExpiredEvents(client, expiredOffers, request.id);
      if (payload.idempotencyKey) {
        const replay = await lookupOfferByIdempotencyKey(
          client, actorUserId, payload.idempotencyKey, true,
        );
        if (replay) {
          if (replay.request_hash !== requestHash) {
            await client.query('ROLLBACK');
            reply.code(409);
            return {
              ok: false,
              error: 'Idempotency key was already used with a different offer payload',
              code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
            };
          }
          await client.query('COMMIT');
          return { ok: true, idempotent: true, offer: mapRow(replay) };
        }
      }

      // Lock the listing through offer creation so it cannot transition to
      // paused/sold between validation and insertion.
      const listingResult = await client.query<{
        id: string;
        seller_id: string;
        price_gbp: string;
        status: string;
        min_offer_pct: number | null;
        accepts_offers: boolean;
      }>(
        `SELECT id, seller_id, price_gbp::text, status, min_offer_pct, accepts_offers
         FROM listings
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [listingId],
      );
      if (!listingResult.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Listing not found' };
      }
      const listing = listingResult.rows[0];
      if (listing.status !== 'active') {
        await client.query('ROLLBACK');
        reply.code(409);
        return { ok: false, error: 'Listing is not active' };
      }

      // ── Seller-authored targeted offer (private offer) ─────────────
      //
      // `targetUserId` present: the listing's SELLER composes an offer to one
      // specific person — the lever neither the fan-out (all wishlist likers,
      // no recipient choice) nor the counter (a reply inside an open
      // negotiation) covers: sweetening a specific live chat. Row semantics
      // are the fan-out's exactly — one pending listing_offers row with
      // offered_by_user_id = seller and buyer_id = the target — so the whole
      // lifecycle runs unchanged: the buyer accepts, declines or counters it,
      // the row expires, acceptance creates the order through the same
      // acceptance path, and the authorship-keyed segmentation, the
      // private-offer copy and the notification routing all apply as-is.
      //
      // Gating decision (the fan-out's membership rule, scoped to this
      // surface): conversation participants. A DM must exist between the
      // seller and the target — the entry point is the chat rail, and the
      // thread is the truthful membership record. Wishlist likers are
      // deliberately NOT an alternate gate here: the fan-out owns that
      // relationship, and a targeted offer composed from a conversation must
      // not silently widen to "anyone who ever liked the listing".
      //
      // Guards reused from the buyer create, with the seller-authored
      // exceptions the counter route already establishes:
      //  - one-pending-per-buyer/listing: the fan-out's skip logic, answered
      //    as a 409 — a targeted offer must not clobber an open negotiation.
      //  - the 2x price cap: same as create and the fan-out.
      //  - the seller-declared floor: NOT applied — a seller's own price move
      //    is never floor-checked (the counter route's rule; the fan-out
      //    never checks it either).
      //  - the accepts-offers opt-out: NOT applied — it gates INBOUND offers
      //    ("this seller is not accepting offers"); the seller's own send is
      //    not inbound.
      //  - holiday mode (SELLER_AWAY): NOT applied at create — the author is
      //    the away seller themselves, demonstrably active in the app (the
      //    counter route's rule); the buyer's eventual accept is the
      //    conversion gate and re-checks it there.
      if (payload.targetUserId !== undefined) {
        if (listing.seller_id !== actorUserId) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Only the listing owner can send a targeted offer' };
        }
        if (payload.targetUserId === actorUserId) {
          await client.query('ROLLBACK');
          reply.code(400);
          return { ok: false, error: 'Cannot send an offer to yourself' };
        }

        // Seller reach (lib/sellerReach.ts): a 'suspended' seller is excluded
        // from distribution — authoring a fresh offer to a specific buyer is
        // exercising the ability to sell, and per the accept route's own rule
        // there is no "demonstrably active" exemption for this state.
        const targetedSellerReach = await getSellerReach(client, actorUserId);
        if (targetedSellerReach?.state === 'suspended') {
          await client.query('ROLLBACK');
          reply.code(409);
          return {
            ok: false,
            error: 'This seller is currently restricted — their listings are not available for purchase',
            code: 'SELLER_RESTRICTED',
          };
        }

        // Membership: a supplied conversationId must be a real thread between
        // the seller and the target (it drives card placement and the
        // notification deep link — the same validation the buyer path runs
        // against its own participants); without one, a DM must still exist
        // between the two, and the row carries conversation_id NULL so the
        // chat-card resolver finds the shared DM — the fan-out's fallback.
        if (payload.conversationId) {
          const convoResult = await client.query(
            `SELECT 1 FROM chat_conversations c
             WHERE c.id = $1
               AND EXISTS (
                 SELECT 1 FROM chat_members m
                 WHERE m.conversation_id = c.id AND m.user_id = $2
               )
               AND EXISTS (
                 SELECT 1 FROM chat_members m
                 WHERE m.conversation_id = c.id AND m.user_id = $3
               )
             LIMIT 1`,
            [payload.conversationId, actorUserId, payload.targetUserId],
          );
          if (!convoResult.rowCount) {
            await client.query('ROLLBACK');
            reply.code(422);
            return {
              ok: false,
              error: 'conversationId is not a thread between the offer participants',
              code: 'OFFER_CONVERSATION_INVALID',
            };
          }
        } else {
          const membershipResult = await client.query(
            `SELECT 1 FROM chat_conversations c
             WHERE c.type = 'dm'
               AND EXISTS (
                 SELECT 1 FROM chat_members m
                 WHERE m.conversation_id = c.id AND m.user_id = $1
               )
               AND EXISTS (
                 SELECT 1 FROM chat_members m
                 WHERE m.conversation_id = c.id AND m.user_id = $2
               )
             LIMIT 1`,
            [actorUserId, payload.targetUserId],
          );
          if (!membershipResult.rowCount) {
            await client.query('ROLLBACK');
            reply.code(422);
            return {
              ok: false,
              error: 'You can only send a targeted offer to someone you have a conversation with',
              code: 'OFFER_TARGET_NOT_PERMITTED',
            };
          }
        }

        // One pending offer per buyer/listing — the fan-out's skip logic, as
        // a refusal: expireOverdueOffers ran at transaction start, so a
        // 'pending' row here is genuinely actionable, and a targeted offer
        // must not clobber it. The seller's lever for an open negotiation is
        // the counter route, not this one.
        const pendingTargetResult = await client.query(
          `SELECT 1 FROM listing_offers
           WHERE listing_id = $1 AND buyer_id = $2 AND status = 'pending'
           LIMIT 1`,
          [listingId, payload.targetUserId],
        );
        if (pendingTargetResult.rowCount) {
          await client.query('ROLLBACK');
          reply.code(409);
          return {
            ok: false,
            error: 'This buyer already has a live offer on this listing',
            code: 'OFFER_ALREADY_PENDING',
          };
        }

        const targetedOriginalPriceGbp = Number(listing.price_gbp);
        if (payload.offerPriceGbp > targetedOriginalPriceGbp * 2) {
          await client.query('ROLLBACK');
          reply.code(422);
          return { ok: false, error: 'Offer amount is unreasonably high' };
        }

        const targetedOfferId = `offer_${crypto.randomUUID()}`;
        const targetedResult = await client.query<ListingOfferRow>(
          `INSERT INTO listing_offers (
             id, listing_id, buyer_id, seller_id,
             offer_price_gbp, original_price_gbp,
             counter_round, status, expires_at,
             conversation_id, parent_offer_id, metadata,
             offered_by_user_id, idempotency_key, request_hash
           )
           VALUES ($1, $2, $3, $4, $5, $6, 0, 'pending', NOW() + (CAST($7 AS integer) * INTERVAL '1 hour'), $8, NULL, $9::jsonb, $4, $10, $11)
           RETURNING id, listing_id, buyer_id, seller_id,
                     offer_price_gbp::text, original_price_gbp::text,
                     counter_round, status, expires_at::text,
                     ((status = 'pending' AND expires_at <= NOW()))::boolean AS expired_now,
                     accepted_at::text, declined_at::text, expired_at::text, cancelled_at::text, order_id,
                     conversation_id, parent_offer_id, metadata, offered_by_user_id,
                     created_at::text, updated_at::text`,
          [
            targetedOfferId,
            listingId,
            payload.targetUserId,
            listing.seller_id,
            payload.offerPriceGbp,
            targetedOriginalPriceGbp,
            payload.expiryHours,
            payload.conversationId ?? null,
            // The discriminator is server-owned: client metadata merges in
            // first, then the source is stamped, so a client can never
            // relabel its own row's fan-out discriminator.
            JSON.stringify({
              ...(payload.metadata ?? {}),
              source: PRIVATE_OFFER_SOURCE,
              ...(payload.message ? { offerMessage: payload.message } : {}),
            }),
            payload.idempotencyKey ?? null,
            requestHash,
          ],
        );

        await appendDomainEvent(client, {
          aggregateType: 'offer',
          aggregateId: targetedOfferId,
          eventType: 'offer.created',
          actorId: actorUserId,
          correlationId: request.id,
          idempotencyKey: payload.idempotencyKey ?? targetedOfferId,
          deduplicationKey: `offer.created:${targetedOfferId}`,
          payload: {
            offerId: targetedOfferId,
            listingId,
            buyerId: payload.targetUserId,
            sellerId: listing.seller_id,
            amountGbp: payload.offerPriceGbp,
            // The deadline as the database wrote it (normalised to ISO-8601).
            expiresAt: new Date(targetedResult.rows[0].expires_at).toISOString(),
            counterRound: 0,
            conversationId: payload.conversationId ?? null,
            // Who authored the offer — the seller. The drain inspects this:
            // seller-authored offers notify the buyer (the target), not the
            // seller who just pressed send.
            offeredByUserId: actorUserId,
            // The private-offer discriminator — the same fact
            // 'offer_to_likers' rows carry, so the terminal copy and the row
            // label name this row a private offer instead of a counter-offer.
            source: PRIVATE_OFFER_SOURCE,
            message: payload.message ?? null,
          },
        });

        await client.query('COMMIT');
        try {
          await enqueueOutboxDrain();
        } catch (error) {
          // The event is already durable. The periodic drain will retry even
          // when Redis is temporarily unavailable at commit time.
          app.log.error({ err: error, offerId: targetedOfferId }, 'Failed to enqueue targeted-offer outbox drain');
        }
        // No Smart Sell evaluation trigger: the fan-out does not fire it
        // either — Smart Sell decides on offers the seller did NOT author,
        // and auto-accepting the seller's own row would be absurd.
        reply.code(201);
        return { ok: true, offer: mapRow(targetedResult.rows[0]) };
      }

      if (listing.seller_id === actorUserId) {
        await client.query('ROLLBACK');
        reply.code(400);
        return { ok: false, error: 'Cannot make an offer on your own listing' };
      }
      // Seller offer opt-out (migration 378): the listing exists and is
      // buyable, but its seller closed offers — reject inside the lock so a
      // concurrent PATCH cannot opt out between the check and the insert.
      if (listing.accepts_offers === false) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'This seller is not accepting offers on this listing',
          code: 'OFFERS_DISABLED',
          messageSeller: true,
        };
      }

      // Holiday mode is a hard pause — the product tells buyers "listings
      // are paused" on the seller's profile, so a new offer against an away
      // seller must be rejected, not accepted into a queue nobody is
      // watching. lib/sellerAway.ts owns the effective-away definition
      // (a declared return date that has passed already ended the pause).
      const sellerAway = await fetchSellerAwayState(client, listing.seller_id);
      if (sellerAway.away) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'This seller is away — their listings are paused until they return',
          code: 'SELLER_AWAY',
          sellerAwayUntil: sellerAway.awayUntil,
          awayMessage: sellerAway.awayMessage,
        };
      }

      // Seller reach (lib/sellerReach.ts): a 'suspended' seller is excluded
      // from distribution — a new offer is purchase intent toward a listing
      // that cannot transact, so it is rejected. 'limited' does not block.
      const sellerReach = await getSellerReach(client, listing.seller_id);
      if (sellerReach?.state === 'suspended') {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'This seller is currently restricted — their listings are not available for purchase',
          code: 'SELLER_RESTRICTED',
        };
      }
      // A client-supplied conversationId decides where offer notifications
      // deep-link and where the in-thread offer card lands — verify it is a
      // real thread with BOTH participants as members rather than trusting
      // the payload blindly.
      if (payload.conversationId) {
        const convoResult = await client.query(
          `SELECT 1 FROM chat_conversations c
           WHERE c.id = $1
             AND EXISTS (
               SELECT 1 FROM chat_members m
               WHERE m.conversation_id = c.id AND m.user_id = $2
             )
             AND EXISTS (
               SELECT 1 FROM chat_members m
               WHERE m.conversation_id = c.id AND m.user_id = $3
             )
           LIMIT 1`,
          [payload.conversationId, actorUserId, listing.seller_id],
        );
        if (!convoResult.rowCount) {
          await client.query('ROLLBACK');
          reply.code(422);
          return {
            ok: false,
            error: 'conversationId is not a thread between the offer participants',
            code: 'OFFER_CONVERSATION_INVALID',
          };
        }
      }

      const originalPriceGbp = Number(listing.price_gbp);
      if (payload.offerPriceGbp > originalPriceGbp * 2) {
        await client.query('ROLLBACK');
        reply.code(422);
        return { ok: false, error: 'Offer amount is unreasonably high' };
      }

      // Seller-declared offer floor (migration 362): a percentage of the
      // current list price below which offers are rejected outright. The
      // response carries the computed floor and a messageSeller signal so
      // the composer can reroute the buyer into the conversation instead of
      // a dead submission — same shape GET offer-quote returns. An offer at
      // exactly the floor is admissible.
      const offerFloorGbp = computeOfferFloorGbp(originalPriceGbp, listing.min_offer_pct);
      if (offerFloorGbp !== null && payload.offerPriceGbp < offerFloorGbp) {
        await client.query('ROLLBACK');
        reply.code(422);
        return {
          ok: false,
          error: `This seller is not accepting offers below ${offerFloorGbp.toFixed(2)} GBP`,
          code: 'OFFER_BELOW_FLOOR',
          floorPriceGbp: offerFloorGbp,
          messageSeller: true,
        };
      }

      // Cancel any prior pending offers by this buyer on the same listing —
      // only one active offer per buyer/listing at a time. Each cancelled
      // offer gets its own `offer.cancelled` domain event (same event the
      // buyer-initiated cancel route and listingCommandService emit) so the
      // counterparty is notified instead of the offer silently disappearing.
      // The deduplication key is derived from the offer id, so a retried
      // transaction cannot double-notify.
      //
      // The event carries the SAME actor fields every other cancel emitter
      // carries (offeredByUserId / source / cancelledByUserId): the supersede
      // is buyer-initiated, so without them the drain defaulted to the
      // seller-cancelled copy and told the buyer their own offer "was
      // cancelled by the seller" — false attribution, while the seller heard
      // nothing. With them the drain's buyer-initiated branch fires: the
      // buyer's own row cancels without blaming the seller, and a seller's
      // fan-out/private row the buyer supersedes notifies the seller per the
      // cancel-route precedent.
      const supersededOffers = await client.query<{
        id: string;
        buyer_id: string;
        seller_id: string;
        offer_price_gbp: string;
        conversation_id: string | null;
        offered_by_user_id: string | null;
        /** The fan-out discriminator ('offer_to_likers' / 'private_offer');
         *  null on the buyer's own earlier offers and counters. */
        source: string | null;
      }>(
        `UPDATE listing_offers
         SET status = 'cancelled', cancelled_at = NOW(), updated_at = NOW()
         WHERE listing_id = $1 AND buyer_id = $2 AND status = 'pending'
         RETURNING id, buyer_id, seller_id, offer_price_gbp::text, conversation_id,
                   offered_by_user_id, metadata->>'source' AS source`,
        [listingId, actorUserId],
      );
      for (const superseded of supersededOffers.rows) {
        await appendDomainEvent(client, {
          aggregateType: 'offer',
          aggregateId: superseded.id,
          eventType: 'offer.cancelled',
          actorId: actorUserId,
          correlationId: request.id,
          deduplicationKey: `offer.cancelled:${superseded.id}`,
          payload: {
            offerId: superseded.id,
            listingId,
            buyerId: superseded.buyer_id,
            sellerId: superseded.seller_id,
            offerPriceGbp: Number(superseded.offer_price_gbp),
            conversationId: superseded.conversation_id,
            // Who authored the superseded row — the buyer for their own
            // earlier offer, the seller for a fan-out/private row they
            // engaged with. Drives the drain's copy noun and routing.
            offeredByUserId: superseded.offered_by_user_id ?? superseded.buyer_id,
            // The buyer pressing submit IS the cancelling actor — the
            // cancel-route precedent: buyer-initiated cancels notify the
            // counterparty (the seller), never a self-notification.
            cancelledByUserId: actorUserId,
            // Additive: the fan-out discriminator so the copy says
            // "private offer" — not "counter-offer" — when the superseded
            // row is the seller's offer-to-likers send.
            source: superseded.source ?? undefined,
          },
        });
      }

      const offerId = `offer_${crypto.randomUUID()}`;

      // The deadline is computed by Postgres, from the same instant the row is
      // written and the same clock every reader compares it against
      // (expireOverdueOffers, offerStatusFilterClause, the accept guards).
      // `payload.expiryHours` is already schema-bounded (MIN_OFFER_HOURS..
      // MAX_OFFER_HOURS), so the client chooses a duration and the database
      // anchors it - previously the anchor was this process's clock, which let
      // a host ahead of the database create an offer that was born expired.
      const result = await client.query<ListingOfferRow>(
        `INSERT INTO listing_offers (
           id, listing_id, buyer_id, seller_id,
           offer_price_gbp, original_price_gbp,
           counter_round, status, expires_at,
           conversation_id, parent_offer_id, metadata,
           offered_by_user_id, idempotency_key, request_hash
         )
         VALUES ($1, $2, $3, $4, $5, $6, 0, 'pending', NOW() + (CAST($7 AS integer) * INTERVAL '1 hour'), $8, NULL, $9::jsonb, $3, $10, $11)
         RETURNING id, listing_id, buyer_id, seller_id,
                   offer_price_gbp::text, original_price_gbp::text,
                   counter_round, status, expires_at::text,
                   ((status = 'pending' AND expires_at <= NOW()))::boolean AS expired_now,
                   accepted_at::text, declined_at::text, expired_at::text, cancelled_at::text, order_id,
                   conversation_id, parent_offer_id, metadata, offered_by_user_id,
                   created_at::text, updated_at::text`,
        [
          offerId,
          listingId,
          actorUserId,
          listing.seller_id,
          payload.offerPriceGbp,
          originalPriceGbp,
          payload.expiryHours,
          payload.conversationId ?? null,
          JSON.stringify({
            ...(payload.metadata ?? {}),
            ...(payload.message ? { offerMessage: payload.message } : {}),
          }),
          payload.idempotencyKey ?? null,
          requestHash,
        ],
      );

      await appendDomainEvent(client, {
        aggregateType: 'offer',
        aggregateId: offerId,
        eventType: 'offer.created',
        actorId: actorUserId,
        correlationId: request.id,
        idempotencyKey: payload.idempotencyKey ?? offerId,
        deduplicationKey: `offer.created:${offerId}`,
        payload: {
          offerId,
          listingId,
          buyerId: actorUserId,
          sellerId: listing.seller_id,
          amountGbp: payload.offerPriceGbp,
          // The deadline as the database wrote it (expires_at::text renders
          // Postgres format — normalise to ISO-8601 so the event does not
          // dead-letter).
          expiresAt: new Date(result.rows[0].expires_at).toISOString(),
          counterRound: 0,
          conversationId: payload.conversationId ?? null,
          // Extra keys are stripped by the drain's non-strict payload
          // schema; the durable row's metadata.offerMessage is the
          // canonical store — this echo is for future card renderers.
          message: payload.message ?? null,
        },
      });

      await client.query('COMMIT');
      try {
        await enqueueOutboxDrain();
      } catch (error) {
        // The event is already durable. The periodic drain will retry even
        // when Redis is temporarily unavailable at commit time.
        app.log.error({ err: error, offerId }, 'Failed to enqueue offer outbox drain');
      }
      // Fire-and-forget Smart Sell evaluation. If the listing has an active
      // policy, the evaluation worker will decide whether to accept, counter,
      // or escalate. This is non-blocking — the offer is already durable.
      if (triggerSmartSellEvaluation) {
        try {
          triggerSmartSellEvaluation(result.rows[0].id);
        } catch (error) {
          app.log.error({ err: error, offerId: result.rows[0].id }, 'Failed to trigger Smart Sell evaluation');
        }
      }
      reply.code(201);
      return { ok: true, offer: mapRow(result.rows[0]) };
    } catch (error) {
      await client.query('ROLLBACK');
      // Unique violation on (offered_by_user_id, idempotency_key): a
      // concurrent request with the same key committed first — this is an
      // idempotent replay, not a failure. Recover the winner's row after
      // rollback (the aborted transaction cannot query).
      if (isUniqueViolation(error) && payload.idempotencyKey) {
        const replayed = await lookupOfferByIdempotencyKey(
          db, actorUserId, payload.idempotencyKey, false,
        );
        if (replayed) {
          if (replayed.request_hash !== requestHash) {
            reply.code(409);
            return {
              ok: false,
              error: 'Idempotency key was already used with a different offer payload',
              code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
            };
          }
          return { ok: true, idempotent: true, offer: mapRow(replayed) };
        }
      }
      if (isSerializationConflict(error)) {
        reply.code(409);
        return { ok: false, error: 'Offer conflict — please retry', code: 'OFFER_CONFLICT' };
      }
      app.log.error({ err: error }, 'Failed to create listing offer');
      reply.code(500);
      return { ok: false, error: 'Failed to create offer' };
    } finally {
      client.release();
    }
  });

  app.post('/offers/:offerId/counter', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { offerId } = offerIdParamsSchema.parse(request.params);
    const payload = counterOfferSchema.parse(request.body);
    const requestHash = crypto
      .createHash('sha256')
      .update(JSON.stringify({
        parentOfferId: offerId,
        offerPriceGbp: payload.offerPriceGbp,
        expiryHours: payload.expiryHours,
        conversationId: payload.conversationId ?? null,
      }))
      .digest('hex');
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const expiredOffers = await expireOverdueOffers(client);
      await appendOfferExpiredEvents(client, expiredOffers, request.id);
      const replay = await lookupOfferByIdempotencyKey(
        client, actorUserId, payload.idempotencyKey, true,
      );
      if (replay) {
        if (replay.request_hash !== requestHash) {
          await client.query('ROLLBACK');
          reply.code(409);
          return {
            ok: false,
            error: 'Idempotency key was already used with a different counter payload',
            code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
          };
        }
        await client.query('COMMIT');
        return { ok: true, idempotent: true, offer: mapRow(replay) };
      }

      const parentResult = await client.query<ListingOfferRow & { source: string | null }>(
        `SELECT id, listing_id, buyer_id, seller_id,
                offer_price_gbp::text, original_price_gbp::text,
                counter_round, status, expires_at::text,
                ((status = 'pending' AND expires_at <= NOW()))::boolean AS expired_now,
                accepted_at::text, declined_at::text, expired_at::text, cancelled_at::text, order_id,
                conversation_id, parent_offer_id, metadata, offered_by_user_id,
                metadata->>'source' AS source,
                created_at::text, updated_at::text
         FROM listing_offers
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [offerId],
      );
      const parent = parentResult.rows[0];
      if (!parent) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Offer not found' };
      }
      if (actorUserId !== parent.buyer_id && actorUserId !== parent.seller_id) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only an offer participant can counter' };
      }
      if ((parent.offered_by_user_id ?? parent.buyer_id) === actorUserId) {
        await client.query('ROLLBACK');
        reply.code(409);
        return { ok: false, error: 'The other participant must respond before you counter again' };
      }
      if (parent.status !== 'pending') {
        await client.query('ROLLBACK');
        // Same contract as accept: a lazily-expired row answers 410.
        if (parent.status === 'expired') {
          reply.code(410);
          return { ok: false, error: 'Offer has expired' };
        }
        reply.code(409);
        return { ok: false, error: `A ${parent.status} offer cannot be countered` };
      }
      // Postgres answers whether the offer being countered is past its deadline
      // — `expired_now` is projected by the locked SELECT that read this row, so
      // the guard and the inline sweep act on one `NOW()` instead of the guard
      // re-deriving the answer from the host clock.
      if (parent.expired_now) {
        await expireOfferNowInTransaction(client, parent, offerId, request.id);
        await client.query('COMMIT');
        reply.code(410);
        return { ok: false, error: 'Offer has expired' };
      }
      if (parent.counter_round >= 10) {
        await client.query('ROLLBACK');
        reply.code(409);
        return { ok: false, error: 'Maximum counter-offer depth reached' };
      }

      // Same hard-pause rule as offer creation: when the buyer counters,
      // the seller is the one who must respond — an away seller cannot.
      // A counter authored BY the away seller is allowed: they are clearly
      // active in the app despite the pause flag.
      if (actorUserId === parent.buyer_id) {
        const sellerAway = await fetchSellerAwayState(client, parent.seller_id);
        if (sellerAway.away) {
          await client.query('ROLLBACK');
          reply.code(409);
          return {
            ok: false,
            error: 'This seller is away — their listings are paused until they return',
            code: 'SELLER_AWAY',
            sellerAwayUntil: sellerAway.awayUntil,
            awayMessage: sellerAway.awayMessage,
          };
        }

        // Seller reach (lib/sellerReach.ts): a buyer-authored counter is
        // fresh purchase intent toward a suspended seller whose listings
        // cannot transact — rejected. A suspended seller's own counter
        // binds nobody; the accept route is the order-bind gate.
        const counterSellerReach = await getSellerReach(client, parent.seller_id);
        if (counterSellerReach?.state === 'suspended') {
          await client.query('ROLLBACK');
          reply.code(409);
          return {
            ok: false,
            error: 'This seller is currently restricted — their listings are not available for purchase',
            code: 'SELLER_RESTRICTED',
          };
        }
      }

      const listing = await client.query<{
        status: string;
        price_gbp: string;
        min_offer_pct: number | null;
      }>(
        `SELECT status, price_gbp::text, min_offer_pct
         FROM listings
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [parent.listing_id],
      );
      if (!listing.rowCount || listing.rows[0].status !== 'active') {
        await client.query('ROLLBACK');
        reply.code(409);
        return { ok: false, error: 'Listing is no longer available for counter-offers' };
      }
      if (payload.offerPriceGbp > Number(listing.rows[0].price_gbp) * 2) {
        await client.query('ROLLBACK');
        reply.code(422);
        return { ok: false, error: 'Counter amount is unreasonably high' };
      }

      // Same seller-declared floor as offer creation (migration 362): the
      // floor binds every buyer submission, not just the opener — without
      // it a buyer could counter below the floor the create route and the
      // offer-quote advisory both enforce. Seller-authored counters are
      // the seller's own price and are never floor-checked. Response shape
      // matches POST /listings/:id/offers so the composer reuses one
      // below-floor path.
      if (actorUserId === parent.buyer_id) {
        const counterFloorGbp = computeOfferFloorGbp(
          Number(listing.rows[0].price_gbp),
          listing.rows[0].min_offer_pct,
        );
        if (counterFloorGbp !== null && payload.offerPriceGbp < counterFloorGbp) {
          await client.query('ROLLBACK');
          reply.code(422);
          return {
            ok: false,
            error: `This seller is not accepting offers below ${counterFloorGbp.toFixed(2)} GBP`,
            code: 'OFFER_BELOW_FLOOR',
            floorPriceGbp: counterFloorGbp,
            messageSeller: true,
          };
        }
      }

      // Same contract as create: an explicitly-passed conversationId must
      // be a real thread between both participants — it drives notification
      // routing and card placement.
      if (payload.conversationId) {
        const convoResult = await client.query(
          `SELECT 1 FROM chat_conversations c
           WHERE c.id = $1
             AND EXISTS (
               SELECT 1 FROM chat_members m
               WHERE m.conversation_id = c.id AND m.user_id = $2
             )
             AND EXISTS (
               SELECT 1 FROM chat_members m
               WHERE m.conversation_id = c.id AND m.user_id = $3
             )
           LIMIT 1`,
          [payload.conversationId, parent.buyer_id, parent.seller_id],
        );
        if (!convoResult.rowCount) {
          await client.query('ROLLBACK');
          reply.code(422);
          return {
            ok: false,
            error: 'conversationId is not a thread between the offer participants',
            code: 'OFFER_CONVERSATION_INVALID',
          };
        }
      }

      const nextOfferId = `offer_${crypto.randomUUID()}`;
      const nextRound = parent.counter_round + 1;
      await client.query(
        `UPDATE listing_offers
         SET status = 'countered', updated_at = NOW()
         WHERE id = $1 AND status = 'pending'`,
        [offerId],
      );
      // The countered offer's deadline is anchored by Postgres, not by this
      // process — see the offer-creation route.
      const inserted = await client.query<ListingOfferRow>(
        `INSERT INTO listing_offers (
           id, listing_id, buyer_id, seller_id,
           offer_price_gbp, original_price_gbp,
           counter_round, status, expires_at,
           conversation_id, parent_offer_id, metadata,
           offered_by_user_id, idempotency_key, request_hash
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', NOW() + (CAST($8 AS integer) * INTERVAL '1 hour'), $9, $10, $14::jsonb, $11, $12, $13)
         RETURNING id, listing_id, buyer_id, seller_id,
                   offer_price_gbp::text, original_price_gbp::text,
                   counter_round, status, expires_at::text,
                   ((status = 'pending' AND expires_at <= NOW()))::boolean AS expired_now,
                   accepted_at::text, declined_at::text, expired_at::text, cancelled_at::text, order_id,
                   conversation_id, parent_offer_id, metadata, offered_by_user_id,
                   created_at::text, updated_at::text`,
        [
          nextOfferId,
          parent.listing_id,
          parent.buyer_id,
          parent.seller_id,
          payload.offerPriceGbp,
          parent.original_price_gbp,
          nextRound,
          payload.expiryHours,
          payload.conversationId ?? parent.conversation_id,
          offerId,
          actorUserId,
          payload.idempotencyKey,
          requestHash,
          JSON.stringify(payload.message ? { offerMessage: payload.message } : {}),
        ],
      );
      await appendDomainEvent(client, {
        aggregateType: 'offer',
        aggregateId: nextOfferId,
        eventType: 'offer.countered',
        actorId: actorUserId,
        correlationId: request.id,
        idempotencyKey: payload.idempotencyKey,
        deduplicationKey: `offer.countered:${nextOfferId}`,
        payload: {
          offerId: nextOfferId,
          parentOfferId: offerId,
          listingId: parent.listing_id,
          buyerId: parent.buyer_id,
          sellerId: parent.seller_id,
          offeredByUserId: actorUserId,
          counterRound: nextRound,
          offerPriceGbp: payload.offerPriceGbp,
          // The deadline as the database wrote it (normalised to ISO-8601).
          expiresAt: new Date(inserted.rows[0].expires_at).toISOString(),
          conversationId: inserted.rows[0].conversation_id,
          message: payload.message ?? null,
        },
      });
      await client.query('COMMIT');
      try {
        await enqueueOutboxDrain();
      } catch (error) {
        app.log.error({ err: error, offerId: nextOfferId }, 'Failed to enqueue counter-offer outbox');
      }
      reply.code(201);
      return { ok: true, idempotent: false, offer: mapRow(inserted.rows[0]) };
    } catch (error) {
      await client.query('ROLLBACK');
      // Same 23505 recovery as create — a concurrent counter with the same
      // idempotency key committed first.
      if (isUniqueViolation(error)) {
        const replayed = await lookupOfferByIdempotencyKey(
          db, actorUserId, payload.idempotencyKey, false,
        );
        if (replayed) {
          if (replayed.request_hash !== requestHash) {
            reply.code(409);
            return {
              ok: false,
              error: 'Idempotency key was already used with a different counter payload',
              code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
            };
          }
          return { ok: true, idempotent: true, offer: mapRow(replayed) };
        }
      }
      if (isSerializationConflict(error)) {
        reply.code(409);
        return { ok: false, error: 'Offer conflict — please retry', code: 'OFFER_CONFLICT' };
      }
      app.log.error({ err: error, offerId }, 'Failed to counter listing offer');
      reply.code(500);
      return { ok: false, error: 'Failed to counter offer' };
    } finally {
      client.release();
    }
  });

  // ── Offer price quote ────────────────────────────────────────────
  //
  // GET /listings/:listingId/offer-quote?amount=X
  //
  // Cheap advisory read the make-offer composer consults (debounced) while
  // the buyer types an amount. Reports whether the offer would clear the
  // seller-declared floor so the composer can show the real floor and a
  // "Message seller" path instead of submitting a doomed write. Advisory
  // only — POST /listings/:id/offers re-enforces the same floor inside the
  // listing row lock.
  app.get('/listings/:listingId/offer-quote', async (request, reply) => {
    resolveAuthenticatedUserId(request);
    const { listingId } = z
      .object({ listingId: z.string().min(2).max(120) })
      .parse(request.params);
    const { amount } = offerQuoteQuerySchema.parse(request.query ?? {});

    const listingResult = await db.query<{
      status: string;
      price_gbp: string;
      min_offer_pct: number | null;
      accepts_offers: boolean;
    }>(
      `SELECT status, price_gbp::text, min_offer_pct, accepts_offers
       FROM listings
       WHERE id = $1
       LIMIT 1`,
      [listingId],
    );
    if (!listingResult.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Listing not found' };
    }
    const listing = listingResult.rows[0];
    const floorPriceGbp = computeOfferFloorGbp(Number(listing.price_gbp), listing.min_offer_pct);

    if (listing.status !== 'active') {
      return {
        ok: true,
        accepted: false,
        reason: 'listing_unavailable',
        ...(floorPriceGbp !== null ? { floorPriceGbp } : {}),
      };
    }
    // Seller opt-out previews the same truth POST enforces — the composer
    // can swap straight to "Message seller" instead of a dead submission.
    if (listing.accepts_offers === false) {
      return {
        ok: true,
        accepted: false,
        reason: 'offers_disabled',
        messageSeller: true,
      };
    }
    if (floorPriceGbp !== null && amount < floorPriceGbp) {
      return {
        ok: true,
        accepted: false,
        reason: 'below_floor',
        floorPriceGbp,
        messageSeller: true,
      };
    }
    return {
      ok: true,
      accepted: true,
      ...(floorPriceGbp !== null ? { floorPriceGbp } : {}),
    };
  });

  app.get('/listings/:listingId/offers', async (request) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { listingId } = z
      .object({ listingId: z.string().min(2).max(120) })
      .parse(request.params);
    const { status, limit } = listQuerySchema.parse(request.query ?? {});

    const listingResult = await db.query<{ seller_id: string }>(
      `SELECT seller_id FROM listings WHERE id = $1 LIMIT 1`,
      [listingId],
    );
    if (!listingResult.rowCount) {
      return { ok: true, offers: [] };
    }
    // Buyers see their own offers; sellers see all offers on their listing.
    const isSeller = listingResult.rows[0].seller_id === actorUserId;

    const params: unknown[] = [listingId];
    if (!isSeller) params.push(actorUserId);
    const buyerClause = isSeller ? '' : `AND buyer_id = $${params.length}`;
    const statusClause = offerStatusFilterClause(status, params);
    params.push(limit);
    const limitClause = `LIMIT $${params.length}`;

    const result = await db.query<ListedOfferRow>(
      `SELECT id, listing_id, buyer_id, seller_id,
              offer_price_gbp::text, original_price_gbp::text,
              counter_round, status, expires_at::text,
              ((status = 'pending' AND expires_at <= NOW()))::boolean AS expired_now,
              NOW()::text AS server_now,
              checkout_hold.reservation_status,
              TO_CHAR(checkout_hold.reservation_expires_at AT TIME ZONE 'UTC',
                      'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS reservation_expires_at,
              checkout_hold.reservation_expired::boolean AS reservation_expired,
              accepted_at::text, declined_at::text, expired_at::text, cancelled_at::text, order_id,
              conversation_id, parent_offer_id, metadata, offered_by_user_id,
              created_at::text, updated_at::text
       FROM listing_offers
       LEFT JOIN LATERAL (
         SELECT r.status AS reservation_status,
                r.expires_at AS reservation_expires_at,
                (r.status = 'active' AND r.expires_at <= NOW()) AS reservation_expired
         FROM listing_checkout_reservations r
         WHERE r.offer_id = listing_offers.id
       ) checkout_hold ON TRUE
       WHERE listing_id = $1
         ${buyerClause}
         ${statusClause}
       ORDER BY created_at DESC
       ${limitClause}`,
      params,
    );

    // One statement, one instant: `expired_now`, `reservation_expired` and
    // `server_now` are all Postgres's own answers computed at the same
    // `NOW()`, which is what makes them safe to render next to each other and
    // safe for the app to count down against. An empty list has nothing to
    // time, so it carries no stamp.
    const [firstRow] = result.rows;
    return {
      ok: true,
      offers: result.rows.map(mapRow),
      serverNow: firstRow ? toIsoUtc(firstRow.server_now) : null,
    };
  });

  app.get('/users/me/offers', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { status, limit, cursor } = myOffersQuerySchema.parse(request.query ?? {});

    // A malformed cursor is a client bug, not a reason to silently restart
    // from page 1 — the same honest 400 the notifications feed answers with.
    const decodedCursor = cursor ? decodeOfferListCursor(cursor) : null;
    if (cursor && !decodedCursor) {
      reply.code(400);
      return { ok: false, error: 'Invalid cursor format', code: 'INVALID_OFFER_CURSOR' };
    }

    // Keyset pagination on the list's own sort order. $1 = the actor, the
    // status filter follows, then the cursor pair, then the probe count
    // (limit + 1). The extra row is the only honest way to answer "is there
    // a next page" — asking for exactly `limit` and reading a full page as
    // evidence of more promises a page to a client that lands exactly on a
    // page boundary. The probe row is never serialized.
    const params: unknown[] = [actorUserId];
    const statusClause = offerStatusFilterClause(status, params);
    const cursorClause = decodedCursor
      ? `AND (updated_at, id) < ($${params.length + 1}::timestamptz, $${params.length + 2}::text)`
      : '';
    if (decodedCursor) {
      params.push(decodedCursor.updatedAt, decodedCursor.id);
    }
    params.push(limit + 1);
    const limitClause = `LIMIT $${params.length}`;

    const result = await db.query<ListedOfferRow>(
      `SELECT id, listing_id, buyer_id, seller_id,
              offer_price_gbp::text, original_price_gbp::text,
              counter_round, status, expires_at::text,
              ((status = 'pending' AND expires_at <= NOW()))::boolean AS expired_now,
              NOW()::text AS server_now,
              checkout_hold.reservation_status,
              TO_CHAR(checkout_hold.reservation_expires_at AT TIME ZONE 'UTC',
                      'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS reservation_expires_at,
              checkout_hold.reservation_expired::boolean AS reservation_expired,
              accepted_at::text, declined_at::text, expired_at::text, cancelled_at::text, order_id,
              conversation_id, parent_offer_id, metadata, offered_by_user_id,
              created_at::text, updated_at::text
       FROM listing_offers
       LEFT JOIN LATERAL (
         SELECT r.status AS reservation_status,
                r.expires_at AS reservation_expires_at,
                (r.status = 'active' AND r.expires_at <= NOW()) AS reservation_expired
         FROM listing_checkout_reservations r
         WHERE r.offer_id = listing_offers.id
       ) checkout_hold ON TRUE
       WHERE (buyer_id = $1 OR seller_id = $1)
         ${statusClause}
         ${cursorClause}
       ORDER BY updated_at DESC, id DESC
       ${limitClause}`,
      params,
    );

    const hasMore = result.rows.length > limit;
    const pageRows = hasMore ? result.rows.slice(0, limit) : result.rows;

    // See the note on the per-listing read: this is the instant every
    // `expired_now` and `reservation_expired` in this response was computed at.
    const [firstRow] = pageRows;
    return {
      ok: true,
      offers: pageRows.map(mapRow),
      serverNow: firstRow ? toIsoUtc(firstRow.server_now) : null,
      hasMore,
      // The cursor names the last row this response actually carried, and it
      // is offered only when the probe proved a row exists beyond it. A feed
      // that ends mid-page says so instead of sending the client one request
      // into an empty page.
      nextCursor: hasMore && pageRows.length > 0
        ? encodeOfferListCursor(pageRows[pageRows.length - 1].updated_at, pageRows[pageRows.length - 1].id)
        : null,
    };
  });

  // ── Unknown-outcome reconciliation ────────────────────────────────
  //
  // GET /users/me/offers/lookup-by-key/:idempotencyKey
  //
  // When a client sends an offer creation — buyer offer, seller private
  // offer, or counter — but the response is lost (network timeout), the
  // outcome is ambiguous: the offer may or may not have been created. This
  // endpoint resolves the ambiguity by reading the keyed row by its author's
  // idempotency key. The keyed row IS the offer: it commits in the same
  // transaction that inserts it, AHEAD of the listing (create) or parent-
  // offer (counter) FOR UPDATE lock — and a concurrent offer, checkout or
  // auction launch on the same listing can hold that lock past the client's
  // request timeout, so a lookup that races the POST sees no row while the
  // POST may still commit. Absence is never proof (the payout / bid / Buy
  // Now lookups' repaired grammar):
  //   - 200 { ok: true, status: 'acknowledged', offer } — the offer exists
  //   - 200 { ok: true, status: 'processing' } — no committed offer is
  //     visible yet; the caller keeps polling with the same key and must not
  //     clear it. A same-key resend stays safe either way — the create and
  //     counter replay checks plus the (offered_by_user_id, idempotency_key)
  //     unique index dedupe a committed original — but a client told
  //     "nothing was committed" has no reason to keep its key.
  app.get('/users/me/offers/lookup-by-key/:idempotencyKey', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { idempotencyKey } = z.object({
      idempotencyKey: z.string().min(2).max(200),
    }).parse(request.params);

    const result = await db.query<ListingOfferRow>(
      `SELECT id, listing_id, buyer_id, seller_id,
              offer_price_gbp::text, original_price_gbp::text,
              counter_round, status, expires_at::text,
              ((status = 'pending' AND expires_at <= NOW()))::boolean AS expired_now,
              accepted_at::text, declined_at::text, expired_at::text, cancelled_at::text, order_id,
              conversation_id, parent_offer_id, metadata, offered_by_user_id,
              created_at::text, updated_at::text
       FROM listing_offers
       WHERE offered_by_user_id = $1 AND idempotency_key = $2
       LIMIT 1`,
      [actorUserId, idempotencyKey],
    );

    if (!result.rowCount) {
      // The keyed row commits with the offer, behind the listing / parent
      // FOR UPDATE lock a concurrent writer can hold past the client's
      // timeout — an invisible row is not proof that no offer was created
      // (route contract above). Answering 'processing' keeps the caller
      // polling with its key.
      return { ok: true as const, status: 'processing' as const };
    }

    return { ok: true as const, status: 'acknowledged' as const, offer: mapRow(result.rows[0]) };
  });

  app.post('/offers/:offerId/accept', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { offerId } = offerIdParamsSchema.parse(request.params);

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const expiredOffers = await expireOverdueOffers(client);
      await appendOfferExpiredEvents(client, expiredOffers, request.id);

      const result = await client.query<{
        seller_id: string;
        buyer_id: string;
        listing_id: string;
        offer_price_gbp: string;
        status: string;
        expires_at: string;
        /** Projected by this same locked SELECT — the guard reads the
         *  database's answer, not a second reading of the deadline. */
        expired_now: boolean;
        order_id: string | null;
        reservation_id: string | null;
        conversation_id: string | null;
        offered_by_user_id: string | null;
      }>(
        `SELECT seller_id, buyer_id, listing_id, offer_price_gbp::text,
                status, expires_at::text, order_id, reservation_id, conversation_id,
                ((status = 'pending' AND expires_at <= NOW()))::boolean AS expired_now,
                offered_by_user_id
         FROM listing_offers WHERE id = $1 FOR UPDATE`,
        [offerId],
      );
      if (!result.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Offer not found' };
      }
      const offer = result.rows[0];
      if (actorUserId !== offer.buyer_id && actorUserId !== offer.seller_id) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only an offer participant can accept this offer' };
      }
      if (offer.status === 'accepted' && offer.order_id && offer.reservation_id) {
        const reservation = await client.query<{
          status: string;
          expires_at: string;
        }>(
          // The same ISO guarantee every offer timestamp carries. `::text`
          // renders '2026-07-28 12:34:56.789+00', and this field is handed
          // straight to the app as `checkout.expiresAt` — a replayed accept
          // would otherwise deliver a different format from a fresh one for the
          // same field, and a client parsing it would get NaN.
          `SELECT status,
                  TO_CHAR(expires_at AT TIME ZONE 'UTC',
                          'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS expires_at
           FROM listing_checkout_reservations
           WHERE id = $1
           LIMIT 1`,
          [offer.reservation_id],
        );
        // Self-heal: a reservation already flipped to a terminal state by a
        // path the sweep doesn't re-scan leaves this offer stuck on
        // 'accepted' — converge it here with the same durable event so
        // chat cards and notifications fire.
        // 'converted' is NOT terminal for the offer: it means checkout
        // completed and the order was paid — the offer stays 'accepted'
        // and the replay below returns the bound checkout payload.
        if (
          reservation.rowCount
          && ['expired', 'cancelled', 'released'].includes(reservation.rows[0].status)
        ) {
          await client.query(
            `UPDATE listing_offers
             SET status = 'expired', expired_at = COALESCE(expired_at, NOW()),
                 metadata = COALESCE(metadata, '{}'::jsonb)
                   || '{"checkoutStatus":"reservation_expired"}'::jsonb,
                 updated_at = NOW()
             WHERE id = $1 AND status = 'accepted'`,
            [offerId],
          );
          await appendDomainEvent(client, {
            aggregateType: 'offer',
            aggregateId: offerId,
            eventType: 'offer.checkout_expired',
            correlationId: request.id,
            deduplicationKey: `offer.checkout_expired:${offerId}`,
            payload: {
              offerId,
              listingId: offer.listing_id,
              orderId: offer.order_id,
              reservationId: offer.reservation_id,
              buyerId: offer.buyer_id,
              sellerId: offer.seller_id,
            },
          });
          await client.query('COMMIT');
          try {
            await enqueueOutboxDrain();
          } catch (error) {
            app.log.error({ err: error, offerId }, 'Failed to enqueue offer outbox drain');
          }
          reply.code(410);
          return {
            ok: false,
            offerId,
            status: 'expired',
            error: 'The checkout reservation for this offer has expired',
          };
        }
        await client.query('COMMIT');
        return {
          ok: true,
          offerId,
          status: 'accepted',
          idempotentReplay: true,
          checkout: {
            orderId: offer.order_id,
            reservationId: offer.reservation_id,
            reservationStatus: reservation.rows[0]?.status ?? 'active',
            expiresAt: reservation.rows[0]?.expires_at ?? null,
          },
        };
      }
      // Only the counterparty may accept — the participant who did NOT
      // author the current pending offer. `offered_by_user_id` records who
      // authored the latest pending offer in the negotiation (buyer for
      // the initial offer and buyer counters, seller for seller counters;
      // NULL only on pre-migration rows, which were all buyer-authored —
      // same `?? buyer_id` fallback the counter route and Smart Sell use).
      // Without this check a seller who countered could accept their own
      // counter, creating an order + reservation that binds the buyer at
      // the seller's price without buyer consent.
      if ((offer.offered_by_user_id ?? offer.buyer_id) === actorUserId) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'You cannot accept your own offer — the other participant must respond',
          code: 'OFFER_AUTHOR_CANNOT_ACCEPT',
        };
      }
      if (offer.status !== 'pending') {
        await client.query('ROLLBACK');
        // expireOverdueOffers already transitioned overdue rows to 'expired'
        // before this read — honour the 410 contract for them instead of the
        // generic 409 (the in-transaction expiry path below stays as the
        // sub-millisecond race fallback).
        if (offer.status === 'expired') {
          reply.code(410);
          return { ok: false, error: 'Offer has expired' };
        }
        reply.code(409);
        return { ok: false, error: `A ${offer.status} offer cannot be accepted` };
      }
      // Postgres answers whether this offer is past its deadline: `expired_now`
      // comes from the same locked SELECT that read the row, so this guard, the
      // inline sweep and the list filters all act on one `NOW()`. A host clock
      // ahead of the database could otherwise flip an offer that this same
      // request's own `status=pending` filter still returned.
      if (offer.expired_now) {
        await expireOfferNowInTransaction(client, offer, offerId, request.id);
        await client.query('COMMIT');
        reply.code(410);
        return { ok: false, error: 'Offer has expired' };
      }

      // Same hard-pause rule as offer creation and buyer-authored counters:
      // a buyer accepting a seller-authored counter creates a new order +
      // reservation that binds the seller — an away seller cannot fulfil it.
      // When the SELLER is the actor (accepting a buyer's offer) they are
      // demonstrably active, so no gate applies — mirroring the counter
      // route's reasoning for seller-authored counters.
      if (actorUserId === offer.buyer_id) {
        const sellerAway = await fetchSellerAwayState(client, offer.seller_id);
        if (sellerAway.away) {
          await client.query('ROLLBACK');
          reply.code(409);
          return {
            ok: false,
            error: 'This seller is away — their listings are paused until they return',
            code: 'SELLER_AWAY',
            sellerAwayUntil: sellerAway.awayUntil,
            awayMessage: sellerAway.awayMessage,
          };
        }
      }

      // Seller reach (lib/sellerReach.ts): accept is the order-bind point —
      // whichever participant accepts, the created order binds the buyer to
      // pay the seller, so a suspended seller's offer can never convert.
      // Gated for both actors: unlike sellerAway there is no "demonstrably
      // active" exemption — the restriction is on the seller's ability to
      // sell, not their presence in the app. Smart Sell enforces the same
      // gate itself in the evaluate endpoint before any decision.
      const acceptSellerReach = await getSellerReach(client, offer.seller_id);
      if (acceptSellerReach?.state === 'suspended') {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'This seller is currently restricted — their listings are not available for purchase',
          code: 'SELLER_RESTRICTED',
        };
      }

      const listingResult = await client.query<{
        status: string;
      }>(
        `SELECT status
         FROM listings
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [offer.listing_id],
      );
      if (!listingResult.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Listing not found' };
      }
      if (listingResult.rows[0].status !== 'active') {
        await client.query('ROLLBACK');
        reply.code(409);
        return { ok: false, error: 'Listing is no longer available for an offer checkout' };
      }

      const acceptance = await executeOfferAcceptance(client, {
        offerId,
        listingId: offer.listing_id,
        buyerId: offer.buyer_id,
        sellerId: offer.seller_id,
        offerPriceGbp: Number(offer.offer_price_gbp),
        actorUserId,
        correlationId: request.id,
        calculatePlatformChargeGbp,
      });
      const {
        orderId,
        reservationId,
        reservationExpiresAt,
        subtotalGbp,
        platformChargeGbp,
        totalGbp,
      } = acceptance;
      await client.query('COMMIT');
      // In-thread commerce card: the accepted offer placed an order. The emit
      // resolves the thread via listing_offers.conversation_id — the same
      // thread the offer was negotiated in.
      await emitOrderCommerceCard({
        orderId,
        stateType: 'order_placed',
        log: request.log,
      });
      try {
        await enqueueOutboxDrain();
      } catch (error) {
        // The event is already durable. The periodic drain will retry even
        // when Redis is temporarily unavailable at commit time.
        app.log.error({ err: error, offerId }, 'Failed to enqueue offer outbox drain');
      }
      return {
        ok: true,
        offerId,
        status: 'accepted',
        idempotentReplay: false,
        checkout: {
          orderId,
          reservationId,
          reservationStatus: 'active',
          expiresAt: reservationExpiresAt,
          subtotalGbp,
          platformChargeGbp,
          totalGbp,
        },
      };
    } catch (error) {
      await client.query('ROLLBACK');
      if (isSerializationConflict(error)) {
        reply.code(409);
        return { ok: false, error: 'Offer conflict — please retry', code: 'OFFER_CONFLICT' };
      }
      app.log.error({ err: error }, 'Failed to accept listing offer');
      reply.code(500);
      return { ok: false, error: 'Failed to accept offer' };
    } finally {
      client.release();
    }
  });

  app.post('/offers/:offerId/decline', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { offerId } = offerIdParamsSchema.parse(request.params);

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const expiredOffers = await expireOverdueOffers(client);
      await appendOfferExpiredEvents(client, expiredOffers, request.id);

      const result = await client.query<{
        seller_id: string;
        buyer_id: string;
        listing_id: string;
        offer_price_gbp: string;
        conversation_id: string | null;
        status: string;
        expires_at: string;
        /** Projected by this same locked SELECT — the guard reads the
         *  database's answer, not a second reading of the deadline. */
        expired_now: boolean;
        offered_by_user_id: string | null;
        /** The fan-out discriminator the offer.created event already carries
         *  ('offer_to_likers'); null on ordinary offers and counters. The
         *  drain's decline copy must not call a seller's private offer a
         *  counter-offer. */
        source: string | null;
      }>(
        `SELECT seller_id, buyer_id, listing_id, offer_price_gbp::text,
                conversation_id, status, expires_at::text, offered_by_user_id,
                metadata->>'source' AS source,
                ((status = 'pending' AND expires_at <= NOW()))::boolean AS expired_now
         FROM listing_offers WHERE id = $1 FOR UPDATE`,
        [offerId],
      );
      if (!result.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Offer not found' };
      }
      const offer = result.rows[0];
      if (offer.seller_id !== actorUserId) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only the seller can decline this offer' };
      }
      if (offer.status !== 'pending') {
        await client.query('ROLLBACK');
        // Same contract as accept: a lazily-expired row answers 410, not
        // the generic 409.
        if (offer.status === 'expired') {
          reply.code(410);
          return { ok: false, error: 'Offer has expired' };
        }
        reply.code(409);
        return { ok: false, error: `A ${offer.status} offer cannot be declined` };
      }
      // Postgres answers whether this offer is past its deadline: `expired_now`
      // comes from the same locked SELECT that read the row, so this guard, the
      // inline sweep and the list filters all act on one `NOW()`. A host clock
      // ahead of the database could otherwise flip an offer that this same
      // request's own `status=pending` filter still returned.
      if (offer.expired_now) {
        await expireOfferNowInTransaction(client, offer, offerId, request.id);
        await client.query('COMMIT');
        reply.code(410);
        return { ok: false, error: 'Offer has expired' };
      }

      await client.query(
        `UPDATE listing_offers
         SET status = 'declined', declined_at = NOW(), updated_at = NOW()
         WHERE id = $1`,
        [offerId],
      );
      await appendDomainEvent(client, {
        aggregateType: 'offer',
        aggregateId: offerId,
        eventType: 'offer.declined',
        actorId: actorUserId,
        correlationId: request.id,
        deduplicationKey: `offer.declined:${offerId}`,
        payload: {
          offerId,
          listingId: offer.listing_id,
          buyerId: offer.buyer_id,
          sellerId: offer.seller_id,
          offerPriceGbp: Number(offer.offer_price_gbp),
          conversationId: offer.conversation_id,
          offeredByUserId: offer.offered_by_user_id ?? offer.buyer_id,
          // Additive: the same discriminator offer.created carries, so the
          // drain can tell a seller's fan-out private offer from a
          // counter-offer when writing the decline copy.
          source: offer.source ?? undefined,
        },
      });
      await client.query('COMMIT');
      try {
        await enqueueOutboxDrain();
      } catch (error) {
        // The event is already durable. The periodic drain will retry even
        // when Redis is temporarily unavailable at commit time.
        app.log.error({ err: error, offerId }, 'Failed to enqueue offer outbox drain');
      }
      return { ok: true, offerId, status: 'declined' };
    } catch (error) {
      await client.query('ROLLBACK');
      if (isSerializationConflict(error)) {
        reply.code(409);
        return { ok: false, error: 'Offer conflict — please retry', code: 'OFFER_CONFLICT' };
      }
      app.log.error({ err: error }, 'Failed to decline listing offer');
      reply.code(500);
      return { ok: false, error: 'Failed to decline offer' };
    } finally {
      client.release();
    }
  });

  app.post('/offers/:offerId/cancel', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { offerId } = offerIdParamsSchema.parse(request.params);

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const expiredOffers = await expireOverdueOffers(client);
      await appendOfferExpiredEvents(client, expiredOffers, request.id);
      const result = await client.query<{
        buyer_id: string;
        seller_id: string;
        listing_id: string;
        offer_price_gbp: string;
        conversation_id: string | null;
        status: string;
        expires_at: string;
        /** Projected by this same locked SELECT — the guard reads the
         *  database's answer, not a second reading of the deadline. */
        expired_now: boolean;
        offered_by_user_id: string | null;
        /** The fan-out discriminator ('offer_to_likers') offer.created
         *  carries; null on ordinary offers and counters. */
        source: string | null;
      }>(
        `SELECT buyer_id, seller_id, listing_id, offer_price_gbp::text,
                conversation_id, status, expires_at::text, offered_by_user_id,
                metadata->>'source' AS source,
                ((status = 'pending' AND expires_at <= NOW()))::boolean AS expired_now
         FROM listing_offers WHERE id = $1 FOR UPDATE`,
        [offerId],
      );
      if (!result.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Offer not found' };
      }
      const offer = result.rows[0];
      if (offer.buyer_id !== actorUserId) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only the buyer can cancel this offer' };
      }
      if (offer.status !== 'pending') {
        await client.query('ROLLBACK');
        // Same contract as accept: a lazily-expired row answers 410, not
        // the generic 409.
        if (offer.status === 'expired') {
          reply.code(410);
          return { ok: false, error: 'Offer has expired' };
        }
        reply.code(409);
        return { ok: false, error: `A ${offer.status} offer cannot be cancelled` };
      }
      // Postgres answers whether this offer is past its deadline: `expired_now`
      // comes from the same locked SELECT that read the row, so this guard, the
      // inline sweep and the list filters all act on one `NOW()`. A host clock
      // ahead of the database could otherwise flip an offer that this same
      // request's own `status=pending` filter still returned.
      if (offer.expired_now) {
        await expireOfferNowInTransaction(client, offer, offerId, request.id);
        await client.query('COMMIT');
        reply.code(410);
        return { ok: false, error: 'Offer has expired' };
      }

      await client.query(
        `UPDATE listing_offers
         SET status = 'cancelled', cancelled_at = NOW(), updated_at = NOW()
         WHERE id = $1`,
        [offerId],
      );
      await appendDomainEvent(client, {
        aggregateType: 'offer',
        aggregateId: offerId,
        eventType: 'offer.cancelled',
        actorId: actorUserId,
        correlationId: request.id,
        deduplicationKey: `offer.cancelled:${offerId}`,
        payload: {
          offerId,
          listingId: offer.listing_id,
          buyerId: offer.buyer_id,
          sellerId: offer.seller_id,
          offerPriceGbp: Number(offer.offer_price_gbp),
          conversationId: offer.conversation_id,
          offeredByUserId: offer.offered_by_user_id ?? offer.buyer_id,
          // Additive: the fan-out discriminator so the drain's cancel copy
          // says "private offer" — not "counter-offer" — when the buyer
          // declines the seller's offer-to-likers row.
          source: offer.source ?? undefined,
          // Buyer-initiated (this route is buyer-only) — the drain notifies
          // the seller, not the actor.
          cancelledByUserId: actorUserId,
        },
      });
      await client.query('COMMIT');
      try {
        await enqueueOutboxDrain();
      } catch (error) {
        // The event is already durable. The periodic drain will retry even
        // when Redis is temporarily unavailable at commit time.
        app.log.error({ err: error, offerId }, 'Failed to enqueue offer outbox drain');
      }
      return { ok: true, offerId, status: 'cancelled' };
    } catch (error) {
      await client.query('ROLLBACK');
      if (isSerializationConflict(error)) {
        reply.code(409);
        return { ok: false, error: 'Offer conflict — please retry', code: 'OFFER_CONFLICT' };
      }
      app.log.error({ err: error }, 'Failed to cancel listing offer');
      reply.code(500);
      return { ok: false, error: 'Failed to cancel offer' };
    } finally {
      client.release();
    }
  });

  /**
   * POST /listings/:listingId/offers-to-likers
   *
   * Seller-authored fan-out: creates one pending offer per liker — the users
   * who hearted the listing (user_saved_listings list='wishlist', migration
   * 306; the wishlist heart is the product's "like"). Each liker gets a real
   * listing_offers row authored by the seller (offered_by_user_id = seller),
   * so the whole existing lifecycle applies unchanged: the liker accepts,
   * declines, or counters it, and the outbox drain notifies the liker via
   * offer.created (seller-authored events route to the buyer, not the
   * seller).
   *
   * Semantics:
   *  - Seller-scoped: only the listing owner; the listing must be active.
   *  - Likers who already have a live pending offer on this listing are
   *    skipped — a targeted offer must not clobber an open negotiation.
   *  - Batch idempotency: `idempotencyKey` marks the batch in each row's
   *    metadata.offerBatchKey; a replay returns the previously created
   *    count. Row-level dedup comes from per-offer keys
   *    (`batchKey:buyerId`) against listing_offers_actor_idempotency_idx
   *    via ON CONFLICT DO NOTHING.
   *  - Capped at MAX_LIKERS_PER_BATCH recipients per call.
   */
  app.post('/listings/:listingId/offers-to-likers', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { listingId } = z
      .object({ listingId: z.string().min(2).max(120) })
      .parse(request.params);
    const payload = offersToLikersSchema.parse(request.body ?? {});

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const expiredOffers = await expireOverdueOffers(client);
      await appendOfferExpiredEvents(client, expiredOffers, request.id);

      // Lock the listing for the whole fan-out — every inserted row binds
      // this seller and requires a still-active listing.
      const listingResult = await client.query<{
        id: string;
        seller_id: string;
        price_gbp: string;
        status: string;
      }>(
        `SELECT id, seller_id, price_gbp::text, status
         FROM listings
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [listingId],
      );
      if (!listingResult.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Listing not found' };
      }
      const listing = listingResult.rows[0];
      if (listing.seller_id !== actorUserId) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only the listing owner can send offers to likers' };
      }
      if (listing.status !== 'active') {
        await client.query('ROLLBACK');
        reply.code(409);
        return { ok: false, error: 'Listing is not active' };
      }

      const originalPriceGbp = Number(listing.price_gbp);
      const offerPriceGbp = payload.offerPriceGbp !== undefined
        ? payload.offerPriceGbp
        : Math.round(originalPriceGbp * (1 - payload.discountPercent! / 100) * 100) / 100;
      if (offerPriceGbp <= 0 || offerPriceGbp > originalPriceGbp * 2) {
        await client.query('ROLLBACK');
        reply.code(422);
        return { ok: false, error: 'Offer amount is unreasonably high' };
      }

      const requestHash = crypto
        .createHash('sha256')
        .update(JSON.stringify({
          listingId,
          offerPriceGbp,
          expiryHours: payload.expiryHours,
          includeFreeShipping: payload.includeFreeShipping,
          scope: 'offer_to_likers',
        }))
        .digest('hex');

      // Batch-level idempotent replay: the same key with the same payload
      // reports the prior fan-out; with a different payload it is a 409 —
      // same contract as single-offer creation.
      if (payload.idempotencyKey) {
        const replay = await client.query<{
          created: string;
          request_hash: string | null;
        }>(
          `SELECT COUNT(*)::text AS created,
                  MIN(request_hash) AS request_hash
           FROM listing_offers
           WHERE listing_id = $1
             AND offered_by_user_id = $2
             AND metadata->>'offerBatchKey' = $3`,
          [listingId, actorUserId, payload.idempotencyKey],
        );
        const existing = Number(replay.rows[0]?.created ?? 0);
        if (existing > 0) {
          if (replay.rows[0].request_hash !== requestHash) {
            await client.query('ROLLBACK');
            reply.code(409);
            return {
              ok: false,
              error: 'Idempotency key was already used with a different offer payload',
              code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
            };
          }
          const replayLikerCount = await client.query<{ count: string }>(
            `SELECT COUNT(*)::text AS count
             FROM user_saved_listings
             WHERE listing_id = $1 AND list = 'wishlist' AND user_id <> $2`,
            [listingId, actorUserId],
          );
          const replayLikers = Number(replayLikerCount.rows[0]?.count ?? 0);
          await client.query('COMMIT');
          return {
            ok: true,
            idempotent: true,
            batchKey: payload.idempotencyKey,
            likerCount: replayLikers,
            created: existing,
            skipped: Math.max(replayLikers - existing, 0),
          };
        }
      }

      const batchKey = payload.idempotencyKey ?? `likers_${crypto.randomUUID()}`;

      // Likers = wishlist hearts, excluding the seller (self-saves happen)
      // and likers who already hold a live pending offer on this listing —
      // expireOverdueOffers ran at transaction start so 'pending' here is
      // genuinely actionable. JOIN users keeps dangling saves from hitting
      // the offers FK.
      const likersResult = await client.query<{ user_id: string }>(
        `SELECT usl.user_id
         FROM user_saved_listings usl
         JOIN users u ON u.id = usl.user_id
         WHERE usl.listing_id = $1
           AND usl.list = 'wishlist'
           AND usl.user_id <> $2
           AND NOT EXISTS (
             SELECT 1
             FROM listing_offers o
             WHERE o.listing_id = usl.listing_id
               AND o.buyer_id = usl.user_id
               AND o.status = 'pending'
           )
         ORDER BY usl.created_at DESC
         LIMIT $3`,
        [listingId, actorUserId, payload.maxRecipients],
      );

      const likerCountResult = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
         FROM user_saved_listings
         WHERE listing_id = $1 AND list = 'wishlist' AND user_id <> $2`,
        [listingId, actorUserId],
      );
      const likerCount = Number(likerCountResult.rows[0]?.count ?? 0);

      if (!likersResult.rowCount) {
        await client.query('COMMIT');
        return {
          ok: true,
          idempotent: false,
          batchKey,
          likerCount,
          created: 0,
          skipped: likerCount,
        };
      }

      // Every offer in this batch is anchored by Postgres: inside this
      // transaction NOW() is one instant, so all likers in one fan-out get the
      // identical deadline instead of one that drifts by a few milliseconds per
      // iteration of the host clock.
      const offerMetadata = {
        source: 'offer_to_likers',
        offerBatchKey: batchKey,
        ...(payload.discountPercent !== undefined
          ? { discountPercent: payload.discountPercent }
          : {}),
        ...(payload.includeFreeShipping ? { includeFreeShipping: true } : {}),
        ...(payload.message ? { message: payload.message } : {}),
      };

      let created = 0;
      for (const liker of likersResult.rows) {
        const offerId = `offer_${crypto.randomUUID()}`;
        const inserted = await client.query<ListingOfferRow>(
          `INSERT INTO listing_offers (
             id, listing_id, buyer_id, seller_id,
             offer_price_gbp, original_price_gbp,
             counter_round, status, expires_at,
             conversation_id, parent_offer_id, metadata,
             offered_by_user_id, idempotency_key, request_hash
           )
           VALUES ($1, $2, $3, $4, $5, $6, 0, 'pending', NOW() + (CAST($7 AS integer) * INTERVAL '1 hour'), NULL, NULL, $8::jsonb, $4, $9, $10)
           ON CONFLICT DO NOTHING
           RETURNING id, listing_id, buyer_id, seller_id,
                     offer_price_gbp::text, original_price_gbp::text,
                     counter_round, status, expires_at::text,
                     ((status = 'pending' AND expires_at <= NOW()))::boolean AS expired_now,
                     accepted_at::text, declined_at::text, expired_at::text, cancelled_at::text, order_id,
                     conversation_id, parent_offer_id, metadata, offered_by_user_id,
                     created_at::text, updated_at::text`,
          [
            offerId,
            listingId,
            liker.user_id,
            actorUserId,
            offerPriceGbp,
            originalPriceGbp,
            payload.expiryHours,
            JSON.stringify(offerMetadata),
            `${batchKey}:${liker.user_id}`,
            requestHash,
          ],
        );
        if (!inserted.rowCount) {
          // Concurrent replay of the same batch already wrote this liker's
          // row — deduped by (offered_by_user_id, idempotency_key).
          continue;
        }
        created += 1;
        // Same event the buyer-offer route emits. The drain inspects
        // offeredByUserId: seller-authored offers notify the buyer (the
        // liker), not the seller who just pressed send.
        await appendDomainEvent(client, {
          aggregateType: 'offer',
          aggregateId: offerId,
          eventType: 'offer.created',
          actorId: actorUserId,
          correlationId: request.id,
          idempotencyKey: `${batchKey}:${liker.user_id}`,
          deduplicationKey: `offer.created:${offerId}`,
          payload: {
            offerId,
            listingId,
            buyerId: liker.user_id,
            sellerId: actorUserId,
            offeredByUserId: actorUserId,
            amountGbp: offerPriceGbp,
            // The deadline as the database wrote it (normalised to ISO-8601).
            expiresAt: new Date(inserted.rows[0].expires_at).toISOString(),
            counterRound: 0,
            conversationId: null,
            source: 'offer_to_likers',
          },
        });
      }

      await client.query('COMMIT');
      try {
        await enqueueOutboxDrain();
      } catch (error) {
        // The events are already durable. The periodic drain will retry even
        // when Redis is temporarily unavailable at commit time.
        app.log.error({ err: error, listingId }, 'Failed to enqueue offer-to-likers outbox drain');
      }
      reply.code(201);
      return {
        ok: true,
        idempotent: false,
        batchKey,
        likerCount,
        created,
        skipped: likerCount - created,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      if (isSerializationConflict(error)) {
        reply.code(409);
        return { ok: false, error: 'Offer conflict — please retry', code: 'OFFER_CONFLICT' };
      }
      app.log.error({ err: error, listingId }, 'Failed to create offers to likers');
      reply.code(500);
      return { ok: false, error: 'Failed to send offers to likers' };
    } finally {
      client.release();
    }
  });

  /**
   * Server-side sweep endpoint. Intended to be called by a scheduled worker
   * (cron / BullMQ). Marks all pending offers past their expires_at as
   * expired. Returns the count so the worker can decide whether to enqueue
   * notifications.
   */
  app.post('/offers/sweep-expired', async (request, reply) => {
    // Only allow authenticated callers — in practice this is invoked by an
    // internal worker using a service token. Route-level rate limiting plus
    // auth keeps it from being a public DoS vector.
    if (!authorizeInternalServiceRequest(request)) {
      reply.code(401);
      return {
        ok: false,
        error: 'A valid internal service identity is required',
        code: 'INTERNAL_SERVICE_AUTH_REQUIRED',
      };
    }
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const expiredOffers = await expireOverdueOffers(client);
      await appendOfferExpiredEvents(client, expiredOffers, request.id);
      const count = expiredOffers.length;
      // Pass 1 — cancel 'created' orders bound to expired reservations.
      // Each cancel runs the shared airtight guard (row lock → post-lock
      // in-flight check → guarded UPDATE): an order whose payment intent
      // is still live is skipped, so a late provider 'succeeded' can still
      // settle into a payable order instead of capturing money against a
      // cancelled one. The reconcile_listing_checkout_from_order trigger
      // flips each bound reservation to 'cancelled' and restores the
      // listing only when the pause is reservation-owned (pause_source,
      // migration 305).
      const expiredOrderCandidates = await client.query<{
        order_id: string;
        listing_id: string;
        offer_id: string | null;
      }>(
        `SELECT r.order_id, r.listing_id, r.offer_id
         FROM listing_checkout_reservations r
         JOIN orders o ON o.id = r.order_id
         WHERE r.status = 'active'
           AND r.expires_at <= NOW()
           AND o.status = 'created'`,
      );
      let checkoutExpiredEventsAppended = 0;
      const cancelledOrders: Array<{ order_id: string; listing_id: string; offer_id: string | null }> = [];
      for (const candidate of expiredOrderCandidates.rows) {
        const outcome = await cancelOrderOnReservationExpiry(client, candidate.order_id);
        if (outcome === 'cancelled') {
          cancelledOrders.push(candidate);
          // The reconcile trigger flips the bound accepted offer to
          // cancelled/expired silently — emit a domain event so the drain
          // notifies both parties and flips the in-thread offer card.
          if (candidate.offer_id) {
            const offerRow = await client.query<{
              id: string; buyer_id: string; seller_id: string;
            }>(
              `SELECT id, buyer_id, seller_id FROM listing_offers
               WHERE id = $1 AND status IN ('cancelled', 'expired') LIMIT 1`,
              [candidate.offer_id]
            );
            if (offerRow.rowCount) {
              await appendDomainEvent(client, {
                aggregateType: 'offer',
                aggregateId: candidate.offer_id,
                eventType: 'offer.checkout_expired',
                actorId: null,
                deduplicationKey: `offer.checkout_expired:${candidate.offer_id}`,
                payload: {
                  offerId: candidate.offer_id,
                  listingId: candidate.listing_id,
                  orderId: candidate.order_id,
                  buyerId: offerRow.rows[0].buyer_id,
                  sellerId: offerRow.rows[0].seller_id,
                },
              });
              checkoutExpiredEventsAppended += 1;
            }
          }
        }
      }

      // Pass 2 — drifted reservations: the bound order is already terminal
      // or missing, so the trigger can no longer reach them. Expire the
      // reservation row and restore the listing under the same provenance
      // and exclusivity conditions the trigger enforces. Reservations whose
      // 'created' order is shielded by an in-flight intent are skipped by
      // the EXISTS clause and stay 'active' for the reconciler.
      const expiredReservations = await client.query<{
        listing_id: string;
        order_id: string;
        offer_id: string | null;
      }>(
        `UPDATE listing_checkout_reservations r
         SET status = 'expired', updated_at = NOW()
         WHERE r.status = 'active'
           AND r.expires_at <= NOW()
           AND NOT EXISTS (
             SELECT 1
             FROM orders o
             WHERE o.id = r.order_id
               AND o.status = 'created'
           )
         RETURNING r.listing_id, r.order_id, r.offer_id`,
      );

      if (expiredReservations.rowCount) {
        // Drifted offer rows: the bound order is already terminal so the
        // reconcile trigger can never reach them — flip 'accepted' offers
        // here and emit the same event as the trigger-driven path.
        for (const row of expiredReservations.rows) {
          if (!row.offer_id) continue;
          const flipped = await client.query<{
            id: string; buyer_id: string; seller_id: string;
          }>(
            `UPDATE listing_offers
             SET status = 'expired', expired_at = COALESCE(expired_at, NOW()),
                 metadata = COALESCE(metadata, '{}'::jsonb)
                   || '{"checkoutStatus":"reservation_expired"}'::jsonb,
                 updated_at = NOW()
             WHERE id = $1 AND status = 'accepted'
             RETURNING id, buyer_id, seller_id`,
            [row.offer_id]
          );
          if (flipped.rowCount) {
            await appendDomainEvent(client, {
              aggregateType: 'offer',
              aggregateId: row.offer_id,
              eventType: 'offer.checkout_expired',
              actorId: null,
              deduplicationKey: `offer.checkout_expired:${row.offer_id}`,
              payload: {
                offerId: row.offer_id,
                listingId: row.listing_id,
                orderId: row.order_id,
                buyerId: flipped.rows[0].buyer_id,
                sellerId: flipped.rows[0].seller_id,
              },
            });
            checkoutExpiredEventsAppended += 1;
          }
        }
        const listingIds = expiredReservations.rows.map((row) => row.listing_id);
        await client.query(
          `UPDATE listings l
           SET status = 'active', pause_source = NULL, updated_at = NOW()
           WHERE l.id = ANY($1::text[])
             AND l.status = 'paused'
             AND l.pause_source = 'checkout_reservation'
             AND NOT EXISTS (
               SELECT 1
               FROM listing_checkout_reservations r
               WHERE r.listing_id = l.id AND r.status = 'active'
             )`,
          [listingIds],
        );
      }
      await client.query('COMMIT');
      // In-thread commerce cards: each expired reservation cancelled its
      // pending order. The emit re-verifies the persisted status, so a
      // reservation whose order was never actually cancelled no-ops.
      for (const cancelled of cancelledOrders) {
        await emitOrderCommerceCard({
          orderId: cancelled.order_id,
          stateType: 'order_cancelled',
          log: request.log,
        });
        // Feed row + push for the buyer: the sweep is a background job and
        // the buyer is not on any screen. The seller is already covered by
        // the offer family (offer.checkout_expired → outbox drain notifies
        // them); the emitter's per-order key dedupes against the direct-
        // checkout sweep that may have cancelled the same order first.
        await queueOrderCancelledNotification(db, {
          orderId: cancelled.order_id,
          reason: 'checkout_expired',
          source: 'offer_checkout_sweep',
        });
      }
      for (const expired of expiredReservations.rows) {
        await emitOrderCommerceCard({
          orderId: expired.order_id,
          stateType: 'order_cancelled',
          log: request.log,
        });
      }
      if (count > 0 || checkoutExpiredEventsAppended > 0) {
        try {
          await enqueueOutboxDrain();
        } catch (error) {
          // The events are already durable. The periodic drain will retry
          // even when Redis is temporarily unavailable at commit time.
          app.log.error({ err: error }, 'Failed to enqueue offer outbox drain');
        }
      }
      return {
        ok: true,
        expiredCount: count,
        expiredCheckoutReservations: expiredReservations.rowCount ?? 0,
        expiredReservationOrdersCancelled: cancelledOrders.length,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      app.log.error({ err: error }, 'Failed to sweep expired offers and checkout reservations');
      reply.code(500);
      return { ok: false, error: 'Failed to sweep expired offers' };
    } finally {
      client.release();
    }
  });
};
