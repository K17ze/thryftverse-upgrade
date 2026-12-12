import React, { useCallback, useMemo } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppRefreshControl } from '../AppRefreshControl';
import { FlashList } from '@shopify/flash-list';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { ChromeGeometry, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { EmptyState } from '../EmptyState';
import { ListPaginationFooter } from '../ListPaginationFooter';
import { ListPrefetch } from '../../constants/listPrefetch';
import {
  AuctionSkeletons,
  UpcomingRow,
  ResultRow } from '../auction';
import { AuctionGridItem } from './AuctionGridItem';
import { EndingSoonRail } from './EndingSoonRail';
import { LiveComposition } from './LiveComposition';
import {
  AuctionGridRow,
  buildDiscoveryRows,
  DiscoveryRowView,
  type DiscoveryRow } from './DiscoverySections';
import type { AuctionScope, CategoryWorld } from '../../services/marketApi';
import type { AuctionHomeItem } from '../../utils/auctionHomeLogic';
import type { BrowseResult } from '../../hooks/auction';
import type { AuctionHomeLayout, FormatValueLockup } from '../../hooks/auctionhome';

/** Rows that belong to the selected scope's composition. Discovery rows are
 *  appended after them so both share one owning vertical list. */
type ScopeRow =
  | { kind: 'upcoming'; key: string; item: AuctionHomeItem }
  | { kind: 'result'; key: string; item: AuctionHomeItem }
  | { kind: 'empty-watching'; key: string }
  | { kind: 'empty-scope'; key: string };

type HomeRow = ScopeRow | DiscoveryRow;

/**
 * Cuts a grid into rows of at most two cards. The card geometry (fixed card
 * width + Space.sm gutter) is what the old wrapped grid produced, so pairing
 * rows preserves the design while letting the vertical FlashList mount only
 * the rows in its render window. A second vertical virtualized list here
 * would be nested inside the page's owning list and could not virtualize.
 */
function splitIntoGridRows(items: AuctionHomeItem[]): AuctionHomeItem[][] {
  const rows: AuctionHomeItem[][] = [];
  for (let index = 0; index < items.length; index += 2) {
    rows.push(items.slice(index, index + 2));
  }
  return rows;
}

/** Stable fallback so an absent category handler does not invalidate the
 *  memoized discovery row on every render. */
const NOOP_CATEGORY_PRESS = () => {};

/**
 * Selected market composition — a single composition per scope, no
 * duplicate rails. Two scroll states exist, and each has exactly one
 * vertical scroll owner:
 *
 *  - browsing: the API-fetched results FlashList owns the page; the home
 *    chrome is its ListHeaderComponent, so no FlashList is nested in a
 *    ScrollView and virtualization stays live.
 *  - not browsing: one FlashList owns the page for the scope composition
 *    and the below-fold discovery rows. The curated live header (ending-soon
 *    rail + featured/supporting cards) rides above the row list, while every
 *    repeated card is a row of that same list.
 */
export function ScopeComposition({
  isBrowsing,
  browseResult,
  scope,
  scopeItems,
  closingSoonItems,
  secondClock,
  formatValueLockup,
  onPressItem,
  layout,
  refreshing,
  onRefresh,
  onEndReached,
  onRetryBrowse,
  onClearFilters,
  onAuthenticate,
  onBrowseLive,
  onViewBids,
  isLoadingMore = false,
  pageFailed = false,
  onRetryPage,
  headerContent = null,
  categoryWorlds = [],
  categoryCardWidth,
  recentlyClosedItems = [],
  exploreFeedItems = [],
  onCategoryPress,
  onToggleWatch,
  watchBusyId = null }: {
  isBrowsing: boolean;
  browseResult: BrowseResult;
  scope: AuctionScope;
  scopeItems: AuctionHomeItem[];
  /** Server-curated closing-soon set — disjoint from the live floor. */
  closingSoonItems?: AuctionHomeItem[];
  secondClock: number;
  formatValueLockup: FormatValueLockup;
  onPressItem: (auctionId: string) => void;
  layout: AuctionHomeLayout;
  refreshing: boolean;
  onRefresh: () => void;
  onEndReached: () => void;
  onRetryBrowse: () => void;
  onClearFilters: () => void;
  /** Sign-in CTA for the watching-scope 'auth' state. */
  onAuthenticate?: () => void;
  /** Watching-scope empty state — jump back to the live market. */
  onBrowseLive?: () => void;
  /** Watch-vs-bid split — link into the bidder's own activity (MyBids). */
  onViewBids?: () => void;
  isLoadingMore?: boolean;
  /** A page of the window failed; the rows already loaded stay on screen. */
  pageFailed?: boolean;
  /** The footer's deliberate retry of the page that failed. */
  onRetryPage?: () => void;
  /** Home header, segment rail, attention strip, filter chips and offline
   *  banner. Rendered above the rows by the owning list so none of them
   *  introduce a second scroll surface. */
  headerContent?: React.ReactElement | null;
  categoryWorlds?: CategoryWorld[];
  /** Discovery card width; layout.categoryCardWidth is the default. */
  categoryCardWidth?: number;
  recentlyClosedItems?: AuctionHomeItem[];
  exploreFeedItems?: AuctionHomeItem[];
  onCategoryPress?: (categoryKey: string) => void;
  /**
   * Watch toggle for cards. `/auctions/home` carries a per-card `isWatched`, so
   * the heart is only rendered when a handler is supplied; a surface without that
   * fact never shows an affordance it cannot keep truthful.
   */
  onToggleWatch?: (auctionId: string, nextWatched: boolean) => void;
  /** Auction id whose watch request is in flight (its heart is inert). */
  watchBusyId?: string | null;
}) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('commerce');

  // The words for the shared end-of-window row. The browse window has no
  // honest 'end' claim to make — the confirmed result count already says when
  // the filter is exhausted — so no `end` label is passed.
  const paginationCopy = useMemo(() => ({
    loading: t('auction.home.loadingMore'),
    failed: t('auction.home.loadMoreFailed'),
    retry: t('auction.home.retryMore'),
  }), [t]);

  const browseKeyExtractor = useCallback((item: AuctionHomeItem) => item.id, []);

  const renderBrowseItem = useCallback(({ item }: { item: AuctionHomeItem }) => (
    <AuctionGridItem
      item={item}
      secondClock={secondClock}
      formatValueLockup={formatValueLockup}
      onPress={onPressItem}
      onToggleWatch={onToggleWatch}
      watchBusy={watchBusyId === item.id}
    />
  ), [secondClock, formatValueLockup, onPressItem, onToggleWatch, watchBusyId]);

  const refreshControl = (
    <AppRefreshControl
      refreshing={refreshing}
      onRefresh={onRefresh}
      tintColor={colors.brand}
      colors={[colors.brand]}
      progressBackgroundColor={colors.surfaceAlt}
    />
  );

  // Every browse outcome renders inside the same owning list: the header
  // stays visible, pull-to-refresh still works, and only the empty slot
  // changes. Returning a bare EmptyState/skeleton here would leave the
  // screen without its single scroll owner.
  const browseEmptyState = useMemo<React.ReactElement | undefined>(() => {
    switch (browseResult.status) {
      case 'loading':
        return <AuctionSkeletons />;
      case 'auth':
        return (
          <EmptyState
            icon="eye-outline"
            title="Sign in to see watched auctions"
            subtitle="Your watchlist lives on your account — sign in to view it."
            ctaLabel={t('checkout.signIn')}
            onCtaPress={onAuthenticate}
          />
        );
      case 'error':
        return (
          <EmptyState
            icon="cloud-offline-outline"
            title="Filter failed"
            subtitle="Try again"
            ctaLabel={t('common:buttons.retry')}
            onCtaPress={onRetryBrowse}
          />
        );
      case 'empty':
        return (
          <EmptyState
            icon="filter-outline"
            title="No matches"
            subtitle="Try adjusting your filters"
            ctaLabel={t('common:buttons.clearFilters')}
            onCtaPress={onClearFilters}
          />
        );
      default:
        return undefined;
    }
  // t belongs in the dependencies: this memo holds words the user reads, so a
  // language change has to rebuild it the same way an offline change does.
  }, [browseResult.status, onAuthenticate, onRetryBrowse, onClearFilters, t]);

  const homeRows = useMemo<HomeRow[]>(() => {
    const rows: HomeRow[] = [];

    if (scopeItems.length === 0) {
      rows.push(scope === 'watching'
        ? { kind: 'empty-watching', key: 'scope-empty-watching' }
        : { kind: 'empty-scope', key: 'scope-empty' });
    } else if (scope === 'upcoming') {
      for (const item of scopeItems) {
        rows.push({ kind: 'upcoming', key: `upcoming-${item.id}`, item });
      }
    } else if (scope === 'results') {
      for (const item of scopeItems) {
        rows.push({ kind: 'result', key: `results-${item.id}`, item });
      }
    } else if (scope === 'watching') {
      for (const items of splitIntoGridRows(scopeItems)) {
        rows.push({
          kind: 'grid',
          key: `watching-${items[0].id}`,
          items,
          cardWidth: layout.gridCardWidth,
        });
      }
    } else if (scope === 'live') {
      // LiveComposition renders the first three cards as the editorial
      // featured/supporting arrangement; the continuation cards become rows
      // of the owning list instead of a wrapped eager grid inside it.
      for (const items of splitIntoGridRows(scopeItems.slice(3))) {
        rows.push({
          kind: 'grid',
          key: `live-${items[0].id}`,
          items,
          cardWidth: layout.gridCardWidth,
          liveScope: true,
        });
      }
    }

    rows.push(...buildDiscoveryRows({
      isBrowsing,
      scope,
      categoryWorlds,
      categoryCardWidth: categoryCardWidth ?? layout.categoryCardWidth,
      recentlyClosed: recentlyClosedItems,
      exploreFeedItems,
      gridCardWidth: layout.gridCardWidth,
    }));

    return rows;
  }, [
    scope,
    scopeItems,
    isBrowsing,
    categoryWorlds,
    categoryCardWidth,
    layout.categoryCardWidth,
    layout.gridCardWidth,
    recentlyClosedItems,
    exploreFeedItems,
  ]);

  const homeHeader = useMemo<React.ReactElement>(() => (
    <>
      {headerContent}
      {!isBrowsing && scope === 'live' && scopeItems.length > 0 && (
        <>
          {closingSoonItems && closingSoonItems.length > 0 && (
            <EndingSoonRail
              items={closingSoonItems}
              secondClock={secondClock}
              formatValueLockup={formatValueLockup}
              onPressItem={onPressItem}
              cardWidth={layout.gridCardWidth}
            />
          )}
          <LiveComposition
            items={scopeItems.slice(0, 3)}
            secondClock={secondClock}
            formatValueLockup={formatValueLockup}
            onPressItem={onPressItem}
            layout={layout}
          />
        </>
      )}
      {!isBrowsing && scope === 'watching' && scopeItems.length > 0 && onViewBids ? (
        <View style={styles.compositionWrap}>
          <Pressable
            style={styles.bidsLinkRow}
            onPress={onViewBids}
            accessibilityRole="button"
            accessibilityLabel={t('auction.home.yourBidsOffers')}
          >
            <Text style={styles.bidsLinkText}>{t('auction.home.yourBidsOffers')}</Text>
            <AppIcon name="chevron-forward" size={IconSize.sm} color="textMuted" decorative />
          </Pressable>
        </View>
      ) : null}
    </>
  ), [
    headerContent,
    isBrowsing,
    scope,
    scopeItems,
    closingSoonItems,
    secondClock,
    formatValueLockup,
    onPressItem,
    layout,
    onViewBids,
    styles.compositionWrap,
    styles.bidsLinkRow,
    styles.bidsLinkText,
    t,
  ]);

  const homeKeyExtractor = useCallback((row: HomeRow) => row.key, []);

  // Row kinds have different intrinsic heights (ledger row, grid row,
  // section heading); recycling by type keeps the list from reusing a cell
  // measured for one shape while drawing another.
  const homeItemType = useCallback((row: HomeRow) => row.kind, []);

  const renderHomeRow = useCallback(({ item, index }: { item: HomeRow; index: number }) => {
    switch (item.kind) {
      case 'upcoming':
        return (
          <View style={[styles.scopeRowInset, index === 0 && styles.scopeRowFirst]}>
            <UpcomingRow
              item={item.item}
              onPress={() => onPressItem(item.item.id)}
              formatValueLockup={formatValueLockup}
            />
          </View>
        );

      case 'result':
        return (
          <View style={[styles.scopeRowInset, index === 0 && styles.scopeRowFirst]}>
            <ResultRow
              item={item.item}
              secondClock={secondClock}
              onPress={() => onPressItem(item.item.id)}
              formatValueLockup={formatValueLockup}
            />
          </View>
        );

      case 'grid':
        return (
          <AuctionGridRow
            row={item}
            secondClock={secondClock}
            formatValueLockup={formatValueLockup}
            onPressItem={onPressItem}
            onToggleWatch={onToggleWatch}
            watchBusyId={watchBusyId}
          />
        );

      case 'empty-watching':
        return (
          <EmptyState
            icon="eye-outline"
            title={t('auction.home.notWatchingTitle')}
            subtitle={t('auction.home.notWatchingBody')}
            ctaLabel={onBrowseLive ? t('auction.home.browseLive') : undefined}
            onCtaPress={onBrowseLive}
          />
        );

      case 'empty-scope':
        return (
          <View style={styles.compositionEmpty}>
            <Text style={styles.compositionEmptyText}>No auctions in this view</Text>
          </View>
        );

      default:
        return (
          <DiscoveryRowView
            row={item}
            onCategoryPress={onCategoryPress ?? NOOP_CATEGORY_PRESS}
            onPressItem={onPressItem}
            secondClock={secondClock}
            formatValueLockup={formatValueLockup}
          />
        );
    }
  }, [
    secondClock,
    formatValueLockup,
    onPressItem,
    onToggleWatch,
    watchBusyId,
    onBrowseLive,
    onCategoryPress,
    styles.scopeRowInset,
    styles.scopeRowFirst,
    styles.compositionEmpty,
    styles.compositionEmptyText,
    t,
  ]);

  if (isBrowsing) {
    // When filters are active the results list is the screen's only scroll
    // owner: the home chrome (header, rail, attention strip, chips, offline
    // banner) is its header, not a sibling ScrollView.
    return (
      <FlashList<AuctionHomeItem>
        testID="auction-browse-list"
        data={browseResult.status === 'ready' ? browseResult.items : []}
        keyExtractor={browseKeyExtractor}
        renderItem={renderBrowseItem}
        numColumns={layout.gridColumns}
        contentContainerStyle={styles.contentContainer}
        showsVerticalScrollIndicator={false}
        refreshControl={refreshControl}
        onEndReached={onEndReached}
        onEndReachedThreshold={ListPrefetch.searchOverlay}
        ListHeaderComponent={headerContent}
        ListEmptyComponent={browseEmptyState}
        ListFooterComponent={
          browseResult.status === 'ready' && (isLoadingMore || pageFailed)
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
    );
  }

  return (
    <FlashList<HomeRow>
      testID="auction-home-list"
      data={homeRows}
      keyExtractor={homeKeyExtractor}
      renderItem={renderHomeRow}
      getItemType={homeItemType}
      contentContainerStyle={styles.contentContainer}
      showsVerticalScrollIndicator={false}
      refreshControl={refreshControl}
      ListHeaderComponent={homeHeader}
    />
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    contentContainer: {
      // Auction Home owns the whole page in this one full-bleed list; pushed
      // over the tabs, no bar floats here, but it must clear the home-
      // indicator band (root-screen clearance, ChromeGeometry.screenBottomInset).
      paddingBottom: ChromeGeometry.screenBottomInset },
    compositionWrap: {
      paddingHorizontal: Space.md,
      marginTop: Space.xl },
    compositionEmpty: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.xl,
      alignItems: 'center' },
    compositionEmptyText: {
      fontSize: TypographyV2.body.size,
      color: colors.textMuted,
      fontFamily: TypographyV2.body.fontFamily },
    bidsLinkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: Space.xs / 4,
      marginBottom: Space.xs },
    bidsLinkText: {
      fontSize: TypographyV2.captionElevated.size,
      lineHeight: TypographyV2.captionElevated.lineHeight,
      color: colors.textSecondary,
      fontFamily: TypographyV2.captionElevated.fontFamily,
      letterSpacing: TypographyV2.captionElevated.letterSpacing },
    scopeRowInset: {
      paddingHorizontal: Space.md },
    scopeRowFirst: {
      marginTop: Space.xl } });
}
