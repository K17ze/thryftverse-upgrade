import React, { useState, useCallback, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  ScrollView,
  Pressable,
  Share,
  Clipboard,
  Platform } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { useAppTheme } from '../theme/ThemeContext';
import { Space, Radius, Control, LetterSpacing, IconGrammar, HitSlop } from '../theme/designTokens';
import { IconSize } from '../theme/iconTokens';
import { AppIcon } from '../components/common/AppIcon';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { formatFullDateTime } from '../utils/dateFormat';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { getOrder, type CommerceOrder } from '../services/commerceApi';
import { CachedImage } from '../components/CachedImage';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { normaliseOrderStatus, humaniseStatus, isTerminalStatus, getStatusBadgeColors } from '../components/orders/orderCapabilities';
import { OrderTrackingTimeline, type TimelineEntry } from '../components/orders/OrderTrackingTimeline';
import { resolveOrderHoldNotice, resolveReceiptNextSteps } from '../utils/orderDetailLogic';
import { getReservationNoticeState } from '../utils/reservationNotice';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { haptics } from '../utils/haptics';
import { useConnectivity } from '../hooks/useConnectivity';


type OrderReceiptRoute = RouteProp<{ OrderReceipt: { orderId: string } }, 'OrderReceipt'>;

/** How long after payment the confirmation hero still reads as the
 *  post-purchase beat rather than a stale celebration. */
const CONFIRMATION_FRESHNESS_MS = 48 * 60 * 60 * 1000;

// The receipt's own date line is what `formatFullDateTime` is named for: a record
// read later, where the year is the point. Hand-rolling the same options here put
// the date in the device's locale rather than the reader's, and left a timestamp
// the app could not read to be shown as "Invalid Date" on a receipt.
function formatReceiptDate(iso: string): string {
  return formatFullDateTime(iso);
}

