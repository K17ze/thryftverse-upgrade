import { ApiRequestError, fetchJson, isRecord } from '../lib/apiClient';
import type { AccountScope } from '../lib/accountScope';
import { parseServerDate } from '../utils/dateFormat';
import type {
  AcceptedOfferCheckout,
  AcceptListingOfferResult,
  CheckoutHoldFacts,
  CheckoutReservationStatus,
  CreateListingOfferInput,
  ListingOffer,
  ListingOfferStatus,
  OfferListPage,
  OfferListStatusFilter,
  OfferQuote,
  OfferToLikersResult,
  SellerPauseFacts,
  SendOfferToLikersInput,
  WireListingOffer,
} from '../../../packages/contracts/offers';

// The offer wire contract lives in packages/contracts/offers — re-exported
// here so existing imports keep working while the canonical types are the
// single source of truth (backend mapRow in routes/listingOffers.ts).
export type {
  AcceptedOfferCheckout,
  AcceptListingOfferResult,
  CheckoutHoldFacts,
  CheckoutReservationStatus,
  CreateListingOfferInput,
  ListingOffer,
  ListingOfferStatus,
  OfferListPage,
  OfferListStatusFilter,
  OfferQuote,
  OfferToLikersResult,
  SellerPauseFacts,
  SendOfferToLikersInput,
  WireListingOffer,
};

