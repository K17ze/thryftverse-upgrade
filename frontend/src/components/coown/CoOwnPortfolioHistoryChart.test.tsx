/**
 * The portfolio valuation history chart, rendered. What is checked here is
 * the honesty contract the chart exists to keep:
 *
 *  - the quiet states (loading / unavailable / no series yet) say what is
 *    true and offer no range chips — there is nothing to range over;
 *  - a single real observation is a discrete mark, never a fabricated line;
 *  - a missed day breaks the line (the family's sparse-observation rule) —
 *    two observations three days apart render as two dots, never a line
 *    bridging the gap;
 *  - a null-marked day is skipped, never drawn as £0 — the same fail-closed
 *    rule the positions list applies to unpriced holdings;
 *  - the range selector offers the family grammar and the chart renders the
 *    REAL points within the selected window;
 *  - every money string (axis, readout, spoken summary) is drawn through
 *    the caller's renderer — one currency story for the whole screen.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { CoOwnPortfolioHistoryChart } from './CoOwnPortfolioHistoryChart';
import type { CoOwnPortfolioHistoryPoint } from '../../services/coOwnPortfolioHistory';

vi.mock('../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222222' }) }),
}));
vi.mock('../../utils/haptics', () => ({ haptics: { tap: vi.fn(), selection: vi.fn() } }));
vi.mock('@shopify/react-native-skia', () => ({
  Canvas: 'Canvas', Circle: 'Circle', Path: 'Path', Line: 'Line',
  LinearGradient: 'LinearGradient',
  vec: (x: number, y: number) => ({ x, y }),
  Skia: { Path: { Make: () => ({ moveTo: vi.fn(), lineTo: vi.fn(), close: vi.fn() }) } },
}));
vi.mock('../../i18n/useAppTranslation', async () => {
  const { appTranslationWithEnglish } = await import('../../__tests__/helpers/englishCopy');
  return appTranslationWithEnglish();
});

const DAY_MS = 24 * 60 * 60 * 1000;

function utcDate(offsetDays: number): string {
  return new Date(Date.now() + offsetDays * DAY_MS).toISOString().slice(0, 10);
}

function point(
  offsetDays: number,
  markedGbp: number | null,
): CoOwnPortfolioHistoryPoint {
  return {
    date: utcDate(offsetDays),
    markedGbp,
    costBasisGbp: 100,
    pricedPositions: markedGbp == null ? 0 : 1,
    positionCount: 1,
  };
}

const formatAmount = (value: number) => `£${value.toFixed(2)}`;

function render(props: Partial<React.ComponentProps<typeof CoOwnPortfolioHistoryChart>> = {}) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <CoOwnPortfolioHistoryChart
        points={[]}
        firstSnapshotDate={null}
        formatAmount={formatAmount}
        {...props}
      />,
    );
  });
  return tree;
}

function texts(tree: TestRenderer.ReactTestRenderer): string[] {
  return tree.root.findAllByType('Text' as never).map((node) => String(node.props.children));
}

function summaryLabel(tree: TestRenderer.ReactTestRenderer): string {
  const node = tree.root.findByProps({ accessibilityRole: 'text' });
  return String(node.props.accessibilityLabel);
}

function chipLabels(tree: TestRenderer.ReactTestRenderer): string[] {
  // Each chip surfaces as a composite + inner pressable layers sharing the
  // label; the set is the chips the reader actually sees.
  const labels = tree.root
    .findAllByProps({ accessibilityRole: 'button' })
    .map((node) => String(node.props.accessibilityLabel));
  return [...new Set(labels)];
}

describe('CoOwnPortfolioHistoryChart honest states', () => {
  it('says loading is loading, with nothing to range over', () => {
    const tree = render({ loading: true });
    expect(texts(tree)).toContain('Loading history');
    expect(chipLabels(tree)).toHaveLength(0);
    expect(tree.root.findAllByType('Path' as never)).toHaveLength(0);
    act(() => tree.unmount());
  });

  it('says the history is unavailable when the read failed', () => {
    const tree = render({ unavailable: true });
    expect(texts(tree)).toContain('History unavailable');
    expect(chipLabels(tree)).toHaveLength(0);
    act(() => tree.unmount());
  });

  it('with no snapshots yet, says the chart fills in as valuations are recorded', () => {
    const tree = render({});
    expect(texts(tree)).toContain('No history yet');
    expect(texts(tree).join(' ')).toContain('valued once a day');
    // No chips, no marks — the empty state draws nothing.
    expect(chipLabels(tree)).toHaveLength(0);
    expect(tree.root.findAllByType('Path' as never)).toHaveLength(0);
    expect(tree.root.findAllByType('Circle' as never)).toHaveLength(0);
    act(() => tree.unmount());
  });

  it('with one real valuation, draws a discrete mark and the first-snapshot anchor', () => {
    const tree = render({
      points: [point(0, 125)],
      firstSnapshotDate: utcDate(0),
    });
    // One observation is a dot, never a line: no Path is ever built.
    expect(tree.root.findAllByType('Circle' as never)).toHaveLength(1);
    expect(tree.root.findAllByType('Path' as never)).toHaveLength(0);
    // The anchor note names the first real snapshot — the history starts
    // where the data starts.
    expect(texts(tree).join(' ')).toContain('First valuation recorded');
    // The family's range grammar is offered once the series exists.
    expect(chipLabels(tree)).toHaveLength(5);
    act(() => tree.unmount());
  });

  it('with consecutive daily valuations, draws the real line and the since-anchor', () => {
    const tree = render({
      points: [point(-2, 100), point(-1, 110), point(0, 125)],
      firstSnapshotDate: utcDate(-2),
    });
    // A real multi-day run: area + stroke paths, no isolated dots.
    expect(tree.root.findAllByType('Path' as never)).toHaveLength(2);
    expect(tree.root.findAllByType('Circle' as never)).toHaveLength(0);
    expect(texts(tree).join(' ')).toContain('Daily valuations since');
    // The readout carries the latest real value through the caller's renderer.
    expect(texts(tree)).toContain('£125.00');
    act(() => tree.unmount());
  });

  it('breaks the line across a missed day — sparse marks, never an interpolated line', () => {
    // Two observations three days apart: the missed day is an honest gap.
    // Drawing a line across it would imply continuity the data does not hold.
    const tree = render({
      points: [point(-3, 100), point(0, 125)],
      firstSnapshotDate: utcDate(-3),
    });
    expect(tree.root.findAllByType('Circle' as never)).toHaveLength(2);
    expect(tree.root.findAllByType('Path' as never)).toHaveLength(0);
    act(() => tree.unmount());
  });

  it('skips a null-marked day — an unknown valuation is never drawn as £0', () => {
    // d-2 priced, d-1 unpriced (held but no mark), d0 priced. If the null
    // were drawn as 0, the three days would form one run and a line would
    // appear; skipping it leaves two isolated marks across a two-day gap.
    const tree = render({
      points: [point(-2, 100), point(-1, null), point(0, 125)],
      firstSnapshotDate: utcDate(-2),
    });
    expect(tree.root.findAllByType('Circle' as never)).toHaveLength(2);
    expect(tree.root.findAllByType('Path' as never)).toHaveLength(0);
    // The axis scales to the real marks only — a drawn-as-zero day would
    // drag the scale's floor to £0.00.
    expect(texts(tree)).not.toContain('£0.00');
    act(() => tree.unmount());
  });
});

describe('CoOwnPortfolioHistoryChart range selector', () => {
  it('offers the 1D/1W/1M/1Y/5Y grammar and renders the real points within the window', () => {
    const tree = render({
      points: Array.from({ length: 10 }, (_, i) => point(-(9 - i), 100 + i)),
      firstSnapshotDate: utcDate(-9),
    });

    // The family grammar: five chips, the family's spoken range vocabulary.
    const labels = chipLabels(tree);
    expect(labels).toHaveLength(5);
    expect(labels).toContain('Portfolio history range: one day');
    expect(labels).toContain('Portfolio history range: one week');
    expect(labels).toContain('Portfolio history range: one month');
    expect(labels).toContain('Portfolio history range: one year');
    expect(labels).toContain('Portfolio history range: five years');

    // Default window (1M) holds all ten days: the spoken summary spans the
    // first and last REAL valuations.
    expect(summaryLabel(tree)).toContain('£100.00');
    expect(summaryLabel(tree)).toContain('£109.00');

    // Switch to 1W: only the last week's days are real points in the
    // window — the day -9 figure is no longer claimed, the latest still is.
    const weekChip = tree.root
      .findAllByProps({ accessibilityLabel: 'Portfolio history range: one week' })[0];
    act(() => {
      weekChip.props.onPress();
    });
    expect(summaryLabel(tree)).toContain('£109.00');
    expect(summaryLabel(tree)).not.toContain('£100.00');
    act(() => tree.unmount());
  });

  it('says so when the selected window holds no valuations, and keeps the chips', () => {
    // A single older snapshot: the 1D window (default is 1M, so switch to
    // 1D) holds nothing real — the honest state says so; the chips stay so
    // the reader can widen the range.
    const tree = render({
      points: [point(-40, 100)],
      firstSnapshotDate: utcDate(-40),
    });
    const dayChip = tree.root
      .findAllByProps({ accessibilityLabel: 'Portfolio history range: one day' })[0];
    act(() => {
      dayChip.props.onPress();
    });
    expect(texts(tree)).toContain('No valuations in this range');
    expect(chipLabels(tree)).toHaveLength(5);
    expect(tree.root.findAllByType('Path' as never)).toHaveLength(0);
    act(() => tree.unmount());
  });
});
