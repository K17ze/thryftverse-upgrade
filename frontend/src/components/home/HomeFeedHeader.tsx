import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import Reanimated, { useSharedValue, useAnimatedStyle, withTiming, Easing } from 'react-native-reanimated';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppButton } from '../ui/AppButton';
import { EmptyState } from '../EmptyState';
import { PremiumSkeletonTile } from '../flagship/skeleton/PremiumSkeletonTile';
import { OfflineBanner } from '../OfflineBanner';
import { SyncRetryBanner } from '../SyncRetryBanner';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, FontFamily, Control, FeedLayout, Stroke } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { Motion } from '../../theme/motionTokens';
import { useHaptic } from '../../hooks/useHaptic';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useWindowGutter } from '../../hooks/useBreakpoint';
import { pageStateNamesThisLoadFailure } from './feedStatusPolicy';
import { useBackendData } from '../../context/BackendDataContext';
import type { DynamicSignalChip } from '../../services/algorithmicSignalsService';

export type FeedMode = 'foryou' | 'following';

const FEED_TABS: readonly FeedMode[] = ['foryou', 'following'];
const FEED_TAB_LABEL_KEYS: Record<FeedMode, string> = { foryou: 'tabs.foryou', following: 'tabs.following' };

// Shared underline grammar — same as ProfileTabRail: 40% of the active tab's
// measured width, brand stroke, tabSwitch timing, cubic-out; reduced motion
// and first paint assign instantly so nothing travels on mount.
const TAB_UNDERLINE_RATIO = 0.4;
const TAB_TIMING = { duration: Motion.transitions.tabSwitch.duration, easing: Easing.out(Easing.cubic) };

export interface HomeFeedHeaderProps {
  // Feed tabs
  feedMode: FeedMode;
  onFeedModeChange: (mode: FeedMode) => void;
  /**
   * Listings the Following tab can state as a total, or `null` when it cannot.
   * The feed is windowed: while the server still offers a cursor, any number
   * here is the size of what happens to be loaded, not of what exists — so no
   * number is shown. (§11: null means no render.)
   */
  followingListingCount: number | null;

  // Signal chips
  signals: DynamicSignalChip[];
  selectedSignal: DynamicSignalChip;
  onSelectSignal: (signal: DynamicSignalChip) => void;

  // New listings banner
  newListingCount: number;
  onAcknowledgeNewListings: () => void;

  // Status surface
  isOffline: boolean;
  hasSyncError: boolean;
  isSyncing: boolean;
  isRefreshing: boolean;
  forYouIsDegraded: boolean;
  onRetry: () => void;

  // Loading/empty/error states
  showLoadingSkeleton: boolean;
  showFollowingLoading: boolean;
  showForYouLoading: boolean;
  feedDataLength: number;
  // True only when an active signal filter yields zero rendered items while
  // the unfiltered feed has content — the generic "no drops" empty state
  // would otherwise lie about why the grid is blank.
  feedFilteredEmpty: boolean;
  onClearFilter: () => void;

  // Following feed state
  followingError: string | null;
  /**
   * True only when the follow list was read and came back empty. An unread
   * follow list is unknown, not empty, and must not be described as "follow
   * sellers to see their drops".
   */
  followingHasNoSellers: boolean;
  onFollowingRefresh: () => void;

  // For You feed state
  forYouError: string | null;
  forYouIsEmpty: boolean;
  forYouHasError: boolean;
  onForYouRefresh: () => void;

  // Navigation
  onBrowse: () => void;

  // Grid
  gridTileWidth: number;
}

