import React, { useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useBackendData } from '../context/BackendDataContext';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { CachedImage } from '../components/CachedImage';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Radius, Typography, LetterSpacing } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { useHaptic } from '../hooks/useHaptic';
import { EmptyState } from '../components/EmptyState';
import { OfflineBanner } from '../components/OfflineBanner';
import { useConnectivity } from '../hooks/useConnectivity';
import { formatCountdown } from '../data/tradeHub';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { openProductDetail } from '../platform/product/openProductDetail';
import { useAppTranslation } from '../i18n/useAppTranslation';
import type { ListingMediaDerivative } from '../contracts/listingMedia';

type NavT = NativeStackNavigationProp<RootStackParamList>;

type ActivityType = 'auction_live' | 'fresh_drop' | 'price_drop' | 'sold';

interface FeedEvent {
  id: string;
  type: ActivityType;
  title: string;
  subtitle: string;
  image: string;
  /** Canonical media placeholder/derivative fields carried from the
   *  listing's `media[]` record — the card thumbnail renders through the
   *  same blurhash → LQIP → focal → derivative pipeline as feed tiles. */
  blurhash?: string | null;
  lqip?: string | null;
  focalPoint?: { x: number; y: number } | null;
  derivatives?: ListingMediaDerivative[];
  meta: string;
  metaAccent?: boolean;
  routeId?: string;
  timestamp: number;
}

const EVENT_THUMB_SIZE = Space.xxl + Space.xl;

function EventCard({ event, index }: { event: FeedEvent; index: number }) {
  const navigation = useNavigation<NavT>();
  const haptic = useHaptic();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('pulseFeed');
  const styles = useMemo(() => createStyles(colors), [colors]);

  const iconMap: Record<ActivityType, React.ComponentProps<typeof AppIcon>['name']> = {
    auction_live: 'flame-outline',
    fresh_drop: 'bag-handle-outline',
    price_drop: 'trending-down-outline',
    sold: 'checkmark-circle-outline' };
  const accentMap: Record<ActivityType, string> = {
    auction_live: colors.dangerText,
    fresh_drop: colors.brand,
    // Price-drop orange — mapped to warning token
    price_drop: colors.warningText,
    sold: colors.successText };

  const handlePress = () => {
    haptic.light();
    if (event.routeId) {
      openProductDetail(navigation, {
        referenceKind: event.type === 'auction_live' ? 'auction' : 'listing',
        canonicalId: event.routeId,
        sourceSurface: 'PulseFeed',
      });
    }
  };

  return (
    <AnimatedPressable style={styles.card} onPress={handlePress} activeOpacity={0.92}>
      <CachedImage
        uri={event.image}
        style={styles.cardImage}
        containerStyle={{ borderRadius: Radius.md }}
        contentFit="cover"
        blurhash={event.blurhash ?? undefined}
        previewUri={event.lqip ?? undefined}
        focalPoint={event.focalPoint ?? undefined}
        derivatives={event.derivatives}
        downscaleWidth={EVENT_THUMB_SIZE}
      />
      <View style={styles.cardContent}>
        <View style={styles.cardHeader}>
          <AppIcon name={iconMap[event.type]} size={IconSize.xs} color={accentMap[event.type]} accessible={false} />
          <Text style={[styles.cardTypeLabel, { color: accentMap[event.type] }]}>
            {t(`type.${event.type}`)}
          </Text>
        </View>
        <Text style={styles.cardTitle} numberOfLines={2}>{event.title}</Text>
        <Text style={styles.cardSubtitle} numberOfLines={1}>{event.subtitle}</Text>
        <Text style={[styles.cardMeta, event.metaAccent && styles.cardMetaAccent]}>{event.meta}</Text>
      </View>
    </AnimatedPressable>
  );
}

/**
 * PulseFeedSkeleton — loading frame that mirrors the EventCard silhouette.
 * Each skeleton row is a horizontal layout: square image thumbnail + text
 * column (type label, title, subtitle, meta), matching the final card
 * geometry so there is no loading→final layout shift (AGENTS.md §14).
 */
function PulseFeedSkeleton({ count = 5 }: { count?: number }) {
  const { colors } = useAppTheme();
  const thumbSize = EVENT_THUMB_SIZE;
  return (
    <View>
      {Array.from({ length: count }).map((_, i) => (
        <View
          key={i}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingVertical: Space.md,
            gap: Space.md,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.border }}
        >
          <SkeletonLoader
            width={thumbSize}
            height={thumbSize}
            borderRadius={Radius.md}
          />
          <View style={{ flex: 1, gap: Space.xs }}>
            <SkeletonLoader width="35%" height={TypographyV2.meta.size} borderRadius={Radius.sm} />
            <SkeletonLoader width="80%" height={TypographyV2.body.size} borderRadius={Radius.sm} />
            <SkeletonLoader width="55%" height={TypographyV2.meta.size} borderRadius={Radius.sm} />
            <SkeletonLoader width="40%" height={TypographyV2.meta.size} borderRadius={Radius.sm} />
          </View>
        </View>
      ))}
    </View>
  );
}

