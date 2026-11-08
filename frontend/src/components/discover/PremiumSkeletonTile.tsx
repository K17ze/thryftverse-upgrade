import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Radius } from '../../theme/designTokens';
import { ShimmerSweepOverlay } from '../flagship/skeleton/shimmerSweep';

interface Props {
  width?: number | string;
  height?: number | string;
  borderRadius?: number;
  style?: object;
}

/**
 * PremiumSkeletonTile — a single clipped placeholder tile.
 *
 * The sweep is the shared directional grammar (`flagship/skeleton/
 * shimmerSweep.tsx`, UX-polish audit P1-2): this tile previously ran its own
 * translateX gradient with a hand-typed 140px travel and a 0.05 white peak —
 * one of the four divergent shimmer signatures the audit flagged. It now
 * delegates to `ShimmerSweepOverlay`, so every skeleton surface sweeps
 * identically and parks invisible under reduced motion.
 */
export function PremiumSkeletonTile({
  width = '100%',
  height = '100%',
  borderRadius = Radius.md,
  style,
}: Props) {
  const { colors } = useAppTheme();

  return (
    <View
      style={[
        styles.container,
        { width, height, borderRadius, backgroundColor: colors.surfaceAlt },
        style,
      ]}
    >
      <ShimmerSweepOverlay />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    position: 'relative',
  },
});
