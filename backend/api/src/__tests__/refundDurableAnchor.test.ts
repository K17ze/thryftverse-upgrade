import assert from 'node:assert/strict';
import test from 'node:test';

// ─────────────────────────────────────────────────────────────────────────────
// R13 — durable refund_executions anchor BEFORE provider I/O.
//
// POST /orders/:orderId/refund-execute now runs in two transactions:
//   phase 1 — validate, lock order, reserve balance, then INSERT/UPDATE the
//             refund_executions anchor in 'pending' with its stable execution
//             id + request hash and COMMIT (order lock released).
//   phase 2 — executeRefundRails (provider I/O) then finalize the anchor.
//
// Invariants under test:
//   - The anchor INSERT + COMMIT strictly precede createGatewayRefund.
//   - A crash after the anchor commit leaves a 'pending' row that the
//     request-hash retry resumes — same execution id, same provider
//     idempotency key (refund_<gateway>_<executionId>), no second insert.
//   - Maker-check routing is untouched: signals still hold the refund in
//     'pending_check' without any provider call.
//
// The pool/client is a scripted recorder: it keeps an in-memory
// refund_executions table so cross-request state (the durable anchor) is
// exercised for real.
// ─────────────────────────────────────────────────────────────────────────────

import { registerRefundRoutes } from '../routes/refunds.js';

type Handler = (request: unknown, reply: unknown) => Promise<unknown>;

interface ExecutionRow {
  id: string;
  order_id: string;
  return_case_id: string | null;
  request_hash: string;
  amount_gbp: number;
  initiator_id: string;
  initiator_role: string;
  status: string;
  provider: string | null;
  provider_refund_id: string | null;
  provider_status: string | null;
  provider_response: unknown;
  failure_reason: string | null;
  maker_id: string | null;
  maker_check_status: string;
}

interface HarnessOptions {
  /** payment_intents row — null simulates a wallet-funded (internal) order. */
  intent?: { id: string; gateway_id: string; provider_intent_ref: string } | null;
  orderStatus?: string;
  orderTotalGbp?: number;
}

