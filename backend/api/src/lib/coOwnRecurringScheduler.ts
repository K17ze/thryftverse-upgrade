import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { signToken } from './auth.js';

interface DueSchedule {
  id: string; user_id: string; asset_id: string; units_per_execution: number;
  frequency: 'weekly' | 'biweekly' | 'monthly'; next_execution_at: Date | string;
  max_price_gbp_minor: string | number | null;
}
type ClaimedSchedule = DueSchedule & { scheduled_for: Date; idempotency_key: string };

function safeMaxPriceGbpMinor(value: string | number): number {
  const text = String(value);
  if (!/^\d+$/.test(text)) throw Object.assign(new Error('Saved recurring-order cap is not a valid minor-unit integer'), { code: 'INVALID_MAX_PRICE_CAP', definite: true });
  const exact = BigInt(text);
  if (exact <= 0n || exact > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw Object.assign(new Error('Saved recurring-order cap is outside the supported exact minor-unit range'), { code: 'MAX_PRICE_CAP_OUT_OF_RANGE', definite: true });
  }
  return Number(exact);
}

function addFrequency(date: Date, frequency: DueSchedule['frequency']): Date {
  const next = new Date(date);
  if (frequency === 'weekly') next.setUTCDate(next.getUTCDate() + 7);
  else if (frequency === 'biweekly') next.setUTCDate(next.getUTCDate() + 14);
  else {
    const day = next.getUTCDate();
    next.setUTCDate(1);
    next.setUTCMonth(next.getUTCMonth() + 1);
    const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
    next.setUTCDate(Math.min(day, lastDay));
  }
  return next;
}

function idempotencyKey(orderId: string, scheduledFor: Date): string {
  // Keep the key stable while leaving room under the shared route's 140
  // character limit for its separate reservation key suffix.
  const stamp = scheduledFor.toISOString();
  const digest = crypto.createHash('sha256').update(`${orderId}|${stamp}`).digest('hex').slice(0, 48);
  return `recurring_${digest}`;
}

