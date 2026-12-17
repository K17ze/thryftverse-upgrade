import crypto from 'node:crypto';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { publishRealtimeEvent } from '../lib/realtime.js';
import { startLotClipEgress, stopLotClipEgress } from '../lib/streaming/lotEgress.js';
import { emitOrderCommerceCard } from '../lib/orderChatCards.js';
import { getSellerReach } from '../lib/sellerReach.js';
import { cancelOrderOnReservationExpiry } from '../lib/commerceCheckoutLifecycle.js';
import { queueOrderCancelledNotification } from '../lib/orderLifecycleNotifications.js';
import { COMMERCE_CHECKOUT_QUOTE_VERSION } from '../lib/orderPricing.js';
import { maskBidderHandle } from '../lib/bidderHandle.js';
import { readDatabaseNow } from '../lib/auctionClock.js';
import { config } from '../config.js';

// ── Local helpers (mirrored from routes/orders.ts) ───────────────────────────

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function createRuntimeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.floor(Math.random() * 1_000_000)}`;
}

function toJsonString(value: unknown): string {
  return JSON.stringify(value);
}

// ── Types ────────────────────────────────────────────────────────────────────

type LiveLotRow = {
  id: string;
  session_id: string;
  listing_id: string;
  lot_number: number;
  position: number;
  status: string;
  currency: string;
  start_price_minor: string;
  reserve_price_minor: string | null;
  /** Migration 357 — host-declared fixed buy-now price (minor units);
   *  NULL means the lot is auction-only. */
  buy_now_price_minor?: string | null;
  min_increment_minor: string;
  high_bid_id: string | null;
  high_bid_minor: string;
  high_bidder_id: string | null;
  winner_id: string | null;
  order_id: string | null;
  version: number;
  opens_at: string | null;
  closes_at: string | null;
  closed_at: string | null;
  extension_count: number;
  created_at: string;
  updated_at: string;
  /** Migration 353 — the per-lot clip egress facts. Optional on the row: a
   *  pre-353 schema lacks the columns (SELECT * never returns them), and an
   *  unmigrated lot honestly reports 'none' with no URL. clip_egress_id is
   *  the webhook's internal join key and deliberately never rides the DTO. */
  clip_egress_status?: string;
  clip_url?: string | null;
};

type LiveLotSnapshotRow = {
  lot_id: string;
  listing_id: string;
  seller_id: string;
  title: string;
  description: string | null;
  condition: string | null;
  category: string | null;
  brand: string | null;
  size: string | null;
  price_gbp: string;
  image_url: string | null;
  images: unknown;
  /** Migration 359 — postage posture frozen at schedule time; NULL on
   *  snapshots written before the columns existed. */
  shipping_payer?: string | null;
  shipping_method?: string | null;
  postage_free_shipping?: boolean | null;
  captured_at: string;
};

type LiveShoppingSessionRow = {
  id: string;
  title: string;
  host_user_id: string;
  status: string;
};

interface ApiError extends Error {
  code: string;
  details?: Record<string, unknown>;
  statusCode?: number;
}

type LiveLotEngineDependencies = {
  app: FastifyInstance;
  db: Pool;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string;
  createApiError: (code: string, message: string, details?: Record<string, unknown>) => ApiError;
  calculateCommercePlatformChargeGbp: (subtotalGbp: number) => number;
};

// ── Schemas ──────────────────────────────────────────────────────────────────

const sessionIdParamsSchema = z.object({
  sessionId: z.string().min(2).max(200),
});

const lotParamsSchema = z.object({
  sessionId: z.string().min(2).max(200),
  lotId: z.string().min(2).max(200),
});

const scheduleLotSchema = z.object({
  listingId: z.string().min(1),
  lotNumber: z.number().int().min(1),
  /** The queue slot at schedule time — the lot-list read orders by
   *  `position ASC, lot_number ASC`. The seller surface writes the selection
   *  order here (go-live: the selection index; mid-stream add: the append
   *  slot), so a mid-stream add never renumbers existing lots. The engine
   *  applies no other ordering semantics to it — progression through the
   *  queue is lot_number-driven. */
  position: z.number().int().min(0).optional().default(0),
  startPriceMinor: z.number().int().min(0).optional().default(0),
  reservePriceMinor: z.number().int().min(0).optional(),
  /** Migration 357 — optional fixed buy-now price in minor units. When
   *  set, viewers can purchase the open lot outright at this price. */
  buyNowPriceMinor: z.number().int().min(1).optional(),
  minIncrementMinor: z.number().int().min(0).optional().default(100),
  currency: z.string().length(3).optional().default('GBP'),
});

const openLotSchema = z.object({
  /** Absolute close deadline — wins over durationSeconds when both are sent. */
  closesAt: z.string().datetime({ offset: true }).optional(),
  /** Bidding window in seconds; the engine sets closes_at = NOW() + duration. */
  durationSeconds: z.number().int().min(5).max(3600).optional(),
});

// ── Helpers ──────────────────────────────────────────────────────────────────

const liveSessionTopic = (sessionId: string) => `live.session:${sessionId}`;

// ── Anti-snipe + auto-close policy ──────────────────────────────────────────
// A bid landing inside the window pushes `closes_at` out by the extension
// amount, capped so a lot cannot be extended indefinitely. Mirrors the
// per-auction anti-sniping convention (window / extension / max extensions).
export const LIVE_LOT_ANTI_SNIPE_WINDOW_MS = 30_000;
export const LIVE_LOT_ANTI_SNIPE_EXTENSION_SECONDS = 30;
export const LIVE_LOT_ANTI_SNIPE_MAX_EXTENSIONS = 5;

const mapLotRow = (row: LiveLotRow) => ({
  id: row.id,
  sessionId: row.session_id,
  listingId: row.listing_id,
  lotNumber: row.lot_number,
  position: row.position,
  status: row.status,
  currency: row.currency,
  startPriceMinor: Number(row.start_price_minor),
  reservePriceMinor: row.reserve_price_minor === null ? null : Number(row.reserve_price_minor),
  buyNowPriceMinor:
    row.buy_now_price_minor === null || row.buy_now_price_minor === undefined
      ? null
      : Number(row.buy_now_price_minor),
  minIncrementMinor: Number(row.min_increment_minor),
  highBidId: row.high_bid_id,
  highBidMinor: Number(row.high_bid_minor),
  highBidderId: row.high_bidder_id,
  winnerId: row.winner_id,
  orderId: row.order_id,
  version: row.version,
  opensAt: row.opens_at,
  closesAt: row.closes_at,
  closedAt: row.closed_at,
  extensionCount: row.extension_count,
  // Migration 353 — the clip egress state. 'ended'/'failed' are terminal and
  // only ever written by the verified egress_ended webhook; clipUrl exists
  // only when that webhook persisted a fetchable location — never assumed at
  // stop time. A pre-353 row states 'none' with no URL (honest: no egress ran).
  clipEgressStatus: row.clip_egress_status ?? 'none',
  clipUrl: row.clip_url ?? null,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/**
 * The shared-topic projection of a lot DTO. The session topic is public to
 * every subscriber, so an id on a lot lifecycle event is an enumeration
 * channel — the rule streaming.ts's bid broadcast states in code ("an id on
 * this event is an enumeration channel"). The winner and high-bidder
 * identities are stripped here; they travel only through reads the server can
 * entitlement-project: the current-lot projection, the lot reads below (host /
 * winner / leader entitled) and the buyer's own settle/buy-now response.
 * `undefined` serializes away, so a client's `!== undefined` merge reads the
 * fields as absent. Amount facts, status, order/reservation references and
 * timestamps stay — they are the lot's own numbers, not identities.
 */
const sharedLotProjection = (lot: ReturnType<typeof mapLotRow>) => ({
  ...lot,
  winnerId: undefined,
  highBidderId: undefined,
});

const mapSnapshotRow = (row: LiveLotSnapshotRow) => ({
  lotId: row.lot_id,
  listingId: row.listing_id,
  sellerId: row.seller_id,
  title: row.title,
  description: row.description,
  condition: row.condition,
  category: row.category,
  brand: row.brand,
  size: row.size,
  priceGbp: Number(row.price_gbp),
  imageUrl: row.image_url,
  images: row.images,
  // Migration 359 — the dock's postage line. £0 only when the schedule-time
  // snapshot says the seller covers postage (shipping_payer='seller' or the
  // seller's free-shipping switch); a buyer-pays figure is address-quoted
  // at checkout, so it stays NULL rather than a fabricated estimate.
  postagePayer: row.shipping_payer ?? null,
  shippingMethod: row.shipping_method ?? null,
  postageGbp:
    row.shipping_payer === 'seller' || row.postage_free_shipping === true
      ? 0
      : null,
  capturedAt: row.captured_at,
});

async function fetchSessionRow(
  db: Pool,
  sessionId: string,
): Promise<LiveShoppingSessionRow | null> {
  const result = await db.query<LiveShoppingSessionRow>(
    `SELECT id, title, host_user_id, status FROM live_shopping_sessions WHERE id = $1 LIMIT 1`,
    [sessionId],
  );
  return result.rows[0] ?? null;
}

async function fetchSnapshotRow(
  db: Pool | PoolClient,
  lotId: string,
): Promise<LiveLotSnapshotRow | null> {
  const result = await db.query<LiveLotSnapshotRow>(
    `SELECT * FROM live_lot_snapshots WHERE lot_id = $1 LIMIT 1`,
    [lotId],
  );
  return result.rows[0] ?? null;
}

/** Append a row to the `live_lot_events` append-only log. */
async function appendLotEvent(
  client: PoolClient,
  input: {
    lotId: string;
    sessionId: string;
    eventType: string;
    eventVersion: number;
    actorId: string | null;
    payload: Record<string, unknown>;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO live_lot_events (id, lot_id, session_id, event_type, event_version, actor_id, payload)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      randomUUID(),
      input.lotId,
      input.sessionId,
      input.eventType,
      input.eventVersion,
      input.actorId,
      toJsonString(input.payload),
    ],
  );
}

// ── Shared sold-lot order creation ───────────────────────────────────────────

type LiveLotOrderRow = {
  id: string;
  buyer_id: string;
  seller_id: string;
  listing_id: string;
  subtotal_gbp: number | string;
  buyer_protection_fee_gbp: number | string;
  postage_fee_gbp: number | string;
  total_gbp: number | string;
  status: string;
  created_at: string;
  updated_at: string;
};

/**
 * An existing lot order plus the hold it owns, read in one statement.
 * `listing_checkout_reservations.order_id` is NOT NULL UNIQUE
 * (db/migrations/067_backend_workflow_closure.sql:10), so the lateral adds at
 * most one row and can never duplicate the order it is joined to.
 */
type LiveLotOrderWithHoldRow = LiveLotOrderRow & {
  reservation_id: string | null;
  reservation_status: string | null;
  reservation_expires_at: string | null;
  reservation_expired: boolean | null;
};

const LOT_ORDER_WITH_HOLD_SQL = `
  SELECT o.id, o.buyer_id, o.seller_id, o.listing_id,
         o.subtotal_gbp, o.buyer_protection_fee_gbp, o.postage_fee_gbp, o.total_gbp,
         o.status, o.created_at::text, o.updated_at::text,
         lot_hold.reservation_id,
         lot_hold.reservation_status,
         lot_hold.reservation_expires_at,
         lot_hold.reservation_expired
    FROM orders o
    LEFT JOIN LATERAL (
      SELECT r.id AS reservation_id,
             r.status AS reservation_status,
             TO_CHAR(r.expires_at AT TIME ZONE 'UTC',
                     'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS reservation_expires_at,
             (r.status = 'active' AND r.expires_at <= NOW()) AS reservation_expired
        FROM listing_checkout_reservations r
       WHERE r.order_id = o.id
    ) lot_hold ON TRUE
   WHERE o.id = $1
   LIMIT 1`;

/**
 * The hold a lot's existing order owns, judged by the database at the same
 * instant its order row is read. `reservation_expired` is null when the order
 * owns no reservation row, because "no hold" and "the hold is live" are
 * different facts and a client must be able to tell them apart.
 */
async function fetchLotOrderWithHold(
  client: PoolClient,
  orderId: string,
): Promise<LiveLotOrderWithHoldRow | null> {
  const result = await client.query<LiveLotOrderWithHoldRow>(LOT_ORDER_WITH_HOLD_SQL, [orderId]);
  return result.rows[0] ?? null;
}

/**
 * The checkout facts a lot-purchase response carries. The shape is identical
 * whether the order was created by this request or resolved from an earlier one,
 * because a replayed buy-now is the same purchase from the client's point of
 * view — and the window in which the buyer must finish checkout is the fact a
 * replay most needs. A fresh order states the hold as it was created; the
 * `expired` judgement is only stated when the database was asked.
 */
function lotCheckoutPayload(hold: {
  reservation_id: string | null;
  reservation_status: string | null;
  reservation_expires_at: string | null;
  reservation_expired: boolean | null;
}): {
  reservationId: string;
  reservationStatus: string;
  expiresAt: string;
  expired: boolean;
} | null {
  if (!hold.reservation_id || !hold.reservation_status || !hold.reservation_expires_at) {
    return null;
  }
  return {
    reservationId: hold.reservation_id,
    reservationStatus: hold.reservation_status,
    expiresAt: hold.reservation_expires_at,
    expired: hold.reservation_expired === true,
  };
}

/** The values `listing_checkout_reservations.status` admits
 *  (db/migrations/067_backend_workflow_closure.sql:20-24). A status outside this
 *  set is reported as null rather than forwarded as something a client would have
 *  to guess the meaning of. */
const LOT_RESERVATION_STATUSES = ['active', 'converted', 'expired', 'cancelled'] as const;
type LotReservationStatus = (typeof LOT_RESERVATION_STATUSES)[number];

type LotHoldRow = {
  order_id: string;
  reservation_status: string | null;
  reservation_expires_at: string | null;
  reservation_expired: boolean | null;
};

type LotHoldResponseFacts = {
  reservationStatus: LotReservationStatus | null;
  reservationExpiresAt: string | null;
  reservationExpired: boolean | null;
};

/**
 * The checkout holds owned by a set of lot orders, in one statement keyed on
 * `listing_checkout_reservations.order_id` — a NOT NULL UNIQUE column
 * (db/migrations/067_backend_workflow_closure.sql:10), so at most one row per
 * order and an index behind the lookup. Status, the ISO deadline and the
 * authority's own "has this window already closed" judgement all come from the
 * database, and `(r.status = 'active' AND r.expires_at <= NOW())` is evaluated
 * under the single transaction timestamp that Postgres gives a statement (SQL
 * standard date functions return the start-of-transaction value), so every row
 * here is judged at one instant rather than each against a different clock.
 *
 * A lot whose order owns no reservation does not appear in the result at all.
 * That is the point: "no hold" reaches the lot surface as the absence of a fact,
 * which renders nothing, instead of as a value a client might render as a window.
 */
async function fetchLotOrderHolds(
  db: { query: <T>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }> },
  orderIds: string[],
): Promise<Map<string, LotHoldRow>> {
  if (orderIds.length === 0) return new Map();
  const result = await db.query<LotHoldRow>(
    `SELECT r.order_id,
            r.status AS reservation_status,
            TO_CHAR(r.expires_at AT TIME ZONE 'UTC',
                    'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS reservation_expires_at,
            (r.status = 'active' AND r.expires_at <= NOW()) AS reservation_expired
       FROM listing_checkout_reservations r
      WHERE r.order_id = ANY($1::text[])`,
    [orderIds],
  );
  return new Map(result.rows.map((row) => [row.order_id, row]));
}

/**
 * The hold facts a lot read may state to a client. Absence is a deliberate
 * output: a lot with no order, or an order with no reservation row, adds no keys
 * at all, because `mapLotRow` is shared by lot actions that never look at a
 * reservation and a `null` from those reads would be read by a client as "the
 * server said there is no hold" when nothing was asked. Where a hold does exist
 * all three facts are stated, including the database's own judgement of whether
 * the window has lapsed — the same three the current-lot projection carries in
 * routes/streaming.ts, so both lot surfaces answer the same question the same way.
 */
function lotHoldResponseFacts(
  hold: LotHoldRow | undefined,
): LotHoldResponseFacts | Record<string, never> {
  if (!hold) return {};
  const status = LOT_RESERVATION_STATUSES.find((allowed) => allowed === hold.reservation_status);
  return {
    reservationStatus: status ?? null,
    reservationExpiresAt: hold.reservation_expires_at ?? null,
    reservationExpired: typeof hold.reservation_expired === 'boolean' ? hold.reservation_expired : null,
  };
}

export type LiveLotCheckoutResult =
  | {
      ok: true;
      orderId: string;
      reservationId: string;
      checkoutExpiresAt: string;
      quoteVersion: string;
      quoteHash: string;
      orderRow: LiveLotOrderRow;
      /** The lot row after the order_id link + version bump. */
      lot: LiveLotRow;
      /** Order id of a stale reservation this checkout reconciled away —
       *  callers emit its order_cancelled commerce card post-commit. */
      expiredReservationOrderId: string | null;
    }
  | {
      ok: false;
      httpStatus: 404 | 409;
      code:
        | 'LISTING_NOT_FOUND'
        | 'LISTING_NOT_SETTLABLE'
        | 'SELLER_RESTRICTED'
        | 'LISTING_CHECKOUT_RESERVED';
      error: string;
    };

/**
 * The single order-creation path for a sold live lot — the lot-settle
 * route and the buy-now route both funnel through it so order shape,
 * reservation semantics and pause provenance can never diverge.
 *
 * Runs inside the caller's transaction (the caller holds the lot lock):
 * locks the listing, reconciles an expired checkout reservation,
 * re-verifies listing settlability and seller reach under the lock,
 * rejects a conflicting active reservation, then inserts the 'created'
 * order + listing_checkout_reservations row, pauses the listing
 * (checkout_reservation provenance), links the order onto the lot, and
 * appends the lot.settlement_started / lot.order_created events.
 *
 * `priceMinor` is the committed charge in integer minor units — the
 * frozen winning bid for settlements, the fixed buy-now price for
 * buy-now purchases. Post-commit fan-out (realtime emits, order
 * commerce card) stays with the caller.
 */
async function createLiveLotCheckoutOrder(
  client: PoolClient,
  input: {
    lotId: string;
    sessionId: string;
    listingId: string;
    buyerId: string;
    priceMinor: number;
    actorId: string;
    /** Provenance tag in the order request hash + quote snapshot. */
    source: 'live_lot_settlement' | 'live_lot_buy_now';
    calculatePlatformChargeGbp: (subtotalGbp: number) => number;
  },
): Promise<LiveLotCheckoutResult> {
  const { lotId, sessionId } = input;

  // Lock the listing.
  const listingResult = await client.query<{
    id: string;
    seller_id: string;
    price_gbp: number | string;
    status: string;
  }>(
    `SELECT id, seller_id, price_gbp, status
     FROM listings
     WHERE id = $1
     LIMIT 1
     FOR UPDATE`,
    [input.listingId],
  );
  const listing = listingResult.rows[0];
  if (!listing) {
    return {
      ok: false,
      httpStatus: 404,
      code: 'LISTING_NOT_FOUND',
      error: `Listing ${input.listingId} not found`,
    };
  }

  // Reconcile any expired reservation while holding the listing lock.
  let expiredReservationOrderId: string | null = null;
  const expiredReservation = await client.query<{ order_id: string }>(
    `SELECT order_id
       FROM listing_checkout_reservations
      WHERE listing_id = $1
        AND status = 'active'
        AND expires_at <= NOW()
      LIMIT 1
      FOR UPDATE`,
    [input.listingId],
  );
  if (expiredReservation.rowCount) {
    const staleOrderId = expiredReservation.rows[0].order_id;
    const cancelOutcome = await cancelOrderOnReservationExpiry(client, staleOrderId);
    if (cancelOutcome === 'blocked_in_flight') {
      // A payment attempt is still in flight for this listing —
      // cancelling the order would orphan a late provider capture.
      return {
        ok: false,
        httpStatus: 409,
        code: 'LISTING_CHECKOUT_RESERVED',
        error: 'This listing is reserved — a payment is already in progress',
      };
    }
    if (cancelOutcome === 'already_terminal') {
      // Drifted reservation bound to a terminal/missing order: cancel
      // it directly — the order-status trigger can no longer reach it.
      await client.query(
        `UPDATE listing_checkout_reservations
           SET status = 'cancelled',
               cancelled_at = NOW(),
               failure_reason = COALESCE(failure_reason, 'reservation_expired'),
               updated_at = NOW()
         WHERE order_id = $1 AND status = 'active'`,
        [staleOrderId],
      );
    }
    expiredReservationOrderId = staleOrderId;
    // Re-read the listing: the checkout trigger restores 'paused' →
    // 'active' only when the pause is reservation-owned
    // (pause_source='checkout_reservation'). A seller pause survives
    // expiry — 'paused' is still settlable for this lot below.
    const refreshedListing = await client.query<{ status: string }>(
      `SELECT status FROM listings WHERE id = $1 LIMIT 1`,
      [input.listingId],
    );
    listing.status = refreshedListing.rows[0]?.status ?? listing.status;
  }

  // The listing must be active or already paused/reserved for this lot.
  if (listing.status !== 'active' && listing.status !== 'paused') {
    return {
      ok: false,
      httpStatus: 409,
      code: 'LISTING_NOT_SETTLABLE',
      error: `Listing cannot be settled from status '${listing.status}'`,
    };
  }

  // Seller reach: a suspended seller's lot must not settle into a
  // payable order — the winner would be asked to pay into a checkout
  // that /payments/intents rejects with SELLER_RESTRICTED anyway.
  // 'limited' only demotes discovery and does NOT block settlement.
  const sellerReach = await getSellerReach(client, listing.seller_id);
  if (sellerReach?.state === 'suspended') {
    return {
      ok: false,
      httpStatus: 409,
      code: 'SELLER_RESTRICTED',
      error: 'This seller is currently restricted — their listings are not available for purchase',
    };
  }

  // Reject a conflicting active reservation from a different checkout.
  const conflictingReservation = await client.query<{ id: string }>(
    `SELECT id
       FROM listing_checkout_reservations
      WHERE listing_id = $1
        AND status = 'active'
        AND expires_at > NOW()
      LIMIT 1`,
    [input.listingId],
  );
  if (conflictingReservation.rowCount) {
    return {
      ok: false,
      httpStatus: 409,
      code: 'LISTING_CHECKOUT_RESERVED',
      error: 'This listing is currently reserved for another checkout',
    };
  }

  // Build the order. The buyer completes shipping/payment checkout
  // separately, so no shipping quote is required here — postage is 0
  // and the order is left in 'created' for the buyer to finalise.
  //
  // The charge is the committed price, never the listing's list price:
  // for settlements that's `high_bid_minor` frozen on the lot row at
  // close (the amount the winner actually committed to); for buy-now
  // it's the host-declared fixed price. The platform charge must
  // therefore be computed on the committed-price subtotal.
  const subtotalGbp = roundTo(input.priceMinor / 100, 2);
  const platformChargeGbp = input.calculatePlatformChargeGbp(subtotalGbp);
  const postageFeeGbp = 0;
  const totalGbp = roundTo(subtotalGbp + platformChargeGbp + postageFeeGbp, 2);
  const orderId = createRuntimeId('ord');
  const reservationId = createRuntimeId('lres');
  // The hold deadline is authored by the database clock and by the one TTL the
  // checkout surfaces share: `config.checkoutReservationTtlSeconds` is the knob
  // POST /orders and the accepted-offer path use, so a lot hold, a Buy-Now hold
  // and an offer hold cannot drift apart when an operator tunes one. Inside this
  // transaction Postgres NOW() is transaction_timestamp(), so this is the same
  // instant the order and reservation rows below are stamped at — and it is the
  // same clock the expiry sweeps and the pay path's 410 CHECKOUT_RESERVATION_EXPIRED
  // judge this deadline against.
  const checkoutExpiresAt = new Date(
    (await readDatabaseNow(client)).getTime() + config.checkoutReservationTtlSeconds * 1000,
  ).toISOString();
  const quoteVersion = COMMERCE_CHECKOUT_QUOTE_VERSION;
  const idempotencyKey = `lot-settle:${lotId}`;
  const requestHash = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        lotId,
        listingId: listing.id,
        winnerId: input.buyerId,
        source: input.source,
      }),
    )
    .digest('hex');
  const quoteSnapshot = {
    source: input.source,
    listingId: listing.id,
    lotId,
    committedPriceMinor: input.priceMinor,
    subtotalGbp,
    platformChargeGbp,
    postageFeeGbp,
    totalGbp,
    currency: 'GBP',
    expiresAt: checkoutExpiresAt,
    policyVersion: quoteVersion,
  };
  const quoteHash = crypto
    .createHash('sha256')
    .update(JSON.stringify(quoteSnapshot))
    .digest('hex');

  const insertResult = await client.query<LiveLotOrderRow>(
    `INSERT INTO orders (
       id, buyer_id, seller_id, listing_id,
       subtotal_gbp, buyer_protection_fee_gbp, postage_fee_gbp, total_gbp,
       status, address_id, payment_method_id, shipping_carrier_id,
       idempotency_key, request_hash, checkout_expires_at,
       quote_version, quote_hash, quote_snapshot, shipping_quote_id
     )
     VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8,
       'created', NULL, NULL, NULL, $9, $10, $11, $12, $13, $14::jsonb, NULL
     )
     RETURNING
       id, buyer_id, seller_id, listing_id,
       subtotal_gbp, buyer_protection_fee_gbp, postage_fee_gbp, total_gbp,
       status, created_at::text, updated_at::text`,
    [
      orderId,
      input.buyerId,
      listing.seller_id,
      listing.id,
      subtotalGbp,
      platformChargeGbp,
      postageFeeGbp,
      totalGbp,
      idempotencyKey,
      requestHash,
      checkoutExpiresAt,
      quoteVersion,
      quoteHash,
      toJsonString(quoteSnapshot),
    ],
  );
  const orderRow = insertResult.rows[0];

  // Reserve the listing for this checkout.
  await client.query(
    `INSERT INTO listing_checkout_reservations (
       id, offer_id, listing_id, buyer_id, seller_id,
       order_id, source, status, expires_at
     )
     VALUES ($1, NULL, $2, $3, $4, $5, 'live_lot', 'active', $6)`,
    [
      reservationId,
      listing.id,
      input.buyerId,
      listing.seller_id,
      orderId,
      checkoutExpiresAt,
    ],
  );

  // Pause the listing so it cannot be purchased elsewhere. Pause
  // provenance (migration 305) marks this as reservation-owned so
  // expiry restores can safely reactivate it — a seller pause
  // ('seller') is never touched by those paths.
  await client.query(
    `UPDATE listings SET status = 'paused', pause_source = 'checkout_reservation', updated_at = NOW() WHERE id = $1`,
    [listing.id],
  );

  // Link the lot to the order and bump its version.
  const lotUpdate = await client.query<LiveLotRow>(
    `UPDATE live_lots
       SET order_id = $2,
           version = version + 1,
           updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [lotId, orderId],
  );
  const settledLot = lotUpdate.rows[0];

  await appendLotEvent(client, {
    lotId,
    sessionId,
    eventType: 'lot.settlement_started',
    eventVersion: settledLot.version,
    actorId: input.actorId,
    // No winnerId in the payload — the durable winner identity is the
    // live_lots.winner_id column (never cleared once sold) and the order's
    // buyer_id; the log carries the facts, not a second copy of the id.
    payload: { lotId, orderId },
  });
  await appendLotEvent(client, {
    lotId,
    sessionId,
    eventType: 'lot.order_created',
    eventVersion: settledLot.version,
    actorId: input.actorId,
    payload: { lotId, orderId, reservationId, expiresAt: checkoutExpiresAt },
  });

  return {
    ok: true,
    orderId,
    reservationId,
    checkoutExpiresAt,
    quoteVersion,
    quoteHash,
    orderRow,
    lot: settledLot,
    expiredReservationOrderId,
  };
}

