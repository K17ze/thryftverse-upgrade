import { fetchJson, parseApiError } from '../lib/apiClient';
import type {
  DispatchExtension,
  FulfilmentSnapshot,
  OrderAuthentication,
  OrderAuthenticationStatus,
  OrderCheckoutPayload,
  OrderDetailPayload,
  OrderDetailResponse,
  OrderListItem,
  OrderLedgerEntry,
  OrderParcelEvent,
  OrderParcelEventsResponse,
  OrderReturnCaseSummary,
  OrderReturnPolicySnapshot,
  OrderSaleReceipt,
  OrderSellerPolicySnapshot,
  OrderVerificationBuyerDecision,
  OrderVerificationPointers,
  OrderVerificationRecord,
  OrderVerificationVerdict,
  PostageBreakdown,
  PostageModel,
  SaleReceiptClipStatus,
  SaleReceiptTimelineEntry,
  UserOrdersResponse,
  CreateOrderResponse,
} from '../../../packages/contracts/orders';
import type { CheckoutReviewTree } from '../../../packages/contracts/checkoutReview';

// The order wire contract lives in packages/contracts/orders — re-exported
// here so existing imports keep working while the canonical types are the
// single source of truth (backend serializeCheckoutOrder + the
// GET /orders/:orderId and GET /users/:userId/orders projections in
// backend/api/src/index.ts).
export type {
  DispatchExtension,
  FulfilmentSnapshot,
  OrderAuthentication,
  OrderAuthenticationStatus,
  OrderLedgerEntry,
  OrderParcelEvent,
  OrderReturnCaseSummary,
  OrderSaleReceipt,
  OrderVerificationBuyerDecision,
  OrderVerificationRecord,
  OrderVerificationVerdict,
  PostageBreakdown,
  PostageModel,
  SaleReceiptClipStatus,
  SaleReceiptTimelineEntry,
};

