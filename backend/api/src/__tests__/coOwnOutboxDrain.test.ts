/**
 * PKG-03 regression coverage — Co-Own outbox drain (alert + DRIP receipts).
 *
 * Invariants under test (each fails on the pre-fix behavior):
 *
 *   SEP20-FIN-11 — an alert event whose triggering mark came from the
 *     appraisal/reference price carries tradeId: null. The old schema
 *     (`z.string().optional()`) rejected the event → dead-letter retry loop
 *     → user never notified even though the alert was already marked
 *     triggered. The event must parse, notify, and complete — and the copy
 *     must disclose which mark source fired.
 *
 *   SEP20-FIN-12 — a re-armed alert emits a SECOND notification with a
 *     distinct idempotency key (per-activation). The old code keyed the
 *     notification by the lifetime alert id, so the second delivery was
 *     deduped away.
 *
 *   SEP20-FIN-14 — a 'retained_cash' DRIP receipt must not claim cash was
 *     credited ("stays in your balance as cash" / "paid as cash") when the
 *     worker only verified the balance was short and bought nothing.
 *
 * The notification pipeline (workerRuntime.queueUserNotification) is
 * stubbed via a module-loader hook — the drain's real zod parsing, copy
 * and idempotency-key construction run for real; only the final enqueue
 * is captured.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

// Stub workerRuntime before the dynamic import so queueUserNotification
// calls land on a global sink (workerRuntime also pulls redis/queues —
// the stub keeps this test hermetic).
const loaderSource = [
  'export async function load(url, context, nextLoad) {',
  "  if (url.includes('/lib/workerRuntime')) {",
  '    return {',
  '      format: "module",',
  "      source: 'globalThis.__notifSink = globalThis.__notifSink ?? []; export async function queueUserNotification(input) { globalThis.__notifSink.push(input); return \"notif_test\"; }',",
  '      shortCircuit: true,',
  '    };',
  '  }',
  '  return nextLoad(url, context);',
  '}',
].join('\n');
const loaderUrl =
  'data:text/javascript;base64,' + Buffer.from(loaderSource).toString('base64');
register(loaderUrl, import.meta.url);

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';

const { processDomainOutboxBatch } = await import(
  '../workers/handlers/outboxDrainHandler.js'
);
const { db } = await import('../db/pool.js');

type QueuedNotification = {
  userId: string;
  title: string;
  body: string;
  eventType?: string;
  idempotencyKey?: string;
  payload?: Record<string, unknown>;
  route?: Record<string, unknown>;
};

function notifSink(): QueuedNotification[] {
  const g = globalThis as { __notifSink?: QueuedNotification[] };
  g.__notifSink = g.__notifSink ?? [];
  return g.__notifSink;
}

// ─── Fake outbox pool ───────────────────────────────────────────────────────

interface OutboxRow {
  id: string;
  aggregate_type: string;
  aggregate_id: string;
  event_type: string;
  event_version: number;
  payload: Record<string, unknown>;
  actor_id: string | null;
  correlation_id: string | null;
  causation_id: string | null;
  idempotency_key: string | null;
  status: string;
  attempts: number;
  last_error: string | null;
}

// A creator_earning_entries row, held the way the drain reads and writes it.
// amount_minor is signed, as it is in the table.
interface LedgerRow {
  id: string;
  creator_id: string;
  agreement_version: string;
  entry_type: string;
  amount_minor: number;
  currency: string;
  status: string;
  reversed_entry_id: string | null;
  related_order_id: string | null;
  related_refund_id: string | null;
  available_at: string | null;
}

interface ReturnCaseParties {
  order_id: string;
  buyer_id: string;
  seller_id: string;
}

function createFakePool(rows: OutboxRow[], ledger: LedgerRow[] = []) {
  const state = { rows, ledger, returnCases: {} as Record<string, ReturnCaseParties> };

  async function query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }> {
    const sql = text.replace(/\s+/g, ' ').trim();

    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
      return { rows: [], rowCount: 0 };
    }

    // claimDomainOutboxBatch — CTE claim.
    if (sql.startsWith('WITH claimable AS')) {
      const limit = Number(values![0]);
      const claimable = state.rows
        .filter((r) => r.status === 'pending')
        .slice(0, limit);
      for (const row of claimable) {
        row.status = 'processing';
        row.attempts += 1;
      }
      return {
        rows: claimable.map((r) => ({
          id: r.id,
          aggregate_type: r.aggregate_type,
          aggregate_id: r.aggregate_id,
          event_type: r.event_type,
          event_version: r.event_version,
          payload: r.payload,
          actor_id: r.actor_id,
          correlation_id: r.correlation_id,
          causation_id: r.causation_id,
          idempotency_key: r.idempotency_key,
          attempts: r.attempts,
        })) as T[],
        rowCount: claimable.length,
      };
    }

    // completeDomainOutboxEvent.
    if (sql.includes("SET status = 'completed'")) {
      const row = state.rows.find((r) => r.id === values![0]);
      if (row) row.status = 'completed';
      return { rows: [], rowCount: row ? 1 : 0 };
    }

    // failDomainOutboxEvent.
    if (sql.includes('SET status = CASE WHEN attempts >= 10')) {
      const row = state.rows.find((r) => r.id === values![0]);
      if (row) {
        row.status = row.attempts >= 10 ? 'dead' : 'pending';
        row.last_error = String(values![1]);
      }
      return { rows: [], rowCount: row ? 1 : 0 };
    }

    // Seller earnings ledger (order.refunded clawback) — find the earning the
    // refund is measured against.
    if (sql.includes("WHERE related_order_id = $1 AND entry_type = 'earned'")) {
      const row = state.ledger.find(
        (r) => r.related_order_id === values![0] && r.entry_type === 'earned',
      );
      if (!row) return { rows: [], rowCount: 0 };
      return {
        rows: [{
          id: row.id,
          creator_id: row.creator_id,
          agreement_version: row.agreement_version,
          amount_minor: String(row.amount_minor),
          currency: row.currency,
          status: row.status,
          available_at: row.available_at,
        }] as T[],
        rowCount: 1,
      };
    }

    // How much of that earning previous settled refunds already took back.
    if (sql.includes('AS reversed_minor FROM creator_earning_entries WHERE reversed_entry_id = $1')) {
      const sum = state.ledger
        .filter((r) => r.reversed_entry_id === values![0] && r.amount_minor < 0)
        .reduce((total, r) => total + -r.amount_minor, 0);
      return { rows: [{ reversed_minor: String(sum) }] as T[], rowCount: 1 };
    }

    // The clawback leg itself. Identified by the entry type named in its
    // VALUES - the only row the drain writes with that type - so the double
    // keeps matching it when the column list changes.
    if (sql.startsWith('INSERT INTO creator_earning_entries') && sql.includes("'refund_reversal'")) {
      const id = String(values![0]);
      if (!state.ledger.some((r) => r.id === id)) {
        state.ledger.push({
          id,
          creator_id: String(values![1]),
          agreement_version: String(values![2]),
          entry_type: 'refund_reversal',
          amount_minor: Number(values![3]),
          currency: String(values![4]),
          status: String(values![5]),
          reversed_entry_id: String(values![6]),
          related_order_id: String(values![7]),
          related_refund_id: String(values![8]),
          available_at: values![11] == null ? null : String(values![11]),
        });
      }
      return { rows: [], rowCount: 1 };
    }

    // A completed clawback moves the earning and its legs out of the money the
    // seller can still be paid.
    if (sql.startsWith("UPDATE creator_earning_entries SET status = 'reversed' WHERE (id = $1 OR (reversed_entry_id = $1 AND amount_minor < 0))")) {
      const target = String(values![0]);
      for (const row of state.ledger) {
        if (row.id === target || (row.reversed_entry_id === target && row.amount_minor < 0)) {
          row.status = 'reversed';
        }
      }
      return { rows: [], rowCount: 1 };
    }

    // return_case.transitioned - the parties are read from the case row.
    if (sql.startsWith('SELECT order_id, buyer_id, seller_id FROM return_cases WHERE id = $1')) {
      const found = state.returnCases[String(values![0])];
      return { rows: (found ? [found] : []) as T[], rowCount: found ? 1 : 0 };
    }

    throw new Error(`Unexpected query in test double: ${sql.slice(0, 140)}`);
  }

  const client = { query, release() {} };
  return {
    query,
    connect: async () => client,
    rows: state.rows,
    ledger: state.ledger,
    returnCases: state.returnCases,
  };
}

function setReturnCases(
  fake: { returnCases: Record<string, ReturnCaseParties> },
  cases: Record<string, ReturnCaseParties>,
): void {
  Object.assign(fake.returnCases, cases);
}

function patchPool(fake: { query: unknown; connect: unknown }) {
  const target = db as unknown as { query: unknown; connect: unknown };
  const original = { query: target.query, connect: target.connect };
  target.query = fake.query;
  target.connect = fake.connect;
  return () => {
    target.query = original.query;
    target.connect = original.connect;
  };
}

function alertEvent(overrides: {
  id: string;
  alertId: string;
  activationSeq?: number;
  tradeId?: string | null;
  markSource?: string;
}): OutboxRow {
  return {
    id: overrides.id,
    aggregate_type: 'coown_price_alert',
    aggregate_id: overrides.alertId,
    event_type: 'coown_price_alert_triggered',
    event_version: 1,
    payload: {
      alertId: overrides.alertId,
      ...(overrides.activationSeq != null ? { activationSeq: overrides.activationSeq } : {}),
      userId: 'user_1',
      assetId: 'asset_1',
      condition: 'above',
      triggerPriceGbpMinor: 250,
      currentPriceGbpMinor: 300,
      tradeId: overrides.tradeId === undefined ? 'trade_9' : overrides.tradeId,
      ...(overrides.markSource ? { markSource: overrides.markSource } : {}),
      reason: 'interval',
      triggeredAt: '2026-03-01T00:00:00.000Z',
    },
    actor_id: 'user_1',
    correlation_id: null,
    causation_id: null,
    idempotency_key: `coown_price_alert:${overrides.alertId}`,
    status: 'pending',
    attempts: 0,
    last_error: null,
  };
}

// ─── Tests ──────────────────────────────────────────────────────────────────

test('SEP20-FIN-11: null-tradeId appraisal alert parses, notifies with mark provenance, completes', async () => {
  notifSink().length = 0;
  const fake = createFakePool([
    alertEvent({ id: 'evt_a1', alertId: 'alert_1', activationSeq: 1, tradeId: null, markSource: 'reference' }),
  ]);
  const restore = patchPool(fake);
  try {
    const claimed = await processDomainOutboxBatch();
    assert.equal(claimed, 1);

    // Old behavior: Zod rejected tradeId:null → event stayed pending, no
    // notification ever delivered.
    assert.equal(fake.rows[0].status, 'completed');
    const notice = notifSink().find((n) => n.eventType === 'coown_price_alert_triggered');
    assert.ok(notice, 'notification was not queued');
    assert.equal(notice!.userId, 'user_1');
    assert.match(notice!.body, /reference\/appraisal price/, 'copy must disclose the reference/appraisal mark');
    assert.match(notice!.body, /£2\.50/, 'trigger price formatting');
    assert.equal(notice!.idempotencyKey, 'coown_price_alert_notif_alert_1_1');
    assert.equal((notice!.payload as Record<string, unknown>).tradeId, null);
    assert.equal((notice!.payload as Record<string, unknown>).markSource, 'reference');
  } finally {
    restore();
  }
});

test('SEP20-FIN-11: settled-trade mark discloses trade provenance', async () => {
  notifSink().length = 0;
  const fake = createFakePool([
    alertEvent({ id: 'evt_a2', alertId: 'alert_2', activationSeq: 1, tradeId: 'trade_9', markSource: 'trade' }),
  ]);
  const restore = patchPool(fake);
  try {
    await processDomainOutboxBatch();
    const notice = notifSink().find((n) => n.eventType === 'coown_price_alert_triggered');
    assert.ok(notice);
    assert.match(notice!.body, /last settled trade/);
    assert.equal((notice!.payload as Record<string, unknown>).tradeId, 'trade_9');
  } finally {
    restore();
  }
});

test('SEP20-FIN-12: re-armed alert delivers a SECOND notification with a distinct key', async () => {
  notifSink().length = 0;
  // Same alert, two activations — the outbox holds one event per activation
  // (the evaluator keys dedup by alertId:activationSeq).
  const fake = createFakePool([
    alertEvent({ id: 'evt_r1', alertId: 'alert_9', activationSeq: 1, tradeId: 'trade_1', markSource: 'trade' }),
    alertEvent({ id: 'evt_r2', alertId: 'alert_9', activationSeq: 2, tradeId: null, markSource: 'reference' }),
  ]);
  const restore = patchPool(fake);
  try {
    const claimed = await processDomainOutboxBatch();
    assert.equal(claimed, 2);

    const notices = notifSink().filter((n) => n.eventType === 'coown_price_alert_triggered');
    assert.equal(notices.length, 2, 'each activation must deliver its own notification');
    const keys = notices.map((n) => n.idempotencyKey).sort();
    // Old code keyed by lifetime alert id — both deliveries collapsed to
    // 'coown_price_alert_notif_alert_9' and the second was deduped away.
    assert.notEqual(keys[0], keys[1]);
    assert.deepEqual(keys, [
      'coown_price_alert_notif_alert_9_1',
      'coown_price_alert_notif_alert_9_2',
    ]);
    assert.ok(fake.rows.every((r) => r.status === 'completed'));
  } finally {
    restore();
  }
});

test('SEP20-FIN-12: legacy event without activationSeq keeps the lifetime dedup key', async () => {
  notifSink().length = 0;
  const fake = createFakePool([
    alertEvent({ id: 'evt_l1', alertId: 'alert_7', tradeId: 'trade_5' }),
  ]);
  const restore = patchPool(fake);
  try {
    await processDomainOutboxBatch();
    const notice = notifSink().find((n) => n.eventType === 'coown_price_alert_triggered');
    assert.ok(notice);
    assert.equal(notice!.idempotencyKey, 'coown_price_alert_notif_alert_7');
  } finally {
    restore();
  }
});

test('SEP20-FIN-14: retained_cash receipt does not claim a cash credit that was never verified', async () => {
  notifSink().length = 0;
  const fake = createFakePool([{
    id: 'evt_d1',
    aggregate_type: 'coown_distribution',
    aggregate_id: 'dist_1',
    event_type: 'coown_drip_receipt',
    event_version: 1,
    payload: {
      distributionId: 'dist_1',
      userId: 'user_1',
      assetId: 'asset_1',
      outcome: 'retained_cash',
      amountGbpMinor: 1000,
      tradeId: null,
      cause: 'insufficient_balance',
      spendableUnits: 5000,
      requiredUnits: 12500,
      recordedAt: '2026-03-01T00:00:00.000Z',
    },
    actor_id: 'user_1',
    correlation_id: null,
    causation_id: null,
    idempotency_key: 'coown_drip_receipt:dist_1',
    status: 'pending',
    attempts: 0,
    last_error: null,
  }]);
  const restore = patchPool(fake);
  try {
    const claimed = await processDomainOutboxBatch();
    assert.equal(claimed, 1);
    assert.equal(fake.rows[0].status, 'completed');

    const notice = notifSink().find((n) => n.eventType === 'coown_drip_receipt');
    assert.ok(notice, 'receipt notification missing');
    // The worker verified nothing was purchased — copy must say exactly
    // that, not "paid as cash" / "stays in your balance as cash".
    assert.notEqual(notice!.title, 'Distribution paid as cash');
    assert.doesNotMatch(notice!.body, /stays in your balance as cash/i);
    assert.doesNotMatch(notice!.body, /paid as cash/i);
    assert.match(notice!.body, /not reinvested|no units were purchased|unchanged/i);
    assert.equal((notice!.payload as Record<string, unknown>).spendableUnits, 5000);
    assert.equal((notice!.payload as Record<string, unknown>).requiredUnits, 12500);
  } finally {
    restore();
  }
});

// ─── Seller-earnings clawback fixtures ──────────────────────────────────────
//
// Invariants added with the refund settlement producer (routes/refunds.ts) and
// the rewritten order.refunded branch:
//
//   RCV-1 — a refund takes back its own share of the commission, in the same
//     status as the earning it offsets, and a replayed event adds nothing.
//     Old behavior: the leg was the whole refunded order amount against a
//     commission that is only a fraction of it, and the earning was flipped to
//     'reversed' on a part refund.
//   RCV-2 — separate settlements on one order accumulate.
//   RCV-3 — a refund covering the order retires the earning and its legs
//     together, so the payout request cannot pay money the buyer received.
//   RCV-4 — a refund with no earning on the order records nothing and is not
//     dead-lettered. A refund accepted before fulfilment is the ordinary case
//     for it: order.fulfilled has never run, so there is no commission, and
//     writing a reversal anyway would put money in the ledger that never was.

/** The 'earned' row order.fulfilled writes for a £100 order at a 10% rate. */
function earnedRow(overrides: {
  orderId?: string;
  status?: string;
  amountMinor?: number;
  availableAt?: string | null;
} = {}): LedgerRow {
  const orderId = overrides.orderId ?? 'ord_100';
  return {
    id: `ern_${orderId}_seller_1`,
    creator_id: 'seller_1',
    agreement_version: 'v3',
    entry_type: 'earned',
    amount_minor: overrides.amountMinor ?? 1000,
    currency: 'GBP',
    status: overrides.status ?? 'pending',
    reversed_entry_id: null,
    related_order_id: orderId,
    related_refund_id: null,
    // order.fulfilled sets available_at 30 days after delivery
    // (outboxDrainHandler.ts:776) — the earning is 'pending' until then.
    available_at: overrides.availableAt === undefined
      ? '2026-03-31T09:00:00.000Z'
      : overrides.availableAt,
  };
}

