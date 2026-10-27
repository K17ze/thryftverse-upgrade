import { ApiRequestError, fetchJson, isRecord } from '../lib/apiClient';
import { parseServerDate } from '../utils/dateFormat';

/**
 * Server-authoritative listing offers.
 *
 * The frontend previously sent offers as free-text chat messages with
 * client-computed expiry. These calls move the offer lifecycle to the backend
 * so expiry, accept/decline, and counter chains are authoritative across
 * devices.
 */

export type ListingOfferStatus =
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'expired'
  | 'cancelled'
  | 'countered';

/** `listing_checkout_reservations.status`, exactly as the table declares it
 *  (backend/api/src/db/migrations/067_backend_workflow_closure.sql:11-12). */
export type CheckoutReservationStatus = 'active' | 'converted' | 'expired' | 'cancelled';

/** The checkout hold an accepted offer owns. An offer that never placed an
 *  order owns none, and that is stated as null in all three fields — it is a
 *  different fact from "the hold is live", which is why `reservationExpired`
 *  is null rather than false when there is no hold to answer about. */
export interface CheckoutHoldFacts {
  /** The status the reservation table holds, not a client inference. */
  reservationStatus: CheckoutReservationStatus | null;
  /** When the hold ends, ISO-8601, authored and judged by the database clock. */
  reservationExpiresAt: string | null;
  /** Postgres's answer to "has this hold's deadline passed", computed in the
   *  same statement that read the offer. Null when there is no reservation. */
  reservationExpired: boolean | null;
}

export interface ListingOffer extends CheckoutHoldFacts {
  id: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  offerPriceGbp: number;
  originalPriceGbp: number;
  counterRound: number;
  status: ListingOfferStatus;
  expiresAt: string;
  acceptedAt: string | null;
  declinedAt: string | null;
  expiredAt: string | null;
  cancelledAt: string | null;
  conversationId: string | null;
  parentOfferId: string | null;
  offeredByUserId: string;
  /** The order this offer is bound to once accepted — lets the Offers
   * surface deep-link to OrderDetail. */
  orderId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface CreateListingOfferInput {
  listingId: string;
  offerPriceGbp: number;
  expiryHours?: number;
  conversationId?: string;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
}

/**
 * A page of offers, plus the instant the backend evaluated their liveness at.
 *
 * `serverNow` is not a convenience: every `status` in this page was computed
 * against the database clock at that instant (`expired_now` is projected by the
 * same statement that selected the rows). A countdown anchored to anything else
 * is a second clock deciding what a row means. Null only when the page carried
 * no rows, because then there is nothing to time.
 */
export interface OfferListPage {
  offers: ListingOffer[];
  serverNow: string | null;
}

/**
 * The checkout an accepted offer created.
 *
 * `expiresAt` is ISO-8601 on both accept paths — a fresh acceptance builds it
 * from `readDatabaseNow` plus `config.checkoutReservationTtlSeconds`, and the
 * idempotent replay reads it out of `listing_checkout_reservations` with
 * `TO_CHAR(... AT TIME ZONE 'UTC', ...)`. `reservationStatus` and
 * `expiresAt` are the reservation table's own values, so they agree with what
 * the pay path will enforce and with what the offers list reports on the row.
 * `reservationStatus: 'converted'` means checkout completed: the hold became
 * the order.
 */
export interface AcceptedOfferCheckout {
  orderId: string;
  reservationId: string;
  reservationStatus: CheckoutReservationStatus;
  expiresAt: string | null;
  subtotalGbp?: number;
  platformChargeGbp?: number;
  totalGbp?: number;
}

export interface AcceptListingOfferResult {
  status: 'accepted';
  idempotentReplay: boolean;
  checkout: AcceptedOfferCheckout;
}

/**
 * A payload from an offer route. Only the two offers list reads join the
 * checkout reservation, so the hold fields are absent on every other offer
 * response; they are optional here precisely because the server does not send
 * them there, and `normalizeOffer` turns "absent" into null rather than a
 * guess.
 */
export type WireListingOffer = Omit<ListingOffer, keyof CheckoutHoldFacts> &
  Partial<CheckoutHoldFacts>;

/**
 * The status of a checkout hold, accepted only as one of the values the table
 * itself permits (`listing_checkout_reservations.status`, migration
 * 067_backend_workflow_closure.sql:11-12). Exported because it is the same fact
 * for any hold this app renders: the live-lot checkout hands the identical three
 * fields to the livestream surface, and one guard is the honest way to read them.
 */
export function checkoutReservationStatus(value: unknown): CheckoutReservationStatus | null {
  return value === 'active' || value === 'converted' || value === 'expired' || value === 'cancelled'
    ? value
    : null;
}

/**
 * Timestamp normalizer for the offer boundary.
 *
 * The offer routes now hand back ISO-8601 (`TO_CHAR(... AT TIME ZONE 'UTC',
 * 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')` in the SQL, `toIsoUtc` for anything a
 * statement returns as text), so this is defence in depth rather than the fix:
 * a Postgres `::text` value ('2026-07-28 12:34:56.789+00') parsed on Hermes is
 * NaN, and one bad field would silently freeze a countdown. Unparseable values
 * pass through unchanged (renderers guard with Number.isFinite).
 */
function normalizeOffer(offer: WireListingOffer): ListingOffer {
  const iso = (v: string | null | undefined) => {
    const d = parseServerDate(v ?? null);
    return v == null ? null : (d ? d.toISOString() : v);
  };
  return {
    ...offer,
    expiresAt: iso(offer.expiresAt)!,
    acceptedAt: iso(offer.acceptedAt),
    declinedAt: iso(offer.declinedAt),
    expiredAt: iso(offer.expiredAt),
    cancelledAt: iso(offer.cancelledAt),
    createdAt: iso(offer.createdAt)!,
    updatedAt: iso(offer.updatedAt)!,
    // An unknown status string is not a hold either: rendering nothing is the
    // honest answer, and `resolveHoldLiveness` treats null as "no answer".
    reservationStatus: checkoutReservationStatus(offer.reservationStatus),
    reservationExpiresAt: iso(offer.reservationExpiresAt),
    reservationExpired: typeof offer.reservationExpired === 'boolean' ? offer.reservationExpired : null,
  };
}

export async function createListingOfferOnApi(
  input: CreateListingOfferInput
): Promise<ListingOffer> {
  const payload = await fetchJson<{ ok: true; offer: WireListingOffer }>(
    `/listings/${encodeURIComponent(input.listingId)}/offers`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        listingId: input.listingId,
        offerPriceGbp: input.offerPriceGbp,
        expiryHours: input.expiryHours ?? 48,
        conversationId: input.conversationId,
        idempotencyKey: input.idempotencyKey,
        metadata: input.metadata ?? {},
      }),
    }
  );
  return normalizeOffer(payload.offer);
}

