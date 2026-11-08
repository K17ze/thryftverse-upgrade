import React from 'react';
import { View, StyleSheet, ViewStyle, StyleProp, DimensionValue } from 'react-native';
import {  Space, Radius, Stroke } from '../theme/designTokens';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useAppTheme } from '../theme/ThemeContext';
import { ShimmerSweepOverlay } from './flagship/skeleton/shimmerSweep';

// ── Shimmer grammar (UX-polish audit P1-2 convergence) ────────────────────────
// SkeletonLoader historically ran the heaviest shimmer in the app: a primary
// white sweep + a delayed brand-tinted sweep + a whole-block breathing pulse,
// with hand-typed travel constants (-400→500). It now delegates the highlight
// to `ShimmerSweepOverlay` — the ONE directional sweep grammar shared by
// FlagshipState, SkeletonBlock and every flagship layout (see
// `flagship/skeleton/shimmerSweep.tsx` for the documented decision and the
// EBAY-011/Vinted evidence trail). This wrapper keeps its legacy base color
// (`colors.surface`) and its public props/geometry so no consumer regresses;
// only the sweep animation is unified. Reduced motion still parks the band
// off-block — both via the `reducedMotion` prop and the overlay's own
// system-level guard.

interface SkeletonProps {
  width: number | `${number}%`;
  height: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  /** When true, disable shimmer/breathing animations (reduced motion). */
  reducedMotion?: boolean;
}

export function SkeletonLoader({ width, height, borderRadius = Radius.md, style, reducedMotion: reducedMotionProp = false }: SkeletonProps) {
  // OR the prop with the system/in-app setting so all consumers automatically
  // get reduced-motion compliance even when they don't pass the prop (§2.5).
  const systemReducedMotion = useReducedMotion();
  const { colors } = useAppTheme();
  const reducedMotion = reducedMotionProp || systemReducedMotion;

  return (
    <View
      style={[
        {
          width: width as DimensionValue,
          height,
          borderRadius,
          backgroundColor: colors.surface,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {reducedMotion ? null : <ShimmerSweepOverlay />}
    </View>
  );
}

/** Skeleton composite: a grid of product card placeholders */
export function ProductGridSkeleton({ columns = 2, count = 6 }: { columns?: number; count?: number }) {
  const items = Array.from({ length: count }, (_, i) => i);
  return (
    <View style={gridStyles.container}>
      {items.map((i) => (
        <View key={i} style={[gridStyles.card, { width: `${(100 / columns) - 3}%` }]}>
          <SkeletonLoader width="100%" height={180} borderRadius={Radius.lg} />
          <SkeletonLoader width="60%" height={12} borderRadius={Radius.sm} style={{ marginTop: Space.smMd }} />
          <SkeletonLoader width="40%" height={10} borderRadius={Radius.sm} style={{ marginTop: Space.sm }} />
        </View>
      ))}
    </View>
  );
}

/** Skeleton composite: stories row placeholder */
export function StoriesRowSkeleton({ count = 5 }: { count?: number }) {
  const items = Array.from({ length: count }, (_, i) => i);
  return (
    <View style={storiesStyles.container}>
      {items.map((i) => (
        <View key={i} style={storiesStyles.item}>
          <SkeletonLoader width={68} height={68} borderRadius={Radius.full} />
          <SkeletonLoader width={48} height={8} borderRadius={Radius.sm} style={{ marginTop: Space.sm }} />
        </View>
      ))}
    </View>
  );
}

/** Skeleton composite: conversation list placeholder */
export function ConversationListSkeleton({ count = 6 }: { count?: number }) {
  const items = Array.from({ length: count }, (_, i) => i);
  return (
    <View>
      {items.map((i) => (
        <View key={i} style={convoStyles.row}>
          <SkeletonLoader width={50} height={50} borderRadius={Radius.full} />
          <View style={convoStyles.textCol}>
            <SkeletonLoader width="55%" height={12} borderRadius={Radius.sm} />
            <SkeletonLoader width="80%" height={10} borderRadius={Radius.sm} style={{ marginTop: Space.sm }} />
          </View>
          <SkeletonLoader width={36} height={10} borderRadius={Radius.sm} />
        </View>
      ))}
    </View>
  );
}

/** Skeleton composite: profile hero placeholder */
export function ProfileSkeleton() {
  const { colors } = useAppTheme();
  const profileStyles = React.useMemo(() => createProfileStyles(colors), [colors]);
  return (
    <View style={profileStyles.container}>
      <SkeletonLoader width="100%" height={160} borderRadius={Radius.none} />
      <View style={profileStyles.avatarRow}>
        <SkeletonLoader width={84} height={84} borderRadius={Radius.full} style={profileStyles.avatar} />
      </View>
      <View style={profileStyles.info}>
        <SkeletonLoader width={140} height={16} borderRadius={Radius.md} />
        <SkeletonLoader width={100} height={12} borderRadius={Radius.sm} style={{ marginTop: Space.smMd }} />
        <View style={profileStyles.statsRow}>
          <SkeletonLoader width={60} height={28} borderRadius={Radius.md} />
          <SkeletonLoader width={60} height={28} borderRadius={Radius.md} />
          <SkeletonLoader width={60} height={28} borderRadius={Radius.md} />
          <SkeletonLoader width={60} height={28} borderRadius={Radius.md} />
        </View>
      </View>
    </View>
  );
}

const gridStyles = StyleSheet.create({
  container: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', paddingHorizontal: Space.md },
  card: { marginBottom: Space.lg },
});

const storiesStyles = StyleSheet.create({
  container: { flexDirection: 'row', paddingHorizontal: Space.md, gap: Space.md, paddingVertical: Space.smMd },
  item: { alignItems: 'center' },
});

const convoStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Space.md, paddingVertical: Space.md, gap: Space.smMd },
  textCol: { flex: 1 },
});

const createProfileStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  container: {},
  avatarRow: { alignItems: 'flex-start', paddingHorizontal: Space.lg, marginTop: -42 },
  avatar: { borderWidth: Stroke.mediaRing, borderColor: colors.background },
  info: { paddingHorizontal: Space.lg, marginTop: Space.smMd },
  statsRow: { flexDirection: 'row', gap: Space.md, marginTop: Space.md },
});
