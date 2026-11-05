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
  itemLabel: string;
  protectionLabel: string;
  deliveryRowLabel: string;
  deliveryLabel: string;
  /** Formatted VAT component included in the prices — disclosure only. */
  vatIncludedLabel?: string;
  verificationLabel?: string;
  walletAppliedLabel?: string;
  useBalance: boolean;
  totalLabel: string;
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
        error={deliveryError}
        onRefresh={onRefreshDelivery}
      />
      <CheckoutBreakdownSheet
        visible={breakdownSheetVisible}
        onDismiss={onDismissBreakdown}
        itemLabel={breakdown.itemLabel}
        protectionLabel={breakdown.protectionLabel}
        deliveryRowLabel={breakdown.deliveryRowLabel}
        deliveryLabel={breakdown.deliveryLabel}
        vatIncludedLabel={breakdown.vatIncludedLabel}
        verificationLabel={breakdown.verificationLabel}
        walletAppliedLabel={breakdown.walletAppliedLabel}
        useBalance={breakdown.useBalance}
        totalLabel={breakdown.totalLabel}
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
