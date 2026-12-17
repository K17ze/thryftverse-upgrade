import React, { useEffect, useMemo, useRef } from 'react';
import { View, Text, ScrollView, useWindowDimensions } from 'react-native';
import Reanimated, { useSharedValue, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppRefreshControl } from '../AppRefreshControl';
import { LinearGradient } from 'expo-linear-gradient';
import { useAppTheme } from '../../theme/ThemeContext';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';
import { Control, FeedLayout, HitSlop } from '../../theme/designTokens';
import { CachedImage } from '../CachedImage';
import { OfflineBanner } from '../OfflineBanner';
import { MasonrySkeleton } from '../skeletons/MasonrySkeleton';
import { FlagshipState } from '../flagship';
import { PinterestMasonryGrid } from '../discover/PinterestMasonryGrid';
import { insertCollectionRailUnit } from '../../utils/discoveryFeedAssembly';
import { createUnifiedDiscoveryStyles } from '../../presentation/unifiedDiscoveryStyles';
import { useMotionConfig } from '../../hooks/useMotionConfig';
import { Motion } from '../../theme/motionTokens';
import type { DiscoveryFeedUnit } from '../../contracts/discoveryFeedUnit';
import type { DiscoveryListingSummary } from '../../contracts/DiscoveryListingSummary';
import type { DynamicSignalChip } from '../../services/algorithmicSignalsService';
import type { GalleriaCollection, GalleriaEditorial } from '../../services/galleriaApi';
import type { DiscoveryModuleId } from '../../hooks/discovery/useDiscoveryContent';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ============================================================================
// DISCOVERY FEED VIEW — the unified personalised surface
// ============================================================================

// Per-module failure attribution (FRESH-10): a failed module renders a
// restrained retry row at its own position — never silently absent, never a
// generic note over healthy modules. `staleModules` names the content
// modules; `listingsError` covers the listings sync on a populated feed.
const MODULE_LABEL_KEYS = {
  looks: 'feed.moduleLooks',
  posters: 'feed.modulePosters',
  moodboards: 'feed.moduleMoodboards',
  collections: 'feed.moduleCollections',
  editorials: 'feed.moduleEditorials',
} as const satisfies Record<DiscoveryModuleId, string>;

