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
 *  - The per-content drill-down reads carry the tapped content's filter
 *    (content_type + content_id); its states are loading, populated,
 *    empty and error — including the deleted-content 404, stated as such
 *    with no fabricated stats.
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

import {
  useCreatorAnalyticsDashboard,
  useCreatorContentAnalytics,
  useCreatorPayout } from '../index';
import type {
  AnalyticsSummary,
  ContentRankingItem } from '../../../services/creatorAnalyticsApi';
import type { PeriodKey } from '../../../components/creatoranalytics/creatorAnalyticsTypes';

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

describe('useCreatorContentAnalytics — per-content drill-down', () => {
  const rankingItem = (over: Partial<ContentRankingItem> = {}): ContentRankingItem => ({
    contentId: 'look-1',
    contentType: 'look',
    title: 'Silk scarf',
    thumbnailUrl: null,
    views: 120,
    likes: 14,
    saves: 6,
    comments: 2,
    shares: 1,
    productClicks: 9,
    engagementRate: 0.25,
    publishedAt: null,
    ...over,
  });

  const contentSummary = (over: Partial<AnalyticsSummary> = {}): AnalyticsSummary => ({
    ...summaryFixture(),
    summary: {
      views: { value: 120, comparison: 80, changeRatio: 0.5 },
      qualifiedViews: metric(10),
      likes: { value: 14, comparison: 20, changeRatio: -0.3 },
      saves: metric(6),
      comments: metric(2),
      shares: metric(1),
      productClicks: metric(9),
      profileVisits: metric(30),
      engagementRate: metric(0.25),
    },
    ...over,
  });

  const contentTimeline = () => ({
    metricVersion: 'v2',
    timezone: 'UTC',
    generatedAt: '2026-12-01T00:00:00.000Z',
    watermark: '2026-11-30T00:00:00.000Z',
    completeness: 'complete' as const,
    range: { start: '2026-11-01', endExclusive: '2026-12-01' },
    comparisonRange: { start: '2026-10-01', endExclusive: '2026-11-01' },
    points: [{
      date: '2026-11-15',
      views: 40,
      qualifiedViews: 3,
      likes: 5,
      saves: 2,
      comments: 1,
      shares: 0,
      productClicks: 3,
      profileVisits: 10,
      engagementRate: 0.2,
    }],
  });

  function mountContent(item: ContentRankingItem | null, period: PeriodKey = '30d') {
    const result = {
      current: undefined as unknown as ReturnType<typeof useCreatorContentAnalytics>,
    };
    function Probe({ item: probeItem, period: probePeriod }: { item: ContentRankingItem | null; period: PeriodKey }) {
      result.current = useCreatorContentAnalytics(probeItem, probePeriod);
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Probe item={item} period={period} />); });
    return {
      result,
      update: (nextItem: ContentRankingItem | null, nextPeriod: PeriodKey = period) => {
        act(() => { renderer.update(<Probe item={nextItem} period={nextPeriod} />); });
      },
      unmount: () => act(() => renderer.unmount()),
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetchAnalyticsSummary.mockResolvedValue(contentSummary());
    mocks.fetchAnalyticsTimeline.mockResolvedValue(contentTimeline());
  });

  it('reads the tapped content with its filter — content_id wiring on both reads', async () => {
    const { result, unmount } = mountContent(rankingItem());
    await flush();

    // Both reads carry the content filter — the endpoints accept
    // content_type + content_id natively; the unfiltered dashboard reads
    // never pass them.
    expect(mocks.fetchAnalyticsSummary).toHaveBeenCalledWith({
      period: '30d',
      contentType: 'look',
      contentId: 'look-1',
    });
    expect(mocks.fetchAnalyticsTimeline).toHaveBeenCalledWith({
      period: '30d',
      contentType: 'look',
      contentId: 'look-1',
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.summary?.summary.views.value).toBe(120);
    expect(result.current.timeline?.points).toHaveLength(1);
    unmount();
  });

  it('starts in loading with no rows while the read is in flight', () => {
    let resolveSummary: (value: AnalyticsSummary) => void = () => {};
    mocks.fetchAnalyticsSummary.mockReturnValue(new Promise((resolve) => { resolveSummary = resolve; }));
    mocks.fetchAnalyticsTimeline.mockReturnValue(new Promise(() => {}));

    const { result, unmount } = mountContent(rankingItem());
    expect(result.current.status).toBe('loading');
    expect(result.current.summary).toBeNull();
    expect(result.current.timeline).toBeNull();

    act(() => { resolveSummary(contentSummary()); });
    unmount();
  });

  it('a failed read is an error with NO fabricated rows', async () => {
    mocks.fetchAnalyticsSummary.mockRejectedValue(new Error('502'));
    const { result, unmount } = mountContent(rankingItem());
    await flush();

    expect(result.current.status).toBe('error');
    expect(result.current.summary).toBeNull();
    expect(result.current.timeline).toBeNull();
    expect(result.current.errorMessage).toBeTruthy();
    expect(result.current.isNotFound).toBe(false);
    unmount();
  });

  it('a 404 is the deleted-content path — stated as such, never zeros', async () => {
    mocks.fetchAnalyticsSummary.mockRejectedValue(
      Object.assign(new Error('Not found'), { status: 404 }),
    );
    const { result, unmount } = mountContent(rankingItem());
    await flush();

    expect(result.current.status).toBe('error');
    expect(result.current.isNotFound).toBe(true);
    // No rows stand in for the read that failed.
    expect(result.current.summary).toBeNull();
    expect(result.current.timeline).toBeNull();
    unmount();
  });

  it('a period with no events for the content is the empty state', async () => {
    const zeroSummary = contentSummary({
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
    });
    mocks.fetchAnalyticsSummary.mockResolvedValue(zeroSummary);
    const { result, unmount } = mountContent(rankingItem());
    await flush();

    expect(result.current.status).toBe('ready');
    expect(result.current.isEmpty).toBe(true);
    unmount();
  });

  it('retry re-reads the same content after a failure', async () => {
    mocks.fetchAnalyticsSummary.mockRejectedValueOnce(new Error('timeout'));
    const { result, unmount } = mountContent(rankingItem());
    await flush();
    expect(result.current.status).toBe('error');

    act(() => { result.current.retry(); });
    await flush();
    expect(result.current.status).toBe('ready');
    expect(mocks.fetchAnalyticsSummary).toHaveBeenCalledTimes(2);
    expect(mocks.fetchAnalyticsTimeline).toHaveBeenCalledTimes(2);
    unmount();
  });

  it('closing the sheet resets to closed with no rows — a reopen reads fresh', async () => {
    const { result, update, unmount } = mountContent(rankingItem());
    await flush();
    expect(result.current.status).toBe('ready');

    update(null);
    expect(result.current.status).toBe('closed');
    expect(result.current.summary).toBeNull();
    expect(result.current.timeline).toBeNull();

    // Reopening the same content re-reads rather than showing the last
    // session's rows.
    update(rankingItem());
    await flush();
    expect(result.current.status).toBe('ready');
    expect(mocks.fetchAnalyticsSummary).toHaveBeenCalledTimes(2);
    unmount();
  });

  it('the read follows the selected period', async () => {
    const { result, update, unmount } = mountContent(rankingItem(), '7d');
    await flush();
    expect(mocks.fetchAnalyticsSummary).toHaveBeenCalledWith({
      period: '7d',
      contentType: 'look',
      contentId: 'look-1',
    });

    update(rankingItem(), '90d');
    await flush();
    expect(mocks.fetchAnalyticsSummary).toHaveBeenLastCalledWith({
      period: '90d',
      contentType: 'look',
      contentId: 'look-1',
    });
    expect(result.current.status).toBe('ready');
    unmount();
  });

  it('a closed sheet reads nothing at all', async () => {
    const { result, unmount } = mountContent(null);
    expect(result.current.status).toBe('closed');
    expect(mocks.fetchAnalyticsSummary).not.toHaveBeenCalled();
    expect(mocks.fetchAnalyticsTimeline).not.toHaveBeenCalled();
    unmount();
  });
});
// ── Audience dimension — the dead slot now renders real data ─────────
//
// The summary once emitted a suppressed 'audience' dimension that no code
// path could ever fulfil. These lock the other half of the contract: the
// split renders from real backend counts, and a suppressed (null) audience
// renders NOTHING — the screen's suppressed callout covers that case, and
// the two are mutually exclusive.

