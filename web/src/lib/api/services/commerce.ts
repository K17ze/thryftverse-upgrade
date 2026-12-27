/**
 * Web commerce service — mirrors frontend/src/services/commerceApi.ts and
 * listingOffersApi.ts. Orders, order actions, offers, wallet snapshot,
 * saved addresses and payment methods.
 */

import { ApiRequestError, fetchJson, getAuthSession, isRecord } from '../http';
import {
  mapCommerceUserOrder,
  mapToBaseOrder,
  type CommerceUserOrderApi,
} from '../mappers';
import type {
  CommerceOrder,
  DispatchExtension,
  Order,
  OrderAuthentication,
  OrderAuthenticationStatus,
  OrderSaleReceipt,
  OrderTrackingEvent,
  ReturnCase,
  ReturnRemedy,
} from '@/lib/contracts/domain';
import type {
  CheckoutVerification,
  OrderVerificationRecord,
  VerificationBuyerDecision,
  VerificationCheckState,
  VerificationMethod,
  VerificationPath,
  VerificationRecordStatus,
  VerificationVerdict,
} from '@/lib/contracts/verification';
import type { ParcelRecommendation } from '@/lib/parcel/recommendation';
import type { SellerPolicySnapshot } from './storefront';
import type {
  ListingOffer as CanonicalListingOffer,
  ListingOfferStatus,
  OfferQuote as CanonicalOfferQuote,
} from '../../../../../packages/contracts/offers';
import type {
  OrderAuthentication as CanonicalOrderAuthentication,
  OrderLedgerEntry,
} from '../../../../../packages/contracts/orders';

/** Live-API offer row — derived from the canonical `ListingOffer` in
 *  packages/contracts/offers (backend routes/listingOffers.ts mapRow).
 *  Web reads a tolerant projection: every field the mapper cannot prove
 *  stays optional, while the display floor (id/listingId/status/createdAt)
 *  stays required. This is a thin extension of the contract — never a fork. */
export type ListingOffer = Partial<
  Omit<
    CanonicalListingOffer,
    | 'id'
    | 'listingId'
    | 'buyerId'
    | 'sellerId'
    | 'offerPriceGbp'
    | 'counterRound'
    | 'status'
    | 'offeredByUserId'
    | 'createdAt'
  >
> &
  Pick<
    CanonicalListingOffer,
    | 'id'
    | 'listingId'
    | 'buyerId'
    | 'sellerId'
    | 'offerPriceGbp'
    | 'counterRound'
    | 'status'
    | 'offeredByUserId'
    | 'createdAt'
  >;

export type { ListingOfferStatus };

/** Live wallet snapshot from /wallets/:id/snapshot. */
export interface WalletAccount {
  userId: string;
  balanceGbp: number;
  availableGbp: number;
  pendingGbp: number;
  currentPendingWithdrawalGbp: number;
  cumulativeWithdrawnGbp: number;
  currency: string;
}

interface OrderListResponse {
  ok: boolean;
  items: CommerceUserOrderApi[];
  nextCursor: string | null;
  needsActionCount?: number;
}

export interface OrderPage {
  items: CommerceOrder[];
  baseOrders: Order[];
  /** Raw wire rows — fulfilment/list projections need fields the mapped
   *  contracts drop (listingTitle, listingImageUrl, buyerUsername). */
  raw: CommerceUserOrderApi[];
  nextCursor: string | null;
  needsActionCount: number;
}

/** Resolve the authed user id for self-scoped `/users/:id/*` routes. The id
 *  lands on the persisted session at login/signup/`fetchMe`. */
async function selfUserId(): Promise<string> {
  const session = await getAuthSession();
  if (!session?.userId) throw new Error('No authenticated user');
  return session.userId;
}

export async function fetchOrders(
  params: {
    role?: 'buyer' | 'seller' | 'all';
    status?: string;
    classification?: string;
    query?: string;
    year?: number;
    cursor?: string;
    limit?: number;
  } = {},
  signal?: AbortSignal,
): Promise<OrderPage> {
  const userId = await selfUserId();
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    usp.set(k, String(v));
  }
  if (!usp.has('limit')) usp.set('limit', '20');
  const qs = usp.toString() ? `?${usp.toString()}` : '';
  const payload = await fetchJson<OrderListResponse>(
    `/users/${encodeURIComponent(userId)}/orders${qs}`,
    undefined,
    { signal },
  );
  const items = payload.items ?? [];
  return {
    items: items.map(mapCommerceUserOrder),
    baseOrders: items.map(mapToBaseOrder),
    raw: items,
    nextCursor: payload.nextCursor ?? null,
    needsActionCount: payload.needsActionCount ?? 0,
  };
}

export async function fetchOrderById(
  id: string,
  signal?: AbortSignal,
): Promise<CommerceOrder | null> {
  try {
    const payload = await fetchJson<{ ok: boolean; order?: CommerceUserOrderApi }>(
      `/orders/${encodeURIComponent(id)}`,
      undefined,
      { signal },
    );
    if (!payload.ok || !payload.order) return null;
    return mapCommerceUserOrder(payload.order);
  } catch (error) {
    // 404 is a verdict, not a failure — the detail surfaces render their
    // not-found state on null; every other error propagates to retry.
    if (error instanceof ApiRequestError && error.status === 404) return null;
    throw error;
  }
}

/**
 * GET /orders/:orderId/ledger — the order's posted money-movement legs
 * (payment charge, escrow release, refunds and their reversals; the route
 * admits source_type 'refund' legs keyed by the same order). Mirrors the
 * native commerceApi getOrderLedger: resolves `null` for a non-party read
 * (403/404 — an absence verdict, so the Money movement section stays hidden
 * instead of inventing movements); `items: []` is the honest empty
 * projection (the ledger tables may be absent, or nothing has posted yet),
 * never a fabricated zero. Other errors propagate to the caller.
 */
export async function fetchOrderLedger(
  orderId: string,
  signal?: AbortSignal,
): Promise<OrderLedgerEntry[] | null> {
  try {
    const payload = await fetchJson<{ ok: boolean; items?: OrderLedgerEntry[] }>(
      `/orders/${encodeURIComponent(orderId)}/ledger`,
      undefined,
      { signal },
    );
    if (!payload.ok) return null;
    return payload.items ?? [];
  } catch (error) {
    if (error instanceof ApiRequestError && (error.status === 403 || error.status === 404)) {
      return null;
    }
    throw error;
  }
}

/** POST /orders — mirrors mobile createOrder. The server derives charges
 *  from the locked listing price; the client sends the ids it owns. */
export async function createOrder(input: {
  listingId: string;
  buyerId: string;
  idempotencyKey: string;
  addressId?: number;
  paymentMethodId?: number;
  shippingQuoteId?: string;
  /** 'oneze_internal' pays the order from the buyer's 1ZE wallet instead of
   *  a card — the intent settles synchronously against the pocket. */
  paymentGatewayId?: string;
  /** Buyer-requested item verification — a request flag on the order, no
   *  fee (the backend exposes no verification price). */
  verificationRequested?: boolean;
}): Promise<{ orderId: string }> {
  const res = await fetchJson<{
    ok: boolean;
    orderId?: string;
    order?: { id?: string };
    id?: string;
  }>('/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const orderId = res.orderId ?? res.order?.id ?? res.id;
  if (!orderId) throw new Error('Order not created');
  return { orderId };
}

// ── Shipping quotes (commerceApi.ts getShippingQuote) ────────────────────────
//
// POST /shipping/quote returns persisted quotes whose quoteIds the order
// route accepts. The delivery selector only offers what this endpoint
// returns — never a client-authored price.

export interface ShippingQuoteItem {
  /** Same snapshot persisted with this quote and carried into its order
   *  (commerceApi.ts ShippingQuoteItem). */
  sellerPolicySnapshot?: SellerPolicySnapshot | null;
  quoteId: string | null;
  quoteHash: string | null;
  expiresAt: string | null;
  carrierId: string;
  label: string;
  priceFromGbp: number;
  etaMinDays: number;
  etaMaxDays: number;
  tracking: boolean;
  live: boolean;
  source: 'live' | 'fallback';
}

export interface ShippingQuoteResponse {
  ok: boolean;
  source: 'live' | 'fallback' | 'unavailable';
  recommendedQuote: ShippingQuoteItem | null;
  quotes: ShippingQuoteItem[];
  /**
   * O3: the server-published verification rule for this quote's declared
   *  value — {requested, autoIncluded, thresholdGbp, slaBusinessDays}.
   *  The checkout renders the "Included" state only off this block; absent
   *  on pre-migration backends, and the client never re-derives the rule.
   */
  verification?: CheckoutVerification | null;
}

export async function fetchShippingQuote(input: {
  buyerId: string;
  listingId?: string;
  sellerId?: string;
  addressId?: number;
  destinationPostcode?: string;
  declaredValueGbp?: number;
}): Promise<ShippingQuoteResponse> {
  return fetchJson<ShippingQuoteResponse>('/shipping/quote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

// ── Payment intents (commerceApi.ts parity) ─────────────────────────────────
// Order creation alone never means paid — the order sits in 'created' until
// a payment intent settles. The web has no card-confirmation rail (Stripe
// PaymentSheet is the native surface), so callers must read the real intent
// status: 'succeeded' is the only success; anything else stays pending and
// is surfaced honestly, never as a completed payment.

export interface CommercePaymentIntent {
  id: string;
  status: string;
  clientSecret?: string | null;
  nextActionUrl?: string | null;
  failureCode?: string | null;
  failureMessage?: string | null;
}

/** POST /payments/intents — idempotent per order; the server may return an
 *  existing bound intent, so the status is the truth, not the shape. */
export async function createCommercePaymentIntent(input: {
  orderId: string;
  idempotencyKey: string;
  /** Buyer-reviewed GBP total. The server rejects repricing before charging. */
  expectedTotalGbp?: number;
  /** Payment gateway — 'oneze_internal' settles the intent synchronously
   *  from the buyer's 1ZE pocket (mirrors mobile createOnezeCheckoutIntent);
   *  absent means the default card gateway. */
  gatewayId?: string;
}): Promise<CommercePaymentIntent> {
  const payload = await fetchJson<{ ok: boolean; intent: CommercePaymentIntent }>(
    '/payments/intents',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channel: 'commerce',
        orderId: input.orderId,
        idempotencyKey: input.idempotencyKey,
        ...(input.expectedTotalGbp !== undefined ? { expectedTotalGbp: input.expectedTotalGbp } : {}),
        ...(input.gatewayId ? { gatewayId: input.gatewayId } : {}),
      }),
    },
  );
  return payload.intent;
}

