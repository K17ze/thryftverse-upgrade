import React, { useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
   } from 'react-native';
import { AppRefreshControl } from '../AppRefreshControl';
import { FlashList } from '@shopify/flash-list';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, LetterSpacing, HitSlop, FeedLayout, SearchLayout } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import { haptics } from '../../utils/haptics';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { AppSearchBar } from '../ui/AppSearchBar';
import { VisualCategoryTile } from '../discover/VisualCategoryTile';
import { EmptyState } from '../EmptyState';
import { AuctionSkeletons } from '../auction';
import { AuctionGridItem } from './AuctionGridItem';
import { useAuctionHomeLayout } from '../../hooks/auctionhome/useAuctionHomeLayout';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { ListPaginationFooter } from '../ListPaginationFooter';
import { categoryGridLayout } from '../../utils/categoryGridLayout';
import type { AuctionScope, CategoryWorld } from '../../services/marketApi';
import type {
  AuctionHomeItem,
  AuctionSearchState } from '../../utils/auctionHomeLogic';
import type { FormatValueLockup } from '../../hooks/auctionhome';

import { IconSize } from '../../theme/iconTokens';
import { ListPrefetch } from '../../constants/listPrefetch';

/**
 * Full-screen search surface — preserves the active scope as context.
 * Searching shows a 2-column results grid; idle shows recent searches
 * and category shortcuts.
 *
 * Chrome contract: the field is `AppSearchBar` — the same published capsule
 * discovery, inbox, settings and new-message search through — so the market's
 * search surface is no longer the one search field in the app with its own
 * fill, radius, border and height. The field is also the only containment in
 * the header: the scope this surface searches in is named in full by the
 * placeholder per scope, so the band that restated it under a second
 * hairline is gone, and the header's own hairline went with it. Idle content
 * follows the surfaces that own this grammar already — recents are flat 44pt
 * rows with the app's history mark (DiscoverySearchLanding), categories are
 * the category index's own tiles, and the cold-start fallback is the auction
 * family's inline two-line note (SellerAuctionEmptyState).
 */