export interface CommerceAddress {
  id: number;
  userId: string;
  name: string;
  // Address lines
  streetAddress: string;      // Primary street address (mapped from backend `street`)
  apartment?: string;         // Apartment, suite, unit, floor (not stored by backend)
  // Location hierarchy
  city: string;               // City / Town / Village
  region?: string;            // State (US), Province (CA), County (UK), etc. (not stored by backend)
  postalCode: string;         // ZIP/Postcode/PIN (mapped from backend `postcode`)
  countryCode: string;        // ISO 3166-1 alpha-2 (not stored by backend)
  country: string;            // Display name (not stored by backend)
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

// Backend address row shape (what the API actually returns)
interface BackendAddressRow {
  id: number;
  userId: string;
  name: string;
  street: string;
  city: string;
  postcode: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

// Map backend response to frontend CommerceAddress
function mapBackendAddress(row: BackendAddressRow): CommerceAddress {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    streetAddress: row.street,
    apartment: undefined,
    city: row.city,
    region: undefined,
    postalCode: row.postcode,
    countryCode: '',
    country: '',
    isDefault: row.isDefault,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export interface CommercePaymentMethod {
  id: number;
  userId: string;
  provider: 'stripe';
  providerCustomerId: string;
  providerPaymentMethodId: string;
  type: 'card' | 'apple_pay' | 'google_pay' | 'bank_account';
  brand: string;
  last4: string;
  expiryMonth: number;
  expiryYear: number;
  label: string;
  details: string;
  isDefault: boolean;
  status: 'active';
  redisplayConsent: string;
  walletType?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StripeSetupSheetConfiguration {
  provider: 'stripe';
  setupIntentId: string;
  setupIntentClientSecret: string;
  customerId: string;
  customerSessionClientSecret: string;
  publishableKey: string;
  merchantDisplayName: string;
  returnUrl: string;
}

export interface StripeOrderSheetConfiguration {
  provider: 'stripe';
  orderId: string;
  paymentIntentClientSecret: string;
  customerId: string;
  customerSessionClientSecret: string;
  publishableKey: string;
  merchantDisplayName: string;
  merchantCountryCode: string;
  currency: string;
  returnUrl: string;
  applePayEnabled: boolean;
  googlePayEnabled: boolean;
}

/**
 * The order payload as this app consumes it — a union of the two backend
 * projections:
 *
 *  - POST /orders (+ idempotent replays, PATCH /orders/:id/checkout) emits
 *    `OrderCheckoutPayload` (serializeCheckoutOrder).
 *  - GET /orders/:orderId emits `OrderDetailPayload` — the same columns plus
 *    party joins, deadlines, escrow projection and reservation state.
 *
 * Neither projection emits `listingTitle`/`listingImageUrl` (those are
 * list-projection fields on GET /users/:userId/orders), so they stay
 * optional here — an honest absence the UI must tolerate, matching how the
 * wire actually behaves. Detail-only fields are optional because the
 * checkout payload never carries them.
 */
export type CommerceOrder = Omit<OrderCheckoutPayload, 'verificationRequested'> &
  Partial<Omit<OrderDetailPayload, keyof OrderCheckoutPayload | 'reservationExpired'>> &
  OrderVerificationPointers & {
    /** createOrder folds the POST `checkout.expired` answer in here — null
     *  means "the server did not say", distinct from a live `false`. */
    reservationExpired?: boolean | null;
    /** Listing display fields. Neither the checkout nor the detail order
     *  payload emits them (they are list-projection fields); the service
     *  boundary normalises absence to '' / null so consumers keep the
     *  non-optional shape they were written against — falsy, never a
     *  fabricated title. */
    listingTitle: string;
    listingImageUrl: string | null;
  };

export interface ShippingQuoteItem {
  /** Same snapshot persisted with this quote and carried into its order. */
  sellerPolicySnapshot?: OrderSellerPolicySnapshot | null;
  /** The listing's resolved return policy frozen into this quote — the
   *  checkout trust row renders this verbatim instead of a universal
   *  claim. Absent on quotes minted before the field existed. */
  returnPolicy?: OrderReturnPolicySnapshot | null;
  quoteId: string | null;
  quoteHash: string | null;
  expiresAt: string | null;
  carrierId: string;
  label: string;
  priceFromGbp: number;
  /**
   * W30-A: what the buyer's order would actually bill for postage — 0
   * when the listing is seller-covered (shippingPayer 'seller').
   * priceFromGbp stays the carrier's label price. Optional: absent on
   * quotes minted before postage model v2.
   */
  buyerPostageGbp?: number;
  /** W30-A: the listing's postage payer at quote time — rides inside the
   *  quote hash so a seller re-flag produces a different quote. */
  shippingPayer?: 'buyer' | 'seller' | null;
  etaMinDays: number;
  etaMaxDays: number;
  tracking: boolean;
  live: boolean;
  source: 'live' | 'fallback';
  metadata: Record<string, unknown>;
}

export interface ServiceabilityCarrier {
  id: string;
  label: string;
  priceFromGbp: number;
  etaMinDays: number;
  etaMaxDays: number;
  tracking: boolean;
  liveConfigured: boolean;
}

export interface ShippingServiceabilityResponse {
  ok: true;
  capabilities: {
    countryCluster: string;
    countryCode: string;
    effectiveCountryCode: string;
    policyVersion: string;
  };
  serviceability: {
    fromPostcode: string | null;
    toPostcode: string | null;
    serviceable: boolean;
  };
  carriers: ServiceabilityCarrier[];
}

interface ListAddressesResponse {
  ok: true;
  items: BackendAddressRow[];
}

interface CreateAddressResponse {
  ok: true;
  item: BackendAddressRow;
}

interface ListPaymentMethodsResponse {
  ok: true;
  items: CommercePaymentMethod[];
}

export interface ShippingQuoteResponse {
  ok: true;
  source: 'live' | 'fallback' | 'unavailable';
  originPostcode: string;
  destinationPostcode: string;
  recommendedQuote: ShippingQuoteItem | null;
  quotes: ShippingQuoteItem[];
  /** D2 v1 — the server-composed review-section component tree, emitted
   *  additively behind the backend's CHECKOUT_REVIEW_TREE_ENABLED flag.
   *  Absent entirely when the flag is off (the default): clients render
   *  today's client-composed path. Unknown componentIds fail closed in the
   *  client registry (skip + log), so an older client never breaks on a
   *  newer tree. */
  reviewTree?: CheckoutReviewTree;
}

export interface PaymentIntentStatusResponse {
  /** Server intent id — the backend serializer emits `id` (payment_intents.id). */
  id: string;
  gatewayId: string;
  channel?: string;
  orderId?: string | null;
  status: string;
  clientSecret: string | null;
  nextActionUrl: string | null;
  providerStatus?: string | null;
  failureCode?: string | null;
  failureMessage?: string | null;
}

/**
 * Result of POST /payments/intents.
 *
 * `idempotent: true` means the server returned an EXISTING intent — either
 * an idempotency-key replay or the intent already bound to the order
 * (order-payment-binding rule: one intent per order). Callers must read
 * `intent.status`/`intent.gatewayId` rather than assuming a usable
 * `clientSecret`: a bound intent can be in-flight, terminal, or on a
 * different gateway (e.g. a failed oneze_internal intent replayed to a
 * card-payment request).
 */
export interface CreatePaymentIntentResult {
  intent: PaymentIntentStatusResponse;
  idempotent: boolean;
}

/**
 * One row of GET /users/:userId/orders — the canonical `OrderListItem`
 * projection plus the client-side `quantity` hint (the list serializer does
 * not emit it today; kept optional so surfaces that derive it locally still
 * compile — it is never rendered as a badge when absent).
 */
export type CommerceUserOrder = OrderListItem & { quantity?: number };

type ListOrdersResponse = Omit<UserOrdersResponse, 'items'> & {
  items: CommerceUserOrder[];
};

export interface ListUserOrdersParams {
  role?: 'buyer' | 'seller' | 'all';
  status?: string;
  classification?: 'needs_action' | 'active' | 'completed' | 'cancelled' | 'to_review';
  query?: string;
  year?: number;
  cursor?: string;
  limit?: number;
  /** 'work' = the seller's dispatch queue (first page only — the server
   *  rejects cursors on it): paid orders lead by effective ship-by. */
  sort?: 'recent' | 'work';
}

export interface ListUserOrdersResult {
  items: CommerceUserOrder[];
  nextCursor: string | null;
  needsActionCount: number | null;
}

type ListOrderParcelEventsResponse = OrderParcelEventsResponse;

export interface CreateAddressInput {
  name: string;
  streetAddress: string;
  apartment?: string;
  city: string;
  region?: string;
  postalCode: string;
  countryCode: string;
  country: string;
  isDefault?: boolean;
}

export interface CreateOrderInput {
  buyerId: string;
  listingId: string;
  idempotencyKey: string;
  shippingQuoteId: string;
  /**
   * Units to buy (migration 392). The server validates this against
   * `listings.quantity_available` under a row lock and rejects with 409
   * `INSUFFICIENT_STOCK`; it also prices the order (unit price × quantity) from
   * the quote. Omitted → 1, which is what a unique listing always is.
   */
  quantity?: number;
  addressId?: number;
  paymentMethodId?: number;
  /** When 'oneze_internal', the order will be paid via the buyer's 1ZE wallet */
  paymentGatewayId?: string;
  platformChargeGbp?: number;
  buyerProtectionFeeGbp?: number;
  postageFeeGbp?: number;
  shippingCarrierId?: string;
  /** Wallet balance to debit (GBP) — when > 0, the order uses split-tender */
  walletDebitGbp?: number;
  /**
   * Item verification add-on — the buyer asks Thryft to run the listing
   * through the authentication pipeline. No fee is charged; persisted as
   * orders.verification_requested.
   */
  verificationRequested?: boolean;
  /**
   * W26-B bundle context — the same-seller sibling listing ids this
   * checkout intends to buy together (the listingId itself may be
   * included; the server dedupes). The server prices the seller's
   * published bundle discount only when durable purchase evidence
   * exists for the siblings (a 'created' sibling order with a live
   * reservation, or a settled sibling order inside the session
   * window), so declaring ids can never manufacture a discount.
   * Omitted → single-item order, no bundle evaluation.
   */
  bundleListingIds?: string[];
  /**
   * Seller coupon (migrations 428/429) — the buyer-applied discount code.
   * The server validates state, floor and use-cap inside the create
   * transaction and counts the use atomically; a rejection (expired,
   * inactive, exhausted, below-minimum) fails the order with the coupon's
   * own fail-closed code. Mobile checkout creates ONE order per session,
   * so the applied code rides it directly.
   */
  couponCode?: string;
  /**
   * Delivery note (migration 431) — the buyer's optional instruction to the
   * seller (TikTok Shop delivery-instruction grammar, OBSERVED via REA).
   * Capped at 280 characters (the server's char_length ceiling and the
   * client counter agree); part of the request identity, so a changed note
   * re-keys the order instead of mutating a placed one. Omitted → no note.
   */
  deliveryNote?: string;
}

export interface ShippingQuoteInput {
  buyerId: string;
  listingId?: string;
  sellerId?: string;
  addressId?: number;
  originPostcode?: string;
  destinationPostcode?: string;
  preferredCarrierId?: string;
  parcelWeightKg?: number;
  declaredValueGbp?: number;
}

export interface ShippingServiceabilityInput {
  buyerId?: string;
  countryCode?: string;
  residencyCountryCode?: string | null;
}

export async function listUserAddresses(userId: string): Promise<CommerceAddress[]> {
  const payload = await fetchJson<ListAddressesResponse>(`/users/${encodeURIComponent(userId)}/addresses`);
  return payload.items.map(mapBackendAddress);
}

export async function createUserAddress(
  userId: string,
  input: CreateAddressInput
): Promise<CommerceAddress> {
  // Map frontend field names to backend field names
  const backendInput = {
    name: input.name,
    street: input.streetAddress,
    city: input.city,
    postcode: input.postalCode,
    isDefault: input.isDefault ?? false,
  };
  const payload = await fetchJson<CreateAddressResponse>(
    `/users/${encodeURIComponent(userId)}/addresses`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(backendInput),
    }
  );

  return mapBackendAddress(payload.item);
}

export async function deleteUserAddress(userId: string, addressId: number): Promise<void> {
  await fetchJson<{ ok: true }>(
    `/users/${encodeURIComponent(userId)}/addresses/${addressId}`,
    { method: 'DELETE' }
  );
}

export async function listUserPaymentMethods(userId: string): Promise<CommercePaymentMethod[]> {
  void userId;
  const payload = await fetchJson<ListPaymentMethodsResponse>(
    '/v2/payments/methods'
  );
  return payload.items;
}

export async function createStripeSetupSheet(
  idempotencyKey: string
): Promise<StripeSetupSheetConfiguration> {
  return fetchJson<StripeSetupSheetConfiguration & { ok: true }>(
    '/v2/payments/setup-intents',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idempotencyKey }),
    }
  );
}

