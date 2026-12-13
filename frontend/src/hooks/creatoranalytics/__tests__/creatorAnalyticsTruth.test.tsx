/**
 * Creator analytics truth contract (charter §37.5 fail-closed):
 *  - The dashboard renders backend rows only. A failed summary fetch is
 *    a fatal error state — never fabricated zeros standing in for data.
 *  - 'unavailable' completeness means the pipeline could not compute the
 *    metrics; its zeros must not render as a truthful "empty" dashboard.
 *  - Non-critical section failures degrade to a partial banner with the
 *    section absent — never an invented timeline/ranking.
 *  - The payout mutation claims success only on a server receipt; a
 *    dropped response keeps the idempotency key so the retry replays
 *    the original request instead of minting a second payout (§37.7).
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchAnalyticsSummary: vi.fn(),
  fetchAnalyticsTimeline: vi.fn(),
  fetchContentRanking: vi.fn(),
  fetchEarningsSummary: vi.fn(),
  requestPayout: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock('../../../services/creatorAnalyticsApi', () => ({
  fetchAnalyticsSummary: mocks.fetchAnalyticsSummary,
  fetchAnalyticsTimeline: mocks.fetchAnalyticsTimeline,
  fetchContentRanking: mocks.fetchContentRanking,
  fetchEarningsSummary: mocks.fetchEarningsSummary,
  requestPayout: mocks.requestPayout,
}));
vi.mock('../../useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), selection: vi.fn(), medium: vi.fn() }),
}));
vi.mock('../../useConnectivity', () => ({ useConnectivity: () => ({ isOffline: false }) }));
vi.mock('../../useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../../../context/ToastContext', () => ({ useToast: () => ({ show: mocks.showToast }) }));

import { useCreatorAnalyticsDashboard, useCreatorPayout } from '../index';
import type { AnalyticsSummary } from '../../../services/creatorAnalyticsApi';

const metric = (value: number) => ({ value, comparison: 0, changeRatio: null });

const summaryFixture = (over: Partial<AnalyticsSummary> = {}): AnalyticsSummary => ({
  metricVersion: 'v2',
  timezone: 'UTC',
  generatedAt: '2026-12-01T00:00:00.000Z',
  watermark: '2026-11-30T00:00:00.000Z',
  completeness: 'complete',
  range: { start: '2026-11-01', endExclusive: '2026-12-01' },
  comparisonRange: { start: '2026-10-01', endExclusive: '2026-11-01' },
  summary: {
    views: metric(0),
    qualifiedViews: metric(0),
    likes: metric(0),
    saves: metric(0),
    comments: metric(0),
    shares: metric(0),
    productClicks: metric(0),
    profileVisits: metric(0),
    engagementRate: metric(0),
  },
  suppressedDimensions: [],
  ...over,
});

async function flush() {
  await act(async () => {
    for (let i = 0; i < 12; i += 1) await Promise.resolve();
  });
}

describe('useCreatorAnalyticsDashboard — no fabricated rows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetchAnalyticsSummary.mockResolvedValue(summaryFixture());
    mocks.fetchAnalyticsTimeline.mockResolvedValue({
      metricVersion: 'v2', timezone: 'UTC', generatedAt: '2026-12-01T00:00:00.000Z',
      watermark: '2026-11-30T00:00:00.000Z', completeness: 'complete',
      range: { start: '2026-11-01', endExclusive: '2026-12-01' },
      comparisonRange: { start: '2026-10-01', endExclusive: '2026-11-01' },
      points: [],
    });
    mocks.fetchContentRanking.mockResolvedValue({ items: [] });
    mocks.fetchEarningsSummary.mockResolvedValue({ recentEntries: [] });
  });

  it('surfaces a fatal error with NO data when the summary fetch fails — never invented zeros', async () => {
    mocks.fetchAnalyticsSummary.mockRejectedValue(new Error('502'));
    const result = { current: undefined as unknown as ReturnType<typeof useCreatorAnalyticsDashboard> };
    function Probe() { result.current = useCreatorAnalyticsDashboard(); return null; }
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Probe />); });
    await flush();
    expect(result.current.fatalError).toBeTruthy();
    expect(result.current.summary).toBeNull();
    expect(result.current.timeline).toBeNull();
    expect(result.current.ranking).toBeNull();
    // The screen cannot fall through to the empty state either — an
    // outage is not a truthful "no activity yet".
    expect(result.current.isEmpty).toBe(false);
    expect(mocks.fetchContentRanking).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  it('does not read unavailable-completeness zeros as an empty dashboard', async () => {
    mocks.fetchAnalyticsSummary.mockResolvedValue(summaryFixture({ completeness: 'unavailable' }));
    const result = { current: undefined as unknown as ReturnType<typeof useCreatorAnalyticsDashboard> };
    function Probe() { result.current = useCreatorAnalyticsDashboard(); return null; }
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Probe />); });
    await flush();
    expect(result.current.isEmpty).toBe(false);
    expect(result.current.summary).not.toBeNull();
    act(() => renderer.unmount());
  });

  it('renders real rows for a complete all-zero period', async () => {
    const result = { current: undefined as unknown as ReturnType<typeof useCreatorAnalyticsDashboard> };
    function Probe() { result.current = useCreatorAnalyticsDashboard(); return null; }
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Probe />); });
    await flush();
    // Complete pipeline + zero rows = the honest empty state.
    expect(result.current.isEmpty).toBe(true);
    expect(result.current.fatalError).toBeNull();
    act(() => renderer.unmount());
  });

  it('degrades a failed section to a partial banner with the section absent — never an invented timeline', async () => {
    mocks.fetchAnalyticsTimeline.mockRejectedValue(new Error('timeout'));
    const result = { current: undefined as unknown as ReturnType<typeof useCreatorAnalyticsDashboard> };
    function Probe() { result.current = useCreatorAnalyticsDashboard(); return null; }
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Probe />); });
    await flush();
    expect(result.current.summary).not.toBeNull();
    expect(result.current.timeline).toBeNull();
    expect(result.current.partialError).toBeTruthy();
    act(() => renderer.unmount());
  });
});

describe('useCreatorPayout — success only on a server receipt', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetchEarningsSummary.mockResolvedValue({ recentEntries: [] });
  });

  function mountPayout() {
    const onEarningsUpdated = vi.fn();
    const result = { current: undefined as unknown as ReturnType<typeof useCreatorPayout> };
    function Probe() { result.current = useCreatorPayout(onEarningsUpdated); return null; }
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Probe />); });
    return { renderer, onEarningsUpdated, payout: () => result.current.onPayout() };
  }

  it('claims success and reloads earnings only after the payout receipt', async () => {
    mocks.requestPayout.mockResolvedValue({ ok: true, payoutId: 'pay-1', amountMinor: 500, currency: 'GBP', entryCount: 2 });
    const { renderer, onEarningsUpdated, payout } = mountPayout();
    await act(async () => { await payout(); });
    expect(mocks.showToast).toHaveBeenCalledWith('Payout requested', 'success');
    expect(mocks.fetchEarningsSummary).toHaveBeenCalled();
    expect(onEarningsUpdated).toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  it('keeps the idempotency key across a dropped response so the retry replays — no double payout, no success claim', async () => {
    mocks.requestPayout.mockRejectedValueOnce(new Error('Network request failed'));
    mocks.requestPayout.mockResolvedValue({ ok: true, payoutId: 'pay-1', amountMinor: 500, currency: 'GBP', entryCount: 2 });
    const { renderer, payout } = mountPayout();
    await act(async () => { await payout(); });
    // Unknown outcome: an error notice, never a success toast.
    expect(mocks.showToast).not.toHaveBeenCalledWith('Payout requested', 'success');
    expect(mocks.showToast).toHaveBeenCalled();
    const firstKey = mocks.requestPayout.mock.calls[0][1];
    await act(async () => { await payout(); });
    // The retry reuses the SAME key — the server replays the original
    // payout instead of minting a second one (§37.7).
    expect(mocks.requestPayout.mock.calls[1][1]).toBe(firstKey);
    expect(mocks.showToast).toHaveBeenCalledWith('Payout requested', 'success');
    act(() => renderer.unmount());
  });

  it('shows the failure and no earnings reload when the payout is rejected', async () => {
    mocks.requestPayout.mockRejectedValue(new Error('PAYOUT_BELOW_MINIMUM'));
    const { renderer, onEarningsUpdated, payout } = mountPayout();
    await act(async () => { await payout(); });
    expect(mocks.showToast).toHaveBeenCalledWith('PAYOUT_BELOW_MINIMUM', 'error');
    expect(mocks.fetchEarningsSummary).not.toHaveBeenCalled();
    expect(onEarningsUpdated).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });
});