export async function counterListingOfferOnApi(
  parentOfferId: string,
  input: {
    offerPriceGbp: number;
    expiryHours?: number;
    conversationId?: string;
    idempotencyKey: string;
  }
): Promise<ListingOffer> {
  const payload = await fetchJson<{ ok: true; offer: WireListingOffer }>(
    `/offers/${encodeURIComponent(parentOfferId)}/counter`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        offerPriceGbp: input.offerPriceGbp,
        expiryHours: input.expiryHours ?? 48,
        conversationId: input.conversationId,
        idempotencyKey: input.idempotencyKey,
      }),
    }
  );
  return normalizeOffer(payload.offer);
}

// ── Offer floor (seller-declared minimum) ───────────────────────────
//
// A listing may carry `minOfferPct` — a percentage of the current list
// price below which POST /listings/:id/offers rejects with 422
// OFFER_BELOW_FLOOR. The quote endpoint is the advisory pre-submit check
// the composer debounces against; the floor itself is always
// server-computed (migration 362).

export interface OfferQuote {
  /** Whether an offer at this amount would be accepted into review. */
  accepted: boolean;
  /** 'below_floor' | 'listing_unavailable' | undefined on acceptance. */
  reason?: string;
  /** The computed floor in GBP — emitted whenever the listing has one. */
  floorPriceGbp?: number;
  /** True when the honest next step is messaging the seller. */
  messageSeller?: boolean;
}

export async function fetchOfferQuote(
  listingId: string,
  amountGbp: number,
): Promise<OfferQuote> {
  const params = new URLSearchParams({ amount: String(amountGbp) });
  const payload = await fetchJson<{ ok: boolean } & OfferQuote>(
    `/listings/${encodeURIComponent(listingId)}/offer-quote?${params.toString()}`
  );
  return {
    accepted: payload.accepted === true,
    reason: typeof payload.reason === 'string' ? payload.reason : undefined,
    floorPriceGbp:
      typeof payload.floorPriceGbp === 'number' && Number.isFinite(payload.floorPriceGbp)
        ? payload.floorPriceGbp
        : undefined,
    messageSeller: payload.messageSeller === true,
  };
}

