/**
 * GestureBadge — transient transform-value pill.
 *
 * What this guards (the two things this surface owns):
 *  1. The dismiss grammar is "hold, then fade", not "fade on gesture end".
 *     Instagram's rotation pill (PillDegreeLabelManager.setDegree — REA on
 *     Instagram 454.0.0.54.77) schedules a 750 ms delayed hide when the value
 *     neutralises and cancels it (Handler.removeMessages) whenever the value
 *     changes again, so the final number stays readable after the finger lifts.
 *     The badge must schedule that delayed hide on gesture end, cancel it when
 *     a new gesture arrives, and clear it on unmount so no timer leaks.
 *  2. The pill rides the canonical on-media chip (ScrimChrome.chip), never a
 *     themed surface token that flips light/dark over the media.
 *
 * The hide is driven by a setTimeout, so the behaviour is observed through the
 * fake-timer queue rather than Reanimated opacity (the test double's shared
 * values are stable, but the animated style is not asserted here).
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { Text } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import { GestureBadge } from '../GestureBadge';
import { ScrimChrome } from '../../shared/scrimChrome';

// react-native-reanimated is mocked globally (src/__tests__/setup.ts) with the
// full Easing/motion-token shapes; the hold behaviour is observed through the
// fake-timer queue, so no per-file reanimated double is needed here.
vi.mock('../../../hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));
vi.mock('../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: { scrimTextPrimary: '#FFFFFF', mediaOverlayScrim: 'rgba(0,0,0,0.6)' },
    isDark: false,
  }),
}));
vi.mock('../../../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

const shared = (value: number) => ({ value }) as SharedValue<number>;

function render(badgeText: string | null) {
  let tree!: TestRenderer.ReactTestRenderer;
  const element = (text: string | null) => (
    <GestureBadge
      badgeText={text}
      positionXSv={shared(50)}
      positionYSv={shared(50)}
    />
  );
  act(() => { tree = TestRenderer.create(element(badgeText)); });
  const update = (text: string | null) => act(() => { tree.update(element(text)); });
  return { tree, update };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('GestureBadge dismiss grammar — hold, then fade', () => {
  it('schedules a delayed hide when the gesture ends instead of vanishing instantly', () => {
    const { update } = render('120%');
    // Showing a value never arms a hide.
    expect(vi.getTimerCount()).toBe(0);
    // Gesture end (badgeText → null) arms the hold-then-fade hide.
    update(null);
    expect(vi.getTimerCount()).toBe(1);
    // The hide lands after the hold window, not before it.
    act(() => { vi.advanceTimersByTime(749); });
    expect(vi.getTimerCount()).toBe(1);
    act(() => { vi.advanceTimersByTime(1); });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels the pending hide when a new gesture arrives mid-hold', () => {
    const { update } = render('120%');
    update(null);
    expect(vi.getTimerCount()).toBe(1);
    // A new value before the hide fires cancels it (the IG removeMessages beat).
    update('80%');
    expect(vi.getTimerCount()).toBe(0);
    act(() => { vi.advanceTimersByTime(2000); });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears a pending hide on unmount so no timer leaks', () => {
    const { tree, update } = render('120%');
    update(null);
    expect(vi.getTimerCount()).toBe(1);
    act(() => { tree.unmount(); });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('GestureBadge on-media chip grammar', () => {
  it('renders the pill on the canonical ScrimChrome chip and shows the live value', () => {
    const { tree } = render('45°');
    // The pill backplate is the fixed on-media chip — not a themed token.
    const chipNodes = tree.root.findAll((node) => {
      const style = node.props?.style;
      return Array.isArray(style)
        && style.some((s) => s && s.backgroundColor === ScrimChrome.chip);
    });
    expect(chipNodes.length).toBeGreaterThan(0);
    // The live gesture value is rendered (the held final number).
    const label = tree.root.findAllByType(Text)[0];
    expect(label.props.children).toBe('45°');
    act(() => { tree.unmount(); });
  });
});