export default function PulseFeedScreen() {
  const navigation = useNavigation<NavT>();
  const haptic = useHaptic();
  const { t } = useAppTranslation('pulseFeed');
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { listings, isSyncing, refreshListings } = useBackendData();
  const { isOffline } = useConnectivity();
  const { formatFromFiat, currencyCode } = useFormattedPrice();
  const customAuctions = useStore((state) => state.customAuctions);
  const now = Date.now();

  const events = useMemo<FeedEvent[]>(() => {
    const items: FeedEvent[] = [];

    // Real live auctions
    customAuctions.forEach((a) => {
      const endsAtMs = new Date(a.endsAt).getTime();
      const isLive = now >= new Date(a.startsAt).getTime() && now < endsAtMs;
      if (isLive) {
        items.push({
          id: `auction_${a.id}`,
          type: 'auction_live',
          title: a.title,
          subtitle: t('event.currentBid', { bid: formatFromFiat(a.currentBid, 'GBP') }),
          image: a.image,
          meta: t('event.endsIn', { time: formatCountdown(Math.max(0, endsAtMs - now)) }),
          metaAccent: true,
          routeId: a.listingId,
          timestamp: endsAtMs });
      }
    });

    // Real fresh drops (newest listings)
    const recent = [...listings]
      .sort((a, b) => {
        const da = a.createdAt ? Date.parse(a.createdAt) : 0;
        const db = b.createdAt ? Date.parse(b.createdAt) : 0;
        return db - da;
      })
      .slice(0, 10);
    recent.forEach((l) => {
      const primaryMedia = l.media?.[0];
      items.push({
        id: `drop_${l.id}`,
        type: 'fresh_drop',
        title: l.title ?? t('event.newListing'),
        subtitle: l.brand ?? 'Thryftverse',
        image: primaryMedia?.uri ?? l.images?.[0] ?? '',
        blurhash: primaryMedia?.blurhash ?? null,
        lqip: primaryMedia?.lqip ?? null,
        focalPoint: primaryMedia?.focalPoint ?? null,
        derivatives: primaryMedia?.derivatives,
        meta: formatFromFiat(l.price, 'GBP'),
        routeId: l.id,
        timestamp: l.createdAt ? Date.parse(l.createdAt) : now });
    });

    // Real price drops
    listings
      .filter((l) => l.originalPrice && l.originalPrice > l.price)
      .slice(0, 6)
      .forEach((l) => {
        const dropPct = Math.round(((l.originalPrice! - l.price) / l.originalPrice!) * 100);
        const primaryMedia = l.media?.[0];
        items.push({
          id: `drop_${l.id}_price`,
          type: 'price_drop',
          title: l.title ?? t('event.item'),
          subtitle: l.brand ?? 'Thryftverse',
          image: primaryMedia?.uri ?? l.images?.[0] ?? '',
          blurhash: primaryMedia?.blurhash ?? null,
          lqip: primaryMedia?.lqip ?? null,
          focalPoint: primaryMedia?.focalPoint ?? null,
          derivatives: primaryMedia?.derivatives,
          meta: t('event.priceDropMeta', { pct: dropPct, price: formatFromFiat(l.price, 'GBP') }),
          metaAccent: true,
          routeId: l.id,
          timestamp: now - 3600000, // Approximate recent
        });
      });

    // Sort by recency
    items.sort((a, b) => b.timestamp - a.timestamp);
    return items;
  }, [customAuctions, listings, now, formatFromFiat, currencyCode, t]);

  const renderEventCard = useCallback(
    ({ item, index }: { item: FeedEvent; index: number }) => (
      <EventCard event={item} index={index} />
    ),
    [],
  );

  if (isSyncing && listings.length === 0) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={<FlagshipHeader title={t('title')} onBack={() => navigation.goBack()} />}
      >
        <View style={styles.scrollContent}>
          {isOffline && <OfflineBanner onRetry={refreshListings} />}
          <PulseFeedSkeleton />
        </View>
      </FlagshipScreen>
    );
  }

  if (!isSyncing && events.length === 0) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={<FlagshipHeader title={t('title')} onBack={() => navigation.goBack()} />}
      >
        {isOffline && <OfflineBanner onRetry={refreshListings} />}
        <EmptyState
          icon="pulse-outline"
          title={t('empty.title')}
          subtitle={t('empty.subtitle')}
          ctaLabel={t('empty.browseAll')}
          onCtaPress={() => navigation.navigate('Browse', { categoryId: 'all', title: t('empty.browseAll') })}
        />
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      scrollEnabled={false}
      header={<FlagshipHeader title={t('title')} onBack={() => navigation.goBack()} />}
    >
      {isOffline && <OfflineBanner onRetry={refreshListings} />}
      <FlashList
        data={events}
        renderItem={renderEventCard}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      />
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    scrollContent: {
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: Space.xl },
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: Space.md,
      gap: Space.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    cardImage: {
      width: Space.xxl + Space.xl,
      height: Space.xxl + Space.xl,
      borderRadius: Radius.md,
      backgroundColor: colors.surfaceAlt },
    cardContent: {
      flex: 1,
      gap: Space.xs },
    cardHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs + 2 },
    cardTypeLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: LetterSpacing.caps },
    cardTitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary,
      letterSpacing: TypographyV2.body.letterSpacing,
      lineHeight: TypographyV2.body.lineHeight },
    cardSubtitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      letterSpacing: TypographyV2.meta.letterSpacing },
    cardMeta: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      letterSpacing: TypographyV2.meta.letterSpacing,
      marginTop: Space.xs / 2 },
    cardMetaAccent: {
      color: colors.dangerText,
      fontFamily: Typography.family.semibold } });
}
