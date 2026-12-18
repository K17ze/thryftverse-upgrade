/**
 * The augmentation contract on the insights tab: the performance-history
 * time series and the cost-vs-value comparison coexist. The time series
 * augments; it never replaces — the comparison is the zero-history truth
 * and stays on the tab whatever the series holds, including when the
 * history read fails outright.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { PortfolioInsightsTab } from './PortfolioInsightsTab';
import type { CoOwnPositionVM, CoOwnPortfolioSummary } from '../../services/coOwnPortfolio';
import type { CoOwnPortfolioHistory } from '../../services/coOwnPortfolioHistory';

vi.mock('../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222222' }) }),
}));
vi.mock('../common/AppIcon', () => ({ AppIcon: () => null }));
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

const position: CoOwnPositionVM = {
  assetId: 'asset_1',
  listingId: '',
  issuerId: '',
  title: 'Snapshot Asset',
  imageUrl: null,
  unitsOwned: 10,
  totalUnits: 0,
  ownershipPct: 0,
  unitPriceGbp: 12.5,
  unitPriceStable: 12.5,
  settlementMode: 'ONEZE',
  currentValueGbp: 125,
  markedValueGbp: 125,
  estimatedSaleProceedsGbp: null,
  saleDepthUnits: 0,
  avgEntryPriceGbp: 10,
  realizedPnlGbp: null,
  unrealizedPnlGbp: 25,
  availableUnits: 10,
  sellableUnits: 10,
  isOpen: true,
  status: 'open',
  createdAt: '',
};

const summary: CoOwnPortfolioSummary = {
  totalValueGbp: 125,
  totalUnits: 10,
  totalUnrealizedGbp: 25,
  totalRealizedGbp: null,
  positionCount: 1,
};

const history: CoOwnPortfolioHistory = {
  points: [
    { date: utcDate(-1), markedGbp: 110, costBasisGbp: 100, pricedPositions: 1, positionCount: 1 },
    { date: utcDate(0), markedGbp: 125, costBasisGbp: 100, pricedPositions: 1, positionCount: 1 },
  ],
  firstSnapshotDate: utcDate(-1),
  lastSnapshotDate: utcDate(0),
};

const formatAmount = (value: number) => `£${value.toFixed(2)}`;

function renderTab(overrides: Partial<React.ComponentProps<typeof PortfolioInsightsTab>> = {}) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <PortfolioInsightsTab
        summary={summary}
        positions={[position]}
        totalCostBasisGbp={100}
        performers={{ best: null, worst: null }}
        allocationBars={[]}
        classBars={[]}
        issuerBands={[]}
        watchlistCount={0}
        formatFromFiat={(value: number) => `£${value.toFixed(2)}`}
        formatAmount={formatAmount}
        allocationExpanded={false}
        onToggleAllocation={() => undefined}
        onPositionPress={() => undefined}
        onOpenWatchlist={() => undefined}
        history={history}
        historyLoading={false}
        historyError={false}
        {...overrides}
      />,
    );
  });
  return tree;
}

function texts(tree: TestRenderer.ReactTestRenderer): string[] {
  return tree.root.findAllByType('Text' as never).map((node) => String(node.props.children));
}

describe('PortfolioInsightsTab — history augments, never replaces', () => {
  it('renders the performance history AND the cost-vs-value comparison together', () => {
    const tree = renderTab();
    const all = texts(tree).join(' ');
    // The time-series anchor...
    expect(all).toContain('Performance history');
    // ...and the zero-history truth beside it, with its honest numbers.
    expect(all).toContain('Cost vs value');
    expect(all).toContain('Cost basis');
    expect(texts(tree)).toContain('£100.00');
    expect(texts(tree)).toContain('£125.00');
    act(() => tree.unmount());
  });

  it('keeps the cost-vs-value comparison when the history read failed', () => {
    const tree = renderTab({ history: null, historyError: true });
    const all = texts(tree).join(' ');
    // The section degrades honestly...
    expect(all).toContain('History unavailable');
    // ...and the comparison it augments is untouched.
    expect(all).toContain('Cost vs value');
    expect(all).toContain('Cost basis');
    act(() => tree.unmount());
  });

  it('renders the accumulating empty state without disturbing the comparison', () => {
    const tree = renderTab({ history: null, historyLoading: false });
    const all = texts(tree).join(' ');
    expect(all).toContain('No history yet');
    expect(all).toContain('Cost vs value');
    act(() => tree.unmount());
  });
});
