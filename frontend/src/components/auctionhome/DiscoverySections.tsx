import React, { memo, useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { HorizontalRail } from '../HorizontalRail';
import { CategoryRailTile, ResultRow } from '../auction';
import { AuctionGridItem } from './AuctionGridItem';
import type { AuctionScope, CategoryWorld } from '../../services/marketApi';
import type { AuctionHomeItem } from '../../utils/auctionHomeLogic';
import type { FormatValueLockup } from '../../hooks/auctionhome';

/**
 * Below-fold discovery zones as ordered row descriptors rather than a mapped
 * view tree. The home screen hoists these rows into the single vertical
 * FlashList that owns the page scroll, so discovery cards mount one render
 * window at a time instead of every card mounting with the section.
 *
 * Rows, not sections, are the unit: a section heading and its rows can then
 * be interleaved with the selected scope's rows while preserving page order.
 */
export interface DiscoveryCategoriesRow {
  kind: 'categories';
  key: string;
  worlds: CategoryWorld[];
  cardWidth: number;
}

export interface DiscoveryResultsHeadingRow {
  kind: 'results-heading';
  key: string;
}

export interface DiscoveryResultRow {
  kind: 'result';
  key: string;
  item: AuctionHomeItem;
}

export interface DiscoveryExploreHeadingRow {
  kind: 'explore-heading';
  key: string;
}

/** One horizontal row of at most two auction cards. Two cards per list row
 *  is what lets a two-column grid keep its exact card width and gutter while
 *  the vertical list virtualizes whole rows. */
export interface AuctionGridRowData {
  kind: 'grid';
  key: string;
  items: AuctionHomeItem[];
  cardWidth: number;
  /** Live-scope continuation cards keep the forced-live presentation. */
  liveScope?: boolean;
}

export type DiscoveryRow =
  | DiscoveryCategoriesRow
  | DiscoveryResultsHeadingRow
  | DiscoveryResultRow
  | DiscoveryExploreHeadingRow
  | AuctionGridRowData;

/**
 * Builds the discovery portion of the home feed in page order. Suppressed
 * entirely while browse filters are active, exactly as the old sections were:
 * neither rail nor feed may compete with filtered results.
 */
export function buildDiscoveryRows({
  isBrowsing,
  scope,
  categoryWorlds,
  categoryCardWidth,
  recentlyClosed,
  exploreFeedItems,
  gridCardWidth,
}: {
  isBrowsing: boolean;
  scope: AuctionScope;
  categoryWorlds: CategoryWorld[];
  categoryCardWidth: number;
  recentlyClosed: AuctionHomeItem[];
  exploreFeedItems: AuctionHomeItem[];
  gridCardWidth: number;
}): DiscoveryRow[] {
  if (isBrowsing) return [];

  const rows: DiscoveryRow[] = [];

  if (categoryWorlds.length > 0) {
    rows.push({
      kind: 'categories',
      key: 'discovery-categories',
      worlds: categoryWorlds,
      cardWidth: categoryCardWidth,
    });
  }

  // Results sit near the lower page and only when the results scope is not
  // already the page's composition.
  if (recentlyClosed.length > 0 && scope !== 'results') {
    rows.push({ kind: 'results-heading', key: 'discovery-results-heading' });
    for (const item of recentlyClosed) {
      rows.push({ kind: 'result', key: `discovery-result-${item.id}`, item });
    }
  }

  if (exploreFeedItems.length > 0) {
    rows.push({ kind: 'explore-heading', key: 'discovery-explore-heading' });
    for (let index = 0; index < exploreFeedItems.length; index += 2) {
      const items = exploreFeedItems.slice(index, index + 2);
      rows.push({
        kind: 'grid',
        key: `discovery-explore-${items[0].id}`,
        items,
        cardWidth: gridCardWidth,
      });
    }
  }

  return rows;
}

/** Renders one row of auction cards. The map is bounded to two items; the
 *  vertical list, not this component, decides which rows are mounted. */
export const AuctionGridRow = memo(function AuctionGridRow({
  row,
  secondClock,
  formatValueLockup,
  onPressItem,
  onToggleWatch,
  watchBusyId,
}: {
  row: AuctionGridRowData;
  secondClock: number;
  formatValueLockup: FormatValueLockup;
  onPressItem: (auctionId: string) => void;
  onToggleWatch?: (auctionId: string, nextWatched: boolean) => void;
  watchBusyId?: string | null;
}) {
  return (
    <View style={gridRowStyles.row}>
      {row.items.map((item) => (
        <AuctionGridItem
          key={item.id}
          item={item}
          secondClock={secondClock}
          formatValueLockup={formatValueLockup}
          onPress={onPressItem}
          onToggleWatch={onToggleWatch}
          watchBusy={watchBusyId === item.id}
          cardWidth={row.cardWidth}
          liveScope={row.liveScope}
        />
      ))}
    </View>
  );
});

/** One discovery row. Kept outside the list's renderItem so the row geometry
 *  and copy stay owned by the discovery surface. */
export const DiscoveryRowView = memo(function DiscoveryRowView({
  row,
  onCategoryPress,
  onPressItem,
  secondClock,
  formatValueLockup,
  onToggleWatch,
  watchBusyId,
}: {
  row: DiscoveryRow;
  onCategoryPress: (categoryKey: string) => void;
  onPressItem: (auctionId: string) => void;
  secondClock: number;
  formatValueLockup: FormatValueLockup;
  onToggleWatch?: (auctionId: string, nextWatched: boolean) => void;
  watchBusyId?: string | null;
}) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  switch (row.kind) {
    case 'categories':
      return (
        <View style={styles.zoneWrap}>
          <Text style={styles.sectionTitle}>Categories</Text>
          <HorizontalRail contentContainerStyle={styles.categoryRailContent}>
            {row.worlds.map((world) => (
              <CategoryRailTile
                key={world.categoryKey}
                world={world}
                cardWidth={row.cardWidth}
                onPress={() => onCategoryPress(world.categoryKey)}
              />
            ))}
          </HorizontalRail>
        </View>
      );

    case 'results-heading':
      return (
        <View style={styles.zoneWrap}>
          <Text style={styles.sectionTitle}>Results</Text>
        </View>
      );

    case 'result':
      return (
        <View style={styles.resultRowInset}>
          <ResultRow
            item={row.item}
            secondClock={secondClock}
            onPress={() => onPressItem(row.item.id)}
            formatValueLockup={formatValueLockup}
          />
        </View>
      );

    case 'explore-heading':
      return (
        <View style={styles.zoneWrap}>
          <Text style={styles.sectionTitle}>More to explore</Text>
        </View>
      );

    case 'grid':
      return (
        <AuctionGridRow
          row={row}
          secondClock={secondClock}
          formatValueLockup={formatValueLockup}
          onPressItem={onPressItem}
          onToggleWatch={onToggleWatch}
          watchBusyId={watchBusyId}
        />
      );
  }
});

