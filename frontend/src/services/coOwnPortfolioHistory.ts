import { fetchJson } from '../lib/apiClient';

// ── Portfolio valuation history DTO ──
// The user's daily valuation series, written by the backend's
// coown_portfolio_snapshot worker from the SAME projection the positions
// list renders (GET /co-own/portfolio). A chart point therefore can never
// disagree with the positions it summarises.
//
// Honesty contract (mirrors the backend's fail-closed rules):
//  - `points` are real snapshot rows only, oldest first. A missed worker
//    tick leaves the day absent; nothing here interpolates a value.
//  - `markedGbp` is null on a day where positions were held but none
//    carried a mark — the day's valuation is UNKNOWN, never £0. Charts
//    skip null points; they never draw them as zero.
//  - `firstSnapshotDate` is the honest anchor: the earliest snapshot that
//    actually exists, null when none has been captured yet.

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

/** Validate the wire payload before it becomes a plotted valuation.
 * fetchJson's generic only describes the expected shape; it does not
 * validate the server response at runtime. A malformed or negative figure
 * must never reach the chart as a plausible valuation, and a null mark
 * must stay null rather than becoming £0. */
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
export async function fetchCoOwnPortfolioHistory(): Promise<CoOwnPortfolioHistory> {
  const payload: unknown = await fetchJson<unknown>('/co-own/portfolio/history');
  assertCoOwnPortfolioHistory(payload);
  return {
    points: payload.points,
    firstSnapshotDate: payload.firstSnapshotDate,
    lastSnapshotDate: payload.lastSnapshotDate,
  };
}

// ── Today's change, derived from real points only ────────────────────────────

export interface PortfolioTodayChange {
  /** Change between the two most recent consecutive daily valuations,
   *  GBP major units. Signed. */
  todayChangeGbp: number;
  /** The same change as a percentage number (the summary card converts it
   *  to a ratio for display). Null when the prior valuation is 0 — a
   *  percentage of zero is undefined, not 0%. */
  todayChangePct: number | null;
  /** UTC date (YYYY-MM-DD) of the latest valuation the change is measured
   *  to. The summary card labels the row "Today" — it may only say so
   *  when the latest valuation is actually today's. */
  asOfDate: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The trailing window the summary sparkline draws — the family's 1M range. */
const SPARKLINE_WINDOW_DAYS = 30;

/**
 * The real marked values the portfolio summary's sparkline may draw: the
 * last `windowDays` calendar days of the daily valuation series, oldest
 * first.
 *
 * Honesty contract — the same rules the history chart holds, lifted to the
 * summary's inline trend:
 *  - only real snapshot points contribute. A missed worker tick leaves the
 *    day absent; nothing here interpolates a value across it;
 *  - a day whose mark is null is UNKNOWN and is skipped, never drawn as £0 —
 *    the series never turns an unpriced day into a zero;
 *  - fewer than two real values is no trend: null, never a one-point line.
 *
 * The series is PORTFOLIO-level because that is what the snapshot table
 * holds (one row per user per day — there is no per-position history to
 * feed). A per-position sparkline would be fabricated; this one is not.
 */
export function derivePortfolioSparklineValues(
  points: CoOwnPortfolioHistoryPoint[],
  windowDays: number = SPARKLINE_WINDOW_DAYS,
): number[] | null {
  const now = Date.now();
  const windowFrom = now - windowDays * DAY_MS;
  const values = points
    .map((point) => ({ point, ts: Date.parse(`${point.date}T00:00:00Z`) }))
    .filter(({ ts }) => Number.isFinite(ts) && ts >= windowFrom && ts <= now)
    // A null mark is not a zero: the day is skipped, exactly like an absent
    // snapshot. The series never draws an unknown as £0.
    .filter(({ point }) => point.markedGbp != null)
    .sort((a, b) => a.ts - b.ts)
    .map(({ point }) => point.markedGbp as number);
  return values.length >= 2 ? values : null;
}

/** 'YYYY-MM-DD' parsed as a UTC midnight instant, or null when malformed. */
function parseSnapshotDate(date: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const ts = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isFinite(ts) ? ts : null;
}

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Derives today's change from the last two REAL snapshot points. The
 * summary's todayChange* fields stay null until the valuation history
 * holds a prior day — this is the only permitted source, and every gate
 * below exists so a change is never labelled "today" unless it is:
 *
 *  - the latest point must be dated today (UTC) — a stale latest point is
 *    not today's change;
 *  - the latest point must carry a mark (markedGbp != null) — an unpriced
 *    day has no valuation to differ from;
 *  - the immediately preceding point must be exactly one calendar day
 *    earlier AND carry a mark — a delta across a missed-tick gap spans
 *    more than a day and must not be labelled "today".
 *
 * Returns null whenever any gate fails. Never fabricates: no interpolation,
 * no fallback to the current mark.
 */
export function derivePortfolioTodayChange(
  points: CoOwnPortfolioHistoryPoint[],
): PortfolioTodayChange | null {
  if (points.length < 2) return null;

  const latest = points[points.length - 1];
  const previous = points[points.length - 2];

  if (latest.date !== utcToday()) return null;
  if (latest.markedGbp == null || previous.markedGbp == null) return null;

  const latestTs = parseSnapshotDate(latest.date);
  const previousTs = parseSnapshotDate(previous.date);
  if (latestTs == null || previousTs == null) return null;
  // Consecutive days only — a gap means the delta spans more than today.
  if (latestTs - previousTs !== DAY_MS) return null;

  const changeGbp = latest.markedGbp - previous.markedGbp;
  return {
    todayChangeGbp: changeGbp,
    todayChangePct: previous.markedGbp > 0 ? (changeGbp / previous.markedGbp) * 100 : null,
    asOfDate: latest.date,
  };
}
