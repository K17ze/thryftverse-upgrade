import React from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { SkeletonLoader } from '../SkeletonLoader';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius, Control, AvatarSize, AspectRatio, FeedLayout } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

/**
 * LookDetailSkeleton — zero-layout-shift loading skeleton for LookDetailScreen.
 * Mirrors the canonical 1-surface FlashList layout:
 *   1. Full-bleed 4:5 hero container
 *   2. Expandable caption + creator row with follow affordance
 *   3. Social actions row (Like, Comment, Save, Share)
 *   4. Labeled soft seam ("More looks you might like")
 *   5. Explore grid at the resolved column count, with the same aspect stagger
 */
/** The explore grid staggers through lookTemplates' HEIGHT_RHYTHM. Those ratios are
 *  not exported, so the skeleton restates them from the same published aspect tokens
 *  rather than inventing numbers: it used 1.25 and 1.33 as hand-tuned stand-ins for
 *  4:5 and 3:4, which is how a loading grid ends up looking almost-but-not-quite like
 *  the real one. Aspect here is width/height, divided into the tile edge exactly as
 *  the live grid derives its tile height. */
const EXPLORE_ASPECT_CYCLE: number[] = [
  AspectRatio.portrait,    // 3:4 — tall
  AspectRatio.marketplace, // 4:5 — standard
  AspectRatio.square,      // 1:1 — compact
];

export function LookDetailSkeleton() {
  const { colors } = useAppTheme();
  const { width: SCREEN_W } = useWindowDimensions();

  const heroHeight = Math.round(SCREEN_W / AspectRatio.marketplace);
  /* Measured exactly as LookDetailScreen measures the explore grid it is standing in
     for: same column count from the published ladder, same tile edge, same gap. It
     previously drew three columns at a private width while the screen renders two on
     any phone, so the loading layout reflowed into the real one just as the reader
     started looking at it — and §14 asks the skeleton to resemble the final layout. */
  const exploreColumns = FeedLayout.columnsFor(SCREEN_W);
  const exploreGap = Space.xs;
  const colWidth = FeedLayout.tileWidth(SCREEN_W, exploreColumns);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* 1. Hero — matches heroWrap: SCREEN_W x (SCREEN_W / AspectRatio.marketplace) */}
      <SkeletonLoader width={SCREEN_W} height={heroHeight} borderRadius={Radius.none} />

      {/* 2. Info section — matches infoSection padding and gap */}
      <View style={styles.infoSection}>
        {/* Caption lines */}
        <SkeletonLoader width="92%" height={TypographyV2.body.size} borderRadius={Radius.sm} />
        <SkeletonLoader width="65%" height={TypographyV2.body.size} borderRadius={Radius.sm} />

        {/* Creator row */}
        <View style={styles.creatorRow}>
          <SkeletonLoader
            width={Space.xlXxl}
            height={Space.xlXxl}
            borderRadius={Radius.xxl}
          />
          <View style={styles.creatorInfo}>
            <SkeletonLoader width={120} height={TypographyV2.bodyStrong.size} borderRadius={Radius.sm} />
            <SkeletonLoader width={80} height={TypographyV2.meta.size} borderRadius={Radius.sm} />
          </View>
          <View style={{ flex: 1 }} />
          <SkeletonLoader width={76} height={28} borderRadius={Radius.full} />
        </View>
      </View>

      {/* 3. Social actions row — matches LookSocialActions layout */}
      <View style={styles.socialRow}>
        <SkeletonLoader width={48} height={20} borderRadius={Radius.sm} />
        <SkeletonLoader width={48} height={20} borderRadius={Radius.sm} />
        <SkeletonLoader width={48} height={20} borderRadius={Radius.sm} />
        <View style={{ flex: 1 }} />
        <SkeletonLoader width={32} height={20} borderRadius={Radius.sm} />
      </View>

      {/* 4. Labeled soft seam (detail → explore transition) */}
      <View style={styles.exploreSeam}>
        <View style={[styles.exploreSeamDivider, { backgroundColor: colors.borderSubtle }]} />
        <SkeletonLoader width={160} height={TypographyV2.meta.size} borderRadius={Radius.sm} />
      </View>

      {/* 5. Explore grid skeleton — one column per resolved column, carrying the same
          aspect-ratio cycle the real grid cycles through, rotated per column so the
          seam between columns is not a straight line. */}
      <View style={styles.exploreGrid}>
        {Array.from({ length: exploreColumns }).map((_, column) => (
          <View key={column} style={[styles.exploreCol, { width: colWidth, gap: exploreGap }]}>
            {EXPLORE_ASPECT_CYCLE.map((ratio, row) => {
              const aspect = EXPLORE_ASPECT_CYCLE[(row + column) % EXPLORE_ASPECT_CYCLE.length];
              return (
                <SkeletonLoader
                  key={`${column}-${row}`}
                  width={colWidth}
                  height={Math.round(colWidth / aspect)}
                  borderRadius={Radius.md}
                />
              );
            })}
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
  infoSection: {
    paddingHorizontal: Space.md,
    paddingTop: Space.lg,
    gap: Space.sm,
  },
  creatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginTop: Space.xxs,
  },
  creatorInfo: {
    gap: Space.xxs,
  },
  socialRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.md,
    marginTop: Space.md,
    gap: Space.md,
  },
  exploreSeam: {
    paddingHorizontal: Space.md,
    paddingTop: Space.xl,
    paddingBottom: Space.sm,
    gap: Space.sm,
  },
  exploreSeamDivider: {
    height: 1,
  },
  exploreGrid: {
    flexDirection: 'row',
    paddingHorizontal: Space.md,
    gap: Space.xs,
    paddingTop: Space.xs,
    paddingBottom: Space.xxl,
  },
  exploreCol: {
    flex: 1,
  },
});