function refundSettlementEvent(input: {
  id: string;
  executionId: string;
  refundAmountGbp: number;
  orderId?: string;
  orderTotalGbp?: number;
  cumulativeRefundedGbp?: number;
}): OutboxRow {
  const orderId = input.orderId ?? 'ord_100';
  return {
    id: input.id,
    aggregate_type: 'order',
    aggregate_id: orderId,
    event_type: 'order.refunded',
    event_version: 1,
    payload: {
      orderId,
      refundExecutionId: input.executionId,
      refundAmountGbp: input.refundAmountGbp,
      orderTotalGbp: input.orderTotalGbp ?? 100,
      // What the buyer has been paid back for this order in total, this
      // execution included - the value routes/refunds.ts measures the
      // refund-card decision with.
      cumulativeRefundedGbp: input.cumulativeRefundedGbp ?? input.refundAmountGbp,
      refundedAt: '2026-03-01T09:00:00.000Z',
    },
    actor_id: 'op_admin',
    correlation_id: null,
    causation_id: null,
    idempotency_key: `refunded_${input.executionId}`,
    status: 'pending',
    attempts: 0,
    last_error: null,
  };
}

function legsFor(fake: { ledger: LedgerRow[] }, earningId: string): LedgerRow[] {
  return fake.ledger.filter((r) => r.reversed_entry_id === earningId && r.amount_minor < 0);
}

