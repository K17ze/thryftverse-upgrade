import React, { useEffect, useRef } from 'react';
import { View, StyleSheet, type LayoutChangeEvent } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Reanimated, {
  useSharedValue,
  withRepeat,
  withTiming,
  withSequence,
  withSpring,
  useAnimatedStyle,
  Easing as ReEasing,
  cancelAnimation,
  type SharedValue,
} from 'react-native-reanimated';
import { Space } from '../../theme/designTokens';
import { useHaptic } from '../../hooks/useHaptic';
import { useMotionConfig } from '../../hooks/useMotionConfig';
import { Motion } from '../../theme/motionTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/** Spring config shape returned by useMotionConfig().spring.* */
type SpringConfig = { damping: number; stiffness: number; mass: number };

// Progress bar height — matches Instagram/Snapchat thin-segment convention.
const PROGRESS_HEIGHT = 2;
// Subtle segment rounding — avoids the pill look on a 2px bar.
// Instagram uses a near-imperceptible radius rather than a full capsule.
const SEGMENT_RADIUS = Math.max(0.5, PROGRESS_HEIGHT / 4);

// Gradient for the progress fill — a subtle white-to-near-white that adds
// depth over flat media without distracting from the story content.
const FILL_GRADIENT = ['rgba(255,255,255,1)', 'rgba(255,255,255,0.85)'] as const;

interface PosterProgressSegmentsProps {
  total: number;
  currentIndex: number;
  progress: number;
  isPaused?: boolean;
  isLoading?: boolean;
  reducedMotion?: boolean;
}

/**
 * Segmented story progress bar.
 *
 * Thin segments across the top, one per frame. Filled segments are
 * full-opacity white, the active segment fills left-to-right, and
 * upcoming segments are dim.
 *
 * Design constraints:
 * - 2px height (matches Instagram/Snapchat thin-segment convention)
 * - 4px gap between segments
 * - Subtle 0.5px corner radius (not a pill)
 * - Active fill driven by a Reanimated shared value on the UI thread for
 *   buttery-smooth progress without React re-renders on every tick
 * - Spring-animated fill transitions for natural settling
 * - Step completion indicator: a subtle spring scale pulse when a segment
 *   transitions from active → past
 * - Haptic on step change (medium impact)
 * - Gradient fill for visual depth over media
 * - Loading state shows a subtle animated shimmer on all segments
 * - Reduced motion: segments show fill state without animated progress or shimmer
 * - Pause state freezes the fill (no distracting indicator on the bar itself;
 *   the accessibility label still announces "paused")
 *
 * The progress bar always sits on top of media (dark overlay), so it uses
 * white-based rgba colors consistently regardless of theme.
 */
