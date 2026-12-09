import React, { useState, useMemo, useCallback } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { FlashList } from '@shopify/flash-list';
import { useFocusEffect, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { AppIcon } from '../components/common/AppIcon';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Radius, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { RootStackParamList } from '../navigation/types';
import { FlagshipScreen, FlagshipHeader, SkeletonBlock, SkeletonTextLine } from '../components/flagship';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppCheckbox } from '../components/primitives/AppCheckbox';
import { AppButton } from '../components/ui/AppButton';
import { CachedImage } from '../components/CachedImage';
import { EmptyState } from '../components/EmptyState';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { useBackendData } from '../context/BackendDataContext';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useHaptic } from '../hooks/useHaptic';
import { useSellerTrust, type SellerTrustSummary } from '../platform/product';
// Side-effect import: initializes i18next so namespaced copy resolves even
// when this screen mounts outside the app shell (tests, previews).
import '../i18n/i18n';
import { useAppTranslation } from '../i18n/useAppTranslation';
import {
  BUNDLE_DISCOUNT_MIN_ITEMS,
  BUNDLE_LISTING_IDS_MAX,
  projectBundleSaving,
} from '../utils/bundleBagPricing';

type NavT = NativeStackNavigationProp<RootStackParamList>;
type RouteT = RouteProp<RootStackParamList, 'BundleBag'>;

/**
 * GET /sellers/:id publishes the seller's bundle offer inside the trust
 * payload (W26-B). SellerTrustSummary doesn't declare the fields yet, so
 * the bag reads them through this local extension — absent/0 means no
 * offer, never a fabricated discount. The projection itself lives in
 * utils/bundleBagPricing (unit-tested against the server anchor rule).
 */
type BundleSellerTrust = SellerTrustSummary & {
  bundleDiscountPct?: number | null;
  bundleDiscountMinItems?: number | null;
};