test('RCV-1: a part refund claws back its own share of the commission, and a replay adds nothing', async () => {
  const earning = earnedRow();
  const fake = createFakePool(
    [refundSettlementEvent({ id: 'evt_rv1', executionId: 'rfx_1', refundAmountGbp: 30 })],
    [earning],
  );
  const restore = patchPool(fake);
  try {
    assert.equal(await processDomainOutboxBatch(), 1);
    assert.equal(fake.rows[0].status, 'completed');

    const legs = legsFor(fake, earning.id);
    assert.equal(legs.length, 1, 'exactly one clawback leg per settled refund');
    // £30 back on a £100 order whose commission was £10: 30% of the commission,
    // not the £30 the buyer was paid.
    assert.equal(legs[0].amount_minor, -300);
    assert.equal(legs[0].entry_type, 'refund_reversal');
    assert.equal(legs[0].related_refund_id, 'rfx_1');
    assert.equal(legs[0].related_order_id, 'ord_100');
    // Same status as the earning it offsets, so the projection nets and the
    // payout request pays the remainder instead of the whole commission. This
    // earning is 'pending' - order.fulfilled creates it that way with
    // available_at thirty days out - so the clawback is pending too, and it
    // becomes usable on the same date the money it offsets does.
    assert.equal(legs[0].status, 'pending');
    assert.equal(legs[0].available_at, earning.available_at);
    // A part-refunded order still owes the seller the rest of the commission.
    assert.equal(earning.status, 'pending');

    // The drain retried the same event after a worker restart.
    fake.rows[0].status = 'pending';
    await processDomainOutboxBatch();
    assert.equal(legsFor(fake, earning.id).length, 1, 'a retried settlement must not claw twice');
    assert.equal(earning.status, 'pending');
  } finally {
    restore();
  }
});

