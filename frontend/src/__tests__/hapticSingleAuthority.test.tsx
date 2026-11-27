/**
 * One haptic authority.
 *
 * The app used to carry three haptic layers with three different accessibility
 * policies, and the compound patterns the app actually fires (`patterns.save`,
 * `patterns.like`, `patterns.purchaseComplete`) were built on the superseded
 * legacy module rather than the one the grammar document names as the source of
 * truth. The consequences were user-visible, not stylistic:
 *
 *   - Reduce Motion was read from the OS only, so the in-app accessibility
 *     toggle reduced animation but left every haptic in place.
 *   - `platform/haptics/useHaptics.ts` suppressed outcome haptics under Reduce
 *     Motion, while the other two layers kept them — the same failed action or
 *     completed purchase either informed the user or did not, depending on which
 *     primitive the surface author imported.
 *   - Legacy call sites warned on the console where haptics did not exist.
 *
 * These tests hold the fixed shape: `platform/haptics/hapticGate.ts` decides
 * once, `platform/haptics/hapticVocabulary.ts` fires once, and the two older
 * entry points are views over it.
 */

import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The engine boundary. Everything the app fires reaches native haptics through
 * these methods, so observing them is observing what the user would feel.
 */
const engine = vi.hoisted(() => ({
  triggerImpact: vi.fn(),
  triggerNotification: vi.fn(),
  triggerSelection: vi.fn(),
  confirm: vi.fn(),
  reject: vi.fn(),
  gestureStart: vi.fn(),
  gestureEnd: vi.fn(),
  segmentTick: vi.fn(),
  toggleOn: vi.fn(),
  toggleOff: vi.fn(),
  increment: vi.fn(),
  decrement: vi.fn(),
  successCelebration: vi.fn(),
  errorShake: vi.fn(),
}));

vi.mock('../platform/haptics/HapticsEngine', () => ({ HapticsEngine: engine }));

import {
  isReducedMotion,
  setAppReducedMotion,
} from '../platform/haptics/hapticGate';
import {
  HapticPatterns,
  HapticVocabulary,
} from '../platform/haptics/hapticVocabulary';
import { useHaptic } from '../hooks/useHaptic';
import { useHaptics } from '../platform/haptics/useHaptics';
import { haptics, HapticType, triggerHaptic } from '../utils/haptics';
import {
  AccessibilityPreferencesProvider,
  useAccessibilityPreferences,
} from '../context/AccessibilityPreferencesContext';

/**
 * Mount a tree, let its effects run, and let anything they start settle —
 * the preferences provider hydrates from storage on mount, and that promise
 * has to land inside `act` rather than after the test ends.
 */
async function renderTree(
  element: React.ReactElement,
): Promise<TestRenderer.ReactTestRenderer> {
  let tree: TestRenderer.ReactTestRenderer | undefined;
  await act(async () => {
    tree = TestRenderer.create(element);
  });
  return tree!;
}

/**
 * Unmount inside `act` so no update is left to land after the assertions.
 */
async function unmount(tree: TestRenderer.ReactTestRenderer): Promise<void> {
  await act(async () => {
    tree.unmount();
  });
}

const impactCalls = () => engine.triggerImpact.mock.calls.map((c) => c[0]);
const notificationCalls = () => engine.triggerNotification.mock.calls.map((c) => c[0]);

beforeEach(() => {
  vi.useFakeTimers();
  setAppReducedMotion(false);
  for (const fn of Object.values(engine)) fn.mockClear();
});

afterEach(() => {
  // The gate is module state; never leak a preference into the next file.
  setAppReducedMotion(false);
  vi.useRealTimers();
});

describe('one vocabulary: both entry points produce the same touch', () => {
  it('routes the legacy helper and the canonical hook to the same engine call', () => {
    haptics.tap();
    useHaptic().light();
    expect(impactCalls()).toEqual(['light', 'light']);

    haptics.press();
    useHaptic().medium();
    expect(impactCalls().filter((style) => style === 'medium')).toHaveLength(2);

    haptics.selection();
    useHaptic().selection();
    expect(engine.triggerSelection).toHaveBeenCalledTimes(2);

    haptics.success();
    useHaptic().success();
    expect(notificationCalls()).toEqual(['success', 'success']);
  });

  it('resolves a legacy HapticType through the same vocabulary', async () => {
    await triggerHaptic(HapticType.HEAVY);
    expect(impactCalls()).toEqual(['heavy']);
  });

  it('is referentially stable, so it is safe in a dependency array or a worklet', () => {
    expect(useHaptic()).toBe(HapticVocabulary);
    expect(useHaptic()).toBe(useHaptic());
  });
});