export function HomeFeedHeader({
  feedMode,
  onFeedModeChange,
  followingListingCount,
  signals,
  selectedSignal,
  onSelectSignal,
  newListingCount,
  onAcknowledgeNewListings,
  isOffline,
  hasSyncError,
  isSyncing,
  isRefreshing,
  forYouIsDegraded,
  onRetry,
  showLoadingSkeleton,
  showFollowingLoading,
  showForYouLoading,
  feedDataLength,
  feedFilteredEmpty,
  onClearFilter,
  followingError,
  followingHasNoSellers,
  onFollowingRefresh,
  forYouError,
  forYouIsEmpty,
  forYouHasError,
  onForYouRefresh,
  onBrowse,
  gridTileWidth }: HomeFeedHeaderProps) {
  const { colors } = useAppTheme();
  // Typed failure metadata from the canonical listings sync. This header is
  // the single presentation owner of the home status surface, so it reads
  // the classified error here rather than pushing it through screen props.
  // Retry is only offered when the failure can actually be retried.
  const { lastErrorKind, lastErrorRetryable } = useBackendData();
  const syncErrorRetryable = lastErrorRetryable && lastErrorKind !== 'cancelled';
  // The header lives inside the feed's counter-inset wrapper, so its
  // page-level pads are the edge rail — the window gutter (eBay EBAY-003)
  // widens them with the window class.
  const windowGutter = useWindowGutter();
  const styles = React.useMemo(() => createStyles(colors, windowGutter), [colors, windowGutter]);
  const haptic = useHaptic();
  const { t } = useAppTranslation('home');
  const { t: tc } = useAppTranslation('common');
  const reducedMotion = useReducedMotion();

  // One shared animated underline for the feed-mode rail — mirrors the
  // canonical profile tab rail: measured tab frames drive a single
  // translateX + width pair, so label-width changes (the Following count)
  // can never desync the indicator from its tab.
  const tabLayouts = React.useRef<Partial<Record<FeedMode, { x: number; width: number }>>>({});
  const underlineX = useSharedValue(0);
  const underlineW = useSharedValue(0);
  const underlineMeasured = React.useRef(false);

  const positionTabUnderline = React.useCallback((mode: FeedMode) => {
    const layout = tabLayouts.current[mode];
    if (!layout || layout.width <= 0) return;
    const w = layout.width * TAB_UNDERLINE_RATIO;
    const x = layout.x + (layout.width - w) / 2;
    if (!underlineMeasured.current || reducedMotion) {
      underlineX.value = x;
      underlineW.value = w;
      underlineMeasured.current = true;
    } else {
      underlineX.value = withTiming(x, TAB_TIMING);
      underlineW.value = withTiming(w, TAB_TIMING);
    }
  }, [reducedMotion, underlineX, underlineW]);

  React.useEffect(() => {
    positionTabUnderline(feedMode);
  }, [feedMode, positionTabUnderline]);

  const tabUnderlineStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: underlineX.value }],
    width: underlineW.value }));

  // Per-mode feed error while content remains on screen. `hasSyncError`
  // only reports the backend-context listings sync — a failed For You /
  // Following refresh over retained items would otherwise be silent.
  const feedModeError = feedMode === 'following' ? followingError : forYouError;
  const onFeedModeRetry = feedMode === 'following' ? onFollowingRefresh : onForYouRefresh;

  // The device capture of this screen showed one failed load rendered twice: a "Couldn't load the feed."
  // banner with an inline Retry above a "Couldn't load your feed" state with a Retry. The rule that
  // forbids stacking banners was written for banners only; the page state below is the other speaker for
  // the same failure. feedStatusPolicy.ts states which of the two is allowed to speak, and this screen
  // asks it instead of deciding here.
  const pageStatePresentsLoadFailure = pageStateNamesThisLoadFailure({
    feedDataLength,
    isOffline,
    isFollowingMode: feedMode === 'following',
    followingError,
    forYouHasError,
  });

  const renderNewListingsBanner = () => {
    if (newListingCount === 0) {
      return null;
    }

    return (
      <View style={styles.newListingsBannerWrap}>
        <AppButton
          title={newListingCount === 1
            ? t('newListings.bannerSingular', { count: newListingCount })
            : t('newListings.bannerPlural', { count: newListingCount })}
          variant="primary"
          size="sm"
          align="center"
          style={styles.newListingsBanner}
          contentStyle={styles.newListingsBannerContent}
          titleStyle={styles.newListingsBannerText}
          icon={<AppIcon name="arrowUp" size="xs" color="background" decorative />}
          trailingIcon={<AppIcon concept="chevron-up" size="xs" color="background" decorative />}
          iconContainerStyle={styles.newListingsBannerIconWrap}
          trailingIconContainerStyle={styles.newListingsBannerIconWrap}
          hapticFeedback="selection"
          onPress={onAcknowledgeNewListings}
          accessibilityLabel="Jump to new listings"
          accessibilityHint="Scrolls feed focus to newly added listings"
          accessibilityRole="button"
        />
      </View>
    );
  };

  const renderExploreLoadingState = () => (
    <View style={styles.exploreLoadingGrid}>
      <View style={styles.exploreLoadingColumn}>
        {Array.from({ length: 4 }).map((_, index) => {
          const ratio = FeedLayout.skeletonHeightRatios[index % FeedLayout.skeletonHeightRatios.length];
          return (
            <View key={`feed_loading_left_${index}`} style={styles.skeletonTileWrap}>
              <PremiumSkeletonTile width="100%" height={Math.round(gridTileWidth * ratio)} borderRadius={Radius.xl} />
              {/* Identity line skeleton — matches the 14sp identity text height */}
              <PremiumSkeletonTile width="80%" height={14} borderRadius={RadiusRoleValue.compactControl} />
              {/* Price line skeleton — matches the 15sp semibold price height */}
              <PremiumSkeletonTile width="45%" height={16} borderRadius={RadiusRoleValue.compactControl} />
            </View>
          );
        })}
      </View>
      <View style={styles.exploreLoadingColumn}>
        {Array.from({ length: 4 }).map((_, index) => {
          const ratio = FeedLayout.skeletonHeightRatios[(index + 2) % FeedLayout.skeletonHeightRatios.length];
          return (
            <View key={`feed_loading_right_${index}`} style={styles.skeletonTileWrap}>
              <PremiumSkeletonTile width="100%" height={Math.round(gridTileWidth * ratio)} borderRadius={Radius.xl} />
              <PremiumSkeletonTile width="70%" height={14} borderRadius={RadiusRoleValue.compactControl} />
              <PremiumSkeletonTile width="50%" height={16} borderRadius={RadiusRoleValue.compactControl} />
            </View>
          );
        })}
      </View>
    </View>
  );

  return (
    <View>
      <View style={styles.feedTabBar} accessibilityRole="tablist">
        {FEED_TABS.map((option) => {
          const isSelected = feedMode === option;
          const label = t(FEED_TAB_LABEL_KEYS[option]);
          return (
            <AnimatedPressable
              key={option}
              style={styles.feedTab}
              onLayout={(event) => {
                const { x, width } = event.nativeEvent.layout;
                tabLayouts.current[option] = { x, width };
                if (option === feedMode) {
                  positionTabUnderline(option);
                }
              }}
              onPress={() => {
                if (!isSelected) {
                  haptic.selection();
                  onFeedModeChange(option);
                }
              }}
              accessibilityRole="tab"
              accessibilityLabel={option === 'foryou'
                ? t('feed.tabForyouA11y')
                : followingListingCount
                  ? t('feed.tabFollowingCountA11y', { count: followingListingCount })
                  : t('feed.tabFollowingA11y')}
              accessibilityState={{ selected: isSelected }}
            >
              <Text style={[styles.feedTabLabel, isSelected && styles.feedTabLabelActive]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {label}
              </Text>
              {option === 'following' && followingListingCount ? (
                <Text style={[styles.feedTabCount, isSelected && styles.feedTabCountActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {followingListingCount}
                </Text>
              ) : null}
            </AnimatedPressable>
          );
        })}
        {/* Shared animated selection underline — flat on the canvas, no
            full-width rule; the brand stroke marks the active mode. */}
        <Reanimated.View style={[styles.tabUnderline, tabUnderlineStyle]} pointerEvents="none" />
      </View>

      {/* G2: Dynamic quick signal chips driven by user algorithm topics & recommendation vectors.
          Horizontal scroll rail with haptic feedback and closed-loop learning. */}
      {(signals.length > 1 || signals.some(signal => signal.kind !== 'all')) && <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.signalRail}
        contentContainerStyle={styles.signalRailContent}
        accessibilityRole="tablist"
        accessibilityLabel="Personalized category signals"
      >
        {signals.map((signal) => {
          const active = selectedSignal.filterKey === signal.filterKey;
          return (
            <AnimatedPressable
              key={`signal-${signal.id}-${signal.filterKey}`}
              style={styles.signalTarget}
              onPress={() => onSelectSignal(signal)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`${t('feed.signalA11y', { label: signal.label })}${signal.isPersonalized ? t('feed.signalPersonalized') : ''}`}
              accessibilityState={{ selected: active }}
            >
              <View style={[styles.signalChip, active && styles.signalChipActive]}>
                {signal.isPersonalized && signal.kind !== 'all' ? (
                  <View style={[styles.signalDot, active && styles.signalDotActive]} />
                ) : null}
                <Text style={[styles.signalChipText, active && styles.signalChipTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {signal.label}
                </Text>
              </View>
            </AnimatedPressable>
          );
        })}
      </ScrollView>}

      {renderNewListingsBanner()}

      {/* ── Consolidated status surface — one banner at a time ──
          Priority: offline > sync error > feed-mode error > degraded feed.
          Per 2026 research: never stack multiple banners. */}
      {isOffline && feedDataLength > 0 ? (
        <OfflineBanner onRetry={onRetry} />
      ) : hasSyncError && !pageStatePresentsLoadFailure ? (
        // Typed metadata decides whether an immediate Retry is truthful.
        // Cancellation, deterministic 4xx, offline and unknown outcomes
        // cannot be fixed by tapping again: keep the honest copy and drop
        // the action that promises recovery. Never claim success here.
        syncErrorRetryable ? (
          <SyncRetryBanner
            // Honest copy: a 'cache' source means the last successfully
            // loaded page is being kept after a failed refresh — it is not
            // a persisted offline cache (F-home-banner-truth).
            message={feedDataLength > 0
              ? t('feed.refreshFailedCached')
              : t('feed.loadFailed')}
            onRetry={onRetry}
            isRetrying={isSyncing || isRefreshing}
            telemetryContext="home_feed_sync"
            containerStyle={styles.feedStatusBanner}
          />
        ) : (
          <View
            style={[styles.feedStatusBanner, styles.syncErrorStatic, styles.syncErrorRow]}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            <AppIcon concept="info" size="sm" color="textSecondary" accessible={false} />
            <Text style={styles.degradedText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {feedDataLength > 0
                ? t('feed.refreshFailedCached')
                : t('feed.loadFailed')}
            </Text>
          </View>
        )
      ) : feedModeError !== null && feedDataLength > 0 ? (
        <SyncRetryBanner
          message={feedMode === 'following' ? feedModeError : t('feed.refreshFailedCached')}
          onRetry={onFeedModeRetry}
          isRetrying={isSyncing || isRefreshing}
          telemetryContext="home_feed_mode"
          containerStyle={styles.feedStatusBanner}
        />
      ) : forYouIsDegraded ? (
        <View style={styles.degradedRow}>
          <AppIcon concept="info" size="sm" color="textSecondary" accessible={false} />
          <Text style={styles.degradedText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('feed.recommendationsLimited')}
          </Text>
        </View>
      ) : null}

      {showLoadingSkeleton || showFollowingLoading || showForYouLoading ? (
        renderExploreLoadingState()
      ) : feedDataLength === 0 ? (
        isOffline ? (
          <View style={{ flex: 1 }}>
            <EmptyState
              density="compact"
              icon="cloud-offline-outline"
              title={t('feed.offlineTitle')}
              subtitle={t('feed.offlineSubtitle')}
              ctaLabel={tc('buttons.retry')}
              onCtaPress={onRetry}
              secondaryCtaLabel={t('feed.browseAll')}
              onSecondaryCtaPress={onBrowse}
            />
          </View>
        ) : feedFilteredEmpty ? (
          // The signal filter excluded every loaded item — name the filter
          // and offer the one-tap recovery instead of a generic "no drops".
          <View style={{ flex: 1 }}>
            <EmptyState
              density="compact"
              preset="filtered-no-results"
              title={t('feed.filteredTitle', { label: selectedSignal.label })}
              ctaLabel={t('feed.clearFilter')}
              onCtaPress={onClearFilter}
              secondaryCtaLabel={t('feed.browseAll')}
              onSecondaryCtaPress={onBrowse}
            />
          </View>
        ) : feedMode === 'following' && followingError ? (
          <View style={{ flex: 1 }}>
            <EmptyState
              density="compact"
              icon="cloud-offline-outline"
              title={t('feed.followingErrorTitle')}
              subtitle={followingError ?? t('feed.pullToRefreshHint')}
              ctaLabel={tc('buttons.retry')}
              onCtaPress={onFollowingRefresh}
              secondaryCtaLabel={t('feed.browseAll')}
              onSecondaryCtaPress={onBrowse}
            />
          </View>
        ) : feedMode === 'following' ? (
          <View style={{ flex: 1 }}>
            <EmptyState
              density="compact"
              title={followingHasNoSellers ? t('empty.followingNoSellersTitle') : t('empty.followingNoNewTitle')}
              subtitle={followingHasNoSellers
                ? t('empty.followingNoSellersSubtitle')
                : t('empty.followingNoNewSubtitle')
              }
              ctaLabel={followingHasNoSellers ? t('empty.followingDiscoverSellers') : t('feed.refresh')}
              onCtaPress={followingHasNoSellers ? onBrowse : onRetry}
              secondaryCtaLabel={followingHasNoSellers ? undefined : t('empty.followingBrowseAll')}
              onSecondaryCtaPress={followingHasNoSellers ? undefined : onBrowse}
            />
          </View>
        ) : forYouHasError ? (
          <View style={{ flex: 1 }}>
            <EmptyState
              density="compact"
              icon="cloud-offline-outline"
              title={t('feed.forYouErrorTitle')}
              subtitle={forYouError ?? t('feed.pullToRefreshHint')}
              ctaLabel={tc('buttons.retry')}
              onCtaPress={onForYouRefresh}
              secondaryCtaLabel={t('feed.browseAll')}
              onSecondaryCtaPress={onBrowse}
            />
          </View>
        ) : forYouIsEmpty ? (
          <View style={{ flex: 1 }}>
            <EmptyState
              density="compact"
              title={t('feed.forYouEmptyTitle')}
              subtitle={t('feed.forYouEmptySubtitle')}
              ctaLabel={t('feed.browseAll')}
              onCtaPress={onBrowse}
            />
          </View>
        ) : (
          // Premium empty state — backend returned zero items and we are not
          // loading. Preserves the flagship layout instead of collapsing to
          // a blank masonry. Distinct from the sync-error banner above.
          <View style={{ flex: 1 }}>
            <EmptyState
              density="compact"
              title={t('empty.forYouNoDropsTitle')}
              subtitle={t('empty.forYouNoDropsSubtitle')}
              ctaLabel={t('feed.browseAll')}
              onCtaPress={onBrowse}
              secondaryCtaLabel={t('feed.refresh')}
              onSecondaryCtaPress={onRetry}
            />
          </View>
        )
      ) : null}
    </View>
  );
}

const createStyles = (colors: ThemeColors, gutter: number) => StyleSheet.create({
  feedTabBar: {
    minHeight: Control.row,
    marginHorizontal: gutter,
    marginBottom: Space.xxs,
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: Space.md },
  feedTab: {
    minWidth: 76,
    minHeight: Control.row,
    paddingHorizontal: Space.xxs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xsSm },
  feedTabLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.medium,
    color: colors.textMuted },
  feedTabLabelActive: {
    fontFamily: FontFamily.semibold,
    color: colors.textPrimary },
  feedTabCount: {
    fontSize: TypographyV2.captionElevated.size,
    lineHeight: TypographyV2.captionElevated.lineHeight,
    fontFamily: TypographyV2.captionElevated.fontFamily,
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'] },
  feedTabCountActive: {
    color: colors.textPrimary },
  // Shared animated underline — 40% of the active tab, centered; translateX
  // and width are driven by the shared values above (ProfileTabRail grammar).
  tabUnderline: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    height: Stroke.emphasis,
    borderRadius: Radius.sm,
    backgroundColor: colors.brand },
  // G2: Quick signal chip styles
  signalRail: {
    marginBottom: Space.xs },
  signalTarget: { minHeight: Control.row, justifyContent: 'center' },
  signalRailContent: {
    paddingHorizontal: gutter,
    gap: Space.xs,
    alignItems: 'center' },
  signalChip: {
    paddingHorizontal: Space.smMd,
    paddingVertical: Space.xs,
    borderRadius: RadiusRoleValue.pillAvatar,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  signalChipActive: {
    backgroundColor: colors.textPrimary },
  signalDot: {
    width: Space.xsSm,
    height: Space.xsSm,
    borderRadius: Radius.full,
    backgroundColor: colors.brand },
  signalDotActive: {
    backgroundColor: colors.background },
  signalChipText: {
    fontSize: TypographyV2.caption.size,
    lineHeight: TypographyV2.caption.lineHeight,
    fontFamily: FontFamily.medium,
    color: colors.textSecondary,
    letterSpacing: TypographyV2.caption.letterSpacing },
  signalChipTextActive: {
    color: colors.background },
  newListingsBannerWrap: {
    marginTop: Space.xs,
    marginBottom: Space.smMd,
    paddingHorizontal: gutter },
  newListingsBanner: {
    alignSelf: 'center',
    minHeight: Control.row,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: RadiusRoleValue.pillAvatar,
    backgroundColor: colors.brand,
    borderWidth: 0 },
  newListingsBannerContent: {
    gap: Space.xxs },
  newListingsBannerIconWrap: {
    width: 16,
    height: 16,
    borderRadius: RadiusRoleValue.pillAvatar,
    backgroundColor: 'transparent' },
  newListingsBannerText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
    color: colors.background,
    letterSpacing: TypographyV2.meta.letterSpacing },
  feedStatusBanner: {
    marginTop: Space.sm,
    marginHorizontal: gutter,
    marginBottom: Space.xxs },
  // Message-only sibling of SyncRetryBanner for errors an immediate Retry
  // cannot fix. Same container grammar, no action — one system, not two.
  syncErrorStatic: {
    backgroundColor: colors.surfaceAlt,
    borderWidth: Stroke.standard,
    borderColor: colors.border,
    borderRadius: Radius.lg },
  syncErrorRow: {
    minHeight: Control.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.smMd,
    paddingVertical: Space.sm },
  degradedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: gutter,
    paddingVertical: Space.sm,
    gap: Space.xs },
  degradedText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary },
  exploreLoadingGrid: {
    flexDirection: 'row',
    paddingHorizontal: gutter,
    gap: Space.sm },
  exploreLoadingColumn: {
    flex: 1,
    gap: Space.sm },
  // Skeleton tile wrapper: media-only silhouette matching the reduced tile.
  skeletonTileWrap: {
    gap: Space.xs },
});
