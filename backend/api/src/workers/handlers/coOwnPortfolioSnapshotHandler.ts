/**
 * Co-Own daily portfolio valuation snapshot handler.
 *
 * Writes one row per user per UTC day into
 * `coown_portfolio_valuation_snapshots` (migration 410) so the holder
 * surface can finally chart "how is my money doing over time" — the
 * question Coinbase's Performance bundle and Robinhood's portfolio
 * tracker anchor on, and the one this repo could not answer honestly
 * until now because no valuation history existed.
 *
 * Source of truth: every row is computed by `getPortfolioProjection`
 * (lib/coOwnPortfolioProjection.ts) — the SAME projection the positions
 * list renders through GET /co-own/portfolio. The snapshot is a copy of
 * that projection's totals at capture time, never a second valuation
 * implementation, so a chart point can never disagree with the positions
 * it summarises.
 *
 * Write posture — a scheduled daily tick is the honest floor:
 *  - The capture date is the UTC date at CAPTURE time. A valuation cannot
 *    be reconstructed after the fact: yesterday's marks are unknowable
 *    from today's state, so the worker never backfills a missed day.
 *  - A missed tick (worker down, deploy gap) leaves that day absent from
 *    the series. Absent days are honest gaps — the history endpoint and
 *    the client chart render real points only and never interpolate
 *    across a gap (the chart family's sparse-observation rule).
 *  - The upsert on (user_id, snapshot_date) makes a same-day re-run
 *    (manual re-enqueue, restart kick) refresh today's row to the latest
 *    honest valuation instead of duplicating or failing.
 *  - A user whose projection read fails (partial) is SKIPPED for the day,
 *    not written with a degraded figure — a failed read produces no row,
 *    which the series renders as an honest gap.
 *  - Only users holding units are swept. A user who exits the portfolio
 *    simply stops accumulating rows; their series ends truthfully.
 *
 * Marked-value honesty: `marked_gbp_minor` is NULL when the user held
 * positions that day but none carried a mark (every position unpriced).
 * The day's valuation is then unknown — writing 0 would claim the
 * portfolio is worthless, which the projection itself refuses to do
 * (markBasis 'none' / unpriced). Cost basis needs no mark and is always
 * recorded.
 */
import { db } from '../../db/pool.js';
import { logger } from '../../lib/logger.js';
import { getPortfolioProjection } from '../../lib/coOwnPortfolioProjection.js';

export type CoOwnPortfolioSnapshotHandlerDeps = {
  /** Uses the shared db singleton and the shared portfolio projection. */
};

interface SnapshotUserRow {
  user_id: string;
}

// One rounding at the end of the sum (not per holding): the projection
// returns GBP major floats, the table stores minor units. Per-holding
// rounding would drift the stored total up to half a penny per position
// away from the sum the positions list itself draws.
function gbpMajorToMinor(value: number): number {
  return Math.round(value * 100);
}

const SNAPSHOTS_FOR_USERS_SQL = `
  SELECT DISTINCT user_id
  FROM coown_holdings
  WHERE units_owned > 0
`;

const UPSERT_SNAPSHOT_SQL = `
  INSERT INTO coown_portfolio_valuation_snapshots (
    user_id, snapshot_date, marked_gbp_minor, cost_basis_gbp_minor,
    priced_positions, position_count, captured_at, updated_at
  ) VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
  ON CONFLICT (user_id, snapshot_date) DO UPDATE SET
    marked_gbp_minor = EXCLUDED.marked_gbp_minor,
    cost_basis_gbp_minor = EXCLUDED.cost_basis_gbp_minor,
    priced_positions = EXCLUDED.priced_positions,
    position_count = EXCLUDED.position_count,
    captured_at = NOW(),
    updated_at = NOW()
`;

/**
 * Captures today's valuation snapshot for every user holding Co-Own units.
 * Returns the number of rows written (users whose projection read succeeded).
 */
export async function captureCoOwnPortfolioSnapshots(
  reason: 'scheduled' | 'manual',
): Promise<number> {
  const users = await db.query<SnapshotUserRow>(SNAPSHOTS_FOR_USERS_SQL);

  // The snapshot date is the UTC date at capture time — see the write
  // posture note above: a valuation is only ever honest for the day it
  // was actually taken.
  const now = new Date();
  const snapshotDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    .toISOString()
    .slice(0, 10);

  let captured = 0;
  let skipped = 0;

  for (const { user_id } of users.rows) {
    // The projection is reused verbatim — same SQL, same mark ladder,
    // same unpriced honesty as the positions list.
    const projection = await getPortfolioProjection(user_id);
    if (projection.partial) {
      // A failed read produces no row: an honest gap, never a degraded
      // figure dressed as a valuation.
      skipped += 1;
      logger.warn(
        { userId: user_id, reason, error: projection.error },
        '[coown-portfolio-snapshot] projection read failed — day left as an honest gap',
      );
      continue;
    }

    const priced = projection.holdings.filter(
      (holding): holding is typeof holding & { marketValueGbp: number } =>
        !holding.unpriced && holding.marketValueGbp != null,
    );
    const markedSumGbp = priced.reduce((sum, holding) => sum + holding.marketValueGbp, 0);
    const costBasisSumGbp = projection.holdings.reduce((sum, holding) => sum + holding.costBasisGbp, 0);

    // NULL marked value when positions were held but none was priced —
    // unknown, never 0 (the projection's unpriced contract, lifted to the
    // day). An empty portfolio (no holdings at capture) is a truthful 0.
    const markedGbpMinor =
      projection.holdings.length > 0 && priced.length === 0
        ? null
        : gbpMajorToMinor(markedSumGbp);

    await db.query(UPSERT_SNAPSHOT_SQL, [
      user_id,
      snapshotDate,
      markedGbpMinor,
      gbpMajorToMinor(costBasisSumGbp),
      priced.length,
      projection.holdings.length,
    ]);
    captured += 1;
  }

  logger.info(
    { reason, snapshotDate, captured, skipped, usersSwept: users.rows.length },
    'Co-Own portfolio valuation snapshot complete',
  );
  return captured;
}
