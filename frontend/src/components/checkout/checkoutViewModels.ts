import type { ComponentProps } from 'react';
import type { Ionicons } from '@expo/vector-icons';
import type { CheckoutStage } from '../../utils/checkoutFlow';
import { checkoutStageLabel } from '../../utils/checkoutFlow';
import { namespaceT } from '../../i18n/i18n';
import { isPaymentMethodAllowed } from '../../utils/capabilityPolicy';
import type { UserCountryCapabilities } from '../../services/capabilitiesApi';
import type { SellerPolicySnapshot } from '../../services/storefrontApi';
import { groupedNumber } from '../../utils/currency';

// Pure derivations for the checkout screen — keeps the orchestrator thin.
// Mirrors components/seller/hubViewModels.ts.

type IoniconName = ComponentProps<typeof Ionicons>['name'];

/** Resolve the immutable policy snapshot owned by the currently selected checkout artifact. */
export function resolveCheckoutSellerPolicyReview(
  selectedQuoteId: string | null | undefined,
  quotes: readonly { quoteId: string | null; sellerPolicySnapshot?: SellerPolicySnapshot | null }[],
  boundOrder?: { sellerPolicySnapshot?: SellerPolicySnapshot | null } | null,
): { snapshot: SellerPolicySnapshot | null; source: 'quote' | 'order' } {
  if (selectedQuoteId != null) {
    const selectedQuote = quotes.find((quote) => quote.quoteId === selectedQuoteId);
    return { snapshot: selectedQuote?.sellerPolicySnapshot ?? null, source: 'quote' };
  }
  return { snapshot: boundOrder?.sellerPolicySnapshot ?? null, source: 'order' };
}

/** The return-policy shape carried by shipping quotes and order snapshots.
 *  `accepted` is tri-state on legacy listing payloads — null must never
 *  render as a refusal. */
export interface CheckoutReturnPolicyLike {
  accepted: boolean | null;
  windowDays?: number | null;
  returnShippingPayer?: 'buyer' | 'seller' | null;
  summary?: string | null;
  source?: 'seller' | 'platform_statutory' | null;
}

/**
 * Resolve the return policy checkout should disclose. The order's frozen
 * quote_snapshot wins over the live shipping quote: for order-bound
 * checkout the snapshot is what the buyer actually purchased, while a
 * re-fetched quote reflects the listing's *current* policy which the
 * seller may have edited since. Pre-order listing checkout has no bound
 * order, so the selected quote's frozen policy is the disclosure source —
 * and a bound order written before the snapshot existed (returnPolicy
 * null) still falls through to the quote, which is what a re-bind would
 * persist anyway.
 */
export function resolveCheckoutReturnPolicy(
  selectedQuoteId: string | null | undefined,
  quotes: readonly { quoteId: string | null; returnPolicy?: CheckoutReturnPolicyLike | null }[],
  boundOrder?: { returnPolicy?: CheckoutReturnPolicyLike | null } | null,
): { policy: CheckoutReturnPolicyLike | null; source: 'order' | 'quote' | 'none' } {
  if (boundOrder?.returnPolicy != null) {
    return { policy: boundOrder.returnPolicy, source: 'order' };
  }
  if (selectedQuoteId != null) {
    const selectedQuote = quotes.find((quote) => quote.quoteId === selectedQuoteId);
    if (selectedQuote?.returnPolicy != null) {
      return { policy: selectedQuote.returnPolicy, source: 'quote' };
    }
  }
  return { policy: null, source: 'none' };
}

/**
 * The trust-row label for the resolved return policy — or null when no
 * authoritative policy exists. Null hides the row rather than printing a
 * universal claim the order cannot evidence: this replaces the fixed
 * "14-day returns" that showed even to buyers whose seller refuses
 * returns. Bundles carry per-item policies that can differ across the
 * group, so the row stays off and the seller-policy section carries the
 * per-storefront detail.
 */
