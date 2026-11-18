/**
 * DraftListSkeleton — loading skeletons for CreatorDraftListScreen.
 * Extracted verbatim from CreatorDraftListScreen.tsx.
 */
import React, { useEffect } from 'react';
import { View, type DimensionValue } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming } from 'react-native-reanimated';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { Space, Radius } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Motion } from '../../../theme/motionTokens';

// ── SkeletonBlock — one-time shimmer sweep (AGENTS.md §14, §17) ──────
// A single shimmering placeholder block. The sweep runs once (0→1)
// then holds — no continuous pulse. Uses colors.surfaceAlt.
function SkeletonBlock({ width, height, radius, square }: { width: DimensionValue; height?: number; radius?: number; square?: boolean }) {
  const { colors } = useAppTheme();
  const reduceMotion = useReducedMotion();
  const shimmerSV = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) return;
    shimmerSV.value = 0;
    shimmerSV.value = withTiming(1, { duration: Motion.duration.crawl });
  }, [reduceMotion, shimmerSV]);

  const style = useAnimatedStyle(() => ({
    backgroundColor: colors.surfaceAlt,
    opacity: 0.5 + 0.3 * shimmerSV.value }));

  return (
    <Reanimated.View style={[{ width, ...(square ? { aspectRatio: 1 } : { height: height ?? 0 }), borderRadius: radius ?? Radius.sm }, style]} />
  );
}

// ── DraftListSkeleton — matches the two-column draft grid ──────────
// Each tile is a square media well + two label lines, mirroring
// DraftCard's silhouette so loading → populated does not jump.
export function DraftListSkeleton() {
  const tileWidth = '48%';
  return (
    <View style={{ flex: 1, paddingHorizontal: Space.md, flexDirection: 'row', flexWrap: 'wrap', gap: Space.md }}>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <View key={i} style={{ width: tileWidth, gap: Space.xs }}>
          {/* Square media well */}
          <SkeletonBlock width={'100%'} square radius={Radius.md} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Space.xs }}>
            <SkeletonBlock width={'70%'} height={TypographyV2.bodyStrong.size + 4} radius={Radius.sm} />
          </View>
          <SkeletonBlock width={'45%'} height={TypographyV2.meta.size + 2} radius={Radius.sm} />
        </View>
      ))}
    </View>
  );
}
