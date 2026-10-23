import assert from 'node:assert/strict';
import test from 'node:test';
import type { PoolClient } from 'pg';

// ─────────────────────────────────────────────────────────────────────────────
// Refund depth — partial refund validation and platform step-in eligibility.
//
// Covers the pure helpers exported from routes/returns.ts:
//   - isRefundAmountWithinPaidTotal: bounds a requested/proposed refund
//     amount to the paid order total (partial refunds).
//   - computeStepInEligibleAt / computeStepInEligibility: when a buyer may
//     ask the platform to step in after the seller response window.
//   - validateTransition: the appealed state is reachable from the
//     seller-waiting statuses (step-in path) but not from resolved states.
//   - evaluateReturnRequestEligibility: order-status gate + return-window
//     enforcement for return-request creation.
//   - resolveRemedyAmountGbp: only partial_refund carries an explicit amount.
//   - confirmReturnCaseRefund: refund_confirmed is reachable only via a
//     succeeded refund execution on a remedy_accepted case.
// ─────────────────────────────────────────────────────────────────────────────

import {
  RETURN_WINDOW_DAYS,
  SELLER_RESPONSE_WINDOW_HOURS,
  BUYER_WITHDRAWABLE_STATUSES,
  RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES,
  computeStepInEligibility,
  computeStepInEligibleAt,
  confirmReturnCaseRefund,
  describeReturnCaseNotice,
  decideReverseShipment,
  evaluateReturnRequestEligibility,
  returnCaseAwaitingPartySql,
  returnCaseEvidenceAskOpenSql,
  returnCaseOwesBuyerWorkSql,
  summariseOrderReturnCase,
  STEP_IN_WAITING_STATUSES,
  isRefundAmountWithinPaidTotal,
  resolveRemedyAmountGbp,
  validateTransition,
} from '../routes/returns.js';

// ── Partial refund amount validation ──

test('partial refund: amount within paid total is accepted', () => {
  assert.equal(isRefundAmountWithinPaidTotal(25.0, 56.7), true);
  assert.equal(isRefundAmountWithinPaidTotal(0.01, 56.7), true);
});

test('partial refund: amount equal to paid total is accepted (full refund)', () => {
  assert.equal(isRefundAmountWithinPaidTotal(56.7, 56.7), true);
});

test('partial refund: amount above paid total is rejected', () => {
  assert.equal(isRefundAmountWithinPaidTotal(56.71, 56.7), false);
  assert.equal(isRefundAmountWithinPaidTotal(100, 56.7), false);
});

test('partial refund: zero and negative amounts are rejected', () => {
  assert.equal(isRefundAmountWithinPaidTotal(0, 56.7), false);
  assert.equal(isRefundAmountWithinPaidTotal(-5, 56.7), false);
});

test('partial refund: non-finite amounts are rejected', () => {
  assert.equal(isRefundAmountWithinPaidTotal(Number.NaN, 56.7), false);
  assert.equal(isRefundAmountWithinPaidTotal(Number.POSITIVE_INFINITY, 56.7), false);
});

test('partial refund: penny-rounding on the total is tolerated', () => {
  // total stored as numeric arrives with float noise — 56.7000000001-style
  // values must not push a legitimate full-amount request out of bounds.
  assert.equal(isRefundAmountWithinPaidTotal(19.99, 19.99 + 1e-10), true);
});

// ── Step-in escalation eligibility ──

const WINDOW_MS = SELLER_RESPONSE_WINDOW_HOURS * 60 * 60 * 1000;

test('step-in: not eligible while inside the seller response window', () => {
  const referenceAt = '2026-01-10T12:00:00.000Z';
  const now = new Date(new Date(referenceAt).getTime() + WINDOW_MS - 60_000);
  const result = computeStepInEligibility({ status: 'requested', referenceAt, now });
  assert.equal(result.eligible, false);
  assert.equal(
    result.eligibleAt,
    new Date(new Date(referenceAt).getTime() + WINDOW_MS).toISOString(),
  );
});

test('step-in: eligible once the seller response window has elapsed', () => {
  const referenceAt = '2026-01-10T12:00:00.000Z';
  const now = new Date(new Date(referenceAt).getTime() + WINDOW_MS + 60_000);
  const result = computeStepInEligibility({ status: 'requested', referenceAt, now });
  assert.equal(result.eligible, true);
});

test('step-in: every seller-waiting status is covered post-window', () => {
  // A case stalled in ANY seller-action state must be escapable by the
  // buyer — approval without follow-through is not a response.
  const referenceAt = '2026-01-10T12:00:00.000Z';
  const now = new Date(new Date(referenceAt).getTime() + WINDOW_MS + 1);
  for (const status of [
    'requested',
    'evidence_review',
    'approved',
    'reverse_shipped',
    'received',
    'inspected',
    'remedy_accepted',
  ] as const) {
    const result = computeStepInEligibility({ status, referenceAt, now });
    assert.equal(result.eligible, true, `status ${status} should be step-in eligible after the window`);
  }
});