vi.mock('../../../theme/ThemeContext', async (importOriginal) => {
  const { LIGHT_COLORS } = await import('../../../constants/colors');
  return {
    ...(await importOriginal<object>()),
    useAppTheme: () => ({ colors: LIGHT_COLORS }),
  };
});

// Real i18n — the audience row reads 'analytics.creator.audience.*'.
import '../../../i18n/i18n';
import { CreatorAnalyticsAudience } from '../../../components/creatoranalytics/CreatorAnalyticsAudience';
import type { AudienceSplit } from '../../../services/creatorAnalyticsApi';

/** Every string the rendered tree would show a reader, in order. */
function visibleText(tree: TestRenderer.ReactTestRenderer): string[] {
  const out: string[] = [];
  const walk = (node: TestRenderer.ReactTestInstance) => {
    const children = Array.isArray(node.children) ? node.children : [node.children];
    for (const child of children) {
      if (typeof child === 'string') out.push(child);
      else if (child && typeof child === 'object' && 'children' in child) {
        walk(child as TestRenderer.ReactTestInstance);
      }
    }
  };
  const root = tree.root;
  walk(root as unknown as TestRenderer.ReactTestInstance);
  return out;
}

describe('CreatorAnalyticsAudience — real split or nothing', () => {
  const split: AudienceSplit = {
    followerViews: 18,
    nonFollowerViews: 32,
    followerEngagement: 5,
    nonFollowerEngagement: 20,
    followerCount: 12,
  };

  it('renders the follower-vs-discovery split from the payload counts', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<CreatorAnalyticsAudience audience={split} />); });
    const text = visibleText(renderer).join(' ');
    // Label + value + engagement sub-line, all resolved from the catalogue.
    expect(text).toContain('Followers');
    expect(text).toContain('18 of 50 views');
    expect(text).toContain('5 of 25 engagements');
    act(() => renderer.unmount());
  });

  it('a discovery-only period renders — zero follower views is a measured zero', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <CreatorAnalyticsAudience audience={{ ...split, followerViews: 0, followerEngagement: 0 }} />,
      );
    });
    const text = visibleText(renderer).join(' ');
    // 0 follower views of 32 classified; the engagement sub-line still
    // reports the real split (0 of 20 came from followers).
    expect(text).toContain('0 of 32 views');
    expect(text).toContain('0 of 20 engagements');
    act(() => renderer.unmount());
  });

  it('a period with no engagements at all renders the views split alone', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <CreatorAnalyticsAudience audience={{ ...split, followerEngagement: 0, nonFollowerEngagement: 0 }} />,
      );
    });
    const text = visibleText(renderer).join(' ');
    expect(text).toContain('18 of 50 views');
    // No engagement sub-line: there are no engagements to split.
    expect(text).not.toContain('engagements');
    act(() => renderer.unmount());
  });

  it('a null or absent audience renders NOTHING — the callout covers suppression', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<CreatorAnalyticsAudience audience={null} />); });
    expect(renderer.toJSON()).toBeNull();
    act(() => renderer.unmount());

    act(() => { renderer = TestRenderer.create(<CreatorAnalyticsAudience audience={undefined} />); });
    expect(renderer.toJSON()).toBeNull();
    act(() => renderer.unmount());
  });
});