export function resolveCheckoutReturnsTrustLabel(
  policy: CheckoutReturnPolicyLike | null,
  options?: { isBundle?: boolean },
): string | null {
  if (options?.isBundle === true || policy == null) return null;
  if (policy.accepted === false) return 'Returns not accepted';
  if (policy.accepted === true) {
    const days = typeof policy.windowDays === 'number' ? policy.windowDays : null;
    if (days == null) return 'Returns accepted';
    const freePostage = policy.returnShippingPayer === 'seller' ? ' · free return postage' : '';
    return `${days}-day returns${freePostage}`;
  }
  // Legacy payloads carry accepted:null — the server-authored summary is
  // the honest fallback; without one the row stays hidden.
  return typeof policy.summary === 'string' && policy.summary.trim().length > 0
    ? policy.summary
    : null;
}

/**
 * The full return-policy disclosure for the cost-breakdown sheet — the
 * server-authored summary frozen into the order/quote, never a UI literal.
 * The sheet previously printed "Returns accepted within 14 days. Refunds
 * issued to your original payment method." to every buyer, contradicting
 * sellers who refuse returns or author a different window/refund form.
 * Null (absent policy, a legacy payload with no summary, or a bundle whose
 * per-item policies differ) hides the row rather than asserting an
 * entitlement the order cannot evidence — the same fail-closed rule the
 * compact trust-row label follows.
 */
export function resolveCheckoutReturnsDisclosure(
  policy: CheckoutReturnPolicyLike | null,
  options?: { isBundle?: boolean },
): string | null {
  if (options?.isBundle === true || policy == null) return null;
  return typeof policy.summary === 'string' && policy.summary.trim().length > 0
    ? policy.summary.trim()
    : null;
}

/**
 * The buyer-protection charge as the checkout's artifacts carry it.
 *
 * On the backend the protection fee *is* the platform-charge column: the pricing
 * engine's `platformChargeGbp` is written into `orders.buyer_protection_fee_gbp`
 * (lib/orderPricing.ts:52-97 → index.ts:35443, lib/offerAcceptance.ts:91-102) and the
 * order projection emits that one number under both names (index.ts:34865-34869; the web
 * mapper reads `buyerProtectionFeeGbp ?? platformChargeGbp`, web/src/lib/api/mappers.ts:1411).
 * Either name on either artifact is therefore the same evidence. A `numeric` column arrives
 * through the driver as a string, so both shapes are read (index.ts:34865 wraps the row in
 * `Number(...)` for the same reason).
 */
export interface CheckoutProtectionChargeLike {
  buyerProtectionFeeGbp?: number | string | null;
  platformChargeGbp?: number | string | null;
}

export interface CheckoutProtectionTrust {
  /** A persisted order carries the fee that evidences this protection claim. */
  source: 'order';
}

function readFeeGbp(value: unknown): number | null {
  // Database decimal strings are accepted; JavaScript-only numeric syntax
  // such as hexadecimal or binary must not establish a trust claim.
  if (typeof value === 'string' && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim())) return null;
  const amount = typeof value === 'string' ? Number(value.trim()) : value;
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return null;
  return amount;
}

/**
 * Whether this checkout may tell the buyer they are protected.
 *
 * Buyer protection here is not a decorative assurance, it is bought: the fee the order
 * pays for it is the amount the receipt prints as "Buyer protection"
 * (screens/OrderReceiptScreen.tsx:499) and the checkout footer prints in its cost breakdown
 * (components/checkout/CheckoutFooter.tsx:128). The claim is allowed only when that fee is
 * present on a persisted order; a client-side estimate is not evidence. It stays off
 * otherwise — which replaces the fixed
 * "Buyer protection included" the trust cluster printed to every buyer, including the ones
 * whose order carries `buyer_protection_fee_gbp = 0` (a state the backend produces on
 * purpose; index.ts:39355).
 *
 * A stored zero is a finding, not a gap, and never falls through to a client estimate. A
 * shipping quote is not evidence either: it carries postage, not the platform charge
 * (`ShippingQuoteItem`, services/commerceApi.ts:178-207).
 */
export function resolveCheckoutProtectionTrust(sources: {
  boundOrder?: CheckoutProtectionChargeLike | null;
}): CheckoutProtectionTrust | null {
  const order = sources.boundOrder;
  if (!order) return null;

  const buyerProtectionFee = order.buyerProtectionFeeGbp;
  const platformCharge = order.platformChargeGbp;
  // Preserve the established alias precedence: null/undefined in the primary
  // field falls back to the platform-charge projection; an invalid, present
  // primary value suppresses the claim. When both aliases are usable numbers,
  // they must agree or neither is safe evidence for the visible fee.
  let storedFee: number | null;
  if (buyerProtectionFee == null) {
    storedFee = readFeeGbp(platformCharge);
  } else {
    storedFee = readFeeGbp(buyerProtectionFee);
    if (storedFee == null) return null;

    if (platformCharge != null) {
      const alternateFee = readFeeGbp(platformCharge);
      if (alternateFee == null || alternateFee !== storedFee) return null;
    }
  }
  return storedFee != null && storedFee > 0 ? { source: 'order' } : null;
}

