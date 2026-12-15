import React from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { SkeletonLoader } from '../SkeletonLoader';
import { Space, AspectRatio, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { DISCOVERY_GRID_GAP, DISCOVERY_GRID_PADDING } from '../../presentation/unifiedDiscoveryStyles';

/**
 * The loaded card's below-media chrome, stated once so the skeleton reserves
 * the exact pitch the card renders. `ProductDiscoveryTile` draws the info
 * block under its media as top padding (`Space.xsSm`) plus a one-line
 * meta-size title (`TypographyV2.meta.lineHeight`) — nothing else for a
 * dimension-less card (the price rides the media scrim, the retired second
 * bar reserved a row that no longer exists). Design.md: "Skeleton matches
 * exact final geometry; no layout shift."
 */
export const FEED_CARD_CHROME_HEIGHT = Space.xsSm + TypographyV2.meta.lineHeight;

/**
 * The feed's reservation grammar — the media ratios served units actually
 * render, as width ÷ height. The skeleton reserves `colWidth ÷ ratio`, the
 * same formula the final card uses for its media height, so a reserved cell
 * and its loaded counterpart share one geometry at every column width.
 *
 * Why a ratio ladder and not a height pattern. The previous skeleton offset
 * absolute-point heights (±35pt) around a fixed 175 baseline: the variation
 * did not scale with the column width, and the heights it produced matched no
 * ratio the feed serves — so most loading cells settled to a different height
 * when content landed (Design.md: "Skeleton matches exact final geometry";
 * "skeleton/placeholder parity (same aspect ratio)"). Pinterest's packaged
 * grid placeholder reserves the cell's own geometry
 * (`GridPlaceholderLoadingLayout` + `grid_placeholder_loading_gradient.xml`,
 * REA 14.43.0), and this app's home-feed skeleton already reserves it
 * proportionally (`HomeFeedHeader`: `gridTileWidth * ratio`). This brings the
 * shared masonry skeleton into the same contract.
 *
 * Weighted toward `AspectRatio.portrait`, the 3:4 listing fallback the feed
 * serves when a row carries no server dimensions — the dominant served
 * geometry, and an exact match for the cell that loads into it — with the
 * marketplace 4:5 product ratio as the natural masonry variation. No
 * story-height (9:16) cell: posters are a Discover-only chapter and this
 * skeleton is shared with the browse / category / galleria listing grids,
 * which never serve one.
 */
const SKELETON_RESERVATION_RATIOS = [
  AspectRatio.portrait,    // 3:4 — listing fallback (dominant served geometry)
  AspectRatio.marketplace, // 4:5 — marketplace product media
  AspectRatio.portrait,    // 3:4
  AspectRatio.marketplace, // 4:5
  AspectRatio.portrait,    // 3:4
  AspectRatio.portrait,    // 3:4
] as const;

interface Props {
  numColumns?: number;
  itemCount?: number;
  horizontalPadding?: number;
  gap?: number;
  /** Inner width when rendered inside an already inset list. */
  availableWidth?: number;
}

/**
 * Reserve the media grid while items load. Screen-owned category controls
 * stay in place; the skeleton does not invent a second header or an editorial
 * hero before the response establishes which content is available.
 *
 * Dimensions are read via `useWindowDimensions` (not module-level
 * `Dimensions.get('window')`) so the skeleton responds to rotation and
 * adaptive layout changes instead of being frozen at mount. Shimmer is
 * provided by the `SkeletonLoader` primitive, which delegates to the shared
 * directional sweep (`flagship/skeleton/shimmerSweep.tsx`, P1-2) and honours
 * `useReducedMotion` internally.
 */
export function MasonrySkeleton({
  numColumns = 2,
  itemCount = 6,
  // Defaults mirror PinterestMasonryGrid's geometry — the 16pt edge rail
  // (`DISCOVERY_GRID_PADDING`) and the 8pt gutter (`DISCOVERY_GRID_GAP`) — so
  // the loading frame lands on the same silhouette as the populated grid.
  //
  // The gutter must be the SAME constant the real grid reads, not a
  // lookalike. It used to be `Space.xsSm` (6) against the grid's
  // `DISCOVERY_GRID_GAP` (8) while this comment claimed they matched: at a
  // 390pt viewport that is 1pt of column-width error per column plus a 2pt
  // height delta, so every discovery load visibly settled when the response
  // replaced the skeleton. Reading the grid's own constant removes the whole
  // class of drift, not just this instance.
  horizontalPadding = DISCOVERY_GRID_PADDING,
  gap = DISCOVERY_GRID_GAP,
  availableWidth,
}: Props) {
  const { width: screenWidth } = useWindowDimensions();
  const colWidth =
    ((availableWidth ?? screenWidth) - horizontalPadding * 2 - gap * (numColumns - 1)) / numColumns;
  // Media heights are reserved as `colWidth ÷ ratio` — the same formula the
  // final card renders — across the feed's reservation grammar, so the loading
  // frame lands on the card's geometry at any column width instead of a
  // fixed-baseline height pattern that matched no served ratio.
  const heights = SKELETON_RESERVATION_RATIOS.map((ratio) => Math.round(colWidth / ratio));

  const columns: { height: number; index: number }[][] = Array.from({ length: numColumns }, () => []);
  const colHeights = Array.from({ length: numColumns }, () => 0);

  for (let i = 0; i < itemCount; i++) {
    const shortestCol = colHeights.indexOf(Math.min(...colHeights));
    columns[shortestCol].push({ height: heights[i % heights.length], index: i });
    // Media + the grid gutter + the card's real below-media chrome — the loaded
    // card's exact pitch, so resolving content never shifts the row.
    colHeights[shortestCol] += heights[i % heights.length] + gap + FEED_CARD_CHROME_HEIGHT;
  }

  return (
    <View style={styles.container} accessible accessibilityRole="progressbar" accessibilityLabel="Loading items" accessibilityState={{ busy: true }}>
      <View style={[styles.grid, { gap, paddingHorizontal: horizontalPadding }]}>
        {columns.map((columnItems, colIndex) => (
          <View key={colIndex} style={[styles.column, { width: colWidth, gap }]}>
            {columnItems.map(({ height, index }) => (
              <View key={index} style={styles.card}>
                <SkeletonLoader width="100%" height={height} borderRadius={Radius.xl} />
                {/* One title line at the loaded tile's real chrome: the info
                    block's top padding (`Space.xsSm`) under the media, then the
                    meta-size title's line box — together exactly
                    `FEED_CARD_CHROME_HEIGHT`, the pitch `ProductDiscoveryTile`
                    reserves. The retired second bar (10pt, below the 12pt type
                    floor) reserved a price row that actually rides the media
                    scrim, so every loading card was ~22pt taller than the card
                    that replaced it. */}
                <SkeletonLoader
                  width="72%"
                  height={TypographyV2.meta.lineHeight}
                  borderRadius={Radius.sm}
                  style={{ marginTop: Space.xsSm }}
                />
              </View>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  grid: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  column: {
    flexDirection: 'column',
  },
  card: {
    // No margin: the column's `gap` is the one inter-tile rhythm. A card
    // margin here plus the gap stacked 16pt between skeleton tiles while the
    // populated grid separates them by 8.
  },
});