/**
 * Standalone discovery surface retained for the auctionhome barrel. The home
 * screen no longer renders this section directly: it builds the same rows via
 * `buildDiscoveryRows` and lets its single FlashList own their mounting.
 */
export function DiscoverySections({
  categoryWorlds,
  categoryCardWidth,
  onCategoryPress,
  recentlyClosed,
  exploreFeedItems,
  secondClock,
  gridCardWidth,
  formatValueLockup,
  onPressItem,
  isBrowsing,
  scope }: {
  categoryWorlds: CategoryWorld[];
  categoryCardWidth: number;
  onCategoryPress: (categoryKey: string) => void;
  recentlyClosed: AuctionHomeItem[];
  exploreFeedItems: AuctionHomeItem[];
  secondClock: number;
  gridCardWidth: number;
  formatValueLockup: FormatValueLockup;
  onPressItem: (auctionId: string) => void;
  isBrowsing: boolean;
  scope: AuctionScope;
}) {
  const rows = useMemo(
    () => buildDiscoveryRows({
      isBrowsing,
      scope,
      categoryWorlds,
      categoryCardWidth,
      recentlyClosed,
      exploreFeedItems,
      gridCardWidth,
    }),
    [isBrowsing, scope, categoryWorlds, categoryCardWidth, recentlyClosed, exploreFeedItems, gridCardWidth],
  );

  return (
    <>
      {rows.map((row) => (
        <DiscoveryRowView
          key={row.key}
          row={row}
          onCategoryPress={onCategoryPress}
          onPressItem={onPressItem}
          secondClock={secondClock}
          formatValueLockup={formatValueLockup}
        />
      ))}
    </>
  );
}

const gridRowStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    marginTop: Space.sm },
});

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    zoneWrap: {
      paddingHorizontal: Space.md,
      marginTop: Space.xl },
    sectionTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      marginBottom: Space.md },
    categoryRailContent: {
      gap: Space.sm },
    resultRowInset: {
      paddingHorizontal: Space.md } });
}