/** Card-family methods whose settlement carries card credentials. `bank_account` is not one
 *  of them, and neither is a 1ZE wallet tender. */
const CARD_CREDENTIALED_PAYMENT_TYPES = ['card', 'apple_pay', 'google_pay'] as const;

/**
 * Whether the payment actually selected on this checkout involves card credentials.
 *
 * The trust row says "card details encrypted". On a 1ZE-wallet tender no card is presented
 * at all — the order is settled `oneze_internal` with a credential created at confirm time
 * (hooks/checkout/useCheckoutPaymentFlow.ts:587-604), and a bank account settles outside the
 * card rails. The row follows the funding source the buyer can see in their own payment row
 * (screens/CheckoutScreen.tsx:898-906), so the claim is never printed beside a tender it
 * does not describe.
 */
export function isCheckoutCardBackedTender(
  paymentMethod: CheckoutPaymentMethodLike | null | undefined,
  options?: { walletTender?: boolean },
): boolean {
  if (options?.walletTender === true) return false;
  if (paymentMethod == null) return false;
  return (CARD_CREDENTIALED_PAYMENT_TYPES as readonly string[]).includes(paymentMethod.type);
}

// The store's SavedAddress shape is not exported — structural mirrors of
// the fields each derivation reads.
export interface CheckoutAddressLike {
  id?: number;
  name: string;
  streetAddress: string;
  apartment?: string;
  city: string;
  region?: string;
  postalCode: string;
  country: string;
}

export interface CheckoutPaymentMethodLike {
  id?: number;
  type: 'card' | 'bank_account' | 'apple_pay' | 'google_pay';
  label: string;
  details?: string;
}

export interface CheckoutPartialDataPrompt {
  icon: IoniconName;
  message: string;
  action: { label: string; onPress: () => void };
}

interface PartialDataPromptInput {
  isHydrating: boolean;
  isInteractionLocked: boolean;
  shippingError: string | null;
  addressLoaded: boolean;
  paymentLoaded: boolean;
  hasCarrier: boolean;
  onRetryHydrate: () => void;
  onAddAddress: () => void;
  onAddPayment: () => void;
}

export function buildPartialDataPrompt({
  isHydrating,
  isInteractionLocked,
  shippingError,
  addressLoaded,
  paymentLoaded,
  hasCarrier,
  onRetryHydrate,
  onAddAddress,
  onAddPayment,
}: PartialDataPromptInput): CheckoutPartialDataPrompt | null {
  if (isHydrating || isInteractionLocked) return null;
  const t = namespaceT('commerce');

  // Shipping quote failed but address + payment are ready → proceed with
  // standard (estimated) shipping. The carrier is still selected, only the
  // live quote is unavailable.
  if (shippingError && addressLoaded && paymentLoaded && hasCarrier) {
    return {
      icon: 'information-circle-outline' as const,
      message: t('checkout.shippingQuoteUnavailable'),
      action: { label: t('checkout.tryAgain'), onPress: onRetryHydrate },
    };
  }

  // Address missing but payment methods loaded → prompt to add an address.
  if (!addressLoaded && paymentLoaded) {
    return {
      icon: 'location-outline' as const,
      message: t('checkout.addDeliveryAddressToContinue'),
      action: { label: t('checkout.addAddress'), onPress: onAddAddress },
    };
  }

  // Payment methods missing but address loaded → prompt to add a payment method.
  if (!paymentLoaded && addressLoaded) {
    return {
      icon: 'card-outline' as const,
      message: t('checkout.addPaymentMethodToContinue'),
      action: {
        label: t('checkout.addPayment'),
        onPress: onAddPayment,
      },
    };
  }

  return null;
}