test('step-in: not applicable in buyer-action or resolved states', () => {
  const referenceAt = '2026-01-10T12:00:00.000Z';
  const now = new Date(new Date(referenceAt).getTime() + WINDOW_MS * 10);
  for (const status of [
    'rejected',
    'remedy_proposed',
    'refund_confirmed',
    'appealed',
    'closed',
  ] as const) {
    const result = computeStepInEligibility({ status, referenceAt, now });
    assert.equal(result.eligible, false, `status ${status} should not be step-in eligible`);
    assert.equal(result.eligibleAt, null);
  }
});

test('step-in: eligibleAt is null for statuses outside the waiting set', () => {
  assert.equal(computeStepInEligibleAt('remedy_proposed', '2026-01-10T12:00:00.000Z'), null);
  assert.equal(computeStepInEligibleAt('closed', '2026-01-10T12:00:00.000Z'), null);
});

// ── State machine: step-in transitions ──

test('state machine: appealed is reachable from requested and evidence_review', () => {
  assert.equal(validateTransition('requested', 'appealed'), true);
  assert.equal(validateTransition('evidence_review', 'appealed'), true);
});

test('state machine: appealed remains reachable from rejected (existing appeal path)', () => {
  assert.equal(validateTransition('rejected', 'appealed'), true);
  assert.equal(validateTransition('remedy_proposed', 'appealed'), true);
});

test('state machine: appealed is not reachable from resolved/terminal states', () => {
  assert.equal(validateTransition('closed', 'appealed'), false);
  assert.equal(validateTransition('refund_confirmed', 'appealed'), false);
  // remedy_accepted CAN appeal — an accepted replacement/repair that never
  // arrives must be escalable, and a stalled refund needs a platform path.
  assert.equal(validateTransition('remedy_accepted', 'appealed'), true);
});

// ── State machine: the buyer's own exit ──

test('state machine: a buyer can end a return while the item is still with them, and not after', () => {
  // The request, the evidence stage, and the approved-but-not-yet-posted state
  // are all cases the buyer started and can still unilaterally end.
  for (const status of ['requested', 'evidence_review', 'approved'] as const) {
    assert.equal(validateTransition(status, 'closed'), true, `${status} must reach closed`);
    assert.equal(BUYER_WITHDRAWABLE_STATUSES.includes(status), true, `${status} must be withdrawable`);
  }

  // From 'reverse_shipped' on, the return is a parcel the seller is expecting,
  // so ending it is no longer one-sided: the state table does not offer it as a
  // buyer exit, and the route answers 409 with its own wording.
  for (const status of ['reverse_shipped', 'received', 'inspected', 'remedy_proposed', 'remedy_accepted'] as const) {
    assert.equal(BUYER_WITHDRAWABLE_STATUSES.includes(status), false, `${status} must not be withdrawable`);
  }
  assert.equal(validateTransition('reverse_shipped', 'closed'), false);
  assert.equal(validateTransition('received', 'closed'), false);
  assert.equal(validateTransition('inspected', 'closed'), false);

  // Withdrawal is not a reopen button: 'closed' is still terminal, so a case
  // the buyer ended cannot be moved back by a transition — a second request is a
  // new case, which is what the duplicate guard on return creation allows.
  assert.equal(validateTransition('closed', 'requested'), false);
  assert.equal(validateTransition('closed', 'evidence_review'), false);
});

// ── Return-request eligibility (order status + return window) ──

const DAY_MS = 24 * 60 * 60 * 1000;

function deadlineFrom(deliveredAtIso: string): Date {
  return new Date(new Date(deliveredAtIso).getTime() + RETURN_WINDOW_DAYS * DAY_MS);
}

test('return eligibility: delivered and completed orders inside the window are accepted', () => {
  const now = new Date('2026-02-10T12:00:00.000Z');
  const deadline = deadlineFrom('2026-02-05T12:00:00.000Z');
  for (const orderStatus of ['delivered', 'completed']) {
    const result = evaluateReturnRequestEligibility({ orderStatus, returnWindowDeadline: deadline, now });
    assert.equal(result.ok, true, `status ${orderStatus} should be return-eligible`);
  }
});

test('return eligibility: non-delivered order statuses are rejected with RETURN_NOT_AVAILABLE', () => {
  const now = new Date('2026-02-10T12:00:00.000Z');
  const deadline = deadlineFrom('2026-02-09T12:00:00.000Z');
  for (const orderStatus of ['created', 'paid', 'shipped', 'cancelled', 'refunded', 'returned']) {
    const result = evaluateReturnRequestEligibility({ orderStatus, returnWindowDeadline: deadline, now });
    assert.equal(result.ok, false, `status ${orderStatus} should not be return-eligible`);
    if (!result.ok) assert.equal(result.code, 'RETURN_NOT_AVAILABLE');
  }
});