/** GET /payments/intents/:id — settlement polling / recovery read. */
export async function getPaymentIntentStatus(
  intentId: string,
): Promise<CommercePaymentIntent> {
  const payload = await fetchJson<{ ok: boolean; intent: CommercePaymentIntent }>(
    `/payments/intents/${encodeURIComponent(intentId)}`,
  );
  return payload.intent;
}

async function postOrderAction(orderId: string, action: string, body?: unknown): Promise<void> {
  await fetchJson(`/orders/${encodeURIComponent(orderId)}/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export function cancelOrder(orderId: string) {
  return postOrderAction(orderId, 'cancel');
}

export interface OrderCheckoutConfirmation {
  addressId: number;
  paymentMethodId: number | null;
  shippingCarrierId: string;
  shippingQuoteId: string;
  verificationRequested: boolean;
  subtotalGbp: number;
  /** W26-B: the server-applied bundle discount — subtotalGbp is already
   *  net of it; listSubtotalGbp is the gross listing price. */
  bundleDiscountGbp: number;
  bundleDiscountPct: number;
  listSubtotalGbp: number;
  platformChargeGbp: number;
  postageFeeGbp: number;
  /** W30-A: the postage classification + frozen group breakdown the
   *  re-bind priced — render "Combined postage"/seller-covered lines
   *  from these, never a client guess. */
  postageModel?: 'per_item' | 'seller_covered' | 'combined_payer' | 'combined_member';
  postage?: {
    model: 'per_item' | 'seller_covered' | 'combined_payer' | 'combined_member';
    shippingPayer: 'buyer' | 'seller' | null;
    itemPostageGbp: number;
    groupListingIds?: string[];
    groupPostageGbp?: number;
    payerListingId?: string | null;
  } | null;
  totalGbp: number;
  quoteVersion: string;
  quoteHash: string;
  /** O3: the server-owned verification rule applied to this order —
   *  autoIncluded is the server's threshold verdict, not a client guess. */
  verification?: CheckoutVerification | null;
}

/**
 * PATCH /orders/:orderId/checkout — order-bound checkout re-bind, the web
 * port of native completeOrderCheckout. Re-attaches the buyer's current
 * address, payment method and shipping quote to a 'created' order; the
 * server re-prices every charge line and returns the authoritative
 * breakdown. Re-binding releases a parked payment intent, so it 409s
 * (ORDER_PAYMENT_IN_PROGRESS) while a provider-side attempt is genuinely
 * in flight and 410s (CHECKOUT_RESERVATION_EXPIRED) once the hold lapses.
 */
export async function completeOrderCheckout(
  orderId: string,
  input: {
    addressId: number;
    paymentMethodId?: number;
    shippingQuoteId: string;
    shippingCarrierId: string;
    /** Item verification add-on flag; omitted preserves the stored value. */
    verificationRequested?: boolean;
  },
): Promise<{
  orderId: string;
  checkout: OrderCheckoutConfirmation;
  /** O3: the server's verification verdict for this re-bind (top-level on
   *  the response, alongside `checkout`) — {requested, autoIncluded,
   *  thresholdGbp, path, recordId}. The auto-include decision and the
   *  produced record id are read here, never re-derived on the client. */
  verification: CheckoutVerification | null;
}> {
  const payload = await fetchJson<{
    ok: true;
    orderId: string;
    checkout: OrderCheckoutConfirmation;
    verification?: CheckoutVerification | null;
  }>(`/orders/${encodeURIComponent(orderId)}/checkout`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return {
    orderId: payload.orderId,
    checkout: payload.checkout,
    verification: payload.verification ?? null,
  };
}
export function shipOrder(orderId: string, input: { trackingNumber?: string; shippingProvider?: string }) {
  return postOrderAction(orderId, 'ship', input);
}
export function confirmDelivery(orderId: string) {
  return postOrderAction(orderId, 'deliver');
}

export interface HandoffAssertionResult {
  orderId: string;
  /** Server-stamped instant the seller's claim was recorded. */
  handoffClaimedAt: string;
  /** The route never mutates orders.status — echoes the current value. */
  status: string;
}

/**
 * POST /orders/:id/fulfilment/handoff-assertion — the seller's drop-off
 * claim. Seller-only while the order is 'paid'; persists an
 * `handoff_asserted` parcel event (idempotent on
 * `handoff_asserted:{orderId}`) and returns the UNCHANGED status — a
 * seller claim is evidence for the waiting-for-scan UI, never carrier
 * proof, so callers must not report the order as shipped off this write.
 */
export async function assertOrderHandoff(
  orderId: string,
  input: {
    trackingNumber?: string;
    shippingProvider?: string;
    labelUrl?: string;
  } = {},
): Promise<HandoffAssertionResult> {
  const payload = await fetchJson<{
    ok: boolean;
    orderId?: string;
    handoffClaimedAt?: string;
    status?: string;
    error?: string;
  }>(`/orders/${encodeURIComponent(orderId)}/fulfilment/handoff-assertion`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!payload.ok) {
    throw new ApiRequestError(payload.error ?? 'Handoff could not be recorded', undefined, payload);
  }
  return {
    orderId: payload.orderId ?? orderId,
    handoffClaimedAt: payload.handoffClaimedAt ?? new Date().toISOString(),
    status: payload.status ?? 'paid',
  };
}

// ── Code-verified in-person handover (local pickup) ───────────────────────
// eBay secure-local-pickup grammar (OBSERVED via REA on eBay Android
// 6.279.0.1): the buyer shows a platform-issued code at the handover and the
// seller types it to confirm. GET lazily issues the code on the buyer's
// first read; the seller's copy never carries it. A 409 NOT_A_PICKUP_ORDER
// resolves to null — the card self-hides instead of rendering a control that
// can only fail.

export interface PickupHandoverState {
  orderId: string;
  role: 'buyer' | 'seller';
  status: string;
  /** Buyer only — the code to show at handover; null until issued. */
  code: string | null;
  codeIssued: boolean;
  confirmedAt: string | null;
}

export async function fetchPickupHandover(
  orderId: string,
  signal?: AbortSignal,
): Promise<PickupHandoverState | null> {
  try {
    const payload = await fetchJson<{
      ok: boolean;
      orderId?: string;
      role?: 'buyer' | 'seller';
      status?: string;
      code?: string | null;
      codeIssued?: boolean;
      confirmedAt?: string | null;
      error?: string;
    }>(`/orders/${encodeURIComponent(orderId)}/pickup-handover`, { signal });
    if (!payload.ok) {
      throw new ApiRequestError(payload.error ?? 'Pickup handover unavailable', undefined, payload);
    }
    return {
      orderId: payload.orderId ?? orderId,
      role: payload.role ?? 'buyer',
      status: payload.status ?? 'paid',
      code: payload.code ?? null,
      codeIssued: payload.codeIssued === true,
      confirmedAt: payload.confirmedAt ?? null,
    };
  } catch (error) {
    // Not a pickup order (or not authorised) — absence, not an error surface.
    if (error instanceof ApiRequestError && error.status === 409) return null;
    throw error;
  }
}

export async function confirmPickupHandover(
  orderId: string,
  code: string,
): Promise<{ orderId: string; confirmedAt: string | null }> {
  const payload = await fetchJson<{
    ok: boolean;
    orderId?: string;
    status?: string;
    confirmedAt?: string | null;
    alreadyConfirmed?: boolean;
    error?: string;
    code?: string;
  }>(`/orders/${encodeURIComponent(orderId)}/pickup-handover`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  if (!payload.ok) {
    throw new ApiRequestError(payload.error ?? 'The handover could not be confirmed', undefined, payload);
  }
  return {
    orderId: payload.orderId ?? orderId,
    confirmedAt: payload.confirmedAt ?? null,
  };
}
/** POST /orders/:orderId/review — the schema takes `comment`/`photoUrls`
 *  (supportReviews.ts orderReviewBodySchema); photoUrls must be finalized
 *  uploads owned by the requester. Sends the Idempotency-Key header like
 *  native (reviewApi.ts createOrderReview): the stable per-order key lets
 *  a retry after a dropped response return the already-created review
 *  instead of colliding on the unique order_id constraint. */
export function reviewOrder(
  orderId: string,
  input: { rating: number; comment?: string; photoUrls?: string[] },
) {
  return fetchJson(`/orders/${encodeURIComponent(orderId)}/review`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': `review_${orderId}`,
    },
    body: JSON.stringify({
      rating: input.rating,
      comment: input.comment,
      photoUrls: input.photoUrls,
    }),
  });
}

/** GET /orders/:orderId/review — the persisted review row incl. the
 *  platform auto-feedback flag (isAuto), media and seller response.
 *  404/no row resolves to null — the composer opens fresh. */
export interface OrderReviewRow {
  id: string;
  orderId: string;
  rating: number;
  comment: string | null;
  photoUrls?: string[];
  sellerResponse?: { text: string; createdAt: string };
  isAuto: boolean;
  autoReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export async function fetchOrderReview(
  orderId: string,
  signal?: AbortSignal,
): Promise<OrderReviewRow | null> {
  const payload = await fetchJson<{ ok: boolean; review?: OrderReviewRow | null }>(
    `/orders/${encodeURIComponent(orderId)}/review`,
    undefined,
    { signal },
  );
  return payload.ok ? (payload.review ?? null) : null;
}

export interface ReviewResponseResult {
  reviewId: string;
  text: string;
  /** `createdAt` on first publish, `updatedAt` on an in-window edit. */
  createdAt?: string;
  updatedAt?: string;
}

/**
 * POST /reviews/:reviewId/response — the seller's single public response
 * to a review (supportReviews.ts). One response per review; re-posting
 * edits it while the server's edit window is open, and 409s
 * "The response edit window has closed" once it isn't — the error must
 * reach the composer verbatim.
 */
export async function respondToOrderReview(
  reviewId: string,
  text: string,
): Promise<ReviewResponseResult> {
  const payload = await fetchJson<{
    ok: boolean;
    response?: ReviewResponseResult;
    error?: string;
  }>(`/reviews/${encodeURIComponent(reviewId)}/response`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!payload.ok || !payload.response) {
    throw new ApiRequestError(payload.error ?? 'Response could not be published', undefined, payload);
  }
  return payload.response;
}

// ── Authentication pipeline read (authentication.ts) ─────────────────────────
//
// GET /orders/:orderId/authentication is party-gated (buyer, seller,
// admin). The pipeline's working state lives in Redis only —
// orders.verification_requested is the durable Postgres flag, so the
// endpoint can honestly report 'request_pending' when the flag exists
// but no pipeline record is live yet. That is NOT a check in progress;
// the presentation layer renders it as "request recorded".

/** Wire shape is the canonical authentication pipeline payload —
 *  packages/contracts/orders OrderAuthentication. Web maps it down to the
 *  slim domain OrderAuthentication below. */
type OrderAuthenticationApi = CanonicalOrderAuthentication;

/** Resolves to a domain OrderAuthentication; absent pipeline records map
 *  to { status: 'request_pending' } — never null on a successful read. */
export async function fetchOrderAuthentication(
  orderId: string,
  signal?: AbortSignal,
): Promise<OrderAuthentication | null> {
  const payload = await fetchJson<{ ok: boolean; authentication?: OrderAuthenticationApi }>(
    `/orders/${encodeURIComponent(orderId)}/authentication`,
    undefined,
    { signal },
  );
  const auth = payload.authentication;
  if (!payload.ok || !auth) return null;
  const badge = auth.request?.badge ?? null;
  return {
    orderId,
    status: (auth.status || 'not_requested') as OrderAuthenticationStatus,
    badge: badge
      ? {
          type: badge.type,
          method: badge.method ?? badge.authenticator ?? 'Verification',
          certificateId: badge.certificateId,
        }
      : null,
    updatedAt: auth.request?.updatedAt,
  };
}

// ── Verification record (O3 — verification_records) ──────────────────────────
//
// GET /orders/:orderId/verification is party-gated (buyer + seller get the
// SAME payload — inspector identity is reduced to a role label server-side).
// `verification: null` is honest absence (the order has no record); 403/404
// fold to null like the sale-receipt read — the section stays hidden rather
// than fabricating a check.
//
// The decision endpoints open only while status='verdict_recorded' on a
// differs_* verdict; both are idempotent (replays return the same state) and
// 409 VERIFICATION_NO_WINDOW when no decision window is open.

interface OrderVerificationCheckApi {
  checkCode?: string;
  label?: string;
  required?: boolean;
  state?: string;
  note?: string | null;
  evidenceMedia?: { id?: string; url?: string }[] | null;
  checkedAt?: string | null;
}

interface OrderVerificationApi {
  recordId?: string;
  id?: string;
  path?: string;
  status?: string;
  method?: string | null;
  methodLabel?: string | null;
  verdict?: string | null;
  verdictNotes?: string | null;
  verdictRecordedAt?: string | null;
  authenticityResult?: string | null;
  checks?: OrderVerificationCheckApi[] | null;
  slaDueAt?: string | null;
  slaBreachedAt?: string | null;
  buyerDecisionDueAt?: string | null;
  buyerDecision?: string | null;
  buyerDecidedAt?: string | null;
  certificateId?: string | null;
  dispatchReleasedAt?: string | null;
  timeline?: {
    type?: string;
    at?: string;
    createdAt?: string;
    actorKind?: string;
    detail?: string | null;
  }[] | null;
}

function mapOrderVerification(v: OrderVerificationApi): OrderVerificationRecord | null {
  const recordId = v.recordId ?? v.id;
  const path = v.path as VerificationPath | undefined;
  const status = v.status as VerificationRecordStatus | undefined;
  if (!recordId || (path !== 'remote_check' && path !== 'pre_verified') || !status) {
    return null;
  }
  return {
    recordId,
    path,
    status,
    method: (v.method ?? null) as VerificationMethod | null,
    methodLabel: v.methodLabel ?? null,
    verdict: (v.verdict ?? null) as VerificationVerdict | null,
    verdictNotes: v.verdictNotes ?? null,
    verdictRecordedAt: v.verdictRecordedAt ?? null,
    authenticityResult:
      (v.authenticityResult ?? null) as OrderVerificationRecord['authenticityResult'],
    checks: (v.checks ?? [])
      .filter((c): c is OrderVerificationCheckApi & { checkCode: string } =>
        typeof c.checkCode === 'string' && c.checkCode.length > 0,
      )
      .map((c) => ({
        checkCode: c.checkCode,
        label: c.label ?? c.checkCode,
        required: c.required !== false,
        state: (c.state ?? 'unchecked') as VerificationCheckState,
        note: c.note ?? null,
        evidenceMedia: (c.evidenceMedia ?? [])
          .filter((m): m is { id: string; url: string } =>
            typeof m.id === 'string' && typeof m.url === 'string' && m.url.length > 0,
          ),
        checkedAt: c.checkedAt ?? null,
      })),
    slaDueAt: v.slaDueAt ?? null,
    slaBreachedAt: v.slaBreachedAt ?? null,
    buyerDecisionDueAt: v.buyerDecisionDueAt ?? null,
    buyerDecision: (v.buyerDecision ?? null) as VerificationBuyerDecision | null,
    buyerDecidedAt: v.buyerDecidedAt ?? null,
    certificateId: v.certificateId ?? null,
    dispatchReleasedAt: v.dispatchReleasedAt ?? null,
    timeline: (v.timeline ?? [])
      .filter((e): e is NonNullable<typeof e> & { type: string } =>
        typeof e.type === 'string' && e.type.length > 0,
      )
      .map((e) => ({
        type: e.type,
        at: e.at ?? e.createdAt ?? '',
        actorKind:
          e.actorKind === 'buyer' ||
          e.actorKind === 'seller' ||
          e.actorKind === 'inspector'
            ? e.actorKind
            : 'system',
        detail: e.detail ?? null,
      })),
  };
}

export async function fetchOrderVerification(
  orderId: string,
  signal?: AbortSignal,
): Promise<OrderVerificationRecord | null> {
  try {
    const payload = await fetchJson<{
      ok: boolean;
      verification?: OrderVerificationApi | null;
    }>(`/orders/${encodeURIComponent(orderId)}/verification`, undefined, { signal });
    if (!payload.ok || !payload.verification) return null;
    return mapOrderVerification(payload.verification);
  } catch (error) {
    // 403 (not a party) and 404 (no record route / no order) are absence
    // verdicts — the report stays hidden, never an invented check.
    if (
      error instanceof ApiRequestError &&
      (error.status === 403 || error.status === 404)
    ) {
      return null;
    }
    throw error;
  }
}

interface VerificationDecisionResponse {
  ok: boolean;
  verification?: OrderVerificationApi | null;
}

/** POST /orders/:orderId/verification/accept — buyer accepts a differs_*
 *  verdict; the record verifies and dispatch releases. Buyer-auth'd. */
export async function acceptOrderVerification(
  orderId: string,
): Promise<OrderVerificationRecord | null> {
  const payload = await fetchJson<VerificationDecisionResponse>(
    `/orders/${encodeURIComponent(orderId)}/verification/accept`,
    { method: 'POST' },
  );
  return payload.verification ? mapOrderVerification(payload.verification) : null;
}

/** POST /orders/:orderId/verification/request-refund — buyer declines the
 *  differs_* verdict; the record rejects and the existing refund machinery
 *  opens. Buyer-auth'd. */
export async function requestOrderVerificationRefund(
  orderId: string,
): Promise<OrderVerificationRecord | null> {
  const payload = await fetchJson<VerificationDecisionResponse>(
    `/orders/${encodeURIComponent(orderId)}/verification/request-refund`,
    { method: 'POST' },
  );
  return payload.verification ? mapOrderVerification(payload.verification) : null;
}

// ── Live sale receipt (W28-A) ────────────────────────────────────────────────
//
// GET /orders/:orderId/sale-receipt is party-gated (buyer, seller, admin)
// and returns the sale-moment timeline plus the bounded clip segment for
// orders won during a live show. `receipt: null` means the order was not a
// live sale — an honest absence, not an error. A non-party read is a 403
// the caller maps to null (the section simply stays hidden).

export async function fetchOrderSaleReceipt(
  orderId: string,
  signal?: AbortSignal,
): Promise<OrderSaleReceipt | null> {
  try {
    const payload = await fetchJson<{ ok: boolean; receipt?: OrderSaleReceipt | null }>(
      `/orders/${encodeURIComponent(orderId)}/sale-receipt`,
      undefined,
      { signal },
    );
    if (!payload.ok) return null;
    return payload.receipt ?? null;
  } catch (error) {
    if (
      error instanceof ApiRequestError &&
      (error.status === 403 || error.status === 404)
    ) {
      return null;
    }
    throw error;
  }
}

// ── Offers (listingOffersApi.ts) ─────────────────────────────────────────────

interface OfferRow {
  id: string;
  listingId: string;
  buyerId?: string;
  sellerId?: string;
  offerPriceGbp?: number;
  amountGbp?: number;
  originalPriceGbp?: number;
  counterRound?: number;
  status: string;
  offeredByUserId?: string;
  orderId?: string | null;
  conversationId?: string | null;
  parentOfferId?: string | null;
  metadata?: unknown;
  reservationStatus?: string | null;
  expiredAt?: string | null;
  createdAt: string;
  updatedAt?: string;
  expiresAt?: string | null;
}

function mapOffer(r: OfferRow): ListingOffer {
  return {
    id: r.id,
    listingId: r.listingId,
    buyerId: r.buyerId ?? '',
    sellerId: r.sellerId ?? '',
    offerPriceGbp: r.offerPriceGbp ?? r.amountGbp ?? 0,
    originalPriceGbp: r.originalPriceGbp,
    counterRound: r.counterRound ?? 0,
    status: r.status as ListingOffer['status'],
    offeredByUserId: r.offeredByUserId ?? r.buyerId ?? '',
    orderId: r.orderId ?? null,
    conversationId: r.conversationId ?? null,
    parentOfferId: r.parentOfferId ?? null,
    metadata: isRecord(r.metadata) ? r.metadata : undefined,
    reservationStatus:
      r.reservationStatus === 'active' ||
      r.reservationStatus === 'converted' ||
      r.reservationStatus === 'expired' ||
      r.reservationStatus === 'cancelled'
        ? r.reservationStatus
        : null,
    expiredAt: r.expiredAt ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    expiresAt: r.expiresAt ?? undefined,
  };
}

/** One page of the offers window — the paging read's own shape.
 *  `serverNow` is the instant the backend evaluated every row's liveness
 *  at (null when the page carried no rows); it anchors the countdown so no
 *  handset clock decides what a row means. `hasMore`/`nextCursor` are the
 *  server's LIMIT+1 probe answer — nextCursor is offered only when the
 *  probe proved a row exists beyond the page. */
export interface OffersPage {
  offers: ListingOffer[];
  serverNow: string | null;
  hasMore: boolean;
  nextCursor: string | null;
}

/** Both directions — `/users/me/offers` returns every offer the viewer is a
 *  party to; the surface splits received/sent by AUTHORSHIP
 *  (offeredByUserId), never party role. Pages by keyset cursor under an
 *  optional status filter — 'pending' (live rows awaiting a response) or
 *  'closed' (every row that is not) are the route's family arms; the first
 *  page carries no cursor. */
export async function fetchOffers(
  params: { status?: 'pending' | 'closed'; cursor?: string; limit?: number } = {},
  signal?: AbortSignal,
): Promise<OffersPage> {
  const usp = new URLSearchParams();
  if (params.status) usp.set('status', params.status);
  if (params.cursor) usp.set('cursor', params.cursor);
  if (params.limit) usp.set('limit', String(params.limit));
  const qs = usp.toString() ? `?${usp.toString()}` : '';
  const payload = await fetchJson<{
    ok?: boolean;
    items?: OfferRow[];
    offers?: OfferRow[];
    serverNow?: string | null;
    hasMore?: boolean;
    nextCursor?: string | null;
  }>(`/users/me/offers${qs}`, undefined, { signal });
  const rows = (payload.items ?? payload.offers ?? []).map(mapOffer);
  // Continuation only on a server-issued cursor — exhaustion by absence,
  // never by guessing rows.length vs limit (the wallet ledger's rule).
  const hasMore = payload.hasMore === true && Boolean(payload.nextCursor);
  return {
    offers: rows,
    serverNow: payload.serverNow ?? null,
    hasMore,
    nextCursor: hasMore ? payload.nextCursor ?? null : null,
  };
}

// ── Offer floor (seller-declared minimum — listingOffersApi.ts) ─────────
//
// A listing may carry `min_offer_pct` — a percentage of the current list
// price below which POST /listings/:id/offers rejects with 422
// OFFER_BELOW_FLOOR (migration 362). The quote endpoint is the advisory
// pre-submit check the composer debounces against; the floor itself is
// always server-computed.

/** Canonical offer-quote shape (packages/contracts/offers OfferQuote). */
export type OfferQuote = CanonicalOfferQuote;

/**
 * GET /listings/:id/offer-quote?amount=N — mirrors mobile fetchOfferQuote.
 * Advisory only: POST /listings/:id/offers re-enforces the same floor
 * inside the listing row lock, so quote failures must never block a send.
 */
export async function fetchOfferQuote(
  listingId: string,
  amountGbp: number,
  signal?: AbortSignal,
): Promise<OfferQuote> {
  const params = new URLSearchParams({ amount: String(amountGbp) });
  const payload = await fetchJson<{ ok: boolean } & OfferQuote>(
    `/listings/${encodeURIComponent(listingId)}/offer-quote?${params.toString()}`,
    undefined,
    { signal },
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
 * Extracts the OFFER_BELOW_FLOOR payload from a rejected offer submit —
 * mirrors mobile offerBelowFloorFromError. The 422 body carries the
 * server-computed floor so the composer can show the real minimum even
 * when the seller changed it between the last quote and the submit.
 * Returns null for any other failure.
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
 * GET /listings/:id/offers — the per-listing read behind the ?listing=
 * scoped offers board (mirrors mobile fetchListingOffersFromApi). The
 * server scopes by party: sellers see every offer on their listing,
 * buyers see only their own — the same rows /users/me/offers would
 * return, narrowed server-side instead of filtered client-side.
 */
export async function fetchListingOffers(
  listingId: string,
  options?: { status?: ListingOffer['status'] | 'closed'; limit?: number },
  signal?: AbortSignal,
): Promise<ListingOffer[]> {
  const params = new URLSearchParams();
  if (options?.status) params.set('status', options.status);
  if (options?.limit) params.set('limit', String(options.limit));
  const query = params.toString() ? `?${params.toString()}` : '';
  const payload = await fetchJson<{ ok?: boolean; offers?: OfferRow[]; items?: OfferRow[] }>(
    `/listings/${encodeURIComponent(listingId)}/offers${query}`,
    undefined,
    { signal },
  );
  return (payload.offers ?? payload.items ?? []).map(mapOffer);
}

/**
 * Offer idempotency key — a retried submit must report the prior fan-out,
 * not mint a duplicate offer (mirrors mobile listingOffersApi). Exported
 * so an offer surface can hold ONE key across the sheet session: a user
 * retry after a dropped response replays the same key and the server's
 * (offered_by_user_id, idempotency_key) unique constraint dedupes it.
 */
export function newOfferIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `offer-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface CounterOfferResult {
  /** The new counter-offer row — the parent moves to 'countered'. */
  offer: ListingOffer | null;
}

interface OfferActionResponse {
  ok?: boolean;
  error?: string;
}

export async function respondToOffer(
  offerId: string,
  action: 'accept' | 'decline' | 'counter' | 'cancel',
  input?: {
    counterPriceGbp?: number;
    conversationId?: string;
    expiryHours?: number;
    idempotencyKey?: string;
    /** The author's attached note on this counter — stored as
     *  metadata.offerMessage, capped at 500 trimmed characters
     *  server-side. Omit for no note. */
    message?: string;
    /** The optional decline reason — stored as metadata.declineReason on the
     *  offer row (the decline route folds it in). A fixed enum server-side;
     *  omit for a no-reason decline, which stays the original bodyless POST. */
    declineReason?: string;
  },
): Promise<void> {
  if (action === 'counter') {
    // POST /offers/:id/counter — the counter is a new offer row whose
    // contract mirrors createListingOfferOnApi (offerPriceGbp, not
    // counterPriceGbp). Same unknown-outcome contract as makeOffer: a
    // dropped response reconciles through lookup-by-key before the
    // failure is allowed to surface.
    const idempotencyKey = input?.idempotencyKey ?? newOfferIdempotencyKey();
    try {
      const payload = await fetchJson<OfferActionResponse>(
        `/offers/${encodeURIComponent(offerId)}/counter`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            offerPriceGbp: input?.counterPriceGbp,
            expiryHours: input?.expiryHours ?? 48,
            conversationId: input?.conversationId,
            idempotencyKey,
            ...(input?.message ? { message: input.message } : {}),
          }),
        },
      );
      // A 200 {ok:false} envelope is a soft failure — reject so the caller's
      // optimistic row reverts instead of showing a change that never landed.
      if (payload.ok === false) {
        throw new ApiRequestError(payload.error ?? 'Could not send the counter', undefined, payload);
      }
      return;
    } catch (error) {
      // A definitive 4xx is a verdict — the counter was declined, not
      // ambiguous; it propagates untouched.
      if (
        error instanceof ApiRequestError &&
        typeof error.status === 'number' &&
        error.status >= 400 &&
        error.status < 500
      ) {
        throw error;
      }
      // The counter row carries the same (offered_by_user_id,
      // idempotency_key) contract — an acknowledged lookup means the write
      // landed even though the response never arrived. An unconfirmed read
      // proves nothing: the counter commits behind the parent-offer lock
      // and can still land, so the ambiguous original error stands and the
      // caller must not read it as "nothing was sent".
      const reconciled = await lookupOfferByIdempotencyKey(idempotencyKey);
      if (reconciled.status === 'acknowledged') return;
      throw error;
    }
  }
  const payload = await fetchJson<OfferActionResponse>(
    `/offers/${encodeURIComponent(offerId)}/${action}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // The decline reason rides only when one is chosen — accept/cancel and
      // a no-reason decline stay the original bodyless POST, byte-identical.
      ...(action === 'decline' && input?.declineReason
        ? { body: JSON.stringify({ reason: input.declineReason }) }
        : {}),
    },
  );
  if (payload.ok === false) {
    throw new ApiRequestError(payload.error ?? 'Could not update the offer', undefined, payload);
  }
}

/**
 * GET /users/me/offers/lookup-by-key/:key — unknown-outcome
 * reconciliation (listingOffers.ts). When a create response is lost the
 * outcome is ambiguous; this read answers it for the authed user's key:
 *   200 { status: 'acknowledged', offer } → the offer committed
 *   everything else                       → 'processing'
 * The keyed row IS the offer: it commits inside the create/counter
 * transaction behind the listing (or parent-offer) FOR UPDATE lock a
 * concurrent writer can hold past the client's timeout, so a still-
 * committing offer is invisible AND can still land — a 404, a 200 without
 * an offer, or a dropped connection says nothing conclusive. Absence is
 * never proof (the co-own order lookup's grammar). The caller keeps its
 * key; a resend under the SAME key is deduped server-side by the replay
 * check and the (offered_by_user_id, idempotency_key) unique index.
 */
export type OfferLookupResult =
  | { status: 'acknowledged'; offer: ListingOffer }
  | { status: 'processing' };

export async function lookupOfferByIdempotencyKey(
  idempotencyKey: string,
  signal?: AbortSignal,
): Promise<OfferLookupResult> {
  try {
    const payload = await fetchJson<{
      ok: boolean;
      status?: string;
      offer?: OfferRow;
    }>(
      `/users/me/offers/lookup-by-key/${encodeURIComponent(idempotencyKey)}`,
      undefined,
      { signal },
    );
    // Acknowledge only a VISIBLE offer — a 200 without one (the repaired
    // backend's 'processing' body) proves nothing.
    if (payload.ok && payload.status === 'acknowledged' && payload.offer) {
      return { status: 'acknowledged', offer: mapOffer(payload.offer) };
    }
    return { status: 'processing' };
  } catch {
    // A 404 can race the create transaction's uncommitted row; a 5xx or a
    // dropped connection is no answer either. Every failure keeps the
    // caller polling with its key — never a throw that reads as a refusal,
    // never a verdict that reads as proof.
    return { status: 'processing' };
  }
}

/**
 * POST /listings/:id/offers — mirrors mobile createListingOfferOnApi:
 * the server needs the original price, expiry and an idempotency key.
 *
 * Unknown-outcome recovery: a failure with no definitive server verdict
 * (network drop, 5xx, lost body) is ambiguous — the offer may have
 * committed before the response died. We reconcile through
 * lookup-by-key with the SAME key before surfacing the failure:
 *   - lookup returns the offer → the write landed; return it (no dup —
 *     the create path already deduped on the key).
 *   - lookup unconfirmed       → nothing is proven either way (the create
 *     commits behind the listing lock and can still land); rethrow the
 *     ambiguous original so the caller's unknown-outcome handling applies.
 *     A resend under the SAME key is deduped server-side either way.
 * A definitive 4xx was received from the server — the offer was
 * declined, not ambiguous — so it propagates untouched.
 */
export async function makeOffer(
  listingId: string,
  offerPriceGbp: number,
  input: {
    originalPriceGbp?: number;
    expiryHours?: number;
    conversationId?: string;
    idempotencyKey?: string;
    /** The author's attached note — stored as metadata.offerMessage and
     *  returned on every offer read; capped at 500 trimmed characters
     *  server-side. Omit (or blank) for no note. */
    message?: string;
  } = {},
): Promise<ListingOffer> {
  const idempotencyKey = input.idempotencyKey ?? newOfferIdempotencyKey();
  try {
    const payload = await fetchJson<{ ok: boolean; offer?: OfferRow }>(
      `/listings/${encodeURIComponent(listingId)}/offers`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          listingId,
          offerPriceGbp,
          expiryHours: input.expiryHours ?? 48,
          conversationId: input.conversationId,
          idempotencyKey,
          ...(input.message ? { message: input.message } : {}),
          metadata:
            input.originalPriceGbp !== undefined
              ? { originalPriceGbp: input.originalPriceGbp }
              : {},
        }),
      },
    );
    if (!payload.ok || !payload.offer) throw new Error('Offer not created');
    return mapOffer(payload.offer);
  } catch (error) {
    // A 4xx is a verdict the server computed — the offer was rejected.
    // Reconciliation only answers outcomes the server never reported.
    if (
      error instanceof ApiRequestError &&
      typeof error.status === 'number' &&
      error.status >= 400 &&
      error.status < 500
    ) {
      throw error;
    }
    // Reconciliation only converts silence into success — it can never
    // convert it into proof of failure. An unconfirmed read leaves the
    // ambiguous original standing; the caller keeps its key and a resend
    // under the same key is deduped server-side.
    const recovered = await lookupOfferByIdempotencyKey(idempotencyKey);
    if (recovered.status === 'acknowledged') return recovered.offer;
    throw error;
  }
}

// ── Offer to likers (listingOffersApi.ts — seller-authored fan-out) ──────────
//
// POST /listings/:id/offers-to-likers creates one pending offer per
// wishlist liker, authored by the seller. The batch is idempotent on
// `idempotencyKey` — a retried submit reports the prior fan-out instead
// of double-sending. The caller owns the key's lifetime: keep it across
// retries of the same sheet session, mint a new one per send.

export interface SendOfferToLikersInput {
  listingId: string;
  /** Target price in GBP — canonical; discountPercent is informational. */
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

export async function sendOfferToLikers(
  input: SendOfferToLikersInput,
): Promise<OfferToLikersResult> {
  const payload = await fetchJson<{ ok: boolean; error?: string } & Partial<OfferToLikersResult>>(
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
    },
  );
  if (!payload.ok) {
    throw new ApiRequestError(payload.error ?? 'Failed to send offers to likers', undefined, payload);
  }
  return {
    batchKey: payload.batchKey ?? input.idempotencyKey,
    likerCount: payload.likerCount ?? 0,
    created: payload.created ?? 0,
    skipped: payload.skipped ?? 0,
    idempotent: payload.idempotent ?? false,
  };
}

// ── Dispatch extensions (commerceApi.ts) ─────────────────────────────────────

export interface DispatchExtensionResultApi {
  id: string;
  orderId: string;
  days: number;
  proposedShipBy: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: string;
}

/**
 * Seller proposes a dispatch extension (1–30 days) — mirrors mobile
 * proposeDispatchExtension. Buyer approval only: the new ship-by takes
 * effect only if the buyer accepts. The backend 409s when an extension is
 * already pending (code EXTENSION_PENDING), when the order isn't 'paid',
 * or when the cumulative accepted-days cap is hit (EXTENSION_LIMIT_EXCEEDED).
 */
export async function proposeDispatchExtension(
  orderId: string,
  days: number,
  note?: string,
): Promise<DispatchExtensionResultApi> {
  const payload = await fetchJson<{ ok: boolean; extension: DispatchExtensionResultApi }>(
    `/orders/${encodeURIComponent(orderId)}/dispatch-extension`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(note ? { days, note } : { days }),
    },
  );
  return payload.extension;
}

/** Buyer accepts or declines a pending dispatch extension — mirrors mobile
 *  respondDispatchExtension. Acceptance returns the effective shipByDate. */
export async function respondDispatchExtension(
  orderId: string,
  accept: boolean,
  extensionId?: string,
): Promise<{ extension: DispatchExtensionResultApi; shipByDate: string | null }> {
  const payload = await fetchJson<{
    ok: boolean;
    extension: DispatchExtensionResultApi;
    shipByDate: string | null;
  }>(`/orders/${encodeURIComponent(orderId)}/dispatch-extension/respond`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(extensionId ? { accept, extensionId } : { accept }),
  });
  return { extension: payload.extension, shipByDate: payload.shipByDate ?? null };
}

// ── Return cases (returnsApi.ts — mirrors backend routes/returns.ts) ─────────

interface ReturnCaseApi {
  id: string;
  orderId: string;
  status: string;
  reason?: string;
  description?: string | null;
  /** The attachments the record holds, each with the id its row carries — mirrors
   *  backend routes/returns.ts returnCaseEvidenceItemsSql, which projects
   *  return_case_evidence in ordinal order. A case's evidence used to be a flat
   *  `evidenceMediaUrls` array with no identity per attachment. */
  evidence?: { id: string; mediaUrl: string; addedAt: string }[];
  requestedAmountGbp?: number | null;
  proposedRemedy?: ReturnRemedy | null;
  remedyAmountGbp?: number | null;
  inspectionNotes?: string | null;
  resolutionNotes?: string | null;
  returnCarrier?: string | null;
  returnTrackingNumber?: string | null;
  returnLabelUrl?: string | null;
  /** The seller's declared return destination (migration 436), carried by the
   *  case read. The backend refuses a partial row (a fragment is not an
   *  address); null = not declared or not carried. */
  sellerReturnAddress?: { name: string; street: string; city: string; postcode: string } | null;
  stepInEligibleAt?: string | null;
  appealedAt?: string | null;
  createdAt: string;
}

const RETURN_REASON_LABELS: Record<string, string> = {
  not_as_described: 'Item not as described',
  damaged: 'Arrived damaged',
  wrong_item: 'Wrong item sent',
  authenticity: 'Authenticity concern',
  missing_contents: 'Missing contents',
  changed_mind: 'Other reason',
};

/** Wire return case → domain — reason carries both the category and a
 *  human label so cards never render a raw enum. */
function mapReturnCase(r: ReturnCaseApi): ReturnCase {
  const reason = r.reason ?? 'changed_mind';
  return {
    id: r.id,
    orderId: r.orderId,
    status: r.status as ReturnCase['status'],
    reasonCategory: reason,
    reasonLabel:
      RETURN_REASON_LABELS[reason] ??
      reason.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()),
    evidence: r.evidence ?? [],
    requestedAmountGbp: r.requestedAmountGbp ?? null,
    proposedRemedy: r.proposedRemedy ?? null,
    remedyAmountGbp: r.remedyAmountGbp ?? null,
    remedyNotes: r.resolutionNotes ?? r.inspectionNotes ?? null,
    returnCarrier: r.returnCarrier ?? null,
    returnTrackingNumber: r.returnTrackingNumber ?? null,
    returnLabelUrl: r.returnLabelUrl ?? null,
    sellerReturnAddress: r.sellerReturnAddress ?? null,
    stepInEligibleAt: r.stepInEligibleAt ?? null,
    appealedAt: r.appealedAt ?? null,
    createdAt: r.createdAt,
  };
}

/** Buyer initiates a return — POST /orders/:id/return-request. */
export async function requestReturn(
  orderId: string,
  input: {
    reason: string;
    description?: string;
    /** Uploaded evidence photo URLs — server accepts them on this route. */
    evidenceMediaUrls?: string[];
    requestedAmountGbp?: number;
  },
  idempotencyKey?: string,
): Promise<{ returnCaseId: string; status: string }> {
  const payload = await fetchJson<{ ok: boolean; returnCaseId: string; status: string }>(
    `/orders/${encodeURIComponent(orderId)}/return-request`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey }) },
      body: JSON.stringify(input),
    },
  );
  if (!payload.ok || !payload.returnCaseId) throw new Error('The return case could not be confirmed.');
  return { returnCaseId: payload.returnCaseId, status: payload.status };
}

/** Active return case for an order — null when none exists (404). */
export async function fetchOrderReturnCase(
  orderId: string,
  signal?: AbortSignal,
): Promise<ReturnCase | null> {
  try {
    const payload = await fetchJson<{ ok: boolean; returnCase?: ReturnCaseApi }>(
      `/orders/${encodeURIComponent(orderId)}/return-case`,
      undefined,
      { signal },
    );
    return payload.returnCase ? mapReturnCase(payload.returnCase) : null;
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) return null;
    throw error;
  }
}

export async function fetchReturnCaseById(returnCaseId: string, signal?: AbortSignal): Promise<ReturnCase | null> {
  try {
    const payload = await fetchJson<{ ok: boolean; returnCase?: ReturnCaseApi }>(`/return-cases/${encodeURIComponent(returnCaseId)}`, undefined, { signal });
    return payload.returnCase ? mapReturnCase(payload.returnCase) : null;
  } catch (error) { if (error instanceof ApiRequestError && error.status === 404) return null; throw error; }
}

export interface ReturnCaseInventoryItem extends ReturnCase {
  listContext: { itemTitle: string | null; itemImageUrl: string | null; orderTotalGbp: number | null; awaiting: 'seller' | 'buyer' | null; evidenceRequested: boolean; buyerUsername: string | null; sellerUsername: string | null };
}
export async function fetchMyReturnCases(input: { role?: 'buyer' | 'seller'; status?: string; limit?: number; offset?: number } = {}, signal?: AbortSignal) {
  const params = new URLSearchParams(); Object.entries(input).forEach(([key, value]) => { if (value !== undefined) params.set(key, String(value)); });
  const payload = await fetchJson<{ ok: boolean; items: Array<ReturnCaseApi & { listContext: ReturnCaseInventoryItem['listContext'] }>; total: number; openTotal: number; awaitingViewerCount: number | null; hasMore?: boolean; nextOffset?: number | null }>(`/users/me/return-cases${params.size ? `?${params}` : ''}`, undefined, { signal });
  return { items: payload.items.map((item) => ({ ...mapReturnCase(item), listContext: item.listContext })), total: payload.total, openTotal: payload.openTotal, awaitingViewerCount: payload.awaitingViewerCount, hasMore: payload.hasMore ?? false, nextOffset: payload.nextOffset ?? null };
}

/** Buyer asks the platform to step in — POST /return-cases/:id/step-in. */
export async function requestReturnStepIn(returnCaseId: string, reason?: string): Promise<void> {
  await fetchJson(`/return-cases/${encodeURIComponent(returnCaseId)}/step-in`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(reason ? { reason } : {}),
  });
}

/** Seller decision on a pending return request. */
export async function respondToReturnCase(
  returnCaseId: string,
  input: { decision: 'approved' | 'rejected'; reason: string },
): Promise<void> {
  await fetchJson(`/return-cases/${encodeURIComponent(returnCaseId)}/decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

/** Seller provides return shipping — carrier + tracking (+ hosted label). */
export async function provideReturnShipment(
  returnCaseId: string,
  input: { carrier: string; trackingNumber: string; labelUrl?: string },
): Promise<void> {
  await fetchJson(`/return-cases/${encodeURIComponent(returnCaseId)}/reverse-shipment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

/** Seller confirms the returned item arrived. */
export async function confirmReturnReceipt(returnCaseId: string): Promise<void> {
  await fetchJson(`/return-cases/${encodeURIComponent(returnCaseId)}/receipt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}

/** Seller records the inspection outcome. */
export async function recordReturnInspection(
  returnCaseId: string,
  input: { notes: string; condition: string },
): Promise<void> {
  await fetchJson(`/return-cases/${encodeURIComponent(returnCaseId)}/inspection`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

/** Seller proposes a remedy — amountGbp only for partial_refund. */
export async function proposeReturnRemedy(
  returnCaseId: string,
  input: { remedy: ReturnRemedy; amountGbp?: number; notes?: string },
): Promise<void> {
  await fetchJson(`/return-cases/${encodeURIComponent(returnCaseId)}/remedy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

/** Buyer accepts the proposed remedy. */
export async function acceptReturnRemedy(returnCaseId: string): Promise<void> {
  await fetchJson(`/return-cases/${encodeURIComponent(returnCaseId)}/remedy/accept`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}

/** Buyer rejects the proposed remedy — escalates to platform review. */
export async function rejectReturnRemedy(returnCaseId: string, reason: string): Promise<void> {
  await fetchJson(`/return-cases/${encodeURIComponent(returnCaseId)}/remedy/reject`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
}

/** Buyer appeals a rejected return — escalates to platform review. */
export async function appealReturnCase(returnCaseId: string, reason: string): Promise<void> {
  await fetchJson(`/return-cases/${encodeURIComponent(returnCaseId)}/appeal`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
}

/**
 * Buyer appends attachments to an open case — POST /return-cases/:id/evidence.
 * Buyer-only, and only while the case sits in 'requested' or
 * 'evidence_review'; the route 409s "Cannot add evidence from status '…'"
 * otherwise, and refuses an append past the attachments one case holds. A
 * 'requested' case moves to 'evidence_review' on append — the returned status is
 * the truth to re-render, not an optimistic guess. The route appends, so the
 * request names the URLs being added and nothing else: it does not restate the
 * case's set, and taking one back is DELETE /return-cases/:id/evidence/:evidenceId
 * addressed to the attachment's own id, which this surface does not offer.
 * The case's own read is what carries its attachments afterwards.
 */
export async function uploadReturnEvidence(
  returnCaseId: string,
  evidenceMediaUrls: string[],
): Promise<{ returnCaseId: string; status: string }> {
  const payload = await fetchJson<{
    ok: boolean;
    returnCaseId?: string;
    status?: string;
    error?: string;
  }>(`/return-cases/${encodeURIComponent(returnCaseId)}/evidence`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ evidenceMediaUrls }),
  });
  if (!payload.ok) {
    throw new ApiRequestError(payload.error ?? 'Evidence could not be added', undefined, payload);
  }
  return {
    returnCaseId: payload.returnCaseId ?? returnCaseId,
    status: payload.status ?? 'evidence_review',
  };
}

/** Remove one buyer-owned evidence attachment when the case is still open. */
export async function removeReturnEvidence(returnCaseId: string, evidenceId: string) {
  return fetchJson<{ ok: true; returnCaseId: string; status: string; evidence: Array<{ id: string; mediaUrl: string; addedAt: string }> }>(`/return-cases/${encodeURIComponent(returnCaseId)}/evidence/${encodeURIComponent(evidenceId)}`, { method: 'DELETE' }, { maxRetries: 0 });
}

export async function requestMoreReturnEvidence(returnCaseId: string, note: string) {
  return fetchJson<{ ok: true; returnCaseId: string; status: string; evidenceRequested: true }>(`/return-cases/${encodeURIComponent(returnCaseId)}/evidence-request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note }) }, { maxRetries: 0 });
}

export type ReturnWithdrawalReason = 'keeping_item' | 'arranged_with_seller' | 'mistake' | 'other';
export async function withdrawReturnCase(returnCaseId: string, reason: ReturnWithdrawalReason, note?: string) {
  return fetchJson<{ ok: true; returnCaseId: string; status: string; withdrawalReason: string }>(`/return-cases/${encodeURIComponent(returnCaseId)}/withdraw`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason, note }) }, { maxRetries: 0 });
}

