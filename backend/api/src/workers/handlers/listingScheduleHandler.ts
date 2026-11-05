/**
 * Scheduled-listing activation sweep handler — sellflow-v2 BE2.
 *
 * Thin BullMQ adapter over `activateScheduledListings` (lib/listingClone):
 * promotes `status='scheduled'` rows whose scheduled_at is due to 'active'
 * after activation validation + the publish risk gate, leaving invalid
 * drafts queued and parking risk-denied ones back on 'draft'.
 *
 * Mirrors the auctionSweepHandler shape: a single exported async function
 * taking the job reason, the shared `db` pool singleton, and metrics via
 * `recordBackgroundJob` — no Fastify dependency, so the standalone worker
 * process drains it identically to the API's inline worker set.
 *
 * Wiring (parent-owned, documented in BE2-report.md MERGE-NOTES):
 *   - lib/queues.ts dispatch branch 'listing_schedule_sweep' → optional
 *     `handleListingScheduleSweepJob` slot with a dynamic-import fallback
 *     to this module (drains in both run modes without an index.ts edit).
 *   - `enqueueListingScheduleSweepJob('scheduled')` on a ~30s timer —
 *     same cadence class as the scheduled-publication sweep (SLO: go live
 *     within ~60s of scheduled_at).
 */
import { db } from '../../db/pool.js';
import { logger } from '../../lib/logger.js';
import { recordBackgroundJob } from '../../lib/metrics.js';
import { activateScheduledListings } from '../../lib/listingClone.js';

export type ListingScheduleSweepReason = 'interval' | 'scheduled' | 'manual';

/**
 * Sweep due scheduled listings. Returns the number of rows whose status
 * changed (activated + held + blocked) — skipped rows are reported in
 * logs, not counted as processed work.
 */
export async function sweepScheduledListings(
  reason: ListingScheduleSweepReason = 'scheduled',
): Promise<number> {
  try {
    const summary = await activateScheduledListings(db);
    const processed =
      summary.activated.length + summary.held.length + summary.blocked.length;

    if (summary.scanned > 0) {
      logger.info(
        {
          reason,
          scanned: summary.scanned,
          activated: summary.activated.length,
          held: summary.held.length,
          skipped: summary.skipped.length,
          blocked: summary.blocked.length,
        },
        'listing_schedule_sweep_complete',
      );
    }
    recordBackgroundJob({
      queue: 'infra_ops',
      job: 'listing_schedule_sweep',
      result: 'completed',
    });
    return processed;
  } catch (error) {
    recordBackgroundJob({
      queue: 'infra_ops',
      job: 'listing_schedule_sweep',
      result: 'failed',
    });
    logger.error({ err: error, reason }, 'listing_schedule_sweep_failed');
    throw error;
  }
}
