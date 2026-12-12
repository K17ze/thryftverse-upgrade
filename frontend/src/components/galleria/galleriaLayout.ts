import { FeedLayout, Space } from '../../theme/designTokens';
import type { GalleriaFeaturedAsset } from '../../services/galleriaApi';

// ── Layout constants ──
// Collection rail card dimensions — intentional design constants:
// 200pt width balances cover-image legibility with ~3 cards visible per viewport;
// 260pt height gives the cover image room to breathe while keeping curator meta compact.
export const COLLECTION_CARD_WIDTH = 200;
export const COLLECTION_CARD_HEIGHT = 260;
export const MASONRY_GAP = Space.sm;
export const MASONRY_COLUMN_COUNT = 2;
export const MASONRY_PADDING = Space.md;

// Skeleton height variation communicates loading without inventing media geometry.
export const SKELETON_ASPECT_RATIOS = [1.25, 1.0, 1.32, 0.92] as const;

/**
 * Masonry column width — product-identity geometry. Single source of truth
 * shared by the featured-asset card, the masonry skeleton and both collection
 * walls. The column *count* is the documented editorial decision above (two
 * wide columns for curated art); the width *formula* is not repeated here — it
 * delegates to `FeedLayout.tileWidth`, the app's one published tile-width
 * authority, so this surface and every other grid compute the same gutters.
 */
export function getMasonryColumnWidth(screenWidth: number): number {
  return FeedLayout.tileWidth(screenWidth, MASONRY_COLUMN_COUNT, MASONRY_PADDING);
}

// ---------------------------------------------------------------------------
// Masonry layout — true Pinterest-style column assignment by shortest height
// ---------------------------------------------------------------------------
// The meta block under each tile is an estimate on purpose: it only feeds the
// shortest-column decision while the wall is loading. It is keyed by row count
// so the estimate always describes the rows the caller actually draws.
const META_HEIGHT_ESTIMATE: Record<2 | 3, number> = {
  2: 52, // title (2 lines) + valuation
  3: 72 // collection + title (2 lines) + valuation
};

export function buildMasonryColumns(
  items: GalleriaFeaturedAsset[],
  colWidth: number,
  metaRows: 2 | 3 = 3,
): GalleriaFeaturedAsset[][] {
  const cols: GalleriaFeaturedAsset[][] = Array.from({ length: MASONRY_COLUMN_COUNT }, () => []);
  const heights = Array.from({ length: MASONRY_COLUMN_COUNT }, () => 0);

  items.forEach((item) => {
    const imgHeight = Math.round(colWidth * item.aspectRatio);
    const metaHeight = META_HEIGHT_ESTIMATE[metaRows];
    const itemHeight = imgHeight + metaHeight + MASONRY_GAP;

    let shortestCol = 0;
    let shortestHeight = heights[0];
    for (let c = 1; c < MASONRY_COLUMN_COUNT; c++) {
      if (heights[c] < shortestHeight) {
        shortestCol = c;
        shortestHeight = heights[c];
      }
    }
    cols[shortestCol].push(item);
    heights[shortestCol] += itemHeight;
  });

  return cols;
}
