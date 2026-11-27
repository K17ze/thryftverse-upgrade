import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { AppIcon } from '../components/common/AppIcon';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { FlagshipActionCluster } from '../components/flagship';
import { RootStackParamList } from '../navigation/types';
import { CommerceOrder, getOrder } from '../services/commerceApi';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { CachedImage } from '../components/CachedImage';
import { getListingCoverUri } from '../utils/media';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { ElevatedSurface } from '../components/ui/ElevatedSurface';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { OrderTrackingTimeline, type TimelineEntry } from '../components/orders/OrderTrackingTimeline';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { namespaceT } from '../i18n/i18n';
import { Radius, Space, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import {
  formatEtaWindowFromSnapshot,
  getStatusExplanation,
  getStatusTone,
  humaniseStatus,
  normaliseOrderStatus,
  resolveReceiptNextSteps,
  resolveStatusColor } from '../utils/orderDetailLogic';
type RouteT = RouteProp<RootStackParamList, 'Success'>;

/**
 * The post-payment landing.
 *
 * It is reached from exactly one place: the checkout funnel's settled path
 * (`hooks/checkout/useCheckoutPaymentFlow.ts` → `HapticPatterns.purchaseComplete()`
 * then `replace('Success', { orderId })`). Two consequences shape this screen.
 *
 * 1. The payment outcome is already known when this screen mounts. The order row is
 *    a second, separate read. So the confirmation states what actually happened, the
 *    row that has not arrived is covered by a skeleton, and a failed read is an error
 *    with a retry — not a sentence that sounds like one.
 *
 * 2. Every fact this screen used to invent already has an owner elsewhere in the app,
 *    and it now asks them instead of restating them: the status vocabulary
 *    (`orders.status.*`, behind `humaniseStatus` / `getStatusExplanation` / `getStatusTone`), the
 *    forward path an order can truthfully promise (`resolveReceiptNextSteps`, which returns
 *    null for cancelled, refunded, carrier-failure, terminal and unknown states), the delivery
 *    window (`formatEtaWindowFromSnapshot` — the fulfilment snapshot's own numbers, never a
 *    client-invented date), the confirmation copy (`orders.confirmation.*`), the read-failure
 *    and retry copy (`orders.detail.*`), and the timeline renderer `OrderTrackingTimeline` —
 *    the same component OrderDetail uses, so a purchase and its order page describe progress
 *    in one grammar.
 *
 * What the screen deliberately does not do: draw a fixed four-step "Order placed → Seller
 * prepares → Item shipped → Delivered" ladder with three rows saying nothing has happened yet.
 * That ladder reported states the app had not observed, in English only, and differently from
 * the wording the same order shows a minute later on its own page. A confirmation screen
 * should say what is true now, and what genuinely comes next.
 */
export default function SuccessScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteT>();
  const { orderId } = route.params ?? {};
  const { colors, isDark } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('orders');
  const { formatFromFiat } = useFormattedPrice();

  const [order, setOrder] = useState<CommerceOrder | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  // A re-read is a user action, so it is state: the retry button re-runs the same
  // effect rather than reaching into the closure of the first attempt.
  const [readAttempt, setReadAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    const readOrder = async () => {
      try {
        const fetched = await getOrder(orderId);
        if (cancelled) return;
        setOrder(fetched);
        setLoadFailed(false);
      } catch {
        // The payment is not in question here — only this read. The order exists
        // server-side either way, which is why "View order" stays available.
        if (cancelled) return;
        setLoadFailed(true);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void readOrder();
    return () => { cancelled = true; };
  }, [orderId, readAttempt]);

  const handleViewOrder = useCallback(() => {
    navigation.replace('OrderDetail', { orderId });
  }, [navigation, orderId]);

  const handleContinueBrowsing = useCallback(() => {
    navigation.navigate('MainTabs');
  }, [navigation]);

  const handleOpenSupport = useCallback(() => {
    navigation.navigate('OrderSupport', { orderId });
  }, [navigation, orderId]);

  const handleRetryRead = useCallback(() => {
    setReadAttempt((attempt) => attempt + 1);
  }, []);

  // Derived from the order row the server actually returned. No defaults, no
  // optimistic reading of a status that has not arrived.
  const reportedStatus = order ? normaliseOrderStatus(order.status) : '';
  const tone = order ? getStatusTone(reportedStatus) : 'muted';
  // This screen has one entrance: the checkout funnel after the payment settled. A
  // just-paid row can still read `created` on the way there, and `created` resolves
  // to a forward path whose first step is payment. The payment is the one fact this
  // screen is entitled to assume, so the row is read from that step forward rather
  // than offering the person back the action they have just completed.
  const forwardStatus = reportedStatus === 'created' ? 'paid' : reportedStatus;
  const nextPlan = order ? resolveReceiptNextSteps(forwardStatus) : null;
  const etaWindow = order ? formatEtaWindowFromSnapshot(order.fulfilmentSnapshot) : null;
  const shortOrderId = orderId.slice(-8).toUpperCase();
  const sellerUsername = order?.seller?.username ?? null;
  const listingTitle = order?.listingTitle?.trim() ?? '';
  const statusColor = resolveStatusColor(tone, colors);

  // The forward path rendered in the same grammar OrderDetail uses for progress:
  // the step this order is genuinely waiting on, then the ones behind it.
  const forwardEntries: TimelineEntry[] = nextPlan
    ? nextPlan.steps.map((step, index) => ({
        id: `next-${step}`,
        label: namespaceT('commerce')(`order.receipt.next.${step}`),
        state: index === nextPlan.activeIndex ? 'active' : 'pending' }))
    : [];

  // A settled purchase arrives as a confirmation. An order the resolver itself will
  // not promise a next step for — cancelled, refunded, refunding, delivered, returned,
  // or a status this build does not recognise — is reported in the state the server
  // actually reports, because "Thanks for your order!" over a delivered or refunded
  // order is a headline about the payment while the screen is holding an order.
  const hasForwardPath = nextPlan !== null;
  const reportsState = order !== null && !hasForwardPath;
  const heroConcept = !reportsState
    ? 'check'
    : tone === 'danger'
      ? 'error'
      : tone === 'pending'
        ? 'pending'
        : 'check';

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.centerContent}>
          <View style={styles.hero}>
            <AppIcon
              concept={heroConcept}
              size="display"
              color={reportsState ? statusColor : colors.successText}
              style={styles.successIcon}
              decorative />

            <View>
              <Text style={styles.title} accessibilityRole="header">
                {reportsState ? humaniseStatus(reportedStatus) : t('confirmation.title')}
              </Text>
              <Text style={styles.subtitle}>
                {t('confirmation.orderNumber', { id: shortOrderId })}
                {/* The window is the fulfilment snapshot's own estimate. No snapshot,
                    no promise — the same rule the receipt follows. */}
                {etaWindow && hasForwardPath
                  ? <>{'\n'}{t('confirmation.getIt', { eta: etaWindow })}</>
                  : null}
              </Text>
              {reportsState ? (
                <Text style={styles.statusBody} accessibilityLiveRegion="polite">
                  {getStatusExplanation(reportedStatus)}
                </Text>
              ) : null}
            </View>
          </View>

          {/* What was bought — the object the confirmation is about. */}
          {order ? (
            <View style={styles.orderCardWrap}>
              <ElevatedSurface variant="surface" style={styles.orderCard}>
                {order.listingImageUrl ? (
                  <CachedImage
                    uri={getListingCoverUri([order.listingImageUrl], '')}
                    style={styles.orderImage}
                    contentFit="cover"
                  />
                ) : (
                  <View style={[styles.orderImage, styles.orderImageEmpty]} />
                )}
                <View style={styles.orderInfo}>
                  {listingTitle ? (
                    <Text style={styles.orderTitle} numberOfLines={2}>{listingTitle}</Text>
                  ) : null}
                  {/* No name is better than an invented one: an ID fragment dressed up as
                      a handle reads as a seller and is not one. */}
                  {sellerUsername ? (
                    <Text style={styles.orderSeller} numberOfLines={1}>
                      {t('confirmation.seller', { seller: sellerUsername })}
                    </Text>
                  ) : null}
                  <Text style={styles.orderAmount}>{formatFromFiat(order.totalGbp, 'GBP')}</Text>
                </View>
              </ElevatedSurface>
            </View>
          ) : null}

          {/* Loading reads as the layout it is standing in for, not as a sentence
              about a request. */}
          {isLoading && !order ? (
            <View style={styles.orderCardWrap}>
              <View style={styles.orderCard}>
                <SkeletonLoader width={ORDER_MEDIA} height={ORDER_MEDIA} borderRadius={Radius.md} />
                <View style={styles.orderInfo}>
                  <SkeletonLoader width="80%" height={TypographyV2.bodyStrong.lineHeight} />
                  <SkeletonLoader width="45%" height={TypographyV2.meta.lineHeight} />
                </View>
              </View>
            </View>
          ) : null}

          {loadFailed ? (
            <View style={styles.errorBlock} accessibilityLiveRegion="polite">
              <AppIcon concept="error" size="md" color={colors.dangerText} decorative />
              <View style={styles.errorBody}>
                <Text style={styles.errorTitle}>{t('detail.loadErrorTitle')}</Text>
                <Text style={styles.errorText}>{t('detail.loadErrorBody')}</Text>
                <AnimatedPressable
                  onPress={handleRetryRead}
                  activeOpacity={0.85}
                  scaleValue={0.98}
                  hapticFeedback="light"
                  accessibilityRole="button"
                  accessibilityLabel={t('detail.retryLoadA11y')}
                >
                  <View style={styles.retryControl}>
                    <AppIcon concept="refresh" size="sm" color="brand" decorative />
                    <Text style={styles.retryLabel}>{t('detail.retry')}</Text>
                  </View>
                </AnimatedPressable>
              </View>
            </View>
          ) : null}

          {/* The forward path — only the one this order is actually on.
              resolveReceiptNextSteps answers null for cancelled, refunded, refunding,
              carrier-failure, terminal and unknown states, so no screen in this app
              promises a dispatch pipeline to an order that has left it. */}
          {order && nextPlan ? (
            <View style={styles.nextWrap}>
              <Text style={styles.nextTitle}>{namespaceT('commerce')('order.receipt.nextTitle')}</Text>
              <OrderTrackingTimeline entries={forwardEntries} />
            </View>
          ) : null}

          <View style={styles.supportRowWrap}>
            <AnimatedPressable
              onPress={handleOpenSupport}
              activeOpacity={0.85}
              scaleValue={0.98}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={t('detail.supportGetA11y')}
            >
              <View style={styles.supportIdentity}>
                <AppIcon name="help" size="md" color="textSecondary" decorative />
                <Text style={styles.supportText}>{t('detail.overflowGetHelp')}</Text>
                <AppIcon concept="chevron-right" size="xs" color="textMuted" decorative />
              </View>
            </AnimatedPressable>
          </View>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <FlagshipActionCluster
          actions={[
            { label: namespaceT('messaging')('orders.viewOrder'), onPress: handleViewOrder, variant: 'primary' },
            { label: t('confirmation.continueShopping'), onPress: handleContinueBrowsing, variant: 'secondary' },
          ]}
          layout="stack"
        />
      </View>
    </SafeAreaView>
  );
}