describe('one gate: Reduce Motion is honoured by every entry point', () => {
  it('drops punctuation and keeps result signals through the legacy adapter', () => {
    setAppReducedMotion(true);

    haptics.tap();
    haptics.press();
    haptics.heavyPress();
    haptics.selection();
    expect(engine.triggerImpact).not.toHaveBeenCalled();
    expect(engine.triggerSelection).not.toHaveBeenCalled();

    haptics.success();
    haptics.error();
    haptics.warning();
    expect(notificationCalls()).toEqual(['success', 'error', 'warning']);
  });

  it('drops punctuation and keeps result signals through the canonical hook', () => {
    setAppReducedMotion(true);
    const haptic = useHaptic();

    haptic.light();
    haptic.medium();
    haptic.heavy();
    haptic.selection();
    expect(engine.triggerImpact).not.toHaveBeenCalled();
    expect(engine.triggerSelection).not.toHaveBeenCalled();

    haptic.success();
    haptic.warning();
    expect(notificationCalls()).toEqual(['success', 'warning']);
  });

  it('no longer swallows outcome signals in the primitives layer', async () => {
    setAppReducedMotion(true);

    let api: ReturnType<typeof useHaptics> | null = null;
    function Probe() {
      api = useHaptics();
      return null;
    }
    const tree = await renderTree(<Probe />);
    await unmount(tree);

    api!.impact('light');
    api!.toggleOn();
    expect(engine.triggerImpact).not.toHaveBeenCalled();
    expect(engine.toggleOn).not.toHaveBeenCalled();

    api!.notification('error');
    api!.successCelebration();
    expect(notificationCalls()).toEqual(['error']);
    expect(engine.successCelebration).toHaveBeenCalledTimes(1);
  });

  it('degrades a compound pattern to its meaning instead of erasing it', () => {
    setAppReducedMotion(true);

    HapticPatterns.purchaseComplete();
    expect(engine.triggerImpact).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(notificationCalls()).toEqual(['success']);
  });

  it('still plays the full sequence when the user has not asked for calm', () => {
    HapticPatterns.purchaseComplete();
    expect(impactCalls()).toEqual(['medium']);
    vi.advanceTimersByTime(200);
    expect(notificationCalls()).toEqual(['success']);
  });
});

describe('the in-app accessibility setting reaches haptics', () => {
  it('publishes reducedMotion into the gate, as useReducedMotion already does for motion', async () => {
    expect(isReducedMotion()).toBe(false);

    function Toggle() {
      const { setReducedMotion } = useAccessibilityPreferences();
      React.useEffect(() => {
        setReducedMotion(true);
      }, [setReducedMotion]);
      return null;
    }
    const tree = await renderTree(
      <AccessibilityPreferencesProvider>
        <Toggle />
      </AccessibilityPreferencesProvider>,
    );

    expect(isReducedMotion()).toBe(true);

    // And the setting actually changes what a user feels, not just what a hook
    // reports: the same tap that fired above is now silent.
    haptics.tap();
    expect(engine.triggerImpact).not.toHaveBeenCalled();
    haptics.success();
    expect(notificationCalls()).toEqual(['success']);

    await unmount(tree);
  });
});

describe('the grammar stays closed', () => {
  it('does not re-admit a celebration word into the adapter', () => {
    const adapter = haptics as Record<string, unknown>;
    // `save` as a success notification and `like` as a medium impact are both
    // celebration-grade feedback for what AGENTS.md §27.9 classes as S1. Those
    // moments belong to `HapticPatterns`, which is where they already live; the
    // adapter carries intensities, not product meanings.
    for (const word of ['save', 'like', 'bundleAdd', 'glassTap', 'auctionTick', 'coOwnPulse']) {
      expect(adapter[word]).toBeUndefined();
    }
    expect(typeof HapticPatterns.save).toBe('function');
    expect(typeof HapticPatterns.like).toBe('function');
  });
});