test('RCV-2: two settlements on one order accumulate instead of replacing each other', async () => {
  // This earning is already payable money - the case where a clawback changes
  // what the payout request is allowed to move.
  const earning = earnedRow({ status: 'available', availableAt: null });
  const fake = createFakePool(
    [
      refundSettlementEvent({ id: 'evt_rv2a', executionId: 'rfx_2', refundAmountGbp: 30 }),
      refundSettlementEvent({
        id: 'evt_rv2b',
        executionId: 'rfx_3',
        refundAmountGbp: 20,
        cumulativeRefundedGbp: 50,
      }),
    ],
    [earning],
  );
  const restore = patchPool(fake);
  try {
    assert.equal(await processDomainOutboxBatch(), 2);

    const legs = legsFor(fake, earning.id).sort((a, b) => a.id.localeCompare(b.id));
    assert.equal(legs.length, 2);
    assert.deepEqual(legs.map((l) => l.id), ['rev_rfx_2', 'rev_rfx_3']);
    // The second settlement extends the clawback to 50% of the commission:
    // rev_rfx_3 takes the remaining 200, not a fresh 20% reading.
    assert.deepEqual(legs.map((l) => l.amount_minor), [-300, -200]);
    // Both legs sit in the same status as the money they offset. 'available' is
    // the status POST /creator/analytics/earnings/payout sums, so a reversal
    // placed here reduces what the seller can actually be paid - which is the
    // entire point of recording it.
    assert.deepEqual(legs.map((l) => l.status), ['available', 'available']);
    assert.deepEqual(legs.map((l) => l.available_at), [null, null]);
    // Half the order returned: half the commission accounted for, and the
    // earning is still money the seller is owed.
    assert.equal(legs.reduce((sum, l) => sum + l.amount_minor, 0), -500);
    assert.equal(earning.status, 'available');
    assert.equal(earning.amount_minor, 1000);
  } finally {
    restore();
  }
});

