import React, { useCallback, useMemo } from 'react';
import { View, Text, StyleSheet, RefreshControl, Pressable } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { EmptyState } from '../EmptyState';
import { LoadMoreFooter } from './LoadMoreFooter';
import {
  AuctionSkeletons,
  UpcomingRow,
  ResultRow } from '../auction';
import { AuctionGridItem } from './AuctionGridItem';
import { EndingSoonRail } from './EndingSoonRail';
import { LiveComposition } from './LiveComposition';
import type { AuctionScope } from '../../services/marketApi';
import type { AuctionHomeItem } from '../../utils/auctionHomeLogic';
import type { BrowseResult } from '../../hooks/auction';
import type { AuctionHomeLayout, FormatValueLockup } from '../../hooks/auctionhome';

/**
 * Selected market composition — a single composition per scope, no
 * duplicate rails. When filters are active, renders the API-fetched
 * browse results in-place instead of the curated home sections.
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
  paginationError = null }: {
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
  paginationError?: string | null;
}) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('commerce');

  const renderBrowseItem = useCallback(({ item }: { item: AuctionHomeItem }) => (
    <AuctionGridItem
      item={item}
      secondClock={secondClock}
      formatValueLockup={formatValueLockup}
      onPress={onPressItem}
    />
  ), [secondClock, formatValueLockup, onPressItem]);

  if (isBrowsing) {
    // When filters are active, show API-fetched browse results in-place
    if (browseResult.status === 'loading') return <AuctionSkeletons />;
    if (browseResult.status === 'auth') {
      return (
        <EmptyState
          icon="eye-outline"
          title="Sign in to see watched auctions"
          subtitle="Your watchlist lives on your account — sign in to view it."
          ctaLabel="Sign in"
          onCtaPress={onAuthenticate}
        />
      );
    }
    if (browseResult.status === 'error') {
      return (
        <EmptyState
          icon="cloud-offline-outline"
          title="Filter failed"
          subtitle="Try again"
          ctaLabel="Retry"
          onCtaPress={onRetryBrowse}
        />
      );
    }
    if (browseResult.status === 'empty') {
      return (
        <EmptyState
          icon="filter-outline"
          title="No matches"
          subtitle="Try adjusting your filters"
          ctaLabel="Clear filters"
          onCtaPress={onClearFilters}
        />
      );
    }
    return (
      <FlashList
        data={browseResult.items}
        keyExtractor={(item) => item.id}
        renderItem={renderBrowseItem}
        numColumns={2}
        contentContainerStyle={styles.contentContainer}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.brand}
            colors={[colors.brand]}
            progressBackgroundColor={colors.surfaceAlt}
          />
        }
        onEndReached={onEndReached}
        onEndReachedThreshold={0.25}
        ListFooterComponent={
          <LoadMoreFooter isLoadingMore={isLoadingMore} error={paginationError} onRetry={onEndReached} />
        }
      />
    );
  }

  // Watch-vs-bid split (eBay: Watchlist | Bids & offers): the watching
  // scope is tracking-only, so its empty state guides towards Watch and
  // the populated scope keeps a quiet link across to the bid ledger.
  if (scope === 'watching' && scopeItems.length === 0) {
    return (
      <EmptyState
        icon="eye-outline"
        title={t('auction.home.notWatchingTitle')}
        subtitle={t('auction.home.notWatchingBody')}
        ctaLabel={onBrowseLive ? t('auction.home.browseLive') : undefined}
        onCtaPress={onBrowseLive}
      />
    );
  }

  if (scopeItems.length === 0) {
    return (
      <View style={styles.compositionEmpty}>
        <Text style={styles.compositionEmptyText}>No auctions in this view</Text>
      </View>
    );
  }

  switch (scope) {
    case 'live':
      return (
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
            items={scopeItems}
            secondClock={secondClock}
            formatValueLockup={formatValueLockup}
            onPressItem={onPressItem}
            layout={layout}
          />
        </>
      );

    case 'upcoming':
      // Scheduled programme rows — no duplicate rail
      return (
        <View style={styles.compositionWrap}>
          <View style={styles.upcomingContainer}>
            {scopeItems.map((item) => (
              <UpcomingRow
                key={item.id}
                item={item}
                onPress={() => onPressItem(item.id)}
                formatValueLockup={formatValueLockup}
              />
            ))}
          </View>
        </View>
      );

    case 'results':
      // Results ledger — compact rows with outcome, price, bid count
      return (
        <View style={styles.compositionWrap}>
          <View style={styles.resultsContainer}>
            {scopeItems.map((item) => (
              <ResultRow
                key={item.id}
                item={item}
                onPress={() => onPressItem(item.id)}
                formatValueLockup={formatValueLockup}
              />
            ))}
          </View>
        </View>
      );

    case 'watching':
      // Compact continuity grid — no duplicate rail. The bids link at the
      // head of the section preserves the watch-vs-bid split: watching is
      // intent-free tracking, bids live in the bidder's own ledger.
      return (
        <View style={styles.compositionWrap}>
          {onViewBids && (
            <Pressable
              style={styles.bidsLinkRow}
              onPress={onViewBids}
              accessibilityRole="button"
              accessibilityLabel={t('auction.home.yourBidsOffers')}
            >
              <Text style={styles.bidsLinkText}>{t('auction.home.yourBidsOffers')}</Text>
              <AppIcon name="chevron-forward" size={IconSize.sm} color="textMuted" />
            </Pressable>
          )}
          <View style={styles.continuationGrid}>
            {scopeItems.map((item) => (
              <AuctionGridItem
                key={item.id}
                item={item}
                secondClock={secondClock}
                formatValueLockup={formatValueLockup}
                onPress={onPressItem}
                cardWidth={layout.gridCardWidth}
              />
            ))}
          </View>
        </View>
      );

    default:
      return null;
  }
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    contentContainer: {
      paddingBottom: Space.xxl + 24 },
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
    upcomingContainer: {
      gap: 0 },
    resultsContainer: {
      gap: 0 },
    continuationGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.sm,
      marginTop: Space.sm } });
}