test('return eligibility: status check wins over the window check', () => {
  // A cancelled order long past any window reports RETURN_NOT_AVAILABLE,
  // not RETURN_WINDOW_EXPIRED — the order itself is ineligible.
  const result = evaluateReturnRequestEligibility({
    orderStatus: 'cancelled',
    returnWindowDeadline: deadlineFrom('2025-01-01T00:00:00.000Z'),
    now: new Date('2026-02-10T12:00:00.000Z'),
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, 'RETURN_NOT_AVAILABLE');
});

test('return eligibility: requests after the window are rejected with RETURN_WINDOW_EXPIRED', () => {
  const result = evaluateReturnRequestEligibility({
    orderStatus: 'delivered',
    returnWindowDeadline: deadlineFrom('2026-01-01T00:00:00.000Z'),
    now: new Date('2026-02-10T12:00:00.000Z'),
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, 'RETURN_WINDOW_EXPIRED');
});

test('return eligibility: a request on the deadline boundary is still inside the window', () => {
  const deadline = deadlineFrom('2026-02-01T00:00:00.000Z');
  const result = evaluateReturnRequestEligibility({
    orderStatus: 'completed',
    returnWindowDeadline: deadline,
    now: deadline,
  });
  assert.equal(result.ok, true);
});

test('return eligibility: status comparison is case/underscore tolerant', () => {
  const deadline = deadlineFrom('2026-02-09T12:00:00.000Z');
  const now = new Date('2026-02-10T12:00:00.000Z');
  assert.equal(
    evaluateReturnRequestEligibility({ orderStatus: 'Delivered', returnWindowDeadline: deadline, now }).ok,
    true,
  );
  assert.equal(
    evaluateReturnRequestEligibility({ orderStatus: 'out_for_delivery', returnWindowDeadline: deadline, now }).ok,
    false,
  );
});

// ── Remedy amount contract (P2-23) ──

test('remedy amount: partial_refund requires an explicit amount', () => {
  const result = resolveRemedyAmountGbp({ remedy: 'partial_refund', amountGbp: undefined, orderTotalGbp: 56.7 });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, 'REMEDY_AMOUNT_REQUIRED');
});

test('remedy amount: partial_refund accepts a positive amount within the paid total', () => {
  const result = resolveRemedyAmountGbp({ remedy: 'partial_refund', amountGbp: 25, orderTotalGbp: 56.7 });
  assert.deepEqual(result, { ok: true, remedyAmountGbp: 25 });
});

test('remedy amount: partial_refund rejects amounts over the paid total and zero', () => {
  for (const amountGbp of [56.71, 100, 0]) {
    const result = resolveRemedyAmountGbp({ remedy: 'partial_refund', amountGbp, orderTotalGbp: 56.7 });
    assert.equal(result.ok, false, `amount ${amountGbp} should be rejected`);
    if (!result.ok) assert.equal(result.code, 'REMEDY_AMOUNT_EXCEEDS_TOTAL');
  }
});

test('remedy amount: full_refund stores the paid total and rejects an explicit amount', () => {
  const implicit = resolveRemedyAmountGbp({ remedy: 'full_refund', amountGbp: undefined, orderTotalGbp: 56.7 });
  assert.deepEqual(implicit, { ok: true, remedyAmountGbp: 56.7 });

  // The defect: a "full refund" remedy must never be stored at £5 on a £56.70 order.
  const explicit = resolveRemedyAmountGbp({ remedy: 'full_refund', amountGbp: 5, orderTotalGbp: 56.7 });
  assert.equal(explicit.ok, false);
  if (!explicit.ok) assert.equal(explicit.code, 'REMEDY_AMOUNT_NOT_APPLICABLE');
});

test('remedy amount: reject/replacement/repair store no amount and reject an explicit one', () => {
  for (const remedy of ['reject', 'replacement', 'repair'] as const) {
    const withoutAmount = resolveRemedyAmountGbp({ remedy, amountGbp: undefined, orderTotalGbp: 56.7 });
    assert.deepEqual(withoutAmount, { ok: true, remedyAmountGbp: null });

    const withAmount = resolveRemedyAmountGbp({ remedy, amountGbp: 10, orderTotalGbp: 56.7 });
    assert.equal(withAmount.ok, false, `${remedy} with an amount should be rejected`);
    if (!withAmount.ok) assert.equal(withAmount.code, 'REMEDY_AMOUNT_NOT_APPLICABLE');
  }
});

// ── refund_confirmed only via a real succeeded refund (P1-3) ──

interface MockQuery {
  sql: string;
  params: unknown[];
}

function mockClientWithCaseStatus(status: string | null) {
  const queries: MockQuery[] = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params: params ?? [] });
      if (sql.includes('FROM return_cases')) {
        return { rows: status === null ? [] : [{ status }], rowCount: status === null ? 0 : 1 };
      }
      // appendDomainEvent reads back the row it wrote.
      if (sql.includes('INSERT INTO domain_outbox')) {
        return { rows: [{ id: params?.[0] }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined,
  };
  return { client: client as unknown as PoolClient, queries };
}

test('confirmReturnCaseRefund: advances a remedy_accepted case to refund_confirmed', async () => {
  const { client, queries } = mockClientWithCaseStatus('remedy_accepted');
  const confirmed = await confirmReturnCaseRefund(client, 'rc_1', 'op_1', {
    refundExecutionId: 'rex_1',
  });
  assert.equal(confirmed, true);
  const update = queries.find((q) => q.sql.includes("SET status = 'refund_confirmed'"));
  assert.ok(update, 'expected an UPDATE setting refund_confirmed');
  const event = queries.find((q) => q.sql.includes('INSERT INTO return_case_events'));
  assert.ok(event, 'expected a transition event to be recorded');
  assert.equal(event.params[3], 'refund_confirmed');
  // The same transaction writes the outbox event that tells both parties,
  // keyed by the timeline row so a replayed drain cannot notify twice.
  const outbox = queries.find((q) => q.sql.includes('INSERT INTO domain_outbox'));
  assert.ok(outbox, 'a transition must write its notification event in the same transaction');
  assert.equal(outbox.params[3], 'return_case.transitioned');
  const outboxPayload = JSON.parse(String(outbox.params[5]));
  assert.equal(outboxPayload.transitionId, event.params[0]);
  assert.equal(outboxPayload.toStatus, 'refund_confirmed');
  assert.equal(outbox.params[10], `return_case.transitioned:${event.params[0]}`);
});

test('return notices: each move reaches the party waiting on it, never the mover', () => {
  // A request opens the seller's window and says how long it is.
  const opened = describeReturnCaseNotice({ fromStatus: null, toStatus: 'requested', actorRole: 'buyer' });
  assert.equal(opened?.audience, 'seller');
  assert.equal(opened?.eventType, 'resolution_opened');
  assert.equal(opened?.requiresAction, true);
  assert.ok(opened?.body.includes(`${SELLER_RESPONSE_WINDOW_HOURS} hours`));

  // A seller's or operator's decision is the buyer's next step.
  for (const actorRole of ['seller', 'operator']) {
    assert.equal(describeReturnCaseNotice({ fromStatus: 'requested', toStatus: 'approved', actorRole })?.audience, 'buyer');
    assert.equal(describeReturnCaseNotice({ fromStatus: 'requested', toStatus: 'rejected', actorRole })?.audience, 'buyer');
  }

  // Shipment recorded by the buyer is news to the seller; recorded by the
  // seller it is news to nobody.
  assert.equal(describeReturnCaseNotice({ fromStatus: 'approved', toStatus: 'reverse_shipped', actorRole: 'buyer' })?.audience, 'seller');
  assert.equal(describeReturnCaseNotice({ fromStatus: 'approved', toStatus: 'reverse_shipped', actorRole: 'seller' }), null);

  // Inspection is internal - the remedy that follows is what the buyer hears.
  assert.equal(describeReturnCaseNotice({ fromStatus: 'received', toStatus: 'inspected', actorRole: 'seller' }), null);

  // Escalation always reaches the seller, with the reason it happened.
  const declined = describeReturnCaseNotice({ fromStatus: 'remedy_proposed', toStatus: 'appealed', actorRole: 'buyer' });
  assert.equal(declined?.audience, 'seller');
  assert.match(declined!.body, /declined your offer/);

  // Closing reaches whoever did not close it; an operator closing reaches both.
  assert.equal(describeReturnCaseNotice({ fromStatus: 'remedy_proposed', toStatus: 'closed', actorRole: 'buyer' })?.audience, 'seller');
  assert.equal(describeReturnCaseNotice({ fromStatus: 'appealed', toStatus: 'closed', actorRole: 'operator' })?.audience, 'both');
  assert.equal(describeReturnCaseNotice({ fromStatus: 'remedy_accepted', toStatus: 'refund_confirmed', actorRole: 'operator' })?.audience, 'both');

  // A buyer ending their own request is a different ending, and the seller has
  // to be able to tell: they are released from an obligation they were still
  // holding, not refused. The notice is derived from the state machine itself
  // (a buyer moving a pre-shipment case to closed), not from a flag the caller
  // has to remember to pass.
  for (const fromStatus of ['requested', 'evidence_review', 'approved'] as const) {
    const withdrawn = describeReturnCaseNotice({ fromStatus, toStatus: 'closed', actorRole: 'buyer' });
    assert.equal(withdrawn?.audience, 'seller', `${fromStatus} withdrawal must reach the seller`);
    assert.equal(withdrawn?.title, 'Return withdrawn');
    assert.match(withdrawn!.body, /withdrew their return request/);
    assert.equal(withdrawn?.requiresAction, false);
  }
  // The same target status from the same actor role is not a withdrawal when the
  // case had already been decided — that keeps the generic closure wording.
  const afterDecision = describeReturnCaseNotice({ fromStatus: 'remedy_proposed', toStatus: 'closed', actorRole: 'buyer' });
  assert.equal(afterDecision?.title, 'Return closed');
  const operatorClosed = describeReturnCaseNotice({ fromStatus: 'requested', toStatus: 'closed', actorRole: 'operator' });
  assert.equal(operatorClosed?.title, 'Return closed');
});

test('orders list: a case waiting on the seller carries their response deadline; one waiting on the buyer carries none', () => {
  const updatedAt = '2026-10-01T10:00:00.000Z';
  const sellerSide = summariseOrderReturnCase({ id: 'rc_1', status: 'requested', awaiting: 'seller', updatedAt });
  assert.deepEqual(sellerSide, {
    id: 'rc_1',
    status: 'requested',
    awaiting: 'seller',
    respondBy: new Date(Date.parse(updatedAt) + SELLER_RESPONSE_WINDOW_HOURS * 3_600_000).toISOString(),
    // A read that did not compute a request for evidence says none is outstanding. Silence on
    // this field is never read as "perhaps".
    evidenceRequested: false,
  });

  // A case whose seller asked for evidence is still the seller's to decide: `awaiting` and the
  // response window are what they were, because asking is not an answer. The request is stated
  // beside them, as the separate obligation it is.
  const askedSide = summariseOrderReturnCase({
    id: 'rc_1', status: 'requested', awaiting: 'seller', updatedAt, evidenceRequested: true,
  });
  assert.deepEqual(askedSide, { ...sellerSide, evidenceRequested: true });

  const buyerSide = summariseOrderReturnCase({ id: 'rc_2', status: 'remedy_proposed', awaiting: 'buyer', updatedAt });
  assert.equal(buyerSide?.awaiting, 'buyer');
  assert.equal(buyerSide?.respondBy, null);

  // Waiting on nobody (an appeal the platform holds) is still a case, with no actor.
  const held = summariseOrderReturnCase({ id: 'rc_3', status: 'appealed', awaiting: null, updatedAt });
  assert.equal(held?.awaiting, null);
  assert.equal(held?.respondBy, null);

  // No case on the order → no field, not an empty object.
  assert.equal(summariseOrderReturnCase({ id: null, status: null, awaiting: null, updatedAt: null }), null);
});

test('orders list: the awaiting-party SQL names every seller-waiting state and the buyer decision', () => {
  const sql = returnCaseAwaitingPartySql('rc');
  for (const status of STEP_IN_WAITING_STATUSES) {
    assert.ok(sql.includes(`'${status}'`), `seller-waiting state ${status} missing from the needs-action SQL`);
  }
  assert.match(sql, /'remedy_proposed'\) THEN 'buyer'/);
  // Settled and platform-held states are nobody's to-do.
  for (const status of ['closed', 'refund_confirmed', 'appealed', 'rejected']) {
    assert.ok(!sql.includes(`'${status}'`), `${status} must not put an order in needs action`);
  }
  assert.ok(sql.startsWith('CASE') && sql.trim().endsWith('END'));
});

