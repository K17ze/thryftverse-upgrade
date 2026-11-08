import React from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius, AspectRatio, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

// Static placeholders by design (same choice as CoOwnSkeletons and
// ProductDetailSkeleton): geometry-matched `surfaceAlt` blocks, shimmer
// opt-in per surface — the shared sweep grammar lives in
// flagship/skeleton/shimmerSweep.tsx (UX-polish audit P1-2).
export function AuctionSkeletons() {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { width } = useWindowDimensions();
  const contentWidth = width - Space.xl;
  const featuredWidth = contentWidth * 0.62;
  const supportingWidth = contentWidth - featuredWidth - Space.sm;

  // Reserved geometry derived the way the live cards compute it
  // (VNT-039 pairing, wave-34 item 11): AuctionGridCard takes card width
  // `w = (viewport − xl − sm)/2` and draws its media at `w / portrait`;
  // the continuation hint must reserve the same derived boxes, not a fixed
  // 200pt guess (83pt short on a 390pt phone — every row grew on load).
  // The text block mirrors the card's title/meta line roles. A few points
  // of the card's chrome (its progress bar) are not modelled here; the
  // reservation is honest about that rather than pretending to the digit.
  const gridCardWidth = (contentWidth - Space.sm) / 2;
  const cardTextBlock =
    TypographyV2.body.lineHeight + TypographyV2.meta.lineHeight + Space.xs;
  const gridCardHeight = gridCardWidth / AspectRatio.portrait + cardTextBlock;
  const featuredHeight = featuredWidth / AspectRatio.portrait + cardTextBlock;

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

      {/* Asymmetric composition — featured + 2 stacked supporting */}
      <View style={styles.compositionRow}>
        <View style={[styles.featuredSkeleton, { width: featuredWidth, height: featuredHeight }]} />
        <View style={[styles.supportingColumn, { width: supportingWidth }]}>
          <View style={styles.supportingSkeleton} />
          <View style={styles.supportingSkeleton} />
        </View>
      </View>

      {/* Continuation hint */}
      <View style={styles.continuationRow}>
        <View style={[styles.gridSkeleton, { width: gridCardWidth, height: gridCardHeight }]} />
        <View style={[styles.gridSkeleton, { width: gridCardWidth, height: gridCardHeight }]} />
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
    width: 120,
    height: TypographyV2.screenTitle.lineHeight,
    borderRadius: Radius.sm,
    backgroundColor: SKELETON_BG,
  },
  skeletonHeaderActions: {
    width: 140,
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
    width: 80,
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
    flex: 1,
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
