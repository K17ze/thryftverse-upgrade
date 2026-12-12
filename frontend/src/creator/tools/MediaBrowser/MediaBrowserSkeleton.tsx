/**
 * Loading skeletons for the MediaBrowser grid.
 *
 * Extracted from MediaBrowserSheet — pure extraction, no behavior change.
 */
import React, { useEffect } from 'react';
import { View, type DimensionValue } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming } from 'react-native-reanimated';
import { FeedLayout, Radius, Space } from '../../../theme/designTokens';
import { useSheetContentWidth } from '../../shared/sheetChrome';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Motion } from '../../../theme/motionTokens';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { GRID_COLUMNS } from './mediaBrowserTypes';

// ── SkeletonBlock — one-time shimmer sweep (AGENTS.md §14, §17) ──────
export function SkeletonBlock({ width, height, radius }: { width: DimensionValue; height: number; radius?: number }) {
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
    <Reanimated.View style={[{ width, height, borderRadius: radius ?? Radius.sm }, style]} />
  );
}

// ── MediaGridSkeleton — one column per GRID_COLUMNS of square thumbnails ──
export function MediaGridSkeleton() {
  const rows = 4;
  /* Measured from the sheet's content width, exactly as MediaBrowserSheet measures
     the grid it replaces. This previously used the window width while the real grid
     used the sheet width, so the skeleton showed tiles of a different size than the
     layout it was standing in for — the loading state visibly reflowed on arrival. */
  const sheetContentWidth = useSheetContentWidth();
  const thumbSize = FeedLayout.tileWidth(sheetContentWidth, GRID_COLUMNS);
  return (
    <View style={{ paddingHorizontal: FeedLayout.gridEdgeMargin, paddingVertical: Space.sm }}>
      {Array.from({ length: rows }).map((_, r) => (
        <View key={r} style={{ flexDirection: 'row', gap: FeedLayout.gridGap, marginBottom: Space.xs }}>
          {Array.from({ length: GRID_COLUMNS }).map((_, c) => (
            <SkeletonBlock key={c} width={thumbSize} height={thumbSize} radius={Radius.md} />
          ))}
        </View>
      ))}
    </View>
  );
}
