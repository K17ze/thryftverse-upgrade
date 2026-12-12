import { useMemo } from 'react';
import { Motion, REDUCED_SPRING, REDUCED_TIMING } from '../theme/motionTokens';
import { useReducedMotion } from './useReducedMotion';

/**
 * Returns motion configs adjusted for the user's reduced-motion preference.
 *
 * When reduced motion is enabled (iOS Settings → Accessibility → Motion →
 * Reduce Motion, or Android equivalent), all durations collapse to 0 and
 * springs become critically damped so elements settle instantly without
 * visible travel (AGENTS.md §17, §27.2).
 *
 * The returned `spring` object always has the same named configs
 * (`tap`, `press`, `entrance`, …) so callers can destructure or index
 * without branching on the reduced-motion state.
 *
 * Standardized transitions (audit §Motion architecture):
 *   - FadeInDown for list items  → `transitions.listItem`
 *   - slide for sheets           → `transitions.sheet`
 *   - spring for interactive feedback → `spring.*`
 */
export function useMotionConfig() {
  const reducedMotion = useReducedMotion();

  return useMemo(() => {
    // Collapse by KEY SET, not by enumeration: a hand-listed reduced branch drifts
    // the moment a token is added. The previous hand-listed version left
    // `spring.sheetFlagship` and four durations (snapToGuide, layerLift, railSwap,
    // deleteDismiss) uncollapsed, so reduced-motion users still got that motion.
    const spring = reducedMotion
      ? (Object.fromEntries(
          Object.keys(Motion.spring).map((name) => [name, REDUCED_SPRING]),
        ) as unknown as typeof Motion.spring)
      : Motion.spring;

    // Transitions collapse to instant (duration 0) under reduced motion,
    // but keep their easing so callers that branch on duration still get a
    // valid config. Travel values are zeroed so nothing visibly moves.
    const transitions = reducedMotion
      ? {
          listItem: { ...Motion.transitions.listItem, duration: Motion.duration.instant, translateY: 0 },
          sheet: { ...Motion.transitions.sheet, duration: Motion.duration.instant, translateY: 0 },
          tabSwitch: { ...Motion.transitions.tabSwitch, duration: Motion.duration.instant, translateX: 0 },
          crossfade: { ...Motion.transitions.crossfade, duration: Motion.duration.instant },
          mediaLoad: { ...Motion.transitions.mediaLoad, duration: Motion.duration.instant },
          // Segment switch keeps its identity as a fade (travel zeroed);
          // the peek settles with no scale travel at all.
          segmentSwitch: { ...Motion.transitions.segmentSwitch, duration: Motion.duration.instant, translateX: 0 },
          peek: { ...Motion.transitions.peek, duration: Motion.duration.instant, scaleFrom: 1 },
        }
      : Motion.transitions;

    return {
      duration: reducedMotion
        ? (Object.fromEntries(
            Object.keys(Motion.duration).map((name) => [name, 0]),
          ) as unknown as typeof Motion.duration)
        : Motion.duration,
      // Tiers collapse to instant (0ms) under reduced motion so every
      // surface that references a tier settles instantly without travel.
      tier: reducedMotion
        ? { instant: 0, micro: 0, deliberate: 0 }
        : Motion.tier,
      spring,
      transitions,
      stagger: reducedMotion
        ? { fast: 0, normal: 0, slow: 0, maxItems: 0 }
        : Motion.stagger,
      gestures: Motion.gestures,
      mapping: Motion.mapping,
      // Timing config for withTiming calls. This used to be REDUCED_TIMING in
      // BOTH branches, so every consumer that passed `motionConfig.timing` to
      // withTiming — LookSourceTray's expand height, content opacity, chevron and
      // sheet background are four live examples — snapped instantly for users who
      // had NOT asked for reduced motion. A withTiming config must carry a
      // duration when motion is allowed.
      timing: reducedMotion
        ? REDUCED_TIMING
        : { duration: Motion.duration.normal, easing: Motion.easing.entrance },
      // Convenience: true when full motion is allowed. Use to gate decorative
      // animation (shimmer, parallax) without branching on duration === 0.
      isEnabled: !reducedMotion,
      isReducedMotion: reducedMotion,
    };
  }, [reducedMotion]);
}
