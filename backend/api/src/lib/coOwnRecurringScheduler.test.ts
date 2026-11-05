import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { executeClaimedCoOwnRecurringSchedule, runCoOwnRecurringOrderSweep } from './coOwnRecurringScheduler.js';

const schedule = {
  id: 'recurring-a', user_id: 'user-a', asset_id: 'asset-a', units_per_execution: 2,
  frequency: 'weekly' as const, next_execution_at: new Date('2026-10-30T00:00:00Z'),
  max_price_gbp_minor: null, scheduled_for: new Date('2026-10-29T00:00:00Z'),
  idempotency_key: 'recurring_stable-key',
};

function runtimeHarness(options: { active?: boolean; failFinalizeOnce?: boolean; existingOrderId?: string; maxPriceGbpMinor?: string | number } = {}) {
  const state = { active: options.active ?? true, attempt: 'pending', orderId: null as string | null, executions: 0, failFinalizeOnce: options.failFinalizeOnce ?? false, errorCode: null as string | null };
  const sessions = new Set<string>();
  const pool = {
    async query(sql: string, params: unknown[] = []) {
      if (sql.includes('INSERT INTO user_sessions')) { sessions.add(String(params[0])); return { rows: [] }; }
      if (sql.includes('UPDATE user_sessions')) { sessions.delete(String(params[0])); return { rows: [] }; }
      if (sql.includes('SELECT active FROM coown_recurring_orders')) return { rows: state.active ? [{ active: true }] : [] };
      if (sql.includes('SELECT unit_price_gbp FROM coOwn_assets')) return { rows: [{ unit_price_gbp: '12.3456' }] };
      if (sql.includes("SET status = 'skipped'")) { state.attempt = 'skipped'; return { rows: [] }; }
      throw new Error(`Unexpected pool query: ${sql}`);
    },
    async connect() {
      return {
        async query(sql: string, params: unknown[] = []) {
          if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
          if (sql.includes('UPDATE coown_recurring_order_executions')) {
            if (state.failFinalizeOnce) { state.failFinalizeOnce = false; throw new Error('simulated receipt write failure'); }
            if (sql.includes("status = 'failed'")) { state.attempt = 'failed'; state.errorCode = String(params[2]); return { rows: [{ id: 'execution-a' }] }; }
            if (state.attempt !== 'pending') return { rows: [] };
            state.attempt = String(params[2] ? 'executed' : state.attempt);
            state.orderId = String(params[2]);
            return { rows: [{ id: 'execution-a' }] };
          }
          if (sql.includes('UPDATE coown_recurring_orders') && sql.includes('executions_count = executions_count + 1')) {
            state.executions += 1;
            return { rows: [] };
          }
          if (sql.includes('UPDATE coown_recurring_orders') && sql.includes("last_execution_status = 'failed'")) {
            return { rows: [] };
          }
          throw new Error(`Unexpected client query: ${sql}`);
        },
        release() {},
      };
    },
  } as unknown as Pool;
  const orders = new Map<string, string>();
  if (options.existingOrderId) orders.set(schedule.idempotency_key, options.existingOrderId);
  let lostFirstResponse = true;
  const seenLookups: string[] = [];
  const placedPayloads: Array<Record<string, unknown>> = [];
  const app = {
    log: { error() {} },
    async inject(request: { method: string; url: string; payload?: Record<string, unknown> }) {
      if (request.method === 'GET') {
        const key = decodeURIComponent(request.url.split('/').at(-1)!);
        seenLookups.push(key);
        const id = orders.get(key);
        return { statusCode: id ? 200 : 404, json: () => id ? { ok: true, status: 'acknowledged', order: { id } } : { ok: false } };
      }
      if (request.url.endsWith('/orders/reserve')) {
        return { statusCode: 200, json: () => ({ ok: true, reservation: { id: 'reservation-a' } }) };
      }
      if (request.url.endsWith('/orders')) {
        placedPayloads.push(request.payload ?? {});
        const key = String(request.payload?.idempotencyKey);
        const id = 'order-receipt-42';
        orders.set(key, id); // route committed before its response was lost
        if (lostFirstResponse) { lostFirstResponse = false; return { statusCode: 500, json: () => ({ ok: false }) }; }
        return { statusCode: 200, json: () => ({ ok: true, order: { id } }) };
      }
      throw new Error(`Unexpected route ${request.method} ${request.url}`);
    },
  } as unknown as FastifyInstance;
  return { app, pool, state, sessions, seenLookups, placedPayloads, orders, maxPriceGbpMinor: options.maxPriceGbpMinor };
}

