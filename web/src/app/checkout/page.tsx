'use client';

/**
 * /checkout — delivery address, per-parcel delivery speed, payment method
 * (card or the 1ZE wallet), verification add-on, order summary and the Pay
 * action. ?item=<id> checks out a single listing (Buy now); with no param
 * it consumes the bag; ?order=<id> resumes an unpaid 'created' order.
 *
 * Decomposed into domain components & hooks (<400 LOC standard):
 *  - useCheckoutWorkflow
 *  - useCheckoutDeliveryState
 *  - useCheckoutPaymentExecution
 *  - CheckoutFormRail
 *  - CheckoutAside
 *  - CheckoutStates
 */

import { Suspense, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { IconButton } from '@/components/ui/IconButton';
import { BreakdownSheet } from '@/components/checkout/BreakdownSheet';
import { PartialDataBanner } from '@/components/checkout/PartialDataBanner';
import {
  CheckoutProgressOverlay,
  CHECKOUT_STAGE_LABELS,
} from '@/components/checkout/CheckoutProgress';
import { AddAddressSheet, AddCardSheet } from '@/components/checkout/AddPaymentSheets';
import {
  CheckoutEmptyGate,
  CheckoutSkeleton,
  CheckoutSuccess,
} from '@/components/checkout/CheckoutStates';
import { CheckoutFormRail } from '@/components/checkout/CheckoutFormRail';
import { CheckoutAside } from '@/components/checkout/CheckoutAside';
import { useCheckoutWorkflow } from '@/components/checkout/useCheckoutWorkflow';
import { liveBundleLedgerLabel } from '@/lib/commerce/bundlePricing';
import { DATA_MODE } from '@/lib/api/client';

function CheckoutInner() {
  const searchParams = useSearchParams();
  const paymentReturnOrderId = searchParams.get('payment_return_order_id');
  const {
    router,
    itemId,
    resumeOrderId,
    items,
    loading,
    orderLoadFailed,
    boundOrder,
    orderId,
    refetchBoundOrder,
    partialDataPrompt,
    addresses,
    addressId,
    setAddressId,
    selectedAddress,
    addressesError,
    refetchInstruments,
    addressSaveError,
    parcels,
    handleSelectDelivery,
    handleRetryQuotes,
    sellerPolicyReviews,
    onDeliveryOpenChange,
    paymentMethods,
    paymentId,
    useOneze,
    handleSelectPayment,
    walletOption,
    paymentMethodsError,
    verificationRequested,
    setVerificationRequested,
    autoVerified,
    verificationThresholdGbp,
    verificationPath,
    totals,
    bundleDiscount,
    appliedCoupon,
    couponDiscount,
    couponBusy,
    applyCoupon,
    removeCoupon,
    bundleBySeller,
    combinedBySeller,
    effectiveDelivery,
    liveQuotes,
    verification,
    canPay,
    paying,
    payStage,
    onezeRequired,
    payableTotal,
    payError,
    payOutcome,
    checkOrderStatus,
    dismissPayOutcome,
    dispatchDays,
    handlePay,
    breakdownOpen,
    setBreakdownOpen,
    addAddressOpen,
    setAddAddressOpen,
    addCardOpen,
    setAddCardOpen,
    handleSaveAddress,
    handleSaveCard,
  } = useCheckoutWorkflow();

  // A full-page issuer redirect recreates client state. Rebind immediately
  // to the server-owned order record and let its detail surface establish
  // the actual settlement; URL return parameters never count as payment.
  useEffect(() => {
    if (paymentReturnOrderId) router.replace(`/orders/${encodeURIComponent(paymentReturnOrderId)}`);
  }, [paymentReturnOrderId, router]);

  if (paymentReturnOrderId) return <CheckoutSkeleton />;

  if (orderId) {
    return <CheckoutSuccess orderId={orderId} />;
  }

  if (loading) {
    return <CheckoutSkeleton />;
  }

  if (
    (resumeOrderId && orderLoadFailed) ||
    (resumeOrderId && (!boundOrder || boundOrder.status !== 'created')) ||
    items.length === 0
  ) {
    return (
      <CheckoutEmptyGate
        resumeOrderId={resumeOrderId}
        itemId={itemId}
        orderLoadFailed={orderLoadFailed}
        boundOrder={boundOrder}
        itemsLength={items.length}
        onRetryOrder={() => void refetchBoundOrder()}
        onViewOrder={() => router.replace(`/orders/${resumeOrderId}`)}
        onBrowseItems={() => router.push('/explore')}
      />
    );
  }

  return (
    <div className="mx-auto max-w-board px-4 pb-24 pt-8 sm:px-6">
      <div className="flex items-center gap-2">
        <IconButton
          name="back"
          aria-label="Back"
          onClick={() => router.back()}
          className="-ml-2"
        />
        <h1 className="text-screen-title text-text-primary">Checkout</h1>
      </div>

      {/* No progress stepper here (native CheckoutScreen grammar): the
          selection rail already states its own section states, and a dot
          row restating them is a stepper the flow never asked for. */}

      {partialDataPrompt ? (
        <div className="mt-3">
          <PartialDataBanner
            icon={partialDataPrompt.icon}
            message={partialDataPrompt.message}
            actionLabel={partialDataPrompt.actionLabel}
            onAction={partialDataPrompt.onAction}
          />
        </div>
      ) : null}

      <div className="mt-6 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
        <CheckoutFormRail
          addresses={addresses}
          addressId={addressId}
          onSelectAddress={setAddressId}
          onAddAddress={() => setAddAddressOpen(true)}
          addressesError={addressesError}
          refetchInstruments={refetchInstruments}
          addressSaveError={addressSaveError}
          parcels={parcels}
          onSelectDelivery={handleSelectDelivery}
          onDeliveryOpenChange={onDeliveryOpenChange}
          selectedAddress={selectedAddress}
          onRetryQuotes={handleRetryQuotes}
          paymentMethods={paymentMethods}
          paymentId={paymentId}
          useOneze={useOneze}
          onSelectPayment={handleSelectPayment}
          onAddCard={() => setAddCardOpen(true)}
          walletOption={walletOption}
          paymentMethodsError={paymentMethodsError}
          verificationRequested={verificationRequested}
          onToggleVerification={() => setVerificationRequested((v) => !v)}
          autoVerified={autoVerified}
          verificationThresholdGbp={verificationThresholdGbp}
          verificationPath={verificationPath}
          protectionFee={totals.protectionFee}
          dispatchDays={dispatchDays}
        />

        <CheckoutAside
          items={items}
          totals={totals}
          bundleDiscount={bundleDiscount}
          bundleBySeller={bundleBySeller}
          combinedBySeller={combinedBySeller}
          effectiveDelivery={effectiveDelivery}
          sellerPolicyReviews={sellerPolicyReviews}
          liveQuotes={DATA_MODE === 'live' ? liveQuotes : undefined}
          verification={verification}
          autoVerified={autoVerified}
          canPay={canPay}
          paying={paying}
          payStage={payStage}
          useOneze={useOneze}
          onezeRequired={onezeRequired}
          payableTotal={payableTotal}
          payError={payError}
          payOutcome={payOutcome}
          onCheckOrderStatus={checkOrderStatus}
          onDismissPayOutcome={dismissPayOutcome}
          onOpenBreakdown={() => setBreakdownOpen(true)}
          onPay={handlePay}
          coupon={
            DATA_MODE === 'live'
              ? {
                  appliedCoupon,
                  couponBusy,
                  onApplyCoupon: applyCoupon,
                  onRemoveCoupon: removeCoupon,
                }
              : undefined
          }
        />
      </div>

      {payStage ? (
        <CheckoutProgressOverlay label={CHECKOUT_STAGE_LABELS[payStage]} />
      ) : null}

      <BreakdownSheet
        open={breakdownOpen}
        onClose={() => setBreakdownOpen(false)}
        items={items}
        delivery={effectiveDelivery}
        liveQuotes={DATA_MODE === 'live' ? liveQuotes : undefined}
        totals={totals}
        bundleDiscount={bundleDiscount}
        couponDiscount={DATA_MODE === 'live' ? couponDiscount : 0}
        couponCode={DATA_MODE === 'live' ? appliedCoupon?.code ?? null : null}
        bundleLabel={
          DATA_MODE === 'live' ? liveBundleLedgerLabel(bundleBySeller) : undefined
        }
        verificationRequested={verification}
        verificationLabel={autoVerified ? 'Included' : 'Free'}
        liveDelivery={DATA_MODE === 'live'}
        combinedPostage={combinedBySeller}
      />

      <AddAddressSheet
        open={addAddressOpen}
        onClose={() => setAddAddressOpen(false)}
        onSave={handleSaveAddress}
      />

      <AddCardSheet
        open={addCardOpen}
        onClose={() => setAddCardOpen(false)}
        onSave={handleSaveCard}
        onComplete={refetchInstruments}
      />
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<CheckoutSkeleton />}>
      <CheckoutInner />
    </Suspense>
  );
}
