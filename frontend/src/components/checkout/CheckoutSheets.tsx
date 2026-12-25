import React from 'react';
import { AddCardSheet } from './AddCardSheet';
import { CheckoutPaymentSelector } from './CheckoutPaymentSelector';
import { CheckoutDeliverySelector } from './CheckoutDeliverySelector';
import { CheckoutBreakdownSheet } from './CheckoutBreakdownSheet';
import { ConfirmationSheet } from '../ConfirmationSheet';
import type { CommercePaymentMethod, ShippingQuoteItem } from '../../services/commerceApi';

interface ConfirmSheetState {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  variant: 'default' | 'danger';
}

interface BreakdownLabels {
  /** Optional item name rendered under the sheet title. */
  itemTitle?: string;
  itemLabel: string;
  protectionLabel: string;
  deliveryRowLabel: string;
  deliveryLabel: string;
  /** Formatted VAT component included in the prices — disclosure only. */
  vatIncludedLabel?: string;
  bundleSavingLabel?: string;
  bundleSavingPct?: number;
  /** Coupon money line (migrations 428/429) — the redeem-validated
   *  deduction printed with the bundle saving. */
  couponSavingLabel?: string;
  verificationLabel?: string;
  walletAppliedLabel?: string;
  useBalance: boolean;
  totalLabel: string;
  /** Evidence-backed return-policy summary for the breakdown sheet — null
   *  hides the policy row rather than asserting a universal entitlement. */
  returnsDisclosure?: string | null;
  /** Caller passes protection-evidence truth — the sheet shows its
   *  "Includes buyer protection" note only when this is true. */
  showProtectionNote?: boolean;
}

interface Props {
  // Add-card sheet
  addCardSheetVisible: boolean;
  onDismissAddCard: () => void;
  onAddCardSuccess: () => void;
  // Saved payment-method selector
  paymentSelectorVisible: boolean;
  onDismissPaymentSelector: () => void;
  paymentMethods: CommercePaymentMethod[];
  selectedPaymentMethodId: number | undefined;
  onSelectPaymentMethod: (method: CommercePaymentMethod) => void;
  isSelectingPayment: boolean;
  onShowAddCard: () => void;
  // Per-option delivery selector (server-issued shipping quotes)
  deliverySelectorVisible: boolean;
  deliveryBusy?: boolean;
  deliveryApplying?: boolean;
  deliveryDestination?: string;
  deliveryError?: string | null;
  onRefreshDelivery: () => void | Promise<void>;
  onDismissDeliverySelector: () => void;
  shippingQuotes: ShippingQuoteItem[];
  selectedQuoteId: string | null;
  onSelectDeliveryOption: (quote: ShippingQuoteItem) => void;
  // Full cost-breakdown sheet
  breakdownSheetVisible: boolean;
  onDismissBreakdown: () => void;
  breakdown: BreakdownLabels;
  // Destructive-action confirmation (e.g. leaving mid-payment)
  confirmSheet: ConfirmSheetState;
  onDismissConfirm: () => void;
}

// All checkout sheets/modals in one place — they render outside the
// a11y-hidden content wrap so they stay reachable while open (audit M2).
export function CheckoutSheets({
  addCardSheetVisible,
  onDismissAddCard,
  onAddCardSuccess,
  paymentSelectorVisible,
  onDismissPaymentSelector,
  paymentMethods,
  selectedPaymentMethodId,
  onSelectPaymentMethod,
  isSelectingPayment,
  onShowAddCard,
  deliverySelectorVisible,
  deliveryBusy,
  deliveryApplying,
  deliveryDestination,
  deliveryError,
  onRefreshDelivery,
  onDismissDeliverySelector,
  shippingQuotes,
  selectedQuoteId,
  onSelectDeliveryOption,
  breakdownSheetVisible,
  onDismissBreakdown,
  breakdown,
  confirmSheet,
  onDismissConfirm,
}: Props) {
  return (
    <>
      <AddCardSheet
        visible={addCardSheetVisible}
        onDismiss={onDismissAddCard}
        onSuccess={onAddCardSuccess}
      />
      <CheckoutPaymentSelector
        visible={paymentSelectorVisible}
        onDismiss={onDismissPaymentSelector}
        methods={paymentMethods}
        selectedId={selectedPaymentMethodId}
        onSelect={onSelectPaymentMethod}
        isSelecting={isSelectingPayment}
        onAddCard={onShowAddCard}
      />
      <CheckoutDeliverySelector
        visible={deliverySelectorVisible}
        onDismiss={onDismissDeliverySelector}
        quotes={shippingQuotes}
        selectedQuoteId={selectedQuoteId}
        onSelect={onSelectDeliveryOption}
        busy={deliveryBusy}
        applying={deliveryApplying}
        destination={deliveryDestination}
        error={deliveryError}
        onRefresh={onRefreshDelivery}
      />
      <CheckoutBreakdownSheet
        visible={breakdownSheetVisible}
        onDismiss={onDismissBreakdown}
        itemTitle={breakdown.itemTitle}
        itemLabel={breakdown.itemLabel}
        protectionLabel={breakdown.protectionLabel}
        deliveryRowLabel={breakdown.deliveryRowLabel}
        deliveryLabel={breakdown.deliveryLabel}
        vatIncludedLabel={breakdown.vatIncludedLabel}
        bundleSavingLabel={breakdown.bundleSavingLabel}
        bundleSavingPct={breakdown.bundleSavingPct}
        couponSavingLabel={breakdown.couponSavingLabel}
        verificationLabel={breakdown.verificationLabel}
        walletAppliedLabel={breakdown.walletAppliedLabel}
        useBalance={breakdown.useBalance}
        totalLabel={breakdown.totalLabel}
        returnsDisclosure={breakdown.returnsDisclosure}
        showProtectionNote={breakdown.showProtectionNote}
      />
      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={onDismissConfirm}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel}
        cancelLabel={confirmSheet.cancelLabel}
        onConfirm={confirmSheet.onConfirm}
        variant={confirmSheet.variant}
      />
    </>
  );
}