const token = async () => 'test-access-token';

describe('Co-Own recurring scheduler transport recovery', () => {
  it('recovers a committed order after the placement response is lost and the receipt write fails', async () => {
    const harness = runtimeHarness({ failFinalizeOnce: true });
    await executeClaimedCoOwnRecurringSchedule(harness.app, harness.pool, schedule, token);
    assert.equal(harness.state.attempt, 'pending');
    assert.equal(harness.state.executions, 0);
    assert.equal(harness.placedPayloads.length, 1);

    await executeClaimedCoOwnRecurringSchedule(harness.app, harness.pool, schedule, token);
    assert.equal(harness.state.attempt, 'pending', 'failed receipt persistence remains recoverable');
    assert.equal(harness.state.executions, 0);

    await executeClaimedCoOwnRecurringSchedule(harness.app, harness.pool, schedule, token);
    assert.equal(harness.seenLookups.length, 3);
    assert.deepEqual(harness.seenLookups, [schedule.idempotency_key, schedule.idempotency_key, schedule.idempotency_key]);
    assert.equal(harness.placedPayloads.length, 1, 'recovery looks up exact key instead of placing a duplicate');
    assert.equal(harness.state.attempt, 'executed');
    assert.equal(harness.state.orderId, 'order-receipt-42');
    assert.equal(harness.state.executions, 1);
    assert.equal(harness.sessions.size, 0, 'short-lived sessions are revoked on both passes');
  });

  it('uses the real reservation response envelope and rechecks cancellation before reserving', async () => {
    const harness = runtimeHarness({ active: true });
    // Replace only the order response behavior to verify the reservation ID
    // returned by the regular route is forwarded into the placement command.
    await executeClaimedCoOwnRecurringSchedule(harness.app, harness.pool, schedule, token);
    assert.equal(harness.placedPayloads[0]?.reservationId, 'reservation-a');

    const cancelled = runtimeHarness({ active: false });
    await executeClaimedCoOwnRecurringSchedule(cancelled.app, cancelled.pool, schedule, token);
    assert.equal(cancelled.placedPayloads.length, 0);
    assert.equal(cancelled.state.attempt, 'skipped');
  });

  it('sweeps a stale pending attempt by reconciling its stored key before any new order', async () => {
    const harness = runtimeHarness({ existingOrderId: 'order-committed-before-worker-crash' });
    const originalConnect = harness.pool.connect.bind(harness.pool);
    let claimTransaction = true;
    const pool = {
      query: harness.pool.query.bind(harness.pool),
      async connect() {
        if (!claimTransaction) return originalConnect();
        claimTransaction = false;
        return {
          async query(sql: string) {
            if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
            if (sql.includes('FROM coown_recurring_orders') && sql.includes('WHERE active = TRUE')) return { rows: [] };
            if (sql.includes('FROM coown_recurring_order_executions e')) return { rows: [schedule] };
            if (sql.includes('SET attempted_at = NOW()')) return { rows: [] };
            throw new Error(`Unexpected sweep query: ${sql}`);
          },
          release() {},
        };
      },
    } as unknown as Pool;

    await runCoOwnRecurringOrderSweep(harness.app, pool);
    assert.deepEqual(harness.seenLookups, [schedule.idempotency_key]);
    assert.equal(harness.placedPayloads.length, 0);
    assert.equal(harness.state.attempt, 'executed');
    assert.equal(harness.state.orderId, 'order-committed-before-worker-crash');
    assert.equal(harness.state.executions, 1);
  });

  it('fails closed on a legacy cap outside the exact JavaScript integer range', async () => {
    const harness = runtimeHarness({ maxPriceGbpMinor: '9007199254740992' });
    await executeClaimedCoOwnRecurringSchedule(
      harness.app,
      harness.pool,
      { ...schedule, max_price_gbp_minor: harness.maxPriceGbpMinor! },
      token,
    );
    assert.equal(harness.state.attempt, 'failed');
    assert.equal(harness.state.errorCode, 'MAX_PRICE_CAP_OUT_OF_RANGE');
    assert.equal(harness.placedPayloads.length, 0, 'unsafe stored money never reaches reservation or order placement');
    assert.equal(harness.sessions.size, 0, 'worker session is revoked after the failed attempt');
  });
});