test('RCV-3: a refund covering the order retires the earning with the legs that took it', async () => {
  const earning = earnedRow();
  const partial = refundSettlementEvent({ id: 'evt_rv3a', executionId: 'rfx_4', refundAmountGbp: 30 });
  const rest = refundSettlementEvent({
    id: 'evt_rv3b',
    executionId: 'rfx_5',
    refundAmountGbp: 70,
    cumulativeRefundedGbp: 100,
  });
  const fake = createFakePool([partial, rest], [earning]);
  const restore = patchPool(fake);
  try {
    await processDomainOutboxBatch();

    assert.equal(legsFor(fake, earning.id).length, 2);
    const total = legsFor(fake, earning.id).reduce((sum, l) => sum + l.amount_minor, 0);
    // The whole £10 commission is accounted for - no more, which would take
    // back money the seller kept on the part that was not refunded.
    assert.equal(total, -1000);
    // Out of the money the seller can be paid: the payout request sums
    // status 'available' rows before it moves real money.
    assert.equal(earning.status, 'reversed');
    for (const leg of legsFor(fake, earning.id)) {
      assert.equal(leg.status, 'reversed');
    }
  } finally {
    restore();
  }
});

test('RCV-4: a refund with no earning on the order records nothing and is not dead-lettered', async () => {
  // A refund accepted before the order was fulfilled: order.fulfilled never
  // ran, so there is no commission on this order to claw back.
  const fake = createFakePool(
    [refundSettlementEvent({
      id: 'evt_rv4',
      executionId: 'rfx_6',
      orderId: 'ord_never_shipped',
      refundAmountGbp: 40,
    })],
    [],
  );
  const restore = patchPool(fake);
  try {
    assert.equal(await processDomainOutboxBatch(), 1);
    assert.equal(fake.rows[0].status, 'completed', 'no earning is not a reason to fail the event');
    assert.equal(fake.ledger.length, 0, 'no earning, no invented reversal');
  } finally {
    restore();
  }
});

