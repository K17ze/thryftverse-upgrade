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

export interface ListingOffer {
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

export interface AcceptedOfferCheckout {
  orderId: string;
  reservationId: string;
  reservationStatus: 'active' | 'converted' | 'expired' | 'cancelled';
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
 * The backend emits Postgres `::text` timestamps ('2026-07-28 12:34:56.789+00')
 * — non-ISO, NaN-producing on Hermes. Normalize to ISO at the boundary so
 * every downstream `Date.parse`/`new Date` is safe. Unparseable values
 * pass through unchanged (renderers already guard with Number.isFinite).
 */
function normalizeOffer(offer: ListingOffer): ListingOffer {
  const iso = (v: string | null) => {
    const d = parseServerDate(v);
    return v == null ? v : (d ? d.toISOString() : v);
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
  };
}

export async function createListingOfferOnApi(
  input: CreateListingOfferInput
): Promise<ListingOffer> {
  const payload = await fetchJson<{ ok: true; offer: ListingOffer }>(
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
  const payload = await fetchJson<{ ok: true; offer: ListingOffer }>(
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
): Promise<ListingOffer[]> {
  const params = new URLSearchParams();
  if (options?.status) params.set('status', options.status);
  if (options?.limit) params.set('limit', String(options.limit));
  const query = params.toString() ? `?${params.toString()}` : '';
  const payload = await fetchJson<{ ok: true; offers: ListingOffer[] }>(
    `/listings/${encodeURIComponent(listingId)}/offers${query}`
  );
  return payload.offers.map(normalizeOffer);
}

export async function fetchMyOffersFromApi(
  options?: { status?: ListingOfferStatus; limit?: number }
): Promise<ListingOffer[]> {
  const params = new URLSearchParams();
  if (options?.status) params.set('status', options.status);
  if (options?.limit) params.set('limit', String(options.limit));
  const query = params.toString() ? `?${params.toString()}` : '';
  const payload = await fetchJson<{ ok: true; offers: ListingOffer[] }>(
    `/users/me/offers${query}`
  );
  return payload.offers.map(normalizeOffer);
}

export async function acceptListingOfferOnApi(offerId: string): Promise<AcceptListingOfferResult> {
  const payload = await fetchJson<{ ok: true } & AcceptListingOfferResult>(
    `/offers/${encodeURIComponent(offerId)}/accept`,
    { method: 'POST' }
  );
  return {
    status: payload.status,
    idempotentReplay: payload.idempotentReplay,
    checkout: payload.checkout,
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
    const payload = await fetchJson<{ ok: true; status: 'acknowledged'; offer: ListingOffer }>(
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
