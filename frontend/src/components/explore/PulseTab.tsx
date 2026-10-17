import React, { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { ListingMediaDerivative } from '../../contracts/listingMedia';
import { useAppTheme } from '../../theme/ThemeContext';
import type { ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Typography } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useStore } from '../../store/useStore';
import { useBackendData } from '../../context/BackendDataContext';
import { useScrollToTop } from '@react-navigation/native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { useHaptic } from '../../hooks/useHaptic';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { EmptyState } from '../EmptyState';
import { formatCountdown } from '../../data/tradeHub';
import { DiscoverySectionHeader } from '../discover/DiscoverySectionHeader';
import { HorizontalRail } from '../HorizontalRail';
import { fetchTrendingListings, type TrendingListing } from '../../services/marketApi';
import { openProductDetail } from '../../platform/product/openProductDetail';

type NavT = NativeStackNavigationProp<RootStackParamList>;

/* ── Activity item types ── */
type ActivityType = 'auction_live' | 'fresh_drop' | 'price_drop';

interface ActivityItem {
  id: string;
  type: ActivityType;
  title: string;
  subtitle: string;
  image: string;
  /** Canonical media fields carried from the listing's `media[]` record so
   *  the thumbnail renders through the blurhash/LQIP/focal/derivative seam. */
  blurhash?: string | null;
  lqip?: string | null;
  focalPoint?: { x: number; y: number } | null;
  derivatives?: ListingMediaDerivative[];
  meta: string;
  metaAccent?: boolean;
  actionLabel?: string;
  routeId?: string;
}

interface LiveAuctionItem {
  id: string;
  title: string;
  image: string;
  currentBid: number;
  endsAtMs: number;
  listingId: string;
}

/* ── Trending rail item (merged from EditTab) ── */
function TrendingRailItem({ item, onPress, styles, formatPrice }: { item: { id: string; title: string; brand: string; price: number; image: string; blurhash?: string | null; lqip?: string | null; focalPoint?: { x: number; y: number } | null; derivatives?: ListingMediaDerivative[] }; onPress: () => void; styles: ReturnType<typeof createStyles>; formatPrice: (n: number) => string }) {
  return (
    <AnimatedPressable style={styles.trendingItem} onPress={onPress} activeOpacity={0.92}>
      <CachedImage
        uri={item.image}
        style={styles.trendingImage}
        containerStyle={{ borderRadius: Radius.md }}
        contentFit="cover"
        blurhash={item.blurhash ?? undefined}
        previewUri={item.lqip ?? undefined}
        focalPoint={item.focalPoint ?? undefined}
        derivatives={item.derivatives}
        downscaleWidth={140}
      />
      <Text style={styles.trendingBrand} numberOfLines={1}>{item.brand}</Text>
      <Text style={styles.trendingTitle} numberOfLines={1}>{item.title}</Text>
      <Text style={styles.trendingPrice}>{formatPrice(item.price)}</Text>
    </AnimatedPressable>
  );
}

/* ── Sub-components ── */
function LiveNowCard({ auction, now, onPress, styles, formatPrice }: { auction: LiveAuctionItem; now: number; onPress: () => void; styles: ReturnType<typeof createStyles>; formatPrice: (n: number) => string }) {
  const countdown = formatCountdown(Math.max(0, auction.endsAtMs - now));
  return (
    <AnimatedPressable style={styles.liveCard} onPress={onPress} activeOpacity={0.92}>
      <CachedImage uri={auction.image} style={styles.liveImage} containerStyle={{ borderRadius: Radius.md }} contentFit="cover" downscaleWidth={150} />
      <View style={styles.liveContent}>
        <Text style={styles.liveTitle} numberOfLines={1}>{auction.title}</Text>
        <Text style={styles.liveBid}>Current bid · {formatPrice(auction.currentBid)}</Text>
        <Text style={styles.liveText}>{countdown}</Text>
      </View>
    </AnimatedPressable>
  );
}

