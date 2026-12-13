import React, { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Circle as SvgCircle, Line as SvgLine } from 'react-native-svg';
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

/**
 * Dial-tick grammar recovered from Snapchat's camera
 * (`com.snap.camera.subcomponents.exposurecontrol.ExposureControlTapView.onDraw`,
 * decompiled body — `.flagship/rea-evidence-2026-12-12/snapchat.md` §U1):
 * the tap chrome is a focus circle plus **8 radial tick marks at 45°
 * increments** — an exposure-dial reticle — drawn with a separate stroke
 * treatment from the ring, over full-bleed media, self-hiding ~1.3 s after
 * the tap. Our previous reticle was a bare ring: correct lifecycle, but the
 * weakest possible read of "the camera heard you." The ticks are what make
 * the gesture feel metered instead of decorative.
 *
 * The ticks are deliberately NOT an exposure-compensation dial UI — this
 * reticle reports focus metering (`CameraRef.focusTo()`), it does not offer
 * an exposure axis. They are the dial's visual grammar, not a control.
 */
const TICK_COUNT = 8;
/** Ticks sit just inside the ring, like a dial scale read against its bezel. */
const TICK_INNER = 0.72;
const TICK_OUTER = 0.9;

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
 * registered, then fades out after ~1.2s. The ring + 8 dial ticks stay a
 * single scrim-text-primary colour — the parent component calls
 * CameraRef.focusTo() to perform real focus metering on supported
 * devices. On unsupported devices the reticle shows as a tap indicator
 * only.
 *
 * Stroke grammar (one family, two weights — REA §U1's separate ring/tick
 * paints): ring 2pt (focus = selection weight), ticks 1.5pt hairline-ish
 * scale marks, round caps. No guides above/below the tap point: Snapchat
 * draws those because its tap control also drives exposure compensation;
 * this reticle meters focus only, and axis guides without an axis would be
 * decorative chrome (AGENTS.md §4).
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

  // ── Ring + tick colour: scrim text primary — tap registered, no lock claim ──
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

  const center = size / 2;
  const ringRadius = size / 2 - 4;
  const tickInner = ringRadius * TICK_INNER;
  const tickOuter = ringRadius * TICK_OUTER;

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
          cx={center}
          cy={center}
          r={ringRadius}
          strokeWidth={2}
          fill="none"
          animatedProps={reticleProps}
        />
        {/* 8 dial ticks at 45° increments — Snapchat ExposureControlTapView
            grammar (REA §U1). Same stroke colour as the ring: one family,
            lighter weight. Static colour is fine here — the ring's
            animatedProps carries the theme colour transition, and the ticks
            ride the parent view's opacity/scale animation. */}
        {Array.from({ length: TICK_COUNT }, (_, i) => {
          const angle = (i * Math.PI) / 4;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          return (
            <SvgLine
              key={i}
              x1={center + tickInner * cos}
              y1={center + tickInner * sin}
              x2={center + tickOuter * cos}
              y2={center + tickOuter * sin}
              stroke={colors.scrimTextPrimary}
              strokeWidth={1.5}
              strokeLinecap="round"
            />
          );
        })}
      </Svg>
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  reticle: {
    position: 'absolute',
  },
});