export function SearchOverlay({
  scope,
  query,
  onChangeQuery,
  onClose,
  isSearching,
  searchState,
  secondClock,
  formatValueLockup,
  onPressItem,
  refreshing,
  onRefresh,
  onEndReached,
  recentSearches,
  onClearRecentSearches,
  onSelectCategory,
  categoryWorlds,
  isLoadingMore = false,
  pageFailed = false,
  onRetryPage }: {
  scope: AuctionScope;
  query: string;
  onChangeQuery: (text: string) => void;
  onClose: () => void;
  isSearching: boolean;
  searchState: AuctionSearchState;
  secondClock: number;
  formatValueLockup: FormatValueLockup;
  onPressItem: (auctionId: string) => void;
  refreshing: boolean;
  onRefresh: () => void;
  onEndReached: () => void;
  recentSearches: string[];
  onClearRecentSearches: () => void;
  onSelectCategory: (displayName: string) => void;
  categoryWorlds: CategoryWorld[];
  isLoadingMore?: boolean;
  /** A page of results failed; the results already on screen stay. */
  pageFailed?: boolean;
  /** The footer's deliberate retry of the page that failed. */
  onRetryPage?: () => void;
}) {
  const { colors } = useAppTheme();
  // Search results are the same grid as the browse list behind this overlay, so
  // they take their density from the same owner rather than a literal of their own.
  const layout = useAuctionHomeLayout();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('commerce');

  // The category index grid resolves its cells from the same published owner
  // the CategoryTree screen uses, at the width this surface actually uses —
  // the tile never measures the window itself.
  const categoryGrid = useMemo(() => categoryGridLayout(layout.width), [layout.width]);

  // Words for the shared end-of-window row. A search window has no honest
  // 'end' claim — the server never says a query is exhausted — so no `end`
  // label is passed.
  const paginationCopy = useMemo(() => ({
    loading: t('auction.home.loadingMore'),
    failed: t('auction.home.loadMoreFailed'),
    retry: t('auction.home.retryMore'),
  }), [t]);

  // The scope is the segment the user chose on the auction home, and the
  // placeholder names it in full per scope — the field is the one place the
  // scope is stated on this surface. A band under the header restated it a
  // third time; the rail behind the overlay and this sentence already carry
  // it, so the band is gone.
  const searchPlaceholder = scope === 'live' ? t('auction.search.placeholderLive')
    : scope === 'upcoming' ? t('auction.search.placeholderUpcoming')
    : scope === 'results' ? t('auction.search.placeholderResults')
    : t('auction.search.placeholderWatching');

  const renderSearchItem = useCallback(({ item }: { item: AuctionHomeItem }) => (
    <AuctionGridItem
      item={item}
      secondClock={secondClock}
      formatValueLockup={formatValueLockup}
      onPress={onPressItem}
    />
  ), [secondClock, formatValueLockup, onPressItem]);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.searchOverlayHeader}>
        <AnimatedPressable
          onPress={() => { haptics.tap(); onClose(); }}
          hitSlop={{ top: HitSlop.around(IconSize.lg), bottom: HitSlop.around(IconSize.lg), left: 12, right: 12 }}
          accessibilityRole="button"
          accessibilityLabel={t('auction.search.closeA11y')}
          scaleValue={0.97}
        >
          <AppIcon concept="back" variant="filled" size="lg" color="textPrimary" decorative />
        </AnimatedPressable>
        {/* The published search capsule owns its fill, boundary, focus weight,
            height and its own clear affordance — the container only claims the
            band's remaining width, the same contract DiscoverySearchHeader
            holds. Clearing routes through onChangeText, which resets the query
            and the search window exactly as the surface's clear did. */}
        <AppSearchBar
          placeholder={searchPlaceholder}
          value={query}
          onChangeText={onChangeQuery}
          containerStyle={styles.searchFieldSlot}
          inputProps={{ autoFocus: true, returnKeyType: 'search' }}
        />
      </View>

      {isSearching ? (
        <FlashList
          data={searchState.items}
          keyExtractor={(item) => item.id}
          renderItem={renderSearchItem}
          numColumns={layout.gridColumns}
          ListEmptyComponent={
            searchState.status === 'loading' ? <AuctionSkeletons /> : (
              searchState.status === 'error' ? (
                <EmptyState
                  icon="cloud-offline-outline"
                  title={t('search:errors.searchUnavailable')}
                  subtitle={t('search:errors.searchUnavailableBody')}
                  ctaLabel={t('search:errors.retrySearch')}
                  onCtaPress={onRefresh}
                />
              ) : (
                <EmptyState
                  icon="search-outline"
                  title={t('common:states.noResults')}
                  subtitle={t('search:errors.noMatches', { query: query })}
                />
              )
            )
          }
          contentContainerStyle={styles.contentContainer}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <AppRefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.brand}
              colors={[colors.brand]}
              progressBackgroundColor={colors.surfaceAlt}
            />
          }
          onEndReached={onEndReached}
          onEndReachedThreshold={ListPrefetch.searchOverlay}
          ListFooterComponent={
            (isLoadingMore || pageFailed)
              ? (
                <ListPaginationFooter
                  state={isLoadingMore ? 'loading' : 'error'}
                  labels={paginationCopy}
                  onRetry={onRetryPage ?? onEndReached}
                />
              )
              : null
          }
        />
      ) : (
        <ScrollView
          style={styles.searchIdleScroll}
          contentContainerStyle={styles.searchIdleContent}
          showsVerticalScrollIndicator={false}
          // The field auto-focuses, so the keyboard is up over this content:
          // rows must be tappable on the first tap, the same rule the
          // discovery search landing holds for its history rows.
          keyboardShouldPersistTaps="always"
        >
          {/* Recent searches */}
          {recentSearches.length > 0 && (
            <View style={styles.searchIdleSection}>
              <View style={styles.searchIdleSectionHeader}>
                <Text style={styles.searchIdleSectionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {t('search:sections.recentSearches')}
                </Text>
                <AnimatedPressable
                  onPress={() => { haptics.tap(); onClearRecentSearches(); }}
                  hitSlop={HitSlop.around(IconSize.compact)}
                  accessibilityRole="button"
                  accessibilityLabel={t('search:autocomplete.clearRecentA11y')}
                  scaleValue={0.97}
                >
                  <Text style={styles.searchIdleClearBtn} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                    {t('common:buttons.clear')}
                  </Text>
                </AnimatedPressable>
              </View>
              {/* Recents are flat 44pt rows with the app's own history mark —
                  the grammar DiscoverySearchLanding ships for the same job —
                  not a pill cloud carrying a queue-position glyph. */}
              <View>
                {recentSearches.map((term, index) => (
                  <AnimatedPressable
                    key={term}
                    style={[styles.searchIdleRow, index > 0 && styles.searchIdleRowBorder]}
                    onPress={() => { haptics.tap(); onChangeQuery(term); }}
                    accessibilityRole="button"
                    accessibilityLabel={t('search:autocomplete.recentA11y', { term })}
                    accessibilityHint={t('search:autocomplete.fillAndSearchHint')}
                    scaleValue={0.97}
                  >
                    <AppIcon concept="clock" size={IconSize.sm} color="textMuted" decorative />
                    <Text style={styles.searchIdleRowText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                      {term}
                    </Text>
                  </AnimatedPressable>
                ))}
              </View>
            </View>
          )}

          {/* Watched categories */}
          {categoryWorlds.length > 0 && (
            <View style={styles.searchIdleSection}>
              <Text style={styles.searchIdleSectionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {t('search:sections.browseCategories')}
              </Text>
              {/* The category index's own tile — a bare mark, the name, and no
                  plate — on the flat canvas. A world the backend cannot count
                  carries no line rather than a fabricated one. */}
              <View style={styles.searchIdleCategoryGrid}>
                {categoryWorlds.slice(0, 6).map((world, index) => (
                  <VisualCategoryTile
                    key={world.categoryKey}
                    categoryId={world.categoryKey}
                    title={world.displayName}
                    width={categoryGrid.tileWidthAt(index)}
                    accessibilityLabel={t('search:autocomplete.categoryA11y', { term: world.displayName })}
                    onPress={() => { haptics.tap(); onSelectCategory(world.displayName); }}
                  />
                ))}
              </View>
            </View>
          )}

          {/* Cold start: no recents and no categories — the auction family's
              inline two-line note on the flat canvas, not a lone centred
              line. The first line says what the field accepts; the second
              says what this surface keeps. */}
          {recentSearches.length === 0 && categoryWorlds.length === 0 && (
            <View style={styles.searchIdleFallback}>
              <Text style={styles.searchIdleFallbackTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {t('auction.search.idleHint')}
              </Text>
              <Text style={styles.searchIdleFallbackBody} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {t('auction.search.idleRecentNote')}
              </Text>
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background },
    contentContainer: {
      paddingBottom: Space.xxl + 24 },
    searchOverlayHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm },
    // The field slot claims the band's remaining width; the capsule's own
    // container (fill, boundary, focus weight, height) is never overridden
    // here — the same contract DiscoverySearchHeader holds.
    searchFieldSlot: {
      flex: 1 },
    searchIdleScroll: {
      flex: 1 },
    searchIdleContent: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.lg,
      gap: Space.xl },
    searchIdleSection: {
      gap: Space.sm },
    searchIdleSectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between' },
    searchIdleSectionTitle: {
      fontSize: TypographyV2.meta.size,
      letterSpacing: LetterSpacing.wide + 0.08,
      color: colors.textSecondary,
      fontFamily: TypographyV2.meta.fontFamily },
    searchIdleClearBtn: {
      fontSize: TypographyV2.meta.size,
      color: colors.brand,
      fontFamily: TypographyV2.meta.fontFamily },
    // Recents: flat rows on the published 44pt suggestion rhythm, a hairline
    // between rows instead of a pill cloud.
    searchIdleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      minHeight: SearchLayout.suggestionRowHeight,
      paddingVertical: Space.xs },
    searchIdleRowBorder: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border },
    searchIdleRowText: {
      flex: 1,
      fontSize: TypographyV2.body.size,
      color: colors.textPrimary,
      fontFamily: TypographyV2.body.fontFamily },
    // Categories: the category index's own grid geometry — the feed gutter
    // between columns, a row break the flat canvas needs between cells.
    searchIdleCategoryGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      columnGap: FeedLayout.gridGap,
      rowGap: Space.lg },
    // Cold-start fallback: the inline empty grammar the auction family ships
    // — a title line and a supporting line, left-aligned at the content
    // keyline, no icon and no container.
    searchIdleFallback: {
      paddingTop: Space.xl,
      alignItems: 'flex-start' },
    searchIdleFallbackTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      color: colors.textPrimary,
      fontFamily: TypographyV2.sectionTitle.fontFamily },
    searchIdleFallbackBody: {
      fontSize: TypographyV2.body.size,
      color: colors.textSecondary,
      fontFamily: TypographyV2.body.fontFamily,
      marginTop: Space.xsSm,
      lineHeight: TypographyV2.body.lineHeight } });
}