export async function createStripeOrderSheet(
  orderId: string
): Promise<StripeOrderSheetConfiguration> {
  return fetchJson<StripeOrderSheetConfiguration & { ok: true }>(
    `/v2/payments/orders/${encodeURIComponent(orderId)}/sheet`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }
  );
}

// NOTE: POST /users/:userId/payment-methods was removed — the backend
// permanently returns 410 TOKENISED_PAYMENT_METHOD_REQUIRED. New payment
// methods are tokenised via createStripeSetupSheet (POST
// /v2/payments/setup-intents) + provider-hosted collection.

export async function setDefaultUserPaymentMethod(providerPaymentMethodId: string): Promise<CommercePaymentMethod[]> {
  const payload = await fetchJson<ListPaymentMethodsResponse>(
    `/v2/payments/methods/${encodeURIComponent(providerPaymentMethodId)}/default`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }
  );
  return payload.items;
}

export async function deleteUserPaymentMethod(
  userId: string,
  providerPaymentMethodId: string
): Promise<void> {
  void userId;
  await fetchJson<{ ok: true }>(
    `/v2/payments/methods/${encodeURIComponent(providerPaymentMethodId)}`,
    { method: 'DELETE' }
  );
}
export async function createOrder(input: CreateOrderInput): Promise<CommerceOrder> {
  const payload = await fetchJson<CreateOrderResponse>('/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });

  // Fold the reservation deadline and the server's answer about it into the
  // order shape — the checkout block is order metadata, not a separate
  // resource the caller should have to track. The POST payload is the
  // checkout projection; reservationExpired only exists on the detail
  // projection, so read it defensively.
  const order = payload.order as OrderCheckoutPayload & Partial<OrderDetailPayload>;
  return {
    ...order,
    checkoutExpiresAt: payload.checkout?.expiresAt ?? order.checkoutExpiresAt ?? null,
    reservationExpired: payload.checkout?.expired ?? order.reservationExpired ?? null,
    listingTitle: (order as { listingTitle?: string }).listingTitle ?? '',
    listingImageUrl: (order as { listingImageUrl?: string | null }).listingImageUrl ?? null,
  };
}

/* ─── Seller coupon (migrations 428/429) ─── */

export interface CouponRedemption {
  code: string;
  discountPct: number;
  discountGbp: number;
  minSubtotalGbp: number | null;
}

/**
 * POST /coupons/redeem — the checkout's validation seam (eBay coupon
 * grammar, OBSERVED via REA). The server answers its own fail-closed code
 * (COUPON_NOT_FOUND / INACTIVE / EXPIRED / EXHAUSTED / BELOW_MINIMUM) with
 * user-facing copy — the thrown message IS that copy, never re-worded.
 * Validation never consumes a use; the order-creation transaction counts it.
 */
export async function redeemCoupon(
  code: string,
  subtotalGbp: number,
): Promise<CouponRedemption> {
  const payload = await fetchJson<{
    ok: boolean;
    code?: string;
    discountPct?: number;
    discountGbp?: number;
    minSubtotalGbp?: number | null;
    error?: string;
  }>('/coupons/redeem', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, subtotalGbp }),
  });
  if (!payload.ok) {
    throw new Error(payload.error ?? 'That code is not valid');
  }
  return {
    code: payload.code ?? code.toUpperCase(),
    discountPct: payload.discountPct ?? 0,
    discountGbp: payload.discountGbp ?? 0,
    minSubtotalGbp: payload.minSubtotalGbp ?? null,
  };
}