function ActivityCard({ item, onPress, colors, styles, formatPrice, typeLabel }: { item: ActivityItem; onPress: () => void; colors: ThemeColors; styles: ReturnType<typeof createStyles>; formatPrice: (n: number) => string; typeLabel: (type: ActivityType) => string }) {
  const iconMap: Record<ActivityType, React.ComponentProps<typeof AppIcon>['name']> = {
    auction_live: 'flame-outline',
    fresh_drop: 'bag-handle-outline',
    price_drop: 'trending-down-outline' };
  const accentMap: Record<ActivityType, string> = {
    auction_live: colors.dangerText,
    fresh_drop: colors.brand,
    price_drop: colors.warningText };

  return (
    <AnimatedPressable style={styles.activityCard} onPress={onPress} activeOpacity={0.92}>
      <CachedImage
        uri={item.image}
        style={styles.activityImage}
        containerStyle={{ borderRadius: Radius.md }}
        contentFit="cover"
        blurhash={item.blurhash ?? undefined}
        previewUri={item.lqip ?? undefined}
        focalPoint={item.focalPoint ?? undefined}
        derivatives={item.derivatives}
        downscaleWidth={80}
      />
      <View style={styles.activityContent}>
        <View style={styles.activityHeader}>
          <AppIcon name={iconMap[item.type]} size={IconSize.xs} color={accentMap[item.type]} accessible={false} />
          <Text style={[styles.activityTypeLabel, { color: accentMap[item.type] }]}>
            {typeLabel(item.type)}
          </Text>
        </View>
        <Text style={styles.activityTitle} numberOfLines={2}>{item.title}</Text>
        <Text style={styles.activitySubtitle} numberOfLines={1}>{item.subtitle}</Text>
        <Text style={[styles.activityMeta, item.metaAccent && styles.activityMetaAccent]} numberOfLines={1}>{item.meta}</Text>
      </View>
      {item.actionLabel && (
        <View style={styles.activityAction}>
          <Text style={styles.activityActionText}>{item.actionLabel}</Text>
          <AppIcon name="chevron-forward" size={IconSize.xs} color={colors.brand} accessible={false} />
        </View>
      )}
    </AnimatedPressable>
  );
}

