import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { CoOwnDepthChart } from './CoOwnDepthChart';

vi.mock('../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222222' }) }),
}));
vi.mock('@shopify/react-native-skia', () => ({
  Canvas: 'Canvas', Path: 'Path', Line: 'Line', Circle: 'Circle', LinearGradient: 'LinearGradient',
  vec: (x: number, y: number) => ({ x, y }),
  Skia: { Path: { Make: () => ({ moveTo: vi.fn(), lineTo: vi.fn(), close: vi.fn() }) } },
}));

const bids = [{ price: 10, cumulativeUnits: 2, orderCount: 1 },
  { price: 9, cumulativeUnits: 7, orderCount: 1 }];
const asks = [{ price: 12, cumulativeUnits: 3, orderCount: 1 },
  { price: 13, cumulativeUnits: 8, orderCount: 1 }];

describe('CoOwnDepthChart', () => {
  it('shows a one-sided book without describing its best price as a midpoint', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<CoOwnDepthChart bids={bids} asks={[]} />); });
    const summary = tree.root.findByProps({ accessibilityRole: 'text' }).props.accessibilityLabel as string;
    expect(summary).toContain('best bid 10.00 GBP, total bid depth 7 units');
    expect(summary).not.toContain('mid price');
    expect(tree.root.findAllByType('Line' as never)).toHaveLength(0);
    expect(tree.root.findAllByType('Path' as never)).toHaveLength(2);
    act(() => tree.unmount());
  });

  it('reports the midpoint for a two-sided book without inventing depth at the last trade', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<CoOwnDepthChart bids={bids} asks={asks} lastPrice={12.5} />); });
    const summary = tree.root.findByProps({ accessibilityRole: 'text' }).props.accessibilityLabel as string;
    expect(summary).toContain('mid price 11.00 GBP');
    expect(summary).toContain('best ask 12.00 GBP, total ask depth 8 units');
    expect(summary).toContain('last trade 12.50 GBP');
    expect(tree.root.findAllByType('Line' as never)).toHaveLength(1);
    act(() => tree.unmount());
  });

  it('retains an ask-only book and uses an empty message only when neither side exists', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<CoOwnDepthChart bids={[]} asks={asks} />); });
    const summary = tree.root.findByProps({ accessibilityRole: 'text' }).props.accessibilityLabel as string;
    expect(summary).toContain('best ask 12.00 GBP, total ask depth 8 units');
    expect(summary).not.toContain('mid price');
    act(() => { tree.update(<CoOwnDepthChart bids={[]} asks={[]} />); });
    expect(tree.root.findAllByProps({ children: 'No depth data' }).length).toBeGreaterThan(0);
    act(() => tree.unmount());
  });

  it('marks a single actual price level without inventing a price range', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<CoOwnDepthChart bids={[bids[0]]} asks={[]} />); });
    expect(tree.root.findAllByType('Circle' as never)).toHaveLength(1);
    act(() => tree.unmount());
  });
});
