import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { CoOwnCandleChart, type CoOwnCandleChartProps } from './CoOwnCandleChart';

vi.mock('../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222222' }) }),
}));
vi.mock('../../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../../utils/haptics', () => ({ haptics: { selection: vi.fn(), tap: vi.fn() } }));
vi.mock('react-native', async (importOriginal) => ({
  ...await importOriginal<typeof import('react-native')>(),
  PanResponder: { create: () => ({ panHandlers: {} }) },
}));
vi.mock('@shopify/react-native-skia', () => ({
  Canvas: 'Canvas', Circle: 'Circle', Rect: 'Rect', Path: 'Path', Line: 'Line',
  LinearGradient: 'LinearGradient', DashPathEffect: 'DashPathEffect',
  vec: (x: number, y: number) => ({ x, y }),
  Skia: { Path: { Make: () => ({ moveTo: vi.fn(), lineTo: vi.fn(), close: vi.fn() }) } },
}));

const from = Date.parse('2026-11-19T09:00:00.000Z');
const hour = 3_600_000;
const prices: CoOwnCandleChartProps['candles'] = [
  { t: from, o: 10, h: 12, l: 9, c: 11, v: 5 },
  { t: from + hour * 3, o: 13, h: 14, l: 12, c: 14, v: 3 },
];
const input: CoOwnCandleChartProps = {
  candles: prices, range: '1D', chartType: 'line', onRangeChange: vi.fn(), showVolume: false,
  window: { from, to: from + hour * 5, bucketMs: hour },
};

const adjustment = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll((node) => node.props.accessibilityRole === 'adjustable')[0];

describe('Co-Own price history readout', () => {
  it('keeps sparse points discrete and gates the current-price ray by execution time', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<CoOwnCandleChart {...input} lastPrice={13} lastPriceAt="2026-11-19T08:00:00.000Z" />); });
    expect(tree.root.findAllByType('Circle' as never)).toHaveLength(2);
    expect(tree.root.findAllByType('DashPathEffect' as never)).toHaveLength(0);
    act(() => tree.update(<CoOwnCandleChart {...input} lastPrice={13} lastPriceAt="2026-11-19T10:35:00.000Z" />));
    expect(tree.root.findAllByType('DashPathEffect' as never)).toHaveLength(1);
    act(() => tree.unmount());
  });

  it('keeps the authoritative last quote visible when the selected window is historical', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <CoOwnCandleChart
          {...input}
          lastPrice={13}
          lastPriceAt="2026-11-18T10:35:00.000Z"
        />,
      );
    });
    const lastQuote = tree.root.findAll((node) => node.props.children === 'Last');
    expect(lastQuote.length).toBeGreaterThanOrEqual(1);
    expect(tree.root.findAll((node) => String(node.props.children ?? '').includes('13.00')).length).toBeGreaterThanOrEqual(1);
    act(() => tree.unmount());
  });

  it('announces the selected bar and clears stale selection when the range changes', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<CoOwnCandleChart {...input} />); });
    act(() => adjustment(tree).props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    expect(adjustment(tree).props.accessibilityLabel).toContain('close 11.00');
    act(() => adjustment(tree).props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    expect(adjustment(tree).props.accessibilityLabel).toContain('close 14.00');
    act(() => tree.update(<CoOwnCandleChart {...input} range="1W" />));
    expect(adjustment(tree).props.accessibilityValue.now).toBeUndefined();
    act(() => tree.unmount());
  });
});