test('DRIP reinvested receipt still delivers', async () => {
  notifSink().length = 0;
  const fake = createFakePool([{
    id: 'evt_d2',
    aggregate_type: 'coown_distribution',
    aggregate_id: 'dist_2',
    event_type: 'coown_drip_receipt',
    event_version: 1,
    payload: {
      distributionId: 'dist_2',
      userId: 'user_1',
      assetId: 'asset_1',
      outcome: 'reinvested',
      amountGbpMinor: 1000,
      tradeId: 'trade_88',
      units: 5,
      unitPriceGbp: 2,
      notionalGbp: 10,
      recordedAt: '2026-03-01T00:00:00.000Z',
    },
    actor_id: 'user_1',
    correlation_id: null,
    causation_id: null,
    idempotency_key: 'coown_drip_receipt:dist_2',
    status: 'pending',
    attempts: 0,
    last_error: null,
  }]);
  const restore = patchPool(fake);
  try {
    await processDomainOutboxBatch();
    const notice = notifSink().find((n) => n.eventType === 'coown_drip_receipt');
    assert.ok(notice);
    assert.equal(notice!.title, 'Distribution reinvested');
    assert.match(notice!.body, /5 units/);
    assert.equal((notice!.payload as Record<string, unknown>).tradeId, 'trade_88');
  } finally {
    restore();
  }
});

