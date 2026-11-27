import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { Text } from 'react-native';
import { BottomSurfaceTransition } from './BottomSurfaceTransition';

/**
 * BottomSurfaceTransition — the shared bottom-surface enter/exit motion.
 *
 * The reanimated + motion-token mocks below make the animation contract
 * observable: `withTiming` records its config instead of playing, so the
 * test asserts the exact duration/easing pair the surfaces ship, and the
 * exit completion callback is invoked manually to prove children stay
 * mounted through the exit leg and unmount only on completion.
 */
const motionHarness = vi.hoisted(() => ({ isReducedMotion: false }));
const reanimatedHarness = vi.hoisted(() => ({
  withTiming: vi.fn((_value: unknown, _config?: unknown, callback?: (finished?: boolean) => void) => {
    reanimatedHarness.lastTimingCallback = callback;
    return _value;
  }),
  lastTimingCallback: undefined as ((finished?: boolean) => void) | undefined,
}));

vi.mock('../../hooks/useMotionConfig', () => ({
  useMotionConfig: () => ({ isReducedMotion: motionHarness.isReducedMotion }),
}));

// Sentinel easing values — the component must forward Motion.easing.*
// verbatim into withTiming; asserting the sentinels proves the wiring
// without depending on Reanimated's curve implementations.
vi.mock('../../theme/motionTokens', () => ({
  Motion: {
    tier: { deliberate: 280 },
    easing: { entrance: 'EASE_ENTRANCE_SENTINEL', exit: 'EASE_EXIT_SENTINEL' },
  },
}));

vi.mock('react-native-reanimated', async () => {
  const ReactRuntime = await import('react');
  const React = ReactRuntime.default;
  const createMock = (name: string) =>
    React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      React.createElement(name, { ref, ...props }),
    );
  return {
    default: { View: createMock('ReanimatedView') },
    useSharedValue: (initial: unknown) => React.useRef({ value: initial }).current,
    useAnimatedStyle: () => ({}),
    withTiming: reanimatedHarness.withTiming,
    runOnJS: (fn: (...args: unknown[]) => unknown) => fn,
  };
});

function surface(active: boolean) {
  return (
    <BottomSurfaceTransition active={active} bottomInset={10}>
      <Text testID="surface-child">dock</Text>
    </BottomSurfaceTransition>
  );
}

function childCount(renderer: TestRenderer.ReactTestRenderer) {
  // The RN test surface's Text is a forwardRef composite over a 'Text' host
  // element and both carry the testID prop — count host nodes only.
  return renderer.root.findAll(
    (node) => typeof node.type === 'string' && node.props?.testID === 'surface-child',
  ).length;
}

function wrapper(renderer: TestRenderer.ReactTestRenderer) {
  return renderer.root.findAll((node) => String(node.type) === 'ReanimatedView')[0];
}

describe('BottomSurfaceTransition', () => {
  beforeEach(() => {
    motionHarness.isReducedMotion = false;
    reanimatedHarness.withTiming.mockClear();
    reanimatedHarness.lastTimingCallback = undefined;
  });

  it('mounts children on an active surface and plays the deliberate/entrance spec', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(surface(true)); });
    expect(childCount(renderer)).toBe(1);
    expect(reanimatedHarness.withTiming).toHaveBeenCalledWith(
      1,
      { duration: 280, easing: 'EASE_ENTRANCE_SENTINEL' },
    );
    await act(async () => renderer.unmount());
  });

  it('keeps an inactive surface unmounted and touch-proof', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(surface(false)); });
    expect(childCount(renderer)).toBe(0);
    expect(reanimatedHarness.withTiming).not.toHaveBeenCalled();
    expect(wrapper(renderer).props.pointerEvents).toBe('none');
    await act(async () => renderer.unmount());
  });

  it('keeps children mounted through the exit leg, then unmounts on completion', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(surface(true)); });
    await act(async () => { renderer.update(surface(false)); });

    // Exit animation was requested with the deliberate/exit pair…
    expect(reanimatedHarness.withTiming).toHaveBeenLastCalledWith(
      0,
      { duration: 280, easing: 'EASE_EXIT_SENTINEL' },
      expect.any(Function),
    );
    // …and the surface is still mounted + untouchable while it plays.
    expect(childCount(renderer)).toBe(1);
    expect(wrapper(renderer).props.pointerEvents).toBe('none');

    // A superseded exit (surface re-activated mid-flight) must not unmount.
    await act(async () => { reanimatedHarness.lastTimingCallback?.(false); });
    expect(childCount(renderer)).toBe(1);

    // Completion unmounts the surface.
    await act(async () => { reanimatedHarness.lastTimingCallback?.(true); });
    expect(childCount(renderer)).toBe(0);
    await act(async () => renderer.unmount());
  });

  it('activating a surface mounts children and retargets the shared value', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(surface(false)); });
    await act(async () => { renderer.update(surface(true)); });
    expect(childCount(renderer)).toBe(1);
    expect(reanimatedHarness.withTiming).toHaveBeenLastCalledWith(
      1,
      { duration: 280, easing: 'EASE_ENTRANCE_SENTINEL' },
    );
    await act(async () => renderer.unmount());
  });

  it('collapses to instant mount/unmount under reduced motion', async () => {
    motionHarness.isReducedMotion = true;
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(surface(false)); });
    await act(async () => { renderer.update(surface(true)); });
    expect(childCount(renderer)).toBe(1);
    expect(reanimatedHarness.withTiming).not.toHaveBeenCalled();

    await act(async () => { renderer.update(surface(false)); });
    expect(childCount(renderer)).toBe(0);
    expect(reanimatedHarness.withTiming).not.toHaveBeenCalled();
    await act(async () => renderer.unmount());
  });
});
