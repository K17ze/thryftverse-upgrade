import type { PoolClient } from 'pg';

type Queryable = Pick<PoolClient, 'query'>;

/**
 * Release a creator's matured earnings: 'pending' → 'available' once the
 * entry's available_at has passed.
 *
 * order.fulfilled writes every commission as 'pending' with available_at set
 * thirty days after delivery (workers/handlers/outboxDrainHandler.ts), and
 * POST /creator/analytics/earnings/payout pays only 'available' rows. Nothing
 * else in the backend ever moved an earning between those two states - the
 * only writer of 'available' was the failed-payout release below - so an
 * ordinary commission never became payable, the earnings screen showed it as
 * Estimated forever, and the payout control never appeared.
 *
 * Scoped to one creator and served by the (creator_id, status, available_at)
 * index from migration 202, so it is cheap enough to run on the creator's own
 * reads and inside the payout transaction - the two places that state or move
 * this money - without a background sweep that would have to run before
 * either of them could be truthful. Idempotent: a released row is no longer
 * 'pending'. Rows with no available_at are left alone; there is no date on
 * which they can be said to have matured.
 *
 * A refund reversal leg copies its earning's status and available_at
 * (outboxDrainHandler 'order.refunded'), so the clawback matures in the same
 * statement as the money it offsets and the two never sit in different
 * buckets.
 */
export async function releaseMaturedCreatorEarnings(
  client: Queryable,
  creatorId: string,
  now: Date = new Date()
): Promise<number> {
  const result = await client.query(
    `UPDATE creator_earning_entries
        SET status = 'available'
      WHERE creator_id = $1
        AND status = 'pending'
        AND available_at IS NOT NULL
        AND available_at <= $2`,
    [creatorId, now.toISOString()]
  );
  return result.rowCount ?? 0;
}

/**
 * Creator-earnings settlement for bank-destination payouts.
 *
 * POST /creators/me/payouts with destination='bank' inserts a negative
 * 'payout' entry and moves the source entries to 'held' (linked back via
 * reversed_entry_id), while the payout_request is only 'requested'. When
 * the rail later settles:
 *
 *   paid      → payout entry + held sources flip to 'paid'
 *   failed    → sources release back to 'available', payout entry 'reversed'
 *   cancelled → same as failed — the money never moved, creator can re-request
 *
 * Idempotent: only 'held' rows are touched, so replaying a settlement is a
 * no-op. Safe on partially-migrated databases: if migration 308 has not run,
 * related_payout_request_id is absent and the function returns without
 * touching earnings.
 */
export async function settleCreatorEarningEntries(
  client: PoolClient,
  payoutRequestId: string,
  targetStatus: 'paid' | 'failed' | 'cancelled'
): Promise<{ settled: boolean }> {
  const linkColumn = await client.query<{ present: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'creator_earning_entries'
         AND column_name = 'related_payout_request_id'
     ) AS present`
  );
  if (!linkColumn.rows[0]?.present) {
    return { settled: false };
  }

  const linked = await client.query<{ id: string }>(
    `SELECT id FROM creator_earning_entries
     WHERE related_payout_request_id = $1 AND entry_type = 'payout'
     LIMIT 1`,
    [payoutRequestId]
  );
  const payoutEntryId = linked.rows[0]?.id;
  if (!payoutEntryId) {
    return { settled: false };
  }

  if (targetStatus === 'paid') {
    await client.query(
      `UPDATE creator_earning_entries SET status = 'paid'
       WHERE (id = $1 OR reversed_entry_id = $1) AND status = 'held'`,
      [payoutEntryId]
    );
  } else {
    // failed / cancelled — money never moved; release the sources so the
    // creator can re-request, and mark the payout entry reversed.
    await client.query(
      `UPDATE creator_earning_entries
       SET status = 'available', reversed_entry_id = NULL
       WHERE reversed_entry_id = $1 AND status = 'held'`,
      [payoutEntryId]
    );
    await client.query(
      `UPDATE creator_earning_entries SET status = 'reversed'
       WHERE id = $1 AND status = 'held'`,
      [payoutEntryId]
    );
  }
  return { settled: true };
}
