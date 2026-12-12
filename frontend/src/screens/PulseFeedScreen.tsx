import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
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
import { ChromeGeometry, Space, Radius, Typography, LetterSpacing, Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { useHaptic } from '../hooks/useHaptic';
import { EmptyState } from '../components/EmptyState';
import { OfflineBanner } from '../components/OfflineBanner';
import { useConnectivity } from '../hooks/useConnectivity';
import { formatCountdownHms } from '../utils/timeFormat';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { openProductDetail } from '../platform/product/openProductDetail';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { buildPulseEvents, type PulseEvent, type PulseEventType, type PulseCopy } from '../components/pulse/buildPulseEvents';
import { ListPrefetch } from '../constants/listPrefetch';

type NavT = NativeStackNavigationProp<RootStackParamList>;

const EVENT_THUMB_SIZE = Space.xxl + Space.xl;

function EventCard({ event, index }: { event: PulseEvent; index: number }) {
  const navigation = useNavigation<NavT>();
  const haptic = useHaptic();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('pulseFeed');
  const styles = useMemo(() => createStyles(colors), [colors]);

  const iconMap: Record<PulseEventType, React.ComponentProps<typeof AppIcon>['name']> = {
    auction_live: 'flame-outline',
    fresh_drop: 'bag-handle-outline',
    price_drop: 'trending-down-outline' };
  const accentMap: Record<PulseEventType, string> = {
    auction_live: colors.dangerText,
    fresh_drop: colors.brand,
    // Price-drop orange — mapped to warning token
    price_drop: colors.warningText };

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
        {event.subtitle ? (
          <Text style={styles.cardSubtitle} numberOfLines={1}>{event.subtitle}</Text>
        ) : null}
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
  const {
    listings, isSyncing, refreshListings, hasMore, loadMoreListings,
    lastError, lastErrorRetryable, loadMoreError, retryLoadMoreListings,
  } = useBackendData();
  const { isOffline } = useConnectivity();
  const { formatFromFiat, currencyCode } = useFormattedPrice();
  const customAuctions = useStore((state) => state.customAuctions);

  // Ticking clock — countdown labels were frozen at mount because `now` was
  // a render-time constant. eBay's CountdownTimerConfig cadence, adopted
  // verbatim: per-second tick inside the final ~61 minutes, per-minute
  // inside 24h, and no timer at all beyond that — formatCountdownHms renders
  // HH:MM:SS, so the last hour genuinely needs the 1s cadence.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const nearestEnd = customAuctions
      .map((a) => new Date(a.endsAt).getTime())
      .filter((ends) => Number.isFinite(ends) && ends > Date.now())
      .reduce((min, ends) => Math.min(min, ends), Infinity);
    const msLeft = nearestEnd - Date.now();
    const delay =
      msLeft < 61 * 60 * 1000 ? 1_000 :
      msLeft < 24 * 60 * 60 * 1000 ? 60_000 :
      null;
    if (delay === null) return;
    const id = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(id);
  }, [now, customAuctions]);

  // Event type filter — live rail / fresh drops / markdowns. Pinterest's
  // feed segmentation pattern: one feed, cheap type-level narrowing.
  type FeedFilter = 'all' | PulseEventType;
  const [filter, setFilter] = useState<FeedFilter>('all');

  // Pull-to-refresh — spinner runs until the listings refresh settles.
  // fetchHomeFeed folds transport errors into `failed` instead of throwing,
  // so the promise always resolves and the spinner can never stick.
  const [refreshing, setRefreshing] = useState(false);
  const handleRefresh = useCallback(async () => {
    // Pull haptic owned by AppRefreshControl — fires once per gesture.
    setRefreshing(true);
    await refreshListings();
    setRefreshing(false);
  }, [haptic, refreshListings]);

  const pulseCopy = useMemo<PulseCopy>(() => ({
    auctionSubtitle: (bid) => t('event.currentBid', { bid: formatFromFiat(bid, 'GBP') }),
    auctionMeta: (endsAtMs) => t('event.endsIn', { time: formatCountdownHms(Math.max(0, endsAtMs - now)) }),
    freshDropTitle: () => t('event.newListing'),
    freshDropMeta: (l) => formatFromFiat(l.price, 'GBP'),
    priceDropTitle: () => t('event.item'),
    priceDropMeta: (l, pct) => t('event.priceDropMeta', { pct, price: formatFromFiat(l.price, 'GBP') }),
  }), [t, formatFromFiat, now]);

  const events = useMemo<PulseEvent[]>(
    () => buildPulseEvents(listings, customAuctions, now, pulseCopy),
    [customAuctions, listings, now, pulseCopy]);

  const visibleEvents = useMemo(
    () => (filter === 'all' ? events : events.filter((e) => e.type === filter)),
    [events, filter]);

  const renderEventCard = useCallback(
    ({ item, index }: { item: PulseEvent; index: number }) => (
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

  // A failed first read is not an empty feed. Pulse used to render "Nothing
  // moving yet" over a dropped request — telling the user the feed is quiet
  // when the read never landed. Home distinguishes the two (hasSyncError);
  // this is the same honesty. Retry is offered only when an immediate one can
  // plausibly win (lastErrorRetryable); the browse escape hatch stays so a
  // non-retryable failure is still a dead end the user can leave.
  if (!isSyncing && listings.length === 0 && lastError) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={<FlagshipHeader title={t('title')} onBack={() => navigation.goBack()} />}
      >
        {isOffline && <OfflineBanner onRetry={refreshListings} />}
        <EmptyState
          icon="alert-circle-outline"
          title={t('error.title')}
          subtitle={t('error.subtitle')}
          ctaLabel={lastErrorRetryable ? t('error.retry') : undefined}
          onCtaPress={lastErrorRetryable ? () => { haptic.selection(); void refreshListings(); } : undefined}
          secondaryCtaLabel={t('empty.browseAll')}
          onSecondaryCtaPress={() => navigation.navigate('Browse', { categoryId: 'all', title: t('empty.browseAll') })}
        />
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
      {/* Type filter rail — only the types the feed can actually emit. The
          bounded maxHeight keeps chips chip-sized: a horizontal ScrollView
          fills the cross axis its parent gives it, and the pills stretched
          full-screen instead of wrapping their label. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterRailClip}
        contentContainerStyle={styles.filterRail}
        keyboardShouldPersistTaps="handled"
      >
        {(['all', 'auction_live', 'fresh_drop', 'price_drop'] as const).map((f) => {
          const active = filter === f;
          return (
            <AnimatedPressable
              key={f}
              style={[styles.filterChip, active && styles.filterChipActive]}
              onPress={() => {
                haptic.selection();
                setFilter(f);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={t(`filter.${f}`)}
            >
              <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                {t(`filter.${f}`)}
              </Text>
            </AnimatedPressable>
          );
        })}
      </ScrollView>
      <FlashList
        data={visibleEvents}
        renderItem={renderEventCard}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        // Pagination honesty: Pulse derives its events from the shared
        // listings feed, so the feed's cursor is this screen's cursor.
        // loadMoreListings already guards (hasMore/cursor/in-flight), and
        // the "caught up" footer only renders once the cursor is spent.
        onEndReached={() => { void loadMoreListings(); }}
        onEndReachedThreshold={ListPrefetch.feed}
        refreshControl={
          <AppRefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.brand} />
        }
        ListFooterComponent={
          visibleEvents.length === 0 ? null
            : loadMoreError ? (
              // A continuation that failed is not a spent cursor: the rows above
              // still stand, and the reader is told only that the next page did
              // not come — with the same walk to retry it (HomeFeedFooter's
              // error rung, in Pulse's own grammar).
              <View style={styles.loadMoreError}>
                <Text style={styles.loadMoreErrorText}>{t('error.loadMoreFailed')}</Text>
                <AnimatedPressable
                  onPress={() => { haptic.selection(); void retryLoadMoreListings(); }}
                  accessibilityRole="button"
                  accessibilityLabel={t('error.retry')}
                  accessibilityHint={t('error.retryHint')}
                >
                  <Text style={styles.loadMoreRetry}>{t('error.retry')}</Text>
                </AnimatedPressable>
              </View>
            ) : !hasMore ? (
              <Text style={styles.caughtUp}>{t('caughtUp')}</Text>
            ) : null
        }
        ListEmptyComponent={
          <EmptyState
            icon="pulse-outline"
            title={t('filter.emptyTitle')}
            subtitle={t('filter.emptySubtitle')}
            density="compact"
          />
        }
      />
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    scrollContent: {
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      // Root-pushed: no bar floats here, but the feed must clear the home-
      // indicator band (root-screen clearance, ChromeGeometry.screenBottomInset).
      paddingBottom: ChromeGeometry.screenBottomInset },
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
      gap: Space.xsSm },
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
      marginTop: Space.xxs },
    cardMetaAccent: {
      color: colors.dangerText,
      fontFamily: Typography.family.semibold },
    // ── Type filter rail ──
    filterRailClip: {
      flexGrow: 0,
      maxHeight: 44 },
    filterRail: {
      flexDirection: 'row',
      gap: Space.xs,
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: Space.xs },
    filterChip: {
      paddingHorizontal: Space.smPlus,
      paddingVertical: Space.xs,
      borderRadius: Radius.full,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface },
    filterChipActive: {
      borderColor: colors.brand,
      backgroundColor: colors.brandSubtle },
    filterChipText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.semibold,
      color: colors.textSecondary },
    filterChipTextActive: {
      color: colors.brand },
    // ── End-of-feed ──
    caughtUp: {
      paddingVertical: Space.lg,
      textAlign: 'center',
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      letterSpacing: TypographyV2.meta.letterSpacing },
    // ── Failed continuation ──
    // A failed page is stated at the end of the rows it follows, not as a
    // surface: the rows above still stand, so this is a quiet line + a retry
    // affordance, not a card. The retry is a real control (44pt row target).
    loadMoreError: {
      paddingVertical: Space.md,
      alignItems: 'center',
      gap: Space.xs },
    loadMoreErrorText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      letterSpacing: TypographyV2.meta.letterSpacing,
      textAlign: 'center' },
    loadMoreRetry: {
      minHeight: Control.row,
      paddingHorizontal: Space.lg,
      paddingVertical: Space.xs,
      justifyContent: 'center',
      fontSize: TypographyV2.body.size,
      fontFamily: Typography.family.semibold,
      color: colors.brand } });
}
