/**
 * portfolioHistoryModel — the rendering-by-data rules for the co-own
 * portfolio valuation history (web port of the native
 * CoOwnPortfolioHistoryChart's data contract, commit 4c7c11963).
 *
 * Pure module: the chart (tsx) draws these rules, and the parity suite
 * exercises them behaviorally. The honesty rules, the native's:
 *
 *  - Only real snapshot points are drawn. A day with no snapshot (missed
 *    worker tick) is absent — the line breaks across the gap and the
 *    spacing shows it; nothing is interpolated.
 *  - A snapshot whose marked value is null (positions held, none priced)
 *    is not drawn as £0 — it is skipped, exactly like an absent day.
 *  - The selected window holds only real instants; a window that holds
 *    none says so (the chart's job) instead of widening silently.
 *  - Runs break across missed days (the family's sparse rule): a run is
 *    an uninterrupted sequence of calendar days; isolated observations
 *    are discrete marks, never a line.
 */

import type { CoOwnPortfolioHistoryPoint } from '@/lib/api/services/coownPortfolioHistory';

export type PortfolioHistoryRange = '1D' | '1W' | '1M' | '1Y' | '5Y';

export const PORTFOLIO_HISTORY_RANGES: readonly PortfolioHistoryRange[] = [
  '1D',
  '1W',
  '1M',
  '1Y',
  '5Y',
];

export const DAY_MS = 24 * 60 * 60 * 1000;

export const RANGE_MS: Record<PortfolioHistoryRange, number> = {
  '1D': DAY_MS,
  '1W': 7 * DAY_MS,
  '1M': 30 * DAY_MS,
  '1Y': 365 * DAY_MS,
  '5Y': 5 * 365 * DAY_MS,
};

/** 'YYYY-MM-DD' → UTC midnight instant, or null when malformed. */
export function parseSnapshotDate(date: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const ts = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isFinite(ts) ? ts : null;
}

export interface VisibleHistoryPoint {
  point: CoOwnPortfolioHistoryPoint;
  /** UTC midnight instant — the event-time x position. */
  ts: number;
}

/**
 * The real instants the selected window holds: window-filtered,
 * null-marked days skipped (an unknown valuation is never a zero),
 * oldest first. A malformed date drops out rather than being guessed.
 */
export function visibleHistoryPoints(
  points: readonly CoOwnPortfolioHistoryPoint[],
  range: PortfolioHistoryRange,
  now: number,
): VisibleHistoryPoint[] {
  const windowFrom = now - RANGE_MS[range];
  return points
    .map((point) => ({ point, ts: parseSnapshotDate(point.date) }))
    .filter(
      (entry): entry is VisibleHistoryPoint =>
        entry.ts != null && entry.ts >= windowFrom && entry.ts <= now,
    )
    // A null mark is not a zero: the day is skipped, exactly like an
    // absent snapshot. The series never draws an unknown as £0.
    .filter((entry) => entry.point.markedGbp != null)
    .sort((a, b) => a.ts - b.ts);
}

/**
 * One run per uninterrupted sequence of days — a missing day never draws
 * an interpolated price, it breaks the run (the family's sparse rule).
 * Returns index groups into the visible array.
 */
export function snapshotRuns(
  timestamps: readonly number[],
  bucketMs: number = DAY_MS,
): number[][] {
  const runs: number[][] = [];
  timestamps.forEach((time, index) => {
    const previous = timestamps[index - 1];
    if (index === 0 || time - previous > bucketMs) runs.push([]);
    runs[runs.length - 1].push(index);
  });
  return runs;
}

/**
 * The series' drawable shape: runs of two or more consecutive days draw
 * as lines; isolated observations (a run of one) are discrete marks,
 * never a line. `hasSeries` is the whole-series truth — a series with
 * at most one drawable valuation gets the "history has just begun"
 * anchor note instead of the "since" orientation.
 */
export function historyRunShape(visible: readonly VisibleHistoryPoint[]) {
  const timestamps = visible.map((entry) => entry.ts);
  const runs = snapshotRuns(timestamps);
  return {
    timestamps,
    runs,
    lineRuns: runs.filter((run) => run.length >= 2),
    isolated: runs.filter((run) => run.length === 1).map((run) => run[0]),
  };
}

/**
 * Direction colour input — the overall move across the DRAWN runs (the
 * family convention: last vs first close), not the raw first/last point
 * when gaps split the series. 'flat' when nothing moved; null when no
 * line exists at all.
 */
export function historyDirection(
  visible: readonly VisibleHistoryPoint[],
  lineRuns: readonly (readonly number[])[],
): 'up' | 'down' | 'flat' | null {
  if (!lineRuns.length) return null;
  const first = visible[lineRuns[0]![0]]!.point.markedGbp as number;
  const lastRun = lineRuns[lineRuns.length - 1]!;
  const last = visible[lastRun[lastRun.length - 1]!]!.point.markedGbp as number;
  if (last === first) return 'flat';
  return last > first ? 'up' : 'down';
}