/* ── Main Tab ── */
export default function PulseTab() {
  const { t } = useAppTranslation('pulseFeed');
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<NavT>();
  const haptic = useHaptic();
  const { listings } = useBackendData();
  const { formatFromFiat, currencyCode } = useFormattedPrice();
  const formatPrice = React.useCallback((n: number) => formatFromFiat(n, 'GBP', { displayMode: 'fiat' }), [formatFromFiat, currencyCode]);
  const customAuctions = useStore((state) => state.customAuctions);

  // Trending state
  const [trending, setTrending] = React.useState<TrendingListing[]>([]);
  const [trendingWindow, setTrendingWindow] = React.useState<'24h' | '7d' | '30d'>('24h');

  React.useEffect(() => {
    let cancelled = false;
    fetchTrendingListings({ window: trendingWindow, limit: 20 })
      .then((items) => { if (!cancelled) setTrending(items); })
      .catch(() => { if (!cancelled) setTrending([]); });
    return () => { cancelled = true; };
  }, [trendingWindow]);

  const trendingListings = React.useMemo(() => {
    if (trending.length > 0) {
      // /feed/trending serves plain image URLs — no media-contract records
      // yet, so tiles render the honest no-placeholder state.
      return trending.map((t) => ({
        id: t.id,
        title: t.title,
        brand: t.brand ?? '',
        price: t.priceGbp,
        image: t.images[0] ?? t.imageUrl ?? '' }));
    }
    // Fallback to client-side sorting when backend returns no data
    return [...listings]
      .filter((l) => l.images && l.images.length > 0)
      .sort((a, b) => (b.views ?? 0) - (a.views ?? 0))
      .slice(0, 10)
      .map((l) => {
        const primaryMedia = l.media?.[0];
        return {
          id: l.id,
          title: l.title,
          brand: l.brand ?? '',
          price: l.price,
          image: primaryMedia?.uri ?? l.images[0] ?? '',
          blurhash: primaryMedia?.blurhash ?? null,
          lqip: primaryMedia?.lqip ?? null,
          focalPoint: primaryMedia?.focalPoint ?? null,
          derivatives: primaryMedia?.derivatives };
      });
  }, [trending, listings]);

  const [now, setNow] = useState(() => Date.now());
  const scrollRef = useRef<any>(null);
  useScrollToTop(scrollRef);

  const liveAuctions = useMemo<LiveAuctionItem[]>(() => {
    return customAuctions
      .filter((a) => {
        const endsAtMs = new Date(a.endsAt).getTime();
        const isLive = now >= new Date(a.startsAt).getTime() && now < endsAtMs;
        return isLive;
      })
      .map((a) => ({
        id: a.id,
        title: a.title,
        image: a.image,
        currentBid: a.currentBid,
        endsAtMs: new Date(a.endsAt).getTime(),
        listingId: a.listingId }));
  }, [customAuctions, now]);

  // Tick the clock every second only while there are live auctions, so idle
  // renders don't fire and countdown text stays accurate without Date.now()
  // being recomputed during render.
  useEffect(() => {
    if (liveAuctions.length === 0) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [liveAuctions.length]);

  const activities = useMemo<ActivityItem[]>(() => {
    const items: ActivityItem[] = [];

    customAuctions.forEach((a) => {
      const endsAtMs = new Date(a.endsAt).getTime();
      const isLive = now >= new Date(a.startsAt).getTime() && now < endsAtMs;
      if (isLive) {
        items.push({
          id: `auction_${a.id}`, type: 'auction_live',
          title: a.title, subtitle: t('event.currentBid', { bid: formatPrice(a.currentBid) }),
          image: a.image, meta: formatCountdown(Math.max(0, endsAtMs - now)),
          metaAccent: true, actionLabel: t('actions.bid'), routeId: a.listingId });
      }
    });

    const recent = [...listings]
      .sort((a, b) => { const da = a.createdAt ? Date.parse(a.createdAt) : 0; const db = b.createdAt ? Date.parse(b.createdAt) : 0; return db - da; })
      .slice(0, 6);
    recent.forEach((l) => {
      const primaryMedia = l.media?.[0];
      items.push({
        id: `drop_${l.id}`, type: 'fresh_drop',
        title: l.title ?? t('event.newListing'), subtitle: l.brand ?? 'Thryftverse',
        image: primaryMedia?.uri ?? l.images?.[0] ?? '',
        blurhash: primaryMedia?.blurhash ?? null,
        lqip: primaryMedia?.lqip ?? null,
        focalPoint: primaryMedia?.focalPoint ?? null,
        derivatives: primaryMedia?.derivatives,
        meta: formatPrice(l.price), routeId: l.id });
    });

    listings.filter((l) => l.originalPrice && l.originalPrice > l.price)
      .sort((a, b) => (b.originalPrice! - b.price) / b.originalPrice! - (a.originalPrice! - a.price) / a.originalPrice!)
      .slice(0, 6)
      .forEach((l) => {
      const dropPct = Math.round(((l.originalPrice! - l.price) / l.originalPrice!) * 100);
      const primaryMedia = l.media?.[0];
      items.push({
        id: `drop_${l.id}_price`, type: 'price_drop',
        title: l.title ?? t('event.item'), subtitle: l.brand ?? 'Thryftverse',
        image: primaryMedia?.uri ?? l.images?.[0] ?? '',
        blurhash: primaryMedia?.blurhash ?? null,
        lqip: primaryMedia?.lqip ?? null,
        focalPoint: primaryMedia?.focalPoint ?? null,
        derivatives: primaryMedia?.derivatives,
        meta: t('event.priceDropMeta', { pct: dropPct, price: formatPrice(l.price) }),
        metaAccent: true, actionLabel: t('actions.view'), routeId: l.id });
    });

    return items.slice(0, 14);
  }, [customAuctions, listings, now, formatPrice, t]);

  const handleActivityPress = (item: ActivityItem) => {
    haptic.light();
    if (!item.routeId) return;
    if (item.type === 'auction_live') {
      openProductDetail(navigation, { referenceKind: 'auction', canonicalId: item.routeId, sourceSurface: 'Pulse' });
    } else {
      openProductDetail(navigation, { referenceKind: 'listing', canonicalId: item.routeId, sourceSurface: 'Pulse' });
    }
  };

  const handleViewAll = () => {
    haptic.light();
    navigation.navigate('PulseFeed');
  };

  // The feed renders real activity only — no synthetic repeat cycles.
  // Re-appending the same items produced unbounded list growth (memory
  // pressure) and fabricated depth; when the user reaches the end we show
  // an honest end-of-feed marker instead.

  const typeLabel = useCallback(
    (type: ActivityType) => t(`type.${type}`),
    [t],
  );

  const renderActivityItem = useCallback(
    ({ item }: { item: ActivityItem }) => (
      <ActivityCard
        item={item}
        onPress={() => handleActivityPress(item)}
        colors={colors}
        styles={styles}
        formatPrice={formatPrice}
        typeLabel={typeLabel}
      />
    ),
    [colors, styles, formatPrice, handleActivityPress, typeLabel],
  );

  const keyExtractor = useCallback((item: ActivityItem) => item.id, []);

  const ListHeader = useMemo(() => {
    if (trendingListings.length === 0 && liveAuctions.length === 0) return null;
    return (
      <>
        {/* Trending Now Rail */}
        {trendingListings.length > 0 && (
          <View>
            <DiscoverySectionHeader
              title={t('sections.popularThisWeek')}
              actionLabel={t('actions.seeAll')}
              onAction={() => navigation.navigate('Browse', { categoryId: 'all', title: t('sections.popularThisWeek') })}
            />
            <HorizontalRail contentContainerStyle={styles.trendingScroll}>
              {trendingListings.map((item) => (
                <TrendingRailItem
                  key={item.id}
                  item={item}
                  onPress={() => { haptic.light(); openProductDetail(navigation, { referenceKind: 'listing', canonicalId: item.id, sourceSurface: 'Pulse' }); }}
                  styles={styles}
                  formatPrice={formatPrice}
                />
              ))}
            </HorizontalRail>
            <View style={styles.windowTabs}>
              {(['24h', '7d', '30d'] as const).map((w) => {
                const isActive = trendingWindow === w;
                return (
                  <AnimatedPressable
                    key={w}
                    style={[styles.windowTab, isActive && styles.windowTabActive]}
                    onPress={() => { haptic.selection(); setTrendingWindow(w); }}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.windowTabText, isActive && styles.windowTabTextActive]}>
                      {t(`windows.${w}`)}
                    </Text>
                  </AnimatedPressable>
                );
              })}
            </View>
          </View>
        )}

        {/* Live Now Rail */}
        {liveAuctions.length > 0 && (
          <View>
            <DiscoverySectionHeader
              title={t('sections.liveNow')}
              actionLabel={t('actions.viewAll')}
              onAction={handleViewAll}
            />
            <HorizontalRail contentContainerStyle={styles.liveScroll}>
              {liveAuctions.map((auction) => (
                <LiveNowCard
                  key={auction.id}
                  auction={auction}
                  now={now}
                  onPress={() => { haptic.light(); openProductDetail(navigation, { referenceKind: 'auction', canonicalId: auction.id, sourceSurface: 'Pulse' }); }}
                  styles={styles}
                  formatPrice={formatPrice}
                />
              ))}
            </HorizontalRail>
          </View>
        )}

        {/* Live Feed header — sits above the FlashList data rows */}
        <View style={{ marginTop: Space.lg }}>
          <DiscoverySectionHeader
            title={t('sections.liveFeed')}
            actionLabel={t('actions.viewAll')}
            onAction={handleViewAll}
          />
        </View>
      </>
    );
  }, [trendingListings, liveAuctions, trendingWindow, now, colors, styles, haptic, navigation, formatPrice, handleViewAll, t]);

  if (activities.length === 0 && liveAuctions.length === 0 && trendingListings.length === 0) {
    return (
      <EmptyState
        icon="pulse-outline"
        title={t('empty.title')}
        subtitle={t('empty.subtitle')}
        ctaLabel={t('empty.browseAll')}
        onCtaPress={() => navigation.navigate('Browse', { categoryId: 'all', title: t('empty.browseAll') })}
      />
    );
  }

  return (
    <FlashList
      ref={scrollRef}
      data={activities}
      renderItem={renderActivityItem}
      keyExtractor={keyExtractor}
      ListHeaderComponent={ListHeader}
      ListFooterComponent={
        activities.length > 0 ? (
          <Text style={styles.endOfFeedText}>{t('caughtUp')}</Text>
        ) : null
      }
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
    />
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  scrollContent: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: Space.xl },
  endOfFeedText: {
    textAlign: 'center',
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    paddingVertical: Space.lg },

  /* Live Now Rail */
  liveScroll: {
    paddingHorizontal: Space.md,
    marginHorizontal: -Space.md,
    gap: Space.sm },
  liveCard: {
    width: 150,
    gap: Space.sm },
  liveImage: {
    width: '100%',
    height: 120,
    borderRadius: Radius.md,
    backgroundColor: colors.surfaceAlt },
  liveContent: {
    gap: 3 },
  liveTitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.meta.letterSpacing },
  liveBid: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'] },
  liveText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: Typography.family.semibold,
    color: colors.warningText,
    fontVariant: ['tabular-nums'],
    marginTop: Space.xs },

  /* Activity */
  activityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Space.md,
    gap: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  activityImage: {
    width: 80,
    height: 80,
    borderRadius: Radius.md,
    backgroundColor: colors.surfaceAlt },
  activityContent: {
    flex: 1,
    gap: Space.xs },
  activityHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6 },
  activityTypeLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: 0.8 },
  activityTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.body.letterSpacing,
    lineHeight: TypographyV2.body.lineHeight },
  activitySubtitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    letterSpacing: TypographyV2.meta.letterSpacing },
  activityMeta: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xxs,
    fontVariant: ['tabular-nums'] },
  activityMetaAccent: {
    color: colors.dangerText,
    fontFamily: Typography.family.semibold },
  activityAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  activityActionText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.brand },

  /* Trending Rail (merged from EditTab) */
  trendingScroll: {
    paddingHorizontal: Space.md,
    marginHorizontal: -Space.md,
    gap: Space.sm },
  trendingItem: {
    width: 140,
    gap: Space.xs },
  trendingImage: {
    width: 140,
    height: 180,
    borderRadius: Radius.md,
    backgroundColor: colors.surfaceAlt },
  trendingBrand: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xs },
  trendingTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.body.letterSpacing },
  trendingPrice: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.brand,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'] },
  windowTabs: {
    flexDirection: 'row',
    gap: Space.xs,
    marginBottom: Space.sm },
  windowTab: {
    paddingVertical: Space.xs,
    paddingHorizontal: Space.sm + 2,
    borderRadius: Radius.full,
    backgroundColor: colors.surfaceAlt },
  windowTabActive: {
    backgroundColor: colors.brand },
  windowTabText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    letterSpacing: TypographyV2.meta.letterSpacing },
  windowTabTextActive: {
    color: colors.textInverse } });
}