/**
 * Extracts the OFFER_BELOW_FLOOR payload from a rejected offer submit.
 * The 422 body carries the server-computed floor so the composer can show
 * the real minimum even when the seller changed it between the last quote
 * and the submit. Returns null for any other failure.
 */
export function offerBelowFloorFromError(
  error: unknown,
): { floorPriceGbp: number | null } | null {
  if (!(error instanceof ApiRequestError) || error.status !== 422) return null;
  const details = error.details;
  if (!isRecord(details) || details.code !== 'OFFER_BELOW_FLOOR') return null;
  return {
    floorPriceGbp:
      typeof details.floorPriceGbp === 'number' && Number.isFinite(details.floorPriceGbp)
        ? details.floorPriceGbp
        : null,
  };
}

/**
 * Extracts the SELLER_AWAY payload from a rejected offer submit.
 *
 * Holiday mode is a hard pause: POST /listings/:id/offers and POST /offers/:id/counter both
 * answer 409 with `code: 'SELLER_AWAY'` when the party who would have to answer the offer is
 * away, and both carry the seller's published return instant and their own away message
 * alongside it (backend/api/src/routes/listingOffers.ts:457-467 and :781-793).
 * `lib/sellerAway.ts` owns the effective-away definition, so a declared return date that has
 * already passed ends the pause at read time and never reaches here.
 *
 * Before this, the only thing the offer composer could say about a refusal it understood was
 * its generic "Couldn't send your offer. Try again." — an invitation to retry something that
 * will be refused again, with no reason given. Returns null for any other failure.
 */
/** What any source in this app knows about a party being away: the published return
 *  instant if there is one, and the away message the party wrote if they wrote one. Both are
 *  server-stated (GET /sellers/:id and the 409 SELLER_AWAY body); nothing here is inferred. */
export interface SellerPauseFacts {
  awayUntil: string | null;
  awayMessage: string | null;
}

export function sellerAwayFromError(
  error: unknown,
): SellerPauseFacts | null {
  if (!(error instanceof ApiRequestError) || error.status !== 409) return null;
  const details = error.details;
  if (!isRecord(details) || details.code !== 'SELLER_AWAY') return null;
  return {
    awayUntil: typeof details.sellerAwayUntil === 'string' ? details.sellerAwayUntil : null,
    awayMessage: typeof details.awayMessage === 'string' && details.awayMessage.trim()
      ? details.awayMessage.trim()
      : null,
  };
}

export async function fetchListingOffersFromApi(
  listingId: string,
  options?: { status?: ListingOfferStatus; limit?: number }
): Promise<OfferListPage> {
  const params = new URLSearchParams();
  if (options?.status) params.set('status', options.status);
  if (options?.limit) params.set('limit', String(options.limit));
  const query = params.toString() ? `?${params.toString()}` : '';
  const payload = await fetchJson<{ ok: true; offers: WireListingOffer[]; serverNow?: string | null }>(
    `/listings/${encodeURIComponent(listingId)}/offers${query}`
  );
  return {
    offers: payload.offers.map(normalizeOffer),
    serverNow: readServerNow(payload.serverNow),
  };
}

export async function fetchMyOffersFromApi(
  options?: { status?: ListingOfferStatus; limit?: number }
): Promise<OfferListPage> {
  const params = new URLSearchParams();
  if (options?.status) params.set('status', options.status);
  if (options?.limit) params.set('limit', String(options.limit));
  const query = params.toString() ? `?${params.toString()}` : '';
  const payload = await fetchJson<{ ok: true; offers: WireListingOffer[]; serverNow?: string | null }>(
    `/users/me/offers${query}`
  );
  return {
    offers: payload.offers.map(normalizeOffer),
    serverNow: readServerNow(payload.serverNow),
  };
}

/** Only a stamp that is actually a timestamp is usable as a clock anchor. */
function readServerNow(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return parseServerDate(value) ? value : null;
}

/**
 * The hold deadline on a checkout response, held to the same ISO rule as every
 * other timestamp crossing this boundary. A value that is not a timestamp is
 * reported as absent rather than passed through, because a renderer that parses
 * it would get NaN and show no deadline at all. Exported for the same reason as
 * `checkoutReservationStatus`: the live-lot purchase response states this field,
 * and a deadline read differently in two services is two deadlines.
 */