export function getCheckoutAddressSubtitle(savedAddress: CheckoutAddressLike | null): string {
  return savedAddress
    ? `${savedAddress.streetAddress}${savedAddress.apartment ? `, ${savedAddress.apartment}` : ''}\n${savedAddress.city}${savedAddress.region ? `, ${savedAddress.region}` : ''} · ${savedAddress.postalCode}\n${savedAddress.country}`
    : namespaceT('commerce')('checkout.requiredForDelivery');
}

export function getCheckoutPayLabel({
  stage,
  isSubmitting,
  useOnezePayment,
  onezeRequiredIze,
  orderReleased,
  walletAvailable,
  formattedTotal,
}: {
  stage: CheckoutStage;
  isSubmitting: boolean;
  useOnezePayment: boolean;
  /** Required 1ZE amount (server figure wins over the client estimate). */
  onezeRequiredIze: number;
  /** The previous terminal failure released the order — the CTA mints a
   *  fresh order rather than retrying a dead one. */
  orderReleased: boolean;
  walletAvailable: boolean;
  formattedTotal: string;
}): string {
  const t = namespaceT('commerce');
  return isSubmitting
    ? checkoutStageLabel(stage) || t('checkout.processing')
    : orderReleased
      ? t('checkout.buyAgain')
      : stage === 'payment_failed'
      ? t('checkout.retryPayment')
      : stage === 'payment_pending'
        ? t('checkout.waitingForConfirmation')
        : stage === 'unknown_outcome'
          ? t('checkout.checkingPayment')
          : useOnezePayment
          ? t('checkout.payAmount1ze', { amount: groupedNumber(Math.ceil(onezeRequiredIze), 0) })
          : walletAvailable
            ? t('checkout.payWithCard')
            : t('checkout.payAmount', { amount: formattedTotal });
}

// ── Progress indicator ──
// Compact 3-dot indicator showing the logical checkout sections. Each dot
// fills when its section is complete, reducing anxiety by showing the user
// what's involved and where they are in the flow (2026 UX research:
// "Progress indicator = reduces anxiety").
export function computeCheckoutStepCompletion({
  hasSavedAddressId,
  hasCarrier,
  useOnezePayment,
  onezeBalance,
  onezeRequiredIze,
  grossTotal,
  savedPaymentMethod,
  checkoutCapabilities,
  useBalance,
  walletBalance,
  checkoutEligible,
}: {
  hasSavedAddressId: boolean;
  hasCarrier: boolean;
  useOnezePayment: boolean;
  onezeBalance: number;
  /** Required 1ZE amount for the order (server figure or client estimate) —
   *  compared against `onezeBalance` which is also denominated in 1ZE. */
  onezeRequiredIze: number;
  grossTotal: number;
  savedPaymentMethod: CheckoutPaymentMethodLike | null;
  checkoutCapabilities: UserCountryCapabilities | null;
  useBalance: boolean;
  walletBalance: number;
  checkoutEligible: boolean;
}): { deliveryStepComplete: boolean; paymentStepComplete: boolean; reviewStepComplete: boolean } {
  const deliveryStepComplete = hasSavedAddressId && hasCarrier;
  const paymentStepComplete = useOnezePayment
    ? onezeBalance >= onezeRequiredIze
    : (!!savedPaymentMethod?.id && isPaymentMethodAllowed(checkoutCapabilities, savedPaymentMethod.type))
      || (useBalance && walletBalance >= grossTotal);
  const reviewStepComplete = checkoutEligible;
  return { deliveryStepComplete, paymentStepComplete, reviewStepComplete };
}

// Row-level errorText is suppressed when the partial-data banner already
// covers that case (avoids duplicate messaging). Inline validation errors
// show only after the user has attempted to pay (hasAttemptedPay) and
// clear automatically as fields become valid — no manual reset needed.
export function computeCheckoutRowErrors({
  partialDataIcon,
  hasCarrier,
  hasAttemptedPay,
  hasSavedAddressId,
  paymentStepComplete,
  useOnezePayment,
  hasSavedPaymentMethodId,
}: {
  partialDataIcon: IoniconName | undefined;
  hasCarrier: boolean;
  hasAttemptedPay: boolean;
  hasSavedAddressId: boolean;
  paymentStepComplete: boolean;
  useOnezePayment: boolean;
  hasSavedPaymentMethodId: boolean;
}): {
  suppressAddressError: boolean;
  suppressPaymentError: boolean;
  suppressShippingError: boolean;
  inlineAddressError: string | undefined;
  inlinePaymentError: string | undefined;
} {
  const suppressAddressError = partialDataIcon === 'location-outline';
  const suppressPaymentError = partialDataIcon === 'card-outline';
  const suppressShippingError =
    partialDataIcon === 'information-circle-outline' && hasCarrier;

  const t = namespaceT('commerce');
  const inlineAddressError = hasAttemptedPay && !hasSavedAddressId ? t('checkout.deliveryAddressRequired') : undefined;
  const inlinePaymentError = hasAttemptedPay && !paymentStepComplete && !useOnezePayment
    ? (!hasSavedPaymentMethodId ? t('checkout.paymentMethodRequired') : undefined)
    : undefined;

  return {
    suppressAddressError,
    suppressPaymentError,
    suppressShippingError,
    inlineAddressError,
    inlinePaymentError,
  };
}

