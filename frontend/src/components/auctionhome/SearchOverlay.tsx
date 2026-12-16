import React, { useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  StyleSheet,
   } from 'react-native';
import { AppRefreshControl } from '../AppRefreshControl';
import { FlashList } from '@shopify/flash-list';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, LetterSpacing, HitSlop } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import { haptics } from '../../utils/haptics';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { EmptyState } from '../EmptyState';
import { AuctionSkeletons } from '../auction';
import { AuctionGridItem } from './AuctionGridItem';
import { useAuctionHomeLayout } from '../../hooks/auctionhome/useAuctionHomeLayout';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { ListPaginationFooter } from '../ListPaginationFooter';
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
 */
export function SearchOverlay({
  scope,
  query,
  onChangeQuery,
  onClose,
  onClearQuery,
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
  onClearQuery: () => void;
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

  // Words for the shared end-of-window row. A search window has no honest
  // 'end' claim — the server never says a query is exhausted — so no `end`
  // label is passed.
  const paginationCopy = useMemo(() => ({
    loading: t('auction.home.loadingMore'),
    failed: t('auction.home.loadMoreFailed'),
    retry: t('auction.home.retryMore'),
  }), [t]);

  // The scope is context the user already chose on the auction home; the
  // placeholder names it in full per scope rather than assembling a sentence
  // out of a word that belongs to a chip.
  const scopeLabel = scope === 'live' ? t('auction.search.scopeLive')
    : scope === 'upcoming' ? t('auction.search.scopeUpcoming')
    : scope === 'results' ? t('auction.search.scopeResults')
    : t('auction.search.scopeWatching');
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
        <TextInput autoCorrect={false} autoCapitalize="none"
          value={query}
          onChangeText={onChangeQuery}
          placeholder={searchPlaceholder}
          autoFocus
          returnKeyType="search"
          placeholderTextColor={colors.textMuted}
          style={styles.searchOverlayInput}
        />
        {query.length > 0 && (
          <AnimatedPressable
            onPress={onClearQuery}
            hitSlop={{ top: HitSlop.around(IconSize.md), bottom: HitSlop.around(IconSize.md), left: 12, right: 12 }}
            accessibilityRole="button"
            accessibilityLabel={t('search:autocomplete.clearQueryA11y')}
            scaleValue={0.97}
          >
            <AppIcon name="closeCircle" variant="filled" size="md" color="textMuted" decorative />
          </AnimatedPressable>
        )}
      </View>

      {/* Scope context indicator */}
      <View style={styles.searchScopeContext}>
        <Text style={styles.searchScopeText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('auction.search.scopeNotice', { scope: scopeLabel })}</Text>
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
              <View style={styles.searchIdleChips}>
                {recentSearches.map((term, idx) => (
                  <AnimatedPressable
                    key={idx}
                    style={styles.searchIdleChip}
                    onPress={() => { haptics.tap(); onChangeQuery(term); }}
                    accessibilityRole="button"
                    accessibilityLabel={`Search for ${term}`}
                    scaleValue={0.97}
                    hapticFeedback="light"
                  >
                    <AppIcon concept="pending" size={IconSize.xs} color="textMuted" decorative />
                    <Text style={styles.searchIdleChipText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{term}</Text>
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
              <View style={styles.searchIdleChips}>
                {categoryWorlds.slice(0, 6).map((world) => (
                  <AnimatedPressable
                    key={world.categoryKey}
                    style={styles.searchIdleChip}
                    onPress={() => { haptics.tap(); onSelectCategory(world.displayName); }}
                    accessibilityRole="button"
                    accessibilityLabel={`Search ${world.displayName} auctions`}
                    scaleValue={0.97}
                    hapticFeedback="light"
                  >
                    <AppIcon concept="cart" size={IconSize.xs} color="textMuted" decorative />
                    <Text style={styles.searchIdleChipText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{world.displayName}</Text>
                  </AnimatedPressable>
                ))}
              </View>
            </View>
          )}

          {/* Fallback hint when no recent searches and no categories */}
          {recentSearches.length === 0 && categoryWorlds.length === 0 && (
            <View style={styles.searchIdleFallback}>
              <Text style={styles.searchIdleHint} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {t('auction.search.idleHint')}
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
      paddingVertical: Space.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    searchOverlayInput: {
      flex: 1,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      borderRadius: Radius.md,
      paddingHorizontal: Space.md,
      paddingVertical: Space.smPlus,
      fontSize: TypographyV2.bodyStrong.size,
      color: colors.textPrimary,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      backgroundColor: colors.surfaceAlt },
    searchScopeContext: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.xs,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    searchScopeText: {
      fontSize: TypographyV2.meta.size,
      color: colors.textSecondary,
      fontFamily: TypographyV2.meta.fontFamily,
 },
    searchIdleScroll: {
      flex: 1 },
    searchIdleContent: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.lg,
      gap: Space.xl },
    searchIdleFallback: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: Space.xxl },
    searchIdleHint: {
      fontSize: TypographyV2.body.size,
      color: colors.textMuted,
      fontFamily: TypographyV2.body.fontFamily,
      textAlign: 'center' },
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
    searchIdleChips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.xs },
    searchIdleChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.smPlus,
      paddingVertical: Space.xsSm,
      borderRadius: Radius.full,
      backgroundColor: colors.surfaceAlt },
    searchIdleChipText: {
      fontSize: TypographyV2.meta.size,
      color: colors.textPrimary,
      fontFamily: TypographyV2.meta.fontFamily,
      maxWidth: 140 } });
}