export async function completeOrderCheckout(
  orderId: string,
  input: {
    addressId: number;
    paymentMethodId?: number;
    shippingQuoteId: string;
    shippingCarrierId: string;
    /** Item verification add-on flag; omitted preserves the stored value. */
    verificationRequested?: boolean;
  }
): Promise<{
  orderId: string;
  checkout: {
    subtotalGbp: number;
    platformChargeGbp: number;
    postageFeeGbp: number;
    /** W30-A: the re-priced postage classification + group breakdown. */
    postageModel?: PostageModel;
    postage?: PostageBreakdown | null;
    totalGbp: number;
    quoteVersion: string;
    quoteHash: string;
    verificationRequested?: boolean;
  };
}> {
  const payload = await fetchJson<{
    ok: true;
    orderId: string;
    checkout: {
      subtotalGbp: number;
      platformChargeGbp: number;
      postageFeeGbp: number;
      postageModel?: PostageModel;
      postage?: PostageBreakdown | null;
      totalGbp: number;
      quoteVersion: string;
      quoteHash: string;
      verificationRequested?: boolean;
    };
  }>(`/orders/${encodeURIComponent(orderId)}/checkout`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return {
    orderId: payload.orderId,
    checkout: payload.checkout,
  };
}

export async function getOrder(orderId: string): Promise<CommerceOrder> {
  const payload = await fetchJson<OrderDetailResponse>(`/orders/${encodeURIComponent(orderId)}`);
  // The detail projection does not join listing display fields — normalise
  // absence to the falsy values consumers already fall back on.
  const order = payload.order as OrderDetailPayload & {
    listingTitle?: string;
    listingImageUrl?: string | null;
  };
  return {
    ...order,
    listingTitle: order.listingTitle ?? '',
    listingImageUrl: order.listingImageUrl ?? null,
  };
}

export async function getOrderParcelEvents(orderId: string): Promise<OrderParcelEvent[]> {
  const payload = await fetchJson<ListOrderParcelEventsResponse>(
    `/orders/${encodeURIComponent(orderId)}/parcel/events`
  );
  return payload.items;
}

// ── Order authentication (verification pipeline) ──────────────────────────
//
// OrderAuthenticationStatus / OrderAuthentication are re-exported from
// packages/contracts/orders — the canonical pipeline projection.

export async function getOrderAuthentication(
  orderId: string
): Promise<OrderAuthentication> {
  const payload = await fetchJson<{ ok: true; authentication: OrderAuthentication }>(
    `/orders/${encodeURIComponent(orderId)}/authentication`
  );
  return payload.authentication;
}

// ── Post-purchase verification record + buyer decision ──────────────────────
//
// `GET /orders/:id/verification` is the record behind the authentication
// pipeline: path, method, verdict and the buyer-decision window. The two
// decision writes open only while a `differs_*` verdict is recorded and its
// window is open; both are idempotent and answer 409 VERIFICATION_NO_WINDOW
// when there is nothing to decide. Without these, a mobile buyer could read
// that an item differs from its listing but could not accept it or ask for the
// refund inside the window — the decision existed only in the browser.

// OrderVerificationVerdict / OrderVerificationBuyerDecision /
// OrderVerificationRecord are re-exported from packages/contracts/orders.

interface OrderVerificationWire {
  recordId?: string;
  id?: string;
  path?: string;
  status?: string;
  method?: string | null;
  verdict?: string | null;
  verdictNotes?: string | null;
  authenticityResult?: string | null;
  buyerDecisionDueAt?: string | null;
  buyerDecision?: string | null;
  buyerDecidedAt?: string | null;
  certificateId?: string | null;
  dispatchReleasedAt?: string | null;
}

function mapOrderVerification(v: OrderVerificationWire): OrderVerificationRecord | null {
  const recordId = v.recordId ?? v.id;
  if (!recordId) return null;
  const path = v.path === 'pre_verified' ? 'pre_verified' : 'remote_check';
  return {
    recordId,
    path,
    status: v.status ?? 'unknown',
    method: v.method ?? null,
    verdict: (v.verdict as OrderVerificationVerdict | null | undefined) ?? null,
    verdictNotes: v.verdictNotes ?? null,
    authenticityResult:
      (v.authenticityResult as OrderVerificationRecord['authenticityResult']) ?? null,
    buyerDecisionDueAt: v.buyerDecisionDueAt ?? null,
    buyerDecision: (v.buyerDecision as OrderVerificationBuyerDecision | null | undefined) ?? null,
    buyerDecidedAt: v.buyerDecidedAt ?? null,
    certificateId: v.certificateId ?? null,
    dispatchReleasedAt: v.dispatchReleasedAt ?? null,
  };
}

/**
 * GET /orders/:id/verification — the verification record, or null when the
 * order has none. A 403 (not a party) or 404 is an absence verdict, so the
 * section stays hidden instead of inventing a check.
 */
export async function getOrderVerification(
  orderId: string
): Promise<OrderVerificationRecord | null> {
  try {
    const payload = await fetchJson<{ ok?: boolean; verification?: OrderVerificationWire | null }>(
      `/orders/${encodeURIComponent(orderId)}/verification`
    );
    return payload.verification ? mapOrderVerification(payload.verification) : null;
  } catch (err) {
    const parsed = parseApiError(err, 'Could not load the verification record');
    if (parsed.status === 403 || parsed.status === 404) return null;
    throw err;
  }
}

/** POST /orders/:id/verification/accept — buyer accepts a differs_* verdict;
 *  the record verifies and dispatch releases. */
export async function acceptOrderVerification(
  orderId: string
): Promise<OrderVerificationRecord | null> {
  const payload = await fetchJson<{ ok?: boolean; verification?: OrderVerificationWire | null }>(
    `/orders/${encodeURIComponent(orderId)}/verification/accept`,
    { method: 'POST' }
  );
  return payload.verification ? mapOrderVerification(payload.verification) : null;
}

/** POST /orders/:id/verification/request-refund — buyer declines a differs_*
 *  verdict; the record rejects and the refund path opens. */
export async function requestOrderVerificationRefund(
  orderId: string
): Promise<OrderVerificationRecord | null> {
  const payload = await fetchJson<{ ok?: boolean; verification?: OrderVerificationWire | null }>(
    `/orders/${encodeURIComponent(orderId)}/verification/request-refund`,
    { method: 'POST' }
  );
  return payload.verification ? mapOrderVerification(payload.verification) : null;
}

// ── Live sale receipt (W28-A) ────────────────────────────────────────────────
//
// GET /orders/:orderId/sale-receipt is party-gated (buyer, seller, admin)
// and returns the lot's sale-moment timeline plus the bounded clip segment
// inside the show recording. `receipt: null` means the order was not a
// live sale — an honest absence, not an error.

// SaleReceiptClipStatus / SaleReceiptTimelineEntry / OrderSaleReceipt are
// re-exported from packages/contracts/orders — the canonical receipt shape.

/** Resolves null for a non-live order and for a non-party read (403/404) —
 *  the section simply stays hidden; other errors propagate to the caller. */
export async function getOrderSaleReceipt(
  orderId: string
): Promise<OrderSaleReceipt | null> {
  try {
    const payload = await fetchJson<{ ok: boolean; receipt?: OrderSaleReceipt | null }>(
      `/orders/${encodeURIComponent(orderId)}/sale-receipt`
    );
    if (!payload.ok) return null;
    return payload.receipt ?? null;
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 403 || status === 404) return null;
    throw error;
  }
}

// ── Parcel-size recommendation (D5 — Depop shipping parity) ─────────────────
//
// GET /orders/:orderId/parcel-recommendation is seller-gated (admin included)
// and derives a recommended parcel-size band from the listing's recorded
// weight/dimensions, else the category defaults table (lib/parcelRecommendation
// .ts). The result is ALWAYS an estimate — `isRecommendation` is literally
// true so no caller can present the band as a weighed fact, and `reason` is
// one honest sentence the UI shows verbatim.

export type ParcelSizeBand =
  | 'large_letter'
  | 'small_parcel'
  | 'medium_parcel'
  | 'large_parcel';

export type ParcelRecommendationBasis =
  | 'dimensions'
  | 'weight'
  | 'category'
  | 'default';

export interface ParcelRecommendation {
  band: ParcelSizeBand;
  /** Display label, e.g. 'Small parcel'. */
  label: string;
  /** Approximate band ceiling — null when the band has no practical cap. */
  approxMaxWeightKg: number | null;
  /** Human-readable approximate size ceiling, e.g. '45 × 35 × 16 cm'. */
  approxMaxDimsCm: string;
  /** What the estimate was derived from. */
  basis: ParcelRecommendationBasis;
  /** One honest sentence the UI can show verbatim. */
  reason: string;
  /** Literal true — a recommendation from listing data, not a measurement. */
  isRecommendation: true;
}

/** Resolves null for a non-seller read (403) and a missing order (404) — the
 *  row simply stays hidden; other errors propagate to the caller. */
export async function getParcelRecommendation(
  orderId: string
): Promise<ParcelRecommendation | null> {
  try {
    const payload = await fetchJson<{ ok: boolean; recommendation?: ParcelRecommendation | null }>(
      `/orders/${encodeURIComponent(orderId)}/parcel-recommendation`
    );
    if (!payload.ok) return null;
    return payload.recommendation ?? null;
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 403 || status === 404) return null;
    throw error;
  }
}