/** Matches the order card's own media box, so the skeleton is that box. */
const ORDER_MEDIA = Space.xxl + Space.xl + Space.xs;

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollContent: { flexGrow: 1, paddingHorizontal: Space.lg },
  centerContent: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: Space.xl + Space.xl - 8, paddingBottom: Space.lg },
  hero: { alignItems: 'center' },
  successIcon: {
    marginBottom: Space.lg },

  title: { fontSize: TypographyV2.priceHero.size, fontFamily: TypographyV2.priceHero.fontFamily, color: colors.textPrimary, marginBottom: Space.smMd, textAlign: 'center' },
  subtitle: { fontSize: TypographyV2.bodyStrong.size, fontFamily: TypographyV2.bodyStrong.fontFamily, color: colors.textSecondary, textAlign: 'center', lineHeight: TypographyV2.bodyStrong.lineHeight },
  statusBody: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: Space.sm,
    lineHeight: TypographyV2.body.lineHeight },

  orderCardWrap: { width: '100%', marginTop: Space.lg },
  orderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smMd,
    padding: Space.smMd,
    borderRadius: Radius.lg,
    backgroundColor: colors.surfaceAlt },
  orderImage: { width: ORDER_MEDIA, height: ORDER_MEDIA, borderRadius: Radius.md },
  orderImageEmpty: {
    // No media on this projection is a known absence, not a broken image: the
    // surface tone stands in rather than a placeholder graphic.
    backgroundColor: colors.surfaceAlt },
  orderInfo: { flex: 1, gap: Space.xxs },
  orderTitle: { fontSize: TypographyV2.bodyStrong.size, fontFamily: TypographyV2.bodyStrong.fontFamily, color: colors.textPrimary },
  orderSeller: { fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily, color: colors.textSecondary },
  orderAmount: { fontSize: TypographyV2.bodyStrong.size, fontFamily: TypographyV2.bodyStrong.fontFamily, color: colors.textPrimary, marginTop: Space.xxs },

  errorBlock: {
    width: '100%',
    marginTop: Space.lg,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.smMd },
  errorBody: {
    flex: 1,
    gap: Space.xs },
  errorTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textPrimary },
  errorText: {
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    color: colors.textSecondary,
    lineHeight: TypographyV2.metaCopy.lineHeight },
  retryControl: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    alignSelf: 'flex-start',
    paddingVertical: Space.xsSm,
    paddingRight: Space.smMd,
    paddingLeft: Space.sm },
  retryLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.brand },

  nextWrap: {
    width: '100%',
    marginTop: Space.xl + 4,
    paddingHorizontal: Space.xs },
  nextTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    marginBottom: Space.smPlus,
    textAlign: 'left' },

  supportRowWrap: { marginTop: Space.lg, width: '100%' },
  supportIdentity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: Space.smMd,
    paddingVertical: Space.xsSm },
  supportText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textPrimary },

  footer: { paddingHorizontal: Space.lg, paddingBottom: Space.xl + Space.xl - 8, gap: Space.smMd } });
}