/** Map a persisted order row onto the DTO the settle/buy-now responses
 *  share — identical field names so either checkout path reads the same
 *  on the client. */
const mapLotOrderRow = (row: LiveLotOrderRow) => ({
  id: row.id,
  buyerId: row.buyer_id,
  sellerId: row.seller_id,
  listingId: row.listing_id,
  subtotalGbp: Number(row.subtotal_gbp),
  buyerProtectionFeeGbp: Number(row.buyer_protection_fee_gbp),
  postageFeeGbp: Number(row.postage_fee_gbp),
  totalGbp: Number(row.total_gbp),
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

// ── Shared close path ────────────────────────────────────────────────────────

export type LiveLotCloseResult =
  | {
      closed: true;
      lot: ReturnType<typeof mapLotRow>;
      outcome: 'sold' | 'passed';
      winnerId: string | null;
      highBidMinor: number;
      hasBids: boolean;
      reservePriceMinor: number | null;
    }
  | {
      closed: false;
      code: 'LOT_NOT_FOUND' | 'LOT_NOT_CLOSABLE' | 'LOT_NOT_DUE';
      status?: string;
    };

/**
 * The single lot-close path. The host-facing close route and the auto-close
 * sweep both call this — one transaction locks the lot, resolves the outcome
 * (sold above reserve / passed otherwise), bumps the optimistic version,
 * appends `lot.closed` + `lot.sold`/`lot.passed` to the event log, commits,
 * then fans the same realtime events out on the session topic.
 *
 * `reason` records who closed the lot ('host' | 'auto_close') in the event
 * log and realtime payload. Settlement stays a separate, explicit step —
 * close only decides the outcome and freezes the lot.
 */
export async function closeLiveLot(
  db: Pool,
  input: {
    sessionId: string;
    lotId: string;
    actorId: string | null;
    reason: 'host' | 'auto_close';
  },
): Promise<LiveLotCloseResult> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const lotResult = await client.query<LiveLotRow & { due_now: boolean }>(
      `SELECT *, (closes_at IS NOT NULL AND closes_at <= NOW()) AS due_now
         FROM live_lots WHERE id = $1 AND session_id = $2 FOR UPDATE`,
      [input.lotId, input.sessionId],
    );
    const lot = lotResult.rows[0];
    if (!lot) {
      await client.query('ROLLBACK');
      return { closed: false, code: 'LOT_NOT_FOUND' };
    }
    if (lot.status !== 'open' && lot.status !== 'closing') {
      await client.query('ROLLBACK');
      return { closed: false, code: 'LOT_NOT_CLOSABLE', status: lot.status };
    }

    // Auto-close only: the sweep's due-scan runs in autocommit, so a bid
    // committed before the deadline may have applied an anti-snipe
    // extension between the scan and this lock. Re-verify the deadline on
    // the locked row against the DB clock — if the lot is no longer due,
    // leave it open for the next sweep pass instead of truncating a
    // legitimate extension. Host closes bypass this check on purpose.
    if (input.reason === 'auto_close' && !lot.due_now) {
      await client.query('ROLLBACK');
      return { closed: false, code: 'LOT_NOT_DUE', status: lot.status };
    }

    const highBidMinor = Number(lot.high_bid_minor);
    const reservePriceMinor =
      lot.reserve_price_minor === null ? null : Number(lot.reserve_price_minor);
    const hasBids = highBidMinor > 0 && lot.high_bidder_id !== null;
    const meetsReserve =
      reservePriceMinor === null || highBidMinor >= reservePriceMinor;

    let newStatus: 'sold' | 'passed';
    let winnerId: string | null = null;

    if (hasBids && meetsReserve) {
      newStatus = 'sold';
      winnerId = lot.high_bidder_id;
    } else {
      newStatus = 'passed';
    }

    const updated = await client.query<LiveLotRow>(
      `UPDATE live_lots
         SET status = $2,
             winner_id = $3,
             closed_at = NOW(),
             version = version + 1,
             updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.lotId, newStatus, winnerId],
    );
    const closedLot = updated.rows[0];

    await appendLotEvent(client, {
      lotId: input.lotId,
      sessionId: input.sessionId,
      eventType: 'lot.closed',
      eventVersion: closedLot.version,
      actorId: input.actorId,
      // Facts, not identity — the winner lives in live_lots.winner_id.
      payload: {
        lotId: input.lotId,
        status: newStatus,
        highBidMinor,
        reservePriceMinor,
        closeReason: input.reason,
      },
    });

    if (newStatus === 'sold') {
      await appendLotEvent(client, {
        lotId: input.lotId,
        sessionId: input.sessionId,
        eventType: 'lot.sold',
        eventVersion: closedLot.version,
        actorId: input.actorId,
        payload: { lotId: input.lotId, highBidMinor },
      });
    } else {
      await appendLotEvent(client, {
        lotId: input.lotId,
        sessionId: input.sessionId,
        eventType: 'lot.passed',
        eventVersion: closedLot.version,
        actorId: input.actorId,
        payload: {
          lotId: input.lotId,
          reason: hasBids ? 'reserve_not_met' : 'no_bids',
        },
      });
    }

    await client.query('COMMIT');

    // W29-F: the hammer is the clip boundary — stop the per-lot egress.
    // Best-effort: the glue never throws, and the egress_ended webhook is
    // the only writer of the confirmed clip artifact URL.
    await stopLotClipEgress(db, { lotId: input.lotId });

    const lotDto = mapLotRow(closedLot);

    // Shared-topic fan-out: the fact (outcome + amount + reason) is what
    // subscribers get; the winner/leader identity rides the entitled reads
    // only (sharedLotProjection). The close-route response below keeps the
    // raw winner id — the host who runs the sale is entitled to it.
    void publishRealtimeEvent({
      topic: liveSessionTopic(input.sessionId),
      type: 'lot.closed',
      payload: {
        lot: sharedLotProjection(lotDto),
        outcome: newStatus,
        highBidMinor,
        reason: input.reason,
      },
      seq: true,
      version: 1,
    });

    if (newStatus === 'sold') {
      void publishRealtimeEvent({
        topic: liveSessionTopic(input.sessionId),
        type: 'lot.sold',
        payload: { lot: sharedLotProjection(lotDto), highBidMinor },
        seq: true,
        version: 1,
      });
    } else {
      void publishRealtimeEvent({
        topic: liveSessionTopic(input.sessionId),
        type: 'lot.passed',
        payload: {
          lot: sharedLotProjection(lotDto),
          reason: hasBids ? 'reserve_not_met' : 'no_bids',
        },
        seq: true,
        version: 1,
      });
    }

    return {
      closed: true,
      lot: lotDto,
      outcome: newStatus,
      winnerId,
      highBidMinor,
      hasBids,
      reservePriceMinor,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export type LiveLotSweepSummary = {
  lotId: string;
  sessionId: string;
  listingId: string;
  status: 'sold' | 'passed';
  winnerId: string | null;
  highBidMinor: number;
  reservePriceMinor: number | null;
};

/**
 * Auto-close pass: closes every open lot whose server-set `closes_at` has
 * passed, each through the shared `closeLiveLot` path in its own transaction
 * so one failing lot never blocks the rest of the sweep.
 *
 * Callers: the periodic `live_lot_sweep` worker job (all sessions) and the
 * per-session `/lots/auto-close` endpoint.
 */
export async function sweepDueLiveLots(
  db: Pool,
  options: { sessionId?: string; limit?: number } = {},
): Promise<{
  closedLots: LiveLotSweepSummary[];
  failedLots: { lotId: string; sessionId: string; error: string }[];
}> {
  const limit = options.limit ?? 100;
  const due = options.sessionId
    ? await db.query<{ id: string; session_id: string }>(
        `SELECT id, session_id FROM live_lots
          WHERE session_id = $1
            AND status IN ('open', 'closing')
            AND closes_at IS NOT NULL
            AND closes_at <= NOW()
          ORDER BY closes_at ASC
          LIMIT $2`,
        [options.sessionId, limit],
      )
    : await db.query<{ id: string; session_id: string }>(
        `SELECT id, session_id FROM live_lots
          WHERE status IN ('open', 'closing')
            AND closes_at IS NOT NULL
            AND closes_at <= NOW()
          ORDER BY closes_at ASC
          LIMIT $1`,
        [limit],
      );

  const closedLots: LiveLotSweepSummary[] = [];
  const failedLots: { lotId: string; sessionId: string; error: string }[] = [];
  for (const row of due.rows) {
    // A racing closer (host route or another sweep) may have won the row
    // between the due-scan and the lock — closeLiveLot reports that as
    // not-closed and the row is skipped. A bid committed pre-deadline may
    // likewise have pushed closes_at out (anti-snipe); the close path
    // re-verifies the deadline under the lock and reports LOT_NOT_DUE.
    try {
      const result = await closeLiveLot(db, {
        sessionId: row.session_id,
        lotId: row.id,
        actorId: null,
        reason: 'auto_close',
      });
      if (result.closed) {
        closedLots.push({
          lotId: row.id,
          sessionId: row.session_id,
          listingId: result.lot.listingId,
          status: result.outcome,
          winnerId: result.winnerId,
          highBidMinor: result.highBidMinor,
          reservePriceMinor: result.reservePriceMinor,
        });
      }
    } catch (err) {
      // One failing lot must never abort the sweep — record it and move on
      // so the remaining due lots still close this pass.
      failedLots.push({
        lotId: row.id,
        sessionId: row.session_id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return { closedLots, failedLots };
}

// ── Route registration ───────────────────────────────────────────────────────

/**
 * Register the authoritative lot engine routes for live shopping auctions.
 *
 * Every state-mutating endpoint runs inside a serialisable transaction with
 * `SELECT ... FOR UPDATE` on the `live_lots` row, bumps the optimistic
 * concurrency `version`, appends to `live_lot_events`, and emits a realtime
 * event after commit. Reads are non-locking.
 */
export const registerLiveLotEngineRoutes = ({
  app,
  db,
  resolveAuthenticatedUserId,
  createApiError,
  calculateCommercePlatformChargeGbp,
}: LiveLotEngineDependencies) => {

  // ── 1. POST /streaming/sessions/:sessionId/lots — schedule a new lot ──────
  //
  // MID-STREAM STANCE (locked, per the lot engine's tests): the host queue
  // is schedule-only + pin. This route deliberately carries no session-status
  // gate — scheduling into a live session is the supported mid-stream add
  // (the seller's lot panel opens the queue sheet's picker over this route),
  // and the gates inside are the host check plus listing ownership (the lot
  // must auction the host's own listing). What is NOT offered anywhere in
  // the product: editing a lot that already exists. A scheduled lot's terms
  // are written once, here, at schedule time; an open lot's state machine
  // (open → closing → sold/passed, anti-snipe extensions, settlement) belongs
  // to the engine and is locked by its tests. "Featuring" a lot is not an
  // edit either — it re-points the session's current-lot projection through
  // streaming.ts's PUT /current-lot (whose different-lot reset semantics are
  // the re-pin-residue fix and are equally locked). A mid-stream add takes
  // the next lot_number and the append `position` slot so the lots already
  // in the session keep the identities the current-lot pointer and in-flight
  // bids carry.
  app.post('/streaming/sessions/:sessionId/lots', async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const { sessionId } = sessionIdParamsSchema.parse(request.params);
    const payload = scheduleLotSchema.parse(request.body);

    const session = await fetchSessionRow(db, sessionId);
    if (!session) {
      throw createApiError('STREAM_NOT_FOUND', `Stream session ${sessionId} not found`);
    }
    if (session.host_user_id !== userId && request.authUser?.role !== 'admin') {
      reply.code(403);
      return { ok: false, error: 'Forbidden: only the host can schedule lots', code: 'FORBIDDEN' };
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Lock the listing to read a consistent snapshot. The postage fields
      // (migration 359) freeze the listing's shipping posture — and the
      // seller's free-shipping switch — at schedule time so the dock's
      // postage line stays stable for the whole round.
      const listingResult = await client.query<{
        id: string;
        seller_id: string;
        title: string;
        description: string;
        condition: string | null;
        category: string | null;
        brand: string | null;
        size: string | null;
        price_gbp: number | string;
        image_url: string | null;
        status: string;
        shipping_payer: string | null;
        shipping_method: string | null;
        postage_free_shipping: boolean | null;
      }>(
        `SELECT l.id, l.seller_id, l.title, l.description, l.condition, l.category, l.brand, l.size,
                l.price_gbp, l.image_url, l.status,
                l.shipping_payer, l.shipping_method, u.postage_free_shipping
         FROM listings l
         LEFT JOIN users u ON u.id = l.seller_id
         WHERE l.id = $1
         LIMIT 1
         FOR UPDATE OF l`,
        [payload.listingId],
      );
      const listing = listingResult.rows[0];
      if (!listing) {
        await client.query('ROLLBACK');
        throw createApiError('LISTING_NOT_FOUND', `Listing ${payload.listingId} not found`);
      }
      // The lot auctions the listing — the host must be its seller. The
      // product's lot panel offers the host their own listings; this is the
      // gate that makes it true server-side. Without it any seller-host
      // could schedule a lot for ANYONE's active listing: buyers would bid
      // a stranger's item at a host-declared price, and settlement would
      // bind the real owner into an order + checkout reservation + paused
      // listing they never agreed to. Ownership is strict here (no admin
      // exemption) — the same grammar every listing-ownership check in the
      // offers engine uses; the host gate's admin exemption is session
      // authority, not the right to auction another user's goods. This is
      // the single insert path into live_lots, so gating it closes the
      // chain: every lot in every session points at a listing the host
      // owns, and the open/settle routes inherit the guarantee.
      if (listing.seller_id !== userId) {
        await client.query('ROLLBACK');
        reply.code(403);
        return {
          ok: false,
          error: 'Forbidden: only the listing owner can schedule a lot for it',
          code: 'FORBIDDEN',
        };
      }
      // The listing must be active (or already paused/reserved by a prior lot
      // in the same session) to be eligible for auction. 'risk_pending' is
      // excluded: a listing held by the risk decision system or a
      // visibility_restriction enforcement must not be auctioned while it is
      // suppressed from distribution.
      if (
        listing.status !== 'active'
        && listing.status !== 'paused'
      ) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Listing is not eligible for auction (status='${listing.status}')`,
          code: 'LISTING_NOT_ELIGIBLE',
        };
      }

      const lotId = `lot_${randomUUID()}`;
      const lotInsert = await client.query<LiveLotRow>(
        `INSERT INTO live_lots
           (id, session_id, listing_id, lot_number, position, status,
            currency, start_price_minor, reserve_price_minor, buy_now_price_minor,
            min_increment_minor, version)
         VALUES ($1, $2, $3, $4, $5, 'scheduled', $6, $7, $8, $9, $10, 1)
         RETURNING *`,
        [
          lotId,
          sessionId,
          payload.listingId,
          payload.lotNumber,
          payload.position,
          payload.currency,
          payload.startPriceMinor,
          payload.reservePriceMinor ?? null,
          payload.buyNowPriceMinor ?? null,
          payload.minIncrementMinor,
        ],
      );
      const lot = lotInsert.rows[0];

      // Capture an immutable snapshot of the listing at schedule time —
      // including the postage posture (migration 359) the dock renders.
      await client.query(
        `INSERT INTO live_lot_snapshots
           (lot_id, listing_id, seller_id, title, description, condition,
            category, brand, size, price_gbp, image_url, images,
            shipping_payer, shipping_method, postage_free_shipping)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb,
                 $13, $14, $15)`,
        [
          lotId,
          listing.id,
          listing.seller_id,
          listing.title,
          listing.description,
          listing.condition,
          listing.category,
          listing.brand,
          listing.size,
          roundTo(Number(listing.price_gbp), 2),
          listing.image_url,
          null,
          listing.shipping_payer,
          listing.shipping_method,
          listing.postage_free_shipping === true,
        ],
      );

      await appendLotEvent(client, {
        lotId,
        sessionId,
        eventType: 'lot.scheduled',
        eventVersion: 1,
        actorId: userId,
        payload: {
          lotId,
          listingId: payload.listingId,
          lotNumber: payload.lotNumber,
          startPriceMinor: payload.startPriceMinor,
          reservePriceMinor: payload.reservePriceMinor ?? null,
          buyNowPriceMinor: payload.buyNowPriceMinor ?? null,
        },
      });

      await client.query('COMMIT');

      const snapshot = await fetchSnapshotRow(db, lotId);
      const lotDto = mapLotRow(lot);

      void publishRealtimeEvent({
        topic: liveSessionTopic(sessionId),
        type: 'lot.scheduled',
        // Shared-topic projection — one rule for every lot lifecycle frame
        // (a freshly scheduled lot carries no identity to strip, but the
        // grammar must not depend on remembering that per event).
        payload: {
          lot: sharedLotProjection(lotDto),
          snapshot: snapshot ? mapSnapshotRow(snapshot) : null,
        },
        seq: true,
        version: 1,
      });

      reply.code(201);
      return { ok: true, lot: lotDto, snapshot: snapshot ? mapSnapshotRow(snapshot) : null };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  });

  // ── 2. POST /streaming/sessions/:sessionId/lots/:lotId/open ───────────────
  app.post('/streaming/sessions/:sessionId/lots/:lotId/open', async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const { sessionId, lotId } = lotParamsSchema.parse(request.params);
    const payload = openLotSchema.parse(request.body ?? {});

    const session = await fetchSessionRow(db, sessionId);
    if (!session) {
      throw createApiError('STREAM_NOT_FOUND', `Stream session ${sessionId} not found`);
    }
    if (session.host_user_id !== userId && request.authUser?.role !== 'admin') {
      reply.code(403);
      return { ok: false, error: 'Forbidden: only the host can open lots', code: 'FORBIDDEN' };
    }

    // Server-side deadline: an explicit closesAt wins; otherwise
    // durationSeconds from now. Neither → host-manual close (closes_at NULL).
    // "Now" is the database's, because `closes_at` is a database value that the
    // sweep then compares with `closes_at <= NOW()`. Building the deadline from
    // this host's clock means a lot the host opened "for three minutes" is
    // closed three minutes plus whatever this host is off by, and a stale
    // client-supplied closesAt is accepted here only to be rejected by the very
    // next request (lib/auctionClock.ts).
    const serverNow = await readDatabaseNow(db);
    const closesAt = payload.closesAt
      ? new Date(payload.closesAt)
      : payload.durationSeconds != null
        ? new Date(serverNow.getTime() + payload.durationSeconds * 1000)
        : null;
    if (closesAt && closesAt.getTime() <= serverNow.getTime()) {
      reply.code(422);
      return {
        ok: false,
        error: 'closesAt/durationSeconds must produce a deadline in the future',
        code: 'LOT_CLOSES_AT_INVALID',
      };
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const lotResult = await client.query<LiveLotRow>(
        `SELECT * FROM live_lots WHERE id = $1 AND session_id = $2 FOR UPDATE`,
        [lotId, sessionId],
      );
      const lot = lotResult.rows[0];
      if (!lot) {
        await client.query('ROLLBACK');
        throw createApiError('LOT_NOT_FOUND', `Lot ${lotId} not found in session ${sessionId}`);
      }
      // 'closed' was removed from the allow-list: it is not a valid
      // live_lots status (CHECK constraint: scheduled/open/closing/sold/
      // passed/cancelled) so it could never match — dead code.
      if (lot.status !== 'scheduled' && lot.status !== 'passed') {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Lot cannot be opened from status '${lot.status}'`,
          code: 'LOT_NOT_OPENABLE',
        };
      }

      // Re-verify the listing is still auction-eligible before opening a
      // bidding window — the same set lot scheduling enforces. A listing
      // held at 'risk_pending' (or moved to any non-auctionable state)
      // after the lot was scheduled/passed must not produce a live round:
      // the bid path would reject every bid and the lot could only die as
      // a dead, unbiddable row.
      const listingStatusResult = await client.query<{ status: string }>(
        `SELECT status FROM listings WHERE id = $1 LIMIT 1`,
        [lot.listing_id],
      );
      const listingStatus = listingStatusResult.rows[0]?.status ?? null;
      if (listingStatus !== 'active' && listingStatus !== 'paused') {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Listing is not eligible for auction (status='${listingStatus ?? 'missing'}')`,
          code: 'LISTING_NOT_ELIGIBLE',
        };
      }

      // Re-open starts a fresh bidding round: clear every trace of the
      // previous round's outcome (high bid, bidder, winner, order link,
      // extension budget, closed timestamp) so a passed lot cannot carry
      // stale bid state — or a stale winner — into the new window.
      const updated = await client.query<LiveLotRow>(
        `UPDATE live_lots
           SET status = 'open',
               opens_at = NOW(),
               closes_at = $2,
               high_bid_id = NULL,
               high_bid_minor = 0,
               high_bidder_id = NULL,
               winner_id = NULL,
               order_id = NULL,
               closed_at = NULL,
               extension_count = 0,
               version = version + 1,
               updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [lotId, closesAt],
      );
      const openedLot = updated.rows[0];

      await appendLotEvent(client, {
        lotId,
        sessionId,
        eventType: 'lot.opened',
        eventVersion: openedLot.version,
        actorId: userId,
        payload: {
          lotId,
          status: 'open',
          version: openedLot.version,
          closesAt: openedLot.closes_at,
        },
      });

      await client.query('COMMIT');

      // W29-F: the lot-live boundary starts the per-lot clip egress on the
      // session's LiveKit room (room name == live_shopping_sessions.id).
      // Best-effort — a disabled provider or egress failure never blocks
      // the lot going live.
      await startLotClipEgress(db, {
        lotId,
        roomName: sessionId,
        lotNumber: openedLot.lot_number,
      });

      const snapshot = await fetchSnapshotRow(db, lotId);
      const lotDto = mapLotRow(openedLot);

      void publishRealtimeEvent({
        topic: liveSessionTopic(sessionId),
        type: 'lot.opened',
        // Shared-topic projection (re-open nulls the round's identity
        // fields, but the rule is uniform, not per-event).
        payload: {
          lot: sharedLotProjection(lotDto),
          snapshot: snapshot ? mapSnapshotRow(snapshot) : null,
        },
        seq: true,
        version: 1,
      });

      return { ok: true, lot: lotDto };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  });

  // ── 3. POST /streaming/sessions/:sessionId/lots/:lotId/close ──────────────
  app.post('/streaming/sessions/:sessionId/lots/:lotId/close', async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const { sessionId, lotId } = lotParamsSchema.parse(request.params);

    const session = await fetchSessionRow(db, sessionId);
    if (!session) {
      throw createApiError('STREAM_NOT_FOUND', `Stream session ${sessionId} not found`);
    }
    if (session.host_user_id !== userId && request.authUser?.role !== 'admin') {
      reply.code(403);
      return { ok: false, error: 'Forbidden: only the host can close lots', code: 'FORBIDDEN' };
    }

    // The host close and the auto-close sweep share one close path.
    const result = await closeLiveLot(db, {
      sessionId,
      lotId,
      actorId: userId,
      reason: 'host',
    });
    if (!result.closed) {
      if (result.code === 'LOT_NOT_FOUND') {
        throw createApiError('LOT_NOT_FOUND', `Lot ${lotId} not found in session ${sessionId}`);
      }
      reply.code(409);
      return {
        ok: false,
        error: `Lot cannot be closed from status '${result.status}'`,
        code: 'LOT_NOT_CLOSABLE',
      };
    }

    return { ok: true, lot: result.lot, outcome: result.outcome, winnerId: result.winnerId };
  });

  // ── 4. POST /streaming/sessions/:sessionId/lots/:lotId/cancel ─────────────
  app.post('/streaming/sessions/:sessionId/lots/:lotId/cancel', async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const { sessionId, lotId } = lotParamsSchema.parse(request.params);

    const session = await fetchSessionRow(db, sessionId);
    if (!session) {
      throw createApiError('STREAM_NOT_FOUND', `Stream session ${sessionId} not found`);
    }
    if (session.host_user_id !== userId && request.authUser?.role !== 'admin') {
      reply.code(403);
      return { ok: false, error: 'Forbidden: only the host can cancel lots', code: 'FORBIDDEN' };
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const lotResult = await client.query<LiveLotRow>(
        `SELECT * FROM live_lots WHERE id = $1 AND session_id = $2 FOR UPDATE`,
        [lotId, sessionId],
      );
      const lot = lotResult.rows[0];
      if (!lot) {
        await client.query('ROLLBACK');
        throw createApiError('LOT_NOT_FOUND', `Lot ${lotId} not found in session ${sessionId}`);
      }
      if (lot.status === 'sold' || lot.status === 'cancelled') {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Lot cannot be cancelled from status '${lot.status}'`,
          code: 'LOT_NOT_CANCELLABLE',
        };
      }

      const updated = await client.query<LiveLotRow>(
        `UPDATE live_lots
           SET status = 'cancelled',
               version = version + 1,
               updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [lotId],
      );
      const cancelledLot = updated.rows[0];

      await appendLotEvent(client, {
        lotId,
        sessionId,
        eventType: 'lot.cancelled',
        eventVersion: cancelledLot.version,
        actorId: userId,
        payload: { lotId, previousStatus: lot.status },
      });

      await client.query('COMMIT');

      // W29-F: a cancelled open lot ends its clip window — stop any
      // in-flight per-lot egress. No-op when nothing was started.
      await stopLotClipEgress(db, { lotId });

      const lotDto = mapLotRow(cancelledLot);

      void publishRealtimeEvent({
        topic: liveSessionTopic(sessionId),
        type: 'lot.cancelled',
        // Shared-topic projection — a lot cancelled from 'passed' still
        // carries the round's high bidder on the row; the strip keeps that
        // identity off the public topic.
        payload: {
          lot: sharedLotProjection(lotDto),
          previousStatus: lot.status,
        },
        seq: true,
        version: 1,
      });

      return { ok: true, lot: lotDto };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  });

  // ── 5. GET /streaming/sessions/:sessionId/lots — list lots ────────────────
  app.get('/streaming/sessions/:sessionId/lots', async (request) => {
    const viewerId = resolveAuthenticatedUserId(request);
    const { sessionId } = sessionIdParamsSchema.parse(request.params);

    const session = await fetchSessionRow(db, sessionId);
    if (!session) {
      throw createApiError('STREAM_NOT_FOUND', `Stream session ${sessionId} not found`);
    }

    const lotResult = await db.query<LiveLotRow>(
      `SELECT * FROM live_lots
        WHERE session_id = $1
        ORDER BY position ASC, lot_number ASC`,
      [sessionId],
    );
    const snapshotResult = await db.query<LiveLotSnapshotRow>(
      `SELECT * FROM live_lot_snapshots
        WHERE lot_id = ANY($1::text[])`,
      [lotResult.rows.map((r) => r.id)],
    );
    const snapshotByLotId = new Map(snapshotResult.rows.map((r) => [r.lot_id, r]));

    // The checkout hold each settled lot owns, read once for the whole page and
    // keyed by order id — the same shape as the snapshot fetch above, and the
    // reason a host's lot panel can say how long the buyer has left instead of
    // showing "Sold" and leaving the seller to find out by being told later.
    const holdByOrderId = await fetchLotOrderHolds(
      db,
      lotResult.rows
        .map((row) => row.order_id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    );

    // Identity privacy (the rule streaming.ts's current-lot projection
    // states): the queue is readable by any authenticated viewer, so the raw
    // winner id reveals only to the person it names or to the host who runs
    // the sale, and the leader id only to the leader themself (the
    // isHighBidder self-check) — every other reader gets the lot's facts and
    // the masked handle. The order link is not an identity: the shared
    // settlement frames state it publicly so the host panel and countdown
    // converge, and the order read itself is party-gated.
    const isHost =
      session.host_user_id === viewerId || request.authUser?.role === 'admin';
    const entitledLotIds = (row: LiveLotRow) => ({
      winnerId: isHost || row.winner_id === viewerId ? row.winner_id : null,
      highBidderId:
        row.high_bidder_id === viewerId ? row.high_bidder_id : null,
    });

    const lots = lotResult.rows.map((row) => ({
      ...mapLotRow(row),
      ...entitledLotIds(row),
      ...lotHoldResponseFacts(holdByOrderId.get(row.order_id ?? '')),
      snapshot: snapshotByLotId.has(row.id)
        ? mapSnapshotRow(snapshotByLotId.get(row.id)!)
        : null,
    }));

    return { ok: true, lots };
  });

  // ── 6. GET /streaming/sessions/:sessionId/lots/:lotId — single lot ────────
  app.get('/streaming/sessions/:sessionId/lots/:lotId', async (request) => {
    const viewerId = resolveAuthenticatedUserId(request);
    const { sessionId, lotId } = lotParamsSchema.parse(request.params);

    const session = await fetchSessionRow(db, sessionId);
    if (!session) {
      throw createApiError('STREAM_NOT_FOUND', `Stream session ${sessionId} not found`);
    }

    const lotResult = await db.query<LiveLotRow>(
      `SELECT * FROM live_lots WHERE id = $1 AND session_id = $2 LIMIT 1`,
      [lotId, sessionId],
    );
    const lot = lotResult.rows[0];
    if (!lot) {
      throw createApiError('LOT_NOT_FOUND', `Lot ${lotId} not found in session ${sessionId}`);
    }

    const snapshot = await fetchSnapshotRow(db, lotId);

    // Current high bid info from the bid ledger — including the armed
    // ceiling fields (migration 358) so a proxy-armed leader reads back
    // the same contract the bid response committed. The users join feeds
    // the eBay-grammar masked handle; the leader's raw id rides bidderId
    // only for the leader themself (the isHighBidder self-check) — every
    // other reader gets the masked handle and nothing else.
    const highBidResult = await db.query<{
      id: string;
      bidder_id: string;
      amount: string;
      max_bid_gbp: string | null;
      is_proxy: boolean;
      is_auto: boolean;
      created_at: string;
      username: string | null;
    }>(
      `SELECT b.id, b.bidder_id, b.amount, b.max_bid_gbp, b.is_proxy, b.is_auto,
              b.created_at, u.username
         FROM live_shopping_bids b
         LEFT JOIN users u ON u.id = b.bidder_id
        WHERE b.lot_id = $1
        ORDER BY b.amount DESC, b.created_at ASC
        LIMIT 1`,
      [lotId],
    );
    const highBid = highBidResult.rows[0] ?? null;

    // Identity privacy — same entitlement rule as the lot-list read above:
    // raw winner id to the person it names or the host, leader id to the
    // leader themself, null for every other reader.
    const isHost =
      session.host_user_id === viewerId || request.authUser?.role === 'admin';

    return {
      ok: true,
      lot: {
        ...mapLotRow(lot),
        winnerId: isHost || lot.winner_id === viewerId ? lot.winner_id : null,
        highBidderId:
          lot.high_bidder_id === viewerId ? lot.high_bidder_id : null,
      },
      snapshot: snapshot ? mapSnapshotRow(snapshot) : null,
      highBid: highBid
        ? {
            id: highBid.id,
            // The raw leader id only for the leader themself — the
            // isHighBidder self-check; null for every other reader.
            bidderId: highBid.bidder_id === viewerId ? highBid.bidder_id : null,
            bidderHandleMasked: maskBidderHandle(highBid.username),
            amount: Number(highBid.amount),
            maxBid: highBid.max_bid_gbp === null ? null : Number(highBid.max_bid_gbp),
            isProxy: highBid.is_proxy === true,
            isAuto: highBid.is_auto === true,
            createdAt: highBid.created_at,
          }
        : null,
    };
  });

  // ── 6b. GET /streaming/sessions/:sessionId/lots/:lotId/bids — bid history ──
  //
  // The masked public ledger for one lot — what the "N bids" line in the
  // live dock expands into. Viewer-readable: lots are public show content,
  // and the only identity on the wire is the eBay-grammar masked handle
  // (first letter + *** + last, 'u***' with no username) — never a raw
  // bidder_id and never the armed ceiling (max_bid_gbp is the bidder's
  // private commitment; exposing it would leak the number to beat).
  //
  // is_auto rows (migration 358 server-generated proxy defence/advance
  // steps) are honest ledger rows and are labelled `isAuto` — not hidden:
  // the visible price already moved through them, so concealing them
  // would make the history contradict the standing price.
  app.get('/streaming/sessions/:sessionId/lots/:lotId/bids', async (request) => {
    resolveAuthenticatedUserId(request);
    const { sessionId, lotId } = lotParamsSchema.parse(request.params);
    const { limit } = z
      .object({
        limit: z.coerce.number().int().min(1).max(200).default(50),
      })
      .parse(request.query ?? {});

    const session = await fetchSessionRow(db, sessionId);
    if (!session) {
      throw createApiError('STREAM_NOT_FOUND', `Stream session ${sessionId} not found`);
    }

    const lotResult = await db.query<{ id: string }>(
      `SELECT id FROM live_lots WHERE id = $1 AND session_id = $2 LIMIT 1`,
      [lotId, sessionId],
    );
    if (!lotResult.rows[0]) {
      throw createApiError('LOT_NOT_FOUND', `Lot ${lotId} not found in session ${sessionId}`);
    }

    const bidResult = await db.query<{
      id: string;
      amount: string;
      is_auto: boolean;
      is_proxy: boolean;
      created_at: string;
      username: string | null;
    }>(
      `SELECT b.id, b.amount, b.is_auto, b.is_proxy, b.created_at, u.username
         FROM live_shopping_bids b
         LEFT JOIN users u ON u.id = b.bidder_id
        WHERE b.lot_id = $1 AND b.session_id = $2 AND b.status = 'accepted'
        ORDER BY b.created_at DESC, b.id DESC
        LIMIT $3`,
      [lotId, sessionId, limit],
    );

    return {
      ok: true,
      bids: bidResult.rows.map((row) => ({
        id: row.id,
        amount: Number(row.amount),
        bidderHandleMasked: maskBidderHandle(row.username),
        isAuto: row.is_auto === true,
        isProxy: row.is_proxy === true,
        createdAt: row.created_at,
      })),
    };
  });

  // ── 7. POST /streaming/sessions/:sessionId/lots/:lotId/settle ─────────────
  app.post('/streaming/sessions/:sessionId/lots/:lotId/settle', async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const { sessionId, lotId } = lotParamsSchema.parse(request.params);

    const session = await fetchSessionRow(db, sessionId);
    if (!session) {
      throw createApiError('STREAM_NOT_FOUND', `Stream session ${sessionId} not found`);
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Lock the lot row.
      const lotResult = await client.query<LiveLotRow>(
        `SELECT * FROM live_lots WHERE id = $1 AND session_id = $2 FOR UPDATE`,
        [lotId, sessionId],
      );
      const lot = lotResult.rows[0];
      if (!lot) {
        await client.query('ROLLBACK');
        throw createApiError('LOT_NOT_FOUND', `Lot ${lotId} not found in session ${sessionId}`);
      }

      // Authorisation: host/admin or the winner themselves. Checked BEFORE
      // the idempotent replay below — the replay returns the order and lot
      // rows with their raw ids, so a third party probing settle on an
      // already-settled lot must not read them; the replay exists for the
      // entitled caller's own retry.
      const isHostOrAdmin =
        session.host_user_id === userId || request.authUser?.role === 'admin';
      const isWinner = lot.winner_id === userId;
      if (!isHostOrAdmin && !isWinner) {
        await client.query('ROLLBACK');
        reply.code(403);
        return {
          ok: false,
          error: 'Forbidden: only the host, admin, or winner can settle a lot',
          code: 'FORBIDDEN',
        };
      }

      // Idempotent: if an order already exists for this lot, return it.
      if (lot.order_id) {
        const existing = await fetchLotOrderWithHold(client, lot.order_id);
        if (existing) {
          await client.query('COMMIT');
          const hold = lotCheckoutPayload(existing);
          return {
            ok: true,
            idempotent: true,
            lot: mapLotRow(lot),
            order: mapLotOrderRow(existing),
            // A replay states the hold the original purchase created, including
            // whether the database already considers it lapsed — the answer a
            // buyer needs before pressing anything else, and the same shape a
            // fresh purchase gives them.
            ...(hold ? { checkout: hold } : {}),
          };
        }
      }

      if (lot.status !== 'sold') {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Lot cannot be settled from status '${lot.status}'`,
          code: 'LOT_NOT_SETTLABLE',
        };
      }
      if (!lot.winner_id) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'Lot has no winner to settle against',
          code: 'LOT_NO_WINNER',
        };
      }

      // The charge is the winning bid, never the listing's list price:
      // `high_bid_minor` was frozen on the lot row at close and is the
      // amount the winner actually committed to.
      const winningBidMinor = Number(lot.high_bid_minor);
      if (!Number.isFinite(winningBidMinor) || winningBidMinor <= 0) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'Sold lot has no winning bid amount to settle',
          code: 'LOT_NO_WINNING_BID',
        };
      }

      // Shared sold-lot order creation — the buy-now route runs the same
      // path so order shape, reservation semantics and pause provenance
      // can never diverge between the two checkout entries.
      const checkout = await createLiveLotCheckoutOrder(client, {
        lotId,
        sessionId,
        listingId: lot.listing_id,
        buyerId: lot.winner_id,
        priceMinor: winningBidMinor,
        actorId: userId,
        source: 'live_lot_settlement',
        calculatePlatformChargeGbp: calculateCommercePlatformChargeGbp,
      });
      if (!checkout.ok) {
        await client.query('ROLLBACK');
        if (checkout.code === 'LISTING_NOT_FOUND') {
          throw createApiError('LISTING_NOT_FOUND', checkout.error);
        }
        reply.code(checkout.httpStatus);
        return { ok: false, error: checkout.error, code: checkout.code };
      }

      await client.query('COMMIT');

      const {
        orderId,
        reservationId,
        checkoutExpiresAt,
        quoteVersion,
        quoteHash,
        orderRow,
        lot: settledLot,
        expiredReservationOrderId,
      } = checkout;

      const lotDto = mapLotRow(settledLot);
      const orderDto = mapLotOrderRow(orderRow);

      // Shared-topic fan-out: facts only. The winner identity is not on the
      // public topic — the winner reads it from this response and the
      // entitled current-lot projection; the order's buyer/seller ids stay
      // off the shared frame for the same reason (amounts and references
      // remain so the host panel and countdown converge).
      void publishRealtimeEvent({
        topic: liveSessionTopic(sessionId),
        type: 'lot.settlement_started',
        payload: { lot: sharedLotProjection(lotDto), orderId },
        seq: true,
        version: 1,
      });
      void publishRealtimeEvent({
        topic: liveSessionTopic(sessionId),
        type: 'lot.order_created',
        payload: {
          lot: sharedLotProjection(lotDto),
          order: { ...orderDto, buyerId: undefined, sellerId: undefined },
          reservationId,
          expiresAt: checkoutExpiresAt,
        },
        seq: true,
        version: 1,
      });

      // In-thread commerce card: the won live lot placed an order. If this
      // settlement reconciled a stale reservation, its order was cancelled
      // too — emit that card as well.
      await emitOrderCommerceCard({
        orderId,
        stateType: 'order_placed',
        log: request.log,
      });
      if (expiredReservationOrderId) {
        await emitOrderCommerceCard({
          orderId: expiredReservationOrderId,
          stateType: 'order_cancelled',
          log: request.log,
        });
        // Feed row + push for the stale reservation's buyer — the previous
        // winner's checkout lapsed and this settlement reclaimed it. They
        // are not on this request's screen; the emitter's per-order key
        // dedupes against the sweeps that may have cancelled it first.
        await queueOrderCancelledNotification(db, {
          orderId: expiredReservationOrderId,
          reason: 'checkout_expired',
          source: 'live_lot_settlement',
        });
      }

      reply.code(201);
      return {
        ok: true,
        idempotent: false,
        lot: lotDto,
        order: orderDto,
        checkout: {
          reservationId,
          // The status the reservation row was just inserted with. Whether it has
          // since lapsed is the database's answer to a later question, so it is
          // not claimed here — the replay read and the lot projection state it.
          reservationStatus: 'active',
          expiresAt: checkoutExpiresAt,
          quoteVersion,
          quoteHash,
        },
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  });

  // ── 8. POST /streaming/sessions/:sessionId/lots/:lotId/buy-now ──────────
  //
  // Fixed-price purchase of an open lot (migration 357,
  // live_lots.buy_now_price_minor). The buyer pays the host-declared
  // buy-now price outright: the lot transitions straight to 'sold' with
  // the buyer as winner and the order is created through the shared
  // sold-lot checkout path — same 'created' order + listing reservation
  // + checkout_reservation pause + lot.settlement_started/lot.order_created
  // events the winner-settle route produces.
  //
  // Gates (all under the lot FOR UPDATE lock, one transaction — a failed
  // checkout rolls the sold transition back):
  //   - session must be live (same gate as in-stream bids)
  //   - lot must be 'open'/'closing' with buy_now_price_minor set —
  //     an auction-only lot (NULL) 409s BUY_NOW_NOT_AVAILABLE
  //   - the bidding deadline is authoritative: closes_at elapsed →
  //     LOT_PURCHASE_WINDOW_CLOSED even if the sweep has not run yet
  //   - high_bid already at/above the buy-now price → the auction has
  //     outrun the fixed price; let it close normally
  //   - the lot's seller can never buy their own lot (SELLER_RESTRICTED)
  //   - listing must still be purchasable ('active'|'paused')
  //
  // Idempotent replay: a retried purchase whose commit already landed
  // resolves the existing order (winner + order_id anchored on the lot)
  // instead of failing as LOT_SOLD — mirrors the clientBidId replay
  // semantics on the bid route.
  app.post('/streaming/sessions/:sessionId/lots/:lotId/buy-now', async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const { sessionId, lotId } = lotParamsSchema.parse(request.params);

    const session = await fetchSessionRow(db, sessionId);
    if (!session) {
      throw createApiError('STREAM_NOT_FOUND', `Stream session ${sessionId} not found`);
    }
    if (session.status !== 'live') {
      reply.code(409);
      return { ok: false, error: 'Stream is not live', code: 'STREAM_NOT_LIVE' };
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Lock the lot row; join the snapshot/listing seller + the live
      // listing status — the same eligibility shape the bid path locks.
      const lotResult = await client.query<
        LiveLotRow & {
          seller_id: string | null;
          listing_status: string | null;
          due_now: boolean;
        }
      >(
        `SELECT l.*, COALESCE(s.seller_id, li.seller_id) AS seller_id,
                li.status AS listing_status,
                (l.closes_at IS NOT NULL AND l.closes_at <= NOW()) AS due_now
           FROM live_lots l
           LEFT JOIN live_lot_snapshots s ON s.lot_id = l.id
           LEFT JOIN listings li ON li.id = l.listing_id
          WHERE l.id = $1 AND l.session_id = $2
          FOR UPDATE OF l`,
        [lotId, sessionId],
      );
      const lot = lotResult.rows[0];
      if (!lot) {
        await client.query('ROLLBACK');
        throw createApiError('LOT_NOT_FOUND', `Lot ${lotId} not found in session ${sessionId}`);
      }

      // Idempotent replay: this buyer already bought this lot and the
      // order link committed — resolve it rather than reporting LOT_SOLD.
      if (lot.status === 'sold' && lot.winner_id === userId && lot.order_id) {
        const existing = await fetchLotOrderWithHold(client, lot.order_id);
        if (existing) {
          await client.query('COMMIT');
          const hold = lotCheckoutPayload(existing);
          return {
            ok: true,
            idempotent: true,
            lot: mapLotRow(lot),
            order: mapLotOrderRow(existing),
            // A replay states the hold the original purchase created, including
            // whether the database already considers it lapsed — the answer a
            // buyer needs before pressing anything else, and the same shape a
            // fresh purchase gives them.
            ...(hold ? { checkout: hold } : {}),
          };
        }
      }

      if (lot.status === 'sold') {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'This lot has already been sold',
          code: 'LOT_SOLD',
        };
      }
      if (lot.status !== 'open' && lot.status !== 'closing') {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Lot cannot be purchased from status '${lot.status}'`,
          code: 'LOT_NOT_PURCHASABLE',
        };
      }
      const buyNowPriceMinor =
        lot.buy_now_price_minor === null || lot.buy_now_price_minor === undefined
          ? null
          : Number(lot.buy_now_price_minor);
      if (buyNowPriceMinor === null || buyNowPriceMinor <= 0) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'Buy now is not available for this lot',
          code: 'BUY_NOW_NOT_AVAILABLE',
        };
      }

      // The server deadline is authoritative: a purchase landing at/after
      // closes_at is rejected even though the sweep has not flipped the
      // lot yet — same rule the bid path enforces. It is now answered by the
      // same expression the auto-close path uses (due_now, computed inside the
      // statement that locked this row) instead of comparing the stored instant
      // against this Node process's clock: `closes_at` belongs to the database,
      // and this route is already inside the transaction that read it
      // (lib/auctionClock.ts).
      if (lot.due_now) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'Purchase window for this lot has closed',
          code: 'LOT_PURCHASE_WINDOW_CLOSED',
        };
      }

      // The auction has already outrun the fixed price — the high bidder
      // committed more than buy-now, so selling at buy-now would undercut
      // them. Let the lot close through the normal path.
      if (Number(lot.high_bid_minor ?? 0) >= buyNowPriceMinor) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'Buy now is no longer available — the current bid already exceeds the buy-now price',
          code: 'BUY_NOW_NOT_AVAILABLE',
        };
      }

      // The lot's seller (immutable snapshot captured at schedule time)
      // can never buy their own lot — same SELLER_RESTRICTED rule the
      // bid path enforces.
      if (lot.seller_id === userId) {
        await client.query('ROLLBACK');
        reply.code(403);
        return {
          ok: false,
          error: 'Seller cannot buy their own lot',
          code: 'SELLER_RESTRICTED',
        };
      }

      // The lot's listing must still be purchasable — the same
      // eligibility set bids enforce ('active' | 'paused').
      if (lot.listing_status !== 'active' && lot.listing_status !== 'paused') {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: "This lot's listing is no longer available for purchase",
          code: 'LISTING_NOT_BIDDABLE',
        };
      }

      // Hammer at the fixed price: mark the lot sold to this buyer. The
      // running high-bid fields reflect the committed price so the
      // session-end sales tally (SUM(high_bid_minor)) stays truthful;
      // high_bid_id stays NULL — there is no bid row behind this sale.
      const soldUpdate = await client.query<LiveLotRow>(
        `UPDATE live_lots
           SET status = 'sold',
               winner_id = $2,
               high_bid_minor = $3,
               high_bidder_id = $2,
               high_bid_id = NULL,
               closed_at = NOW(),
               version = version + 1,
               updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [lotId, userId, buyNowPriceMinor],
      );
      const soldLot = soldUpdate.rows[0];

      await appendLotEvent(client, {
        lotId,
        sessionId,
        eventType: 'lot.closed',
        eventVersion: soldLot.version,
        actorId: userId,
        // Facts, not identity — the buyer is live_lots.winner_id and the
        // order's buyer_id; the log carries neither twice.
        payload: {
          lotId,
          status: 'sold',
          highBidMinor: buyNowPriceMinor,
          closeReason: 'buy_now',
        },
      });
      await appendLotEvent(client, {
        lotId,
        sessionId,
        eventType: 'lot.sold',
        eventVersion: soldLot.version,
        actorId: userId,
        payload: {
          lotId,
          highBidMinor: buyNowPriceMinor,
          trigger: 'buy_now',
        },
      });

      // Shared sold-lot order creation — identical order shape,
      // reservation semantics and pause provenance as the settle path.
      const checkout = await createLiveLotCheckoutOrder(client, {
        lotId,
        sessionId,
        listingId: lot.listing_id,
        buyerId: userId,
        priceMinor: buyNowPriceMinor,
        actorId: userId,
        source: 'live_lot_buy_now',
        calculatePlatformChargeGbp: calculateCommercePlatformChargeGbp,
      });
      if (!checkout.ok) {
        await client.query('ROLLBACK');
        if (checkout.code === 'LISTING_NOT_FOUND') {
          throw createApiError('LISTING_NOT_FOUND', checkout.error);
        }
        reply.code(checkout.httpStatus);
        return { ok: false, error: checkout.error, code: checkout.code };
      }

      // Keep the pinned-lot projection honest while this lot is still on
      // screen: the price viewers see is the committed buy-now price and
      // the buyer is the high bidder. Harmless no-op when the pin has
      // already moved on (listing_id predicate).
      await client.query(
        `UPDATE live_shopping_current_lots
           SET current_price = GREATEST(current_price, $2),
               high_bidder_id = $3,
               updated_at = NOW()
         WHERE session_id = $1 AND listing_id = $4`,
        [sessionId, buyNowPriceMinor / 100, userId, lot.listing_id],
      );

      await client.query('COMMIT');

      // The hammer is the clip boundary — same best-effort stop the
      // close path runs.
      await stopLotClipEgress(db, { lotId });

      const {
        orderId,
        reservationId,
        checkoutExpiresAt,
        quoteVersion,
        quoteHash,
        orderRow,
        lot: settledLot,
        expiredReservationOrderId,
      } = checkout;
      const lotDto = mapLotRow(settledLot);
      const orderDto = mapLotOrderRow(orderRow);

      // Same fan-out vocabulary as the close + settle paths so viewers'
      // lot state, countdown and checkout surface converge on the
      // purchase without a new event type. Shared-topic projection: the
      // buyer's identity is not on the public topic — it rides this
      // response (the entitled read) and the current-lot projection.
      void publishRealtimeEvent({
        topic: liveSessionTopic(sessionId),
        type: 'lot.closed',
        payload: {
          lot: sharedLotProjection(lotDto),
          outcome: 'sold',
          highBidMinor: buyNowPriceMinor,
          reason: 'buy_now',
        },
        seq: true,
        version: 1,
      });
      void publishRealtimeEvent({
        topic: liveSessionTopic(sessionId),
        type: 'lot.sold',
        payload: {
          lot: sharedLotProjection(lotDto),
          highBidMinor: buyNowPriceMinor,
          trigger: 'buy_now',
        },
        seq: true,
        version: 1,
      });
      void publishRealtimeEvent({
        topic: liveSessionTopic(sessionId),
        type: 'lot.settlement_started',
        payload: { lot: sharedLotProjection(lotDto), orderId },
        seq: true,
        version: 1,
      });
      void publishRealtimeEvent({
        topic: liveSessionTopic(sessionId),
        type: 'lot.order_created',
        payload: {
          lot: sharedLotProjection(lotDto),
          order: { ...orderDto, buyerId: undefined, sellerId: undefined },
          reservationId,
          expiresAt: checkoutExpiresAt,
        },
        seq: true,
        version: 1,
      });

      // In-thread commerce card: the buy-now purchase placed an order —
      // plus the cancellation card for a stale reservation this checkout
      // reconciled away.
      await emitOrderCommerceCard({
        orderId,
        stateType: 'order_placed',
        log: request.log,
      });
      if (expiredReservationOrderId) {
        await emitOrderCommerceCard({
          orderId: expiredReservationOrderId,
          stateType: 'order_cancelled',
          log: request.log,
        });
        // Feed row + push for the stale reservation's buyer — same grammar
        // as the settle route above.
        await queueOrderCancelledNotification(db, {
          orderId: expiredReservationOrderId,
          reason: 'checkout_expired',
          source: 'live_lot_buy_now',
        });
      }

      reply.code(201);
      return {
        ok: true,
        idempotent: false,
        lot: lotDto,
        order: orderDto,
        checkout: {
          reservationId,
          // The status the reservation row was just inserted with. Whether it has
          // since lapsed is the database's answer to a later question, so it is
          // not claimed here — the replay read and the lot projection state it.
          reservationStatus: 'active',
          expiresAt: checkoutExpiresAt,
          quoteVersion,
          quoteHash,
        },
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  });
};
