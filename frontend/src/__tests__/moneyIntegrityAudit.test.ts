/**
 * Money-integrity audit fixes — regression coverage.
 *
 *  A. Unpriced positions (mark basis 'none') must stay null through the
 *     portfolio VM — never coerced to £0.00 or −cost-basis P&L — and must
 *     be excluded from summary totals with an unpriced count surfaced.
 *  B. Realised P&L maps from the projection payload (number | null);
 *     null means "not reported", never fabricated 0.
 *  D. The wallet ledger fetch carries the opaque keyset cursor and hands
 *     nextCursor back to the pager.
 *  F. listPayoutRequests returns a page shape and degrades to a single
 *     page when the backend omits nextCursor.
 *
 *  Plus the derived-math seam: allocation bars and performers must skip
 *  positions that have no mark.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const fetchJson = vi.fn();
vi.mock('../lib/apiClient', () => ({
  fetchJson: (...args: unknown[]) => fetchJson(...args),
}));
// The projection path never touches marketApi (that is the legacy N+1
// fallback); stub it so the service module loads cleanly under Node.
vi.mock('../services/marketApi', () => ({
  fetchCoOwnAssetById: vi.fn(),
  fetchCoOwnHoldings: vi.fn(async () => []),
}));

import {
  fetchCoOwnPortfolioProjection,
  type CoOwnPositionVM,
} from '../services/coOwnPortfolio';
import { getWalletLedger, listPayoutRequests } from '../services/walletApi';
import { computeAllocationBars, computePerformers } from '../components/portfolio/portfolioViewModels';

beforeEach(() => fetchJson.mockReset());

const PRICED_HOLDING = {
  assetId: 'a-priced',
  title: 'Priced asset',
  imageUrl: null,
  totalUnits: 10,
  sellableUnits: 10,
  unitPriceGbp: 25,
  markBasis: 'last_trade',
  markTimestamp: '2026-01-02T00:00:00Z',
  markAgeSeconds: 60,
  marketValueGbp: 250,
  costBasisGbp: 200,
  unrealisedPnlGbp: 50,
  unpriced: false,
  realizedPnlGbp: 30,
  marketStatus: 'open',
  offeringStatus: 'closed',
  bestBidGbp: null,
  bestAskGbp: null,
  bidDepthUnits: 0,
  askDepthUnits: 0,
  partialLiquidity: false,
};

const UNPRICED_HOLDING = {
  assetId: 'a-unpriced',
  title: 'Unpriced asset',
  imageUrl: null,
  totalUnits: 5,
  sellableUnits: 5,
  unitPriceGbp: null,
  markBasis: 'none',
  markTimestamp: null,
  markAgeSeconds: null,
  marketValueGbp: null,
  costBasisGbp: 100,
  unrealisedPnlGbp: null,
  unpriced: true,
  // realizedPnlGbp intentionally absent — the "unknown" case.
  marketStatus: 'open',
  offeringStatus: 'live',
  bestBidGbp: null,
  bestAskGbp: null,
  bidDepthUnits: 0,
  askDepthUnits: 0,
  partialLiquidity: false,
};

describe('A — unpriced positions keep nulls through the VM', () => {
  it('never coerces a missing mark into £0.00 or −cost-basis P&L', async () => {
    fetchJson.mockResolvedValue({ ok: true, holdings: [UNPRICED_HOLDING], partial: false });
    const result = await fetchCoOwnPortfolioProjection('u1');
    const p = result.positions[0];

    expect(p.unitPriceGbp).toBeNull();
    expect(p.unitPriceStable).toBeNull();
    expect(p.markedValueGbp).toBeNull();
    expect(p.currentValueGbp).toBeNull();
    expect(p.unrealizedPnlGbp).toBeNull();
    expect(p.mark?.price).toBeNull();
    // The position is still a real holding — units and cost basis survive.
    expect(p.unitsOwned).toBe(5);
    expect(p.avgEntryPriceGbp).toBe(20);
  });

  it('excludes unpriced positions from totals and counts them', async () => {
    fetchJson.mockResolvedValue({ ok: true, holdings: [PRICED_HOLDING, UNPRICED_HOLDING], partial: false });
    const { summary } = await fetchCoOwnPortfolioProjection('u1');

    expect(summary.totalValueGbp).toBe(250);
    expect(summary.totalUnrealizedGbp).toBe(50);
    expect(summary.totalRealizedGbp).toBe(30);
    expect(summary.unpricedCount).toBe(1);
    expect(summary.positionCount).toBe(2);
    expect(summary.totalUnits).toBe(15);
  });

  it('reports null P&L totals when no position reports them', async () => {
    fetchJson.mockResolvedValue({ ok: true, holdings: [UNPRICED_HOLDING], partial: false });
    const { summary } = await fetchCoOwnPortfolioProjection('u1');

    expect(summary.totalValueGbp).toBe(0);
    expect(summary.totalUnrealizedGbp).toBeNull();
    expect(summary.totalRealizedGbp).toBeNull();
    expect(summary.unpricedCount).toBe(1);
  });
});

describe('B — realised P&L maps the payload field, null stays null', () => {
  it('maps a reported figure (including negative) verbatim', async () => {
    fetchJson.mockResolvedValue({
      ok: true,
      holdings: [{ ...PRICED_HOLDING, realizedPnlGbp: -12 }],
      partial: false,
    });
    const result = await fetchCoOwnPortfolioProjection('u1');
    expect(result.positions[0].realizedPnlGbp).toBe(-12);
    expect(result.summary.totalRealizedGbp).toBe(-12);
  });

  it('keeps realised unknown when the payload omits it', async () => {
    fetchJson.mockResolvedValue({ ok: true, holdings: [UNPRICED_HOLDING], partial: false });
    const result = await fetchCoOwnPortfolioProjection('u1');
    expect(result.positions[0].realizedPnlGbp).toBeNull();
    expect(result.summary.totalRealizedGbp).toBeNull();
  });
});

describe('portfolio projection wire contract fails closed', () => {
  it('rejects non-finite money before it can enter portfolio totals', async () => {
    fetchJson.mockResolvedValue({
      ok: true,
      holdings: [{ ...PRICED_HOLDING, marketValueGbp: Number.POSITIVE_INFINITY }],
      partial: false,
    });
    await expect(fetchCoOwnPortfolioProjection('u1')).rejects.toThrow(/marketValueGbp/);
  });

  it('rejects a backend row that claims an unpriced holding has a mark', async () => {
    fetchJson.mockResolvedValue({
      ok: true,
      holdings: [{ ...UNPRICED_HOLDING, unitPriceGbp: 20 }],
      partial: false,
    });
    await expect(fetchCoOwnPortfolioProjection('u1')).rejects.toThrow(/fabricated mark/);
  });

  it('rejects missing partial-data state instead of silently calling it complete', async () => {
    fetchJson.mockResolvedValue({ ok: true, holdings: [PRICED_HOLDING] });
    await expect(fetchCoOwnPortfolioProjection('u1')).rejects.toThrow(/invalid response/);
  });

  it('requires complete nullable money fields and a consistent backend unpriced flag', async () => {
    fetchJson.mockResolvedValue({
      ok: true,
      holdings: [{ ...PRICED_HOLDING, marketValueGbp: undefined }],
      partial: false,
    });
    await expect(fetchCoOwnPortfolioProjection('u1')).rejects.toThrow(/marketValueGbp/);

    fetchJson.mockResolvedValue({
      ok: true,
      holdings: [{ ...PRICED_HOLDING, marketValueGbp: null }],
      partial: false,
    });
    await expect(fetchCoOwnPortfolioProjection('u1')).rejects.toThrow(/missing marked value or P&L/);

    fetchJson.mockResolvedValue({
      ok: true,
      holdings: [{ ...UNPRICED_HOLDING, unpriced: false }],
      partial: false,
    });
    await expect(fetchCoOwnPortfolioProjection('u1')).rejects.toThrow(/inconsistent unpriced state/);
  });

  it('rejects negative prices but preserves signed loss fields', async () => {
    fetchJson.mockResolvedValue({
      ok: true,
      holdings: [{ ...PRICED_HOLDING, unitPriceGbp: -1 }],
      partial: false,
    });
    await expect(fetchCoOwnPortfolioProjection('u1')).rejects.toThrow(/unitPriceGbp/);

    fetchJson.mockResolvedValue({
      ok: true,
      holdings: [{ ...PRICED_HOLDING, unrealisedPnlGbp: -50, realizedPnlGbp: -20 }],
      partial: false,
    });
    const result = await fetchCoOwnPortfolioProjection('u1');
    expect(result.positions[0].unrealizedPnlGbp).toBe(-50);
    expect(result.positions[0].realizedPnlGbp).toBe(-20);
  });
});

describe('derived math skips unpriced positions', () => {
  const makePosition = (overrides: Partial<CoOwnPositionVM>): CoOwnPositionVM => ({
    assetId: 'a1',
    listingId: '',
    issuerId: '',
    title: 'Asset',
    imageUrl: null,
    unitsOwned: 10,
    totalUnits: 0,
    ownershipPct: 0,
    unitPriceGbp: 25,
    unitPriceStable: 25,
    settlementMode: 'ONEZE',
    currentValueGbp: 250,
    markedValueGbp: 250,
    estimatedSaleProceedsGbp: null,
    saleDepthUnits: 0,
    avgEntryPriceGbp: 20,
    realizedPnlGbp: null,
    unrealizedPnlGbp: 50,
    availableUnits: 10,
    sellableUnits: 10,
    isOpen: true,
    status: 'open',
    createdAt: '',
    ...overrides,
  });

  it('allocation bars exclude positions with no marked value', () => {
    const bars = computeAllocationBars(
      [makePosition({ assetId: 'a1' }), makePosition({ assetId: 'a2', markedValueGbp: null, unitPriceGbp: null })],
      250,
    );
    expect(bars).toHaveLength(1);
    expect(bars[0].id).toBe('a1');
    expect(bars[0].ratio).toBe(1);
  });

  it('performers never ranks a position on a fabricated −100% loss', () => {
    const { best, worst } = computePerformers([
      makePosition({ assetId: 'a1', unrealizedPnlGbp: null, markedValueGbp: null, unitPriceGbp: null }),
    ]);
    expect(best).toBeNull();
    expect(worst).toBeNull();
  });
});

describe('D — wallet ledger keyset pagination contract', () => {
  it('sends the opaque cursor and returns nextCursor', async () => {
    fetchJson.mockResolvedValue({ ok: true, wallet: {}, items: [], nextCursor: 'cur_2' });
    const page = await getWalletLedger('u1', { asset: '1ZE', limit: 50, cursor: 'cur_1' });
    expect(fetchJson).toHaveBeenCalledWith(expect.stringContaining('cursor=cur_1'));
    expect(fetchJson).toHaveBeenCalledWith(expect.stringContaining('asset=1ZE'));
    expect(page.nextCursor).toBe('cur_2');
  });

  it('omits the cursor param on the first page', async () => {
    fetchJson.mockResolvedValue({ ok: true, wallet: {}, items: [], nextCursor: null });
    await getWalletLedger('u1', { asset: 'ALL', limit: 100 });
    expect(fetchJson).toHaveBeenLastCalledWith(expect.not.stringContaining('cursor='));
  });
});

describe('F — payout-request history page shape', () => {
  it('returns { items, nextCursor } and sends the cursor when given', async () => {
    fetchJson.mockResolvedValue({ ok: true, items: [{ id: 'p1' }], nextCursor: 'nc1' });
    const page = await listPayoutRequests('u1', { limit: 10, cursor: 'c0' });
    expect(fetchJson).toHaveBeenCalledWith(expect.stringContaining('cursor=c0'));
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBe('nc1');
  });

  it('degrades to a single page when the backend omits nextCursor', async () => {
    fetchJson.mockResolvedValue({ ok: true, items: [{ id: 'p1' }] });
    const page = await listPayoutRequests('u1', { limit: 10 });
    expect(page.nextCursor).toBeNull();
  });
});