export function readHoldDeadline(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const parsed = parseServerDate(value);
  return parsed ? parsed.toISOString() : null;
}

export async function acceptListingOfferOnApi(offerId: string): Promise<AcceptListingOfferResult> {
  const payload = await fetchJson<{ ok: true } & AcceptListingOfferResult>(
    `/offers/${encodeURIComponent(offerId)}/accept`,
    { method: 'POST' }
  );
  return {
    status: payload.status,
    idempotentReplay: payload.idempotentReplay,
    checkout: {
      ...payload.checkout,
      expiresAt: readHoldDeadline(payload.checkout?.expiresAt),
    },
  };
}

export async function declineListingOfferOnApi(offerId: string): Promise<{ status: string }> {
  const payload = await fetchJson<{ ok: true; status: string }>(
    `/offers/${encodeURIComponent(offerId)}/decline`,
    { method: 'POST' }
  );
  return { status: payload.status };
}

// ── Unknown-outcome reconciliation ──────────────────────────────────
//
// When a POST /listings/:id/offers response is lost (network timeout),
// the client cannot tell whether the offer was created. This lookup
// resolves the ambiguity by querying the backend by idempotency key.
//
// Returns one of three states:
//   - 'acknowledged': the offer exists, body contains the offer
//   - 'processing': the server returned a transient error (retry)
//   - 'safe_to_retry': no offer with this key exists (may resubmit)

import type { LookupResult } from '../hooks/useUnknownOutcomeReconciliation';

export async function lookupOfferByIdempotencyKey(
  idempotencyKey: string,
): Promise<LookupResult<ListingOffer>> {
  try {
    const payload = await fetchJson<{ ok: true; status: 'acknowledged'; offer: WireListingOffer }>(
      `/users/me/offers/lookup-by-key/${encodeURIComponent(idempotencyKey)}`,
    );
    return { status: 'acknowledged', value: normalizeOffer(payload.offer) };
  } catch (error: unknown) {
    const status = (error as { status?: number }).status;
    if (status === 404) {
      return { status: 'safe_to_retry' };
    }
    // Network error or 5xx — the server may be transiently unavailable.
    // Treat as 'processing' so the caller polls again rather than retrying.
    return { status: 'processing' };
  }
}

export async function cancelListingOfferOnApi(offerId: string): Promise<{ status: string }> {
  const payload = await fetchJson<{ ok: true; status: string }>(
    `/offers/${encodeURIComponent(offerId)}/cancel`,
    { method: 'POST' }
  );
  return { status: payload.status };
}

// ── Offer to likers (seller-authored fan-out) ───────────────────────
//
// POST /listings/:id/offers-to-likers creates one pending offer per
// wishlist liker, authored by the seller. The batch is idempotent on
// `idempotencyKey` — a retried submit reports the prior fan-out instead
// of double-sending.

export interface SendOfferToLikersInput {
  listingId: string;
  /** Target price in GBP. The server also accepts discountPercent alone. */
  offerPriceGbp: number;
  discountPercent?: number;
  expiryHours?: number;
  includeFreeShipping?: boolean;
  message?: string;
  maxRecipients?: number;
  idempotencyKey: string;
}

export interface OfferToLikersResult {
  batchKey: string;
  /** Total wishlist likers on the listing (excluding the seller). */
  likerCount: number;
  /** Offers actually created in this batch. */
  created: number;
  /** Likers not offered — already negotiating, or beyond the batch cap. */
  skipped: number;
  idempotent: boolean;
}

export async function sendOfferToLikersOnApi(
  input: SendOfferToLikersInput
): Promise<OfferToLikersResult> {
  const payload = await fetchJson<{ ok: true } & OfferToLikersResult>(
    `/listings/${encodeURIComponent(input.listingId)}/offers-to-likers`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        offerPriceGbp: input.offerPriceGbp,
        discountPercent: input.discountPercent,
        expiryHours: input.expiryHours ?? 48,
        includeFreeShipping: input.includeFreeShipping ?? false,
        message: input.message,
        maxRecipients: input.maxRecipients,
        idempotencyKey: input.idempotencyKey,
      }),
    }
  );
  return {
    batchKey: payload.batchKey,
    likerCount: payload.likerCount,
    created: payload.created,
    skipped: payload.skipped,
    idempotent: payload.idempotent ?? false,
  };
}