export function DiscoveryFeedView({
  units,
  isLoading,
  showError,
  showEmpty,
  showFilteredEmpty,
  isOffline,
  activeCategory,
  onCategoryChange,
  categoryPills,
  heroEditorial,
  collections,
  onListingPress,
  onLookPress,
  onLooksSeeAll,
  looksSeeAllLabel,
  onPosterPress,
  onMoodboardPress,
  onCollectionPress,
  onRefresh,
  onModuleRetry,
  onRetryListings,
  staleModules,
  loadingModules,
  listingsError,
  onEditorialPress,
  isRefreshing,
  hasMore,
  isLoadingMore,
  onEndReached,
  pageError,
  onRetryPage,
  scrollRef,
  onItemSaveToggle,
  onItemSaveLongPress,
  onListingLongPress,
  isItemSaved }: {
  units: DiscoveryFeedUnit[];
  isLoading: boolean;
  showError: boolean;
  showEmpty: boolean;
  showFilteredEmpty: boolean;
  isOffline: boolean;
  activeCategory: string;
  onCategoryChange: (c: string) => void;
  categoryPills: DynamicSignalChip[];
  heroEditorial?: GalleriaEditorial;
  collections: GalleriaCollection[];
  onListingPress: (listing: DiscoveryListingSummary, initialMediaUri?: string) => void;
  onLookPress: (id: string) => void;
  /** Opens the paged looks explore destination from the Looks chapter
   *  break. Absent keeps the break a plain label. */
  onLooksSeeAll?: () => void;
  /** The see-all verb's resolved label (caller-localized). */
  looksSeeAllLabel?: string;
  onPosterPress: (id: string) => void;
  onMoodboardPress: (id: string) => void;
  onCollectionPress: (id: string) => void;
  onRefresh: () => void;
  /** Retry one failed content source without restarting its neighbours. */
  onModuleRetry?: (module: DiscoveryModuleId) => void;
  /** Listing sync retry is scoped to listings and its active cursor. */
  onRetryListings?: () => void;
  /** Modules whose last refresh rejected, by identity — each renders a
   *  restrained retry row at its own position (F21/FRESH-10). */
  staleModules?: DiscoveryModuleId[];
  /** Modules currently retrying; their retry affordance becomes busy/disabled. */
  loadingModules?: DiscoveryModuleId[];
  /** Last listings-sync failure while the feed stays populated — rendered
   *  as an inline retry row at the feed position, not a blocking state. */
  listingsError?: string | null;
  /** Opens the editorial's readable destination (the GalleriaEditorial
   *  article screen, addressed by the piece's own ID — S21-02). When absent
   *  the hero renders non-interactive — never a fake affordance (FRESH-08). */
  onEditorialPress?: (editorial: GalleriaEditorial) => void;
  /** True while the pull-to-refresh gesture's sources are still settling —
   *  keeps the RefreshControl honest (F06). */
  isRefreshing: boolean;
  /** Whether another page of backend listings exists. */
  hasMore: boolean;
  /** True while the next page is in flight — drives the grid footer. */
  isLoadingMore: boolean;
  /** Loads the next page; undefined when the feed is a fixed recommendation
   *  page (the grid then shows its honest end-of-list state). */
  onEndReached?: () => void;
  /** A continuation page failed. Held passively and retried explicitly. */
  pageError?: boolean;
  onRetryPage?: () => void;
  scrollRef: React.MutableRefObject<any>;
  onItemSaveToggle?: (listing: DiscoveryListingSummary) => void;
  onItemSaveLongPress?: (listing: DiscoveryListingSummary) => void;
  /** Long-press on a listing tile — opens the feed-control sheet
   *  (not interested / show less / why am I seeing this). */
  onListingLongPress?: (listing: DiscoveryListingSummary) => void;
  isItemSaved?: (listingId: string) => boolean;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('discovery');
  const styles = useMemo(() => createUnifiedDiscoveryStyles(colors), [colors]);

  // Segment switch — when the category pill changes, the incoming content
  // enters with the published segmentSwitch family (240ms, small directional
  // travel, crisp curve): the feed reads as moving, not as a page swap. The
  // list is never remounted — the wrapper only animates what the same grid
  // already holds. First paint, pagination and refresh are silent; reduced
  // motion collapses travel and duration through useMotionConfig.
  const { transitions } = useMotionConfig();
  const segmentEnter = useSharedValue(1);
  const previousCategory = useRef(activeCategory);
  useEffect(() => {
    if (previousCategory.current === activeCategory) return;
    previousCategory.current = activeCategory;
    segmentEnter.value = 0;
    segmentEnter.value = withTiming(1, {
      duration: transitions.segmentSwitch.duration,
      easing: Motion.easing.crisp,
    });
  }, [activeCategory, segmentEnter, transitions.segmentSwitch.duration]);
  const segmentContentStyle = useAnimatedStyle(() => ({
    opacity: segmentEnter.value,
    transform: [{ translateX: (1 - segmentEnter.value) * transitions.segmentSwitch.translateX }],
  }));
  // Columns resolve from the published ladder against the live window — the
  // same pure function the assembling hook ran on the same width, so the
  // spans carried in `units` and the renderer's column count always agree.
  const { width: viewportWidth } = useWindowDimensions();
  const gridColumns = FeedLayout.columnsFor(viewportWidth);

  const MODULE_LABELS = useMemo<Record<DiscoveryModuleId, string>>(
    () => Object.fromEntries(
      (Object.entries(MODULE_LABEL_KEYS) as [DiscoveryModuleId, string][])
        .map(([id, key]) => [id, t(key)]),
    ) as Record<DiscoveryModuleId, string>,
    [t]);

  // Weave the collections rail into the unfiltered feed: it follows an
  // available creator chapter's natural seam, with a restrained depth-based
  // fallback for listing-only feeds. It never stacks above the grid header,
  // so the first viewport stays chips → hero → tiles. When its last refresh
  // failed while cached cards render, the unit carries retry attribution;
  // suppressed offline, where the banner owns the state (FRESH-10).
  const isFiltered = activeCategory !== 'All';
  const collectionsStale =
    !isOffline && staleModules?.includes('collections') === true;
  const gridUnits = useMemo(
    () => insertCollectionRailUnit(
      units,
      isFiltered ? [] : collections,
      gridColumns,
      { refreshFailed: collectionsStale },
    ),
    [units, collections, collectionsStale, isFiltered, gridColumns],
  );

  // A failed module's inline retry — hairline row, meta copy, brand text
  // action. Reuses the active-filters row grammar; no new chrome.
  const renderModuleRetry = (label: string, onRetry: (() => void) | undefined, isRetrying = false) => onRetry ? (
    <AnimatedPressable
      key={label}
      onPress={onRetry}
      disabled={isRetrying}
      accessibilityRole="button"
      accessibilityLabel={t('feed.moduleFailedA11y', { label })}
      accessibilityState={{ disabled: isRetrying, busy: isRetrying }}
      // Full-width hairline strip — the row declares its own 48pt box, so the clearance is
      // computed from that box instead of hand-written as a zero.
      style={[styles.activeFiltersRow, { minHeight: Control.row }]}
      activeOpacity={0.85}
      hitSlop={HitSlop.around(Control.row)}
    >
      <Text style={styles.activeFiltersText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
        {t('feed.moduleFailed', { label })}
      </Text>
      <Text style={styles.clearFiltersText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
        {t(isRetrying ? 'common:states.loading' : 'common:buttons.retry')}
      </Text>
    </AnimatedPressable>
  ) : null;

  // Feed-positioned modules: looks/posters/moodboards are woven into the
  // masonry units, and the listings sync feeds the grid body — their retry
  // rows sit at the top of the feed, where that content would appear.
  const feedModuleRetryRows = !isOffline ? (
    <>
      {(['looks', 'posters', 'moodboards'] as const)
        .filter((m) => !isFiltered && staleModules?.includes(m))
        .map((m) => renderModuleRetry(MODULE_LABELS[m], onModuleRetry ? () => onModuleRetry(m) : undefined, loadingModules?.includes(m)))}
      {listingsError ? renderModuleRetry(t('feed.latestItems'), onRetryListings) : null}
    </>
  ) : null;

  // Hero editorial media — one element shared by the interactive and
  // non-interactive wrappers below so the two paths can never drift.
  const heroMedia = heroEditorial && heroEditorial.heroImage ? (
    <>
      <CachedImage
        uri={heroEditorial.heroImage}
        style={styles.heroImage}
        contentFit="cover"
        priority="high"
      />
      <LinearGradient
        // Semantic scrim ramp — the same bottom-band grammar the listing
        // tiles and collection rail cards paint (DEP-008). 'transparent'
        // keeps the light stop theme-free while mediaOverlayScrim carries
        // the dark end, so the hero shares one legibility ramp with every
        // other media overlay instead of its own raw black.
        colors={['transparent', colors.mediaOverlayScrim]}
        style={styles.heroGradient}
        pointerEvents="none"
      />
      <View style={styles.heroOverlay} pointerEvents="none">
        <Text style={styles.heroTitle} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
          {heroEditorial.title}
        </Text>
        <Text style={styles.heroMeta} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {[heroEditorial.author, heroEditorial.readTime].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </>
  ) : null;

  // Persistent category navigation is shared by every feed state. A failed
  // or empty selection must not remove the controls needed to recover.
  const categoryBar = (
    // Category pills — horizontal scroll, dynamically driven by the user's
    // algorithm. Wrapped in a ScrollView so 8+ pills scroll on narrow
    // screens; every chip draws the same hairline-outlined resting pill as
    // the search-intent chips (one chip grammar per screen — see
    // `categoryPillVisual`), so an overflowing rail cuts a partial pill at
    // the edge and reads as scrollable rather than broken.
    <View style={styles.categoryBar}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.categoryBarContent}
      >
        {categoryPills.map((chip) => {
          const isSelected = activeCategory === chip.label;
          // 'All' / 'New' are rail chrome — resolved through the catalogue.
          // Every other label is an entity name (brand, topic, taxonomy
          // category, recent search) — real data, rendered as authored.
          const pillLabel =
            chip.kind === 'all' ? t('feed.pillAll')
            : chip.filterKey === 'new' ? t('feed.pillNew')
            : chip.label;
          return (
            // The Pressable is the 44pt interaction band; the pill chrome
            // (hairline outline / active fill) lives on the inner visual so
            // the rail reads as ~34pt refinement chips, not 44pt buttons.
            <AnimatedPressable
              key={`pill-${chip.id}-${chip.filterKey}`}
              onPress={() => {
                scrollRef.current?.scrollToOffset?.({ offset: 0, animated: false });
                onCategoryChange(chip.label);
              }}
              style={styles.categoryPill}
              // Band-to-band gap is only 4pt — slop would merge neighbouring
              // targets, and the band already declares the 44pt floor itself.
              hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
              accessibilityRole="button"
              accessibilityLabel={t('feed.categoryFilterA11y', { label: pillLabel, personalized: chip.isPersonalized ? t('feed.personalized') : '' })}
              accessibilityState={{ selected: isSelected }}
            >
              <View style={[styles.categoryPillVisual, isSelected && styles.categoryPillActive]}>
                <Text
                  style={[
                    styles.categoryPillText,
                    isSelected && styles.categoryPillTextActive,
                  ]}
                 maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {pillLabel}
                </Text>
              </View>
            </AnimatedPressable>
          );
        })}
      </ScrollView>
    </View>
  );

  // Offline honesty (FRESH): with no content on screen, connectivity — not
  // absence — is the truthful state. The registry's generic offline copy
  // says exactly that; claiming "nothing to explore" while offline would lie
  // about the catalogue. When cached content IS on screen, the header banner
  // owns the offline signal instead.
  if (isOffline && (showError || showEmpty || showFilteredEmpty)) {
    return (
      <View style={styles.skeletonWrap}>
        {categoryBar}
        <View style={styles.stateWrap}>
        <FlagshipState
          variant="offline"
          onAction={onRefresh}
        />
        </View>
      </View>
    );
  }

  if (showError) {
    return (
      <View style={styles.skeletonWrap}>
        {categoryBar}
        <View style={styles.stateWrap}>
        <FlagshipState
          variant="error"
          icon="cloud-offline-outline"
          title={t('feed.errorTitle')}
          subtitle={t('feed.errorSubtitle')}
          actionLabel={t('common:buttons.retry')}
          onAction={onRefresh}
        />
        </View>
      </View>
    );
  }

  // Filtered-empty — ONE honest recovery per state, never two competing
  // actions. The truth the state carries decides the action:
  //   - the server still has more pages for this selection → continue the
  //     query (load more; a failed continuation page offers its own retry,
  //     the identical request);
  //   - the selection is exhausted → widen back to All.
  // The earlier shape stacked "Browse all" plus a separate load-more row —
  // two actions for one absence, and the row's grammar duplicated the state
  // block's. The category bar above stays mounted in every branch so the
  // selection that caused the emptiness is still recoverable by tapping it.
  if (showFilteredEmpty) {
    const canContinue = hasMore && !isOffline && (pageError ? Boolean(onRetryPage) : Boolean(onEndReached));
    const filteredEmptyAction = canContinue
      ? {
          label: t(pageError ? 'common:buttons.retry' : isLoadingMore ? 'feed.loadingMoreItems' : 'feed.loadMoreItems'),
          onPress: (pageError ? onRetryPage : onEndReached) as () => void,
          busy: isLoadingMore,
        }
      : {
          label: t('feed.browseAll'),
          onPress: () => onCategoryChange('All'),
          busy: false,
        };
    return (
      <View style={styles.skeletonWrap}>
        {categoryBar}
        <View style={styles.stateWrap}>
        <FlagshipState
          variant="empty"
          icon="bag-handle-outline"
          title={t(hasMore ? 'feed.filteredPageEmptyTitle' : 'feed.filteredEmptyTitle', { category: activeCategory.toLowerCase() })}
          subtitle={t(hasMore ? 'feed.filteredPageEmptySubtitle' : 'feed.filteredEmptySubtitle')}
          actionLabel={filteredEmptyAction.label}
          onAction={filteredEmptyAction.onPress}
          busy={filteredEmptyAction.busy}
        />
        </View>
      </View>
    );
  }

  if (showEmpty) {
    return (
      <View style={styles.skeletonWrap}>
        {categoryBar}
        <View style={styles.stateWrap}>
        <FlagshipState
          variant="empty"
          icon="search-outline"
          title={t('feed.emptyTitle')}
          subtitle={t('feed.emptySubtitle')}
          actionLabel={t('common:buttons.refresh')}
          onAction={onRefresh}
        />
        </View>
      </View>
    );
  }

  const listHeader = (
    <View style={styles.headerBleed}>
      {isOffline && <OfflineBanner onRetry={onRefresh} />}

      {/* Compact editorial lead, then listing tiles in the same viewport.
          FRESH-08 + S21-02: the hero navigates to the piece's own article
          screen (ID-bound) when a handler is provided; without one it
          renders non-interactive — no fake affordance.
          FRESH-10: when the editorials module failed, its position shows a
          restrained retry row instead of vanishing silently. */}
      {!isFiltered && heroEditorial && heroEditorial.heroImage ? (
        onEditorialPress ? (
          <AnimatedPressable
            onPress={() => onEditorialPress(heroEditorial)}
            style={styles.heroWrap}
            accessibilityRole="button"
            accessibilityLabel={heroEditorial.title}
            accessibilityHint={t('feed.editorialHint')}
            // Edge-to-edge media hero — gentler scale than a tile so the
            // large surface doesn't visibly shrink under the finger.
            activeOpacity={0.9}
            scaleValue={0.99}
            hapticFeedback="light"
            // Full-bleed media hero: the object itself is the target, so there is no control box to derive clearance from.
            hitSlop={0}
          >
            {heroMedia}
          </AnimatedPressable>
        ) : (
          <View style={styles.heroWrap}>
            {heroMedia}
          </View>
        )
      ) : null}
      {/* Stale editorials keep their cached hero on screen — the failure is
          still attributed at the module's position with an inline retry. */}
      {!isFiltered && !isOffline && staleModules?.includes('editorials')
        ? renderModuleRetry(MODULE_LABELS.editorials, onModuleRetry ? () => onModuleRetry('editorials') : undefined, loadingModules?.includes('editorials'))
        : null}

      {/* Collections rail lives in the feed units now (a `collection_rail`
          unit interrupting the stagger) so tiles reach the first viewport.
          When the module failed AND no cached cards exist, its position
          degrades to the same restrained retry row at the top of the feed —
          the attribution never silently vanishes (FRESH-10). */}
      {!isFiltered && !isOffline && staleModules?.includes('collections') && collections.length === 0
        ? renderModuleRetry(MODULE_LABELS.collections, onModuleRetry ? () => onModuleRetry('collections') : undefined, loadingModules?.includes('collections'))
        : null}

      {feedModuleRetryRows}

      {/* Space between the last header module and the first tiles. */}
      <View style={styles.feedStartSpace} />
    </View>
  );

  // Loading skeleton — the shared MasonrySkeleton keeps the final FlashList
  // geometry (no loading→final layout shift), and the real chip bar stays
  // mounted above it so resolving content only fills the media area.
  // The skeleton still invents no hero or rail module — those belong to the
  // response, not the frame.
  if (isLoading) {
    return (
      <View style={styles.skeletonWrap}>
        {isOffline && <OfflineBanner onRetry={onRefresh} />}
        {categoryBar}
        <MasonrySkeleton numColumns={gridColumns} itemCount={gridColumns * 3} />
      </View>
    );
  }

  return (
    <View style={styles.skeletonWrap}>
    {categoryBar}
    <Reanimated.View style={[styles.segmentContent, segmentContentStyle]}>
    <PinterestMasonryGrid
      items={gridUnits}
      onItemPress={onListingPress}
      onLookPress={onLookPress}
      onLooksSeeAll={onLooksSeeAll}
      looksSeeAllLabel={looksSeeAllLabel}
      onPosterPress={onPosterPress}
      onMoodboardPress={onMoodboardPress}
      numColumns={gridColumns}
      isLoading={isLoading}
      hasMore={hasMore}
      isLoadingMore={isLoadingMore}
      onEndReached={onEndReached}
      pageError={pageError}
      onRetryPage={onRetryPage}
      refreshControl={
        <AppRefreshControl
          refreshing={isRefreshing}
          onRefresh={onRefresh}
          tintColor={colors.brand}
          colors={[colors.brand]}
          progressBackgroundColor={colors.surface}
        />
      }
      scrollRef={scrollRef}
      listHeaderComponent={listHeader}
      onItemSaveToggle={onItemSaveToggle}
      onItemSaveLongPress={onItemSaveLongPress}
      onListingLongPress={onListingLongPress}
      isItemSaved={isItemSaved}
      onCollectionPress={onCollectionPress}
      onModuleRetry={onModuleRetry ? () => onModuleRetry('collections') : undefined}
    />
    </Reanimated.View>
    </View>
  );
}