export default function OrderReceiptScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const route = useRoute<OrderReceiptRoute>();
  const { formatFromFiat } = useFormattedPrice();
  const { show } = useToast();
  const currentUser = useStore((state) => state.currentUser);
  const { colors, isDark } = useAppTheme();
  const { isOffline } = useConnectivity();
  const { t } = useAppTranslation('commerce');
  // orders namespace — post-purchase confirmation copy (eBay xo_success_*
  // grammar: "Thanks for your order!" + "Get it {window}").
  const { t: tOrders } = useAppTranslation('orders');

  // Theme-aware color overrides for the static styles.
  const themed = React.useMemo(() => ({
    container: { backgroundColor: colors.background },
    errorTitle: { color: colors.textPrimary },
    retryBtn: { backgroundColor: colors.brand },
    retryBtnText: { color: colors.textInverse },
    successIconWrap: { backgroundColor: colors.successSubtle },
    successTitle: { color: colors.textPrimary },
    successSubtitle: { color: colors.textMuted },
    orderIdLabel: { color: colors.textPrimary },
    sectionLabel: { color: colors.textMuted },
    receiptRowLabel: { color: colors.textSecondary },
    receiptRowValue: { color: colors.textPrimary },
    receiptDivider: { backgroundColor: colors.border },
    totalLabel: { color: colors.textPrimary },
    totalValue: { color: colors.textPrimary },
    immutableText: { color: colors.textMuted },
    pendingText: { color: colors.textMuted },
    nextStepsBlock: { borderTopColor: colors.border },
    nextStepsTitle: { color: colors.textPrimary },
    viewDetailBtnText: { color: colors.brand } }), [colors]);

  const { orderId } = route.params ?? {};

  const [order, setOrder] = useState<CommerceOrder | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  // A ref, not state: adding `order` to fetchOrder's deps would re-create
  // the callback on every successful fetch and loop the load effect.
  const hasLoadedOrderRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  const fetchOrder = useCallback(async () => {
    try {
      const fetched = await getOrder(orderId);
      if (!isMountedRef.current) return;
      setOrder(fetched);
      hasLoadedOrderRef.current = true;
      setLoadError(null);
    } catch (error) {
      if (!isMountedRef.current) return;
      // A failed refresh must not destroy a receipt already on screen —
      // keep the document and surface the failure as a toast instead.
      if (hasLoadedOrderRef.current) {
        show(t('order.receipt.refreshFailed'), 'error');
      } else {
        setLoadError(t('order.receipt.loadFailed'));
      }
    } finally {
      if (isMountedRef.current) setIsLoading(false);
    }
  }, [orderId, show, t]);

  useEffect(() => {
    void fetchOrder();
  }, [fetchOrder]);

  // Pull-to-refresh — the "this receipt will update" promise below is only
  // true if the document can actually be re-fetched on demand.
  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await fetchOrder();
    } finally {
      if (isMountedRef.current) setIsRefreshing(false);
    }
  }, [fetchOrder]);

  const isBuyer = currentUser?.id === order?.buyerId;
  const isSeller = currentUser?.id === order?.sellerId;

  const handleShare = useCallback(async () => {
    if (!order) return;
    haptics.tap();
    const shortId = order.id.slice(0, 8).toUpperCase();
    const total = formatFromFiat(order.totalGbp, 'GBP', { displayMode: 'fiat' });
    const status = humaniseStatus(order.status);
    const date = formatReceiptDate(order.createdAt);
    try {
      await Share.share({
        message: t('order.receipt.shareMessage', {
          id: shortId,
          status,
          date,
          total }) });
    } catch {
      show(t('order.receipt.shareFailed'), 'error');
    }
  }, [order, formatFromFiat, show, t]);

  const handleCopyOrderId = useCallback(async () => {
    if (!order) return;
    haptics.tap();
    try {
      await Clipboard.setString(order.id);
      show(t('order.receipt.idCopied'), 'success');
    } catch {
      show(t('order.receipt.idCopyFailed'), 'error');
    }
  }, [order, show, t]);

  // Print is only available on web platforms where window.print() exists.
  // On native platforms this button is not rendered (no inert affordance).
  const handlePrint = useCallback(() => {
    haptics.tap();
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  }, []);

  if (isLoading) {
    return (
      <View style={[styles.container, themed.container]}>
        <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />
        <ScreenHeader
          title={t('order.receipt.title')}
          onBack={() => navigation.goBack()}
          style={{ paddingTop: insets.top, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}
        />
        <View style={styles.skeletonContainer}>
          {/* Receipt header skeleton */}
          <SkeletonLoader width={100} height={12} borderRadius={Radius.sm} />
          <SkeletonLoader width={140} height={20} borderRadius={Radius.lg} style={{ marginTop: Space.sm }} />
          <SkeletonLoader width="80%" height={14} borderRadius={Radius.md} style={{ marginTop: Space.sm }} />
          {/* Item row skeleton */}
          <View style={styles.skeletonItemRow}>
            <SkeletonLoader width={56} height={56} borderRadius={Radius.md} />
            <View style={{ flex: 1, gap: Space.xsSm }}>
              <SkeletonLoader width="70%" height={14} borderRadius={Radius.md} />
              <SkeletonLoader width="40%" height={12} borderRadius={Radius.sm} />
            </View>
          </View>
          {/* Transaction rows skeleton */}
          {Array.from({ length: 5 }).map((_, i) => (
            <View key={i} style={styles.skeletonTxRow}>
              <SkeletonLoader width="50%" height={12} borderRadius={Radius.sm} />
              <SkeletonLoader width={70} height={12} borderRadius={Radius.sm} />
            </View>
          ))}
        </View>
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={[styles.container, themed.container]}>
        <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />
        <ScreenHeader
          title={t('order.receipt.title')}
          onBack={() => navigation.goBack()}
          style={{ paddingTop: insets.top, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}
        />
        <View style={styles.errorContainer}>
          <AppIcon name={isOffline ? 'cloud-offline-outline' : 'alert-circle-outline'} size={IconSize.hero} color="textMuted" decorative />
          <Text style={[styles.errorTitle, themed.errorTitle]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{isOffline ? t('order.receipt.offlineTitle') : t('order.receipt.loadErrorTitle')}</Text>
          {!isOffline && <Text style={[themed.pendingText, { color: colors.textMuted, marginTop: Space.xs }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('order.receipt.loadErrorSubtitle')}</Text>}
          <Pressable style={({ pressed }) => [styles.retryBtn, themed.retryBtn, pressed && styles.retryBtnPressed]} onPress={() => { setLoadError(null); setIsLoading(true); void fetchOrder(); }} accessibilityRole="button" accessibilityLabel={t('common:buttons.retry')}>
            <Text style={[styles.retryBtnText, themed.retryBtnText]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('common:buttons.retry')}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (!order) {
    return (
      <View style={[styles.container, themed.container]}>
        <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />
        <ScreenHeader
          title={t('order.receipt.title')}
          onBack={() => navigation.goBack()}
          style={{ paddingTop: insets.top, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}
        />
        <View style={styles.errorContainer}>
          <AppIcon concept="document" size={IconSize.hero} color="textMuted" decorative />
          <Text style={[styles.errorTitle, themed.errorTitle]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('order.receipt.notFoundTitle')}</Text>
          <Text style={[themed.pendingText, { color: colors.textMuted, marginTop: Space.xs }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('order.receipt.notFoundSubtitle')}</Text>
        </View>
      </View>
    );
  }

  if (!isBuyer && !isSeller) {
    return (
      <View style={[styles.container, themed.container]}>
        <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />
        <ScreenHeader
          title={t('order.receipt.title')}
          onBack={() => navigation.goBack()}
          style={{ paddingTop: insets.top, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}
        />
        <View style={styles.errorContainer}>
          <AppIcon concept="lock" size={IconSize.hero} color="textMuted" decorative />
          <Text style={[styles.errorTitle, themed.errorTitle]}>{t('order.receipt.noAccess')}</Text>
        </View>
      </View>
    );
  }

  const shortOrderId = order.id.slice(0, 8).toUpperCase();
  const statusLabel = humaniseStatus(order.status);
  const normalisedStatus = normaliseOrderStatus(order.status);
  const isReceiptFinal = isTerminalStatus(normalisedStatus);
  // Status stamp — the document's headline fact, rendered in the canonical
  // order-status tone (same badge grammar as the orders ledger). Tint and
  // ink arrive as one semantic pair; no alpha is concatenated onto a hex.
  const statusBadge = getStatusBadgeColors(order.status, colors);
  const statusColor = statusBadge.foreground;
  const fulfilment = order.fulfilmentSnapshot ?? null;
  const hasDeliveryFacts = Boolean(
    order.trackingNumber
    || fulfilment?.destinationSummary
    || fulfilment?.serviceName
    || order.shippingProvider
    || order.shipByDate
    || order.shippedAt
    || order.deliveredAt);
  const etaLabel = fulfilment?.etaMinDays != null && fulfilment?.etaMaxDays != null
    ? fulfilment.etaMinDays === fulfilment.etaMaxDays
      ? t('order.receipt.etaDay', { count: fulfilment.etaMinDays })
      : t('order.receipt.etaDaysRange', { min: fulfilment.etaMinDays, max: fulfilment.etaMaxDays })
    : null;
  // Escrow projection — the seller's most-asked question on a receipt.
  const releaseLabel = isSeller
    ? order.moneyProjection?.releasedAt
      ? t('order.receipt.releasedAt', { date: formatReceiptDate(order.moneyProjection.releasedAt) })
      : order.moneyProjection?.estimatedReleaseAt
        ? t('order.receipt.estimatedRelease', { date: formatReceiptDate(order.moneyProjection.estimatedReleaseAt) })
        : null
    : null;

  const fiatOpts = { displayMode: 'fiat' as const };
  const subtotal = formatFromFiat(order.subtotalGbp, 'GBP', fiatOpts);
  const platformCharge = formatFromFiat(order.platformChargeGbp, 'GBP', fiatOpts);
  const postage = formatFromFiat(order.postageFeeGbp, 'GBP', fiatOpts);
  const total = formatFromFiat(order.totalGbp, 'GBP', fiatOpts);
  const buyerProtectionFee = order.buyerProtectionFeeGbp;
  const hasBuyerProtection = buyerProtectionFee != null && buyerProtectionFee !== 0;
  // The backend stores the buyer-protection fee in both columns
  // (buyer_protection_fee_gbp === platform_charge_gbp) — rendering both
  // rows would double-count one fee. A single "Buyer protection" row is
  // the unified label; "Platform charge" only appears when a legacy order
  // genuinely carries a different figure (mirrors TransactionBreakdown).
  const feesAreDuplicate = hasBuyerProtection && buyerProtectionFee === order.platformChargeGbp;

  const counterpartyRole = isBuyer ? t('order.receipt.roleSeller') : t('order.receipt.roleBuyer');
  const counterparty = isBuyer ? order.seller : order.buyer;
  const counterpartyName = counterparty?.username ?? t('order.receipt.unknownUser');

  // ── Order-confirmation hero (eBay xo_success_order_confimation) ──
  // "Thanks for your order!" is the post-purchase beat — truthful only in
  // the freshness window after payment. A months-old receipt re-opened
  // from order detail keeps the plain document header instead of
  // re-celebrating a stale purchase.
  const paidAtMs = Date.parse(order.paidAt ?? order.createdAt);
  const showConfirmationHero =
    isBuyer &&
    !isReceiptFinal &&
    order.paidAt != null &&
    Number.isFinite(paidAtMs) &&
    Date.now() - paidAtMs < CONFIRMATION_FRESHNESS_MS;

  return (
    <View style={[styles.container, themed.container]}>
      <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />

      <ScreenHeader
        title={t('order.receipt.title')}
        onBack={() => navigation.goBack()}
        rightAction={
          <View style={styles.headerRight}>
            {Platform.OS === 'web' && (
              <Pressable
                style={({ pressed }) => [styles.headerBtn, pressed && styles.headerBtnPressed]}
                onPress={handlePrint}
                accessibilityRole="button"
                accessibilityLabel={t('order.receipt.printA11y')}
              >
                <AppIcon name="print-outline" size={IconGrammar.standard} color="textPrimary" decorative />
              </Pressable>
            )}
            <Pressable style={({ pressed }) => [styles.headerBtn, pressed && styles.headerBtnPressed]} onPress={handleShare} accessibilityRole="button" accessibilityLabel={t('order.receipt.shareCta')}>
              <AppIcon concept="share" size={IconGrammar.standard} color="textPrimary" decorative />
            </Pressable>
          </View>
        }
        style={{ paddingTop: insets.top, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}
      />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: Space.xlXxl + insets.bottom }]}
        refreshControl={
          <AppRefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={colors.textMuted}
          />
        }
      >
        {/* Order-confirmation hero — the eBay xo_success beat, shown only
            to the buyer inside the freshness window after payment. The
            "Get it" line carries the purchased ETA window when the
            fulfilment snapshot provides one; it never invents a date. */}
        {showConfirmationHero ? (
          <View style={styles.successHeader}>
            <View style={[styles.successIconWrap, themed.successIconWrap]}>
              <AppIcon concept="check" size={IconSize.xl} color="successText" decorative />
            </View>
            <Text style={[styles.successTitle, themed.successTitle]}>
              {tOrders('confirmation.title')}
            </Text>
            <Text style={[styles.successSubtitle, themed.successSubtitle]}>
              {tOrders('confirmation.orderNumber', { id: shortOrderId })}
            </Text>
            {etaLabel ? (
              <Text style={[styles.successSubtitle, themed.successSubtitle]}>
                {tOrders('confirmation.getIt', { eta: etaLabel })}
              </Text>
            ) : null}
          </View>
        ) : null}

        {/* Success header for completed orders */}
        {!showConfirmationHero && isReceiptFinal && normalisedStatus !== 'cancelled' && normalisedStatus !== 'refunded' ? (
          <View style={styles.successHeader}>
            <View style={[styles.successIconWrap, themed.successIconWrap]}>
              <AppIcon concept="check" size={IconSize.xl} color="successText" decorative />
            </View>
            <Text style={[styles.successTitle, themed.successTitle]}>
              {isBuyer ? t('order.receipt.completeTitle') : t('order.receipt.receivedTitle')}
            </Text>
            <Text style={[styles.successSubtitle, themed.successSubtitle]}>{t('order.receipt.receiptNumber', { id: shortOrderId })}</Text>
          </View>
        ) : null}

        {/* The receipt document — the one contained panel on this surface.
            Identifier on the left, status stamp on the right: the two facts
            a receipt must answer at a glance. No inner title duplicating
            the screen header. */}
        <View style={[styles.receiptCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.receiptHeader}>
            <Pressable
              onPress={handleCopyOrderId}
              hitSlop={HitSlop.around(IconSize.md)}
              accessibilityRole="button"
              accessibilityLabel={t('order.receipt.copyIdA11y', { id: shortOrderId })}
            >
              <View style={styles.orderIdRow}>
                <Text style={[styles.orderIdLabel, themed.orderIdLabel]}>#{shortOrderId}</Text>
                <AppIcon name="copy-outline" size={IconSize.xs} color="textMuted" decorative />
              </View>
            </Pressable>
            <View style={[styles.statusStamp, { backgroundColor: statusBadge.background }]}>
              <View style={[styles.statusStampDot, { backgroundColor: statusColor }]} />
              <Text style={[styles.statusStampText, { color: statusColor }]} numberOfLines={1}>
                {statusLabel}
              </Text>
            </View>
          </View>

          <View style={styles.receiptSection}>
            <ReceiptRow label={t('order.receipt.rowDate')} value={formatReceiptDate(order.createdAt)} />
            {order.paidAt ? (
              <ReceiptRow label={t('order.receipt.rowPaid')} value={formatReceiptDate(order.paidAt)} />
            ) : null}
            {/* The checkout-hold deadline is a fact of an unpaid order —
                shown only while the hold is live. Whether it is live is the
                server's answer (reservationExpired, decided by the database
                clock that owns the deadline), not this device's clock: a
                receipt must not promise "pay by" on an order the API will
                refuse, and must not drop the line on an order the server still
                holds. resolveOrderHoldNotice is the same rule the order detail
                header and the ledger rows resolve with. */}
            {order.checkoutExpiresAt && resolveOrderHoldNotice(
              normalisedStatus,
              order.reservationStatus,
              order.reservationExpired,
              getReservationNoticeState(order.checkoutExpiresAt, Date.now()),
            ) === 'held' ? (
                <ReceiptRow label={t('order.receipt.payBy')} value={formatReceiptDate(order.checkoutExpiresAt)} />
              ) : null}
            <ReceiptRow label={counterpartyRole} value={`@${counterpartyName}`} />
            {releaseLabel ? (
              <ReceiptRow label={t('order.receipt.rowFunds')} value={releaseLabel} />
            ) : null}
            {order.inspectionDeadlineAt ? (
              <ReceiptRow label={t('order.receipt.rowInspectionEnds')} value={formatReceiptDate(order.inspectionDeadlineAt)} />
            ) : null}
          </View>

          <View style={[styles.receiptDivider, themed.receiptDivider]} />

          {/* Itemized item — image + title + price for visual verification */}
          <View style={styles.receiptSection}>
            <Text style={[styles.sectionLabel, themed.sectionLabel]}>{t('checkout.item')}</Text>
            <View style={styles.itemizedRow}>
              {order.listingImageUrl ? (
                <CachedImage
                  uri={order.listingImageUrl}
                  style={styles.itemThumb}
                  contentFit="cover"
                />
              ) : (
                <View style={[styles.itemThumb, styles.itemThumbPlaceholder]}>
                  <AppIcon concept="image" size={IconSize.md} color="textMuted" decorative />
                </View>
              )}
              <View style={styles.itemizedInfo}>
                <Text style={[styles.itemizedTitle, { color: colors.textPrimary }]} numberOfLines={2}>
                  {order.listingTitle}
                </Text>
                <Text style={[styles.itemizedPrice, { color: colors.textSecondary }]}>
                  {subtotal}
                </Text>
              </View>
            </View>
          </View>

          <View style={[styles.receiptDivider, themed.receiptDivider]} />

          <View style={styles.receiptSection}>
            <Text style={[styles.sectionLabel, themed.sectionLabel]}>{t('order.receipt.breakdownTitle')}</Text>
            <ReceiptRow label={t('checkout.item')} value={subtotal} />
            {hasBuyerProtection && (
              <ReceiptRow label={t('checkout.buyerProtection')} value={formatFromFiat(buyerProtectionFee!, 'GBP', fiatOpts)} />
            )}
            {!feesAreDuplicate && (
              <ReceiptRow label={t('order.receipt.platformCharge')} value={platformCharge} />
            )}
            {/* W30-A: the postage line names its pricing model — the exact
                covered-by-seller wording on seller-paid lines, "Combined
                postage" when the order billed inside a combined group. */}
            <ReceiptRow
              label={
                order.postageModel === 'combined_payer' ||
                order.postageModel === 'combined_member'
                  ? t('order.receipt.combinedPostage')
                  : t('checkout.delivery')
              }
              value={
                order.postageModel === 'seller_covered'
                  ? t('order.receipt.sellerCoveredDelivery')
                  : postage
              }
            />
            <View style={[styles.totalRow, { borderTopColor: colors.border }]}>
              <Text style={[styles.totalLabel, themed.totalLabel]}>{t('checkout.total')}</Text>
              <Text style={[styles.totalValue, themed.totalValue]}>{total}</Text>
            </View>
          </View>

          {hasDeliveryFacts ? (
            <>
              <View style={[styles.receiptDivider, themed.receiptDivider]} />
              <View style={styles.receiptSection}>
                <Text style={[styles.sectionLabel, themed.sectionLabel]}>{t('checkout.delivery')}</Text>
                {fulfilment?.destinationSummary ? (
                  <ReceiptRow label={t('order.receipt.rowDeliverTo')} value={fulfilment.destinationSummary} />
                ) : null}
                {fulfilment?.serviceName ? (
                  <ReceiptRow label={t('order.receipt.rowService')} value={fulfilment.serviceName} />
                ) : null}
                {order.shippingProvider ? (
                  <ReceiptRow label={t('order.receipt.rowCarrier')} value={order.shippingProvider} />
                ) : null}
                {etaLabel ? (
                  <ReceiptRow label={t('order.receipt.rowEta')} value={etaLabel} />
                ) : null}
                {!isReceiptFinal && order.shipByDate && !order.shippedAt ? (
                  <ReceiptRow label={t('order.receipt.rowShipBy')} value={formatReceiptDate(order.shipByDate)} />
                ) : null}
                {order.trackingNumber ? (
                  <ReceiptRow label={t('checkout.tracking')} value={order.trackingNumber} />
                ) : null}
                {order.shippedAt ? (
                  <ReceiptRow label={t('order.receipt.rowShipped')} value={formatReceiptDate(order.shippedAt)} />
                ) : null}
                {order.deliveredAt ? (
                  <ReceiptRow label={t('order.receipt.rowDelivered')} value={formatReceiptDate(order.deliveredAt)} />
                ) : null}
              </View>
            </>
          ) : null}

          <View style={[styles.receiptDivider, themed.receiptDivider]} />

          <View style={styles.immutableNotice}>
            <AppIcon concept="lock" size={IconSize.micro} color="textMuted" decorative />
            <Text style={[styles.immutableText, themed.immutableText]}>
              {t('order.receipt.immutableNotice')}
            </Text>
          </View>

          {!isReceiptFinal && (
            <View style={styles.pendingNotice}>
              <AppIcon concept="clock" size={IconSize.micro} color="textMuted" decorative />
              <Text style={[styles.pendingText, themed.pendingText]}>
                {t('order.receipt.pendingNotice')}
              </Text>
            </View>
          )}

          {/* What happens next — the forward path this order is actually
              on. resolveReceiptNextSteps returns null for refunding,
              carrier-failure and unknown states so the receipt never
              promises a dispatch pipeline that no longer applies.
              The rows are rendered by the same component OrderDetail and the
              purchase confirmation use: one step grammar, one icon set, one
              connector rule across every order surface. */}
          {!isReceiptFinal && isBuyer && (() => {
            const plan = resolveReceiptNextSteps(normalisedStatus);
            if (!plan) return null;
            const entries: TimelineEntry[] = plan.steps.map((step, index) => ({
              id: `next-${step}`,
              label: t(`order.receipt.next.${step}`),
              state: index === plan.activeIndex ? 'active' : 'pending' }));
            return (
              <View style={[styles.nextStepsBlock, themed.nextStepsBlock]}>
                <Text style={[styles.nextStepsTitle, themed.nextStepsTitle]}>{t('order.receipt.nextTitle')}</Text>
                <OrderTrackingTimeline entries={entries} />
              </View>
            );
          })()}
        </View>

        <Pressable
          style={({ pressed }) => [styles.viewDetailBtn, pressed && styles.viewDetailBtnPressed]}
          onPress={() => navigation.replace('OrderDetail', { orderId })}
          accessibilityRole="button"
          accessibilityLabel={t('order.receipt.viewDetails')}
        >
          <Text style={[styles.viewDetailBtnText, themed.viewDetailBtnText]}>{t('order.receipt.viewDetails')}</Text>
          <AppIcon concept="forward" size={IconSize.sm} color="brand" decorative />
        </Pressable>

        <Pressable
          style={({ pressed }) => [styles.saveBtn, pressed && styles.saveBtnPressed]}
          onPress={handleShare}
          hitSlop={{ top: 8, bottom: 8 }}
          accessibilityRole="button"
          accessibilityLabel={t('order.receipt.shareA11y')}
        >
          <AppIcon name="share-social-outline" size={IconSize.compact} color="brand" decorative />
          <Text style={[styles.saveBtnText, themed.viewDetailBtnText]}>{t('order.receipt.shareCta')}</Text>
        </Pressable>

        {/* The receipt used to be a dead end: back to the item page, or into the
            order. A purchase is not the end of a browse session, and this is the
            exit that lets the receipt stand as the post-purchase surface instead
            of needing a second confirmation screen beside it. */}
        <Pressable
          style={({ pressed }) => [styles.saveBtn, pressed && styles.saveBtnPressed]}
          onPress={() => navigation.navigate('MainTabs')}
          hitSlop={{ top: 8, bottom: 8 }}
          accessibilityRole="button"
          accessibilityLabel={tOrders('confirmation.continueShopping')}
        >
          <AppIcon concept="store" size={IconSize.compact} color="brand" decorative />
          <Text style={[styles.saveBtnText, themed.viewDetailBtnText]}>{tOrders('confirmation.continueShopping')}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function ReceiptRow({ label, value }: { label: string; value: string }) {
  const { colors } = useAppTheme();
  const rowThemed = React.useMemo(() => ({
    label: { color: colors.textSecondary },
    value: { color: colors.textPrimary } }), [colors]);
  return (
    <View style={styles.receiptRow}>
      <Text style={[styles.receiptRowLabel, rowThemed.label]}>{label}</Text>
      <Text style={[styles.receiptRowValue, rowThemed.value]} numberOfLines={2}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1 },
  headerBtn: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  headerBtnPressed: {
    opacity: 0.5 },
  retryBtnPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.97 }] },
  viewDetailBtnPressed: {
    opacity: 0.6 },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center' },
  skeletonContainer: {
    flex: 1,
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    gap: Space.md },
  skeletonItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.sm },
  skeletonTxRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.xs },
  errorContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xl,
    gap: Space.md },
  errorTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    textAlign: 'center' },
  retryBtn: {
    paddingVertical: Space.md + 2,
    paddingHorizontal: Space.xl,
    borderRadius: Radius.lg,
    minHeight: Space.xxl,
    alignItems: 'center',
    justifyContent: 'center' },
  retryBtnText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  scrollContent: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md },
  successHeader: {
    alignItems: 'center',
    paddingVertical: Space.lg,
    gap: Space.xsSm },
  successIconWrap: {
    width: Space.xxl + Space.xxl + Space.xs,
    height: Space.xxl + Space.xxl + Space.xs,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Space.xs },
  successTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  successSubtitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  receiptCard: {
    padding: Space.md,
    // The receipt is a document — the single contained panel this surface
    // is allowed. Surface fill + hairline gives the ledger object-hood
    // without decorative chrome.
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth },
  receiptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Space.md },
  orderIdRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  orderIdLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing },
  // Status stamp — canonical dot+label pill in getStatusBadgeColors' tone, the
  // same grammar as the orders ledger badge.
  statusStamp: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.full },
  statusStampDot: {
    width: 6,
    height: 6,
    borderRadius: Radius.full },
  statusStampText: {
    fontSize: TypographyV2.captionElevated.size,
    fontFamily: TypographyV2.captionElevated.fontFamily },
  receiptSection: {
    gap: Space.sm },
  sectionLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textTransform: 'uppercase',
    letterSpacing: LetterSpacing.caps + 0.38,
    marginBottom: Space.xs },
  receiptRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.xs,
    gap: Space.md },
  receiptRowLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  receiptRowValue: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    textAlign: 'right',
    flex: 1 },
  receiptDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Space.md },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: Space.xs,
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth },
  totalLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  // The total is the document's dominant figure — priceList tabular bold,
  // clearly ranked above the body-size fee rows.
  totalValue: {
    fontSize: TypographyV2.priceList.size,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing },
  immutableNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xsSm },
  immutableText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight },
  pendingNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xsSm,
    marginTop: Space.xs },
  pendingText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight },
  nextStepsBlock: {
    marginTop: Space.md,
    paddingTop: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth },
  nextStepsTitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginBottom: Space.sm,
    letterSpacing: TypographyV2.body.letterSpacing },
  viewDetailBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    paddingVertical: Space.md,
    marginTop: Space.md,
    minHeight: Space.xxl },
  viewDetailBtnText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  // ── Itemized item row ──
  itemizedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md },
  itemThumb: {
    width: 56,
    height: 56,
    borderRadius: Radius.md },
  itemThumbPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent' },
  itemizedInfo: {
    flex: 1,
    gap: Space.xxs },
  itemizedTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    lineHeight: TypographyV2.body.lineHeight },
  itemizedPrice: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  // ── Save / share button ──
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    paddingVertical: Space.md - 2,
    minHeight: Space.xlXxl },
  saveBtnPressed: {
    opacity: 0.6 },
  saveBtnText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily } });
