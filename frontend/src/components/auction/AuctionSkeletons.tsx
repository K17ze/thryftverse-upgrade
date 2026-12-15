import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius, AspectRatio, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { SkeletonGeometry } from '../../theme/skeletonGeometry';
import { useAuctionHomeLayout } from '../../hooks/auctionhome/useAuctionHomeLayout';
import {
  GRID_CARD_BODY_RESERVE,
  RUNWAY_CARD_BODY_RESERVE,
  SUPPORTING_TILE_BODY_RESERVE,
  featuredImageHeight,
  supportingTileImageHeight,
} from './auctionCardGeometry';

// Static placeholders by design (same choice as CoOwnSkeletons and
// ProductDetailSkeleton): geometry-matched `surfaceAlt` blocks, shimmer
// opt-in per surface — the shared sweep grammar lives in
// flagship/skeleton/shimmerSweep.tsx (UX-polish audit P1-2).
export function AuctionSkeletons() {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  /* Reserved from the same owner the live compositions read, not re-derived here.
   * This file used to compute its own `(window − Space.xl − Space.sm)/2` while
   * claiming in a comment to mirror `AuctionGridCard`, and the card's own fallback
   * was `(window − Space.lg)/2` — three private gutter models for one grid, so the
   * boxes the person sees while loading were a different width from the cards that
   * replaced them. `useAuctionHomeLayout` is now the single source for the
   * columns, the tile width and the featured/supporting split. */
  const layout = useAuctionHomeLayout();
  const featuredWidth = layout.featuredWidth;
  const supportingWidth = layout.supportingColumnWidth;
  const gridCardWidth = layout.gridCardWidth;

  /* Heights come from the same geometry owner the live composition draws with
   * (`auctionCardGeometry`), so load → final is a content swap, not a resize.
   * The previous reservation modelled one generic text block for every card:
   * the runway card's real body (brand + priceHero value + title + meta) is
   * several times taller, and the skeleton had no shape at all for the
   * narrow-viewport composition (full-width featured + supporting grid row). */
  const featuredHeight = featuredImageHeight(layout) + RUNWAY_CARD_BODY_RESERVE;
  const supportingTileHeight =
    supportingTileImageHeight(supportingWidth) + SUPPORTING_TILE_BODY_RESERVE;
  const gridCardHeight = gridCardWidth / AspectRatio.portrait + GRID_CARD_BODY_RESERVE;

  return (
    <View style={styles.container}>
      {/* Header skeleton — paired with AuctionMarketHeader: its Control.row
          band and its screenTitle/glyph rungs. */}
      <View style={styles.headerRow}>
        <View style={styles.skeletonTitle} />
        <View style={styles.skeletonHeaderActions} />
      </View>

      {/* Attention strip — paired with AuctionAttentionStrip: a Control.row
          band padded by its published smPlus padding on both sides. */}
      <View style={styles.attentionStrip} />

      {/* Segment rail skeleton — the live rail grows through symmetric
          padding around a text baseline; this mirrors that construction. */}
      <View style={styles.segmentRail}>
        <View style={styles.segmentSkeleton} />
        <View style={styles.segmentSkeleton} />
        <View style={styles.segmentSkeleton} />
      </View>

      {/* Composition skeleton — the same arrangement LiveComposition draws for
          the viewport it was handed: the wide asymmetric row (featured +
          stacked supporting tiles), or the narrow variant (full-width
          featured + a supporting row of grid cards). */}
      {layout.isSmallWidth ? (
        <>
          <View
            testID="auction-skeleton-featured"
            style={[styles.featuredSkeleton, { width: layout.fullWidth, height: featuredHeight }]}
          />
          <View style={styles.continuationRow}>
            <View testID="auction-skeleton-grid" style={[styles.gridSkeleton, { width: gridCardWidth, height: gridCardHeight }]} />
            <View testID="auction-skeleton-grid" style={[styles.gridSkeleton, { width: gridCardWidth, height: gridCardHeight }]} />
          </View>
        </>
      ) : (
        <View style={styles.compositionRow}>
          <View
            testID="auction-skeleton-featured"
            style={[styles.featuredSkeleton, { width: featuredWidth, height: featuredHeight }]}
          />
          <View style={[styles.supportingColumn, { width: supportingWidth }]}>
            <View
              testID="auction-skeleton-supporting"
              style={[styles.supportingSkeleton, { height: supportingTileHeight }]}
            />
            <View
              testID="auction-skeleton-supporting"
              style={[styles.supportingSkeleton, { height: supportingTileHeight }]}
            />
          </View>
        </View>
      )}

      {/* Continuation hint — grid cards carry the same body reservation as
          the real cards they stand in for. */}
      <View style={styles.continuationRow}>
        <View testID="auction-skeleton-grid" style={[styles.gridSkeleton, { width: gridCardWidth, height: gridCardHeight }]} />
        <View testID="auction-skeleton-grid" style={[styles.gridSkeleton, { width: gridCardWidth, height: gridCardHeight }]} />
      </View>
    </View>
  );
}

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => {
  const SKELETON_BG = colors.surfaceAlt;
  return StyleSheet.create({
  container: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    gap: Space.md,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Space.xs,
  },
  skeletonTitle: {
    // A leading line, not 120px of it: the header's remaining width belongs to its actions.
    width: SkeletonGeometry.width.long,
    height: TypographyV2.screenTitle.lineHeight,
    borderRadius: Radius.sm,
    backgroundColor: SKELETON_BG,
  },
  skeletonHeaderActions: {
    // The band the header's action targets occupy: each one is a Control.hit target, so the
    // placeholder reserves three of them rather than typing 140.
    width: Control.hit * 3,
    height: Control.hit,
    borderRadius: Radius.sm,
    backgroundColor: SKELETON_BG,
  },
  attentionStrip: {
    // The live strip: a Control.row band with its published smPlus padding
    // above and below (AuctionAttentionStrip pairs with it at load).
    minHeight: Control.row + Space.mdLg,
    borderRadius: Radius.md,
    backgroundColor: SKELETON_BG,
  },
  segmentRail: {
    flexDirection: 'row',
    gap: Space.md,
    paddingVertical: Space.sm,
  },
  segmentSkeleton: {
    // A segment in the rail: the rail's width is a fact about the device, a segment's share of it is not.
    width: SkeletonGeometry.width.minimal,
    // Mirrors the live rail's construction (label baseline + symmetric
    // padding), which its own file describes the same way.
    height: TypographyV2.body.lineHeight + Space.xl,
    borderRadius: Radius.sm,
    backgroundColor: SKELETON_BG,
  },
  compositionRow: {
    flexDirection: 'row',
    gap: Space.sm,
  },
  featuredSkeleton: {
    borderRadius: Radius.lg,
    backgroundColor: SKELETON_BG,
  },
  supportingColumn: {
    gap: Space.sm,
  },
  supportingSkeleton: {
    borderRadius: Radius.md,
    backgroundColor: SKELETON_BG,
  },
  continuationRow: {
    flexDirection: 'row',
    gap: Space.sm,
  },
  gridSkeleton: {
    borderRadius: Radius.md,
    backgroundColor: SKELETON_BG,
  },
});
};