// ── Shipping labels (commerceApi.ts) ─────────────────────────────────────────

/**
 * POST /orders/:id/shipping-label — seller-authenticated, idempotent.
 * The backend contract returns `shipping_label_url` (snake_case) — accept
 * every alias and never fabricate a URL client-side.
 */
export async function generateShippingLabel(orderId: string): Promise<{
  trackingNumber: string | null;
  shippingLabelUrl: string | null;
}> {
  const payload = await fetchJson<{
    ok: boolean;
    trackingNumber?: string | null;
    tracking_number?: string | null;
    shipping_label_url?: string | null;
    shippingLabelUrl?: string | null;
    labelUrl?: string | null;
  }>(`/orders/${encodeURIComponent(orderId)}/shipping-label`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  return {
    trackingNumber: payload.trackingNumber ?? payload.tracking_number ?? null,
    shippingLabelUrl:
      payload.shipping_label_url ?? payload.shippingLabelUrl ?? payload.labelUrl ?? null,
  };
}

export type { DispatchExtension };

// ── Drop-off code + parcel recommendation (W28-C — seller-only) ─────────────

/**
 * GET /orders/:id/dropoff-code — the scannable drop-off payload for an
 * order with a tracking artifact. `codeSource` is the honesty flag:
 * 'carrier_issued' means the carrier produced the code itself;
 * 'platform_reference' means we encoded the order + tracking reference —
 * the UI scopes its copy accordingly. 409 NO_SHIPPING_ARTIFACT until the
 * label exists.
 */
export async function fetchDropoffCode(orderId: string): Promise<{
  orderId: string;
  trackingNumber: string;
  carrierId: string | null;
  carrierLabel: string | null;
  codeSource: 'carrier_issued' | 'platform_reference';
  payload: string;
  live: boolean;
  shippingLabelUrl: string | null;
}> {
  const payload = await fetchJson<{
    ok: boolean;
    orderId: string;
    trackingNumber: string;
    carrierId?: string | null;
    carrierLabel?: string | null;
    codeSource: 'carrier_issued' | 'platform_reference';
    payload: string;
    live?: boolean;
    shippingLabelUrl?: string | null;
  }>(`/orders/${encodeURIComponent(orderId)}/dropoff-code`);
  return {
    orderId: payload.orderId,
    trackingNumber: payload.trackingNumber,
    carrierId: payload.carrierId ?? null,
    carrierLabel: payload.carrierLabel ?? null,
    codeSource: payload.codeSource,
    payload: payload.payload,
    live: payload.live === true,
    shippingLabelUrl: payload.shippingLabelUrl ?? null,
  };
}

/**
 * GET /orders/:id/parcel-recommendation — a recommended parcel-size band
 * derived from listing data (weight/dimensions when recorded, else the
 * category defaults table). Always an estimate — `isRecommendation` is
 * literally true; never present it as a measurement.
 */
export async function fetchParcelRecommendation(orderId: string): Promise<{
  orderId: string;
  listingId: string | null;
  recommendation: ParcelRecommendation;
}> {
  const payload = await fetchJson<{
    ok: boolean;
    orderId: string;
    listingId?: string | null;
    recommendation: ParcelRecommendation;
  }>(`/orders/${encodeURIComponent(orderId)}/parcel-recommendation`);
  return {
    orderId: payload.orderId,
    listingId: payload.listingId ?? null,
    recommendation: payload.recommendation,
  };
}

// ── Parcel events (commerceApi.ts — GET /orders/:orderId/parcel/events) ──────
//
// The carrier's scan trail. The endpoint projects raw order_parcel_events
// rows (provider/eventType/occurredAt/payload); this mapper translates the
// wire vocabulary onto the OrderTrackingEvent the tracking section renders.
// `source: 'orders_status_only'` means the parcel table isn't provisioned —
// an empty trail, never an error.

export interface ParcelEventsResult {
  source: 'orders_with_parcel_events' | 'orders_status_only';
  order: {
    status: string;
    trackingNumber: string | null;
    shippingProvider: string | null;
    shippedAt: string | null;
    deliveredAt: string | null;
  } | null;
  events: OrderTrackingEvent[];
}

interface ParcelEventApi {
  id: number;
  provider: string;
  eventType: string;
  providerEventId: string | null;
  trackingId: string | null;
  occurredAt: string | null;
  receivedAt: string;
  payload?: Record<string, unknown> | null;
}

const PARCEL_EVENT_LABEL: Record<string, string> = {
  // Seller drop-off claim — evidence the seller asserts, not a carrier
  // scan (the handoff-assertion route never moves orders.status).
  handoff_asserted: 'Dropped off (seller reported)',
  picked_up: 'Picked up by the carrier',
  collection_confirmed: 'Collection confirmed',
  in_transit: 'In transit',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  delivery_failed: 'Delivery failed',
  lost: 'Parcel reported lost',
  damaged: 'Parcel reported damaged',
  returned: 'Returned to sender',
};

const PARCEL_EVENT_TONE: Record<string, OrderTrackingEvent['tone']> = {
  delivery_failed: 'warning',
  lost: 'danger',
  damaged: 'danger',
  returned: 'warning',
};

function humaniseEventType(eventType: string): string {
  return eventType
    .replace(/[_-]+/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());
}

function mapParcelEvent(e: ParcelEventApi): OrderTrackingEvent {
  const payload = e.payload ?? null;
  const location =
    payload && typeof payload.location === 'string' ? payload.location : null;
  const detail =
    payload && typeof payload.description === 'string'
      ? payload.description
      : payload && typeof payload.detail === 'string'
        ? payload.detail
        : null;
  return {
    id: String(e.id),
    at: e.occurredAt ?? e.receivedAt,
    label: PARCEL_EVENT_LABEL[e.eventType] ?? humaniseEventType(e.eventType),
    detail,
    location,
    tone: PARCEL_EVENT_TONE[e.eventType] ?? 'normal',
  };
}

/** GET /orders/:orderId/parcel/events — participant-gated carrier scans. */
export async function fetchParcelEvents(
  orderId: string,
  signal?: AbortSignal,
): Promise<ParcelEventsResult> {
  const payload = await fetchJson<{
    ok: boolean;
    source?: ParcelEventsResult['source'];
    order?: ParcelEventsResult['order'];
    items?: ParcelEventApi[];
  }>(`/orders/${encodeURIComponent(orderId)}/parcel/events`, undefined, { signal });
  return {
    source: payload.source ?? 'orders_status_only',
    order: payload.order ?? null,
    events: (payload.items ?? []).map(mapParcelEvent),
  };
}

// ── Buyer protection (commerceApi.ts fetchBuyerProtection/createClaim) ───────
//
// GET /orders/:orderId/protection is buyer-gated; claim amounts travel in
// minor units (pence) on the wire.

export interface BuyerProtectionClaim {
  ticketId: string;
  topicId: string;
  /** Server-rendered human label — display it directly. */
  topicLabel: string;
  status: string;
  createdAt: string;
}

export interface BuyerProtectionInfo {
  orderId: string;
  /** Protection fee the buyer paid, in pence. */
  feeGbpMinor: number;
  status: 'covered' | 'not_covered';
  /** Coverage cap in pence — the server caps at £500. */
  coverageAmountGbpMinor: number;
  eligibleUntil: string;
  claims: BuyerProtectionClaim[];
}

export async function fetchOrderProtection(
  orderId: string,
  signal?: AbortSignal,
): Promise<BuyerProtectionInfo | null> {
  const payload = await fetchJson<{ ok: boolean; protection?: BuyerProtectionInfo }>(
    `/orders/${encodeURIComponent(orderId)}/protection`,
    undefined,
    { signal },
  );
  return payload.ok ? (payload.protection ?? null) : null;
}

/** POST /orders/:orderId/protection/claim — opens a buyer-protection case.
 *  Idempotent server-side per open claim; the replayed ticket returns. */
export async function createProtectionClaim(
  orderId: string,
  input: { reason: string; description: string; evidenceUrls?: string[] },
): Promise<{ ticketId: string; status: string; createdAt: string }> {
  const payload = await fetchJson<{
    ok: boolean;
    claim: { ticketId: string; status: string; createdAt: string };
  }>(`/orders/${encodeURIComponent(orderId)}/protection/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return payload.claim;
}

// ── Wallet (walletsApi.ts snapshot shape) ────────────────────────────────────

interface WalletSnapshotApi {
  ok?: boolean;
  snapshot?: {
    userId?: string;
    balanceGbp?: number;
    availableGbp?: number;
    pendingGbp?: number;
    currency?: string;
    updatedAt?: string;
  };
  payoutSummary?: {
    currentPendingWithdrawalGbp?: number;
    cumulativeWithdrawnGbp?: number;
  };
}

export async function fetchWalletSnapshot(
  userId: string,
  signal?: AbortSignal,
): Promise<WalletAccount | null> {
  const payload = await fetchJson<WalletSnapshotApi>(
    `/wallets/${encodeURIComponent(userId)}/snapshot`,
    undefined,
    { signal },
  );
  const s = payload.snapshot;
  if (!s) return null;
  return {
    userId: s.userId ?? userId,
    balanceGbp: s.balanceGbp ?? 0,
    availableGbp: s.availableGbp ?? 0,
    pendingGbp: s.pendingGbp ?? 0,
    currentPendingWithdrawalGbp: payload.payoutSummary?.currentPendingWithdrawalGbp ?? 0,
    cumulativeWithdrawnGbp: payload.payoutSummary?.cumulativeWithdrawnGbp ?? 0,
    currency: s.currency ?? 'GBP',
  };
}

// ── Ledger-backed wallet balances (walletApi.ts getSellerWalletBalances) ─────
//
// GET /users/:id/wallet/balances is the canonical money read: available,
// escrow-pending and rolling-reserve figures are computed server-side from
// ledger_entries — unlike /wallets/:id/snapshot, whose balanceGbp blob is
// client-asserted. A failed read must surface as an error to the caller,
// never collapse to £0.

export interface WalletPendingBalanceItem {
  orderId: string;
  listingTitle: string | null;
  amountGbp: number;
  orderStatus: string;
  deliveredAt: string | null;
  releaseScheduledAt: string | null;
}

export interface WalletLedgerBalances {
  availableGbp: number;
  pendingGbp: number;
  heldInReserveGbp: number;
  /** GBP held by delivery exceptions — neither available nor on the
   *  pending release schedule. Its own ledger state, never folded into
   *  pending or available. */
  exceptionHeldGbp: number;
  /** Orders behind the exception hold — null when the read doesn't
   *  report it (unknown beats a fabricated count). */
  exceptionHeldCount: number | null;
  pendingBreakdown: WalletPendingBalanceItem[];
}

interface WalletBalancesApi {
  ok: true;
  balances: {
    availableGbp: number;
    pendingGbp: number;
    heldInReserveGbp: number;
    exceptionHeldGbp: number;
  };
  exceptionHeldCount?: number;
  pendingBreakdown: WalletPendingBalanceItem[];
}

/** Ledger-backed seller balances — throws on failure; callers must carry a
 *  balance-error state rather than render £0.00. */
export async function fetchWalletBalances(
  userId: string,
  signal?: AbortSignal,
): Promise<WalletLedgerBalances> {
  const payload = await fetchJson<WalletBalancesApi>(
    `/users/${encodeURIComponent(userId)}/wallet/balances`,
    undefined,
    { signal },
  );
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value);
  const invalidResponse = (): never => {
    throw new ApiRequestError('Wallet balances are unavailable: invalid response', undefined, {
      code: 'INVALID_WALLET_BALANCES_RESPONSE',
    });
  };
  if (
    !isRecord(payload) || payload.ok !== true || !isRecord(payload.balances) ||
    !(['availableGbp', 'pendingGbp', 'heldInReserveGbp', 'exceptionHeldGbp'] as const).every((field) =>
      typeof payload.balances[field] === 'number' && Number.isFinite(payload.balances[field]),
    ) || !Array.isArray(payload.pendingBreakdown)
  ) {
    invalidResponse();
  }
  const pendingBreakdown = payload.pendingBreakdown.map((row) => {
    if (
      !isRecord(row) || typeof row.orderId !== 'string' || !row.orderId.trim() ||
      typeof row.orderStatus !== 'string' || !row.orderStatus.trim() ||
      typeof row.amountGbp !== 'number' || !Number.isFinite(row.amountGbp) ||
      !['listingTitle', 'deliveredAt', 'releaseScheduledAt'].every((field) =>
        row[field] == null || typeof row[field] === 'string',
      )
    ) {
      invalidResponse();
    }
    return {
      orderId: row.orderId,
      listingTitle: row.listingTitle ?? null,
      amountGbp: row.amountGbp,
      orderStatus: row.orderStatus,
      deliveredAt: row.deliveredAt ?? null,
      releaseScheduledAt: row.releaseScheduledAt ?? null,
    };
  });
  return {
    availableGbp: payload.balances.availableGbp,
    pendingGbp: payload.balances.pendingGbp,
    heldInReserveGbp: payload.balances.heldInReserveGbp,
    exceptionHeldGbp: payload.balances.exceptionHeldGbp,
    // The count is metadata, not money — absent stays null (unknown),
    // never a fabricated zero-order claim.
    exceptionHeldCount:
      typeof payload.exceptionHeldCount === 'number' &&
      Number.isFinite(payload.exceptionHeldCount)
        ? payload.exceptionHeldCount
        : null,
    pendingBreakdown,
  };
}

export interface WalletPayoutSummary {
  currentPendingWithdrawalGbp: number;
  cumulativeWithdrawnGbp: number;
}

/**
 * Server-computed payout summary (the `withdrawal_pending` ledger account +
 * cumulative withdrawals). It rides on the snapshot endpoint — the
 * client-asserted `snapshot` blob is deliberately ignored here. Returns null
 * on any failure or when no snapshot row exists: an in-flight payout is
 * surfaced only on positive knowledge, never guessed.
 */
export async function fetchWalletPayoutSummary(
  userId: string,
  signal?: AbortSignal,
): Promise<WalletPayoutSummary | null> {
  try {
    const payload = await fetchJson<WalletSnapshotApi>(
      `/wallets/${encodeURIComponent(userId)}/snapshot`,
      undefined,
      { signal },
    );
    const s = payload.payoutSummary;
    if (!s) return null;
    return {
      currentPendingWithdrawalGbp: s.currentPendingWithdrawalGbp ?? 0,
      cumulativeWithdrawnGbp: s.cumulativeWithdrawnGbp ?? 0,
    };
  } catch {
    return null;
  }
}