// ─── Return-case transitions reach the other party ─────────────────────────
// routes/returns.ts writes one 'return_case.transitioned' event per timeline
// row. The drain must tell the party waiting on the move - read from the case
// row, not the payload - and never the party who made it.

function returnTransitionEvent(input: {
  id: string;
  transitionId: string;
  returnCaseId?: string;
  fromStatus: string | null;
  toStatus: string;
  actorId: string;
  actorRole: string;
  remedy?: string | null;
  amountGbp?: number | null;
}): OutboxRow {
  const returnCaseId = input.returnCaseId ?? 'rc_1';
  return {
    id: input.id,
    aggregate_type: 'return_case',
    aggregate_id: returnCaseId,
    event_type: 'return_case.transitioned',
    event_version: 1,
    payload: {
      returnCaseId,
      transitionId: input.transitionId,
      fromStatus: input.fromStatus,
      toStatus: input.toStatus,
      actorId: input.actorId,
      actorRole: input.actorRole,
      remedy: input.remedy ?? null,
      amountGbp: input.amountGbp ?? null,
    },
    actor_id: input.actorId,
    correlation_id: null,
    causation_id: null,
    idempotency_key: `return_case_transitioned_${input.transitionId}`,
    status: 'pending',
    attempts: 0,
    last_error: null,
  };
}