// ── Totals integrity ─────────────────────────────────────────────────────

// GBP amounts are computed to 2 decimals on both sides; half a penny of
// float noise must not trip the check, while a real repricing (±£0.01)
// must always do so.
const TOTALS_EPSILON_GBP = 0.005;

/** A checkout total must be a finite, non-negative GBP amount before it can
 *  participate in agreement checks or reach a payment endpoint. */
export function isCheckoutTotalValid(totalGbp: number): boolean {
  return Number.isFinite(totalGbp) && totalGbp >= 0;
}

export interface CheckoutPricingLike {
  subtotalGbp: number;
  platformChargeGbp: number;
  postageFeeGbp: number;
  totalGbp: number;
  /** Order projections also carry the gross item amount and seller-funded
   *  discount separately; the bound-checkout reprice response omits these. */
  listSubtotalGbp?: number;
  bundleDiscountGbp?: number;
  buyerProtectionFeeGbp?: number;
}

/** Validates each charged component and confirms their rounded sum matches
 *  the authoritative total. This is the checkout contract's complete gross
 *  amount; VAT is informational and already included in that total. */
export function isCheckoutPricingValid(pricing: CheckoutPricingLike): boolean {
  const { subtotalGbp, platformChargeGbp, postageFeeGbp, totalGbp } = pricing;
  if (
    !isCheckoutTotalValid(subtotalGbp)
    || !isCheckoutTotalValid(platformChargeGbp)
    || !isCheckoutTotalValid(postageFeeGbp)
    || !isCheckoutTotalValid(totalGbp)
  ) return false;
  if (Math.abs(subtotalGbp + platformChargeGbp + postageFeeGbp - totalGbp) >= TOTALS_EPSILON_GBP) return false;
  const { listSubtotalGbp, bundleDiscountGbp, buyerProtectionFeeGbp } = pricing;
  if (listSubtotalGbp !== undefined) {
    if (!isCheckoutTotalValid(listSubtotalGbp)) return false;
    const discount = bundleDiscountGbp === undefined ? 0 : bundleDiscountGbp;
    if (!isCheckoutTotalValid(discount) || Math.abs(listSubtotalGbp - discount - subtotalGbp) >= TOTALS_EPSILON_GBP) return false;
  } else if (bundleDiscountGbp !== undefined && !isCheckoutTotalValid(bundleDiscountGbp)) {
    return false;
  }
  if (buyerProtectionFeeGbp !== undefined) {
    if (!isCheckoutTotalValid(buyerProtectionFeeGbp) || Math.abs(buyerProtectionFeeGbp - platformChargeGbp) >= TOTALS_EPSILON_GBP) return false;
  }
  return true;
}

/**
 * Whether the server-priced order total diverges from the total the
 * screen displayed. The displayed figure is the buyer's agreement —
 * opening a payment sheet at a different amount without an explicit
 * re-confirmation would charge a total the user never saw.
 */
export function checkoutTotalsDiverge(
  expectedGbp: number,
  serverGbp: number,
): boolean {
  if (!isCheckoutTotalValid(expectedGbp) || !isCheckoutTotalValid(serverGbp)) return true;
  return Math.abs(serverGbp - expectedGbp) >= TOTALS_EPSILON_GBP;
}

// Reservation expiry notice lives in utils/reservationNotice.ts — it is an
// order-hold derivation consumed by checkout, receipts, offers and live
// shopping alike, not a checkout-private view model.
