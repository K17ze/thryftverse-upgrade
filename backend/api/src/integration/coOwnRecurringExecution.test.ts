import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Pool } from 'pg';
import { finalizeExecution } from '../lib/coOwnRecurringScheduler.js';
import { closeBackgroundQueues } from '../lib/queues.js';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL ?? 'postgresql://thryftverse:thryftverse@localhost:5432/thryftverse',
  max: 4,
});
const skip = process.env.SKIP_INTEGRATION === 'true';
const suffix = `${Date.now()}_${Math.floor(Math.random() * 1_000_000)}`;
const userId = `recurring_test_${suffix}`;
const scheduleId = `recurring_schedule_${suffix}`;
const scheduledFor = new Date();

describe('Co-Own recurring execution durable receipt', { skip }, () => {
  before(async () => {
    await pool.query(`INSERT INTO users (id, username) VALUES ($1, $2)`, [userId, `rec_${suffix}`]);
    await pool.query(
      `INSERT INTO coown_recurring_orders (id, user_id, asset_id, side, units_per_execution, frequency, next_execution_at)
       VALUES ($1, $2, $3, 'buy', 1, 'weekly', NOW() + INTERVAL '1 year')`,
      [scheduleId, userId, `missing_asset_${suffix}`],
    );
    await pool.query(
      `INSERT INTO coown_recurring_order_executions (recurring_order_id, scheduled_for, idempotency_key, status)
       VALUES ($1, $3, $2, 'pending')`,
      [scheduleId, `recurring_test_key_${suffix}`, scheduledFor],
    );
  });

  after(async () => {
    await pool.query(`DELETE FROM coown_recurring_orders WHERE id = $1`, [scheduleId]);
    await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);
    await pool.end();
    await closeBackgroundQueues();
  });

  it('finalizes an acknowledged order once under concurrent/replayed receipt writes', async () => {
    const schedule = {
      id: scheduleId,
      user_id: userId,
      asset_id: `missing_asset_${suffix}`,
      units_per_execution: 1,
      frequency: 'weekly' as const,
      next_execution_at: new Date(),
      max_price_gbp_minor: null,
      scheduled_for: scheduledFor,
    };

    // Two sweep workers may both reconcile the same idempotency key after a
    // lost HTTP response. The pending→executed transition owns the increment.
    await Promise.all([
      finalizeExecution(pool, schedule, 'order-receipt-42'),
      finalizeExecution(pool, schedule, 'order-receipt-42'),
    ]);

    const result = await pool.query<{
      executions_count: number;
      last_order_id: string | null;
      status: string;
      order_id: string | null;
    }>(
      `SELECT o.executions_count, o.last_order_id, e.status, e.order_id
       FROM coown_recurring_orders o
       JOIN coown_recurring_order_executions e ON e.recurring_order_id = o.id
       WHERE o.id = $1`,
      [scheduleId],
    );
    assert.deepEqual(result.rows[0], {
      executions_count: 1,
      last_order_id: 'order-receipt-42',
      status: 'executed',
      order_id: 'order-receipt-42',
    });
  });
});
