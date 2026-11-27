/**
 * BottomSurfaceTransition — the single enter/exit motion for composer bottom
 * surfaces.
 *
 * Every bottom surface in the Poster and Look composers (tool rail dock,
 * timeline dock, items/layout/effects panels) routes through this wrapper so
 * a `bottomSurface` swap reads as one authored motion instead of unrelated
 * mounts. Before this primitive the Poster docks hard-swapped on
 * `bottomSurface` changes while the Look panels each carried their own
 * SlideUpSurface — the same composer grammar, two different behaviours.
 *
 * Motion spec — deliberately the same duration/easing pair SheetContainer
 * uses for its sheet entrance (see CreatorAnimations.tsx), so a dock
 * swapping into a sheet and a sheet dismissing into a dock share one
 * language:
 *
 *   enter: translateY travel→0 + opacity 0→1,
 *          Motion.tier.deliberate (280ms) on Motion.easing.entrance.
 *   exit:  translateY 0→travel + opacity 1→0,
 *          same duration on Motion.easing.exit — departures accelerate,
 *          matching Motion.mapping.sheetDismissal.
 *   travel: the surface's measured height when the wrapper can measure it
 *          (in-flow children), else SLIDE_TRAVEL_FALLBACK — the proven
 *          SlideUpSurface travel for children that self-position
 *          absolutely and therefore report no height to the wrapper.
 *   reduced motion: instant final position — children mount/unmount with
 *          no visible travel (the SlideUpSurface fallback, kept).
 *
 * Exit animations: RN has no unmount lifecycle, so the wrapper keeps
 * rendering children while `active` is false until the exit timing
 * completes, then unmounts them. A surface re-activated mid-exit retargets
 * the same shared value back to rest — rapid surface switching never
 * queues, pops, or double-fires the completion callback (withTiming reports
 * `finished: false` to a superseded animation).
 *
 * The wrapper is always mounted by the parent (never conditionally) — that
 * is what makes the exit possible. `pointerEvents` applies only while the
 * surface is active; an entering/exiting surface never eats touches.
 */
import React from 'react';
import {
  StyleSheet,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Reanimated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useMotionConfig } from '../../hooks/useMotionConfig';
import { Motion } from '../../theme/motionTokens';
import { ZIndex } from '../../theme/designTokens';

/**
 * Slide travel for children the wrapper cannot measure (self-positioned
 * absolute roots report a 0-height layout to the wrapper). 300pt is the
 * travel SlideUpSurface shipped with — enough to clear any bottom dock —
 * and the fade leg of the transition covers the residual on taller panels.
 */
const SLIDE_TRAVEL_FALLBACK = 300;

type SurfacePointerEvents = 'auto' | 'box-none' | 'box-only' | 'none';

export interface BottomSurfaceTransitionProps {
  /** Whether this surface is the active bottom surface. The wrapper must be
   *  rendered unconditionally by the parent — `active` drives mount/unmount. */
  active: boolean;
  /** Distance from the screen's bottom edge the wrapper anchors to. Pass 0
   *  when the child owns its own safe-area inset (the Poster docks pad
   *  themselves; SlideUpSurface panels take the inset here instead). */
  bottomInset?: number;
  children: React.ReactNode;
  /** Forwarded to the wrapper's onLayout (viewport/dock measurement). */
  onLayout?: (event: LayoutChangeEvent) => void;
  /** Extra style merged onto the animated wrapper (rarely needed). */
  style?: StyleProp<ViewStyle>;
  /** Touch behaviour while the surface is active. Defaults to 'auto' —
   *  pass 'box-none' for chrome that must let canvas touches through gaps. */
  pointerEvents?: SurfacePointerEvents;
}

export function BottomSurfaceTransition({
  active,
  bottomInset = 0,
  children,
  onLayout,
  style,
  pointerEvents = 'auto',
}: BottomSurfaceTransitionProps) {
  const motion = useMotionConfig();
  // Children stay mounted for the duration of the exit animation, then
  // unmount — the RN-feasible form of an unmount transition.
  const [rendered, setRendered] = React.useState(active);
  const renderedRef = React.useRef(active);
  const mountedRef = React.useRef(true);
  React.useEffect(() => () => {
    mountedRef.current = false;
  }, []);

  // 0 = fully below rest (hidden), 1 = at rest. Shared by enter and exit so
  // a mid-flight reversal retargets smoothly instead of restarting.
  const progress = useSharedValue(0);
  const heightSV = useSharedValue(0);

  React.useEffect(() => {
    if (active) {
      renderedRef.current = true;
      setRendered(true);
      progress.value = motion.isReducedMotion
        ? 1
        : withTiming(1, {
            duration: Motion.tier.deliberate,
            easing: Motion.easing.entrance,
          });
      return;
    }
    if (!renderedRef.current) return;
    if (motion.isReducedMotion) {
      progress.value = 0;
      renderedRef.current = false;
      setRendered(false);
      return;
    }
    progress.value = withTiming(
      0,
      { duration: Motion.tier.deliberate, easing: Motion.easing.exit },
      (finished) => {
        if (!finished) return;
        runOnJS(() => {
          if (!mountedRef.current) return;
          renderedRef.current = false;
          setRendered(false);
        })();
      },
    );
    // Shared values are stable across renders; `progress` is intentionally
    // not a dep (same contract SlideUpSurface used).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, motion.isReducedMotion]);

  const handleLayout = React.useCallback(
    (event: LayoutChangeEvent) => {
      heightSV.value = event.nativeEvent.layout.height;
      onLayout?.(event);
    },
    [heightSV, onLayout],
  );

  const animStyle = useAnimatedStyle(() => {
    const travel = heightSV.value > 0 ? heightSV.value : SLIDE_TRAVEL_FALLBACK;
    return {
      opacity: progress.value,
      transform: [{ translateY: (1 - progress.value) * travel }],
    };
  });

  return (
    <Reanimated.View
      style={[styles.anchor, { bottom: bottomInset }, animStyle, style]}
      pointerEvents={active ? pointerEvents : 'none'}
      // An exiting surface stays mounted for its animation but must leave
      // the accessibility tree immediately — same contract SheetContainer
      // applies to a closed sheet.
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      onLayout={handleLayout}
    >
      {rendered ? children : null}
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  anchor: {
    position: 'absolute',
    left: 0,
    right: 0,
    // Persistent bottom chrome — the same sticky rung the docks and the
    // previous SlideUpSurface dock already occupied.
    zIndex: ZIndex.sticky,
  },
});
