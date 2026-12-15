import React from 'react';
import {
  Pressable,
  PressableProps,
  StyleProp,
  ViewStyle,
} from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  cancelAnimation,
} from 'react-native-reanimated';
import { useHaptic } from '../hooks/useHaptic';
import { useMotionConfig } from '../hooks/useMotionConfig';
import { hapticForScale } from '../utils/haptics';
import { HapticPatterns } from '../utils/hapticPatterns';
import { PressScale, State } from '../theme/designTokens';

type HapticFeedbackStyle = 'none' | 'light' | 'medium' | 'heavy' | 'selection';

interface Props extends Omit<PressableProps, 'style' | 'children' | 'hitSlop'> {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Press depth. Defaults to `PressScale.standard` (0.98) — the
   *  Design.md `interaction-physics.press-in` rung. Pass `PressScale.tap`
   *  for a control whose press IS the action, `.icon` for a transparent
   *  glyph target, `.gentle` for a large surface. */
  scaleValue?: number;
  /** Press dim. Defaults to `State.pressedOpacity` (0.86) — the companion
   *  opacity of the same published press-in. */
  activeOpacity?: number;
  disableAnimation?: boolean;
  hapticFeedback?: HapticFeedbackStyle;
  /** When true, automatically selects haptic intensity based on scaleValue. Overrides hapticFeedback. */
  autoHaptic?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /**
   * Hit-slop padding expands the tappable area beyond the visible bounds.
   * Defaults to 12pt on all sides so small icon-only controls meet the
   * WCAG 2.2 SC 2.5.8 minimum 24×24 CSS-pixel touch target, and helps
   * approach the 44×44pt recommended target (AGENTS.md §13).
   */
  hitSlop?: PressableProps['hitSlop'];
}

const AnimatedNativePressable = Reanimated.createAnimatedComponent(Pressable);

/**
 * Default hit-slop — 12pt on all sides. A 20pt glyph with this slop measures
 * 44×44pt, which is the recommended target; the constant clears the WCAG 2.2
 * SC 2.5.8 24×24 CSS-pixel minimum on its own. Callers can override with a
 * custom `hitSlop` prop.
 */
const DEFAULT_HIT_SLOP = { top: 12, bottom: 12, left: 12, right: 12 };

/**
 * AnimatedPressable — the canonical pressable surface for Thryftverse.
 *
 * Every tap feels native via:
 *   - asymmetric spring-based scale feedback (0.97–0.985 per AGENTS §17, §27.9):
 *     press-down uses a fast, snappy spring (spring.tap); release uses a
 *     slower, gentler spring (spring.press). This separates "sluggish" from
 *     "twitchy" (2026 micro-interaction research).
 *   - asymmetric opacity timing: 80ms press-down / 160ms release
 *   - haptic grammar gated by platform + reduced-motion (useHaptic)
 *   - 44pt hit target via default hitSlop
 *   - accessibility role/label/state
 *
 * The two defaults ARE the published press grammar, not starting values:
 * `PressScale.standard` (0.98) and `State.pressedOpacity` (0.86) are the
 * Design.md `interaction-physics.press-in` pair. The opacity default used to
 * be a 0.65 literal — published nowhere, 20 points heavier than the doc, and
 * escaped by 172 call sites passing 0.85 explicitly (child-layer compensation
 * for the primitive). A surface that wants a different depth names a
 * `PressScale` rung; it does not re-derive one.
 *
 * Reduced motion: the spring is critically damped (settles instantly) and the
 * opacity timing collapses to 0ms, so the press still communicates state
 * change without visible travel (AGENTS §17, §27.2).
 */
