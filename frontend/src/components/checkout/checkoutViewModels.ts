import type { ComponentProps } from 'react';
import type { Ionicons } from '@expo/vector-icons';
import type { CheckoutStage } from '../../utils/checkoutFlow';
import { checkoutStageLabel } from '../../utils/checkoutFlow';
import { namespaceT } from '../../i18n/i18n';
import { isPaymentMethodAllowed } from '../../utils/capabilityPolicy';
import type { UserCountryCapabilities } from '../../services/capabilitiesApi';
import { parseServerDate } from '../../utils/dateFormat';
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
  if (!Number.isFinite(expectedGbp) || !Number.isFinite(serverGbp)) {
    return false;
  }
  return Math.abs(serverGbp - expectedGbp) >= TOTALS_EPSILON_GBP;
}

// ── Reservation expiry notice ────────────────────────────────────────────

export type ReservationNoticeState = 'held' | 'lapsed' | null;

/**
 * Derives the reservation-hold notice from the server-issued
 * checkout_expires_at timestamp. Postgres `::text` timestamps and ISO
 * strings both parse through parseServerDate; an absent or unparseable
 * value renders nothing (honest absence, never a guessed deadline).
 *
 * 'held'   — the hold is live; the notice shows the expiry clock time.
 * 'lapsed' — the displayed TTL passed without a settled payment. The
 *            server may still cancel lazily, so the copy must not claim
 *            the item is already free — only that the hold lapsed.
 */
export function getReservationNoticeState(
  expiresAt: string | null | undefined,
  nowMs: number,
): ReservationNoticeState {
  if (!expiresAt) return null;
  const parsed = parseServerDate(expiresAt);
  if (!parsed) return null;
  const expiryMs = parsed.getTime();
  if (!Number.isFinite(expiryMs)) return null;
  return expiryMs > nowMs ? 'held' : 'lapsed';
}
