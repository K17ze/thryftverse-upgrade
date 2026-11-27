/**
 * MediaGrid — the populated content branch of the MediaBrowser sheet:
 * the limited-access banner (when applicable) above the FlashList grid.
 *
 * Extracted from MediaBrowserSheet — pure extraction, no behavior change. The
 * one exception is the footer: the grid used to render a spinner of its own and
 * nothing at all when a page failed, which let a failed page look like the end
 * of the user's library. It now renders the shared pagination row, whose states
 * and words are decided by the sheet.
 */
import React from 'react';
import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { GRID_COLUMNS, type GridItem } from './mediaBrowserTypes';
import { LimitedAccessBanner } from './MediaBrowserChrome';
import type { MediaBrowserStyles } from './mediaBrowserStyles';
import { ListPrefetch } from '../../../constants/listPrefetch';
import {
  ListPaginationFooter,
  type ListPaginationFooterLabels,
  type ListPaginationFooterState } from '../../../components/ListPaginationFooter';

interface MediaGridProps {
  /** Whether the library grant is limited (iOS 14+ / Android 14+). */
  isLimited: boolean;
  onManageLimitedAccess: () => void;
  gridData: GridItem[];
  renderItem: ListRenderItem<GridItem>;
  /** Omitted when the next page already failed — scrolling must not re-fire it. */
  onEndReached: (() => void) | undefined;
  /** Null when the window is idle: nothing is on its way and nothing failed. */
  paginationState: ListPaginationFooterState | null;
  paginationLabels: ListPaginationFooterLabels;
  onRetryPage: () => void;
  colors: ThemeColors;
  styles: MediaBrowserStyles;
}

export function MediaGrid({
  isLimited,
  onManageLimitedAccess,
  gridData,
  renderItem,
  onEndReached,
  paginationState,
  paginationLabels,
  onRetryPage,
  colors,
  styles }: MediaGridProps) {
  return (
    <>
      {/* Limited-access banner (iOS 14+ / Android 14+) */}
      {isLimited && (
        <LimitedAccessBanner onPress={onManageLimitedAccess} colors={colors} styles={styles} />
      )}

      {/* Media grid via FlashList */}
      <FlashList
        data={gridData}
        keyExtractor={(item) => (typeof item === 'string' ? item : item.id)}
        renderItem={renderItem}
        numColumns={GRID_COLUMNS}
        contentContainerStyle={styles.gridContent}
        onEndReached={paginationState === 'error' ? undefined : onEndReached}
        onEndReachedThreshold={ListPrefetch.feed}
        ListFooterComponent={paginationState ? (
          <ListPaginationFooter
            state={paginationState}
            labels={paginationLabels}
            onRetry={onRetryPage}
          />
        ) : null}
      />
    </>
  );
}
