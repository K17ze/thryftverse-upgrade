import { FeedLayout } from '../theme/designTokens';

export interface CategoryGridLayout {
  columns: number;
  gap: number;
  edge: number;
  tileWidthAt(index: number): number;
}

/**
 * Resolve the category index cells from the same feed geometry used by listing
 * grids. Distribute whole-point rounding across leading columns so the final
 * column reaches the page keyline at odd phone widths.
 */
export function categoryGridLayout(windowWidth: number): CategoryGridLayout {
  const columns = FeedLayout.columnsFor(windowWidth);
  const gap = FeedLayout.gridGap;
  const edge = FeedLayout.gridEdgeMargin;
  const baseWidth = FeedLayout.tileWidth(windowWidth, columns, edge);
  const remainder = Math.max(
    0,
    Math.floor(windowWidth - (baseWidth * columns + gap * (columns - 1) + edge * 2)),
  );

  return {
    columns,
    gap,
    edge,
    tileWidthAt: (index) => baseWidth + (index % columns < remainder ? 1 : 0),
  };
}
