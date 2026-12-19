/**
 * DoubleTapHeart burst — the shared affirm scale signature (wave 91).
 *
 * The app had two competing code-driven scale signatures for the affirm
 * moment: the shared `useFillMomentSequence` hook (1.3 pop / 0.85 deflate,
 * pinned by feedEngagementControls.test.tsx) and the double-tap heart burst,
 * which peaked at its own local 1.2. This test pins the unification: the
 * burst's scale-up and hold targets ARE `FillMoment.affirmScale` — the one
 * authored constant — and the old local 1.2 is gone. The burst keeps its own
 * envelope (grow, hold, fade — an overlay reveal, not a button settle); what
 * is shared is the peak, so one moment reads as one signature on every
 * surface.
 *
 * The sequence spy reads the fired targets directly (`withTiming` is a
 * passthrough, so a sequence's args are its target values) — the same
 * observation pattern lookCommentsFillMoment.test.tsx uses for the hook.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FillMoment } from '../theme/motionTokens';

// ── Harness ──
const h = vi.hoisted(() => ({ reducedMotion: false }));

// Sequence observation — the burst's targets. The affirm burst's first
// sequence is the scale envelope; a re-introduced local peak would show up
// here as a target that is not FillMoment.affirmScale.
const anim = vi.hoisted(() => ({
  withSequence: vi.fn((...values: unknown[]) => values),
  withDelay: vi.fn((_delay: number, value: unknown) => value),
}));

// The double-tap gesture's end callback, captured so the test can fire the
// affirm exactly the way the real gesture does.
const gestureEnd = vi.hoisted(() => ({ onEnd: null as null | (() => void) }));

vi.mock('react-native-reanimated', () => {
  const React = require('react');
  const Reanimated = {
    createAnimatedComponent: (component: unknown) => component,
    View: (props: Record<string, unknown>) => React.createElement('ReanimatedView', props),
  };
  return {
    __esModule: true,
    default: Reanimated,
    ...Reanimated,
    useSharedValue: (initial: unknown) => React.useRef({ value: initial }).current,
    useAnimatedStyle: (fn: unknown) => (typeof fn === 'function' ? (fn as () => unknown)() : {}),
    withTiming: (to: unknown) => to,
    withSequence: anim.withSequence,
    withDelay: anim.withDelay,
    runOnJS: (fn: unknown) => fn,
    // motionTokens builds its easing table from this export at module load —
    // every builder it probes must exist or the import crashes.
    Easing: {
      linear: (v: number) => v,
      ease: (v: number) => v,
      quad: (v: number) => v,
      cubic: (v: number) => v,
      sin: (v: number) => v,
      circle: (v: number) => v,
      exp: (v: number) => v,
      bounce: (v: number) => v,
      in: (fn: unknown) => fn,
      out: (fn: unknown) => fn,
      inOut: (fn: unknown) => fn,
      bezier: () => (v: number) => v,
      bezierFn: () => (v: number) => v,
      poly: () => (v: number) => v,
      elastic: () => (v: number) => v,
      back: () => (v: number) => v,
      steps: () => (v: number) => v,
    },
  };
});

vi.mock('react-native-gesture-handler', () => {
  const chain = {
    numberOfTaps: () => chain,
    onEnd: (callback: () => void) => {
      gestureEnd.onEnd = callback;
      return chain;
    },
  };
  return {
    Gesture: { Tap: () => chain },
    GestureDetector: ({ children }: { children?: React.ReactNode }) => children ?? null,
  };
});

vi.mock('../hooks/useReducedMotion', () => ({
  useReducedMotion: () => h.reducedMotion,
}));

vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(),
    patterns: { like: vi.fn(), save: vi.fn() },
  }),
}));

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: { dangerText: '#EF6461' }, isDark: true }),
}));

vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));

import { DoubleTapHeart } from '../components/DoubleTapHeart';

function renderHeart(isLiked = false) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <DoubleTapHeart isLiked={isLiked} onLike={vi.fn()}>
        {null}
      </DoubleTapHeart>,
    );
  });
  return tree;
}

describe('DoubleTapHeart — the burst peaks at the shared affirm scale', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    gestureEnd.onEnd = null;
    h.reducedMotion = false;
  });

  it('the affirm burst scales to FillMoment.affirmScale — the hook\'s constant, not a local peak', () => {
    renderHeart(false);
    expect(gestureEnd.onEnd).toBeTruthy();

    act(() => { gestureEnd.onEnd!(); });

    // The first recorded sequence is the heart's scale envelope: grow to the
    // peak, hold, fade. The peak is the shared constant.
    const scaleSequence = anim.withSequence.mock.calls[0];
    expect(scaleSequence[0]).toBe(FillMoment.affirmScale);
    expect(scaleSequence[1]).toBe(FillMoment.affirmScale);
    // The old local peak is gone — the burst no longer carries its own 1.2.
    expect(scaleSequence).not.toContain(1.2);
  });

  it('the shared constant is still the pinned contract value (1.3)', () => {
    // feedEngagementControls.test.tsx pins [1.3, 1] through the hook; this
    // lock keeps the two seams honest — the burst and the hook read the same
    // published number.
    expect(FillMoment.affirmScale).toBe(1.3);
    expect(FillMoment.cancelScale).toBe(0.85);
  });

  it('a cancel fires no burst — the affirm-only rule survives the unification', () => {
    renderHeart(true);
    act(() => { gestureEnd.onEnd!(); });
    expect(anim.withSequence).not.toHaveBeenCalled();
  });

  it('reduced motion collapses the burst to nothing', () => {
    h.reducedMotion = true;
    renderHeart(false);
    act(() => { gestureEnd.onEnd!(); });
    expect(anim.withSequence).not.toHaveBeenCalled();
  });
});