import React from 'react';
import { View, StyleSheet, StatusBar } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { ButtonGeometry, Control, ProfileLayout, Radius, Space, Stroke, ZIndex } from '../../theme/designTokens'
import { SkeletonLoader } from '../SkeletonLoader';

// Mirrors the real shop mosaic: 3 columns, square tiles, 2pt gutters,
// edge-to-edge (Depop grid_spacing / item_grid_square_product grammar).
const SHOP_COLS = 3;
const GRID_GAP = Space.sm;
const CARD_ASPECT = 1;
const LOOK_COLS = 2;
const LOOK_GAP = Space.sm;

type SkeletonDestination = 'Listings' | 'Looks' | 'About' | 'Reviews';

interface ProfileSkeletonProps {
  coverHeight?: number;
  avatarSize?: number;
  screenWidth?: number;
  destination?: SkeletonDestination;
}

/**
 * Loading skeleton that mirrors the final seam-row composition exactly:
 *   cover → avatar at seam → identity beside avatar (name, handle) →
 *   stats row → bio → trust line → actions → primary rail → destination-specific content.
 *
 * Destination-specific content skeletons:
 *   Shop: six square tiles — the edge-to-edge 3-column mosaic
 *   Looks: six two-column portrait tiles
 *   Reviews: reputation summary + three review rows
 *
 * No layout shift when data resolves.
 */
