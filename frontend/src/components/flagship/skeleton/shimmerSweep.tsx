import React, { useEffect } from 'react';
import {
  View,
  StyleSheet,
  LayoutChangeEvent,
  StyleProp,
  ViewStyle,
  DimensionValue,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SHIMMER_PEAK_LIGHT, SHIMMER_PEAK_DARK } from '../../../theme/gradients';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withSequence,
  withTiming,
  cancelAnimation,
  interpolate,
  Extrapolation,
  type SharedValue,
} from 'react-native-reanimated';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { Motion } from '../../../theme/motionTokens';

/**
 * shimmerSweep — THE shimmer grammar (UX-polish audit P1-2 convergence).
 *
 * Decision (2026-11): one directional highlight sweep, shared by every
 * skeleton surface in the app. Rationale:
 *
 *   - FlagshipState's `LoadingShimmer` is the canonical loading contract
 *     (AGENTS §14/§27.4: "skeleton matching final silhouette + shimmer"),
 *     and its grammar is a directional band sweep — SkeletonChatLoader's
 *     own docblock records the codebase already migrating toward it
 *     ("Replaces the old opacity-pulse with a directional shimmer").
 *   - eBay EBAY-010 binds the skeleton as a same-slot component with the
 *     final geometry; the shimmer itself is the lowest-fidelity layer and
 *     must be identical everywhere so loading reads as one system.
 *   - The retired treatments were the outliers: SkeletonLoader's
 *     dual-gradient + brand-tint + breathing pulse (heaviest, most
 *     decorative) and SkeletonPrimitives' whole-block opacity pulse
 *     (reads as a breathing blob, not a sweep).
 *
 * Grammar parameters (do not fork per surface):
 *   - ONE highlight band, `transparent → peak → transparent`, sweeping
 *     left→right once per cycle, then an instant reset (sawtooth — the
 *     standard shimmer-placeholder cadence).
 *   - Band width = `bandFraction` of the block's measured width, so the
 *     highlight crosses the whole block exactly once per cycle at any
 *     size — no per-call-site travel constants (the old 120/140/160/-400→500
 *     spread is retired).
 *   - Period = `Motion.transitions.shimmer.duration` (600ms) on
 *     `Motion.easing.smooth`, reset on `Motion.duration.instant` — the
 *     published shimmer rung, unchanged.
 *   - Peak = white-alpha, subtler in dark mode (dark shimmer reads loud —
 *     2026 skeleton research). `peakColor` is the escape hatch for
 *     on-brand/atypical surfaces only.
 *   - Reduced motion parks the band fully off the block's left edge —
 *     the overlay renders nothing visible and callers may also gate on
 *     `enabled`.
 *
 * The overlay self-measures its block via `onLayout` and clips itself, so
 * it is safe inside any `overflow: 'hidden'` skeleton block. Pass a shared
 * `progress` clock (from `useShimmerSweep`) when many bars must sweep in
 * sync (e.g. chat rows); otherwise each overlay runs its own clock.
 */
export const SHIMMER_SWEEP = {
  /** Highlight band width as a fraction of the block's width. */
  bandFraction: 0.55,
  /** Peak highlight — light surfaces carry a touch more presence; dark
   *  mode stays subtler (dark shimmer reads loud). */
  peakLight: SHIMMER_PEAK_LIGHT,
  peakDark: SHIMMER_PEAK_DARK,
} as const;

/** Fallback travel used before the first `onLayout` reports a width —
 *  keeps the band parked off-block so no pre-measure frame flashes. */
const PRE_MEASURE_TRAVEL = -SHIMMER_SWEEP.bandFraction * 240;

/**
 * Shared shimmer clock. `progress` is a shared value sawtoothing -1 → 1
 * (the band crosses the block) once per `Motion.transitions.shimmer`
 * cycle; under reduced motion (or `disable`) it parks at -1, which the
 * overlay maps to fully off the block's left edge — invisible by
 * construction.
 *
 * Pass the returned `progress` to multiple `ShimmerSweepOverlay`s to keep
 * a whole list on one clock (SkeletonChatLoader's pattern).
 */
export function useShimmerSweep(disable = false) {
  const reducedMotion = useReducedMotion();
  const enabled = !reducedMotion && !disable;
  const progress = useSharedValue(-1);

  useEffect(() => {
    if (!enabled) {
      cancelAnimation(progress);
      progress.value = -1;
      return;
    }
    progress.value = withRepeat(
      withSequence(
        withTiming(1, {
          duration: Motion.transitions.shimmer.duration,
          easing: Motion.easing.smooth,
        }),
        withTiming(-1, { duration: Motion.duration.instant }),
      ),
      -1,
      false,
    );
  }, [enabled, progress]);

  return { progress, enabled };
}

/**
 * The canonical shimmer band. Drop inside any clipped skeleton block
 * (`SkeletonBlock`, `SkeletonLoader`, a `ShimmerBar`-style row) as an
 * absolute-fill overlay — it measures the block and sweeps the shared
 * grammar across it.
 *
 * `progress` — optional shared clock from `useShimmerSweep()`; omit for a
 * private clock. `peakColor` — optional gradient peak override for
 * on-brand surfaces where the default white-alpha peak would be
 * invisible (e.g. own-message chat bubbles); defaults to the theme-aware
 * `SHIMMER_SWEEP` peaks.
 */
export function ShimmerSweepOverlay({
  progress: progressProp,
  peakColor,
  style,
}: {
  progress?: SharedValue<number>;
  peakColor?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { isDark } = useAppTheme();
  // When an external clock is supplied this hook's own value is parked
  // (disable=true) and never read — hooks order stays stable either way.
  const own = useShimmerSweep(Boolean(progressProp));
  const progress = progressProp ?? own.progress;
  const width = useSharedValue(0);

  const bandStyle = useAnimatedStyle(() => {
    const w = width.value;
    if (w <= 0) {
      return { transform: [{ translateX: PRE_MEASURE_TRAVEL }] };
    }
    const bandW = w * SHIMMER_SWEEP.bandFraction;
    // Band starts just off the left edge (-bandW) and ends just off the
    // right edge (+w): one full crossing per cycle at any block width.
    return {
      transform: [
        {
          translateX: interpolate(
            progress.value,
            [-1, 1],
            [-bandW, w],
            Extrapolation.CLAMP,
          ),
        },
      ],
    };
  });

  const peak = peakColor ?? (isDark ? SHIMMER_SWEEP.peakDark : SHIMMER_SWEEP.peakLight);

  return (
    <View
      style={[StyleSheet.absoluteFill, styles.clip, style]}
      pointerEvents="none"
      onLayout={(event: LayoutChangeEvent) => {
        width.value = event.nativeEvent.layout.width;
      }}
    >
      <Reanimated.View style={[styles.band, bandStyle]}>
        <LinearGradient
          colors={['transparent', peak, 'transparent']}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFill}
        />
      </Reanimated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
  band: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: `${SHIMMER_SWEEP.bandFraction * 100}%` as DimensionValue,
  },
});