test('orders list: an unanswered request for evidence is the buyer’s work without stopping being the seller’s', () => {
  const ask = returnCaseEvidenceAskOpenSql('rc');

  // Only the states in which a case's facts are still open to change can carry an outstanding
  // request, and they are named from the same set both evidence routes refuse outside of.
  for (const status of RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES) {
    assert.ok(ask.includes(`'${status}'`), `${status} must be able to hold an outstanding request`);
  }
  for (const status of [
    'approved', 'reverse_shipped', 'received', 'inspected', 'remedy_proposed', 'remedy_accepted',
    'refund_confirmed', 'appealed', 'closed', 'rejected',
  ]) {
    assert.ok(!ask.includes(`'${status}'`), `${status} is outside the window a request can stand in`);
  }

  // The reading is of the most recent act on the case, ordered the way the case's own account is
  // read - tie-broken the same way, so "what was last done to this case" has one answer. An
  // attachment given afterwards answers the request and the ask stops being outstanding; nothing
  // has to clear it, and an ask that was never answered keeps saying so.
  assert.match(ask, /FROM return_case_events asked\s+WHERE asked\.return_case_id = rc\.id/);
  assert.match(ask, /ORDER BY asked\.created_at DESC, asked\.id DESC\s+LIMIT 1/);
  assert.match(ask, /asked\.metadata ->> 'evidenceRequested' = 'true'/);
  // A case with no recorded acts has nothing outstanding. Stated as false, not as unknown - a
  // NULL here would sort and count as neither, which is how a row ends up in no list at all.
  assert.match(ask, /COALESCE\(\(\s*SELECT[\s\S]*?\),\s*false\)/);

  // The buyer's side of "whose work is this" composes the two: their own decision, unchanged and
  // taken from the same expression as the seller's side, plus a request standing against them.
  const owes = returnCaseOwesBuyerWorkSql('rc');
  assert.ok(owes.includes(returnCaseAwaitingPartySql('rc')), 'the buyer decision must stay in the predicate');
  assert.ok(owes.includes(ask), 'an outstanding request must count as the buyer’s work');
  assert.match(owes, /= 'buyer'\s+OR\s*\(/);
  // Only for the buyer. A seller who asked for evidence has not answered the request they were
  // asked for, and the window in which the buyer can escalate that decision is still running on
  // them - so the seller's side of this question stays the awaiting-party rule alone.
  assert.doesNotMatch(owes, /= 'seller'/);
});

test('return notices: an offer states what is offered, in money when it is money', () => {
  const partial = describeReturnCaseNotice({
    fromStatus: 'inspected', toStatus: 'remedy_proposed', actorRole: 'seller',
    remedy: 'partial_refund', amountGbp: 12.5,
  });
  assert.equal(partial?.audience, 'buyer');
  assert.equal(partial?.requiresAction, true);
  assert.match(partial!.body, /£12\.50 refund/);

  assert.match(
    describeReturnCaseNotice({ fromStatus: 'inspected', toStatus: 'remedy_proposed', actorRole: 'seller', remedy: 'full_refund' })!.body,
    /a full refund/,
  );
  // A 'reject' remedy is not dressed up as an offer.
  const reject = describeReturnCaseNotice({ fromStatus: 'inspected', toStatus: 'remedy_proposed', actorRole: 'seller', remedy: 'reject' });
  assert.equal(reject?.title, 'Return outcome');
  assert.doesNotMatch(reject!.body, /offered/);
});

test('confirmReturnCaseRefund: refuses to confirm from any other status', async () => {
  for (const status of [
    'requested',
    'remedy_proposed',
    'refund_confirmed',
    'appealed',
    'closed',
  ]) {
    const { client, queries } = mockClientWithCaseStatus(status);
    const confirmed = await confirmReturnCaseRefund(client, 'rc_1', 'op_1');
    assert.equal(confirmed, false, `status ${status} must not reach refund_confirmed`);
    assert.equal(
      queries.some((q) => q.sql.includes('UPDATE return_cases')),
      false,
      `status ${status} must not be written`,
    );
  }
});

test('confirmReturnCaseRefund: a missing case is a no-op', async () => {
  const { client, queries } = mockClientWithCaseStatus(null);
  const confirmed = await confirmReturnCaseRefund(client, 'rc_missing', 'op_1');
  assert.equal(confirmed, false);
  assert.equal(queries.some((q) => q.sql.includes('UPDATE return_cases')), false);
});

test('state machine: refund_confirmed remains reachable only from remedy_accepted', () => {
  assert.equal(validateTransition('remedy_accepted', 'refund_confirmed'), true);
  for (const status of [
    'requested',
    'evidence_review',
    'approved',
    'rejected',
    'reverse_shipped',
    'received',
    'inspected',
    'remedy_proposed',
    'appealed',
    'closed',
  ] as const) {
    assert.equal(
      validateTransition(status, 'refund_confirmed'),
      false,
      `${status} must not jump to refund_confirmed`,
    );
  }
});

// ── Refund-execution committed-balance + lifecycle card helpers ────────────
// (P0-1: the maker-checker approval re-check must count pending/unknown
// refunds conservatively; P1-4: 'refunded' only once cumulative succeeded
// refunds cover the paid total — partial refunds announce a distinct card.)

import {
  REFUND_COMMITTED_EXECUTION_STATUSES,
  REFUND_COMMITTED_PROVIDER_STATUSES,
  isOrderFullyRefunded,
  refundExceedsRemaining,
  resolveRefundCardState,
} from '../routes/refunds.js';

test('committed balance: pending/unknown executions and pending provider refunds reserve the balance', () => {
  // A 'pending' execution is a maker-check reservation or a provider call in
  // flight; 'unknown' is an unresolved provider outcome. Both may still pay
  // out — dropping either from the sum re-opens the double-refund race.
  assert.ok(REFUND_COMMITTED_EXECUTION_STATUSES.includes('pending'));
  assert.ok(REFUND_COMMITTED_EXECUTION_STATUSES.includes('succeeded'));
  assert.ok(REFUND_COMMITTED_EXECUTION_STATUSES.includes('unknown'));
  assert.ok(REFUND_COMMITTED_PROVIDER_STATUSES.includes('pending'));
  assert.ok(REFUND_COMMITTED_PROVIDER_STATUSES.includes('succeeded'));
});

test('refundExceedsRemaining: amount at or below the remaining balance is allowed', () => {
  assert.equal(refundExceedsRemaining(56.7, 56.7), false);
  assert.equal(refundExceedsRemaining(25, 56.7), false);
  // Penny-tolerant: numeric storage noise must not reject a boundary refund.
  assert.equal(refundExceedsRemaining(56.7, 56.7 - 1e-10), false);
});

test('refundExceedsRemaining: amount above the remaining balance is rejected', () => {
  assert.equal(refundExceedsRemaining(56.71, 56.7), true);
  assert.equal(refundExceedsRemaining(0.01, 0), true);
});

test('isOrderFullyRefunded: only cumulative coverage of the paid total counts', () => {
  assert.equal(isOrderFullyRefunded(56.7, 56.7), true);
  assert.equal(isOrderFullyRefunded(60, 56.7), true);
  assert.equal(isOrderFullyRefunded(56.69, 56.7), false);
  assert.equal(isOrderFullyRefunded(25, 56.7), false);
});

test('resolveRefundCardState: a partial refund announces order_partially_refunded, never order_refunded', () => {
  assert.equal(resolveRefundCardState('succeeded', 25, 56.7), 'order_partially_refunded');
  assert.equal(resolveRefundCardState('succeeded', 56.7, 56.7), 'order_refunded');
  // Two partial refunds whose cumulative sum reaches the total → full card.
  assert.equal(resolveRefundCardState('succeeded', 56.7, 56.7), 'order_refunded');
});

// The reverse-shipment route is asked for two different acts with the same three
// fields, and only one of them is a move on the state table. These are the
// decisions routes/returns.ts makes for itself.
test('decideReverseShipment: recording a parcel, correcting one, and changing nothing are three answers', () => {
  // Typed as the resolver's own input so the fixture follows the owner's contract
  // instead of restating it here.
  const notYetSent: Parameters<typeof decideReverseShipment>[0] = {
    status: 'approved',
    returnCarrier: null,
    returnTrackingNumber: null,
    returnLabelUrl: null,
  };
  assert.equal(
    decideReverseShipment(notYetSent, { carrier: 'Royal Mail', trackingNumber: 'RM123456789GB', labelUrl: null }),
    'record',
  );

  const onItsWay: Parameters<typeof decideReverseShipment>[0] = {
    status: 'reverse_shipped',
    returnCarrier: 'Royal Mail',
    returnTrackingNumber: 'RM123456789GB',
    returnLabelUrl: null,
  };
  assert.equal(
    decideReverseShipment(onItsWay, { carrier: 'Evri', trackingNumber: 'XM0011223344GB', labelUrl: null }),
    'correct',
  );

  // A double tap, a re-opened form, a retry after a dropped response. The record
  // already says this, so the answer is that nothing changed - and the label is
  // part of the record, so adding one is a change even when the two facts match.
  assert.equal(
    decideReverseShipment(onItsWay, { carrier: 'Royal Mail', trackingNumber: 'RM123456789GB', labelUrl: null }),
    'unchanged',
  );
  assert.equal(
    decideReverseShipment(onItsWay, { carrier: 'Royal Mail', trackingNumber: 'RM123456789GB', labelUrl: 'https://cdn.test/return-label.pdf' }),
    'correct',
  );

  // Past the point where the parcel is in question: the seller has stated it
  // arrived, the record is under review, or the case has ended.
  const settled: Array<'requested' | 'evidence_review' | 'rejected' | 'received' | 'inspected' | 'remedy_proposed' | 'remedy_accepted' | 'appealed' | 'refund_confirmed' | 'closed'> = [
    'requested', 'evidence_review', 'rejected', 'received', 'inspected',
    'remedy_proposed', 'remedy_accepted', 'appealed', 'refund_confirmed', 'closed',
  ];
  for (const status of settled) {
    assert.equal(
      decideReverseShipment({ ...onItsWay, status }, { carrier: 'Evri', trackingNumber: 'XM0011223344GB', labelUrl: null }),
      'refuse',
      `${status} must not accept a restated shipment`,
    );
  }
});

test('describeReturnCaseNotice: a corrected tracking is not announced as another dispatch', () => {
  const correction = describeReturnCaseNotice({
    fromStatus: 'reverse_shipped',
    toStatus: 'reverse_shipped',
    actorRole: 'buyer',
  });
  assert.equal(correction?.audience, 'seller');
  assert.match(correction?.title ?? '', /tracking/i);
  assert.doesNotMatch(correction?.body ?? '', /sent the item back/i);
  // The seller is still the party who has to confirm the parcel.
  assert.equal(correction?.requiresAction, true);

  // Whoever restated it already knows what they wrote.
  assert.equal(
    describeReturnCaseNotice({ fromStatus: 'reverse_shipped', toStatus: 'reverse_shipped', actorRole: 'seller' }),
    null,
  );

  // The dispatch itself keeps its own wording.
  const dispatch = describeReturnCaseNotice({
    fromStatus: 'approved',
    toStatus: 'reverse_shipped',
    actorRole: 'buyer',
  });
  assert.match(dispatch?.body ?? '', /sent the item back/);
});

test('describeReturnCaseNotice: a later upload at evidence_review is still news to the seller', () => {
  // The route can now reach this branch, because an append is recorded whether or
  // not a status moved — the same way a corrected tracking number writes a
  // same-state line. The state says nothing new. The evidence did, and the seller is
  // the party who has to read it before deciding.
  const secondLot = describeReturnCaseNotice({
    fromStatus: 'evidence_review',
    toStatus: 'evidence_review',
    actorRole: 'buyer',
  });
  assert.equal(secondLot?.audience, 'seller');
  assert.equal(secondLot?.eventType, 'resolution_status_changed');
  assert.equal(secondLot?.requiresAction, true);
  assert.match(secondLot?.title ?? '', /evidence/i);
  // The word the record uses is the word the notice uses. This app's evidence flow
  // takes photographs, video and documents, and a notice that names one of them
  // when any of them arrived is a notice about something that did not happen.
  assert.match(secondLot?.body ?? '', /added evidence/i);
  // Not a new request, and not a decision: neither sentence belongs here.
  assert.doesNotMatch(secondLot?.body ?? '', /respond within|declined|approved/i);

  // The first upload reaches the same policy from the other side, and says the same
  // thing about the same act.
  const first = describeReturnCaseNotice({
    fromStatus: 'requested',
    toStatus: 'evidence_review',
    actorRole: 'buyer',
  });
  assert.equal(first?.audience, 'seller');
  assert.equal(first?.title, secondLot?.title);
  assert.equal(first?.body, secondLot?.body);
});

test('describeReturnCaseNotice: evidence taken back off a case is not evidence that arrived', () => {
  // The route hands this policy the counts it worked out from the two lists, because the
  // state alone cannot tell a removal from an addition. A notice that said "added" here would
  // tell the seller the opposite of what the buyer did, on the case they are deciding.
  const removed = describeReturnCaseNotice({
    fromStatus: 'evidence_review',
    toStatus: 'evidence_review',
    actorRole: 'buyer',
    evidenceChange: { added: 0, removed: 2 },
  });
  assert.equal(removed?.audience, 'seller');
  assert.equal(removed?.eventType, 'resolution_status_changed');
  // The decision on this case still waits with the seller, whether the case gained attachments
  // or lost them.
  assert.equal(removed?.requiresAction, true);
  assert.match(removed?.title ?? '', /changed/i);
  assert.match(removed?.body ?? '', /removed 2 attachments/i);
  assert.doesNotMatch(removed?.body ?? '', /added evidence/i);

  // One attachment, said as one: the plural is a fact about the record, not a style.
  const one = describeReturnCaseNotice({
    fromStatus: 'evidence_review',
    toStatus: 'evidence_review',
    actorRole: 'buyer',
    evidenceChange: { added: 0, removed: 1 },
  });
  assert.match(one?.body ?? '', /removed 1 attachment from their return request/);

  // A swap names both halves of what it did.
  const swapped = describeReturnCaseNotice({
    fromStatus: 'evidence_review',
    toStatus: 'evidence_review',
    actorRole: 'buyer',
    evidenceChange: { added: 1, removed: 1 },
  });
  assert.match(swapped?.body ?? '', /1 taken off, 1 added/);

  // An append is still described the way it always was. The change argument is something only
  // the evidence route carries, and every other transition leaves it null.
  const added = describeReturnCaseNotice({
    fromStatus: 'evidence_review',
    toStatus: 'evidence_review',
    actorRole: 'buyer',
    evidenceChange: { added: 3, removed: 0 },
  });
  assert.equal(added?.title, 'New return evidence');
  assert.equal(added?.body, 'The buyer added evidence to their return request.');
});

test('describeReturnCaseNotice: a seller asking for evidence is not a buyer giving it', () => {
  // Two acts reach this one state, and the actor is what tells them apart: the evidence route
  // answers 403 to anyone but the buyer, so a transition into evidence review made by the seller
  // - or by an operator on a case nobody is answering - is the request, not the supply. A notice
  // that read the destination would thank the buyer for photographs nobody sent, to the party who
  // was asked to send them.
  const asked = describeReturnCaseNotice({
    fromStatus: 'requested',
    toStatus: 'evidence_review',
    actorRole: 'seller',
  });
  assert.equal(asked?.audience, 'buyer', 'the buyer is the only party who can answer an ask');
  assert.equal(asked?.eventType, 'resolution_status_changed');
  assert.equal(asked?.requiresAction, true, 'an outstanding request on a case is an action');
  assert.match(asked?.title ?? '', /more evidence requested/i);
  assert.match(asked?.body ?? '', /asked for more evidence/i);
  assert.doesNotMatch(asked?.body ?? '', /added evidence/i);
  // The seller's own words stay out of a notification body: they are in the case's account,
  // quoted as the seller's, where both parties read them and where free text on this record
  // belongs. The notice points at them instead of pasting them.
  assert.match(asked?.body ?? '', /open the case/i);

  // The same is true when the case was already at evidence review and the ask changes nothing
  // about where it stands.
  const again = describeReturnCaseNotice({
    fromStatus: 'evidence_review',
    toStatus: 'evidence_review',
    actorRole: 'seller',
  });
  assert.equal(again?.audience, 'buyer');
  assert.doesNotMatch(again?.body ?? '', /removed|added/i);

  // An operator asking on a case neither party is moving is still an ask the buyer answers.
  const byOperator = describeReturnCaseNotice({
    fromStatus: 'evidence_review',
    toStatus: 'evidence_review',
    actorRole: 'operator',
  });
  assert.equal(byOperator?.audience, 'buyer');

  // And the buyer's own upload is still described exactly as it always was.
  const uploaded = describeReturnCaseNotice({
    fromStatus: 'requested',
    toStatus: 'evidence_review',
    actorRole: 'buyer',
  });
  assert.equal(uploaded?.audience, 'seller');
  assert.equal(uploaded?.body, 'The buyer added evidence to their return request.');
});

test('resolveRefundCardState: unresolved executions announce nothing', () => {
  for (const status of ['pending', 'failed', 'unknown'] as const) {
    assert.equal(
      resolveRefundCardState(status, 56.7, 56.7),
      null,
      `${status} must not emit a refund card`,
    );
  }
});
