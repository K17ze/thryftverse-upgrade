/**
 * The portfolio valuation-history contract, tested where it is decided:
 *
 *  - the wire validation — a malformed figure must never become a plotted
 *    valuation, and a null mark must stay null rather than becoming £0;
 *  - derivePortfolioTodayChange — the ONLY permitted source of the
 *    summary's todayChange* fields. Every gate exists so a change is
 *    never labelled "today" unless it is: the latest point must be dated
 *    today, both points must carry marks, and the days must be consecutive.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchJson } = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('../lib/apiClient', () => ({ fetchJson }));

import {
  fetchCoOwnPortfolioHistory,
  derivePortfolioTodayChange,
  type CoOwnPortfolioHistoryPoint,
} from './coOwnPortfolioHistory';

const DAY_MS = 24 * 60 * 60 * 1000;

function utcDate(offsetDays: number): string {
  return new Date(Date.now() + offsetDays * DAY_MS).toISOString().slice(0, 10);
}

function point(
  date: string,
  markedGbp: number | null,
  overrides: Partial<CoOwnPortfolioHistoryPoint> = {},
): CoOwnPortfolioHistoryPoint {
  return {
    date,
    markedGbp,
    costBasisGbp: 100,
    pricedPositions: markedGbp == null ? 0 : 1,
    positionCount: 1,
    ...overrides,
  };
}

describe('fetchCoOwnPortfolioHistory wire contract', () => {
  beforeEach(() => fetchJson.mockReset());

  it('reads the history endpoint and returns the real points with their anchors', async () => {
    const payload = {
      ok: true,
      points: [
        point(utcDate(-2), null, { pricedPositions: 0 }),
        point(utcDate(-1), 125),
        point(utcDate(0), 130),
      ],
      firstSnapshotDate: utcDate(-2),
      lastSnapshotDate: utcDate(0),
    };
    fetchJson.mockResolvedValue(payload);

    await expect(fetchCoOwnPortfolioHistory()).resolves.toEqual({
      points: payload.points,
      firstSnapshotDate: utcDate(-2),
      lastSnapshotDate: utcDate(0),
    });
    expect(fetchJson).toHaveBeenCalledWith('/co-own/portfolio/history');
  });

  it('keeps a null mark as null — unknown, never coerced to £0', async () => {
    fetchJson.mockResolvedValue({
      ok: true,
      points: [point(utcDate(-1), null, { pricedPositions: 0 })],
      firstSnapshotDate: utcDate(-1),
      lastSnapshotDate: utcDate(-1),
    });

    const result = await fetchCoOwnPortfolioHistory();
    expect(result.points[0].markedGbp).toBeNull();
  });

  it.each([
    ['a non-OK envelope', { ok: false, points: [], firstSnapshotDate: null, lastSnapshotDate: null }],
    ['a non-array points field', { ok: true, points: 'none', firstSnapshotDate: null, lastSnapshotDate: null }],
    ['a malformed point date', { ok: true, points: [{ ...point(utcDate(-1), 10), date: '18-12-2026' }], firstSnapshotDate: null, lastSnapshotDate: null }],
    ['a negative marked value', { ok: true, points: [point(utcDate(-1), -5)], firstSnapshotDate: null, lastSnapshotDate: null }],
    ['a non-numeric marked value', { ok: true, points: [{ ...point(utcDate(-1), 10), markedGbp: '10' }], firstSnapshotDate: null, lastSnapshotDate: null }],
    ['priced positions exceeding the total', { ok: true, points: [point(utcDate(-1), 10, { pricedPositions: 2, positionCount: 1 })], firstSnapshotDate: null, lastSnapshotDate: null }],
    ['a malformed first-snapshot anchor', { ok: true, points: [], firstSnapshotDate: 'yesterday-ish', lastSnapshotDate: null }],
  ])('rejects %s rather than plotting it', async (_reason, payload) => {
    fetchJson.mockResolvedValue(payload);
    await expect(fetchCoOwnPortfolioHistory()).rejects.toThrow(TypeError);
  });
});

describe('derivePortfolioTodayChange — real points only', () => {
  it('returns null with no points or a single point', () => {
    expect(derivePortfolioTodayChange([])).toBeNull();
    expect(derivePortfolioTodayChange([point(utcDate(0), 100)])).toBeNull();
  });

  it('derives the change from the last two consecutive daily valuations', () => {
    const change = derivePortfolioTodayChange([
      point(utcDate(-1), 100),
      point(utcDate(0), 125),
    ]);
    expect(change).toEqual({
      todayChangeGbp: 25,
      todayChangePct: 25,
      asOfDate: utcDate(0),
    });
  });

  it('keeps a genuine loss negative', () => {
    const change = derivePortfolioTodayChange([
      point(utcDate(-1), 100),
      point(utcDate(0), 80),
    ]);
    expect(change?.todayChangeGbp).toBe(-20);
    expect(change?.todayChangePct).toBe(-20);
  });

  it('reports no percentage when the prior valuation is zero — undefined, not 0%', () => {
    const change = derivePortfolioTodayChange([
      point(utcDate(-1), 0),
      point(utcDate(0), 40),
    ]);
    expect(change?.todayChangeGbp).toBe(40);
    expect(change?.todayChangePct).toBeNull();
  });

  it('refuses a stale latest point — a change is only "today" when today is valued', () => {
    // The latest snapshot is yesterday: today has no valuation, so there
    // is no today's change to report.
    expect(derivePortfolioTodayChange([
      point(utcDate(-2), 100),
      point(utcDate(-1), 125),
    ])).toBeNull();
  });

  it('refuses a delta across a missed-tick gap — it spans more than a day', () => {
    // The latest point is today but the previous snapshot is three days
    // old: labelling a three-day move "today" would be a lie.
    expect(derivePortfolioTodayChange([
      point(utcDate(-3), 100),
      point(utcDate(0), 125),
    ])).toBeNull();
  });

  it('refuses when either valuation is unpriced — an unknown mark is not a delta', () => {
    expect(derivePortfolioTodayChange([
      point(utcDate(-1), null, { pricedPositions: 0 }),
      point(utcDate(0), 125),
    ])).toBeNull();
    expect(derivePortfolioTodayChange([
      point(utcDate(-1), 100),
      point(utcDate(0), null, { pricedPositions: 0 }),
    ])).toBeNull();
  });
});