export function AnimatedPressable({
  children,
  onPress,
  onLongPress,
  onPressIn,
  onPressOut,
  style,
  scaleValue = PressScale.standard,
  disableAnimation = false,
  disabled = false,
  activeOpacity = State.pressedOpacity,
  hapticFeedback = 'none',
  autoHaptic = false,
  accessibilityState,
  accessibilityRole,
  hitSlop,
  ...rest
}: Props) {
  const haptic = useHaptic();
  const { spring, duration, isEnabled } = useMotionConfig();
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  // Cancel any in-flight animations on unmount. Without this, Reanimated's
  // worklet thread can try to synchronously update UI props on a view that
  // has already been unmounted (e.g. a FlashList item recycled away during
  // scroll). This causes RetryableMountingLayerException on Android Fabric.
  // Cancelling the animations stops the worklet from queuing prop updates
  // for a dead view tag.
  React.useEffect(() => {
    return () => {
      cancelAnimation(scale);
      cancelAnimation(opacity);
    };
  }, [scale, opacity]);

  /**
   * Press feedback.
   *
   * Silent unless the surface asks for it: AGENTS.md §27.9 reserves a haptic for
   * a meaningful action rather than every pressable, and this is the press
   * primitive underneath the whole app. Both opt-in paths resolve through the
   * same vocabulary, so a `medium` here is the same touch as a `medium` in a
   * sheet footer.
   *
   * `autoHaptic` is the weaker of the two paths — it can only read how deep the
   * press looks, which is a visual property and not a significance. It is kept
   * for surfaces that deliberately want the tactile weight to follow the motion;
   * a surface that knows what its press means should name `hapticFeedback`.
   */
  const triggerHapticFeedback = React.useCallback(() => {
    if (autoHaptic && scaleValue < 1) {
      haptic.fireLevel(hapticForScale(scaleValue));
      return;
    }

    switch (hapticFeedback) {
      case 'none':
        return;
      case 'selection':
        haptic.selection();
        return;
      case 'heavy':
        haptic.heavy();
        return;
      case 'medium':
        haptic.medium();
        return;
      case 'light':
        haptic.light();
        return;
    }
  }, [haptic, hapticFeedback, autoHaptic, scaleValue]);

  const animStyle = useAnimatedStyle(() => {
    'worklet';
    return {
      transform: [{ scale: scale.value }],
      opacity: disabled ? State.disabledOpacity : opacity.value,
    };
  });

  // `accessibilityState` is a passthrough across 874 sites; keep the control
  // keys explicit so `selected` / `checked` / `expanded` (tabs, segmented
  // controls, disclosure rows) cannot be dropped by a future narrowing of the
  // merge, while staying absent when the caller omits them.
  const mergedAccessibilityState = React.useMemo(() => {
    const merged = { ...(accessibilityState ?? {}), disabled: !!disabled };
    const { selected, checked, expanded } = accessibilityState ?? {};
    if (selected !== undefined) merged.selected = selected;
    if (checked !== undefined) merged.checked = checked;
    if (expanded !== undefined) merged.expanded = expanded;
    return merged;
  }, [accessibilityState, disabled]);

  // Asymmetric press timing (2026 micro-interaction research):
  // press-down is fast (80ms) so the feedback arrives within the 100ms
  // budget; release is slower (160ms) so the surface settles naturally
  // instead of snapping back — this separates "sluggish" from "twitchy".
  // Under reduced motion both collapse to 0ms.
  const pressDownOpacityMs = isEnabled ? duration.touch : 0;
  const pressReleaseOpacityMs = isEnabled ? duration.pressRelease : 0;

  return (
    <AnimatedNativePressable
      style={[style, animStyle]}
      accessible={true}
      accessibilityRole={accessibilityRole ?? 'button'}
      accessibilityState={mergedAccessibilityState}
      hitSlop={hitSlop ?? DEFAULT_HIT_SLOP}
      onPressIn={(event) => {
        if (!disabled && !disableAnimation) {
          // Press-down: fast, snappy spring (spring.tap — higher stiffness)
          // so the scale change arrives within the 80ms feedback budget.
          // When reduced motion is on, the spring is critically damped so
          // the scale change is effectively instant.
          scale.value = withSpring(scaleValue, spring.tap);
        }
        if (typeof activeOpacity === 'number') {
          opacity.value = withTiming(activeOpacity, { duration: pressDownOpacityMs });
        }
        // Haptic moved to onPress — firing on press-in triggers haptics
        // on aborted scroll gestures (AGENTS.md P1-UI-2 fix).
        if (onPressIn) {
          onPressIn(event);
        }
      }}
      onPressOut={(event) => {
        if (!disableAnimation) {
          // Release: slower, gentler spring (spring.press — lower stiffness)
          // so the surface settles naturally over ~160ms instead of snapping.
          scale.value = withSpring(1, spring.press);
        }
        if (typeof activeOpacity === 'number') {
          opacity.value = withTiming(1, { duration: pressReleaseOpacityMs });
        }
        if (onPressOut) {
          onPressOut(event);
        }
      }}
      // The platform needs the disabled state itself, not only a suppressed callback:
      // `Pressable` refuses the press outright, so a disabled control does not dim or
      // scale under a finger (AGENTS.md §13 "clear disabled state"), and the announced
      // state below is the same fact the interaction enforces.
      disabled={disabled}
      onPress={disabled ? undefined : (event) => {
        // Haptic fires on activation, not press-in, so aborted scroll
        // gestures don't trigger spurious haptics (AGENTS.md P1-UI-2).
        triggerHapticFeedback();
        if (onPress) onPress(event);
      }}
      onLongPress={disabled ? undefined : (event) => {
        // Compound long-press haptic — heavy impact communicates the
        // reveal/peek moment (per AGENTS.md §13 haptic level).
        HapticPatterns.longPress();
        if (onLongPress) onLongPress(event);
      }}
      {...rest}
    >
      {children}
    </AnimatedNativePressable>
  );
}
