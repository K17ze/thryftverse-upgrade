'use client';

/**
 * CheckoutFormRail — the primary selection rail for the checkout flow:
 * delivery address, per-parcel delivery quotes, payment tenders, and
 * item authenticity verification add-on.
 */

import type { Address, PaymentMethod } from '@/lib/contracts/domain';
import type { VerificationPath } from '@/lib/contracts/verification';
import type { CheckoutDeliveryQuote } from '@/lib/data/fixtures-checkout';
import { DATA_MODE } from '@/lib/api/client';
import { Icon } from '@/components/ui/Icon';
import { AddressPicker, PaymentPicker } from './SelectionList';
import { CheckoutTrustCluster } from './CheckoutTrustCluster';
import { DeliveryPicker, type ParcelDeliveryVm } from './DeliveryPicker';
import { VerificationSection } from './VerificationSection';

interface CheckoutFormRailProps {
  addresses: Address[];
  addressId: string | null;
  onSelectAddress: (id: string | null) => void;
  onAddAddress: () => void;
  addressesError: boolean;
  refetchInstruments: () => void;
  addressSaveError: string | null;
  parcels: ParcelDeliveryVm[];
  onSelectDelivery: (sellerId: string, quote: CheckoutDeliveryQuote) => void;
  /** Reports the delivery option sheet opening/closing — the workflow's
   *  isSelectingDelivery lock (native gates every pay entry on it). */
  onDeliveryOpenChange?: (open: boolean) => void;
  selectedAddress: Address | null;
  onRetryQuotes: () => void;
  paymentMethods: PaymentMethod[];
  paymentId: string | null;
  useOneze: boolean;
  onSelectPayment: (id: string | null) => void;
  onAddCard: () => void;
  walletOption?: {
    available: number;
    needed: number;
    selected: boolean;
    onSelect: () => void;
  };
  paymentMethodsError: boolean;
  verificationRequested: boolean;
  onToggleVerification: () => void;
  autoVerified: boolean;
  /** Server-published auto-inclusion floor — absent unless the backend
   *  reported it (the client never re-derives the threshold). */
  verificationThresholdGbp?: number;
  verificationPath?: VerificationPath | null;
  /** The protection fee this order will actually pay — evidence for the
   *  trust cluster's protection row (absent/zero renders no row). */
  protectionFee?: number;
  /** The dispatch SLA in days the selected listings commit to. */
  dispatchDays?: number | null;
}

export function CheckoutFormRail({
  addresses,
  addressId,
  onSelectAddress,
  onAddAddress,
  addressesError,
  refetchInstruments,
  addressSaveError,
  parcels,
  onSelectDelivery,
  onDeliveryOpenChange,
  selectedAddress,
  onRetryQuotes,
  paymentMethods,
  paymentId,
  useOneze,
  onSelectPayment,
  onAddCard,
  walletOption,
  paymentMethodsError,
  verificationRequested,
  onToggleVerification,
  autoVerified,
  verificationThresholdGbp,
  verificationPath,
  protectionFee,
  dispatchDays,
}: CheckoutFormRailProps) {
  return (
    <div className="flex min-w-0 flex-col gap-8">
      <AddressPicker
        addresses={addresses}
        selectedId={addressId}
        onSelect={onSelectAddress}
        onAdd={onAddAddress}
      />
      {addressesError ? (
        <p className="-mt-4 flex items-center gap-1.5 text-caption text-warning-text">
          <Icon name="alert" size={14} className="shrink-0" />
          Saved addresses couldn’t be loaded.{' '}
          <button
            type="button"
            onClick={refetchInstruments}
            className="pressable font-semibold underline underline-offset-2"
          >
            Try again
          </button>
        </p>
      ) : null}
      {addressSaveError ? (
        <p
          className="-mt-4 flex items-center gap-1.5 text-caption text-danger-text"
          role="alert"
        >
          <Icon name="alert" size={14} className="shrink-0" />
          {addressSaveError}
        </p>
      ) : null}

      <div className="border-t border-border-subtle" />

      <DeliveryPicker
        parcels={parcels}
        onSelect={onSelectDelivery}
        onRefresh={DATA_MODE === 'live' ? onRetryQuotes : undefined}
        onOpenChange={onDeliveryOpenChange}
      />
      {DATA_MODE === 'live' &&
      !!selectedAddress &&
      parcels.some((p) => p.quoteFailed) ? (
        <p className="-mt-4 flex items-center gap-1.5 text-caption text-warning-text">
          <Icon name="alert" size={14} className="shrink-0" />
          Live delivery quotes are unavailable — payment stays off until a quote resolves.{' '}
          <button
            type="button"
            onClick={onRetryQuotes}
            className="pressable font-semibold underline underline-offset-2"
          >
            Retry
          </button>
        </p>
      ) : null}

      {/* No hairline before payment — the tender region carries the
          page's single encapsulated panel (its own border is the
          separator; see SelectionList's PaymentPicker). */}
      <PaymentPicker
        methods={paymentMethods}
        selectedId={useOneze ? null : paymentId}
        onSelect={onSelectPayment}
        onAdd={onAddCard}
        walletOption={walletOption}
        cardTenderReason={
          DATA_MODE === 'live' ? 'Card payments finish in the app for now' : undefined
        }
      />
      {paymentMethodsError ? (
        <p className="-mt-4 flex items-center gap-1.5 text-caption text-warning-text">
          <Icon name="alert" size={14} className="shrink-0" />
          Payment methods couldn’t be loaded.{' '}
          <button
            type="button"
            onClick={refetchInstruments}
            className="pressable font-semibold underline underline-offset-2"
          >
            Try again
          </button>
        </p>
      ) : null}

      {/* The order's trust facts, once — inline under the payment row
          where the anxiety they soothe peaks (native CheckoutTrustCluster
          placement). The commit dock carries no trust chrome. */}
      <CheckoutTrustCluster
        protectionFee={protectionFee}
        cardBackedTender={!useOneze && paymentId != null}
        dispatchDays={dispatchDays}
      />

      <div className="border-t border-border-subtle" />

      <VerificationSection
        enabled={verificationRequested}
        onToggle={onToggleVerification}
        autoIncluded={autoVerified}
        thresholdGbp={verificationThresholdGbp}
        path={verificationPath}
      />
    </div>
  );
}