export default function BundleBagScreen() {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<NavT>();
  const route = useRoute<RouteT>();
  const { sellerId, sellerName } = route.params ?? { sellerId: '', sellerName: '' };
  const { listings, isSyncing, lastError, lastErrorRetryable, refreshListings } = useBackendData();
  const { formatFromFiat } = useFormattedPrice();
  const haptic = useHaptic();
  const { t } = useAppTranslation('commerce');
  // The seller's published bundle offer — same GET /sellers/:id payload
  // the item page's trust dossier reads (shared react-query cache).
  const { data: sellerTrust } = useSellerTrust(sellerId || undefined);
  const bundleTrust = sellerTrust as BundleSellerTrust | null | undefined;

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [refreshing, setRefreshing] = useState(false);

  const sellerListings = useMemo(() => {
    return listings.filter((l) => l.sellerId === sellerId && !l.isSold);
  }, [listings, sellerId]);

  const selectedItems = useMemo(() => {
    return sellerListings.filter((l) => selectedIds.has(l.id));
  }, [sellerListings, selectedIds]);

  const subtotal = useMemo(() => {
    return selectedItems.reduce((sum, l) => sum + l.price, 0);
  }, [selectedItems]);

  // The seller's authoritative bundle offer — the server emits 0 when the
  // switch is off, so a pct the seller didn't publish can never project a
  // saving. minItems defaults to the server constant when unpublished.
  const bundlePct = useMemo(() => {
    const pct = bundleTrust?.bundleDiscountPct;
    return typeof pct === 'number' && Number.isFinite(pct)
      ? Math.min(50, Math.max(0, Math.round(pct)))
      : 0;
  }, [bundleTrust?.bundleDiscountPct]);
  const bundleMinItems = useMemo(() => {
    const min = bundleTrust?.bundleDiscountMinItems;
    return typeof min === 'number' && Number.isFinite(min) && min > 0
      ? Math.round(min)
      : BUNDLE_DISCOUNT_MIN_ITEMS;
  }, [bundleTrust?.bundleDiscountMinItems]);

  // Projected bundle saving — the same anchor rule the server applies at
  // order-write (first minItems−1 checkouts price at list). Displayed in
  // the order the bag will check items out (list order).
  const bundleSaving = useMemo(
    () => projectBundleSaving(selectedItems, bundlePct, bundleMinItems),
    [selectedItems, bundlePct, bundleMinItems],
  );
  const bundleOfferActive = bundlePct > 0;

  // Shipping is not available from the backend for bundle orders — do not
  // fabricate a number. Show "Calculated at checkout" in the summary instead.
  const total = Math.max(0, subtotal - bundleSaving);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refreshListings();
    setRefreshing(false);
  }, [refreshListings]);

  // Propagation (§37.6): after a bundle checkout the bought listing is
  // sold, and the bag is the surface that still shows it as available.
  // Re-fetch on every RE-focus (not the first mount — the context already
  // feeds the screen) so the sequential check-out flow never offers a
  // sold item again.
  const hasMountedRef = React.useRef(false);
  useFocusEffect(useCallback(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    void refreshListings();
  }, [refreshListings]));

  const toggleSelect = useCallback((id: string) => {
    haptic.selection();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, [haptic]);

  const handleCheckout = () => {
    if (selectedItems.length < 2) {
      return;
    }
    // Mobile checkout is per-item: each selected listing becomes its own
    // order and payment. Declaring the full same-seller selection as
    // bundleListingIds lets POST /orders price the seller's bundle
    // discount against real purchase evidence — sibling orders created
    // or settled earlier in the session are what qualify it, so the
    // discount lands on the later checkouts exactly like web's bag
    // anchors. The server stays the price authority; the checkout screen
    // adopts its repriced total before any charge.
    const bundleIds = selectedItems.map((l) => l.id);
    navigation.navigate('Checkout', {
      itemId: selectedItems[0].id,
      bundleListingIds: bundleIds.length > 1
        ? bundleIds.slice(0, BUNDLE_LISTING_IDS_MAX)
        : undefined,
    });
  };

  const renderItem = ({ item }: { item: typeof sellerListings[0] }) => {
    const isSelected = selectedIds.has(item.id);
    return (
      <AnimatedPressable
        style={[styles.itemRow, isSelected && styles.itemRowSelected]}
        onPress={() => toggleSelect(item.id)}
        activeOpacity={0.85}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isSelected }}
        accessibilityLabel={isSelected
          ? t('bag.deselectItemA11y', { title: item.title })
          : t('bag.selectItemA11y', { title: item.title })}
      >
        {/* Canonical checkbox grammar as a pure visual: the row owns the
            press (and its haptic), so the primitive is render-only here —
            pointerEvents none keeps its internal Pressable from stealing
            the tap and double-toggling. */}
        <View style={{ pointerEvents: 'none' }}>
          <AppCheckbox checked={isSelected} onCheckedChange={() => {}} />
        </View>
        {item.images?.[0] ? (
          <CachedImage uri={item.images[0]} style={styles.itemImage} contentFit="cover" />
        ) : (
          <View style={[styles.itemImage, styles.itemImagePlaceholder]}>
            <AppIcon name="shirt-outline" size="md" color="textMuted" decorative />
          </View>
        )}
        <View style={styles.itemInfo}>
          <Text style={styles.itemTitle} numberOfLines={2}>{item.title}</Text>
          <Text style={styles.itemPrice}>{formatFromFiat(item.price, 'GBP', { displayMode: 'fiat' })}</Text>
          {item.size && <Text style={styles.itemMeta}>{t('bag.size', { size: item.size })}</Text>}
        </View>
      </AnimatedPressable>
    );
  };

  // A failed bag read is not an empty bag. The bag is a checkout path, so an
  // empty state on a failed load tells the buyer their items are gone when the
  // read simply did not come back — and offers "explore" where the only useful
  // action is retrying the read. `lastErrorRetryable` is the context's own
  // classification: an immediate Retry is offered only where one can succeed.
  const bagLoadFailed = Boolean(lastError) && sellerListings.length === 0;

  if (isSyncing && sellerListings.length === 0 && !bagLoadFailed) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('bag.title')} onBack={() => navigation.goBack()} />}>
        {/* EBAY-011: same-slot skeleton reserving the bag's final geometry —
            hero summary + selectable item rows — instead of a centred shimmer. */}
        <BagItemsSkeleton />
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('bag.title')} onBack={() => navigation.goBack()} />}
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      {sellerListings.length === 0 ? (
        <View style={styles.loadingBody}>
          {bagLoadFailed ? (
            <EmptyState
              icon="cloud-offline-outline"
              iconColor={colors.dangerText}
              title={t('bag.loadFailedTitle')}
              subtitle={t('bag.loadFailedBody')}
              ctaLabel={lastErrorRetryable ? t('common:buttons.retry') : undefined}
              onCtaPress={lastErrorRetryable ? () => { void refreshListings(); } : undefined}
            />
          ) : (
            <EmptyState
              icon="bag-outline"
              title={t('bag.emptyTitle')}
              subtitle={t('bag.emptySubtitle')}
              ctaLabel={t('bag.emptyCta')}
              onCtaPress={() => navigation.navigate('MainTabs', { screen: 'Explore' })}
            />
          )}
        </View>
      ) : (
        <View style={styles.body}>
          {/* Items are visible but the latest read failed: say the prices may
              lag rather than silently trading on a stale bag. */}
          {lastError ? (
            <SyncRetryBanner
              message={t('bag.syncDelayed')}
              onRetry={() => { void refreshListings(); }}
              isRetrying={isSyncing}
              retryLabel={t('common:buttons.retry')}
              telemetryContext="bundle_bag_sync"
            />
          ) : null}
          {/* Hero summary — flat, no card */}
          <View style={styles.heroWrap}>
            <View style={styles.heroRow}>
              <View style={styles.heroText}>
                <Text style={[styles.heroTitle, { color: colors.textPrimary }]}>
                  {t('bag.selectedCount', { count: selectedItems.length })}
                </Text>
                <Text style={[styles.heroSubtitle, { color: colors.textSecondary }]}>
                  {t('bag.sellerItems', {
                    count: sellerListings.length,
                    seller: sellerName ?? t('bag.thisSeller'),
                  })}
                </Text>
              </View>
            </View>
          </View>

          <FlashList
            data={sellerListings}
            keyExtractor={(item) => item.id}
            renderItem={renderItem}
            ItemSeparatorComponent={() => <View style={styles.itemSeparator} />}
            contentContainerStyle={styles.list}
            refreshControl={<AppRefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
            // Performance: bundle bags can list many seller items; FlashList
            // v2 handles recycling automatically.
          />

          {/* Sticky checkout footer */}
          {selectedItems.length > 0 && (
            <View style={styles.footer}>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t('bag.subtotal', { count: selectedItems.length })}</Text>
                <Text style={styles.summaryValue}>{formatFromFiat(subtotal, 'GBP', { displayMode: 'fiat' })}</Text>
              </View>
              {bundleOfferActive && selectedItems.length >= bundleMinItems && bundleSaving > 0 && (
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>{t('bag.bundleSaving', { pct: bundlePct })}</Text>
                  <Text style={[styles.summaryValue, styles.bundleSaveValue]}>
                    −{formatFromFiat(bundleSaving, 'GBP', { displayMode: 'fiat' })}
                  </Text>
                </View>
              )}
              {bundleOfferActive && selectedItems.length > 0 && selectedItems.length < bundleMinItems && (
                <Text style={styles.bundleHint}>
                  {t('bag.addMore', {
                    count: bundleMinItems - selectedItems.length,
                    pct: bundlePct,
                  })}
                </Text>
              )}
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t('checkout.shipping')}</Text>
                <Text style={styles.summaryValue}>{t('bag.calculatedAtCheckout')}</Text>
              </View>
              <View style={[styles.summaryRow, styles.totalRow]}>
                <Text style={styles.totalLabel}>{t('checkout.total')}</Text>
                <Text style={styles.totalValue}>{formatFromFiat(total, 'GBP', { displayMode: 'fiat' })}</Text>
              </View>
              <AppButton
                title={selectedItems.length < 2
                  ? t('bag.selectMinimum')
                  // Money-surface honesty: this tap purchases ONE listing
                  // (the first of the selection) — the button prices what
                  // it charges, never the whole selection's discounted
                  // total. The rest stay in the bag for the next tap.
                  : t('bag.checkoutFirstItemCta', {
                      count: selectedItems.length,
                      total: formatFromFiat(selectedItems[0].price, 'GBP', { displayMode: 'fiat' }),
                    })}
                variant="primary"
                size="lg"
                style={styles.checkoutBtn}
                onPress={handleCheckout}
                disabled={selectedItems.length < 2}
                accessibilityLabel={t('bag.checkoutA11y')}
                hapticFeedback="light"
              />
              {selectedItems.length >= 2 && (
                <>
                  <Text style={styles.bundleNote}>
                    {t('bag.paidIndividually')}
                  </Text>
                  <Text style={styles.bundleNote}>
                    {t('bag.restStayInBag', { count: selectedItems.length - 1 })}
                  </Text>
                </>
              )}
            </View>
          )}
        </View>
      )}
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  heroWrap: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: Space.sm },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md },
  heroText: { flex: 1 },
  heroTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  heroSubtitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.xxs },
  loadingBody: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center' },
  body: {
    flex: 1 },
  list: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: 300 },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus },
  itemRowSelected: {
    backgroundColor: colors.brandSubtle },
  itemSeparator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderSubtle },
  itemImage: {
    width: Space.xxl + Space.sm,
    height: Space.xxl + Space.sm,
    borderRadius: Radius.md,
    backgroundColor: colors.surfaceAlt },
  itemImagePlaceholder: {
    alignItems: 'center',
    justifyContent: 'center' },
  itemInfo: {
    flex: 1,
    gap: Space.xxs },
  itemTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  itemPrice: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    color: colors.textPrimary },
  itemMeta: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted },
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.surface,
    borderTopWidth: Stroke.standard,
    borderTopColor: colors.border,
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    gap: Space.xs },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.xxs },
  summaryLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary },
  summaryValue: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textPrimary },
  totalRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    marginTop: Space.xs,
    paddingTop: Space.sm },
  totalLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  totalValue: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    color: colors.textPrimary },
  checkoutBtn: {
    marginTop: Space.sm,
    width: '100%' },
  bundleSaveValue: {
    color: colors.successText },
  bundleHint: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    paddingVertical: Space.xxs },
  bundleNote: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    textAlign: 'center',
    paddingTop: Space.xxs } });
}
// ── Bundle bag loading skeleton (EBAY-011 same-slot loading) ──
// Reserves the bag's final geometry: the hero summary (selected count +
// seller line) and selectable item rows — Space.lg checkbox, the shared
// Space.xxl + Space.sm image box, and the title/price/meta text stack the
// live itemInfo declares. Rendered inside FlagshipScreen's default scroll
// padding, matching where the live hero and list land.
function BagItemsSkeleton() {
  const imageBox = Space.xxl + Space.sm;
  return (
    <View>
      <View style={bagSkeletonStyles.hero}>
        <SkeletonTextLine width="38%" height={TypographyV2.bodyStrong.lineHeight} />
        <SkeletonTextLine
          width="56%"
          height={TypographyV2.meta.lineHeight}
          style={{ marginTop: Space.xxs }}
        />
      </View>
      {Array.from({ length: 6 }).map((_, i) => (
        <View key={i} style={bagSkeletonStyles.row}>
          <SkeletonBlock width={Space.lg} height={Space.lg} radius={Radius.lg} />
          <SkeletonBlock width={imageBox} height={imageBox} radius={Radius.md} />
          <View style={bagSkeletonStyles.itemInfo}>
            <SkeletonTextLine width="72%" height={TypographyV2.body.lineHeight} />
            <SkeletonTextLine width="40%" height={TypographyV2.sectionTitle.lineHeight} />
            <SkeletonTextLine width="30%" height={TypographyV2.meta.lineHeight} />
          </View>
        </View>
      ))}
    </View>
  );
}

const bagSkeletonStyles = StyleSheet.create({
  hero: {
    paddingBottom: Space.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus },
  itemInfo: {
    flex: 1,
    gap: Space.xxs },
});