export async function finalizeExecution(pool: Pool, schedule: DueSchedule & { scheduled_for: Date }, orderId: string): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const finalized = await client.query(
      `UPDATE coown_recurring_order_executions
       SET status = 'executed', order_id = $3, error_code = NULL, error_message = NULL, completed_at = NOW()
       WHERE recurring_order_id = $1 AND scheduled_for = $2 AND status = 'pending'
       RETURNING id`,
      [schedule.id, schedule.scheduled_for, orderId],
    );
    if (finalized.rows.length) {
      await client.query(
        `UPDATE coown_recurring_orders
         SET executions_count = executions_count + 1, last_execution_status = 'executed',
             last_execution_at = NOW(), last_execution_error = NULL, last_order_id = $2, updated_at = NOW()
         WHERE id = $1`,
        [schedule.id, orderId],
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally { client.release(); }
}

async function markDefiniteFailure(pool: Pool, schedule: DueSchedule & { scheduled_for: Date }, code: string, message: string): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const failed = await client.query(
      `UPDATE coown_recurring_order_executions SET status = 'failed', error_code = $3,
       error_message = $4, completed_at = NOW()
       WHERE recurring_order_id = $1 AND scheduled_for = $2 AND status = 'pending' RETURNING id`,
      [schedule.id, schedule.scheduled_for, code, message.slice(0, 500)],
    );
    if (failed.rows.length) {
      await client.query(
        `UPDATE coown_recurring_orders SET last_execution_status = 'failed', last_execution_at = NOW(),
         last_execution_error = $2, updated_at = NOW() WHERE id = $1`,
        [schedule.id, `${code}: ${message.slice(0, 500)}`],
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally { client.release(); }
}

/** Claim due schedules durably, then submit each through the same reserve and
 * place routes used by interactive orders. The route-level eligibility,
 * balance and settlement checks remain authoritative. */
export async function executeClaimedCoOwnRecurringSchedule(
  app: FastifyInstance,
  pool: Pool,
  schedule: ClaimedSchedule,
  createToken: typeof signToken = signToken,
): Promise<void> {
  const sessionId = `recurring_${crypto.randomUUID()}`;
  let reservationId: string | null = null;
  try {
    await pool.query(
      `INSERT INTO user_sessions (id, user_id, user_agent, ip_address) VALUES ($1, $2, 'co-own-recurring-worker', NULL)`,
      [sessionId, schedule.user_id],
    );
    const token = await createToken({ sub: schedule.user_id, role: 'user', sid: sessionId, typ: 'access' });
    const lookup = await app.inject({
      method: 'GET',
      url: `/co-own/assets/${encodeURIComponent(schedule.asset_id)}/orders/lookup-by-key/${encodeURIComponent(schedule.idempotency_key)}`,
      headers: { authorization: `Bearer ${token}` },
    });
    const lookupPayload = lookup.json() as { ok?: boolean; status?: string; order?: { id?: string } };
    if (lookup.statusCode === 200 && lookupPayload.status === 'acknowledged' && lookupPayload.order?.id) {
      await finalizeExecution(pool, schedule, lookupPayload.order.id);
      return;
    }
    if (lookup.statusCode !== 404) {
      throw Object.assign(new Error(`Order lookup unresolved (${lookup.statusCode})`), { unresolved: true });
    }
    const activeResult = await pool.query<{ active: boolean }>(`SELECT active FROM coown_recurring_orders WHERE id = $1`, [schedule.id]);
    if (!activeResult.rows[0]?.active) {
      await pool.query(
        `UPDATE coown_recurring_order_executions SET status = 'skipped', error_code = 'SCHEDULE_CANCELLED',
         error_message = 'Schedule was cancelled before an order was placed', completed_at = NOW()
         WHERE recurring_order_id = $1 AND scheduled_for = $2 AND status = 'pending'`,
        [schedule.id, schedule.scheduled_for],
      );
      return;
    }
    const asset = await pool.query<{ unit_price_gbp: string | number }>(
      `SELECT unit_price_gbp FROM coOwn_assets WHERE id = $1`, [schedule.asset_id],
    );
    if (!asset.rows[0]) throw Object.assign(new Error('Co-Own asset no longer exists'), { code: 'ASSET_NOT_FOUND' });
    const maxPriceGbp = schedule.max_price_gbp_minor == null
      ? Number(asset.rows[0].unit_price_gbp)
      : safeMaxPriceGbpMinor(schedule.max_price_gbp_minor) / 100;
    const reservation = await app.inject({
      method: 'POST', url: `/co-own/assets/${encodeURIComponent(schedule.asset_id)}/orders/reserve`,
      headers: { authorization: `Bearer ${token}` },
      payload: { userId: schedule.user_id, side: 'buy', units: schedule.units_per_execution, orderType: 'protected_market', maxPriceGbp, idempotencyKey: `${schedule.idempotency_key}_reserve` },
    });
    const reservationPayload = reservation.json() as { ok?: boolean; reservation?: { id: string }; code?: string; error?: string; message?: string };
    if (reservation.statusCode < 200 || reservation.statusCode >= 300 || !reservationPayload.reservation?.id) {
      const status = reservation.statusCode;
      throw Object.assign(new Error(reservationPayload.message ?? reservationPayload.error ?? 'Order reservation failed'), {
        code: reservationPayload.code ?? `HTTP_${status}`,
        definite: status >= 400 && status < 500,
      });
    }
    reservationId = reservationPayload.reservation.id;
    const placed = await app.inject({
      method: 'POST', url: `/co-own/assets/${encodeURIComponent(schedule.asset_id)}/orders`,
      headers: { authorization: `Bearer ${token}` },
      payload: { userId: schedule.user_id, side: 'buy', units: schedule.units_per_execution, orderType: 'protected_market', maxPriceGbp, reservationId, idempotencyKey: schedule.idempotency_key, timeInForce: 'GFD' },
    });
    const placedPayload = placed.json() as { ok?: boolean; order?: { id?: string }; code?: string; error?: string; message?: string };
    if (placed.statusCode >= 500) throw Object.assign(new Error('Order placement result is ambiguous'), { unresolved: true });
    if (placed.statusCode < 200 || placed.statusCode >= 300 || !placedPayload.ok) {
      throw Object.assign(new Error(placedPayload.message ?? placedPayload.error ?? 'Order placement failed'), {
        code: placedPayload.code ?? `HTTP_${placed.statusCode}`,
        definite: placed.statusCode >= 400 && placed.statusCode < 500,
      });
    }
    const resultOrderId = placedPayload.order?.id;
    if (!resultOrderId) throw Object.assign(new Error('Order acknowledgement omitted its id'), { unresolved: true });
    await finalizeExecution(pool, schedule, resultOrderId);
  } catch (error) {
    const typed = error as Error & { code?: string };
    const detail = error as Error & { code?: string; definite?: boolean };
    if (detail.definite) {
      await markDefiniteFailure(pool, schedule, typed.code ?? 'EXECUTION_REJECTED', typed.message);
    } else {
      app.log.error({ err: error, recurringOrderId: schedule.id }, 'Recurring order outcome unresolved; will reconcile by key');
    }
    if (detail.definite && reservationId) {
      await app.inject({ method: 'DELETE', url: `/co-own/assets/${encodeURIComponent(schedule.asset_id)}/orders/reserve/${encodeURIComponent(reservationId)}`, headers: { authorization: `Bearer ${await createToken({ sub: schedule.user_id, role: 'user', sid: sessionId, typ: 'access' })}` } }).catch(() => undefined);
    }
  } finally {
    await pool.query(`UPDATE user_sessions SET revoked_at = NOW() WHERE id = $1 AND revoked_at IS NULL`, [sessionId]).catch(() => undefined);
  }
}

export async function runCoOwnRecurringOrderSweep(app: FastifyInstance, pool: Pool): Promise<void> {
  const client = await pool.connect();
  let claimed: Array<DueSchedule & { scheduled_for: Date; idempotency_key: string }> = [];
  try {
    await client.query('BEGIN');
    const due = await client.query<DueSchedule>(
      `SELECT id, user_id, asset_id, units_per_execution, frequency, next_execution_at, max_price_gbp_minor
       FROM coown_recurring_orders
       WHERE active = TRUE AND next_execution_at <= NOW()
       ORDER BY next_execution_at, id
       FOR UPDATE SKIP LOCKED LIMIT 25`,
    );
    const recovering = await client.query<DueSchedule & { scheduled_for: Date; idempotency_key: string }>(
      `SELECT o.id, o.user_id, o.asset_id, o.units_per_execution, o.frequency,
              o.next_execution_at, o.max_price_gbp_minor,
              e.scheduled_for, e.idempotency_key
       FROM coown_recurring_order_executions e
       JOIN coown_recurring_orders o ON o.id = e.recurring_order_id
       WHERE e.status = 'pending' AND e.attempted_at < NOW() - INTERVAL '2 minutes'
       ORDER BY e.attempted_at
       FOR UPDATE OF e SKIP LOCKED LIMIT 25`,
    );
    for (const row of recovering.rows) {
      await client.query('UPDATE coown_recurring_order_executions SET attempted_at = NOW() WHERE recurring_order_id = $1 AND scheduled_for = $2', [row.id, row.scheduled_for]);
      claimed.push(row);
    }
    for (const row of due.rows) {
      const scheduledFor = new Date(row.next_execution_at);
      const key = idempotencyKey(row.id, scheduledFor);
      const inserted = await client.query(
        `INSERT INTO coown_recurring_order_executions (recurring_order_id, scheduled_for, idempotency_key)
         VALUES ($1, $2, $3) ON CONFLICT (recurring_order_id, scheduled_for) DO NOTHING RETURNING id`,
        [row.id, scheduledFor, key],
      );
      // Advance from the original due date to preserve cadence and skip
      // overdue periods rather than firing a burst after downtime.
      let next = addFrequency(scheduledFor, row.frequency);
      while (next <= new Date()) next = addFrequency(next, row.frequency);
      await client.query(
        `UPDATE coown_recurring_orders SET next_execution_at = $2, updated_at = NOW() WHERE id = $1`,
        [row.id, next],
      );
      if (inserted.rows.length) claimed.push({ ...row, scheduled_for: scheduledFor, idempotency_key: key });
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }

  for (const schedule of claimed) await executeClaimedCoOwnRecurringSchedule(app, pool, schedule);
}

export function startCoOwnRecurringOrderScheduler(app: FastifyInstance, pool: Pool): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await runCoOwnRecurringOrderSweep(app, pool); }
    catch (error) { app.log.error({ err: error }, 'Co-Own recurring order sweep failed'); }
    finally { running = false; }
  };
  const timer = setInterval(() => void tick(), 30_000);
  timer.unref?.();
  const startup = setTimeout(() => void tick(), 12_000);
  startup.unref?.();
  return () => { clearInterval(timer); clearTimeout(startup); };
}
