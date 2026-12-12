import { useWindowDimensions } from 'react-native';
import { FeedLayout, Space } from '../../theme/designTokens';

export interface AuctionHomeLayout {
  width: number;
  fullWidth: number;
  /** Columns the published ladder resolves for this window. The compositions pass
   *  it straight to their lists so density is one decision made once. */
  gridColumns: number;
  gridCardWidth: number;
  categoryColumns: number;
  categoryCardWidth: number;
  /** Below the smallest width the ladder's first rung is designed for. */
  isSmallWidth: boolean;
  featuredWidth: number;
  supportingColumnWidth: number;
}

/**
 * Width-derived layout metrics for the auction home compositions.
 * Single source for the grid/featured/category card geometry so every
 * composition computes the same widths from the same viewport.
 *
 * Columns and tile width come from the published grid owner (FeedLayout). They
 * used to be literals here with two different private gutter models — `(width -
 * Space.lg) / 2` for one grid and `(width - Space.md) / 3` for another on the same
 * screen — so two grids at the same window measured their tiles by different rules,
 * and a wide window still got two cards because the count was written as a 2. The
 * compositions now read both values from here instead of restating them.
 */
export function useAuctionHomeLayout(): AuctionHomeLayout {
  const { width } = useWindowDimensions();
  const gridColumns = FeedLayout.columnsFor(width);
  // Category tiles are utility chrome rather than media, so they stay one rung
  // denser than the product grid at the same window — but from the same ladder and
  // the same gutter model, not a private divisor.
  const categoryColumns = Math.min(gridColumns + 1, 5);
  return {
    width,
    fullWidth: width - Space.xl,
    gridColumns,
    gridCardWidth: FeedLayout.tileWidth(width, gridColumns),
    categoryColumns,
    categoryCardWidth: FeedLayout.tileWidth(width, categoryColumns),
    isSmallWidth: width < 360,
    featuredWidth: width < 360 ? width - Space.xl : (width - Space.xl) * 0.62,
    supportingColumnWidth: width < 360
      ? 0
      : (width - Space.xl) - (width - Space.xl) * 0.62 - Space.sm,
  };
}