describe('useCreatorAnalyticsDashboard — the audience payload passes through', () => {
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

  it('carries the backend audience split to the screen verbatim', async () => {
    const audience: AudienceSplit = {
      followerViews: 18, nonFollowerViews: 32,
      followerEngagement: 5, nonFollowerEngagement: 20,
      followerCount: 12,
    };
    mocks.fetchAnalyticsSummary.mockResolvedValue(
      summaryFixture({ audience, suppressedDimensions: [] }),
    );
    const result = { current: undefined as unknown as ReturnType<typeof useCreatorAnalyticsDashboard> };
    function Probe() { result.current = useCreatorAnalyticsDashboard(); return null; }
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Probe />); });
    await flush();
    expect(result.current.summary?.audience).toEqual(audience);
    expect(result.current.summary?.suppressedDimensions).toEqual([]);
    act(() => renderer.unmount());
  });

  it('a suppressed payload carries no audience — the screen shows the callout instead', async () => {
    mocks.fetchAnalyticsSummary.mockResolvedValue(
      summaryFixture({
        audience: null,
        suppressedDimensions: [{ dimension: 'audience', reason: 'insufficient_data' }],
      }),
    );
    const result = { current: undefined as unknown as ReturnType<typeof useCreatorAnalyticsDashboard> };
    function Probe() { result.current = useCreatorAnalyticsDashboard(); return null; }
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Probe />); });
    await flush();
    expect(result.current.summary?.audience ?? null).toBeNull();
    expect(result.current.summary?.suppressedDimensions).toEqual([
      { dimension: 'audience', reason: 'insufficient_data' },
    ]);
    act(() => renderer.unmount());
  });
});
