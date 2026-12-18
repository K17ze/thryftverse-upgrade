/**
 * coOwnPortfolioDistributions — the Phase-3 portfolio fields fed by real
 * data (2026-12-18 truthfulness wave).
 *
 * `totalDistributionsGbp` was declared optional and never populated — the
 * Distributions earnings row in PortfolioPnlSection rendered behind
 * `?? 0` and stayed hidden forever. The backend projection now sums the
 * user's real coown_distributions rows; this suite pins the client half of
 * the contract:
 *   - the projection payload's total flows into the summary (and a
 *     malformed figure fails validation instead of becoming a plausible
 *     total);
 *   - `staleMarkCount` is derived from the per-position mark age on every
 *     adapter;
 *   - the Distributions row renders only above zero — null, absent and 0
 *     all hide it (fail-closed: an unknown is never a £0.00 claim);
 *   - `todayChange*` stays null: no prior-day valuation history exists to
 *     back a "today's change", so the summary card omits it.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchJson } from '../lib/apiClient';
import {
  fetchCoOwnPortfolioProjection,
  type CoOwnPortfolioSummary,
} from '../services/coOwnPortfolio';
import { PortfolioPnlSection } from '../components/portfolio/PortfolioPnlSection';

vi.mock('../lib/apiClient', async (load) => ({
  ...(await load<typeof import('../lib/apiClient')>()),
  fetchJson: vi.fn(),
}));
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222222' }) }),
}));
// The P&L section's chart rides the coown barrel (which loads the skia
// native module); this suite renders with no positions, so the barrel is
// stood in for — the Distributions row is the surface under test.
vi.mock('../components/coown', () => ({
  CoOwnPortfolioPerformanceChart: () => null,
}));

const request = vi.mocked(fetchJson);

const baseHolding = {
  assetId: 'co1',
  title: 'Birkin 30',
  imageUrl: null,
  totalUnits: 2,
  sellableUnits: 2,
  unitPriceGbp: 100,
  markBasis: 'last_trade',
  markTimestamp: '2026-12-18T10:00:00.000Z',
  markAgeSeconds: 60,
  marketValueGbp: 200,
  costBasisGbp: 150,
  unrealisedPnlGbp: 50,
  unpriced: false,
  realizedPnlGbp: null,
  marketStatus: 'trading',
  offeringStatus: 'allocated',
  bestBidGbp: null,
  bestAskGbp: null,
  bidDepthUnits: 0,
  askDepthUnits: 0,
  partialLiquidity: false,
};

const projectionPayload = (overrides: Record<string, unknown> = {}) => ({
  ok: true,
  holdings: [baseHolding],
  partial: false,
  ...overrides,
});

const formatAmount = (amount: number) =>
  `£${Math.abs(amount).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function renderPnl(summary: CoOwnPortfolioSummary) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <PortfolioPnlSection
        summary={summary}
        positions={[]}
        totalCostBasisGbp={150}
        formatAmount={formatAmount}
      />,
    );
  });
  return tree;
}

function content(tree: TestRenderer.ReactTestRenderer): string {
  const flatten = (node: TestRenderer.ReactTestInstance | string): string =>
    typeof node === 'string' ? node : node.children.map(flatten).join('');
  return flatten(tree.root);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('portfolio projection — totalDistributionsGbp mapping', () => {
  it('carries the backend total into the summary and derives staleMarkCount', async () => {
    request.mockResolvedValue(projectionPayload({ totalDistributionsGbp: 123.45 }));

    const result = await fetchCoOwnPortfolioProjection('u1');

    expect(result.summary.totalDistributionsGbp).toBe(123.45);
    // The mark is fresh (60s old) — nothing stale.
    expect(result.summary.staleMarkCount).toBe(0);
  });

  it('counts positions whose mark is older than 24h', async () => {
    request.mockResolvedValue(projectionPayload({
      holdings: [
        baseHolding,
        { ...baseHolding, assetId: 'co2', markAgeSeconds: 26 * 60 * 60 },
      ],
    }));

    const result = await fetchCoOwnPortfolioProjection('u1');

    expect(result.summary.staleMarkCount).toBe(1);
  });

  it('stays absent when the backend omits the field (partial projection) — never a coerced 0', async () => {
    request.mockResolvedValue(projectionPayload({ partial: true }));

    const result = await fetchCoOwnPortfolioProjection('u1');

    expect(result.summary.totalDistributionsGbp).toBeUndefined();
  });

  it('rejects a malformed total instead of trusting it as money', async () => {
    for (const bad of ['123.45', -5, null, Number.NaN]) {
      request.mockResolvedValue(projectionPayload({ totalDistributionsGbp: bad }));
      await expect(fetchCoOwnPortfolioProjection('u1')).rejects.toThrow(TypeError);
    }
  });
});

describe('PortfolioPnlSection — the Distributions row is fail-closed', () => {
  const baseSummary: CoOwnPortfolioSummary = {
    totalValueGbp: 200,
    totalUnits: 2,
    totalUnrealizedGbp: 50,
    totalRealizedGbp: null,
    positionCount: 1,
  };

  it('renders the row when the backend reported a positive total', () => {
    const tree = renderPnl({ ...baseSummary, totalDistributionsGbp: 123.45 });
    expect(content(tree)).toContain('Distributions');
    expect(content(tree)).toContain('£123.45');
    act(() => { tree.unmount(); });
  });

  it('hides the row at zero and at absent — an unknown is never a £0.00 claim', () => {
    for (const total of [0, undefined] as Array<number | undefined>) {
      const tree = renderPnl({ ...baseSummary, totalDistributionsGbp: total });
      expect(content(tree), String(total)).not.toContain('Distributions');
      act(() => { tree.unmount(); });
    }
  });
});