export function ProfileSkeleton({
  coverHeight = ProfileLayout.coverHeightSkeleton,
  avatarSize = ProfileLayout.avatarSkeleton,
  screenWidth,
  destination = 'Listings',
}: ProfileSkeletonProps) {
  const { colors, isDark } = useAppTheme();
  const avatarOverlap = avatarSize / 2;
  const cardW = screenWidth ? (screenWidth - GRID_GAP * (SHOP_COLS - 1)) / SHOP_COLS : 130;
  const cardH = cardW * CARD_ASPECT;
  const lookW = screenWidth ? (screenWidth - Space.xl - LOOK_GAP * (LOOK_COLS - 1)) / LOOK_COLS : 110;
  const lookH = lookW * (4 / 3);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.background} />
      {/* Cover stage — exact final height */}
      <SkeletonLoader width="100%" height={coverHeight} borderRadius={Radius.none} />

      {/* Hero root — position relative for absolute avatar */}
      <View style={[styles.heroRoot, { backgroundColor: colors.background }]}>
        {/* Avatar skeleton — absolutely positioned at the seam */}
        <View style={[styles.skeletonAvatar, {
          width: avatarSize, height: avatarSize, borderRadius: Radius.full,
          top: -avatarOverlap, left: Space.md,
          borderColor: colors.background,
        }]}>
          <SkeletonLoader width={avatarSize} height={avatarSize} borderRadius={Radius.full} />
        </View>

        {/* Identity canvas — no top padding; seamRow reserves avatar overlap height */}
        <View style={[styles.skeletonBody, { paddingTop: 0 }]}>
          {/* Seam row — avatar (left) + identity column (right), mirroring the
              hero's identity-first seam exactly so nothing shifts on resolve. */}
          <View style={[styles.skeletonSeamRow, { minHeight: avatarOverlap + Space.xs }]}>
            <View style={{ width: avatarSize + Space.sm }} />
            <View style={styles.skeletonIdentityColumn}>
              <SkeletonLoader width={180} height={20} borderRadius={Radius.sm} style={{ marginBottom: Space.xxs }} />
              <SkeletonLoader width={110} height={14} borderRadius={Radius.sm} />
            </View>
          </View>

          {/* Stats row — one full-width row of three cells below identity */}
          <View style={styles.skeletonSeamStats}>
            <SkeletonLoader width={40} height={36} borderRadius={Radius.sm} />
            <SkeletonLoader width={40} height={36} borderRadius={Radius.sm} />
            <SkeletonLoader width={40} height={36} borderRadius={Radius.sm} />
          </View>

          {/* Biography */}
          <SkeletonLoader width="100%" height={14} borderRadius={Radius.sm} style={{ marginBottom: Space.xs }} />
          <SkeletonLoader width="60%" height={14} borderRadius={Radius.sm} style={{ marginBottom: Space.xs }} />

          {/* Trust line */}
          <SkeletonLoader width={160} height={13} borderRadius={Radius.sm} style={{ marginBottom: Space.sm }} />

          {/* Action row skeleton — labelled CTAs draw the comp_button box
              (48pt, Radius.xl); the overflow placeholder is the 44pt glyph box. */}
          <View style={styles.skeletonActionRow}>
            <View style={styles.skeletonActionPrimary}>
              <SkeletonLoader width="100%" height={ButtonGeometry.lg.minHeight} borderRadius={ButtonGeometry.lg.radius} />
            </View>
            <View style={styles.skeletonActionPrimary}>
              <SkeletonLoader width="100%" height={ButtonGeometry.lg.minHeight} borderRadius={ButtonGeometry.lg.radius} />
            </View>
            <View style={styles.skeletonActionSecondary}>
              <SkeletonLoader width={Control.hit} height={Control.hit} borderRadius={ButtonGeometry.lg.radius} />
            </View>
          </View>

          {/* Tab rail skeleton */}
          <View style={styles.skeletonTabRail}>
            <SkeletonLoader width="100%" height={ProfileLayout.tabRailHeight} borderRadius={Radius.none} />
          </View>

          {/* Destination-specific content skeletons */}
          {destination === 'Listings' ? (
            <View style={styles.skeletonGrid}>
              {Array.from({ length: 6 }).map((_, i) => (
                <SkeletonLoader key={i} width={cardW} height={cardH} borderRadius={Radius.xl} />
              ))}
            </View>
          ) : destination === 'Looks' ? (
            <View style={styles.skeletonLookGrid}>
              {Array.from({ length: 6 }).map((_, i) => (
                <SkeletonLoader key={i} width={lookW} height={lookH} borderRadius={Radius.xl} />
              ))}
            </View>
          ) : (
            <View style={styles.skeletonReviews}>
              {/* Reputation summary skeleton */}
              <View style={styles.skeletonReviewSummary}>
                <SkeletonLoader width={60} height={60} borderRadius={Radius.sm} />
                <View style={styles.skeletonReviewDist}>
                  <SkeletonLoader width="100%" height={10} borderRadius={Radius.sm} />
                  <SkeletonLoader width="100%" height={10} borderRadius={Radius.sm} />
                  <SkeletonLoader width="100%" height={10} borderRadius={Radius.sm} />
                </View>
              </View>
              {/* Three review rows */}
              {[0, 1, 2].map((i) => (
                <View key={i} style={styles.skeletonReviewRow}>
                  <SkeletonLoader width={36} height={36} borderRadius={Radius.full} />
                  <View style={styles.skeletonReviewIdentity}>
                    <SkeletonLoader width="50%" height={12} borderRadius={Radius.sm} />
                    <SkeletonLoader width="30%" height={10} borderRadius={Radius.sm} style={{ marginTop: Space.xs }} />
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  heroRoot: { position: 'relative' },
  skeletonAvatar: {
    position: 'absolute',
    borderWidth: Stroke.mediaRing,
    zIndex: ZIndex.elevated,
    overflow: 'hidden',
    borderRadius: Radius.full,
  },
  skeletonBody: { paddingHorizontal: Space.md, paddingBottom: Space.sm },
  // Seam row — begins at canvas boundary, minHeight reserves avatar overlap;
  // identity column beside the avatar, stats row full-width below it.
  skeletonSeamRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: Space.xs },
  skeletonIdentityColumn: { flex: 1, paddingTop: Space.xxs },
  skeletonSeamStats: { flexDirection: 'row', justifyContent: 'space-around', marginBottom: Space.xs },
  // Actions — comp_button grammar: 48pt labelled controls at Radius.xl.
  skeletonActionRow: { flexDirection: 'row', gap: Space.sm, marginBottom: Space.sm },
  skeletonActionPrimary: { flex: 1, height: ButtonGeometry.lg.minHeight, borderRadius: ButtonGeometry.lg.radius, overflow: 'hidden' },
  skeletonActionSecondary: { width: Control.hit, height: Control.hit, borderRadius: ButtonGeometry.lg.radius, overflow: 'hidden' },
  // Tab rail — ProfileLayout.tabRailHeight (44pt, Pinterest comp_tabs).
  skeletonTabRail: { height: ProfileLayout.tabRailHeight, marginBottom: Space.md, overflow: 'hidden' },
  // Shop grid — square tiles, edge-to-edge (negative margin escapes the
  // skeleton body's page inset so the mosaic reaches the screen edge).
  skeletonGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: GRID_GAP, marginHorizontal: -Space.md },
  // Looks grid — 2-column portrait
  skeletonLookGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: LOOK_GAP },
  // Reviews
  skeletonReviews: { gap: Space.sm },
  skeletonReviewSummary: { flexDirection: 'row', gap: Space.md, paddingVertical: Space.md },
  skeletonReviewDist: { flex: 1, gap: Space.xs },
  skeletonReviewRow: { flexDirection: 'row', alignItems: 'center', gap: Space.smMd, paddingVertical: Space.smMd },
  skeletonReviewIdentity: { flex: 1, gap: Space.xs },
});
