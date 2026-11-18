import React, { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Circle as SvgCircle } from 'react-native-svg';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedProps,
  withSpring,
  withTiming,
  withDelay,
  withSequence,
  Easing,
  interpolate,
  Extrapolation,
} from 'react-native-reanimated';
import { useMotionConfig } from '../../../hooks/useMotionConfig';
import { useHaptic } from '../../../hooks/useHaptic';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { Motion } from '../../../theme/motionTokens';

// Animated SVG circle for focus reticle color transition
const ReanimatedCircle = Reanimated.createAnimatedComponent(SvgCircle);

const DEFAULT_SIZE = 70;

export interface FocusReticleProps {
  /** The screen-space point where the reticle should appear. When non-null,
   *  the reticle springs in (0→1), then fades out after 1.6s and calls
   *  `onDismiss`. */
  focusPoint: { x: number; y: number } | null;
  /** Reticle diameter in pixels (default 70). */
  size?: number;
  /** Called after the dismiss animation completes — parent should clear
   *  `focusPoint` to unmount the reticle. */
  onDismiss?: () => void;
}

/**
 * Tap-to-focus visual indicator with real AE/AF/AWB metering.
 *
 * Springs in from scale 0→1 on the system `lift` spring (~8% overshoot —
 * iOS focus-reticle grammar), holds briefly to confirm the tap was
 * registered, then fades out after ~1.2s. The ring
 * stays a single scrim-text-primary colour — the parent component calls
 * CameraRef.focusTo() to perform real focus metering on supported
 * devices. On unsupported devices the reticle shows as a tap indicator
 * only.
 *
 * All spring configs come from `useMotionConfig` — no hardcoded values.
 * Respects reduced-motion (springs become critically damped, durations 0).
 */
export function FocusReticle({ focusPoint, size = DEFAULT_SIZE, onDismiss }: FocusReticleProps) {
  const { spring } = useMotionConfig();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();

  const focusAnim = useSharedValue(0);

  // ── Spring scale (0→1) on the system lift spring ──
  const reticleStyle = useAnimatedStyle(() => {
    const scale = interpolate(focusAnim.value, [0, 1], [0, 1], Extrapolation.CLAMP);
    return {
      opacity: focusAnim.value,
      transform: [{ scale }],
    };
  });

  // ── Ring colour: scrim text primary — tap registered, no lock claim ──
  const reticleProps = useAnimatedProps(() => ({
    stroke: colors.scrimTextPrimary,
  }));

  // ── Trigger animation lifecycle whenever focusPoint changes ──
  useEffect(() => {
    if (!focusPoint) return;

    haptic.light(); // light impact on tap

    // Entrance → hold → exit as ONE animation. The previous code assigned
    // the delayed fade directly, which cancelled the spring and animated
    // 0→0 — the reticle was invisible for its entire lifecycle.
    focusAnim.value = 0;
    focusAnim.value = withSequence(
      withSpring(1, spring.lift),
      withDelay(
        1200,
        withTiming(0, { duration: reducedMotion ? Motion.duration.instant : Motion.duration.slow, easing: Easing.in(Easing.cubic) }),
      ),
    );

    const timeout = setTimeout(() => {
      onDismiss?.();
    }, reducedMotion ? 0 : 1600);

    return () => clearTimeout(timeout);
  }, [focusPoint, haptic, reducedMotion, spring, focusAnim, onDismiss]);

  if (!focusPoint) return null;

  return (
    <Reanimated.View
      style={[
        styles.reticle,
        {
          left: focusPoint.x - size / 2,
          top: focusPoint.y - size / 2,
          width: size,
          height: size,
        },
        reticleStyle,
      ]}
      pointerEvents="none"
      accessibilityLabel={t('camera.focusPointA11y')}
      accessibilityHint={t('camera.focusPointHint')}
      accessibilityLiveRegion="polite"
    >
      <Svg width={size} height={size}>
        <ReanimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={size / 2 - 4}
          strokeWidth={2}
          fill="none"
          animatedProps={reticleProps}
        />
      </Svg>
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  reticle: {
    position: 'absolute',
  },
});
