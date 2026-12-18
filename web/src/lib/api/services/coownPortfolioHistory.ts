/**
 * Co-Own portfolio valuation history — the holder surface's time-series
 * read (web port of native coOwnPortfolioHistory.ts, commit 4c7c11963).
 *
 * GET /co-own/portfolio/history returns the user's daily valuation
 * series, written by the backend's coown_portfolio_snapshot worker from
 * the SAME projection the positions list renders — a chart point can
 * never disagree with the positions it summarises.
 *
 * Honesty contract (mirrors the backend's fail-closed rules):
 *  - `points` are real snapshot rows only, oldest first. A missed worker
 *    tick leaves the day absent; nothing here interpolates a value.
 *  - `markedGbp` is null on a day where positions were held but none
 *    carried a mark — the day's valuation is UNKNOWN, never £0. Charts
 *    skip null points; they never draw them as zero.
 *  - `firstSnapshotDate` is the honest anchor: the earliest snapshot that
 *    actually exists, null when none has been captured yet.
 *
 * The payload is validated at runtime before it becomes a plotted
 * valuation: fetchJson's generic describes the expected shape, it does
 * not validate the server's answer. A malformed or negative figure must
 * never reach the chart as a plausible valuation, and a null mark must
 * stay null rather than becoming £0.
 */

import { fetchJson } from '../http';

export interface CoOwnPortfolioHistoryPoint {
  /** UTC calendar date (YYYY-MM-DD) of the daily snapshot. */
  date: string;
  /** Marked value in GBP major units. Null when the user held positions
   *  that day but none carried a mark — unknown, never £0. */
  markedGbp: number | null;
  /** Cost basis in GBP major units — always known (entry prices need no
   *  mark). */
  costBasisGbp: number;
  /** Positions that carried a mark at capture time. */
  pricedPositions: number;
  /** Total positions held at capture time. */
  positionCount: number;
}

export interface CoOwnPortfolioHistory {
  /** Real snapshot rows, oldest first. */
  points: CoOwnPortfolioHistoryPoint[];
  /** The earliest snapshot date that exists — the honest anchor. Null
   *  when no snapshot has been captured yet. */
  firstSnapshotDate: string | null;
  /** The most recent snapshot date. Null when none exists. */
  lastSnapshotDate: string | null;
}

interface CoOwnPortfolioHistoryResponse {
  ok: true;
  points: CoOwnPortfolioHistoryPoint[];
  firstSnapshotDate: string | null;
  lastSnapshotDate: string | null;
}

const SNAPSHOT_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** Validate the wire payload before it becomes a plotted valuation. */
function assertCoOwnPortfolioHistory(value: unknown): asserts value is CoOwnPortfolioHistoryResponse {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Portfolio history returned an invalid response');
  }
  const response = value as Record<string, unknown>;
  if (response.ok !== true || !Array.isArray(response.points)) {
    throw new TypeError('Portfolio history returned an invalid response');
  }
  for (const anchor of ['firstSnapshotDate', 'lastSnapshotDate'] as const) {
    const anchorValue = response[anchor];
    if (
      !(
        anchorValue === null
        || (typeof anchorValue === 'string' && SNAPSHOT_DATE_PATTERN.test(anchorValue))
      )
    ) {
      throw new TypeError(`Portfolio history returned an invalid ${anchor}`);
    }
  }
  for (const entry of response.points) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new TypeError('Portfolio history returned an invalid point');
    }
    const point = entry as Record<string, unknown>;
    if (typeof point.date !== 'string' || !SNAPSHOT_DATE_PATTERN.test(point.date)) {
      throw new TypeError('Portfolio history returned an invalid point date');
    }
    // Null stays null — unknown, never coerced to 0.
    if (!(point.markedGbp === null || isFiniteNonNegative(point.markedGbp))) {
      throw new TypeError('Portfolio history returned an invalid marked value');
    }
    if (!isFiniteNonNegative(point.costBasisGbp)) {
      throw new TypeError('Portfolio history returned an invalid cost basis');
    }
    if (!isNonNegativeInteger(point.pricedPositions) || !isNonNegativeInteger(point.positionCount)) {
      throw new TypeError('Portfolio history returned an invalid position count');
    }
    if ((point.pricedPositions as number) > (point.positionCount as number)) {
      throw new TypeError('Portfolio history returned an inconsistent priced/total split');
    }
  }
}

/**
 * Fetches the authenticated user's daily portfolio valuation series.
 * Throws when the endpoint is unreachable or returns a malformed payload —
 * the caller degrades to an honest "history unavailable" state; the
 * positions list never depends on this read.
 */
export async function fetchCoOwnPortfolioHistory(
  signal?: AbortSignal,
): Promise<CoOwnPortfolioHistory> {
  const payload: unknown = await fetchJson<unknown>(
    '/co-own/portfolio/history',
    undefined,
    { signal },
  );
  assertCoOwnPortfolioHistory(payload);
  return {
    points: payload.points,
    firstSnapshotDate: payload.firstSnapshotDate,
    lastSnapshotDate: payload.lastSnapshotDate,
  };
}