// ── Order money-movement ledger ───────────────────────────────────────────────
//
// GET /orders/:orderId/ledger is participant-gated (buyer, seller, admin) and
// returns the order's posted double-entry legs — the payment charge, the
// escrow release, refunds and their reversals — keyed by the order. This is
// the itemized money movement behind the order's quote; `items: []` is the
// honest empty projection (the ledger tables may be absent, or nothing has
// posted yet), never a fabricated zero.

/** OrderLedgerEntry is re-exported from packages/contracts/orders — the
 *  canonical projection shape. Resolves null for a non-party read (403/404):
 *  an absence verdict, so the section stays hidden instead of inventing
 *  movements; other errors propagate to the caller. */
export async function getOrderLedger(
  orderId: string
): Promise<OrderLedgerEntry[] | null> {
  try {
    const payload = await fetchJson<{ ok: boolean; items?: OrderLedgerEntry[] }>(
      `/orders/${encodeURIComponent(orderId)}/ledger`
    );
    if (!payload.ok) return null;
    return payload.items ?? [];
  } catch (error) {
    const parsed = parseApiError(error, 'Could not load the order ledger');
    if (parsed.status === 403 || parsed.status === 404) return null;
    throw error;
  }
}

export async function getShippingQuote(input: ShippingQuoteInput): Promise<ShippingQuoteResponse> {
  return fetchJson<ShippingQuoteResponse>('/shipping/quote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function checkShippingServiceability(
  input: ShippingServiceabilityInput
): Promise<ShippingServiceabilityResponse> {
  return fetchJson<ShippingServiceabilityResponse>('/shipping/serviceability', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function createCommercePaymentIntent(
  input: { orderId: string; idempotencyKey: string }
): Promise<CreatePaymentIntentResult> {
  const payload = await fetchJson<{
    ok: true;
    idempotent?: boolean;
    intent: PaymentIntentStatusResponse;
  }>(
    '/payments/intents',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channel: 'commerce',
        orderId: input.orderId,
        idempotencyKey: input.idempotencyKey,
      }),
    }
  );

  return { intent: payload.intent, idempotent: payload.idempotent === true };
}

export interface OnezeCheckoutIntentResult extends CreatePaymentIntentResult {
  /** Server-computed required debit in 1ZE wallet units (1 1ZE = 1000 units). */
  requiredOnezeUnits?: number | null;
  /** Buyer's 1ZE wallet balance echoed back by the server. */
  onezeBalance?: number | null;
}

/**
 * Create a 1ZE wallet checkout payment intent.
 *
 * This posts to /payments/intents with gatewayId: 'oneze_internal', which
 * triggers the internal 1ZE payment flow — the buyer's 1ZE wallet is debited
 * atomically at the at-par rate (1 1ZE ≈ 1 GBP) and the GBP amount is credited
 * to escrow. No Stripe PaymentSheet is needed.
 *
 * Contract: the POST settles synchronously — `intent.status` is 'succeeded'
 * on success; an insufficient wallet rejects with WALLET_INSUFFICIENT_BALANCE
 * carrying requiredOnezeUnits/onezeBalance. Older builds may still return a
 * non-terminal status — callers must treat the response status as the truth
 * and poll GET /payments/intents/:id only as a recovery fallback.
 */
export async function createOnezeCheckoutIntent(
  orderId: string
): Promise<OnezeCheckoutIntentResult> {
  const payload = await fetchJson<{
    ok: true;
    idempotent?: boolean;
    intent: PaymentIntentStatusResponse;
    requiredOnezeUnits?: number | null;
    onezeBalance?: number | null;
  }>(
    '/payments/intents',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channel: 'commerce',
        orderId,
        gatewayId: 'oneze_internal',
        idempotencyKey: `oneze_payment_${orderId}`,
      }),
    }
  );

  return {
    intent: payload.intent,
    idempotent: payload.idempotent === true,
    requiredOnezeUnits: payload.requiredOnezeUnits ?? null,
    onezeBalance: payload.onezeBalance ?? null,
  };
}

export async function getPaymentIntentStatus(intentId: string): Promise<PaymentIntentStatusResponse> {
  const payload = await fetchJson<{ ok: true; intent: PaymentIntentStatusResponse }>(
    `/payments/intents/${encodeURIComponent(intentId)}`
  );

  return payload.intent;
}

export interface ShippingLabelResult {
  /** Server-generated label URL — null when the carrier produced tracking
   *  without a hosted label artifact. */
  shippingLabelUrl: string | null;
  trackingNumber: string | null;
}

/**
 * POST /orders/:id/shipping-label — seller-authenticated, idempotent.
 * The backend contract returns `shipping_label_url` (snake_case); the
 * mapping tolerates camelCase variants so a serializer change cannot
 * silently drop the label.
 */
export async function generateShippingLabel(
  orderId: string,
  carrier?: string
): Promise<ShippingLabelResult> {
  const payload = await fetchJson<{
    ok?: boolean;
    shipping_label_url?: string | null;
    shippingLabelUrl?: string | null;
    labelUrl?: string | null;
    tracking_number?: string | null;
    trackingNumber?: string | null;
  }>(`/orders/${encodeURIComponent(orderId)}/shipping-label`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(carrier ? { carrier } : {}),
  });

  return {
    shippingLabelUrl:
      payload.shipping_label_url ?? payload.shippingLabelUrl ?? payload.labelUrl ?? null,
    trackingNumber: payload.tracking_number ?? payload.trackingNumber ?? null,
  };
}

export async function listUserOrders(
  userId: string,
  params: ListUserOrdersParams = {}
): Promise<ListUserOrdersResult> {
  const searchParams = new URLSearchParams();
  if (params.role) searchParams.set('role', params.role);
  if (params.status) searchParams.set('status', params.status);
  if (params.classification) searchParams.set('classification', params.classification);
  if (params.query) searchParams.set('query', params.query);
  if (params.year) searchParams.set('year', String(params.year));
  if (params.cursor) searchParams.set('cursor', params.cursor);
  if (params.sort) searchParams.set('sort', params.sort);
  searchParams.set('limit', String(params.limit ?? 20));

  const payload = await fetchJson<ListOrdersResponse>(
    `/users/${encodeURIComponent(userId)}/orders?${searchParams.toString()}`
  );
  return {
    items: payload.items,
    nextCursor: payload.nextCursor ?? null,
    needsActionCount: payload.needsActionCount ?? null,
  };
}

