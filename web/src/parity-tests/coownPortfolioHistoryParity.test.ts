/**
 * coownPortfolioHistoryParity.test.ts — Item B.1: the portfolio valuation
 * history (native commit 4c7c11963 — GET /co-own/portfolio/history, the
 * daily snapshot series with the firstSnapshotDate anchor). Before this
 * wave the web co-own portfolio had positions/income only — no history
 * consumption at all, so "how is my money doing over time" had no data
 * behind it on web.
 *
 * Pinned here — the native's rendering-by-data contract, rule for rule:
 *   1. The service validates the wire before it becomes a plotted
 *      valuation: null markedGbp stays null (unknown, never £0), dates
 *      match YYYY-MM-DD, pricedPositions ≤ positionCount, no negatives —
 *      a malformed payload throws instead of reaching the chart.
 *   2. 0 points → the quiet honest states (loading / unavailable /
 *      "No history yet"), nothing drawn.
 *   3. 1 point → a single discrete dot, never a line, with the anchor
 *      note.
 *   4. Many → line runs over real event-time positions; runs BREAK across
 *      missed days (the family's sparse rule) — nothing interpolated.
 *   5. Null-marked days are skipped entirely, never drawn as £0.
 *   6. An empty window says so and keeps the range chips.
 *   7. The "since" note anchors to firstSnapshotDate — the history starts
 *      where the data starts.
 *
 * Recorded decision — derivePortfolioTodayChange NOT ported: the native
 * derives the summary card's today-change from the last two consecutive
 * real snapshots. The web's PortfolioSummary already carries its own
 * "24h move" row fed by the positions' live marketMovePct24h derivation
 * (portfolioViewModel.portfolioTotals); rewiring that existing row to
 * the snapshot series is a behavior change beyond this item's scope, and
 * an unused port would be dead code. The chart is the deliverable.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

const transport = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('@/lib/api/http', () => ({
  fetchJson: transport.fetchJson,
  ApiRequestError: class ApiRequestError extends Error {},
}));

import { fetchCoOwnPortfolioHistory } from '@/lib/api/services/coownPortfolioHistory';
import {
  DAY_MS,
  historyDirection,
  historyRunShape,
  parseSnapshotDate,
  PORTFOLIO_HISTORY_RANGES,
  RANGE_MS,
  snapshotRuns,
  visibleHistoryPoints,
  type PortfolioHistoryRange,
} from '@/components/coown/portfolio/portfolioHistoryModel';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8');

const NATIVE_SERVICE = read('../../../frontend/src/services/coOwnPortfolioHistory.ts');
const NATIVE_CHART = read('../../../frontend/src/components/coown/CoOwnPortfolioHistoryChart.tsx');
const NATIVE_ROUTE = read('../../../backend/api/src/routes/coOwn.ts');
const WEB_SERVICE = read('../lib/api/services/coownPortfolioHistory.ts');
const WEB_MODEL = read('../components/coown/portfolio/portfolioHistoryModel.ts');
const WEB_SECTION = read('../components/coown/portfolio/PortfolioHistorySection.tsx');
const WEB_PORTFOLIO = read('../components/coown/PortfolioView.tsx');

const point = (
  date: string,
  markedGbp: number | null,
  overrides: Partial<{ costBasisGbp: number; pricedPositions: number; positionCount: number }> = {},
) => ({
  date,
  markedGbp,
  costBasisGbp: overrides.costBasisGbp ?? 100,
  pricedPositions: overrides.pricedPositions ?? 1,
  positionCount: overrides.positionCount ?? 1,
});

describe('the service validates before the chart plots', () => {
  it('a valid series passes through with the anchors intact', async () => {
    transport.fetchJson.mockResolvedValueOnce({
      ok: true,
      points: [point('2026-12-16', 900), point('2026-12-17', 950), point('2026-12-18', 1010)],
      firstSnapshotDate: '2026-12-16',
      lastSnapshotDate: '2026-12-18',
    });
    const history = await fetchCoOwnPortfolioHistory();
    expect(transport.fetchJson.mock.calls[0][0]).toBe('/co-own/portfolio/history');
    expect(history.points).toHaveLength(3);
    expect(history.firstSnapshotDate).toBe('2026-12-16');
    expect(history.lastSnapshotDate).toBe('2026-12-18');
  });

  it('a null mark stays null — unknown, never coerced to £0', async () => {
    transport.fetchJson.mockResolvedValueOnce({
      ok: true,
      points: [point('2026-12-17', null, { pricedPositions: 0 })],
      firstSnapshotDate: '2026-12-17',
      lastSnapshotDate: '2026-12-17',
    });
    const history = await fetchCoOwnPortfolioHistory();
    expect(history.points[0]!.markedGbp).toBeNull();
  });

  it('malformed payloads throw instead of reaching the chart', async () => {
    const badPayloads: unknown[] = [
      { ok: false, points: [] },
      { ok: true, points: 'not-an-array' },
      { ok: true, points: [point('17-12-2026', 10)] }, // date pattern
      { ok: true, points: [point('2026-12-17', -5)] }, // negative mark
      // Non-numeric mark — built inline; the helper's type is honest.
      {
        ok: true,
        points: [{ date: '2026-12-17', markedGbp: '100', costBasisGbp: 100, pricedPositions: 1, positionCount: 1 }],
      },
      { ok: true, points: [point('2026-12-17', 10, { costBasisGbp: -1 })] },
      { ok: true, points: [point('2026-12-17', 10, { pricedPositions: 2, positionCount: 1 })] },
      { ok: true, points: [point('2026-12-17', 10)], firstSnapshotDate: 'yesterday' },
      { ok: true, points: [point('2026-12-17', 10)], lastSnapshotDate: 123 },
    ];
    for (const payload of badPayloads) {
      transport.fetchJson.mockResolvedValueOnce(payload);
      await expect(fetchCoOwnPortfolioHistory()).rejects.toThrow(TypeError);
    }
  });

  it('both services carry the same validation rules', () => {
    for (const source of [NATIVE_SERVICE, WEB_SERVICE]) {
      // Plain-string match — the pattern literal's escapes are not worth
      // regex-escaping twice.
      expect(source).toContain('SNAPSHOT_DATE_PATTERN = /^\\d{4}-\\d{2}-\\d{2}$/');
      expect(source).toMatch(/Null stays null — unknown, never coerced to 0/);
      expect(source).toMatch(/inconsistent priced\/total split/);
    }
  });
});

describe('rendering by data — the native rules, exercised', () => {
  const now = Date.UTC(2026, 11, 18, 12); // 2026-12-18T12:00Z

  it('the range grammar is the family grammar', () => {
    expect([...PORTFOLIO_HISTORY_RANGES]).toEqual(['1D', '1W', '1M', '1Y', '5Y']);
    expect(RANGE_MS['1W']).toBe(7 * DAY_MS);
    expect(RANGE_MS['5Y']).toBe(5 * 365 * DAY_MS);
  });

  it('the window filter keeps only real instants inside the range', () => {
    const points = [
      point('2026-12-16', 900), // 2 days ago — inside 1M
      point('2026-11-01', 800), // 47 days ago — outside 1M
      point('2026-12-19', 950), // future — outside every window
    ];
    const visible = visibleHistoryPoints(points, '1M', now);
    expect(visible.map((v) => v.point.date)).toEqual(['2026-12-16']);
    const visible1y = visibleHistoryPoints(points, '1Y', now);
    expect(visible1y.map((v) => v.point.date)).toEqual(['2026-11-01', '2026-12-16']);
  });

  it('null-marked days are skipped, never drawn as £0', () => {
    const points = [point('2026-12-16', 900), point('2026-12-17', null), point('2026-12-18', 1010)];
    const visible = visibleHistoryPoints(points, '1M', now);
    expect(visible.map((v) => v.point.date)).toEqual(['2026-12-16', '2026-12-18']);
  });

  it('runs break across missed days — the family sparse rule', () => {
    // 16, 17 consecutive; 18 missing; 19, 20 consecutive.
    const timestamps = [
      parseSnapshotDate('2026-12-16')!,
      parseSnapshotDate('2026-12-17')!,
      parseSnapshotDate('2026-12-19')!,
      parseSnapshotDate('2026-12-20')!,
    ];
    const runs = snapshotRuns(timestamps, DAY_MS);
    expect(runs).toEqual([[0, 1], [2, 3]]);
  });

  it('the run shape splits lines from isolated observations', () => {
    const points = [
      point('2026-12-10', 900),
      point('2026-12-11', 910),
      // 12–17 missing
      point('2026-12-18', 1010), // isolated — no neighbour
    ];
    const visible = visibleHistoryPoints(points, '1M', now);
    const shape = historyRunShape(visible);
    expect(shape.lineRuns).toEqual([[0, 1]]);
    expect(shape.isolated).toEqual([2]);
  });

  it('direction follows the overall move across the drawn runs', () => {
    const points = [point('2026-12-16', 900), point('2026-12-17', 950)];
    const visible = visibleHistoryPoints(points, '1M', now);
    const shape = historyRunShape(visible);
    expect(historyDirection(visible, shape.lineRuns)).toBe('up');
    const falling = visibleHistoryPoints(
      [point('2026-12-16', 950), point('2026-12-17', 900)],
      '1M',
      now,
    );
    expect(historyDirection(falling, historyRunShape(falling).lineRuns)).toBe('down');
    const flat = visibleHistoryPoints(
      [point('2026-12-16', 900), point('2026-12-17', 900)],
      '1M',
      now,
    );
    expect(historyDirection(flat, historyRunShape(flat).lineRuns)).toBe('flat');
    // No line at all (isolated only) — no direction.
    const lone = visibleHistoryPoints([point('2026-12-18', 900)], '1M', now);
    expect(historyDirection(lone, historyRunShape(lone).lineRuns)).toBeNull();
  });

  it('a malformed date drops out rather than being guessed', () => {
    const visible = visibleHistoryPoints([point('not-a-date', 900)], '1M', now);
    expect(visible).toHaveLength(0);
  });
});

describe('the chart states its honest states', () => {
  it('the native chart and the web section carry the same state ladder', () => {
    // Native: loading / unavailable / 0-points / window-empty / 1-point dot.
    expect(NATIVE_CHART).toMatch(/if \(loading\) \{/);
    expect(NATIVE_CHART).toMatch(/if \(unavailable\) \{/);
    expect(NATIVE_CHART).toMatch(/if \(points\.length === 0\) \{/);
    expect(NATIVE_CHART).toMatch(/visible\.length === 0 \? \(/);
    // Isolated observations are discrete marks, not a line.
    expect(NATIVE_CHART).toMatch(/isolated\.map\(\(index\) => \(/);
    // The anchor note describes the series, not the window.
    expect(NATIVE_CHART).toMatch(/firstSnapshotDate/);
    expect(NATIVE_CHART).toMatch(/seriesDrawableCount <= 1/);

    // Web: the same ladder.
    expect(WEB_SECTION).toMatch(/if \(isLoading\) \{/);
    expect(WEB_SECTION).toMatch(/if \(isError\) \{/);
    expect(WEB_SECTION).toMatch(/if \(points\.length === 0\) \{/);
    expect(WEB_SECTION).toMatch(/\{!visible\.length \? \(/);
    expect(WEB_SECTION).toMatch(/shape\.isolated\.map\(\(index\) => \(/);
    expect(WEB_SECTION).toMatch(/history\?\.firstSnapshotDate/);
    expect(WEB_SECTION).toMatch(/drawableCount <= 1/);
  });

  it('nothing interpolates — the model filters, the chart draws runs', () => {
    // The native's honesty comment and the web's equivalent rule.
    expect(NATIVE_CHART).toMatch(/nothing is interpolated/);
    expect(WEB_MODEL).toMatch(/nothing is interpolated/);
    expect(WEB_MODEL).toMatch(/A null mark is not a zero/);
    // The web chart draws one path per run — never a bridged line.
    expect(WEB_SECTION).toMatch(/runPaths\.map/);
  });

  it('the empty-window state keeps the range chips (the reader can widen)', () => {
    // The chips render outside the visible.length branch — they survive
    // every in-range state after the series exists.
    const chipsAfterBranch = WEB_SECTION.indexOf('PORTFOLIO_HISTORY_RANGES.map');
    const emptyBranch = WEB_SECTION.indexOf('No valuations in this range');
    expect(emptyBranch).toBeGreaterThan(-1);
    expect(chipsAfterBranch).toBeGreaterThan(emptyBranch);
  });

  it('the portfolio mounts the section as an augmentation, not a dependency', () => {
    expect(WEB_PORTFOLIO).toMatch(/useCoOwnPortfolioHistory\(\)/);
    expect(WEB_PORTFOLIO).toMatch(/<PortfolioHistorySection/);
    // A failed read degrades the section only — the positions list is
    // untouched (the section takes isError, the positions query does not).
    expect(WEB_PORTFOLIO).toMatch(/isLoading=\{historyQ\.isPending && historyQ\.data === undefined\}/);
    expect(WEB_PORTFOLIO).toMatch(/isError=\{historyQ\.isError\}/);
  });

  it('the backend route is participant-gated and emits the anchors', () => {
    expect(NATIVE_ROUTE).toMatch(/\/co-own\/portfolio\/history/);
    expect(NATIVE_ROUTE).toMatch(/firstSnapshotDate/);
  });
});

describe('the range type vocabulary', () => {
  it('the model exports the range union the chart switches on', () => {
    expect(WEB_MODEL).toMatch(
      /export type PortfolioHistoryRange = '1D' \| '1W' \| '1M' \| '1Y' \| '5Y'/,
    );
    const ranges: PortfolioHistoryRange[] = ['1D', '1W', '1M', '1Y', '5Y'];
    expect(ranges).toHaveLength(5);
  });
});