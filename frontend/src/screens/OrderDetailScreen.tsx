import React, { useRef, useMemo } from 'react';
import { CheckoutSellerPolicies } from '../components/checkout/CheckoutSellerPolicies';
import {
  View,
  Text,
  ScrollView,
  Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { AppIcon } from '../components/common/AppIcon';
import { useAppTheme } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { openProfile } from '../navigation/openProfile';
import { openProductDetail } from '../platform/product/openProductDetail';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useOrderDetail } from '../hooks/useOrderDetail';
import { resolveAutoFeedbackNoticeMs } from '../utils/orderDetailLogic';
import {
  useOrderDetailViewModel,
  useOrderDetailTracking,
  useOrderDetailSheets,
  useReviewPrompt,
  useOrderDetailActions } from '../hooks/orderdetail';
import { haptics } from '../utils/haptics';
import { OfflineBanner } from '../components/OfflineBanner';
import { OrderDetailSummary } from '../components/orders/OrderDetailSummary';
import { OrderPickupHandoverSection } from '../components/orders/OrderPickupHandoverSection';
import { OrderActionFooter } from '../components/orders/OrderActionFooter';
import { InspectionBanner } from '../components/orders/InspectionBanner';
import { CompletedOrderSummary } from '../components/orders/CompletedOrderSummary';
import { OrderCounterpartySection } from '../components/orders/OrderCounterpartySection';
import { EscrowBanner } from '../components/orders/EscrowBanner';
import { ShipmentDetails } from '../components/orders/ShipmentDetails';
import { TransactionBreakdown } from '../components/orders/TransactionBreakdown';
import { OrderMoneyMovementSection } from '../components/orders/OrderMoneyMovementSection';
import { orderMoneyMovementVisible } from '../components/orders/orderMoneyMovement';
import { OrderSupportSection } from '../components/orders/OrderSupportSection';
import { OrderAuthenticationSection } from '../components/orders/OrderAuthenticationSection';
import { OrderVerificationDecision } from '../components/orders/OrderVerificationDecisionCard';
import { ReturnCaseCard } from '../components/orders/ReturnCaseCard';
import { FullscreenMediaViewer } from '../components/product/FullscreenMediaViewer';
import { returnCaseEvidenceViewerMedia } from '../components/returns/ReturnCaseClaimFacts';
import { useReturnCase } from '../hooks/useReturnCase';
import { useReturnCaseActions } from '../hooks/useReturnCaseActions';
import { OrderSaleReceiptSection } from '../components/orders/OrderSaleReceiptSection';
import { useOrderSaleReceipt } from '../hooks/orderdetail/useOrderSaleReceipt';
import { useParcelRecommendation } from '../hooks/orderdetail/useParcelRecommendation';
import {
  CURRENCIES,
  DEFAULT_CURRENCY_CODE,
  type SupportedCurrencyCode,
} from '../constants/currencies';
// Only step-in is called from here: it is confirmed in a dialog of its own on
// this page. The transitions the case card renders belong to
// hooks/useReturnCaseActions.ts, the shared owner of those transitions.
import { requestReturnStepIn } from '../services/returnsApi';
import type { ReturnCaseAction } from '../components/orders/ReturnCaseActions';
import { parseApiError } from '../lib/apiClient';
import { useToast } from '../context/ToastContext';
import { OrderDetailSkeleton } from '../components/orders/OrderDetailSkeleton';
import { OrderDetailStatusHeader } from '../components/orders/OrderDetailStatusHeader';
// The order-status vocabulary belongs to packages/domain/orderStatus, shared with
// the web client and the API's own classification filter. This screen asks that
// owner whether a shipment is in flight; it does not keep its own list of words.
import { isInTransitStatus } from '../../../packages/domain/orderStatus';
import { DispatchExtensionBanner } from '../components/orders/DispatchExtensionBanner';
import { OrderTrackingSection } from '../components/orders/OrderTrackingSection';
import { OrderDetailSheets } from '../components/orders/OrderDetailSheets';
import {
  OrderDetailChrome,
  OrderDetailHeaderActions,
  OrderDetailLoadError,
  OrderDetailNotFound } from '../components/orders/OrderDetailChrome';
import {
  orderDetailScreenStyles as styles,
  createOrderDetailThemedStyles } from '../components/orders/orderDetailScreenStyles';