export function PosterProgressSegments({
  total,
  currentIndex,
  progress,
  isPaused,
  isLoading,
  reducedMotion,
}: PosterProgressSegmentsProps) {
  const haptic = useHaptic();
  const { spring, isEnabled } = useMotionConfig();
  const clampedProgress = Math.max(0, Math.min(1, progress));

  // Shimmer: oscillate opacity 0.3 → 0.7 → 0.3 while loading.
  // Reanimated runs on the UI thread by default (no useNativeDriver needed).
  const shimmerSV = useSharedValue(0.3);

  // Active segment fill — driven on the UI thread for buttery-smooth progress.
  // Value is 0..1 representing the fraction of the active segment filled.
  const activeFillSV = useSharedValue(0);
  // Measured track width (all segments are equal via flex:1). Used to
  // translate a full-width fill so the leading edge stays crisp without
  // distorting the corner radius (unlike scaleX which would squash it).
  const trackWidthSV = useSharedValue(0);

  // Step completion pulse — scales the fill of a segment when it transitions
  // from active → past. The index tracks which segment just completed.
  const completedStepSV = useSharedValue(-1);
  const stepScaleSV = useSharedValue(1);

  // Track the previous index to detect step changes and fire haptics.
  const prevIndexRef = useRef(currentIndex);

  // ── Haptic on step change ────────────────────────────────────────────
  // Fire a medium haptic whenever the current frame index advances.
  useEffect(() => {
    if (currentIndex !== prevIndexRef.current) {
      if (currentIndex > prevIndexRef.current) {
        // Frame advanced — trigger completion pulse + haptic
        completedStepSV.value = prevIndexRef.current;
        if (isEnabled) {
          // Chain the pulse: scale up to 1.4, then settle back to 1.
          // Sequential withSpring assignments overwrite each other (the
          // second cancels the first), so withSequence is required to
          // chain them into a single continuous animation.
          stepScaleSV.value = withSequence(
            withSpring(1.4, spring.success as SpringConfig),
            withSpring(1, Motion.spring.settle as SpringConfig),
          );
        }
        haptic.medium();
      }
      prevIndexRef.current = currentIndex;
    }
  }, [currentIndex, haptic, isEnabled, spring, completedStepSV, stepScaleSV]);

  useEffect(() => {
    if (isLoading && !reducedMotion) {
      shimmerSV.value = withRepeat(
        withSequence(
          withTiming(0.7, { duration: Motion.duration.slower, easing: ReEasing.inOut(ReEasing.ease) }),
          withTiming(0.3, { duration: Motion.duration.slower, easing: ReEasing.inOut(ReEasing.ease) }),
        ),
        -1, // infinite
        false,
      );
    } else {
      cancelAnimation(shimmerSV);
      shimmerSV.value = 0.3;
    }
    return () => {
      cancelAnimation(shimmerSV);
    };
  }, [isLoading, reducedMotion, shimmerSV]);

  // Mirror the progress prop into the UI-thread shared value so the fill
  // width updates without triggering a React re-render on every tick.
  // Spring-animated for natural settling when the progress value jumps.
  // Reduced motion: show a static half-fill for the active segment.
  // Mirror the progress prop into the UI-thread shared value so the fill
  // width updates without triggering a React re-render on every tick.
  // Spring-animated for natural settling when the progress value jumps.
  // Reduced motion: reflect the real progress instantly — never a
  // decorative half-fill that misreports playback position.
  useEffect(() => {
    if (reducedMotion) {
      activeFillSV.value = clampedProgress;
    } else if (isEnabled) {
      // Use spring for smooth fill transitions
      activeFillSV.value = withSpring(clampedProgress, Motion.spring.indicator as SpringConfig);
    } else {
      activeFillSV.value = clampedProgress;
    }
  }, [clampedProgress, reducedMotion, activeFillSV, isEnabled, spring]);

  const handleTrackLayout = React.useCallback((e: LayoutChangeEvent) => {
    trackWidthSV.value = e.nativeEvent.layout.width;
  }, [trackWidthSV]);

  const shimmerStyle = useAnimatedStyle(() => ({
    backgroundColor: `rgba(255,255,255,${shimmerSV.value})`,
  }));

  // Active segment fill: a full-width fill translated left so only the
  // progress portion is visible inside the (overflow:hidden) track.
  // The fill's own right edge is the leading edge, keeping its rounded
  // corner crisp at every progress value (no scaleX distortion).
  const activeFillStyle = useAnimatedStyle(() => {
    const w = trackWidthSV.value;
    if (w <= 0) return { opacity: 0 };
    return {
      opacity: 1,
      transform: [{ translateX: -w * (1 - activeFillSV.value) }],
    };
  });

  const { t } = useAppTranslation('poster');

  return (
    <View
      style={styles.row}
      accessibilityLabel={t('viewer.frameProgress', { index: currentIndex + 1, total, paused: isPaused ? t('viewer.pausedState') : '' })}
      accessibilityRole="progressbar"
      accessibilityLiveRegion="polite"
      accessibilityValue={{ now: currentIndex + 1, max: total }}
    >
      {Array.from({ length: total }).map((_, i) => {
        const isPast = i < currentIndex;
        const isActive = i === currentIndex;

        if (isLoading) {
          return (
            <Reanimated.View
              key={i}
              style={[styles.track, shimmerStyle]}
            />
          );
        }

        return (
          <View key={i} style={styles.track} onLayout={handleTrackLayout}>
            {isPast ? (
              <PastSegmentFill index={i} completedStepSV={completedStepSV} stepScaleSV={stepScaleSV} />
            ) : isActive ? (
              // Active segment fills left-to-right on the UI thread with
              // a gradient fill for visual depth.
              <Reanimated.View style={[styles.fillWrap, activeFillStyle]}>
                <LinearGradient
                  colors={FILL_GRADIENT}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.gradientFill}
                />
              </Reanimated.View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/**
 * A completed segment's fill. The completion pulse compares the segment's
 * index against `completedStepSV` inside a UI-thread worklet — reading the
 * shared value during render is both stale (the value is assigned in an
 * effect that runs after the render) and non-reactive, so the pulse never
 * attached. Evaluated in the animated style it re-runs whenever the shared
 * values change.
 */
function PastSegmentFill({
  index,
  completedStepSV,
  stepScaleSV,
}: {
  index: number;
  completedStepSV: SharedValue<number>;
  stepScaleSV: SharedValue<number>;
}) {
  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scaleY: index === completedStepSV.value ? stepScaleSV.value : 1 }],
  }));
  return (
    <Reanimated.View style={[styles.fillWrap, pulseStyle]}>
      <LinearGradient
        colors={FILL_GRADIENT}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.gradientFill}
      />
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: Space.xs,
    marginTop: Space.sm,
    paddingHorizontal: Space.smMd,
    paddingTop: Space.sm,
  },
  track: {
    flex: 1,
    height: PROGRESS_HEIGHT,
    borderRadius: SEGMENT_RADIUS,
    // Track background — white with 0.35 opacity (always on dark media overlay)
    backgroundColor: 'rgba(255,255,255,0.35)',
    overflow: 'hidden',
  },
  fillWrap: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: '100%',
    borderRadius: SEGMENT_RADIUS,
    overflow: 'hidden',
  },
  gradientFill: {
    flex: 1,
    borderRadius: SEGMENT_RADIUS,
  },
});