export async function cancelOrder(orderId: string) {
  return fetchJson<{ ok: true; orderId: string; status: string }>(`/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function shipOrder(orderId: string, input?: { trackingNumber?: string; shippingProvider?: string }) {
  return fetchJson<{ ok: true; orderId: string; status: string; trackingNumber: string; shippingProvider: string }>(
    `/orders/${encodeURIComponent(orderId)}/ship`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input ?? {}),
    }
  );
}

/**
 * Integrated shipping handoff assertion.
 *
 * For integrated shipping, the seller's drop-off assertion MUST NOT mutate
 * the canonical order status to 'shipped'. The carrier's first scan is the
 * authoritative event that advances the order to in-transit.
 *
 * This endpoint records the seller's handoff claim (timestamp, label/tracking
 * context) but does NOT change `orders.status`. It is a non-state-advancing
 * event overlay used for reconciliation when carrier scans are delayed.
 *
 * Per P0-1: "Integrated seller handoff does not set shipped."
 */
export async function assertHandoff(
  orderId: string,
  context?: { trackingNumber?: string; shippingProvider?: string; labelUrl?: string }
) {
  return fetchJson<{
    ok: true;
    orderId: string;
    handoffClaimedAt: string;
    /** Canonical order status — unchanged by this call. */
    status: string;
  }>(
    `/orders/${encodeURIComponent(orderId)}/fulfilment/handoff-assertion`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(context ?? {}),
    }
  );
}

/**
 * A clean confirmation completes the order and releases escrow. When a dispute,
 * return, verification hold or unavailable ledger blocks release, the order
 * stays 'delivered' with `escrowHeld: true` and funds move on the settlement sweep.
 */
export type DeliverOrderResult =
  | { ok: true; orderId: string; status: 'completed'; escrowHeld?: undefined }
  | {
      ok: true;
      orderId: string;
      status: 'delivered';
      escrowHeld: true;
      holdReason: 'VERIFICATION_PENDING' | 'OPEN_DISPUTE' | 'LEDGER_UNAVAILABLE';
      message: string;
    };

export async function deliverOrder(orderId: string) {
  return fetchJson<DeliverOrderResult>(`/orders/${encodeURIComponent(orderId)}/deliver`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Seller drop-off code (GET /orders/:orderId/dropoff-code). `codeSource`
 * separates a code the carrier issued from the platform's own order +
 * tracking reference, which no carrier scanner is guaranteed to read.
 */
export interface OrderDropoffCode {
  orderId: string;
  trackingNumber: string;
  carrierId: string | null;
  carrierLabel: string | null;
  codeSource: 'carrier_issued' | 'platform_reference';
  payload: string;
  live: boolean;
  shippingLabelUrl: string | null;
}

export async function getOrderDropoffCode(orderId: string): Promise<OrderDropoffCode> {
  const { ok: _ok, ...code } = await fetchJson<{ ok: true } & OrderDropoffCode>(
    `/orders/${encodeURIComponent(orderId)}/dropoff-code`,
  );
  return code;
}

/* ─── Code-verified in-person handover (local pickup) ─── */

export interface PickupHandoverState {
  orderId: string;
  role: 'buyer' | 'seller';
  status: string;
  /** Buyer only — the code shown at handover; null until issued. */
  code: string | null;
  codeIssued: boolean;
  confirmedAt: string | null;
}

/**
 * GET /orders/:orderId/pickup-handover — eBay secure-local-pickup grammar
 * (OBSERVED via REA on eBay Android 6.279.0.1: BuyerShowCodeActivity /
 * SellerValidateCodeActivity). The buyer's copy lazily carries the issued
 * code; the seller's never does. A 409 (not a pickup order) resolves to null —
 * the caller's card self-hides instead of rendering a dead control.
 */
export async function getPickupHandover(
  orderId: string,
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
    }>(`/orders/${encodeURIComponent(orderId)}/pickup-handover`);
    if (!payload.ok) {
      throw new Error(payload.error ?? 'Pickup handover unavailable');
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
    const parsed = parseApiError(error);
    if (parsed.status === 409) return null;
    throw error;
  }
}

/**
 * POST /orders/:orderId/pickup-handover — the seller confirms the handover by
 * typing the code the buyer shows. Only a server-side code match moves the
 * order to delivered; a wrong code answers 422 and states the mismatch.
 */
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
  }>(`/orders/${encodeURIComponent(orderId)}/pickup-handover`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  if (!payload.ok) {
    throw new Error(payload.error ?? 'The handover could not be confirmed');
  }
  return {
    orderId: payload.orderId ?? orderId,
    confirmedAt: payload.confirmedAt ?? null,
  };
}

/* ─── Dispatch extensions ─── */

export interface DispatchExtensionResult {
  id: string;
  orderId: string;
  days: number;
  proposedShipBy: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: string;
}

/**
 * Seller proposes a dispatch extension (1–30 days). Buyer-only approval —
 * the new ship-by date takes effect only if the buyer accepts. The backend
 * rejects with 409 when an extension is already pending or the order is not
 * in 'paid' status.
 */
export async function proposeDispatchExtension(
  orderId: string,
  days: number,
  note?: string
): Promise<DispatchExtensionResult> {
  const payload = await fetchJson<{ ok: true; extension: DispatchExtensionResult }>(
    `/orders/${encodeURIComponent(orderId)}/dispatch-extension`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(note ? { days, note } : { days }),
    }
  );
  return payload.extension;
}

/**
 * Buyer accepts or declines a pending dispatch extension. On acceptance the
 * response carries the new effective `shipByDate`.
 */
export async function respondDispatchExtension(
  orderId: string,
  accept: boolean,
  extensionId?: string
): Promise<{ extension: DispatchExtensionResult; shipByDate: string | null }> {
  const payload = await fetchJson<{
    ok: true;
    extension: DispatchExtensionResult;
    shipByDate: string | null;
  }>(
    `/orders/${encodeURIComponent(orderId)}/dispatch-extension/respond`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(extensionId ? { accept, extensionId } : { accept }),
    }
  );
  return { extension: payload.extension, shipByDate: payload.shipByDate };
}

export interface UserTransaction {
  id: string;
  type: string;
  lineType: string;
  amount: number;
  currency: string;
  direction: string;
  sourceId: string;
  status: string;
  createdAt: string;
  description: string | null;
}

/** The five named commerce-ledger categories the server filters by — the
 *  same classifier the rendered row label uses (commerceLedgerViewModels),
 *  with 'other' as the exact complement: entries no named category claims. */
export type CommerceLedgerCategory = 'sale' | 'purchase' | 'refund' | 'withdrawal' | 'payout' | 'other';

/** Optional range/category filters on the unified ledger read. Filtering is
 *  SERVER-SIDE: `from`/`to` are date-only bounds (`to` exclusive) and
 *  `category` narrows to one ledger category — a filtered screen reads the
 *  filtered ledger, never a client-side slice of loaded pages that would
 *  read as the whole history. */
export interface UserTransactionFilters {
  /** Inclusive lower bound, `YYYY-MM-DD`. */
  from?: string;
  /** Exclusive upper bound, `YYYY-MM-DD`. */
  to?: string;
  category?: CommerceLedgerCategory;
}

export interface UserTransactionPage {
  ok: true;
  /** Row count FOR THE ACTIVE FILTERS — what the pagination and the export's
   *  coverage disclosure must read against, not a whole-ledger count. */
  total: number;
  /** The account's full date span, unfiltered — what the year selector is
   *  built from. Null on an empty ledger. */
  span: { oldest: string | null; newest: string | null };
  items: UserTransaction[];
}

export async function listUserTransactions(
  userId: string,
  limit = 50,
  offset = 0,
  filters: UserTransactionFilters = {},
): Promise<UserTransactionPage> {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.category) params.set('category', filters.category);
  return fetchJson<UserTransactionPage>(
    `/users/${encodeURIComponent(userId)}/transactions?${params.toString()}`
  );
}

/* ─── Buyer Protection ─── */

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
  feeGbpMinor: number;
  status: 'covered' | 'not_covered';
  coverageAmountGbpMinor: number;
  eligibleUntil: string;
  claims: BuyerProtectionClaim[];
}

export async function fetchBuyerProtection(orderId: string): Promise<BuyerProtectionInfo> {
  const payload = await fetchJson<{ ok: true; protection: BuyerProtectionInfo }>(
    `/orders/${encodeURIComponent(orderId)}/protection`
  );
  return payload.protection;
}

export async function createBuyerProtectionClaim(
  orderId: string,
  input: { reason: string; description: string; evidenceUrls?: string[] }
): Promise<{ ticketId: string; status: string; createdAt: string }> {
  const payload = await fetchJson<{ ok: true; claim: { ticketId: string; status: string; createdAt: string } }>(
    `/orders/${encodeURIComponent(orderId)}/protection/claim`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }
  );
  return payload.claim;
}

/* ─── Policy documents — the server-stated disclosure channel ─── */

export interface PolicyDocument {
  policyKey: string;
  version: number;
  title: string;
  /** Short server-authored statement of what the policy covers. */
  summary: string;
  body: string;
  publishedAt: string | null;
}

/**
 * GET /policies/:policyKey — the published policy document, or null when no
 * published row exists (404 POLICY_NOT_FOUND).
 *
 * This is the client seam of the server-stated copy channel for the
 * disclosure/trust family: protection terms and policy statements render
 * from the published `policy_documents` row (seeded by migration 405 for
 * buyer_protection), never from client copy. Fail-closed (charter §37.5,
 * the same posture as the PDP's protectionPolicy projection): no published
 * row means null, and the calling surface renders no claim — a missing
 * policy never falls back to a hardcoded benefit statement.
 */
export async function fetchPolicyDocument(policyKey: string): Promise<PolicyDocument | null> {
  try {
    const payload = await fetchJson<{ ok: true; policy: PolicyDocument }>(
      `/policies/${encodeURIComponent(policyKey)}`
    );
    return payload.policy;
  } catch (err) {
    const parsed = parseApiError(err, 'Could not load the policy');
    if (parsed.status === 404) return null;
    throw err;
  }
}

/* ─── Seller Analytics ─── */

/**
 * Analytics period — either a preset ('7d' | '30d' | '90d') or a custom
 * date range with inclusive ISO date strings (YYYY-MM-DD).
 */
export type AnalyticsPeriod =
  | '7d'
  | '30d'
  | '90d'
  | { startDate: string; endDate: string };

/**
 * Builds the query-string fragment for an analytics period parameter.
 * Presets emit `period=7d`; custom ranges emit `startDate=…&endDate=…`.
 */
function analyticsPeriodQuery(period: AnalyticsPeriod): string {
  if (typeof period === 'string') {
    return `period=${period}`;
  }
  return `startDate=${encodeURIComponent(period.startDate)}&endDate=${encodeURIComponent(period.endDate)}`;
}

export interface SellerAnalyticsComparison {
  revenueGbpMinor: number;
  netSalesGbpMinor: number | null;
  itemsSold: number;
  totalViews: number;
  totalLikes: number;
  totalSaves: number;
  complete: boolean;
}

export interface SellerAnalyticsTrendPoint {
  /** ISO date string (YYYY-MM-DD) */
  date: string;
  value: number;
}

export interface SellerAnalyticsTrend {
  /** The daily series metric. 'netSales' when the series is net of refunds
   *  and fees (ledger tables present on the backend); 'revenue' (gross) on
   *  the fallback when the ledger is absent. The chart labels itself from
   *  this field — never from a guess about which figure the hero shows. */
  metric: 'revenue' | 'netSales';
  current: SellerAnalyticsTrendPoint[];
  previous: SellerAnalyticsTrendPoint[];
}

export interface SellerAnalyticsFunnel {
  /** null when the impressions source is unavailable — never fabricate 0. */
  impressions: number | null;
  /** Views of recommendation-surfaced listings — the CTR numerator, same
   *  population as `impressions`. null (row suppressed) when the impressions
   *  source is unavailable; absent on backends predating it. */
  recommendationViews?: number | null;
  views: number;
  saves: number;
  offers: number;
  purchases: number;
}

/** Client-declared traffic origin of a listing view (migration 407). */
export type SellerTrafficSource =
  | 'search'
  | 'browse'
  | 'recommendations'
  | 'promotion'
  | 'direct'
  | 'deep_link';

export interface SellerTrafficSourceRow {
  source: SellerTrafficSource;
  /** Views from this source in the current period. */
  views: number;
  /** Views from this source in the previous equal period — comparable only
   *  when `previousPeriodTracked` is true. */
  previousViews: number;
}

export interface SellerAnalyticsTrafficBySource {
  /** Sources with rows in the current OR previous period — a source with no
   *  rows is absent, never a zero row. The screen renders current-view rows. */
  sources: SellerTrafficSourceRow[];
  /** True when the previous period lies entirely at/after source tracking
   *  began — only then are previousViews comparable (no growth delta over
   *  an untracked period). */
  previousPeriodTracked: boolean;
  /** Current-period views whose source was never recorded (pre-migration
   *  rows, clients predating capture). Labels the breakdown's coverage
   *  instead of letting it imply it accounts for every view. */
  unsourcedViews: number;
}

export interface SellerAnalyticsFollowers {
  /** Current follower count — user_follows rows are deleted on unfollow, so
   *  a window-end snapshot is not reconstructible; this is "now". */
  total: number;
  /** Follows created in the period. */
  gained: number;
  /** Unfollows in the period. Always null today: no write path emits
   *  unfollow_seller interactions and the interactions table cannot
   *  represent a seller-targeted event. Suppressed, never asserted as 0. */
  lost: number | null;
}

/** One side of a category benchmark — marketplace or seller. Aggregate
 *  figures only; no per-seller identity exists in this shape. */
export interface CategoryBenchmarkSide {
  soldOrders: number;
  /** Median settled-order subtotal, GBP minor. Null with no sales. */
  medianSoldPriceGbpMinor: number | null;
  /** Settled orders ÷ distinct listings sold. Null with no sales. */
  soldVelocityPerListing: number | null;
}

/** Store-level category positioning ("how you compare"). The window is
 *  fixed (90 days) for BOTH sides regardless of the selected period —
 *  benchmarkWindowDays says so; the client labels the row from it. Null
 *  (row suppressed) when the seller has no categorised inventory or the
 *  category's marketplace sample is below the anonymity floor. */
export interface SellerCategoryBenchmark {
  /** The seller's dominant category — the token as filed. */
  category: string;
  benchmarkWindowDays: number;
  marketplace: CategoryBenchmarkSide;
  seller: CategoryBenchmarkSide;
}

export interface SellerAnalytics {
  totalListings: number;
  activeListings: number;
  totalViews: number;
  totalLikes: number;
  totalSaves: number;
  itemsSold: number;
  revenueGbpMinor: number;
  /** Refunds in the period (GBP minor). Null when ledger tables are absent. */
  refundsGbpMinor: number | null;
  /** Platform fees in the period (GBP minor). Null when ledger tables are absent. */
  feesGbpMinor: number | null;
  /** Net sales = revenue − refunds − fees (GBP minor). Null when ledger is absent. */
  netSalesGbpMinor: number | null;
  /** Data completeness — 'complete' when ledger is available, 'partial' otherwise. */
  completeness: 'complete' | 'partial';
  avgRating: number | null;
  reviewCount: number;
  responseRate: number | null;
  shipWithinDays: number | null;
  totalSales: number | null;
  positiveRatingPct: number | null;
  /** Average Order Value in GBP minor units */
  aovGbpMinor?: number | null;
  /** Percentage of orders from repeat buyers (>= 2 completed orders) */
  repeatBuyerPct?: number | null;
  /** Previous equal-period comparison — always complete (entirely in the past). */
  comparison: SellerAnalyticsComparison;
  /** Daily trend series for current + previous period. */
  trend: SellerAnalyticsTrend;
  /** Conversion funnel: impressions → views → saves → offers → purchases. */
  funnel: SellerAnalyticsFunnel;
  /** Follower growth for the period. Absent/null on backends predating it —
   *  render nothing, never a fabricated zero. */
  followers?: SellerAnalyticsFollowers | null;
  /** Buyer-initiated listing-linked conversations started in the period. */
  inquiries?: number | null;
  /** Per-source traffic breakdown. Absent/null when the backend has not run
   *  migration 407 — the section renders nothing rather than zeros. */
  trafficBySource?: SellerAnalyticsTrafficBySource | null;
  /** Category positioning for the seller's dominant category. Null when
   *  suppressed (no categorised inventory, or marketplace sample below the
   *  anonymity floor) — the row renders nothing, never a fabricated
   *  benchmark. */
  categoryBenchmark?: SellerCategoryBenchmark | null;
}

export async function fetchSellerAnalytics(
  sellerId: string,
  period: AnalyticsPeriod = '30d'
): Promise<SellerAnalytics> {
  const qs = analyticsPeriodQuery(period);
  const payload = await fetchJson<{ ok: true; analytics: SellerAnalytics }>(
    `/sellers/${encodeURIComponent(sellerId)}/analytics?${qs}`
  );
  return payload.analytics;
}

export interface TopPerformerListing {
  id: string;
  title: string;
  priceGbpMinor: number;
  viewsCount: number;
  likesCount: number;
  savedCount: number;
  status: string;
  createdAt: string;
  engagementScore: number;
}

export async function fetchTopPerformers(
  sellerId: string,
  limit: number = 10,
  period: AnalyticsPeriod = '30d'
): Promise<TopPerformerListing[]> {
  const qs = analyticsPeriodQuery(period);
  const payload = await fetchJson<{ ok: true; items: TopPerformerListing[] }>(
    `/sellers/${encodeURIComponent(sellerId)}/analytics/top-performers?limit=${limit}&${qs}`
  );
  return payload.items;
}

export interface NeedsAttentionListing {
  listingId: string;
  title: string;
  coverImageUrl: string | null;
  status: string;
  priceGbp: number;
  category: string | null;
  brand: string | null;
  createdAt: string;
  views: number;
  likes: number;
  offerCount: number;
  reason: string;
  priority: 'high' | 'medium';
}

export async function fetchNeedsAttention(
  sellerId: string,
  limit: number = 5,
  period: AnalyticsPeriod = '30d'
): Promise<NeedsAttentionListing[]> {
  const qs = analyticsPeriodQuery(period);
  const payload = await fetchJson<{ ok: true; items: NeedsAttentionListing[] }>(
    `/sellers/${encodeURIComponent(sellerId)}/analytics/attention?limit=${limit}&${qs}`
  );
  return payload.items;
}

/* ─── Daily Breakdown — real per-day engagement ─── */

export interface DailyBreakdownPoint {
  /** ISO date string (YYYY-MM-DD) */
  date: string;
  views: number;
  likes: number;
  saves: number;
  sales: number;
}

export async function fetchDailyBreakdown(
  sellerId: string,
  period: AnalyticsPeriod = '30d'
): Promise<DailyBreakdownPoint[]> {
  const qs = analyticsPeriodQuery(period);
  const payload = await fetchJson<{ ok: true; days: DailyBreakdownPoint[] }>(
    `/sellers/${encodeURIComponent(sellerId)}/analytics/daily?${qs}`
  );
  return payload.days;
}

/* ─── Listing Analytics — product-specific metrics, funnel, comparables & price history ─── */

export interface ListingAnalyticsComparables {
  sampleSize: number;
  minPrice: number | null;
  medianPrice: number | null;
  maxPrice: number | null;
  /** First sale date in the comp set — freshness window start. Optional:
   * older API responses may omit the window entirely. */
  dateFrom?: string | null;
  /** Last sale date in the comp set — freshness window end. */
  dateTo?: string | null;
}

export interface ListingPriceHistoryEvent {
  previousPrice: number;
  newPrice: number;
  changedAt: string;
}

export interface ListingAnalyticsData {
  listing: {
    id: string;
    title: string;
    priceGbpMinor: number;
    status: string;
    imageUrl: string | null;
    category: string | null;
    brand: string | null;
    condition: string | null;
    createdAt: string;
    soldAt: string | null;
  };
  views: number;
  saves: number;
  offers: number;
  likes: number;
  purchases: number;
  conversionRate: number | null;
  saveRate: number | null;
  intentSignal: 'high_intent_price_friction' | 'low_affinity_photo_needed' | 'healthy_velocity' | 'stale_reach' | null;
  timeOnMarketDays: number;
  priceHistory: ListingPriceHistoryEvent[];
  comparables: ListingAnalyticsComparables | null;
  period: string;
}

export async function fetchListingAnalytics(
  sellerId: string,
  listingId: string,
  period: AnalyticsPeriod = '30d'
): Promise<ListingAnalyticsData> {
  const qs = analyticsPeriodQuery(period);
  const payload = await fetchJson<{ ok: true; analytics: ListingAnalyticsData }>(
    `/sellers/${encodeURIComponent(sellerId)}/analytics/listing/${encodeURIComponent(listingId)}?${qs}`
  );
  return payload.analytics;
}

export interface PriceAdjustResult {
  ok: boolean;
  listingId: string;
  previousPriceGbp: number;
  newPriceGbp: number;
  changedAt: string;
}

export async function adjustListingPrice(
  sellerId: string,
  listingId: string,
  newPriceGbp: number
): Promise<PriceAdjustResult> {
  return await fetchJson<PriceAdjustResult>(
    `/sellers/${encodeURIComponent(sellerId)}/listings/${encodeURIComponent(listingId)}/price-adjust`,
    {
      method: 'POST',
      body: JSON.stringify({ newPriceGbp }),
    }
  );
}