function buildHarness(options: HarnessOptions = {}) {
  const events: string[] = [];
  const executions = new Map<string, ExecutionRow>();
  const order = {
    id: 'ord_1',
    buyer_id: 'buyer_1',
    seller_id: 'seller_1',
    status: options.orderStatus ?? 'paid',
    total_gbp: String(options.orderTotalGbp ?? 120),
  };
  const intent =
    options.intent === undefined
      ? { id: 'pi_1', gateway_id: 'stripe', provider_intent_ref: 'pi_remote_1' }
      : options.intent;

  const gatewayCalls: Array<{ metadata: Record<string, unknown> }> = [];
  /** domain_outbox rows this request wrote — the settlement record the seller
   *  earnings clawback is driven from. */
  const outbox: Array<{
    aggregateType: string;
    aggregateId: string;
    eventType: string;
    payload: Record<string, unknown>;
    idempotencyKey: string | null;
    deduplicationKey: string;
  }> = [];
  let gatewayResponse: { providerRefundRef: string; refundStatus: string } = {
    providerRefundRef: 're_remote_1',
    refundStatus: 'pending',
  };
  let failConnectAfter = -1; // connect() call index (0-based) that throws
  let connectCalls = 0;
  /** Fires after the phase-1 anchor INSERT/UPDATE — lets a test mutate the
   *  order in the window between the anchor commit and phase-2 re-check. */
  let onAnchorWrite: (() => void) | null = null;

  const executionsByHash = (hash: string) =>
    [...executions.values()].find((r) => r.request_hash === hash);

  const query = async (rawSql: string, params: unknown[] = []) => {
    const sql = rawSql.replace(/\s+/g, ' ').trim();
    const tag = sql.slice(0, 72);
    events.push(`Q:${tag}`);

    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
      events.push(`TX:${sql}`);
      return { rows: [], rowCount: 0 };
    }
    if (/FROM refund_executions WHERE request_hash/.test(sql)) {
      const row = executionsByHash(String(params[0]));
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (/SELECT buyer_id, seller_id, status, total_gbp FROM orders/.test(sql)) {
      return { rows: order ? [order] : [], rowCount: order ? 1 : 0 };
    }
    // The paid total the refund settlement is measured against.
    if (/SELECT total_gbp FROM orders WHERE id = \$1 LIMIT 1/.test(sql)) {
      return {
        rows: order ? [{ total_gbp: order.total_gbp }] : [],
        rowCount: order ? 1 : 0,
      };
    }
    if (/INSERT INTO domain_outbox/.test(sql)) {
      outbox.push({
        aggregateType: String(params[1]),
        aggregateId: String(params[2]),
        eventType: String(params[3]),
        payload: JSON.parse(String(params[5])) as Record<string, unknown>,
        idempotencyKey: params[9] == null ? null : String(params[9]),
        deduplicationKey: String(params[10]),
      });
      return { rows: [{ id: 'evt_outbox_test' }], rowCount: 1 };
    }
    // Phase-2 non-locking status re-check.
    if (/SELECT status FROM orders WHERE id = \$1 LIMIT 1/.test(sql)) {
      return { rows: order ? [{ status: order.status }] : [], rowCount: order ? 1 : 0 };
    }
    if (/COALESCE\(SUM\(amount_gbp\)/.test(sql)) {
      const statuses = params[1] as string[];
      const exclude = String(params[2] ?? '');
      const total = [...executions.values()]
        .filter(
          (r) => r.order_id === params[0] && statuses.includes(r.status) && r.id !== exclude
        )
        .reduce((sum, r) => sum + r.amount_gbp, 0);
      return { rows: [{ total: String(total) }], rowCount: 1 };
    }
    if (/FROM payment_refunds pr/.test(sql)) {
      return { rows: [{ total: '0' }], rowCount: 1 };
    }
    if (/buyer_created_at/.test(sql)) {
      return {
        rows: [
          {
            buyer_created_at: '2020-01-01T00:00:00.000Z',
            buyer_refunds_in_window: 0,
            buyer_orders_in_window: 10,
            buyer_dispute_count: 0,
            buyer_return_case_count: 0,
            order_case_count: 0,
            seller_case_count: 0,
            seller_order_count: 200,
          },
        ],
        rowCount: 1,
      };
    }
    if (/FROM payment_intents WHERE order_id/.test(sql)) {
      return { rows: intent ? [intent] : [], rowCount: intent ? 1 : 0 };
    }
    if (/INSERT INTO refund_executions/.test(sql)) {
      // Anchor insert: 8 params, status 'pending', single_approval.
      // Maker-check insert: 11 params, status 'pending', pending_check.
      const isMakerCheck = params.length === 11;
      const row: ExecutionRow = {
        id: String(params[0]),
        order_id: String(params[1]),
        return_case_id: (params[2] as string | null) ?? null,
        request_hash: String(params[3]),
        amount_gbp: Number(params[4]),
        initiator_id: String(params[5]),
        initiator_role: String(params[6]),
        status: 'pending',
        provider: null,
        provider_refund_id: null,
        provider_status: null,
        provider_response: isMakerCheck ? JSON.parse(String(params[10])) : null,
        failure_reason: null,
        maker_id: isMakerCheck ? String(params[7]) : null,
        maker_check_status: isMakerCheck ? String(params[8]) : 'single_approval',
      };
      executions.set(row.id, row);
      if (params.length === 8 && row.status === 'pending' && row.maker_check_status === 'single_approval') {
        onAnchorWrite?.();
      }
      return { rows: [], rowCount: 1 };
    }
    if (/SELECT status, provider_status FROM refund_executions WHERE id = \$1 LIMIT 1 FOR UPDATE/.test(sql)) {
      const row = executions.get(String(params[0]));
      return {
        rows: row
          ? [{ status: row.status, provider_status: row.provider_status }]
          : [],
        rowCount: row ? 1 : 0,
      };
    }
    if (/UPDATE refund_executions\s+SET provider_response = COALESCE/.test(sql)) {
      const row = executions.get(String(params[0]));
      assert.ok(row, `annotation targets anchored row ${params[0]}`);
      row.provider_response = {
        ...(row.provider_response ?? {}),
        ...(JSON.parse(String(params[1])) as Record<string, unknown>),
      };
      return { rows: [], rowCount: 1 };
    }
    if (/UPDATE refund_executions/.test(sql)) {
      const row = executions.get(String(params[0]));
      assert.ok(row, `UPDATE targets anchored row ${params[0]}`);
      if (params.length === 5) onAnchorWrite?.();
      if (params.length === 2) {
        // status/failure_reason-only update (phase-2 order recheck failure)
        row.status = 'failed';
        row.failure_reason = String(params[1]);
      } else if (params.length === 5) {
        // phase-1 anchor update on re-attempt
        row.amount_gbp = Number(params[1]);
        row.initiator_role = String(params[2]);
        row.return_case_id = (params[3] as string | null) ?? row.return_case_id;
        row.status = 'pending';
        row.failure_reason = null;
        row.maker_check_status = 'single_approval';
      } else if (params.length === 7) {
        // phase-2 finalization
        row.provider = row.provider ?? (params[1] as string | null);
        row.provider_refund_id = row.provider_refund_id ?? (params[2] as string | null);
        row.provider_status = params[3] as string | null;
        row.status = String(params[5]);
        row.failure_reason = params[6] as string | null;
      } else if (params.length === 8) {
        // maker-check re-route update
        row.status = 'pending';
        row.maker_check_status = String(params[5]);
      }
      return { rows: [], rowCount: 1 };
    }
    if (/INSERT INTO operator_override_audit/.test(sql)) {
      return { rows: [], rowCount: 1 };
    }
    if (/SELECT return_case_id FROM refund_executions WHERE id/.test(sql)) {
      const row = executions.get(String(params[0]));
      return {
        rows: [{ return_case_id: row?.return_case_id ?? null }],
        rowCount: 1,
      };
    }
    if (/UPDATE orders SET status = 'refunded'/.test(sql)) {
      // Status-guarded flip — honours the WHERE status = ANY($2) predicate.
      const guard = params[1] as string[] | undefined;
      if (guard && !guard.includes(order.status)) {
        return { rows: [], rowCount: 0 };
      }
      order.status = 'refunded';
      return { rows: [], rowCount: 1 };
    }
    throw new Error(`Unmocked query: ${tag}`);
  };

  const client = { query, release: () => {} };
  const db = {
    connect: async () => {
      connectCalls += 1;
      if (connectCalls - 1 === failConnectAfter) {
        throw new Error('simulated crash: phase-2 connection lost');
      }
      return client;
    },
    query,
  };

  const handlers = new Map<string, Handler>();
  const app = {
    post: (path: string, h: Handler) => handlers.set(`POST ${path}`, h),
    get: (path: string, h: Handler) => handlers.set(`GET ${path}`, h),
  };

  registerRefundRoutes({
    app: app as never,
    db: db as never,
    resolveAuthenticatedUserId: () => 'op_admin',
    postCommerceOrderRefundLedgerReversal: async () => ({
      reversed: true,
      alreadyReversed: false,
    }),
    createGatewayRefund: async (input: { metadata: Record<string, unknown> }) => {
      events.push('GATEWAY:createGatewayRefund');
      gatewayCalls.push({ metadata: input.metadata });
      return gatewayResponse as never;
    },
    upsertPaymentRefund: async () => {
      events.push('GATEWAY:upsertPaymentRefund');
    },
  });

  const execute = handlers.get('POST /orders/:orderId/refund-execute')!;
  const invoke = (body: Record<string, unknown> = { amountGbp: 50, reason: 'defective' }) => {
    const reply = {
      statusCode: 200,
      code(code: number) {
        this.statusCode = code;
        return this;
      },
    };
    const request = {
      params: { orderId: 'ord_1' },
      body,
      authUser: { userId: 'op_admin', role: 'admin' },
      log: { warn() {}, error() {}, info() {}, debug() {} },
    };
    return { reply, run: () => execute(request, reply) as Promise<Record<string, unknown>> };
  };

  return {
    events,
    executions,
    gatewayCalls,
    outbox,
    invoke,
    order,
    setGatewayResponse: (r: typeof gatewayResponse) => {
      gatewayResponse = r;
    },
    crashNextConnect: () => {
      // connectCalls counts connects so far — fail the NEXT one (phase 2).
      failConnectAfter = connectCalls + 1;
    },
    setOnAnchorWrite: (fn: () => void) => {
      onAnchorWrite = fn;
    },
  };
}

function indexOfFirst(events: string[], predicate: (e: string) => boolean): number {
  const idx = events.findIndex(predicate);
  assert.notEqual(idx, -1, `expected event matching predicate in: ${events.join(' | ')}`);
  return idx;
}

test('durable anchor commits before any provider I/O (gateway path)', async () => {
  const h = buildHarness();
  const { run } = h.invoke();
  const res = await run();

  assert.equal(res.ok, true);
  assert.equal(res.status, 'unknown'); // provider 'pending' surfaces as 'unknown'
  assert.ok(String(res.refundExecutionId).startsWith('rex_'));

  const anchorInsert = indexOfFirst(h.events, (e) => e.includes('INSERT INTO refund_executions'));
  const anchorCommit = indexOfFirst(
    h.events.slice(anchorInsert),
    (e) => e === 'TX:COMMIT'
  ) + anchorInsert;
  const gatewayCall = indexOfFirst(h.events, (e) => e === 'GATEWAY:createGatewayRefund');

  assert.ok(
    anchorInsert < anchorCommit && anchorCommit < gatewayCall,
    `anchor INSERT must commit before provider I/O: ${h.events.join(' | ')}`
  );

  // The anchor used the same execution id the provider call carried, and the
  // row exists with a committed 'unknown' outcome after finalization.
  const row = h.executions.get(String(res.refundExecutionId))!;
  assert.equal(row.status, 'unknown');
  assert.equal(row.provider_status, 'pending');
  assert.equal(
    h.gatewayCalls[0].metadata.refundExecutionId,
    res.refundExecutionId
  );
  assert.equal(
    h.gatewayCalls[0].metadata.refundOperationId,
    `refund_stripe_${res.refundExecutionId}`
  );
});

test('internal (wallet-funded) path also anchors before ledger reversal', async () => {
  const h = buildHarness({ intent: null });
  const { run } = h.invoke({ amountGbp: 50, reason: 'goodwill' });
  const res = await run();

  assert.equal(res.status, 'succeeded');
  const anchorInsert = indexOfFirst(h.events, (e) => e.includes('INSERT INTO refund_executions'));
  const anchorCommit = indexOfFirst(
    h.events.slice(anchorInsert),
    (e) => e === 'TX:COMMIT'
  ) + anchorInsert;
  // No provider call, but the anchor still commits before finalization.
  assert.equal(h.gatewayCalls.length, 0);
  assert.ok(anchorInsert < anchorCommit);
  const row = h.executions.get(String(res.refundExecutionId))!;
  assert.equal(row.status, 'succeeded');
});

test('crash after anchor commit: request-hash retry resumes the same execution id', async () => {
  const h = buildHarness();
  h.crashNextConnect(); // phase-1 commits, db.connect() for phase 2 dies

  const first = h.invoke();
  await assert.rejects(first.run, /simulated crash/);

  // The anchor survived: a 'pending' single_approval execution exists.
  const anchored = [...h.executions.values()];
  assert.equal(anchored.length, 1);
  assert.equal(anchored[0].status, 'pending');
  assert.equal(anchored[0].maker_check_status, 'single_approval');
  assert.equal(h.gatewayCalls.length, 0);

  // Retry with the identical request — request_hash match resumes the row.
  const second = h.invoke();
  const res = await second.run();

  assert.equal(res.ok, true);
  assert.equal(res.refundExecutionId, anchored[0].id);
  assert.equal(h.executions.size, 1, 'no second execution row minted');
  assert.equal(h.gatewayCalls.length, 1);
  assert.equal(
    h.gatewayCalls[0].metadata.refundOperationId,
    `refund_stripe_${anchored[0].id}`,
    'provider idempotency key reuses the anchored execution id'
  );
  assert.equal(h.executions.get(anchored[0].id)!.status, 'unknown');
});

test('committed-execution retry reuses stable id — no duplicate remote refund', async () => {
  const h = buildHarness();
  const first = h.invoke();
  const res1 = await first.run();
  assert.equal(res1.status, 'unknown');

  // Redeliver the identical request: the 'unknown' row falls through to a
  // re-attempt with the SAME execution id (provider idempotency dedupes).
  const second = h.invoke();
  const res2 = await second.run();

  assert.equal(res2.refundExecutionId, res1.refundExecutionId);
  assert.equal(h.executions.size, 1);
  assert.equal(h.gatewayCalls.length, 2);
  assert.equal(
    h.gatewayCalls[1].metadata.refundOperationId,
    h.gatewayCalls[0].metadata.refundOperationId
  );
});

test('maker-check routing unchanged: review holds refund without provider I/O', async () => {
  const h = buildHarness({ orderTotalGbp: 1000 });
  const { run } = h.invoke({ amountGbp: 500, reason: 'large refund needs check' });
  const res = await run();

  assert.equal(res.status, 'pending_check');
  assert.equal(h.gatewayCalls.length, 0, 'no provider call while pending check');
  const row = [...h.executions.values()][0];
  assert.equal(row.status, 'pending');
  assert.equal(row.maker_check_status, 'pending_check');
});

test('order moving to a non-refundable status between phases fails the anchor', async () => {
  const h = buildHarness();
  // The order flips to 'cancelled' after the anchor is written but before
  // the phase-2 re-check — exactly the interleaving the durable anchor makes
  // safe: no provider call, reservation released, failure recorded.
  h.setOnAnchorWrite(() => {
    h.order.status = 'cancelled';
  });

  const { run, reply } = h.invoke();
  const res = await run();

  assert.equal(res.ok, false);
  assert.equal(res.code, 'ORDER_ACTION_NOT_ALLOWED');
  assert.equal(reply.statusCode, 409);
  assert.equal(h.gatewayCalls.length, 0, 'provider never touched');
  const row = [...h.executions.values()][0];
  assert.equal(row.status, 'failed');
  assert.match(row.failure_reason!, /non-refundable status/);
});

test('a settled refund states itself in the outbox; an unsettled one states nothing', async () => {
  // Wallet-funded refund: the buyer's money moved, so the commission this order
  // earned must stop being payable. The domain event is the only thing that
  // carries that to the earnings ledger (workers/handlers/outboxDrainHandler.ts
  // turns it into the reversal leg).
  const settled = buildHarness({ orderTotalGbp: 100, intent: null });
  const { run } = settled.invoke({ amountGbp: 40, reason: 'damaged on arrival' });
  const res = await run();
  assert.equal(res.status, 'succeeded');

  const emitted = settled.outbox.filter((e) => e.eventType === 'order.refunded');
  assert.equal(emitted.length, 1, 'a settled refund states itself exactly once');
  const event = emitted[0];
  assert.equal(event.aggregateType, 'order');
  assert.equal(event.aggregateId, 'ord_1');
  assert.equal(event.payload.orderId, 'ord_1');
  assert.equal(event.payload.refundExecutionId, res.refundExecutionId);
  assert.equal(event.payload.refundAmountGbp, 40);
  assert.equal(event.payload.orderTotalGbp, 100);
  // The settled total, not just this execution - a second refund on the same
  // order reads as 70%, never as 40% then 30%.
  assert.equal(event.payload.cumulativeRefundedGbp, 40);
  assert.ok(typeof event.payload.refundedAt === 'string');
  // Keyed to the execution: partial refunds are separate settlements.
  assert.equal(event.deduplicationKey, `order.refunded:${res.refundExecutionId}`);
  assert.equal(event.idempotencyKey, `refunded_${res.refundExecutionId}`);

  // Provider only said 'pending': the buyer has been promised money, not paid
  // it. Nothing is owed back by the seller yet, and nothing is stated.
  const promised = buildHarness();
  const { run: runPromised } = promised.invoke();
  const promisedRes = await runPromised();
  assert.equal(promisedRes.status, 'unknown');
  assert.equal(
    promised.outbox.filter((e) => e.eventType === 'order.refunded').length,
    0,
    'an unsettled refund must not claw anything back',
  );
});
