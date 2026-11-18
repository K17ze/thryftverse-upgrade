/**
 * DrawingGradientPicker tests — the adjustable contract on each gradient
 * bar. `accessibilityRole="adjustable"` is only honest if the bar answers
 * increment/decrement actions and announces its position; these cases pin
 * that down (a fresh bar steps from the midpoint, a bar already at the
 * edge clamps instead of going out of range, and `accessibilityValue.now`
 * reflects the step).
 *
 * Reanimated and react-native-gesture-handler are harness-mocked: shared
 * values are plain `{ value }` objects, `runOnJS` is a passthrough, and a
 * gesture's recorded callbacks are reachable via `gesture.handler()`.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { GestureDetector } from 'react-native-gesture-handler';
import { DrawingGradientPicker } from './DrawingGradientPicker';
import { gradientBarColorAt } from './drawingGradient';
import { toHexString } from '../../color/ColorMath';
import type { CreatorColor } from '../../color/ColorTypes';
import '../../../i18n/i18n';

vi.mock('../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: { textInverse: '#ffffff', textPrimary: '#000000' } }),
}));
vi.mock('../../../hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));
vi.mock('../../../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), selection: vi.fn() }),
}));
vi.mock('expo-linear-gradient', () => ({
  LinearGradient: (props: object) => React.createElement('linearGradient', props),
}));

function renderPicker() {
  const commits: CreatorColor[] = [];
  const changes: CreatorColor[] = [];
  let view!: TestRenderer.ReactTestRenderer;
  act(() => {
    view = TestRenderer.create(
      <DrawingGradientPicker
        onColorChange={(c) => changes.push(c)}
        onColorCommit={(c) => commits.push(c)}
      />,
    );
  });
  const spectrumBar = () =>
    view.root.findByProps({ accessibilityLabel: 'Spectrum color bar' });
  const fire = (actionName: 'increment' | 'decrement') =>
    act(() => spectrumBar().props.onAccessibilityAction({ nativeEvent: { actionName } }));
  return { view, commits, changes, spectrumBar, fire };
}

describe('DrawingGradientPicker — adjustable bars', () => {
  it('increment on a fresh bar steps from the midpoint and commits once', () => {
    const { commits, changes, spectrumBar, fire } = renderPicker();
    fire('increment');
    expect(commits).toEqual([gradientBarColorAt('spectrum', 0.55)]);
    expect(changes).toEqual([]);
    expect(spectrumBar().props.accessibilityValue).toMatchObject({ min: 0, max: 100, now: 55 });
    expect(spectrumBar().props.accessibilityValue.text).toBe('Spectrum 55 percent');
  });

  it('decrement at t=0 clamps instead of stepping out of range', () => {
    const { view, commits, spectrumBar, fire } = renderPicker();
    // Drag to the left edge first so the last position is exactly t=0.
    const detector = view.root.findAllByType(GestureDetector)[0]!;
    const handlers = (detector.props.gesture as { handler: () => Record<string, (e?: unknown) => void> }).handler();
    act(() => {
      spectrumBar().props.onLayout({ nativeEvent: { layout: { width: 200, height: 28 } } });
      handlers.onBegin?.({ x: 0 });
      handlers.onFinalize?.();
    });
    expect(commits).toEqual([gradientBarColorAt('spectrum', 0)]);
    fire('decrement');
    // Clamped: the step lands on 0 again — one more commit of the edge colour.
    expect(commits).toEqual([
      gradientBarColorAt('spectrum', 0),
      gradientBarColorAt('spectrum', 0),
    ]);
    expect(spectrumBar().props.accessibilityValue.now).toBe(0);
    expect(toHexString(commits[1]!)).toBe('#ff0000');
  });
});
