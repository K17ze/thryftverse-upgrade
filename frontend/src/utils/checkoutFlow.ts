import type { CapabilityCarrier } from '../services/capabilitiesApi';
import type { ShippingQuoteItem } from '../services/commerceApi';
import { namespaceT } from '../i18n/i18n';
import { resolveEtaWindow } from '../../../packages/domain/orderCapabilities';

export interface CheckoutSavedAddress {
  id?: number;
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

export interface CheckoutSavedPaymentMethod {
  id?: number;
  type: 'card' | 'bank_account' | 'apple_pay' | 'google_pay';
  label: string;
  details?: string;
  isDefault?: boolean;
}

export function isCheckoutReady(
  savedAddress: CheckoutSavedAddress | null | undefined,
  savedPaymentMethod: CheckoutSavedPaymentMethod | null | undefined
) {
  return Boolean(savedAddress && savedPaymentMethod?.id);
}

/**
 * Resolve the item subtotal used for checkout estimates. A hydrated order is
 * authoritative; otherwise ordinary single-listing checkout multiplies the
 * unit price by the selected quantity. Bundle pricing remains server-owned,
 * so its pre-order estimate preserves the existing single-listing preview.
 */
export function resolveCheckoutSubtotalGbp(input: {
  boundOrderSubtotalGbp?: number | null;
  unitPriceGbp?: number | null;
  quantity?: number;
  isBundle?: boolean;
}): number | undefined {
  if (typeof input.boundOrderSubtotalGbp === 'number' && Number.isFinite(input.boundOrderSubtotalGbp)) {
    return input.boundOrderSubtotalGbp;
  }
  if (typeof input.unitPriceGbp !== 'number' || !Number.isFinite(input.unitPriceGbp)) return undefined;
  if (input.isBundle) return input.unitPriceGbp;
  const quantity = typeof input.quantity === 'number' && Number.isFinite(input.quantity)
    ? Math.max(1, Math.floor(input.quantity))
    : 1;
  return Number((input.unitPriceGbp * quantity).toFixed(2));
}

// ── Checkout stage tracking ──────────────────────────────────────────────

export type CheckoutStage =
  | 'idle'
  | 'creating_order'
  | 'opening_payment'
  | 'authenticating'
  | 'awaiting_payment'
  | 'payment_succeeded'
  | 'payment_pending'
  | 'payment_failed'
  | 'unknown_outcome';

/**
 * Returns the authoritative order identifier for a settlement path. Orders
 * created in the current screen take precedence; resumed offer orders have no
 * created-order ref and must retain their route-bound identifier.
 */
export function checkoutSettlementOrderId(
  createdOrderId: string | null | undefined,
  boundOrderId: string | null | undefined
): string {
  return createdOrderId ?? boundOrderId ?? '';
}

/**
 * Payment-progress stage copy, resolved at call time so a locale change
 * mid-checkout still reads in the reader's language. `idle` has no label —
 * the overlay is not mounted before a stage is reached.
 */
export function checkoutStageLabel(stage: CheckoutStage): string {
  if (stage === 'idle') return '';
  const t = namespaceT('commerce');
  switch (stage) {
    case 'creating_order': return t('checkout.stage.creatingOrder');
    case 'opening_payment': return t('checkout.stage.openingPayment');
    case 'authenticating': return t('checkout.stage.authenticating');
    case 'awaiting_payment': return t('checkout.stage.awaitingPayment');
    case 'payment_succeeded': return t('checkout.stage.paymentSucceeded');
    case 'payment_pending': return t('checkout.stage.paymentPending');
    case 'payment_failed': return t('checkout.stage.paymentFailed');
    case 'unknown_outcome': return t('checkout.stage.unknownOutcome');
  }
}

// ── Postage options ──────────────────────────────────────────────────────

export interface CheckoutPostageOption {
  quoteId: string | null;
  carrierId: string | null;
  label: string;
  etaLabel: string;
  priceFromGbp: number;
  /**
   * W30-A: the postage the buyer's order actually bills — 0 when the
   * listing is seller-covered. Absent on carrier-fallback options and
   * quotes minted before postage model v2; fall back to priceFromGbp.
   */
  buyerPostageGbp?: number;
  /** W30-A: the listing's shipping_payer is 'seller' — the buyer's
   *  postage line renders "Free delivery — covered by seller" and the
   *  order writes £0 postage. */
  sellerCovered?: boolean;
  liveQuote: boolean;
  tracking: boolean;
}

/**
 * The pre-quote postage fallback shown while capabilities load. Resolved at
 * call time — a module-level constant would freeze the language active at
 * import and keep answering in it after a locale change.
 */
export function defaultPostageOption(): CheckoutPostageOption {
  const t = namespaceT('commerce');
  return {
    quoteId: null,
    carrierId: null,
    label: t('checkout.postage.defaultLabel'),
    // Same authored range copy the quote ETAs use — "2-3 working days".
    etaLabel: t('checkout.postage.workingDaysRange', { min: 2, max: 3 }),
    priceFromGbp: 2.89,
    liveQuote: false,
    tracking: false,
  };
}

export function unavailableRegionPostageOption(): CheckoutPostageOption {
  const t = namespaceT('commerce');
  return {
    quoteId: null,
    carrierId: null,
    label: t('checkout.shippingNotAvailable'),
    etaLabel: t('checkout.postage.etaUnavailable'),
    priceFromGbp: 0,
    liveQuote: false,
    tracking: false,
  };
}

/** Exact buyer-facing copy for a seller-covered postage line. */
export function sellerCoveredPostageLabel(): string {
  return namespaceT('commerce')('checkout.postage.sellerCovered');
}

/**
 * The shipping fact an offer composer states under its amount field
 * (DEP-035/038: the sheet shows the shipping delta before the CTA so the
 * buyer sees the total-cost implication before submitting). The same rule
 * the PDP dock and purchase sheet already run — seller-covered postage is
 * the one stated fact; a buyer-paid or unqualified listing defers to
 * checkout rather than guessing a number the listing does not carry, and a
 * listing that states neither fact renders no line at all.
 */
export function offerShippingNote(
  shippingPayer: string | null | undefined,
  shippingMethod?: string | null,
): string | null {
  if (shippingPayer === 'seller') return sellerCoveredPostageLabel();
  if (shippingPayer === 'buyer' || shippingMethod) {
    return namespaceT('commerce')('checkout.postage.shippingAtCheckout');
  }
  return null;
}

/**
 * The same fact in the form that fits a label/value row ("Shipping cost"
 * → this). Two shapes exist so one sentence is never squeezed into a table
 * cell or a table cell's phrasing leaked into a summary line; the fact is
 * still stated once, from here. Never write "free shipping" beside this —
 * the term the product uses for the fact is seller-covered postage.
 */
export function sellerCoveredPostageValue(): string {
  return namespaceT('commerce')('checkout.postage.sellerCoveredValue');
}

export function toEtaLabelFromRange(etaMinDays: number, etaMaxDays: number): string {
  // Checkout says "working days" — deliberate copy for the moment money is about
  // to change hands, and the only place that wording appears. The window itself
  // still comes from resolveEtaWindow so checkout cannot quote a different span
  // than the order surfaces quote for the same carrier.
  const t = namespaceT('commerce');
  const window = resolveEtaWindow({ minDays: etaMinDays, maxDays: etaMaxDays });
  if (!window) return '';
  return window.kind === 'range'
    ? t('checkout.postage.workingDaysRange', { min: window.minDays, max: window.maxDays })
    : t('checkout.postage.workingDay', { count: window.days });
}

export function toEtaLabel(carrier: CapabilityCarrier): string {
  return toEtaLabelFromRange(carrier.etaMinDays, carrier.etaMaxDays);
}

/**
 * Maps a persisted server-issued shipping quote to the checkout postage
 * option shape. Quotes returned for a listing-bound request carry a
 * `quoteId` the order-creation route requires — never hand-construct an
 * option without one.
 */
export function toPostageOptionFromQuote(quote: ShippingQuoteItem): CheckoutPostageOption {
  return {
    quoteId: quote.quoteId,
    carrierId: quote.carrierId,
    label: quote.label,
    etaLabel: toEtaLabelFromRange(quote.etaMinDays, quote.etaMaxDays),
    priceFromGbp: quote.priceFromGbp,
    // A seller-covered quote bills the buyer £0 postage — that is what the
    // order write persists. Quotes minted before postage model v2 carry no
    // buyerPostageGbp, and `?? priceFromGbp` downstream would then charge
    // the carrier's label price beside a "Free delivery — covered by
    // seller" row: an overstated total the server reprices away. Default the
    // buyer charge to 0 only for the seller-paid classification; a
    // buyer-paid quote with no figure keeps the honest fallback.
    buyerPostageGbp:
      quote.buyerPostageGbp ?? (quote.shippingPayer === 'seller' ? 0 : undefined),
    sellerCovered: quote.shippingPayer === 'seller',
    liveQuote: quote.live,
    tracking: quote.tracking,
  };
}

export function isSelectableShippingQuote(quote: ShippingQuoteItem, now = Date.now()): boolean {
  const price = quote.buyerPostageGbp ?? quote.priceFromGbp;
  return typeof quote.quoteId === 'string' && quote.quoteId.trim().length > 0
    && typeof quote.carrierId === 'string' && quote.carrierId.trim().length > 0
    && (quote.shippingPayer === 'seller' || Number.isFinite(price) && price >= 0)
    && (quote.expiresAt == null || Date.parse(quote.expiresAt) > now);
}

/** Stable local identity for the server quote request. Postcode normalization
 * prevents formatting-only edits from invalidating a destination, while the
 * owner/listing/address/value fields prevent reuse across checkout scopes. */
export function buildShippingQuoteDestinationKey(input: {
  buyerId: string | undefined;
  listingId: string | undefined;
  addressId: number | undefined;
  postcode: string | undefined;
  declaredValueGbp?: number | undefined;
}): string | null {
  if (!input.buyerId || !input.listingId || input.addressId == null) return null;
  const postcode = input.postcode?.replace(/\s+/g, '').toUpperCase() ?? '';
  const value = typeof input.declaredValueGbp === 'number' && Number.isFinite(input.declaredValueGbp)
    ? Math.round(input.declaredValueGbp * 100)
    : null;
  return JSON.stringify([input.buyerId, input.listingId, input.addressId, postcode, value]);
}

/** A persisted quote is usable for payment only when it belongs to the
 * currently selected destination and is still valid at the server boundary. */
export function resolveSelectedShippingQuoteForDestination(
  quotes: readonly ShippingQuoteItem[],
  selectedQuoteId: string | null,
  quoteDestinationKey: string | null,
  selectedDestinationKey: string | null,
  now = Date.now(),
): ShippingQuoteItem | null {
  if (!selectedDestinationKey || quoteDestinationKey !== selectedDestinationKey || !selectedQuoteId) return null;
  const selected = quotes.find((quote) => quote.quoteId === selectedQuoteId);
  return selected && isSelectableShippingQuote(selected, now) ? selected : null;
}

/** A selected server quote previews the next postage amount before Pay. When
 * no quote is ready, retain the bound order's stored fee as a display fallback;
 * the payment flow still PATCHes and validates the order before creating intent. */
export function resolveCheckoutPostageFee(input: {
  selectedQuote: ShippingQuoteItem | null;
  boundOrderPostageFeeGbp?: number | null;
  fallbackPostageFeeGbp: number;
}): number {
  const quoteFee = input.selectedQuote
    ? input.selectedQuote.shippingPayer === 'seller'
      ? 0
      : input.selectedQuote.buyerPostageGbp ?? input.selectedQuote.priceFromGbp
    : undefined;
  if (typeof quoteFee === 'number' && Number.isFinite(quoteFee) && quoteFee >= 0) return quoteFee;
  if (typeof input.boundOrderPostageFeeGbp === 'number' && Number.isFinite(input.boundOrderPostageFeeGbp)) {
    return input.boundOrderPostageFeeGbp;
  }
  return input.fallbackPostageFeeGbp;
}

// ── Review-section postage precedence (D2 review R1) ─────────────────────

/** The quote-side facts the review section's delivery row precedence reads. */
export interface ReviewDeliveryQuoteFacts {
  /** The quote's payer classification — `postageOption.sellerCovered` on
   *  the flag-off path, the tree delivery node's `shippingPayer === 'seller'`
   *  on the server-composed path. */
  sellerCovered?: boolean | null;
}

/** The bound-order-side facts the same precedence reads — the fields the
 *  flag-off screen reads off `boundOrder` (or, on the tree path, the
 *  `boundOrderPostageModel` the quote route resolved through the checkout
 *  reservation). */
export interface ReviewDeliveryOrderFacts {
  /** The bound order's frozen postage model (orders.postage_model as the
   *  order serializer names it). Only 'seller_covered' establishes covered;
   *  any other model — or no bound order at all — defers to the quote. */
  postageModel?: string | null;
}

export interface ReviewDeliveryPresentation {
  /** True when the row states the covered fact, never a price. */
  covered: boolean;
  /** Which fact established covered — 'order' (the bound order's frozen
   *  model), 'quote' (the quote's payer classification), or null (the buyer
   *  pays). Diagnostic: pins the precedence itself, not just its outcome. */
  coveredSource: 'order' | 'quote' | null;
}

/**
 * The ONE postage-precedence decision of the checkout review section. Both
 * render paths consume it — the flag-off screen (`postageDisplayLabel`) and
 * the server-composed review tree's delivery node — so they can never
 * diverge: a bound order's frozen 'seller_covered' model wins over the live
 * quote's payer classification (an order created while the seller covered
 * postage still reads as covered after the seller re-flags the listing), and
 * a listing-bound checkout (no bound order) defers to the quote alone.
 *
 * DISPLAY ONLY. This decides what the review section states about postage,
 * never what is billed — the order write and the quote hash own the money.
 */
export function resolveReviewDeliveryPresentation(
  quoteFacts: ReviewDeliveryQuoteFacts,
  boundOrderFacts?: ReviewDeliveryOrderFacts | null,
): ReviewDeliveryPresentation {
  if (boundOrderFacts?.postageModel === 'seller_covered') {
    return { covered: true, coveredSource: 'order' };
  }
  if (quoteFacts.sellerCovered === true) {
    return { covered: true, coveredSource: 'quote' };
  }
  return { covered: false, coveredSource: null };
}

/** Chooses a current server-issued quote without inventing a carrier match. */
export function selectRefreshedShippingQuote(
  current: Pick<CheckoutPostageOption, 'quoteId' | 'carrierId'>,
  quotes: readonly ShippingQuoteItem[],
  recommendedQuote?: ShippingQuoteItem | null
): ShippingQuoteItem | null {
  const now = Date.now();
  const persistedQuotes = quotes.filter((quote) => isSelectableShippingQuote(quote, now));

  if (current.quoteId?.trim()) {
    const exact = persistedQuotes.find((quote) => quote.quoteId === current.quoteId);
    if (exact) return exact;

    if (current.carrierId) {
      const sameCarrier = persistedQuotes.filter((quote) => quote.carrierId === current.carrierId);
      if (sameCarrier.length === 1) return sameCarrier[0];
    }
  }

  if (recommendedQuote?.quoteId) {
    const attachedRecommendation = persistedQuotes.find(
      (quote) => quote.quoteId === recommendedQuote.quoteId
    );
    if (attachedRecommendation) return attachedRecommendation;
  }

  return persistedQuotes[0] ?? null;
}

// ── Order signature ──────────────────────────────────────────────────────

export function buildOrderSignature(params: {
  buyerId: string;
  listingId: string;
  addressId?: number;
  paymentMethodId?: number;
  carrierId?: string;
  /** Server-issued shipping quote id — part of the signature so a fresh
   *  quote at the same price still re-keys the order rather than silently
   *  replaying a consumed/stale quote. */
  quoteId?: string | null;
  platformCharge: number;
  postageFee: number;
  walletDebit?: number;
  paymentGatewayId?: string;
  /** Item verification add-on — part of the signature so toggling it
   *  produces a fresh order rather than mutating a stale one. */
  verificationRequested?: boolean;
  /** Selected units are part of the order identity even when fee rounding
   *  happens to leave the same displayed charge. */
  quantity?: number;
  /** Declared same-seller bundle siblings — part of the signature so a
   *  changed bundle selection re-keys the order rather than silently
   *  replaying a create made under a different declared set. Sorted
   *  before hashing: the declared set is unordered to the server. */
  bundleListingIds?: readonly string[];
  /** Seller coupon (migrations 428/429) — part of the signature so applying
   *  or swapping a code re-keys the order rather than replaying a create
   *  priced without it. */
  couponCode?: string | null;
  /** Delivery note (migration 431) — part of the signature so writing or
   *  changing a note re-keys the order rather than replaying a create made
   *  without it. Trimmed and compared as written; an empty note is no note. */
  deliveryNote?: string | null;
}): string {
  return [
    params.buyerId,
    params.listingId,
    params.addressId ?? 'none',
    params.paymentMethodId ?? 'none',
    params.carrierId ?? 'none',
    params.quoteId ?? 'none',
    params.platformCharge.toFixed(2),
    params.postageFee.toFixed(2),
    params.walletDebit?.toFixed(2) ?? 'none',
    params.paymentGatewayId ?? 'none',
    params.verificationRequested ? 'verified' : 'none',
    String(params.quantity && Number.isFinite(params.quantity) ? Math.max(1, Math.floor(params.quantity)) : 1),
    params.bundleListingIds && params.bundleListingIds.length > 0
      ? [...params.bundleListingIds].sort().join(',')
      : 'none',
    params.couponCode ? params.couponCode.toUpperCase() : 'none',
    params.deliveryNote?.trim() ? params.deliveryNote.trim() : 'none',
  ].join('|');
}
