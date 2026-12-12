import React from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { SkeletonLoader } from '../SkeletonLoader';
import { Space, AspectRatio, Radius } from '../../theme/designTokens';
import { DISCOVERY_GRID_GAP, DISCOVERY_GRID_PADDING } from '../../presentation/unifiedDiscoveryStyles';

interface Props {
  numColumns?: number;
  itemCount?: number;
  horizontalPadding?: number;
  gap?: number;
  /** Inner width when rendered inside an already inset list. */
  availableWidth?: number;
}

/**
 * Natural masonry height-variation pattern (2026 Pinterest rhythm). The
 * values are offsets around a 175pt baseline, applied to the responsive
 * `baseHeight` so the skeleton matches the final render's masonry rhythm
 * across screen sizes instead of a uniform grid.
 */
const HEIGHT_PATTERN = [140, 190, 165, 210, 175, 200] as const;
const HEIGHT_PATTERN_BASELINE = 175;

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
  // Defaults mirror PinterestMasonryGrid's geometry — 8pt edge rail, 9pt
  // gutter — so the loading frame lands on the same silhouette.
  //
  // The gutter must be the SAME constant the real grid reads, not a
  // lookalike. It used to be `Space.xsSm` (6) against the grid's
  // `DISCOVERY_GRID_GAP` (9) while this comment claimed they matched: at a
  // 390pt viewport that is 1.5pt of column-width error per column plus a 2pt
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
  // 3:4 portrait skeleton heights derived from the column width so the
  // loading frame matches the final render. The HEIGHT_PATTERN offsets are
  // applied around a baseline so variation is natural and responsive.
  const baseHeight = Math.round(colWidth / AspectRatio.portrait);
  const heights = HEIGHT_PATTERN.map(
    (h) => baseHeight + (h - HEIGHT_PATTERN_BASELINE),
  );

  const columns: { height: number; index: number }[][] = Array.from({ length: numColumns }, () => []);
  const colHeights = Array.from({ length: numColumns }, () => 0);

  for (let i = 0; i < itemCount; i++) {
    const shortestCol = colHeights.indexOf(Math.min(...colHeights));
    columns[shortestCol].push({ height: heights[i % heights.length], index: i });
    // Media + 8pt gap + 14pt title line — the loaded card's real pitch. The
    // old +42 reserved 28pt of chrome the card never drew.
    colHeights[shortestCol] += heights[i % heights.length] + gap + 22;
  }

  return (
    <View style={styles.container} accessible accessibilityRole="progressbar" accessibilityLabel="Loading items" accessibilityState={{ busy: true }}>
      <View style={[styles.grid, { gap, paddingHorizontal: horizontalPadding }]}>
        {columns.map((columnItems, colIndex) => (
          <View key={colIndex} style={[styles.column, { width: colWidth, gap }]}>
            {columnItems.map(({ height, index }) => (
              <View key={index} style={styles.card}>
                <SkeletonLoader width="100%" height={height} borderRadius={Radius.xl} />
                {/* One title line, at the loaded tile's 14sp/20 line box and
                    the same 8pt gap under the media. The retired second bar
                    (10pt, below the 12pt type floor) reserved a price row that
                    actually rides the media scrim, so every loading card was
                    ~22pt taller than the card that replaced it. */}
                <SkeletonLoader width="72%" height={14} borderRadius={Radius.sm} style={{ marginTop: Space.sm }} />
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