test('RTN-1: a return request tells the seller, with the response window, and deep-links to the order', async () => {
  notifSink().length = 0;
  const fake = createFakePool([
    returnTransitionEvent({ id: 'evt_r1', transitionId: 'rce_1', fromStatus: null, toStatus: 'requested', actorId: 'buyer_1', actorRole: 'buyer' }),
  ]);
  setReturnCases(fake, { rc_1: { order_id: 'order_1', buyer_id: 'buyer_1', seller_id: 'seller_1' } });
  const restore = patchPool(fake);
  try {
    assert.equal(await processDomainOutboxBatch(), 1);
    const sent = notifSink().filter((n) => n.payload?.kind === 'return_case');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].userId, 'seller_1');
    assert.equal(sent[0].eventType, 'resolution_opened');
    assert.match(sent[0].body, /72 hours/);
    assert.deepEqual(sent[0].route, { screen: 'OrderDetail', params: { orderId: 'order_1' } });
    assert.equal(sent[0].idempotencyKey, 'return_case_rce_1_seller_1');
    assert.equal(fake.rows[0].status, 'completed');
  } finally {
    restore();
  }
});

test('RTN-2: an offer reaches the buyer as an action, stating the money; an operator close reaches both', async () => {
  notifSink().length = 0;
  const fake = createFakePool([
    returnTransitionEvent({
      id: 'evt_r2', transitionId: 'rce_2', fromStatus: 'inspected', toStatus: 'remedy_proposed',
      actorId: 'seller_1', actorRole: 'seller', remedy: 'partial_refund', amountGbp: 12.5,
    }),
    returnTransitionEvent({
      id: 'evt_r3', transitionId: 'rce_3', fromStatus: 'appealed', toStatus: 'closed',
      actorId: 'op_1', actorRole: 'operator',
    }),
  ]);
  setReturnCases(fake, { rc_1: { order_id: 'order_1', buyer_id: 'buyer_1', seller_id: 'seller_1' } });
  const restore = patchPool(fake);
  try {
    assert.equal(await processDomainOutboxBatch(), 2);
    const offer = notifSink().filter((n) => n.payload?.status === 'remedy_proposed');
    assert.deepEqual(offer.map((n) => n.userId), ['buyer_1']);
    assert.equal(offer[0].eventType, 'resolution_status_changed');
    assert.equal(offer[0].payload?.requiresAction, true);
    assert.match(offer[0].body, /£12\.50 refund/);

    const closed = notifSink().filter((n) => n.payload?.status === 'closed');
    assert.deepEqual(closed.map((n) => n.userId).sort(), ['buyer_1', 'seller_1']);
  } finally {
    restore();
  }
});

test('RTN-3: a seller recording their own shipment, or a vanished case, notifies nobody and completes', async () => {
  notifSink().length = 0;
  const fake = createFakePool([
    returnTransitionEvent({ id: 'evt_r4', transitionId: 'rce_4', fromStatus: 'approved', toStatus: 'reverse_shipped', actorId: 'seller_1', actorRole: 'seller' }),
    returnTransitionEvent({ id: 'evt_r5', transitionId: 'rce_5', returnCaseId: 'rc_gone', fromStatus: null, toStatus: 'requested', actorId: 'buyer_1', actorRole: 'buyer' }),
  ]);
  setReturnCases(fake, { rc_1: { order_id: 'order_1', buyer_id: 'buyer_1', seller_id: 'seller_1' } });
  const restore = patchPool(fake);
  try {
    assert.equal(await processDomainOutboxBatch(), 2);
    assert.equal(notifSink().filter((n) => n.payload?.kind === 'return_case').length, 0);
    assert.deepEqual(fake.rows.map((r) => r.status), ['completed', 'completed']);
  } finally {
    restore();
  }
});