/**
 * Server-authoritative listing offers.
 *
 * The frontend previously sent offers as free-text chat messages with
 * client-computed expiry. These calls move the offer lifecycle to the backend
 * so expiry, accept/decline, and counter chains are authoritative across
 * devices.
 */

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
  input: CreateListingOfferInput,
  scope?: AccountScope,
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
        // The optional note travels as a top-level field; the route folds it
        // into `metadata.offerMessage` (listingOffers.ts create). An empty or
        // whitespace-only note is not sent at all — the server's
        // `z.string().trim().min(1)` would otherwise reject the empty string.
        ...(input.message && input.message.trim() ? { message: input.message.trim() } : {}),
        // Seller-authored targeting: present only when the caller is the
        // listing's seller composing a private offer to one conversation
        // participant. The server gates membership, ownership and the
        // one-pending-per-buyer rule; buyers never send this field.
        ...(input.targetUserId ? { targetUserId: input.targetUserId } : {}),
      }),
    },
    { immediateWrite: true, accountScope: scope },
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
    /** The optional note the author writes alongside this counter. */
    message?: string;
  },
  scope?: AccountScope,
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
        // Same rule as create: only a non-empty trimmed note is sent.
        ...(input.message && input.message.trim() ? { message: input.message.trim() } : {}),
      }),
    },
    { immediateWrite: true, accountScope: scope },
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
  options?: { status?: OfferListStatusFilter; limit?: number; cursor?: string }
): Promise<OfferListPage> {
  const params = new URLSearchParams();
  if (options?.status) params.set('status', options.status);
  if (options?.limit) params.set('limit', String(options.limit));
  if (options?.cursor) params.set('cursor', options.cursor);
  const query = params.toString() ? `?${params.toString()}` : '';
  const payload = await fetchJson<{
    ok: true;
    offers: WireListingOffer[];
    serverNow?: string | null;
    hasMore?: boolean;
    nextCursor?: string | null;
  }>(`/users/me/offers${query}`);
  return {
    offers: payload.offers.map(normalizeOffer),
    serverNow: readServerNow(payload.serverNow),
    // The paging read answers both; an older server (or a mock) that omits
    // them means "no more pages" — never an invented cursor.
    hasMore: payload.hasMore === true,
    nextCursor: typeof payload.nextCursor === 'string' ? payload.nextCursor : null,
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

// ── Lifecycle mutations: orchestrated, never generically queued ─────
//
// accept/decline/cancel are money-surface mutations whose outcome
// resolution the client owns: on an unknown outcome the calling surface
// reconciles against the server's own record — an idempotent accept replay
// (the route returns `idempotentReplay` with the bound checkout payload, so
// convergence names the SAME order), or an offer-row re-fetch for
// decline/cancel (useConversationCommerce / OffersScreen). They must never
// enter the generic FIFO offline queue: a blind replay could commit the
// accept minutes later — after the surface already resolved the attempt and
// told the user the action failed — which is the exact hazard the
// orchestrated bids/buy-now paths are excluded from in `apiClient`.
// `immediateWrite` is that exclusion (the same policy offer creation above
// already uses): offline-before-send throws an honest "not sent", a
// mid-flight drop throws an unknown-outcome error, and neither is queued.
// Server behaviour is unchanged — this is a client transport policy.

export async function acceptListingOfferOnApi(offerId: string): Promise<AcceptListingOfferResult> {
  const payload = await fetchJson<{ ok: true } & AcceptListingOfferResult>(
    `/offers/${encodeURIComponent(offerId)}/accept`,
    { method: 'POST' },
    { immediateWrite: true },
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

/**
 * The optional decline reason — mirrors the backend `DECLINE_REASONS` enum
 * (listingOffers.ts). A small fixed set, never free text: it maps 1:1 to
 * localised copy and is stored on the offer's `metadata.declineReason`,
 * which every offer read already projects. Optional — declining without a
 * reason always stays valid.
 */
export type DeclineReason = 'too_low' | 'not_now' | 'sold_elsewhere' | 'other';

export async function declineListingOfferOnApi(
  offerId: string,
  reason?: DeclineReason,
): Promise<{ status: string }> {
  const payload = await fetchJson<{ ok: true; status: string }>(
    `/offers/${encodeURIComponent(offerId)}/decline`,
    {
      method: 'POST',
      // The reason rides only when one is chosen — the no-reason decline is
      // the original bodyless POST, byte-identical to the prior contract.
      ...(reason
        ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) }
        : {}),
    },
    { immediateWrite: true },
  );
  return { status: payload.status };
}

// ── Unknown-outcome reconciliation ──────────────────────────────────
//
// When an offer creation (buyer offer, seller private offer, counter)
// response is lost (network timeout), the client cannot tell whether the
// offer was created. This lookup resolves the ambiguity by querying the
// backend by idempotency key.
//
// The keyed row IS the offer: it commits inside the create/counter
// transaction, behind the listing (or parent-offer) FOR UPDATE lock a
// concurrent writer can hold past the client's timeout — so a missing row
// never proves the offer absent. Returns one of two states (the repaired
// grammar the bid / Buy Now lookups carry):
//   - 'acknowledged': a visible offer row exists; body contains the offer
//   - 'processing': no committed offer is visible yet (the original POST
//     may still be committing), or the lookup transiently failed. The
//     caller must keep its idempotency key — a resend under the SAME key
//     is deduped server-side, but clearing the key on absence would let an
//     edited retry mint a second offer beside a still-committing one.

import type { LookupResult } from '../hooks/useUnknownOutcomeReconciliation';

export async function lookupOfferByIdempotencyKey(
  idempotencyKey: string,
  scope?: AccountScope,
): Promise<LookupResult<ListingOffer>> {
  try {
    const payload = await fetchJson<{ ok: true; status: 'acknowledged'; offer: WireListingOffer }>(
      `/users/me/offers/lookup-by-key/${encodeURIComponent(idempotencyKey)}`,
      undefined,
      { accountScope: scope, skipDedup: true },
    );
    // Acknowledge only a VISIBLE offer. The repaired backend answers
    // 200 {status:'processing'} for an invisible one; an older backend
    // answers 404. Neither is proof the offer is absent.
    if (payload.status === 'acknowledged' && payload.offer) {
      return { status: 'acknowledged', value: normalizeOffer(payload.offer) };
    }
    return { status: 'processing' };
  } catch {
    // A 404 can race the create transaction's uncommitted row (it commits
    // behind the listing FOR UPDATE lock that can outlive the client's
    // timeout). Absence is never proof, so every failure — 404 included —
    // keeps the caller polling with its key. Never 'safe_to_retry'.
    return { status: 'processing' };
  }
}

export async function cancelListingOfferOnApi(offerId: string): Promise<{ status: string }> {
  const payload = await fetchJson<{ ok: true; status: string }>(
    `/offers/${encodeURIComponent(offerId)}/cancel`,
    { method: 'POST' },
    // Orchestrated money mutation — never generically queued (see the note
    // above acceptListingOfferOnApi).
    { immediateWrite: true },
  );
  return { status: payload.status };
}

// ── Offer to likers (seller-authored fan-out) ───────────────────────
//
// POST /listings/:id/offers-to-likers creates one pending offer per
// wishlist liker, authored by the seller. The batch is idempotent on
// `idempotencyKey` — a retried submit reports the prior fan-out instead
// of double-sending.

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
