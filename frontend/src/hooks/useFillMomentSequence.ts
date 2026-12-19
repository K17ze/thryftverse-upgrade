import { useCallback } from 'react';
import { useSharedValue, useAnimatedStyle, withSequence, withTiming, Easing } from 'react-native-reanimated';
import { useReducedMotion } from './useReducedMotion';
import { FillMoment, Motion } from '../theme/motionTokens';

/**
 * The authored fill moment — the one scale grammar every like/save
 * affirmation and cancel shares across the app (G6 — TikTok U4 add/cancel,
 * §27.9). The affirmation earns the pop (crisp scale up, settle); the cancel
 * is the quiet reversal (quick deflate, no pop). Feedback weight matches
 * action significance, and the family is identical on every surface so a
 * like or a save reads as one grammar.
 *
 * Directional targets are the contract and live in ONE place —
 * `FillMoment` in the motion tokens (pinned by
 * feedEngagementControls.test.tsx): pop on affirm `[1.3, 1]`, deflate on
 * cancel `[0.85, 1]`. The double-tap heart burst peaks at the same affirm
 * scale (wave 91's unification), so nothing re-declares a target locally.
 * Durations and easing come from the shared motion tokens — do not re-tune
 * them per surface.
 *
 * Reduced motion collapses the moment to nothing: the state change alone
 * carries the meaning (§17). Haptics are deliberately NOT owned here —
 * punctuation is a separate concern with its own charter rules (§27.9).
 */
export function useFillMomentSequence() {
  const reducedMotionEnabled = useReducedMotion();
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const playFillMoment = useCallback(
    (affirming: boolean) => {
      if (reducedMotionEnabled) return;
      scale.value = affirming
        // Filling — quick scale pop with ease-out, then settle.
        ? withSequence(
            withTiming(FillMoment.affirmScale, { duration: Motion.duration.fast, easing: Easing.out(Easing.quad) }),
            withTiming(1, { duration: Motion.duration.fast, easing: Easing.inOut(Easing.quad) }),
          )
        // Unfilling — quick deflate, no pop.
        : withSequence(
            withTiming(FillMoment.cancelScale, { duration: Motion.duration.touch }),
            withTiming(1, { duration: Motion.duration.fast, easing: Easing.out(Easing.quad) }),
          );
    },
    [reducedMotionEnabled, scale],
  );

  return { scale, animatedStyle, playFillMoment };
}