import { HitSlop } from '../theme/designTokens';
import { IconSize } from '../theme/iconTokens';
import { useAppTranslation } from '../i18n/useAppTranslation';

type RouteT = RouteProp<RootStackParamList, 'OrderDetail'>;

// --- Component ---

export default function OrderDetailScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const route = useRoute<RouteT>();
  const { formatFromFiat } = useFormattedPrice();
  const { orderId, returnCaseId } = route.params ?? {};
  const { colors } = useAppTheme();
  const { show } = useToast();
  const { t: orderT } = useAppTranslation('orders');

  // The return case this screen is about: the exact case the reader was pointed
  // at when they came from their own list of returns, otherwise the order's
  // current one. Null when neither exists. The events are the case's own account,
  // and they arrive with the case on both of its reads — this page is where a
  // seller decides and where a buyer reads a refusal, so it hands that record to
  // the card instead of holding it unused.
  const { returnCase, events: returnCaseEvents, refresh: refreshReturnCase } = useReturnCase(orderId, returnCaseId);
  // A return's attachments are opened in the app's own media viewer, mounted here
  // rather than inside the card because the card sits in this page's scroll and a
  // full-size attachment is not part of a scrolling column. Only which one the reader
  // asked for is held here; the list itself is resolved from the case at the moment
  // the viewer opens, by the same owner the card's tiles read.
  const [returnAttachmentIndex, setReturnAttachmentIndex] = React.useState<number | null>(null);
  // Live-sale receipt (W28-A) — null is the verdict for a non-live order;
  // the section mounts nothing then, so the read is free for plain orders.
  const { receipt: saleReceipt } = useOrderSaleReceipt(orderId);
  const [isStepInSubmitting, setIsStepInSubmitting] = React.useState(false);
  // The busy state of the case card's transition controls belongs to the owner of
  // those transitions, not to this page. Whatever the server accepted, this page
  // re-reads the case it acted on so the card renders its next legal moves.
  const returnCaseActions = useReturnCaseActions({
    onAccepted: () => refreshReturnCase(),
  });

  // Theme-aware color overrides for the static styles. The static
  // StyleSheet contains only non-color properties; colors are applied
  // via this themed proxy so the screen is fully dark-mode compatible.
  const themed = useMemo(() => createOrderDetailThemedStyles(colors), [colors]);

  // --- Data (fetch/poll/mutations live in hooks/useOrderDetail) ---
  const {
    backendOrder, parcelEvents, hasReview, orderReview, orderAuthentication,
    orderLedger,
    isInitialLoading, isRefreshing, loadError, parcelError, orderMutation,
    isMountedRef, refreshOrder, handleCancel, handleDeliver } = useOrderDetail(orderId);

  // --- Derived view-model (status, roles, counterparty, capabilities) ---
  const {
    currentUser, openTicket, normalisedStatus, isKnown, statusLabel,
    statusExplanation, isCompleted, isBuyer, statusColor, statusSubtleColor,
    listingId, listingExists, orderTitle, orderImage, orderSubtotal,
    orderSubtitle, counterparty, subtotal, platformCharge, buyerProtectionFee,
    postageFee, totalPaid, capabilities, mutationLocked, pendingExtension,
    proposedShipByLabel, shortOrderId, carrierTrackingUrl } = useOrderDetailViewModel({
    orderId, backendOrder, parcelEvents, hasReview, orderReview, orderMutation });

  // D5 (Depop shipping parity): the seller's parcel-size band for the parcel
  // they are about to pack. Only the paid (dispatch-decision) state carries
  // it — after dispatch the band is history, and the seller gate keeps the
  // read out of the buyer's view entirely.
  const { recommendation: parcelRecommendation } = useParcelRecommendation(
    orderId,
    !isBuyer && normalisedStatus === 'paid',
  );

  // --- Tracking/timeline derived data ---
  const {
    timelineEntries, shipmentLastUpdated, latestEventSummary, snapshot,
    etaWindow, estimatedDeliveryDate, estimatedDeliveryLabel, isStaleTracking,
    shipmentLive,
    contextualIssues, packageSummary, showShipmentDetails } = useOrderDetailTracking({
    backendOrder, parcelEvents, hasReview, orderReview, normalisedStatus, isBuyer, openTicket });

  // The Money movement section's one gate on an empty projection: while the
  // order still awaits payment ('created' — the hold notice's own state),
  // an empty ledger restates what the hold notice already says, so the
  // section stays absent until money may have moved.
  const awaitingPayment = normalisedStatus === 'created';

  // --- Review prompt (auto-surface after eligibility window) ---
  const {
    reviewPromptVisible, openReviewPrompt, closeReviewPrompt, deferReviewPrompt,
  } = useReviewPrompt({
    backendOrder, currentUserId: currentUser?.id, isMountedRef, hasReview });

  // The auto-feedback horizon disclosure — the pre-warning a buyer who defers
  // the review is owed before the platform records positive feedback for the
  // seller at day N. The horizon is the order read's stated value (backend
  // lib/autoFeedback.ts — the sweep's own rule); this resolver only gates the
  // rendering: a review row exists, or the date is no longer ahead, and the
  // line is not rendered (§37.5 fail-closed). `orderReview` covers the
  // platform-generated row too — a recorded horizon is spent either way.
  const autoFeedbackNoticeMs = useMemo(
    () => resolveAutoFeedbackNoticeMs(backendOrder, orderReview !== null, Date.now()),
    [backendOrder, orderReview],
  );

  // --- Sheet/overlay state ---
  const {
    actionsSheetVisible, setActionsSheetVisible, issueSelectorVisible,
    setIssueSelectorVisible, confirmSheet, setConfirmSheet, dismissConfirmSheet,
  } = useOrderDetailSheets();

  const scrollViewRef = useRef<ScrollView | null>(null);
  const timelineYRef = useRef(0);

  // Platform step-in: escalate the return case once the seller response
  // window has elapsed. The backend enforces the window authoritatively —
  // this handler only runs when the card's state is 'eligible'.
  const handleStepIn = () => {
    if (!returnCase || isStepInSubmitting) return;
    haptics.heavyPress();
    setConfirmSheet({
      visible: true,
      title: orderT('detail.stepInTitle'),
      message: orderT('detail.stepInBody'),
      confirmLabel: orderT('detail.stepInConfirm'),
      cancelLabel: orderT('detail.notYet'),
      variant: 'default',
      onConfirm: async () => {
        setIsStepInSubmitting(true);
        try {
          await requestReturnStepIn(returnCase.id);
          show(orderT('detail.stepInDone'), 'success');
          await refreshReturnCase();
        } catch (error) {
          show(parseApiError(error).message, 'error');
        } finally {
          if (isMountedRef.current) setIsStepInSubmitting(false);
          setConfirmSheet((prev) => ({ ...prev, visible: false }));
        }
      } });
  };

  // Each legal transition the card surfaces is dispatched by the shared owner of
  // those transitions (hooks/useReturnCaseActions.ts) — the same one the returns
  // list uses. This page supplies the case it is looking at, says what the server
  // said, and leaves the wording to the dispatcher rather than restating it. The
  // toast is the third ending's announcer too (§37.7): an unknown outcome rides
  // 'info' — the toast's own accessibility announcement carries it — because it
  // is neither a refusal nor a proven acceptance.
  const handleReturnCaseAction = async (action: ReturnCaseAction) => {
    if (!returnCase) return;
    haptics.tap();
    const outcome = await returnCaseActions.run(returnCase.id, action);
    show(outcome.message, outcome.ok ? 'success' : outcome.unknown ? 'info' : 'error');
  };

  // --- Interaction handlers + footer/overflow action configs ---
  const {
    resolveAndOpenConversation, handleTrackOnCarrierSite,
    handleIssueCategorySelect, isRespondingExtension, handleRespondExtension,
    handleCopyTracking, handleOpenShippingLabel, handleManualRefresh,
    footerActions, overflowActions } = useOrderDetailActions({
    orderId, backendOrder, isBuyer, isKnown, capabilities, counterparty,
    openTicket, carrierTrackingUrl, pendingExtension, normalisedStatus,
    orderMutation, mutationLocked, isMountedRef, refreshOrder,
    handleCancel, handleDeliver, scrollViewRef, timelineYRef,
    openReviewPrompt, setIssueSelectorVisible, setConfirmSheet });

  // --- Render ---

  if (isInitialLoading) {
    return (
      <OrderDetailChrome onBack={() => navigation.goBack()}>
        <OrderDetailSkeleton />
      </OrderDetailChrome>
    );
  }

  if (!backendOrder && loadError) {
    return (
      <OrderDetailChrome onBack={() => navigation.goBack()}>
        <OrderDetailLoadError
          onRetry={() => { haptics.tap(); void refreshOrder(false); }}
        />
      </OrderDetailChrome>
    );
  }

  if (!backendOrder) {
    return (
      <OrderDetailChrome onBack={() => navigation.goBack()}>
        <OrderDetailNotFound />
      </OrderDetailChrome>
    );
  }

  const fiatOpts = { displayMode: 'fiat' as const };

  return (
    <OrderDetailChrome
      onBack={() => navigation.goBack()}
      rightAction={
        <OrderDetailHeaderActions
          isRefreshing={isRefreshing}
          onRefresh={handleManualRefresh}
          onMore={() => { haptics.tap(); setActionsSheetVisible(true); }}
        />
      }
    >
      <ScrollView
        ref={scrollViewRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: footerActions.primary || footerActions.secondary ? 100 + insets.bottom : 40 + insets.bottom }]}
      >
        {/* Offline banner */}
        <OfflineBanner onRetry={() => { haptics.tap(); void refreshOrder(false); }} />

        {/* 2. Current order status and order number */}
        <OrderDetailStatusHeader
          shortOrderId={shortOrderId}
          statusLabel={statusLabel}
          statusExplanation={statusExplanation}
          statusColor={statusColor}
          statusSubtleColor={statusSubtleColor}
          updatedAt={backendOrder.updatedAt}
          canDispatch={capabilities?.canDispatch}
          shipByDate={capabilities?.shipByDate ?? null}
          shipped={!!backendOrder.shippedAt}
          orderStatus={normalisedStatus}
          checkoutExpiresAt={backendOrder.checkoutExpiresAt ?? null}
          reservationStatus={backendOrder.reservationStatus ?? null}
          reservationExpired={backendOrder.reservationExpired ?? null}
          isBuyer={isBuyer}
        />

        {loadError && backendOrder ? (
          <View
            style={styles.refreshErrorRow}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            <AppIcon concept="error" size="sm" color="textMuted" decorative />
            <Text style={[styles.refreshErrorText, themed.refreshErrorText]}>{loadError}</Text>
            <Pressable
              onPress={() => { haptics.tap(); void refreshOrder(false); }}
              hitSlop={{ top: HitSlop.around(IconSize.compact), bottom: HitSlop.around(IconSize.compact), left: HitSlop.around(IconSize.compact), right: HitSlop.around(IconSize.compact) }}
              accessibilityRole="button"
              accessibilityLabel={orderT('detail.retryRefreshA11y')}
            >
              <Text style={[styles.retryLink, themed.retryLink]}>{orderT('detail.retry')}</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={[styles.sectionDivider, themed.sectionDivider]} />

        {/* 3. Historical item summary */}
        <OrderDetailSummary
          title={orderTitle}
          imageUrl={orderImage}
          subtitle={orderSubtitle}
          priceLabel={formatFromFiat(orderSubtotal ?? 0, 'GBP', fiatOpts)}
          listingAvailable={listingExists}
          onPress={listingExists && listingId ? () => {
            // Pure navigation — silent per the haptic grammar.
            openProductDetail(navigation, { referenceKind: 'listing', canonicalId: listingId, sourceSurface: 'OrderDetailSummary' });
          } : undefined}
        />

        <View style={[styles.sectionDivider, themed.sectionDivider]} />

        {/* 3b. Local-pickup handover — code-verified in-person completion
            (eBay secure-local-pickup grammar). Self-hides unless the listing
            declared in-person collection; terminal orders skip it. */}
        <OrderPickupHandoverSection
          orderId={orderId}
          isBuyer={isBuyer}
          hidden={normalisedStatus === 'completed' || normalisedStatus === 'cancelled'}
          onConfirmed={() => void refreshOrder(false)}
        />

        <View style={[styles.sectionDivider, themed.sectionDivider]} />

        {/* 4. Role-aware counterparty */}
        {counterparty ? (
          <OrderCounterpartySection
            counterparty={counterparty}
            listingId={backendOrder.listingId}
            currentUserId={currentUser?.id}
            navigation={navigation}
            onMessage={(cp, listingId) => {
              haptics.tap();
              resolveAndOpenConversation(cp.id, listingId, cp.username);
            }}
          />
        ) : null}

        <View style={[styles.sectionDivider, themed.sectionDivider]} />

        {/* 4c. Escrow status indicator — shows when funds are held. What the banner
            says comes from the order read's moneyProjection, not from the phone clock. */}
        {/* 4c. Escrow status indicator — shows when funds are held. What the banner
            says comes from the order read's moneyProjection, not from the phone clock;
            the banner hides itself when that row supports no claim. This gate is the
            screen's own intent (a buyer, an unsettled trade, money captured and not
            yet settled), stated through the shared vocabulary rather than a list of
            status spellings this screen invented. */}
        {!isCompleted && isBuyer && (normalisedStatus === 'paid' || isInTransitStatus(normalisedStatus)) ? (
          <EscrowBanner order={backendOrder} />
        ) : null}

        {/* 4c2. Pending dispatch extension — buyer approves/declines inline.
            For the seller this is a single muted status line instead.
            The action card requires the real capability so a stale pending
            extension on a delivered/completed order can't offer dead CTAs. */}
        <DispatchExtensionBanner
          extension={pendingExtension}
          isBuyer={isBuyer}
          canRespondExtension={capabilities?.canRespondExtension}
          proposedShipByLabel={proposedShipByLabel}
          isResponding={isRespondingExtension}
          onRespond={handleRespondExtension}
        />

        {/* 4d. Buyer inspection window — shown when delivered but not yet completed */}
        {!isCompleted && isBuyer && normalisedStatus === 'delivered' ? (
          <InspectionBanner
            money={backendOrder.moneyProjection ?? null}
            onConfirmReceipt={() => {
              haptics.heavyPress();
              setConfirmSheet({
                visible: true,
                title: orderT('detail.confirmReceiptTitle'),
                message: orderT('detail.confirmReceiptBody'),
                confirmLabel: orderT('detail.confirmReceipt'),
                cancelLabel: orderT('detail.notYet'),
                onConfirm: () => {
                  void handleDeliver().finally(() => {
                    setConfirmSheet((prev) => ({ ...prev, visible: false }));
                  });
                },
                variant: 'default' });
            }}
            onReportIssue={() => {
              haptics.tap();
              setIssueSelectorVisible(true);
            }}
          />
        ) : null}

        {/* 4e. Completed order — quiet completion state, operational chrome collapsed */}
        {isCompleted ? (
          <CompletedOrderSummary
            hasReview={hasReview}
            onLeaveReview={() => { haptics.tap(); openReviewPrompt(); }}
            onBuyAgain={() => {
              // "Buy again" means the item, not the seller — when the
              // listing still exists, relaunch its product page; the
              // seller profile is only the fallback for a delisted item
              // (the PDP's own unavailable canvas is the honest place to
              // say so). Pure navigation — silent per the haptic grammar.
              if (listingExists && listingId) {
                openProductDetail(navigation, {
                  referenceKind: 'listing',
                  canonicalId: listingId,
                  sourceSurface: 'OrderDetailBuyAgain',
                });
              } else if (counterparty) {
                openProfile(navigation, counterparty.id, currentUser?.id);
              } else if (backendOrder?.sellerId) {
                openProfile(navigation, backendOrder.sellerId, currentUser?.id);
              }
            }}
            onViewReceipt={() => navigation.navigate('OrderReceipt', { orderId })}
            onViewSupportHistory={() => navigation.navigate('OrderSupport', { orderId })}
          />
        ) : null}

        {!isCompleted ? (
          <View style={[styles.sectionDivider, themed.sectionDivider]} />
        ) : null}

        {/* 5. Tracking or order timeline — hidden when completed */}
        {!isCompleted ? (
          <OrderTrackingSection
            onTimelineLayout={(e) => { timelineYRef.current = e.nativeEvent.layout.y; }}
            packageTitle={orderTitle}
            packageImageUrl={orderImage}
            packageSubtitle={orderSubtitle}
            onPackagePress={listingExists && listingId ? () => {
              haptics.tap();
              openProductDetail(navigation, { referenceKind: 'listing', canonicalId: listingId, sourceSurface: 'OrderDetailPackage' });
            } : undefined}
            isBuyer={isBuyer}
            etaWindow={etaWindow}
            shipmentLive={shipmentLive}
            estimatedDeliveryDate={estimatedDeliveryDate}
            estimatedDeliveryLabel={estimatedDeliveryLabel}
            serviceName={snapshot?.serviceName ?? null}
            isStaleTracking={isStaleTracking}
            latestEventSummary={latestEventSummary}
            entries={timelineEntries}
            warningText={parcelError ?? undefined}
            deliveryNote={backendOrder?.deliveryNote ?? null}
          />
        ) : null}

        {/* 6. Shipment details — hidden when completed */}
        {!isCompleted && showShipmentDetails ? (
          <>
            <View style={[styles.sectionDivider, themed.sectionDivider]} />
            <ShipmentDetails
              order={backendOrder}
              carrierTrackingUrl={carrierTrackingUrl}
              shipmentLastUpdated={shipmentLastUpdated}
              packageSummary={packageSummary}
              destinationSummary={snapshot?.destinationSummary}
              isSeller={!isBuyer}
              parcelRecommendation={parcelRecommendation}
              onCopyTracking={handleCopyTracking}
              onTrackOnCarrierSite={handleTrackOnCarrierSite}
              onOpenShippingLabel={handleOpenShippingLabel}
            />
          </>
        ) : null}

        <View style={[styles.sectionDivider, themed.sectionDivider]} />

        {/* 7. Transaction breakdown */}
        {/* Coupon money line (migrations 428/429) — buyer-side only: the
            deduction is what the buyer paid less; the seller's release does
            not net it today (settlement-side coupon funding is a recorded
            follow-up), so the sale view must not print a deduction its own
            payout figure contradicts. */}
        <TransactionBreakdown
          subtotal={subtotal}
          platformCharge={platformCharge}
          buyerProtectionFee={buyerProtectionFee}
          postageFee={postageFee}
          postageModel={backendOrder?.postageModel ?? null}
          couponDiscountGbp={isBuyer ? backendOrder?.couponDiscountGbp ?? null : null}
          couponCode={isBuyer ? backendOrder?.couponCode ?? null : null}
          totalPaid={totalPaid}
          formatFromFiat={formatFromFiat}
          fiatOpts={fiatOpts}
        />

        <View style={[styles.sectionDivider, themed.sectionDivider]} />

        {/* 7a. Money movement — the order's posted ledger legs (a buyer:
            their charge and any refund; a seller: the release and any
            recovery). The read rides the order's refresh cycle and is
            participant-gated; a gated or failed read leaves the section
            absent rather than inventing movements, and an empty projection
            says so honestly instead of rendering a £0.00 total. */}
        {orderMoneyMovementVisible({
          entries: orderLedger,
          viewerId: currentUser?.id,
          awaitingPayment,
        }) ? (
          <>
            <OrderMoneyMovementSection
              entries={orderLedger}
              viewerId={currentUser?.id}
              awaitingPayment={awaitingPayment}
            />
            <View style={[styles.sectionDivider, themed.sectionDivider]} />
          </>
        ) : null}

        <CheckoutSellerPolicies key={backendOrder?.id} snapshot={backendOrder?.sellerPolicySnapshot} reviewing={false} />

        {/* 7a-live. Live-sale receipt — only for orders won during a show.
            The clip is party-gated server-side; when no recording exists the
            section renders its honest "no capture" line, never a fake. */}
        {saleReceipt ? (
          <>
            <OrderSaleReceiptSection
              receipt={saleReceipt}
              salePriceLabel={formatFromFiat(
                saleReceipt.salePriceGbp,
                saleReceipt.currency in CURRENCIES
                  ? (saleReceipt.currency as SupportedCurrencyCode)
                  : DEFAULT_CURRENCY_CODE,
                fiatOpts,
              )}
            />
            <View style={[styles.sectionDivider, themed.sectionDivider]} />
          </>
        ) : null}

        {/* 7b. Item verification — only when the buyer requested it at
            checkout. The section renders the durable "requested" state even
            while the live pipeline read is unavailable. */}
        {backendOrder.verificationRequested === true ? (
          <>
            <OrderAuthenticationSection
              authentication={orderAuthentication}
              verificationRequested={true}
            />
            <View style={[styles.sectionDivider, themed.sectionDivider]} />
          </>
        ) : null}

        {/* 7b-2. Buyer decision on a differs_* verification verdict. Renders
            nothing unless the record is awaiting a decision, so it is mounted
            unconditionally — the browser has had these two writes all along
            and a mobile buyer could only watch the status. */}
        {orderId ? (
          <>
            <OrderVerificationDecision orderId={orderId} />
            <View style={[styles.sectionDivider, themed.sectionDivider]} />
          </>
        ) : null}

        {/* 7b. Return/refund case — status, step-in, return label. Rendered
            only when the order has an active or historical return case. */}
        {returnCase ? (
          <>
            <ReturnCaseCard
              returnCase={returnCase}
              events={returnCaseEvents}
              isBuyer={isBuyer}
              isStepInSubmitting={isStepInSubmitting}
              onStepIn={handleStepIn}
              onOpenLabel={(url) => { void handleOpenShippingLabel(url); }}
              onOpenAttachment={setReturnAttachmentIndex}
              formatPrice={(amountGbp) => formatFromFiat(amountGbp, 'GBP', fiatOpts)}
              onAction={(action) => void handleReturnCaseAction(action)}
              isActionSubmitting={returnCaseActions.isSubmitting}
            />
            <View style={[styles.sectionDivider, themed.sectionDivider]} />
          </>
        ) : null}

        {/* 8. Support state */}
        <OrderSupportSection
          openTicket={openTicket}
          onPressOpenTicket={(ticketId) => navigation.navigate('SupportTicketDetail', { ticketId })}
          onPressGetSupport={() => navigation.navigate('OrderSupport', { orderId })}
        />
      </ScrollView>

      {/* 9. Sticky role/status action footer */}
      <OrderActionFooter
        primaryAction={footerActions.primary}
        secondaryAction={footerActions.secondary}
        bottomInset={insets.bottom}
      />

      {/* 10. Sheets layer: overflow actions, review prompt, issue selector, confirm */}
      <OrderDetailSheets
        actionsSheetVisible={actionsSheetVisible}
        orderStatus={normalisedStatus}
        role={isBuyer ? 'buyer' : 'seller'}
        orderId={orderId}
        listingAvailable={listingExists}
        overflowActions={overflowActions}
        onCloseActionsSheet={() => setActionsSheetVisible(false)}
        reviewPromptVisible={reviewPromptVisible}
        reviewItemTitle={backendOrder?.listingTitle}
        reviewItemImage={backendOrder?.listingImageUrl}
        reviewSellerName={counterparty?.username}
        autoFeedbackNoticeMs={autoFeedbackNoticeMs}
        onCloseReviewPrompt={closeReviewPrompt}
        onDeferReviewPrompt={deferReviewPrompt}
        onWriteReview={(rating) => {
          closeReviewPrompt();
          navigation.navigate('WriteReview', { orderId, initialRating: rating });
        }}
        issueSelectorVisible={issueSelectorVisible}
        contextualIssues={contextualIssues}
        onSelectIssue={handleIssueCategorySelect}
        onCloseIssueSelector={() => setIssueSelectorVisible(false)}
        confirmSheet={confirmSheet}
        confirmSheetBusy={orderMutation != null || isStepInSubmitting || returnCaseActions.isSubmitting}
        onDismissConfirmSheet={dismissConfirmSheet}
      />

      {/* A return's attachment, opened full size from the filmstrip the case card
          states. This is the same viewer the item page, the auction page and the look
          page use, mounted at the top of the page tree so it covers the sticky footer
          the way any other full-size media does: a buyer's photograph of a flaw is
          media like any other, and a second viewer built for returns would be a second
          set of rules for the same thing. */}
      {returnCase && returnAttachmentIndex !== null ? (
        <FullscreenMediaViewer
          media={returnCaseEvidenceViewerMedia(returnCase, isBuyer ? 'buyer' : 'seller')}
          initialIndex={returnAttachmentIndex}
          visible
          onClose={() => setReturnAttachmentIndex(null)}
        />
      ) : null}
    </OrderDetailChrome>
  );
}
