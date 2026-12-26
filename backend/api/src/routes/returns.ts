import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import type { AuthenticatedUser } from '../lib/auth.js';
import { isEffectivelyAway } from '../lib/sellerAway.js';
import { appendDomainEvent } from '../lib/domainOutbox.js';
import {
  RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES as DOMAIN_EVIDENCE_ACCEPTING,
  RETURN_CASE_BUYER_WITHDRAWABLE_STATUSES as DOMAIN_BUYER_WITHDRAWABLE,
} from '../../../../packages/domain/returnCaseStatus.js';

// ── Local types ──

type ReturnBasis = 'statutory' | 'protection' | 'voluntary';

export type ReturnCaseStatus =
  | 'requested'
  | 'evidence_review'
  | 'approved'
  | 'rejected'
  | 'reverse_shipped'
  | 'received'
  | 'inspected'
  | 'remedy_proposed'
  | 'remedy_accepted'
  | 'refund_confirmed'
  | 'appealed'
  | 'closed';

export type ReturnRemedy = 'full_refund' | 'partial_refund' | 'replacement' | 'repair' | 'reject';

/**
 * Seller response window for a return case. If the seller has not responded
 * (i.e. the case is still in `requested`/`evidence_review`) within this many
 * hours of the request, the buyer may ask the platform to step in. Surfaced to
 * the client via `stepInEligibleAt` so timer copy always states the real
 * window — never hard-code a different figure in UI copy.
 */
export const SELLER_RESPONSE_WINDOW_HOURS = 72;
/** Exported alongside the hours: a surface that needs to shift a range by the
 *  window (routes/sellerHub.ts asks which windows closed during a declared
 *  absence) must use the same value in the same unit, not restate it. */
export const SELLER_RESPONSE_WINDOW_MS = SELLER_RESPONSE_WINDOW_HOURS * 60 * 60 * 1000;

/**
 * Return window length in days, measured from delivery (CRA 2015 short-term
 * rejection right). The deadline is stored on the case as
 * `return_window_deadline` and enforced at request time — a case cannot be
 * opened once it has passed.
 */
export const RETURN_WINDOW_DAYS = 14;

/**
 * Order statuses on which a return can be opened. A return is a post-receipt
 * remedy, so only delivered/completed orders qualify — returns on unpaid,
 * in-flight, cancelled or already-refunded orders are rejected with
 * RETURN_NOT_AVAILABLE.
 */
const RETURN_ELIGIBLE_ORDER_STATUSES: ReadonlySet<string> = new Set([
  'delivered',
  'completed',
]);

export type ReturnRequestEligibility =
  | { ok: true }
  | {
      ok: false;
      code: 'RETURN_NOT_AVAILABLE' | 'RETURN_WINDOW_EXPIRED';
      error: string;
    };

/**
 * Gates return-request creation: the order must be in a post-receipt status
 * AND the return window must not have elapsed. Status is checked first — an
 * ineligible order is never rescued by a still-open window.
 */
export function evaluateReturnRequestEligibility(input: {
  orderStatus: string;
  returnWindowDeadline: Date;
  now?: Date;
}): ReturnRequestEligibility {
  const status = input.orderStatus.trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (!RETURN_ELIGIBLE_ORDER_STATUSES.has(status)) {
    return {
      ok: false,
      code: 'RETURN_NOT_AVAILABLE',
      error: `A return cannot be opened for an order in status '${input.orderStatus}'`,
    };
  }
  const now = input.now ?? new Date();
  if (now.getTime() > input.returnWindowDeadline.getTime()) {
    return {
      ok: false,
      code: 'RETURN_WINDOW_EXPIRED',
      error: 'The return window for this order has expired',
    };
  }
  return { ok: true };
}

/**
 * Statuses in which the case is waiting on the seller (or, post-approval,
 * on the seller/operator to keep moving). A case that stalls in any of
 * these states for the response window can be escalated by the buyer —
 * approval is not a response, it is the start of the seller's work.
 *
 * Exported because this is the definition of "the case is waiting on the
 * seller", and the Seller Hub has to count that same obligation. Two
 * surfaces inventing their own list of stalled states is how a seller ends
 * up told they are caught up while a buyer is still waiting on them.
 */
export const STEP_IN_WAITING_STATUSES: ReadonlySet<ReturnCaseStatus> = new Set([
  'requested',
  'evidence_review',
  'approved',
  'reverse_shipped',
  'received',
  'inspected',
  'remedy_accepted',
]);

/**
 * States in which the case is waiting on the buyer: an offer (or a no-refund
 * outcome) they have to accept or decline. Nothing else stalls on the buyer -
 * shipping the item back after approval is still counted as the seller's
 * open obligation above, and a declined case is the buyer's to appeal or not.
 */
export const BUYER_DECISION_STATUSES: ReadonlySet<ReturnCaseStatus> = new Set([
  'remedy_proposed',
]);

/**
 * The states in which a return case's facts are still open to change - the two before the seller
 * has decided. An attachment is added, taken back, or asked for inside this window and nowhere
 * else, so the window is stated once here instead of being written out again at every route that
 * opens evidence to somebody.
 *
 * This is not STEP_IN_WAITING_STATUSES and must not be collapsed into it. A case at 'requested'
 * or 'evidence_review' is waiting on the seller for a decision *and* still open on the facts. A
 * case at 'approved' is still the seller's to carry, but its facts are settled: an attachment
 * added after approval is not the same claim as one that shaped the decision, and treating them
 * alike would let a seller decide a return and then change what it was decided from.
 *
 * The client mirrors this set (frontend/src/utils/returnCase.ts,
 * RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES) for the same reason it mirrors the response window:
 * a control a surface offers must be one this server will accept.
 */
export const RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES: ReadonlySet<ReturnCaseStatus> = DOMAIN_EVIDENCE_ACCEPTING;

function sqlStatusList(statuses: ReadonlySet<ReturnCaseStatus>): string {
  // Values come from the two constant sets above, never from a request, so
  // they are inlined as literals rather than threaded through every caller's
  // positional parameters.
  return [...statuses].map((status) => `'${status}'`).join(', ');
}

/**
 * The states a return case can no longer leave: a closure (by an operator, or
 * after a decision was accepted) and a confirmed refund. Both have finished the
 * case's work, and neither can move money again.
 *
 * 'rejected' is deliberately not here — a declined return is still appealable, so
 * it can still change an outcome, still holds the buyer's option open, and still
 * blocks an escrow release. This set is the only place that decides which
 * statuses end a case.
 */
export const RETURN_CASE_CLOSED_STATUSES: ReadonlySet<ReturnCaseStatus> = new Set([
  'closed',
  'refund_confirmed',
]);

/**
 * SQL for "this return case is still open". The orders list uses it to classify
 * and count needs-action rows, the escrow release guards use it to refuse to pay
 * out underneath a live case, and the buyer's returns list uses it to order
 * settled cases behind live ones.
 *
 * Those surfaces are one question asked four times. Written out separately in
 * each query, they drift: a badge appears on the order row while the returns
 * screen calls the same case settled. Written from here, they cannot.
 */
export function returnCaseOpenSql(caseAlias: string): string {
  return `${caseAlias}.status NOT IN (${sqlStatusList(RETURN_CASE_CLOSED_STATUSES)})`;
}

/**
 * SQL for "this order's return is still spoken for" — the guard that stops a
 * second request being opened against the same order.
 *
 * Narrower than the open predicate on purpose, and the difference is a decision
 * rather than an accident: a confirmed refund is settled money, and a settled
 * order does not get a second return. A case the buyer withdrew is 'closed', so
 * it does free the slot — which is exactly what the withdrawal copy promises.
 */
export function returnCaseOccupiesOrderSql(caseAlias: string): string {
  return `${caseAlias}.status <> 'closed'`;
}

/**
 * SQL for "which party is an open return case waiting on": 'seller', 'buyer'
 * or NULL. The order list classifies, counts and labels with this one
 * expression so a row cannot be counted as needing action and then render
 * without saying why. `caseAlias` is the return_cases alias in the query.
 */
export function returnCaseAwaitingPartySql(caseAlias: string): string {
  return `CASE
    WHEN ${caseAlias}.status IN (${sqlStatusList(STEP_IN_WAITING_STATUSES)}) THEN 'seller'
    WHEN ${caseAlias}.status IN (${sqlStatusList(BUYER_DECISION_STATUSES)}) THEN 'buyer'
    ELSE NULL
  END`;
}

/**
 * SQL for "this open case is waiting on evidence somebody asked for and has not been given".
 *
 * A companion of returnCaseAwaitingPartySql, not a second reading of it, and deliberately not a
 * change to it: the two answer questions about different clocks on the same case. The decision
 * on a return belongs to the seller, and asking for evidence is not a decision. The window that
 * lets a buyer escalate a stalled case keeps running - as it keeps running while a seller is
 * away (routes/sellerAway.ts) - and the deadline stays on the row so the party who asked is not
 * released from an obligation they just restated. What has changed is that the case also owes
 * its other side a specific thing, an attachment, and no status code can say so: a case at
 * 'requested' with a request open on it and a case at 'requested' with nothing asked of anyone
 * read identically on every surface both parties triage from.
 *
 * The test is the record's rather than an inference about intent. The case must still be inside
 * the window in which evidence can change it (RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES), and the
 * most recent act on it must be the request. Anything recorded after it answers it - an
 * attachment is one, so is a decision - which is why this reads the *last* act, in the same
 * order the case's own account is read (fetchEvents, created_at ASC, seen from the other end),
 * rather than asking whether a request was ever made.
 *
 * Written in the same block as the predicates the lists count with, because three reads have to
 * give the same answer to it: this list's ordering and its waiting-on-you count, the orders
 * list's needs-action classification, and the rows both of them feed. Written out per query they
 * drift, which is the reason the expressions above exist. The one place the rule is derived on
 * the client is the case's own account (describeReturnCaseEvidenceAsk), and that one has to be
 * there because it also carries *what* was asked - text only return_case_events.reason holds. A
 * row-level boolean beside an account-level reading is duplication with a reason: collapsing them
 * into one source needs a record per request instead of a marker on a transition, which is the
 * same missing identity that makes an attachment come off a case matched by value.
 */
export function returnCaseEvidenceAskOpenSql(caseAlias: string): string {
  return `(
    ${caseAlias}.status IN (${sqlStatusList(RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES)})
    AND COALESCE((
      SELECT asked.metadata ->> 'evidenceRequested' = 'true'
      FROM return_case_events asked
      WHERE asked.return_case_id = ${caseAlias}.id
      ORDER BY asked.created_at DESC, asked.id DESC
      LIMIT 1
    ), false)
  )`;
}

/**
 * SQL for the attachments this case's record holds, as one JSON array ordered by
 * `ordinal` — the position the record lists each attachment in.
 *
 * The attachments are rows in `return_case_evidence` (381_return_case_evidence_
 * identity.sql) and this is the one expression every case read reaches them
 * through, for the same reason the predicates above are functions rather than text
 * written out per query: written separately they drift, and a case whose tiles are
 * ordered one way on the order page and another way on its own page is exactly the
 * desync those functions exist to prevent.
 *
 * Each entry carries the row's `id` because the record's identity for an
 * attachment is what a removal is now addressed to. Until 381 a case's evidence
 * was a flat `text[]`, which made "restate the whole list minus one address" the
 * only verb the record had — and match-by-value on an address the buyer attached
 * twice takes off whichever one the scan reaches first, not the one the reader
 * pointed at. The reference models this as per-cell identity throughout:
 * `aftersales.rtn.component.ReturnPhotoCellComponent.getUniqueId(): java.lang.String`
 * (ev_3d3944807063a7e4e48c032715b82a062f840f83c56b11632f09564185fa6a76) and the
 * matching per-row model in its dispute flow, `aftersales.paymentdispute.wiremodel.
 * EvidenceModel` with `evidenceId: String`
 * (ev_88bf313b857c501cb6b6a27c12e438deab0887e18a827fb5e3946c75f4eb9ad4).
 *
 * `COALESCE(..., '[]')` keeps the column a list even for a case holding nothing,
 * so a read answers "no attachments" without every caller handling a null twice.
 */
export function returnCaseEvidenceItemsSql(caseAlias: string): string {
  return `(
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', attachment.id,
          'media_url', attachment.media_url,
          'added_at', attachment.added_at::text
        )
        ORDER BY attachment.ordinal
      ),
      '[]'::jsonb
    )
    FROM return_case_evidence attachment
    WHERE attachment.return_case_id = ${caseAlias}.id
  )`;
}

/**
 * SQL for "this open case owes the buyer something they can actually do": the decision has come
 * around to them, or more evidence has been asked of them and nothing has answered it. Only the
 * buyer's side is composed this way. A seller who has asked for evidence has not discharged the
 * decision they were asked for, so the seller's side stays returnCaseAwaitingPartySql unchanged
 * and the row that counts them as still owing an answer is the row that says so.
 */
export function returnCaseOwesBuyerWorkSql(caseAlias: string): string {
  return `(
    ${returnCaseAwaitingPartySql(caseAlias)} = 'buyer'
    OR ${returnCaseEvidenceAskOpenSql(caseAlias)}
  )`;
}

/**
 * The per-order fact the orders list carries about a return case. `respondBy`
 * is the seller's window - after it the buyer can ask us to step in - and is
 * null when the case is waiting on the buyer, who has no deadline to miss.
 *
 * `evidenceRequested` is the other half of what a case is waiting for, and it is why this
 * summary cannot be reduced to `awaiting`. An outstanding request for evidence is an obligation
 * on the buyer that exists *while the decision is still the seller's*, so it is not one of the
 * three values `awaiting` can take, and a surface that only has `awaiting` cannot say it exists
 * at all. It is computed by returnCaseEvidenceAskOpenSql on the same read that classifies the
 * row, so the count that treats a case as the buyer's work and the line that says why are
 * answering one question.
 */
export interface OrderReturnCaseSummary {
  id: string;
  status: ReturnCaseStatus;
  awaiting: 'seller' | 'buyer' | null;
  respondBy: string | null;
  evidenceRequested: boolean;
}

export function summariseOrderReturnCase(row: {
  id: string | null;
  status: string | null;
  awaiting: string | null;
  updatedAt: string | null;
  /** The boolean returnCaseEvidenceAskOpenSql computes. A read that does not carry the column
   *  and a read that carried it and got false mean the same thing here - nothing is outstanding
   *  - so both produce no claim on the row. */
  evidenceRequested?: unknown;
}): OrderReturnCaseSummary | null {
  if (!row.id || !row.status) return null;
  const status = row.status as ReturnCaseStatus;
  const awaiting = row.awaiting === 'seller' || row.awaiting === 'buyer' ? row.awaiting : null;
  return {
    id: row.id,
    status,
    awaiting,
    respondBy: awaiting === 'seller' && row.updatedAt
      ? computeStepInEligibleAt(status, row.updatedAt)
      : null,
    evidenceRequested: row.evidenceRequested === true,
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * A refund amount (requested or proposed) must be positive and must not
 * exceed the paid order total. Used for buyer partial-refund requests and
 * seller/operator partial-refund remedies.
 */
export function isRefundAmountWithinPaidTotal(amountGbp: number, totalGbp: number): boolean {
  return (
    Number.isFinite(amountGbp) &&
    amountGbp > 0 &&
    amountGbp <= round2(totalGbp) + 1e-9
  );
}

export type RemedyAmountResolution =
  | { ok: true; remedyAmountGbp: number | null }
  | {
      ok: false;
      code:
        | 'REMEDY_AMOUNT_REQUIRED'
        | 'REMEDY_AMOUNT_EXCEEDS_TOTAL'
        | 'REMEDY_AMOUNT_NOT_APPLICABLE';
      error: string;
    };

/**
 * Resolves the stored remedy amount for a proposed remedy.
 *
 * Only `partial_refund` carries a buyer/seller-chosen amount — required,
 * positive, and bounded by the paid order total. `full_refund` always stores
 * the paid total (so the confirmed refund carries an explicit figure) and
 * every other remedy stores no amount at all: an explicit `amountGbp` on a
 * non-partial remedy is rejected rather than silently stored, so the API
 * contract never records a "full refund" for £5 on a £56 order.
 */
export function resolveRemedyAmountGbp(input: {
  remedy: ReturnRemedy;
  amountGbp: number | undefined;
  orderTotalGbp: number;
}): RemedyAmountResolution {
  const { remedy, amountGbp, orderTotalGbp } = input;

  if (remedy !== 'partial_refund') {
    if (amountGbp !== undefined) {
      return {
        ok: false,
        code: 'REMEDY_AMOUNT_NOT_APPLICABLE',
        error: `An explicit amount only applies to a partial refund remedy, not '${remedy}'`,
      };
    }
    return {
      ok: true,
      remedyAmountGbp: remedy === 'full_refund' ? round2(orderTotalGbp) : null,
    };
  }

  if (amountGbp === undefined) {
    return {
      ok: false,
      code: 'REMEDY_AMOUNT_REQUIRED',
      error: 'A partial refund remedy requires an amount',
    };
  }
  if (!isRefundAmountWithinPaidTotal(amountGbp, orderTotalGbp)) {
    return {
      ok: false,
      code: 'REMEDY_AMOUNT_EXCEEDS_TOTAL',
      error: `Remedy amount must be positive and no greater than the paid order total of ${round2(orderTotalGbp).toFixed(2)} GBP`,
    };
  }
  return { ok: true, remedyAmountGbp: round2(amountGbp) };
}

/**
 * When the response window closes for a case that entered `status` at
 * `referenceAt` (the row's updated_at — the window runs from when the case
 * became stalled, not from creation, so post-approval stalls are covered).
 * Returns null for statuses where step-in is not applicable.
 */
export function computeStepInEligibleAt(
  status: ReturnCaseStatus,
  referenceAt: string,
): string | null {
  if (!STEP_IN_WAITING_STATUSES.has(status)) return null;
  const entered = new Date(referenceAt).getTime();
  if (!Number.isFinite(entered)) return null;
  return new Date(entered + SELLER_RESPONSE_WINDOW_MS).toISOString();
}

/**
 * Step-in eligibility: the case must still be waiting on the seller AND the
 * response window must have elapsed. `referenceAt` is the time the case
 * entered the stalled status (updated_at for loaded rows).
 */
export function computeStepInEligibility(input: {
  status: ReturnCaseStatus;
  referenceAt: string;
  now?: Date;
}): { eligible: boolean; eligibleAt: string | null } {
  const eligibleAt = computeStepInEligibleAt(input.status, input.referenceAt);
  if (eligibleAt === null) return { eligible: false, eligibleAt: null };
  const now = (input.now ?? new Date()).getTime();
  return { eligible: now >= new Date(eligibleAt).getTime(), eligibleAt };
}

/**
 * One attachment row, exactly as `returnCaseEvidenceItemsSql` projects it. `id` is
 * the record's identity for the attachment (`return_case_evidence.id`, `rcev_`
 * prefix, migration 381) and the value a removal route is addressed to. `added_at`
 * is a recorded time for every row a route wrote, and the case's creation time for
 * rows the migration backfilled from the array that column used to be — the
 * attribution is stated in 381_return_case_evidence_identity.sql and no surface
 * renders it as a claim.
 */
interface ReturnCaseEvidenceItemRow {
  id: string;
  media_url: string;
  added_at: string;
}

/** Maps projected attachment rows to their wire shape. The identity travels. */
function serializeEvidenceItems(items: ReturnCaseEvidenceItemRow[] | null | undefined) {
  return (items ?? []).map((attachment) => ({
    id: attachment.id,
    mediaUrl: attachment.media_url,
    addedAt: attachment.added_at,
  }));
}

interface ReturnCaseRow {
  id: string;
  order_id: string;
  buyer_id: string;
  seller_id: string;
  basis: ReturnBasis;
  status: ReturnCaseStatus;
  reason: string;
  description: string | null;
  evidence_items: ReturnCaseEvidenceItemRow[];
  return_window_deadline: string | null;
  return_carrier: string | null;
  return_tracking_number: string | null;
  return_label_url: string | null;
  inspection_notes: string | null;
  inspection_condition: string | null;
  proposed_remedy: ReturnRemedy | null;
  remedy_amount_gbp: number | string | null;
  requested_amount_gbp: number | string | null;
  resolution_notes: string | null;
  resolved_at: string | null;
  appeal_reason: string | null;
  appealed_at: string | null;
  /**
   * Present when the buyer ended their own request (migration 379). The case
   * still reaches the terminal 'closed' status - these two columns say who
   * closed it and why, in machine-readable terms, so a surface never reads a
   * withdrawal as a refusal. Absence of the keys means this read did not
   * select them, not that the case was not withdrawn.
   */
  withdrawn_at: string | null;
  withdrawal_reason: string | null;
  operator_id: string | null;
  operator_reason: string | null;
  created_at: string;
  updated_at: string;
  /**
   * Present only on the order-side case read, which joins the seller to resolve
   * whether they have told buyers they are away. Absence of these keys is not a
   * claim that the seller is present - see serializeReturnCase / sellerAwayOf.
   */
  seller_holiday_mode?: boolean | null;
  seller_holiday_mode_until?: string | null;
  /**
   * Present only on the order-side case read, which joins the seller's declared
   * return address (migration 436) so an approved return can name where the
   * parcel goes back to. Absence of these keys is not a claim that the seller
   * has none — see serializeReturnCase / sellerReturnAddressOf.
   */
  seller_return_address_name?: string | null;
  seller_return_address_street?: string | null;
  seller_return_address_city?: string | null;
  seller_return_address_postcode?: string | null;
}

/**
 * A return case read together with the facts that make it recognisable as a
 * purchase: the listing it came from, both parties' usernames, and which side
 * the case is currently waiting on. Produced only by GET /users/me/return-cases,
 * which is the one read that answers "what is happening with my returns".
 * The case fields themselves are unchanged - this is the list's extra context,
 * not a different case.
 */
type ReturnCaseListRow = ReturnCaseRow & {
  item_title: string | null;
  item_image_url: string | null;
  order_total_gbp: string | null;
  buyer_username: string | null;
  seller_username: string | null;
  awaiting: string | null;
  /** Whether a request for more evidence is standing on this case unanswered - the boolean
   *  returnCaseEvidenceAskOpenSql computes, read by the same rule that ranks and counts this
   *  list. Optional because the column post-dates some deployed builds; an absent answer means
   *  nothing is outstanding, never that something might be. */
  evidence_ask_open?: boolean;
};

interface ReturnCaseEventRow {
  id: string;
  return_case_id: string;
  from_status: ReturnCaseStatus | null;
  to_status: ReturnCaseStatus;
  actor_id: string;
  actor_role: string;
  reason: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

// ── State machine ──

const VALID_TRANSITIONS: Record<ReturnCaseStatus, ReturnCaseStatus[]> = {
  // 'appealed' is the platform step-in path: reachable only via
  // POST /return-cases/:id/step-in after the response window has elapsed
  // (the endpoint enforces the timing). It is reachable from every state
  // that is still waiting on the seller — an approved case whose seller
  // goes silent must not dead-end the buyer.
  //
  // 'closed' from the three states before the item is on its way back is the
  // buyer ending a return they started (POST /return-cases/:id/withdraw). It
  // stays a terminal 'closed' case, so every surface that already treats closed
  // as settled drops it unchanged — orders classification, the returns list, the
  // seller hub queue, and the duplicate-request guard, which blocks a new case
  // only while one is active. The state table permits the move; only the route
  // decides who may take it, and only while the buyer still has the item.
  requested: ['evidence_review', 'approved', 'rejected', 'appealed', 'closed'],
  evidence_review: ['approved', 'rejected', 'appealed', 'closed'],
  approved: ['reverse_shipped', 'appealed', 'closed'],
  rejected: ['appealed'],
  reverse_shipped: ['received', 'appealed'],
  received: ['inspected', 'appealed'],
  inspected: ['remedy_proposed', 'appealed'],
  // 'closed' from remedy_proposed is the buyer-accepts-'reject' path:
  // accepting a rejection settles the case — nothing is left to do.
  remedy_proposed: ['remedy_accepted', 'appealed', 'closed'],
  remedy_accepted: ['refund_confirmed', 'closed', 'appealed'],
  appealed: ['remedy_proposed', 'closed'],
  refund_confirmed: ['closed'],
  closed: [],
};

export function validateTransition(from: ReturnCaseStatus, to: ReturnCaseStatus): boolean {
  const allowed = VALID_TRANSITIONS[from];
  return allowed ? allowed.includes(to) : false;
}

/**
 * The states in which a return is still the buyer's to end: the request has been
 * made, and the item is still in the buyer's hands. Once the case reaches
 * 'reverse_shipped' the return is about a parcel in motion — the seller is
 * expecting a delivery they approved — so ending it is no longer a one-sided
 * decision and the buyer's route refuses with a stated reason.
 */
export const BUYER_WITHDRAWABLE_STATUSES: readonly ReturnCaseStatus[] = [...DOMAIN_BUYER_WITHDRAWABLE];

/**
 * What a reverse-shipment call actually means for the case it is aimed at.
 *
 * A POST /return-cases/:id/reverse-shipment always carries the same three fields,
 * and it can be asked of a case that has not posted its parcel back yet and of one
 * that already has. Those are two different acts, and only one of them is a move on
 * the state table, so the route has to be able to say which one it is being asked
 * to perform.
 *
 * 'record' - the parcel has not been posted back. The call dispatches it, and
 * VALID_TRANSITIONS decides whether that move is legal from here.
 *
 * 'correct' - the case is already 'reverse_shipped' and nobody has confirmed the
 * parcel arrived. The reference on the case is the fact the seller is using to
 * identify a delivery that is on its way, so a participant may restate the carrier,
 * the reference or the label without the case going anywhere. VALID_TRANSITIONS has
 * no 'reverse_shipped -> reverse_shipped' move on purpose - a parcel cannot be
 * dispatched twice - so this boundary belongs here, beside the decision about who
 * may act, and not in the state machine.
 *
 * 'unchanged' - the caller asked for facts the record already holds. A double tap,
 * a re-opened form, a retry after a dropped response. Nothing is written and no
 * event is recorded: an event saying the shipment changed when it did not is a
 * false statement in the case's own timeline, and an UPDATE would move the case
 * through queues ordered by updated_at for no reason.
 *
 * 'refuse' - 'received' and 'inspected', where the seller has stated the parcel
 * arrived: the tracking behind that statement belongs to a completed delivery, and
 * quietly rewriting it would contradict a fact the seller already recorded.
 * 'appealed' and 'closed' are settled for a different reason - the record is under
 * review, or it has ended.
 */
export type ReverseShipmentDecision = 'record' | 'correct' | 'unchanged' | 'refuse';

export function decideReverseShipment(
  current: {
    status: ReturnCaseStatus;
    returnCarrier: string | null;
    returnTrackingNumber: string | null;
    returnLabelUrl: string | null;
  },
  next: { carrier: string; trackingNumber: string; labelUrl: string | null },
): ReverseShipmentDecision {
  const identical =
    (current.returnCarrier ?? '') === next.carrier
    && (current.returnTrackingNumber ?? '') === next.trackingNumber
    && (current.returnLabelUrl ?? null) === next.labelUrl;

  if (current.status === 'reverse_shipped') return identical ? 'unchanged' : 'correct';
  if (current.status === 'approved') return 'record';
  return 'refuse';
}

/**
 * Why a buyer ended their own request, as a code rather than a paragraph — the
 * shape eBay's buyer-initiated close uses (ReturnCloseRequestParams carries a
 * `close_reason` code and separate `comments`). The seller is told why their
 * obligation ended without anyone reading free text, and the code is what any
 * later count of abandoned returns would have to be built from.
 *
 * 'other' requires a note, so the vocabulary never becomes a way of filing a
 * case with nothing said about it.
 */
export const RETURN_WITHDRAWAL_REASONS = [
  'keeping_item',
  'arranged_with_seller',
  'mistake',
  'other',
] as const;

export type ReturnWithdrawalReason = typeof RETURN_WITHDRAWAL_REASONS[number];

export const WITHDRAWAL_REASON_LABELS: Record<ReturnWithdrawalReason, string> = {
  keeping_item: 'Decided to keep the item',
  arranged_with_seller: 'Sorting it out with the seller',
  mistake: 'The request was a mistake',
  other: 'Something else',
};

/**
 * Why a return was opened, as a code rather than a paragraph — the counterpart of the
 * withdrawal vocabulary above, and the shape the reference applications use for the
 * same act: eBay composes a return request through
 * `aftersales.rtn.transformer.composable.ReturnReasonSelectionModuleTransformer` over a
 * `ReturnReasonSelectionModule` the server supplies, and its evidence module carries
 * `photoInstructionReturnReasons` and `photoRequiredReturnReasons`
 * (ev_105b4798c0680bd2fe23bad782d6824b68cb560be405dfa607c80b5a11b1b379) - a reason
 * chosen from a list, with the buyer's own words kept beside it.
 *
 * Until now this route accepted `reason: z.string().min(1).max(200)`, so the field that
 * says why a case exists held whatever a client happened to put in it. The merchant
 * dashboard sent a category id from its own picker (web/src/lib/data/fixtures-commerce.ts
 * RETURN_REASONS); the app sent the literal string 'return' for every case it opened
 * (frontend src/screens/OrderSupportScreen.tsx). A case opened because an item arrived
 * damaged and a case opened over a size were recorded identically, so nothing downstream
 * - a seller deciding, a count of what returns are actually about, a surface naming a
 * case to either party - could read the reason back. The categories are already this
 * product's, in the sheet buyers already use; this is the place they stop being one
 * client's invention.
 *
 * The buyer's own account is not displaced: `description` (max 2000) still carries it,
 * exactly as `comments` sits beside `close_reason` on the reference. 'changed_mind' is a
 * catch-all with a prompt, not a way of filing a case with nothing said about it - the
 * form asks for the note, and this route refuses it without one.
 *
 * These codes are the contract. The wording of each one stays with the surfaces that show
 * it (RETURN_REQUEST_OPTIONS in the app, RETURN_REASONS in the merchant dashboard), the
 * same split the withdrawal vocabulary above already uses, and for the same reason the
 * migration records: a vocabulary duplicated into the storage layer means every change has
 * to be made twice. A case created before this rule keeps what it was given; a client
 * reading one says nothing about its category rather than dressing an unknown up as one.
 */
export const RETURN_REQUEST_REASONS = [
  'not_as_described',
  'damaged',
  'wrong_item',
  'authenticity',
  'missing_contents',
  'changed_mind',
] as const;

const returnCreateIdempotencyKeySchema = z.string()
  .uuid()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);

function returnCreateIdempotentCaseId(buyerId: string, idempotencyKey: string): string {
  // 5-character prefix plus 59 hex characters stays within the 64-character
  // limit used by every return-case route parameter.
  const digest = crypto.createHash('sha256')
    .update('return_case_create_id:v1\0')
    .update(buyerId)
    .update('\0')
    .update(idempotencyKey)
    .digest('hex');
  return `rc_i_${digest.slice(0, 59)}`;
}

function returnCreateRequestPayloadHash(input: {
  orderId: string;
  buyerId: string;
  reason: ReturnRequestReason;
  description: string | null;
  requestedAmountGbp: number | null;
  evidenceMediaUrls: string[];
}): string {
  // Property order and evidence order are part of the request contract. The
  // event receipt is append-only and committed with the case and attachments.
  return crypto.createHash('sha256')
    .update('return_case_create_payload:v1\0')
    .update(JSON.stringify(input))
    .digest('hex');
}

export type ReturnRequestReason = typeof RETURN_REQUEST_REASONS[number];

/**
 * The most attachments a return case's record holds.
 *
 * The ceiling belongs to the record, not to the request that reaches it. Counting it only
 * against a request body let a case that already held twenty attachments take another twenty,
 * while every reader of this contract — the upload picker's own cap, the count line, the room
 * a buyer is told they have left (frontend/src/utils/returnCase.ts, RETURN_CASE_EVIDENCE_LIMIT)
 * — already behaves as though twenty were the limit the case holds. A number the clients
 * assume and the server does not enforce is a contract that only fails once it is live.
 *
 * The reference states it on the module that renders the control, where the picker can know
 * it before anything is chosen: `aftersales.rtn.wiremodel.PhotoModule` carries
 * `getMaximumPhotosAllowed(): int` beside `getMinimumPhotosRequired(): java.lang.Integer`
 * and the lists of reasons it applies to
 * (verified against the shipped base.apk, ev_105b4798c0680bd2fe23bad782d6824b68cb560be405dfa607c80b5a11b1b379).
 */
export const RETURN_CASE_EVIDENCE_LIMIT = 20;

/**
 * What each reason asks for as evidence before the case can be decided, expressed as a
 * minimum number of photographs. Absent means the reason does not turn on a photograph of
 * the item, and nothing is asked for.
 *
 * The reference states this on the server, not in the screen. eBay's evidence module for a
 * return carries `getMinimumPhotosRequired(): java.lang.Integer` - a nullable value, so a
 * flow may require none - `getMaximumPhotosAllowed(): int`, `getPhotoRequiredMessage()` and
 * the two lists that decide which reasons it applies to, `getPhotoRequiredReturnReasons()`
 * and `getPhotoInstructionReturnReasons()`
 * (com.ebay.mobile.aftersales.rtn.wiremodel.PhotoModule, verified against the shipped
 * base.apk, ev_105b4798c0680bd2fe23bad782d6824b68cb560be405dfa607c80b5a11b1b379). The same
 * flow also composes a status message around the media step as its own module
 * (`aftersales.rtn.wiremodel.DigitalMediaModule`, whose only domain field is
 * `responseMessage: StatusMessageModule`,
 * ev_bd9cdaf76db9c67f4fb07bba66b178528dfed2dfec00b7c8b2d3dcfa3354bb05), and in its dispute
 * flow evidence is a record with its own identity rather than a list of addresses
 * (`aftersales.paymentdispute.wiremodel.EvidenceModel` - `evidenceId: String`,
 * `notification: Message`, ev_88bf313b857c501cb6b6a27c12e438deab0887e18a827fb5e3946c75f4eb9ad4).
 * The reason a case was opened and the evidence that would decide it are one decision in
 * that design, taken by the server and read by every surface.
 *
 * Here they were not. The app's own screen held the policy in a map beside the form
 * (EVIDENCE_GUIDANCE in frontend src/screens/OrderSupportScreen.tsx), and it said
 * `return: { needsPhotos: false }` while the same screen showed a photograph picker for the
 * topics 'damaged', 'not_as_described' and 'wrong_item'. So the identical claim - an item
 * arrived damaged - was asked for photographs when it was filed as a complaint and given no
 * picker at all when it was filed as a return, and every return the app opened carried no
 * evidence because the control that would have filled it was never rendered. The record then
 * had nothing to say about what was missing.
 *
 * The minimums are product judgement, and they follow from what each claim actually turns
 * on: a condition claim is about the item and the packaging it arrived in (2); a wrong-item
 * claim is a comparison between what arrived and the label on it (2); an authenticity claim
 * is decided by detail - a label, a hallmark, a serial - and not by a general view of the
 * item (2); a description claim needs one clear photograph of the item as it arrived (1); a
 * missing-contents claim is proved by what is present, laid out (1). 'changed_mind' disputes
 * nothing about the item, so it asks for nothing, which is what the reference's nullable
 * minimum means.
 *
 * Stating it here is the first half; refusing a case for it is the second, and that is
 * deliberately not done yet. The merchant dashboard opens returns with no evidence today, a
 * statutory claim is not void because a buyer has no camera, and there is no live
 * environment in which to see what a new refusal would cost. The fact is on the record and
 * in front of both parties now; the enforcement is a decision to make against a running
 * system, not one to guess at here.
 */
export const RETURN_REQUEST_MEDIA_REQUIREMENTS: Partial<Record<ReturnRequestReason, number>> = {
  not_as_described: 1,
  damaged: 2,
  wrong_item: 2,
  authenticity: 2,
  missing_contents: 1,
};

export interface ReturnCaseEvidenceExpectation {
  minimumCount: number;
}

/**
 * The evidence a case's own reason asks for, resolved from the reason it was filed under.
 * Null for a reason this vocabulary does not name - a catch-all, or a case created before
 * the taxonomy existed - so a surface says nothing rather than inventing a requirement for
 * a record it cannot read (§11).
 */
export function evidenceExpectationForReason(
  reason: string | null | undefined,
): ReturnCaseEvidenceExpectation | null {
  const code = typeof reason === 'string' ? reason.trim() : '';
  const minimum = (RETURN_REQUEST_MEDIA_REQUIREMENTS as Record<string, number | undefined>)[code];
  if (typeof minimum !== 'number' || minimum <= 0) {
    return null;
  }
  return { minimumCount: minimum };
}

export type ReturnCaseNoticeAudience = 'buyer' | 'seller' | 'both';

export interface ReturnCaseNotice {
  audience: ReturnCaseNoticeAudience;
  /** 'resolution_opened' only when a new obligation opens for the recipient. */
  eventType: 'resolution_opened' | 'resolution_status_changed';
  title: string;
  body: string;
  /** The recipient has something to do, not just something to know. */
  requiresAction: boolean;
}

function gbp(amount: number): string {
  return `£${(Math.round(amount * 100) / 100).toFixed(2)}`;
}

/**
 * Who hears about a return-case transition, and what they are told.
 *
 * The party that made the move is never the audience - they just did it. The
 * notice goes to the party whose next step it is, and the copy names that step
 * instead of a status code: a seller is told the window they have to answer in;
 * a buyer is told what was offered and that they choose. Transitions nobody is
 * waiting on return null instead of a notice for the sake of one.
 *
 * Pure, so the policy is testable without a database and the outbox drain
 * stays a delivery step.
 */
export function describeReturnCaseNotice(input: {
  fromStatus: ReturnCaseStatus | null;
  toStatus: ReturnCaseStatus;
  actorRole: string;
  remedy?: string | null;
  amountGbp?: number | null;
  /** Set by the evidence route when attachments were added to or taken off a case. The copy
   *  for a case whose evidence changed has to name the change that happened, not the change
   *  this branch was originally written for. */
  evidenceChange?: { added: number; removed: number } | null;
}): ReturnCaseNotice | null {
  const { fromStatus, toStatus, actorRole } = input;
  // Closing is the one move either side (or an operator) can make: the other
  // party hears, and an operator acts for neither, so both do.
  const other: ReturnCaseNoticeAudience =
    actorRole === 'buyer' ? 'seller' : actorRole === 'seller' ? 'buyer' : 'both';

  const evidenceChange = input.evidenceChange;
  // An attachment taken back off a case does not move it, so the event that records it carries
  // whichever state the case was already in - 'requested' as readily as 'evidence_review'. It is
  // answered here rather than inside the state switch for the reason the switch cannot answer it:
  // the state is not the news. Read out of 'requested' the switch would re-announce a return the
  // seller was told about the day it opened, and say nothing about the photograph that just came
  // off it. The decision still waits on the seller, so this is not a notice that asks for nothing.
  if (
    evidenceChange &&
    evidenceChange.removed > 0 &&
    actorRole === 'buyer' &&
    RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES.has(toStatus)
  ) {
    return {
      audience: 'seller',
      eventType: 'resolution_status_changed',
      title: 'Return evidence changed',
      body: evidenceChange.added > 0
        ? `The buyer changed the attachments on their return request: ${evidenceChange.removed} taken off, ${evidenceChange.added} added.`
        : `The buyer removed ${evidenceChange.removed} ${evidenceChange.removed === 1 ? 'attachment' : 'attachments'} from their return request.`,
      requiresAction: true,
    };
  }

  switch (toStatus) {
    case 'requested':
      return {
        audience: 'seller',
        eventType: 'resolution_opened',
        title: 'Return requested',
        body: `A buyer asked to return an order. Respond within ${SELLER_RESPONSE_WINDOW_HOURS} hours, or they can ask us to step in.`,
        requiresAction: true,
      };
    case 'evidence_review': {
      if (actorRole !== 'buyer') {
        // Nothing but the buyer's own route reaches this state as the buyer: the evidence route
        // answers 403 to anyone else. So a transition into evidence review made by the seller or
        // an operator is the other thing this state names - the seller asking for more evidence
        // before deciding - and the party who can answer it is the buyer. The note itself is not
        // repeated here: it is in the case's account, quoted as the seller's, which is where
        // free text on this record belongs and where both parties read it.
        return {
          audience: 'buyer',
          eventType: 'resolution_status_changed',
          title: 'More evidence requested',
          body: 'The seller asked for more evidence on this return. Open the case to see what they need.',
          requiresAction: true,
        };
      }
      // A removal is not decided here: it is answered above, in the one place that
      // recognises an attachment coming off regardless of which open state it happened in.
      // The first upload moves requested -> evidence_review; later uploads
      // stay put. Either way the seller has new evidence to read.
      return {
        audience: 'seller',
        eventType: 'resolution_status_changed',
        title: 'New return evidence',
        body: 'The buyer added evidence to their return request.',
        requiresAction: true,
      };
    }
    // A decision is made by the seller or an operator, and it is the buyer's
    // next step either way - the copy is written to the buyer and names no
    // decider, because an operator decision is not the seller's.
    case 'approved':
      return {
        audience: 'buyer',
        eventType: 'resolution_status_changed',
        title: 'Return approved',
        body: 'Your return was approved. Send the item back and add the tracking number.',
        requiresAction: true,
      };
    case 'rejected':
      return {
        audience: 'buyer',
        eventType: 'resolution_status_changed',
        title: 'Return declined',
        body: 'Your return was declined. You can ask us to review it.',
        requiresAction: true,
      };
    case 'reverse_shipped':
      // The route lets either party record the shipment; the seller recording
      // it already knows, so only a buyer or operator entry is news to them.
      if (actorRole === 'seller') return null;
      if (fromStatus === 'reverse_shipped') {
        // The same call against a case that already has a parcel recorded: the
        // shipment was restated, not dispatched. The seller is waiting on a
        // delivery they will identify by its reference, so a correction is worth
        // saying - and it is not the same sentence as 'the item has been sent',
        // which would report a dispatch that did not just happen.
        return {
          audience: 'seller',
          eventType: 'resolution_status_changed',
          title: 'Return tracking updated',
          body: 'The tracking on a return you are waiting for was corrected. Confirm it when the parcel arrives.',
          requiresAction: true,
        };
      }
      return {
        audience: 'seller',
        eventType: 'resolution_status_changed',
        title: 'Return on its way',
        body: 'The buyer sent the item back. Confirm when it arrives.',
        requiresAction: true,
      };
    case 'received':
      return {
        audience: 'buyer',
        eventType: 'resolution_status_changed',
        title: 'Return received',
        body: 'The seller has your returned item and will inspect it.',
        requiresAction: false,
      };
    case 'inspected':
      // Inspection is the seller's internal step; the buyer hears when it
      // produces a remedy, which follows it.
      return null;
    case 'remedy_proposed': {
      const remedy = input.remedy ?? null;
      const amount = typeof input.amountGbp === 'number' && input.amountGbp > 0 ? input.amountGbp : null;
      const offer =
        remedy === 'full_refund' ? 'a full refund'
          : remedy === 'partial_refund' && amount != null ? `a ${gbp(amount)} refund`
            : remedy === 'partial_refund' ? 'a partial refund'
              : remedy === 'replacement' ? 'a replacement'
                : remedy === 'repair' ? 'a repair'
                  : null;
      return {
        audience: 'buyer',
        eventType: 'resolution_status_changed',
        title: remedy === 'reject' ? 'Return outcome' : 'Return offer',
        body: offer
          ? `You've been offered ${offer}. Accept it or decline and ask us to review.`
          : 'The seller made no refund after inspection. Accept the outcome or ask us to review.',
        requiresAction: true,
      };
    }
    case 'remedy_accepted':
      return {
        audience: 'seller',
        eventType: 'resolution_status_changed',
        title: 'Return offer accepted',
        body: 'The buyer accepted your offer. The refund is being processed.',
        requiresAction: false,
      };
    case 'refund_confirmed':
      return {
        audience: 'both',
        eventType: 'resolution_status_changed',
        title: 'Return refunded',
        body: 'The return refund has been paid.',
        requiresAction: false,
      };
    case 'appealed':
      // Step-in after the seller's silence, a rejected decision appealed, or a
      // remedy declined: in every case the platform now holds the case and the
      // seller is the one who needs to know.
      return {
        audience: 'seller',
        eventType: 'resolution_opened',
        title: 'Return escalated',
        body: fromStatus === 'remedy_proposed'
          ? 'The buyer declined your offer and asked us to review the return.'
          : 'The buyer asked us to review their return. We may contact you for details.',
        requiresAction: false,
      };
    case 'closed': {
      // A buyer who ends their own request releases the seller from an
      // obligation they were still holding. That is news the seller needs, and
      // it has to be said plainly: nothing further is expected of them, and this
      // is not a refusal of the return. A 'closed' reached after a declined
      // remedy keeps the generic wording — different ending, different facts.
      const withdrawnByTheBuyer =
        input.actorRole === 'buyer'
        && input.fromStatus !== null
        && BUYER_WITHDRAWABLE_STATUSES.includes(input.fromStatus);
      if (withdrawnByTheBuyer) {
        return {
          audience: 'seller',
          eventType: 'resolution_status_changed',
          title: 'Return withdrawn',
          body: 'The buyer withdrew their return request. Nothing further is needed from you.',
          requiresAction: false,
        };
      }
      return {
        audience: other,
        eventType: 'resolution_status_changed',
        title: 'Return closed',
        body: 'This return case is closed.',
        requiresAction: false,
      };
    }
    default:
      return null;
  }
}

// ── Dependency injection ──

interface ReturnRouteDependencies {
  app: FastifyInstance;
  db: Pool;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string | null;
  ensureUserExists: (userId: string) => Promise<void>;
}

// ── Helpers ──

function authUserOf(request: FastifyRequest): AuthenticatedUser | undefined {
  return (request as FastifyRequest & { authUser?: AuthenticatedUser }).authUser;
}

function operatorRole(role: string | undefined): boolean {
  return role === 'admin' || role === 'moderator';
}

/**
 * The counterparty state on a case the buyer is waiting for.
 *
 * Holiday mode is a hard pause on new purchase intent, and it shifts the
 * seller's dispatch deadlines (lib/sellerAway.ts:1-23, routes/sellerHub.ts) -
 * but it has no effect on a claim a buyer has already opened: the response
 * window in this module runs from when the case became stalled, and the buyer's
 * step-in date is unchanged by the seller being away. A buyer who can see on the
 * seller's profile that the shop is paused therefore needs this surface to say
 * plainly that their request is not paused with it.
 *
 * null means this read did not resolve the counterparty, and clients render
 * nothing for it - the same convention the Seller Hub uses for a source it could
 * not read. { active: false } means the seller was read and is not away. A
 * declared return date is only emitted when it parses and is still in the
 * future; a date that has passed already expired the pause at read time.
 */
function sellerAwayOf(row: ReturnCaseRow): { active: boolean; until: string | null } | null {
  const mode = row.seller_holiday_mode;
  const published = row.seller_holiday_mode_until;
  if (mode === undefined && published === undefined) {
    return null;
  }
  if (!isEffectivelyAway(mode ?? null, published ?? null)) {
    return { active: false, until: null };
  }
  const declared = published == null ? Number.NaN : Date.parse(published);
  return {
    active: true,
    until: Number.isFinite(declared) ? new Date(declared).toISOString() : null,
  };
}

function serializeReturnCase(row: ReturnCaseRow) {
  return {
    id: row.id,
    orderId: row.order_id,
    buyerId: row.buyer_id,
    sellerId: row.seller_id,
    basis: row.basis,
    status: row.status,
    reason: row.reason,
    description: row.description,
    /** The attachments the record holds, each one named by the id its row carries.
     *  This is a list of things now, not a list of addresses: taking one off a case
     *  (DELETE /return-cases/:id/evidence/:evidenceId) acts on the attachment the
     *  reader pointed at, and every surface that lists them lists the same rows in
     *  the same order, because they all come from returnCaseEvidenceItemsSql. */
    evidence: serializeEvidenceItems(row.evidence_items),
    /** What this case's reason asks for as evidence, resolved from RETURN_REQUEST_MEDIA_
     *  REQUIREMENTS above. Null when the reason asks for nothing or is not a reason this
     *  vocabulary can read. A surface states a shortfall only from this value - never from
     *  its own opinion about what a return should have included - and says nothing when it
     *  is null (§11). */
    evidenceExpectation: evidenceExpectationForReason(row.reason),
    returnWindowDeadline: row.return_window_deadline,
    returnCarrier: row.return_carrier,
    returnTrackingNumber: row.return_tracking_number,
    returnLabelUrl: row.return_label_url,
    inspectionNotes: row.inspection_notes,
    inspectionCondition: row.inspection_condition,
    proposedRemedy: row.proposed_remedy,
    remedyAmountGbp: row.remedy_amount_gbp === null ? null : Number(row.remedy_amount_gbp),
    requestedAmountGbp: row.requested_amount_gbp === null ? null : Number(row.requested_amount_gbp),
    /**
     * ISO timestamp when the buyer may ask the platform to step in — the
     * seller response window (SELLER_RESPONSE_WINDOW_HOURS) measured from the
     * request. Null once the seller has responded or the case has moved past
     * the waiting states. Clients must render step-in copy from this value,
     * not a locally assumed window.
     */
    stepInEligibleAt: computeStepInEligibleAt(row.status, row.updated_at),
    resolutionNotes: row.resolution_notes,
    resolvedAt: row.resolved_at,
    appealReason: row.appeal_reason,
    appealedAt: row.appealed_at,
    /** Set only by POST /return-cases/:id/withdraw. A surface that reads this
     *  states "withdrawn by you"; a case read that did not select the columns
     *  yields null and the surface says nothing about how it ended. */
    withdrawnAt: row.withdrawn_at ?? null,
    withdrawalReason: row.withdrawal_reason ?? null,
    operatorId: row.operator_id,
    operatorReason: row.operator_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    /** Resolved from the joined seller columns; null when this read did not
     *  carry them. Rendered by the buyer's case card, which never forms its own
     *  opinion about the seller's absence. */
    sellerAway: sellerAwayOf(row),
    /** The seller's declared return destination (migration 436), resolved from
     *  the joined address row; null when the seller declared none or this read
     *  did not carry the columns. A surface says nothing about a null address —
     *  it never invents one (§11). */
    sellerReturnAddress: sellerReturnAddressOf(row),
  };
}

/**
 * The seller's declared return address as the case read carries it — null when
 * the read did not join the address, the seller declared none, or any leg of
 * the row is missing (a partial row is not an address). Never fabricated.
 */
function sellerReturnAddressOf(row: ReturnCaseRow): {
  name: string;
  street: string;
  city: string;
  postcode: string;
} | null {
  const name = row.seller_return_address_name?.trim() ?? '';
  const street = row.seller_return_address_street?.trim() ?? '';
  const city = row.seller_return_address_city?.trim() ?? '';
  const postcode = row.seller_return_address_postcode?.trim() ?? '';
  if (!name || !street || !city || !postcode) return null;
  return { name, street, city, postcode };
}

function serializeEvent(row: ReturnCaseEventRow) {
  const metadata = Object.fromEntries(
    Object.entries(row.metadata ?? {}).filter(([key]) => key !== 'requestPayloadHash'),
  );
  return {
    id: row.id,
    returnCaseId: row.return_case_id,
    fromStatus: row.from_status,
    toStatus: row.to_status,
    actorId: row.actor_id,
    actorRole: row.actor_role,
    reason: row.reason,
    metadata,
    createdAt: row.created_at,
  };
}

async function recordTransition(
  client: PoolClient,
  returnCaseId: string,
  fromStatus: ReturnCaseStatus | null,
  toStatus: ReturnCaseStatus,
  actorId: string,
  actorRole: string,
  reason?: string,
  metadata?: Record<string, unknown>,
): Promise<void> {
  const transitionId = `rce_${crypto.randomUUID()}`;
  await client.query(
    `INSERT INTO return_case_events
       (id, return_case_id, from_status, to_status, actor_id, actor_role, reason, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      transitionId,
      returnCaseId,
      fromStatus,
      toStatus,
      actorId,
      actorRole,
      reason ?? null,
      JSON.stringify(metadata ?? {}),
    ],
  );
  // Every transition is a move by one party that the other is waiting on: a
  // request opens the seller's 72-hour window, a decision or a remedy is the
  // buyer's next step, a step-in tells the seller the platform now holds the
  // case. Before this the timeline row was the only record, so the other party
  // learned of it only by reopening the order. The event is written in the
  // caller's transaction - a rolled-back transition notifies nobody, and a
  // committed one cannot be lost - and the outbox drain decides who to tell
  // (workers/handlers/outboxDrainHandler.ts, 'return_case.transitioned').
  await appendDomainEvent(client, {
    aggregateType: 'return_case',
    aggregateId: returnCaseId,
    eventType: 'return_case.transitioned',
    actorId,
    idempotencyKey: `return_case_transitioned_${transitionId}`,
    deduplicationKey: `return_case.transitioned:${transitionId}`,
    payload: {
      returnCaseId,
      transitionId,
      fromStatus,
      toStatus,
      actorId,
      actorRole,
      remedy: typeof metadata?.remedy === 'string' ? metadata.remedy : null,
      amountGbp: typeof metadata?.amountGbp === 'number' ? metadata.amountGbp : null,
      // Only the evidence route carries these, and only the evidence branch of the notice
      // policy reads them. Everything else leaves them null and is told the same thing it was
      // told before this existed.
      evidenceAdded: typeof metadata?.evidenceAdded === 'number' ? metadata.evidenceAdded : null,
      evidenceRemoved: typeof metadata?.evidenceRemoved === 'number' ? metadata.evidenceRemoved : null,
    },
  });
}

/**
 * Marks a return case `refund_confirmed` once a linked refund execution has
 * genuinely succeeded (`refund_executions.status = 'succeeded'`). This is the
 * only legitimate way the status is reached — the case must currently be
 * `remedy_accepted`, the state the buyer's acceptance leaves it in while the
 * refund is executed. Any other current state is left untouched so a stale,
 * duplicate or out-of-order execution can never resurrect a resolved case.
 *
 * Call inside the refund-execution transaction. Returns true when the case
 * was advanced.
 */
export async function confirmReturnCaseRefund(
  client: PoolClient,
  returnCaseId: string,
  actorId: string,
  metadata?: Record<string, unknown>,
): Promise<boolean> {
  const result = await client.query<{ status: ReturnCaseStatus }>(
    `SELECT status FROM return_cases WHERE id = $1 LIMIT 1 FOR UPDATE`,
    [returnCaseId],
  );
  const current = result.rows[0]?.status;
  if (current !== 'remedy_accepted') {
    return false;
  }
  await client.query(
    `UPDATE return_cases
     SET status = 'refund_confirmed', resolved_at = NOW(), updated_at = NOW()
     WHERE id = $1`,
    [returnCaseId],
  );
  await recordTransition(
    client,
    returnCaseId,
    'remedy_accepted',
    'refund_confirmed',
    actorId,
    'operator',
    'Refund executed',
    metadata,
  );
  return true;
}

async function fetchEvents(client: PoolClient, returnCaseId: string): Promise<ReturnCaseEventRow[]> {
  // The account is read in the order the acts happened, and that order is the record's meaning:
  // the last row is the case's current position, which is what the account and the surfaces that
  // summarise it both speak from. `id` breaks a tie the same way the row-level reading of the
  // same record does (returnCaseEvidenceAskOpenSql), so "what was the last thing done to this
  // case" cannot have two answers.
  const eventsResult = await client.query<ReturnCaseEventRow>(
    `SELECT id, return_case_id, from_status, to_status, actor_id, actor_role,
            reason, metadata, created_at::text
     FROM return_case_events
     WHERE return_case_id = $1
     ORDER BY created_at ASC, id ASC`,
    [returnCaseId],
  );
  return eventsResult.rows;
}

// ── Route registration ──

export function registerReturnRoutes({
  app,
  db,
  resolveAuthenticatedUserId,
  ensureUserExists,
}: ReturnRouteDependencies) {
  // POST /orders/:orderId/return-request
  // Buyer initiates a return. Creates a return_case with status='requested'.
  app.post('/orders/:orderId/return-request', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const rawIdempotencyKey = request.headers['idempotency-key'];
    const parsedIdempotencyKey = rawIdempotencyKey === undefined
      ? undefined
      : returnCreateIdempotencyKeySchema.safeParse(rawIdempotencyKey);
    if (parsedIdempotencyKey && !parsedIdempotencyKey.success) {
      reply.code(400);
      return {
        ok: false,
        error: 'Idempotency-Key must be a version-4 UUID',
        code: 'INVALID_IDEMPOTENCY_KEY',
      };
    }
    const idempotencyKey = parsedIdempotencyKey?.success
      ? parsedIdempotencyKey.data.toLowerCase()
      : undefined;

    const paramsSchema = z.object({ orderId: z.string().min(4).max(64) });
    const bodySchema = z
      .object({
        /**
         * A code from RETURN_REQUEST_REASONS, not prose. The buyer's own account of
         * what happened belongs in `description`; what lives in this field is the thing
         * a case can be counted, filtered and read back through. Same shape as the
         * withdrawal route below (z.enum + a refine), so the two halves of a return —
         * opening one and ending one — state their reasons the same way.
         */
        reason: z.enum(RETURN_REQUEST_REASONS),
        description: z.string().max(2000).optional(),
        evidenceMediaUrls: z.array(z.string().url()).max(RETURN_CASE_EVIDENCE_LIMIT).default([]),
        /**
         * Optional partial-refund request in GBP major units. Must be positive
         * and no greater than the order's paid total (validated against
         * orders.total_gbp below). Omitted means the buyer requests a full
         * refund.
         */
        requestedAmountGbp: z.number().positive().max(100000).optional(),
      })
      // The catch-all is the one category that says nothing on its own, so it is the
      // one the buyer has to fill in. Mirrors the withdrawal rule that keeps 'other'
      // from becoming a way of filing a case with nothing said about it.
      .refine(
        (value) =>
          value.reason !== 'changed_mind' || (value.description ?? '').trim().length > 0,
        { message: 'description is required when the reason is changed_mind', path: ['description'] },
      );

    const { orderId } = paramsSchema.parse(request.params);
    const payload = bodySchema.parse(request.body ?? {});

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      await ensureUserExists(authUserId);

      // Lock the order row and fetch details needed for basis determination.
      const orderResult = await client.query<{
        buyer_id: string;
        seller_id: string;
        buyer_protection_fee_gbp: number | string;
        total_gbp: number | string;
        status: string;
        delivered_at: string | null;
        created_at: string;
      }>(
        `SELECT buyer_id, seller_id, buyer_protection_fee_gbp, total_gbp, status,
                delivered_at::text, created_at::text
         FROM orders
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [orderId],
      );

      if (!orderResult.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Order not found' };
      }

      const order = orderResult.rows[0];

      if (order.buyer_id !== authUserId) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only the buyer can initiate a return' };
      }

      const description = payload.description?.trim() ?? null;
      const requestedAmountGbp = payload.requestedAmountGbp === undefined
        ? null
        : round2(payload.requestedAmountGbp);

      // The order lock serializes same-order requests. A transaction advisory
      // lock also serializes reuse of one buyer key across different order rows.
      // Key scope is buyer-only so changing the order with the same key is a
      // detectable payload mismatch, not a second independent operation.
      const returnCaseId = idempotencyKey
        ? returnCreateIdempotentCaseId(authUserId, idempotencyKey)
        : null;
      if (returnCaseId) {
        await client.query(
          `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
          [`return_case_create:${authUserId}:${idempotencyKey}`],
        );
        const requestPayloadHash = returnCreateRequestPayloadHash({
          orderId,
          buyerId: authUserId,
          reason: payload.reason,
          description,
          requestedAmountGbp,
          evidenceMediaUrls: payload.evidenceMediaUrls,
        });
        const replay = await client.query<{
          id: string;
          order_id: string;
          buyer_id: string;
          basis: ReturnBasis;
          status: ReturnCaseStatus;
          reason: ReturnRequestReason;
          description: string | null;
          requested_amount_gbp: number | string | null;
          return_window_deadline: string | null;
          updated_at: string;
          request_payload_hash: string | null;
        }>(
          `SELECT rc.id, rc.order_id, rc.buyer_id, rc.basis, rc.status,
                  rc.reason, rc.description, rc.requested_amount_gbp,
                  rc.return_window_deadline::text, rc.updated_at::text,
                  (
                    SELECT event.metadata ->> 'requestPayloadHash'
                    FROM return_case_events event
                    WHERE event.return_case_id = rc.id
                      AND event.from_status IS NULL
                      AND event.to_status = 'requested'
                      AND event.actor_id = rc.buyer_id
                      AND event.actor_role = 'buyer'
                    ORDER BY event.created_at ASC, event.id ASC
                    LIMIT 1
                  ) AS request_payload_hash
           FROM return_cases rc
           WHERE rc.id = $1 AND rc.buyer_id = $2
           LIMIT 1`,
          [returnCaseId, authUserId],
        );
        if (replay.rowCount) {
          const row = replay.rows[0];
          const sameRequest = row.request_payload_hash === requestPayloadHash
            && row.order_id === orderId
            && row.buyer_id === authUserId
            && row.reason === payload.reason
            && (row.description ?? null) === description
            && (row.requested_amount_gbp == null
              ? null
              : round2(Number(row.requested_amount_gbp))) === requestedAmountGbp;
          if (!sameRequest) {
            await client.query('ROLLBACK');
            reply.code(409);
            return {
              ok: false,
              error: 'Idempotency key was already used with a different return request',
              code: 'IDEMPOTENCY_KEY_REUSED',
            };
          }

          await client.query('COMMIT');
          reply.code(200);
          return {
            ok: true,
            returnCaseId: row.id,
            status: row.status,
            basis: row.basis,
            returnWindowDeadline: row.return_window_deadline
              ? new Date(row.return_window_deadline).toISOString()
              : null,
            requestedAmountGbp: row.requested_amount_gbp == null
              ? null
              : Number(row.requested_amount_gbp),
            stepInEligibleAt: computeStepInEligibleAt(row.status, row.updated_at),
            evidenceExpectation: evidenceExpectationForReason(row.reason),
          };
        }
      }

      // A return case occupies its order until it is closed. A confirmed refund
      // is settled money and does not reopen the slot; a case the buyer
      // withdrew does — see returnCaseOccupiesOrderSql.
      const existingResult = await client.query<{ id: string; status: ReturnCaseStatus }>(
        `SELECT id, status
         FROM return_cases
         WHERE order_id = $1 AND ${returnCaseOccupiesOrderSql('return_cases')}
         LIMIT 1`,
        [orderId],
      );

      if (existingResult.rowCount) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'An active return case already exists for this order',
          code: 'RETURN_ALREADY_OPEN',
          returnCaseId: existingResult.rows[0].id,
          status: existingResult.rows[0].status,
        };
      }

      // Eligibility gate: a return is a post-receipt remedy. Check it only after
      // resolving an already-occupying case: a retry may have lost the response
      // after the case committed, and returning that case does not create a new
      // one or expand the policy window. The order row is locked and ownership
      // verified above before this canonical id is returned.
      // The order must be delivered/completed and the request must land inside
      // the return window. The window is 14 days from delivery; when no
      // delivered_at exists, it opens from now.
      const deliveredAt = order.delivered_at ? new Date(order.delivered_at) : new Date();
      const returnWindowDeadline = new Date(
        deliveredAt.getTime() + RETURN_WINDOW_DAYS * 24 * 60 * 60 * 1000,
      );
      const eligibility = evaluateReturnRequestEligibility({
        orderStatus: order.status,
        returnWindowDeadline,
      });
      if (!eligibility.ok) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: eligibility.error,
          code: eligibility.code,
          returnWindowDeadline: returnWindowDeadline.toISOString(),
        };
      }

      // Determine return basis (Gate 8):
      //   protection — buyer protection fee paid
      //   statutory  — default (CMA / DMCC statutory rights)
      //   voluntary  — seller's voluntary return policy (goodwill)
      // The order_seller_rights_snapshot table may not exist yet in all
      // environments, so we derive basis defensively from the order row.
      let basis: ReturnBasis = 'statutory';
      const protectionFee = Number(order.buyer_protection_fee_gbp ?? 0);
      if (protectionFee > 0) {
        basis = 'protection';
      }

      // Partial-refund requests must not exceed the paid order total.
      if (
        requestedAmountGbp !== null &&
        !isRefundAmountWithinPaidTotal(requestedAmountGbp, Number(order.total_gbp))
      ) {
        await client.query('ROLLBACK');
        reply.code(422);
        return {
          ok: false,
          error: `Requested refund amount exceeds the paid order total of ${Number(order.total_gbp).toFixed(2)} GBP`,
          code: 'REFUND_AMOUNT_EXCEEDS_TOTAL',
          orderTotalGbp: Number(order.total_gbp),
        };
      }

      const createdReturnCaseId = returnCaseId ?? `rc_${crypto.randomUUID()}`;

      await client.query(
        `INSERT INTO return_cases
           (id, order_id, buyer_id, seller_id, basis, status,
            reason, description, return_window_deadline,
            requested_amount_gbp)
         VALUES ($1, $2, $3, $4, $5, 'requested',
                 $6, $7, $8, $9)`,
        [
          createdReturnCaseId,
          orderId,
          order.buyer_id,
          order.seller_id,
          basis,
          payload.reason,
          description,
          returnWindowDeadline,
          requestedAmountGbp,
        ],
      );

      // The attachments named with the request get their own rows in the same
      // transaction (return_case_evidence, migration 381), in the order the buyer
      // named them: a case is opened with its evidence, and from this moment each
      // attachment is a thing the record can be pointed at — which is what lets
      // the buyer's first surface already carry a per-attachment removal.
      for (const [ordinal, mediaUrl] of payload.evidenceMediaUrls.entries()) {
        await client.query(
          `INSERT INTO return_case_evidence (id, return_case_id, media_url, ordinal)
           VALUES ($1, $2, $3, $4)`,
          [`rcev_${crypto.randomUUID()}`, createdReturnCaseId, mediaUrl, ordinal],
        );
      }

      await recordTransition(
        client,
        createdReturnCaseId,
        null,
        'requested',
        authUserId,
        'buyer',
        'Return request submitted',
        {
          reason: payload.reason,
          basis,
          requestedAmountGbp,
          ...(idempotencyKey
            ? { requestPayloadHash: returnCreateRequestPayloadHash({
                orderId,
                buyerId: authUserId,
                reason: payload.reason,
                description,
                requestedAmountGbp,
                evidenceMediaUrls: payload.evidenceMediaUrls,
              }) }
            : {}),
        },
      );

      await client.query('COMMIT');

      return {
        ok: true,
        returnCaseId: createdReturnCaseId,
        status: 'requested' as ReturnCaseStatus,
        basis,
        returnWindowDeadline: returnWindowDeadline.toISOString(),
        requestedAmountGbp,
        stepInEligibleAt: computeStepInEligibleAt('requested', new Date().toISOString()),
        /** The same expectation the case carries, returned with the case that now holds it.
         *  A buyer who opened a case short of what its reason asks for is told so by the
         *  record they just created; no client works the number out on its own. */
        evidenceExpectation: evidenceExpectationForReason(payload.reason),
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  // GET /orders/:orderId/return-case
  // Fetches the active return case for an order (if any).
  app.get('/orders/:orderId/return-case', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const paramsSchema = z.object({ orderId: z.string().min(4).max(64) });
    const { orderId } = paramsSchema.parse(request.params);

    const client = await db.connect();
    try {
      const result = await client.query<ReturnCaseRow>(
        // The seller is joined so the counterparty's declared absence travels
        // with the case it applies to. LEFT JOIN: the case is the object of this
        // read, and a seller row that cannot be read must never drop it - it
        // only means the counterparty fact is unresolved.
        `SELECT rc.id, rc.order_id, rc.buyer_id, rc.seller_id, rc.basis, rc.status,
                rc.reason, rc.description, ${returnCaseEvidenceItemsSql('rc')} AS evidence_items,
                rc.return_window_deadline::text, rc.return_carrier, rc.return_tracking_number,
                rc.return_label_url, rc.inspection_notes, rc.inspection_condition,
                rc.proposed_remedy, rc.remedy_amount_gbp, rc.requested_amount_gbp,
                rc.resolution_notes, rc.resolved_at::text,
                rc.appeal_reason, rc.appealed_at::text,
                rc.withdrawn_at::text, rc.withdrawal_reason,
                rc.operator_id, rc.operator_reason,
                rc.created_at::text, rc.updated_at::text,
                u.holiday_mode AS seller_holiday_mode,
                u.holiday_mode_until::text AS seller_holiday_mode_until,
                -- The seller's declared return destination (migration 436):
                -- where a buyer sends an approved return. LEFT JOIN — a seller
                -- without a declared address must never drop the case; the
                -- serializer yields null and the surface says nothing.
                sra.name AS seller_return_address_name,
                sra.street AS seller_return_address_street,
                sra.city AS seller_return_address_city,
                sra.postcode AS seller_return_address_postcode
         FROM return_cases rc
         LEFT JOIN users u ON u.id = rc.seller_id
         LEFT JOIN seller_return_addresses sra ON sra.user_id = rc.seller_id
         WHERE rc.order_id = $1
         -- An order can hold more than one case: a request the buyer withdrew
         -- frees the slot for another one (returnCaseOccupiesOrderSql). The case
         -- that still has consequences comes first; when every case on the order
         -- is settled, the most recent one is the history worth showing. Without
         -- this, a page that reached an older case through the order would
         -- silently display a different one.
         ORDER BY ${returnCaseOpenSql('rc')} DESC NULLS LAST, rc.created_at DESC
         LIMIT 1`,
        [orderId],
      );

      if (!result.rowCount) {
        reply.code(404);
        return { ok: false, error: 'No return case found for this order' };
      }

      const returnCase = result.rows[0];

      // Authorization: buyer or seller of the order, or operator.
      const auth = authUserOf(request);
      const isParticipant =
        returnCase.buyer_id === authUserId || returnCase.seller_id === authUserId;
      const isOperator = operatorRole(auth?.role);
      if (!isParticipant && !isOperator) {
        reply.code(403);
        return { ok: false, error: 'Forbidden' };
      }

      const events = await fetchEvents(client, returnCase.id);

      return {
        ok: true,
        returnCase: serializeReturnCase(returnCase),
        events: events.map(serializeEvent),
      };
    } finally {
      client.release();
    }
  });

  // POST /return-cases/:returnCaseId/evidence
  // The route that adds to what a case holds as evidence. An append names at least one
  // attachment - the assertion the previous schema made for every caller and mode, which
  // is now the assertion it makes for the one act this route performs.
  //
  // The other half of changing evidence is its own route below, addressed to an
  // attachment rather than to a list. Restating a whole list to take one entry out was
  // the workaround a record with no per-attachment identity forced, and it was only half
  // honest: match-by-value on an address the buyer attached twice removed whichever row
  // the scan reached first, not the one the reader pointed at. The reference never had
  // that problem. eBay's photo cell for a return has an identity of its own -
  // `aftersales.rtn.wiremodel.ReturnPhotoCellComponent` `getUniqueId(): java.lang.String`
  // and `getComparisonIdentifier(): java.lang.Object` (verified against the shipped
  // base.apk, ev_3d3944807063a7e4e48c032715b82a062f840f83c56b11632f09564185fa6a76) -
  // and the state behind that cell carries a removal in flight beside the add control it
  // holds: fields `_removeLoadingState` and
  // `action: com.ebay.mobile.experience.data.type.base.Action`, methods
  // `updateRemoveLoadingState(boolean)` and `updatePhoto(Photo, String)`
  // (aftersales.common.ui.compose.photo.PhotoCellUxState,
  // ev_33746e008c6dc907fc880fc59edc038eac5c7281013418bbaa8ddfb6417ac4e5). Evidence
  // there is a set of things the buyer can still change, not a list of addresses that
  // only ever grows. The record says the same thing here now — see
  // 381_return_case_evidence_identity.sql and the DELETE route that follows.
  app.post('/return-cases/:returnCaseId/evidence', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const paramsSchema = z.object({ returnCaseId: z.string().min(4).max(64) });
    const bodySchema = z.object({
      evidenceMediaUrls: z.array(z.string().url())
        .min(1, 'An append must name at least one attachment')
        .max(RETURN_CASE_EVIDENCE_LIMIT),
    });

    const { returnCaseId } = paramsSchema.parse(request.params);
    const payload = bodySchema.parse(request.body ?? {});

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const result = await client.query<ReturnCaseRow>(
        `SELECT id, order_id, buyer_id, seller_id, basis, status,
                  reason, description, ${returnCaseEvidenceItemsSql('return_cases')} AS evidence_items,
                  return_window_deadline::text, return_carrier, return_tracking_number,
                  return_label_url, inspection_notes, inspection_condition,
                  proposed_remedy, remedy_amount_gbp, requested_amount_gbp,
                  resolution_notes, resolved_at::text,
                  appeal_reason, appealed_at::text,
                  withdrawn_at::text, withdrawal_reason,
                  operator_id, operator_reason,
                  created_at::text, updated_at::text
         FROM return_cases
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [returnCaseId],
      );

      if (!result.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Return case not found' };
      }

      const returnCase = result.rows[0];

      if (returnCase.buyer_id !== authUserId) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only the buyer can upload evidence' };
      }

      // Evidence belongs to a case whose facts are still the buyer's to change - the same two
      // states whether the buyer is adding to the list or taking something back off it, and the
      // same two states a seller can ask for more of it in.
      if (!RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES.has(returnCase.status)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Cannot change evidence from status '${returnCase.status}'`,
        };
      }

      const previousStatus = returnCase.status;
      const held = Array.isArray(returnCase.evidence_items) ? returnCase.evidence_items : [];

      // The ceiling is on the record. Checked against the attachments the case will hold
      // rather than the ones in this request, because that is the number every client of
      // this route already behaves as if it were true (RETURN_CASE_EVIDENCE_LIMIT above).
      if (held.length + payload.evidenceMediaUrls.length > RETURN_CASE_EVIDENCE_LIMIT) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `A return case holds at most ${RETURN_CASE_EVIDENCE_LIMIT} attachments, and this one holds ${held.length}`,
        };
      }

      // Ordinals continue from the highest position the case holds, not from its count,
      // so an attachment taken back off leaves its neighbours exactly where the reader
      // left them rather than sliding the remaining tiles under their fingers.
      const ordinalResult = await client.query<{ max_ordinal: number }>(
        `SELECT COALESCE(MAX(ordinal), -1)::int AS max_ordinal
         FROM return_case_evidence
         WHERE return_case_id = $1`,
        [returnCase.id],
      );
      let ordinal = (ordinalResult.rows[0]?.max_ordinal ?? -1) + 1;
      for (const mediaUrl of payload.evidenceMediaUrls) {
        await client.query(
          `INSERT INTO return_case_evidence (id, return_case_id, media_url, ordinal)
           VALUES ($1, $2, $3, $4)`,
          [`rcev_${crypto.randomUUID()}`, returnCase.id, mediaUrl, ordinal++],
        );
      }

      // Every named attachment became a row, so this route's act always added.
      const added = payload.evidenceMediaUrls.length;

      // Evidence arriving is what moves a request into evidence review - the one move on
      // the state table this route makes - and the record states plainly how short the
      // case still is beside it (evidenceExpectationForReason, in the response below).
      const nextStatus: ReturnCaseStatus = 'evidence_review';

      await client.query(
        `UPDATE return_cases
         SET status = $2,
             updated_at = NOW()
         WHERE id = $1`,
        [returnCase.id, nextStatus],
      );

      // Every accepted append is recorded, with the counts the case's account and the
      // notice policy both read (evidenceAdded / evidenceRemoved are the keys
      // outboxDrainHandler resolves a notice from). What the seller is being asked to
      // decide on is the evidence, not the state code, and an append always changed the
      // record — a request that named nothing cannot reach here.
      await recordTransition(
        client,
        returnCaseId,
        previousStatus,
        nextStatus,
        authUserId,
        'buyer',
        'Additional evidence uploaded',
        {
          addedCount: added,
          removedCount: 0,
          heldCount: held.length + added,
          evidenceAdded: added,
          evidenceRemoved: 0,
        },
      );

      // Read the record back inside the same lock it was just written under: the
      // response carries the attachments the case now holds with the ids their rows
      // carry, so a surface redraws exactly what it changed — including the removal
      // control each new attachment now has — and re-derives nothing.
      const after = await client.query<{ evidence_items: ReturnCaseEvidenceItemRow[] }>(
        `SELECT ${returnCaseEvidenceItemsSql('return_cases')} AS evidence_items
         FROM return_cases
         WHERE id = $1`,
        [returnCase.id],
      );

      await client.query('COMMIT');

      return {
        ok: true,
        returnCaseId,
        status: nextStatus,
        evidence: serializeEvidenceItems(after.rows[0]?.evidence_items),
        // The same expectation the case read and the creation response carry. This is the
        // response a client gets right after adding an attachment, so it is the one place a
        // surface can learn whether the case is still short of what its reason asks for -
        // without any client working the arithmetic out for itself, which is what this app's
        // own evidence map used to do, wrongly.
        evidenceExpectation: evidenceExpectationForReason(returnCase.reason),
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  // DELETE /return-cases/:returnCaseId/evidence/:evidenceId
  // The buyer takes one named attachment back off the case's record.
  //
  // The id in the path is the point of this route and of 381_return_case_evidence_identity.sql:
  // the reader pointed at a tile, and the record can now act on the thing that tile shows.
  // The workaround this retires restated the whole list minus the first address match
  // (withoutReturnCaseEvidenceAttachment) - on a case holding the same photograph twice, that
  // took off whichever row the scan reached first, not the one the buyer meant. eBay models
  // this verb on the cell: ReturnPhotoCellComponent.getUniqueId() (ev_3d3944807063a7e4e48c032715b82a062f840f83c56b11632f09564185fa6a76),
  // PhotoCellUxState.updateRemoveLoadingState(boolean) (ev_33746e008c6dc907fc880fc59edc038eac5c7281013418bbaa8ddfb6417ac4e5).
  //
  // The case does not move. A removed attachment is not a step backwards on the state
  // table - the seller has already been asked, and the record states plainly how short the
  // case now is (evidenceExpectationForReason, in the response). The window a seller is
  // held to is measured from when the case became stalled, so taking something back off
  // does not restart it: the buyer cannot delay their own step-in date with it, and the
  // seller gets no new material to buy time with. `updated_at` stays where it is for
  // exactly that reason - the one deliberate difference from the append route above, which
  // gives the seller a fresh window because new evidence is a fresh thing to decide on.
  //
  // What did change is recorded with the same counts the append route writes, because the
  // case's account is where both parties read what happened to a case: the buyer who took
  // an attachment back is named as the one who did, and the seller deciding the case is
  // told what is no longer in front of them. The position the removed attachment held is
  // left empty rather than closed up, so the tiles that stay stay put.
  app.delete('/return-cases/:returnCaseId/evidence/:evidenceId', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const paramsSchema = z.object({
      returnCaseId: z.string().min(4).max(64),
      evidenceId: z.string().min(4).max(80),
    });
    const { returnCaseId, evidenceId } = paramsSchema.parse(request.params);

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const result = await client.query<ReturnCaseRow>(
        `SELECT id, order_id, buyer_id, seller_id, basis, status,
                  reason, description, ${returnCaseEvidenceItemsSql('return_cases')} AS evidence_items,
                  return_window_deadline::text, return_carrier, return_tracking_number,
                  return_label_url, inspection_notes, inspection_condition,
                  proposed_remedy, remedy_amount_gbp, requested_amount_gbp,
                  resolution_notes, resolved_at::text,
                  appeal_reason, appealed_at::text,
                  withdrawn_at::text, withdrawal_reason,
                  operator_id, operator_reason,
                  created_at::text, updated_at::text
         FROM return_cases
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [returnCaseId],
      );

      if (!result.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Return case not found' };
      }

      const returnCase = result.rows[0];

      if (returnCase.buyer_id !== authUserId) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only the buyer can change evidence on this case' };
      }

      // The same window the append and the ask share: a case whose facts are settled has
      // nothing left for anyone to take back off it.
      if (!RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES.has(returnCase.status)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Cannot change evidence from status '${returnCase.status}'`,
        };
      }

      const previousStatus = returnCase.status;
      const held = Array.isArray(returnCase.evidence_items) ? returnCase.evidence_items : [];

      // id AND return_case_id: an attachment belonging to another case is that other
      // case's business, and this answer says nothing about it.
      const removed = await client.query(
        `DELETE FROM return_case_evidence
         WHERE id = $1 AND return_case_id = $2`,
        [evidenceId, returnCase.id],
      );

      if (!removed.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'No attachment with that id is on this case' };
      }

      await recordTransition(
        client,
        returnCaseId,
        previousStatus,
        previousStatus,
        authUserId,
        'buyer',
        'Evidence removed from the case',
        {
          addedCount: 0,
          removedCount: 1,
          heldCount: Math.max(0, held.length - 1),
          evidenceAdded: 0,
          evidenceRemoved: 1,
        },
      );

      const after = await client.query<{ evidence_items: ReturnCaseEvidenceItemRow[] }>(
        `SELECT ${returnCaseEvidenceItemsSql('return_cases')} AS evidence_items
         FROM return_cases
         WHERE id = $1`,
        [returnCase.id],
      );

      await client.query('COMMIT');

      return {
        ok: true,
        returnCaseId,
        status: previousStatus,
        evidence: serializeEvidenceItems(after.rows[0]?.evidence_items),
        // Stated after the removal rather than before it: the reader who just took an
        // attachment off a case is exactly the one entitled to be told what that leaves
        // the case short of.
        evidenceExpectation: evidenceExpectationForReason(returnCase.reason),
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  // POST /return-cases/:returnCaseId/evidence-request
  // The seller asks for more evidence on a case they are being asked to decide.
  //
  // The state this lands on is one the state table already names: 'evidence_review' is a return
  // waiting on evidence. Until now the only thing that could reach it was the buyer uploading,
  // so the state described a request this application could not make. A case short of what its
  // reason asks for already says so to both parties - evidenceExpectation on every read,
  // describeReturnCaseEvidenceShortfall on both surfaces - and a stated shortfall with no verb
  // beside it is the same defect as a control that only produces a refusal, pointed the other
  // way: the seller is told the case is thin and is offered Approve or Decline, which are the
  // two answers that do not need the evidence.
  //
  // The reference treats a return as a record both parties can put a stated request on, in the
  // case itself. eBay's return surface carries a comment as first-class content -
  // `aftersales.rtn.wiremodel.ReturnCommentModule` fields `commentContent:
  // com.ebay.mobile.experience.data.type.field.Group`, `commentSubHeadingMap:
  // java.util.Map<java.lang.String, com.ebay.mobile.experience.data.type.base.TextualDisplay>`
  // and method `getAdditionalCommentsSubHeadingMap(): java.util.Map<java.lang.String,
  // java.util.List<SummaryDisplay>>` - a form whose headings name what each comment is for
  // (verified against the shipped base.apk, ev_31cf4d837968d8789082e5348c597d8f0913e7563c6f92e56f3eaa3790ae8d24),
  // and `aftersales.rtn.wiremodel.MessageSummaryModule` fields `comments: SummaryDisplay` and
  // `document: SummaryCardDisplay` put that exchange beside the case's own document instead of
  // in a separate inbox (ev_86771c4e93dfcad7cdeae2ddf019ac52fcbe9c0eb0994dac2c34b3bcd39a6bb5).
  // Both read from the same artifact through REA; recorded in
  // .flagship/w189/rea-return-comment-and-message.txt.
  //
  // The note is required. An ask that does not say what is wanted leaves the buyer guessing at
  // what would answer it, and the buyer is the only party who can. It is stored in the
  // transition's `reason`, which is where every other stated act on this record keeps the words
  // a person typed - a decline, an inspection note, an appeal - so the case's own account quotes
  // it back as the seller's. The 500-character bound is shorter than a decision's on purpose:
  // this is a request, not a ruling.
  app.post('/return-cases/:returnCaseId/evidence-request', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const paramsSchema = z.object({ returnCaseId: z.string().min(4).max(64) });
    const bodySchema = z.object({ note: z.string().trim().min(1).max(500) });

    const { returnCaseId } = paramsSchema.parse(request.params);
    const payload = bodySchema.parse(request.body ?? {});

    const auth = authUserOf(request);
    const isOperator = operatorRole(auth?.role);

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const result = await client.query<ReturnCaseRow>(
        `SELECT id, order_id, buyer_id, seller_id, basis, status,
                  reason, description, ${returnCaseEvidenceItemsSql('return_cases')} AS evidence_items,
                  return_window_deadline::text, return_carrier, return_tracking_number,
                  return_label_url, inspection_notes, inspection_condition,
                  proposed_remedy, remedy_amount_gbp, requested_amount_gbp,
                  resolution_notes, resolved_at::text,
                  appeal_reason, appealed_at::text,
                  withdrawn_at::text, withdrawal_reason,
                  operator_id, operator_reason,
                  created_at::text, updated_at::text
         FROM return_cases
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [returnCaseId],
      );

      if (!result.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Return case not found' };
      }

      const returnCase = result.rows[0];

      // The party who is short of evidence is the one who can say what would answer it. The
      // buyer is not offered a request for their own evidence - they either have it or they do
      // not - and the buyer's own route for changing that list is the one above.
      if (returnCase.seller_id !== authUserId && !isOperator) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only the seller or an operator can ask for more evidence' };
      }

      const previousStatus = returnCase.status;
      if (!RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES.has(previousStatus)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Cannot ask for more evidence from status '${previousStatus}'`,
        };
      }

      // A request at 'requested' moves the case onto the state that already describes it - a
      // return waiting on evidence. A request at 'evidence_review' leaves the case where it is
      // and records the ask, which is the same kind of same-state record this file already
      // writes for a corrected tracking number and for evidence taken back off a case: the
      // state is not the news, the request is.
      const nextStatus: ReturnCaseStatus =
        previousStatus === 'requested' ? 'evidence_review' : previousStatus;

      if (nextStatus !== previousStatus && !validateTransition(previousStatus, nextStatus)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Cannot transition from '${previousStatus}' to '${nextStatus}'`,
        };
      }

      await client.query(
        `UPDATE return_cases
         SET status = $2,
             updated_at = NOW()
         WHERE id = $1`,
        [returnCaseId, nextStatus],
      );

      await recordTransition(
        client,
        returnCaseId,
        previousStatus,
        nextStatus,
        authUserId,
        isOperator ? 'operator' : 'seller',
        // The seller's own words, in the column that holds what a person said, so the account
        // of this case quotes them as theirs the way it quotes a declined return or an
        // inspection note.
        payload.note,
        { evidenceRequested: true },
      );

      await client.query('COMMIT');

      return {
        ok: true,
        returnCaseId,
        status: nextStatus,
        evidenceRequested: true,
        // Stated again with the ask, for the same reason the evidence route states it: this is
        // the response a surface re-reads right after the act, and the buyer's own shortfall
        // line is what tells them whether what they already sent would have been enough.
        evidenceExpectation: evidenceExpectationForReason(returnCase.reason),
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  // POST /return-cases/:returnCaseId/step-in
  // Buyer asks the platform to step in when the seller has not responded
  // within SELLER_RESPONSE_WINDOW_HOURS of the request. Transitions the case
  // to 'appealed' (the platform-review state) and stamps appealed_at.
  app.post('/return-cases/:returnCaseId/step-in', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const paramsSchema = z.object({ returnCaseId: z.string().min(4).max(64) });
    const bodySchema = z.object({
      reason: z.string().min(1).max(1000).optional(),
    });

    const { returnCaseId } = paramsSchema.parse(request.params);
    const payload = bodySchema.parse(request.body ?? {});

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const result = await client.query<ReturnCaseRow>(
        `SELECT id, order_id, buyer_id, seller_id, basis, status,
                  reason, description, ${returnCaseEvidenceItemsSql('return_cases')} AS evidence_items,
                  return_window_deadline::text, return_carrier, return_tracking_number,
                  return_label_url, inspection_notes, inspection_condition,
                  proposed_remedy, remedy_amount_gbp, requested_amount_gbp,
                  resolution_notes, resolved_at::text,
                  appeal_reason, appealed_at::text,
                  withdrawn_at::text, withdrawal_reason,
                  operator_id, operator_reason,
                  created_at::text, updated_at::text
         FROM return_cases
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [returnCaseId],
      );

      if (!result.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Return case not found' };
      }

      const returnCase = result.rows[0];

      if (returnCase.buyer_id !== authUserId) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only the buyer can ask the platform to step in' };
      }

      const eligibility = computeStepInEligibility({
        status: returnCase.status,
        referenceAt: returnCase.updated_at,
      });

      if (eligibility.eligibleAt === null) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Step-in is not available from status '${returnCase.status}'`,
          code: 'STEP_IN_NOT_AVAILABLE',
        };
      }

      if (!eligibility.eligible) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `The seller response window has not elapsed yet. Step-in is available from ${eligibility.eligibleAt}`,
          code: 'STEP_IN_NOT_YET_ELIGIBLE',
          stepInEligibleAt: eligibility.eligibleAt,
        };
      }

      const previousStatus = returnCase.status;
      const targetStatus: ReturnCaseStatus = 'appealed';

      if (!validateTransition(previousStatus, targetStatus)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Cannot transition from '${previousStatus}' to '${targetStatus}'`,
        };
      }

      const appealReason =
        payload.reason ??
        `Seller did not respond within the ${SELLER_RESPONSE_WINDOW_HOURS}-hour response window`;

      await client.query(
        `UPDATE return_cases
         SET status = $2,
             appeal_reason = $3,
             appealed_at = NOW(),
             updated_at = NOW()
         WHERE id = $1`,
        [returnCaseId, targetStatus, appealReason],
      );

      await recordTransition(
        client,
        returnCaseId,
        previousStatus,
        targetStatus,
        authUserId,
        'buyer',
        appealReason,
        {
          trigger: 'seller_no_response',
          responseWindowHours: SELLER_RESPONSE_WINDOW_HOURS,
        },
      );

      await client.query('COMMIT');

      return {
        ok: true,
        returnCaseId,
        status: targetStatus,
        appealedAt: new Date().toISOString(),
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  // POST /return-cases/:returnCaseId/decision
  // Seller or operator approves/rejects the return.
  app.post('/return-cases/:returnCaseId/decision', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const paramsSchema = z.object({ returnCaseId: z.string().min(4).max(64) });
    const bodySchema = z.object({
      decision: z.enum(['approved', 'rejected']),
      reason: z.string().min(1).max(1000),
    });

    const { returnCaseId } = paramsSchema.parse(request.params);
    const payload = bodySchema.parse(request.body ?? {});

    const auth = authUserOf(request);
    const isOperator = operatorRole(auth?.role);

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const result = await client.query<ReturnCaseRow>(
        `SELECT id, order_id, buyer_id, seller_id, basis, status,
                  reason, description, ${returnCaseEvidenceItemsSql('return_cases')} AS evidence_items,
                  return_window_deadline::text, return_carrier, return_tracking_number,
                  return_label_url, inspection_notes, inspection_condition,
                  proposed_remedy, remedy_amount_gbp, requested_amount_gbp,
                  resolution_notes, resolved_at::text,
                  appeal_reason, appealed_at::text,
                  withdrawn_at::text, withdrawal_reason,
                  operator_id, operator_reason,
                  created_at::text, updated_at::text
         FROM return_cases
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [returnCaseId],
      );

      if (!result.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Return case not found' };
      }

      const returnCase = result.rows[0];

      // Authorization: seller of the order, or operator.
      if (returnCase.seller_id !== authUserId && !isOperator) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only the seller or an operator can make a decision' };
      }

      const previousStatus = returnCase.status;
      const targetStatus: ReturnCaseStatus =
        payload.decision === 'approved' ? 'approved' : 'rejected';

      if (!validateTransition(previousStatus, targetStatus)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Cannot transition from '${previousStatus}' to '${targetStatus}'`,
        };
      }

      const actorRole = isOperator ? 'operator' : 'seller';

      await client.query(
        `UPDATE return_cases
         SET status = $2,
             resolution_notes = COALESCE(resolution_notes, $3),
             updated_at = NOW()
         WHERE id = $1`,
        [returnCaseId, targetStatus, payload.reason],
      );

      await recordTransition(
        client,
        returnCaseId,
        previousStatus,
        targetStatus,
        authUserId,
        actorRole,
        payload.reason,
        { decision: payload.decision },
      );

      await client.query('COMMIT');

      return {
        ok: true,
        returnCaseId,
        status: targetStatus,
        decision: payload.decision,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  // POST /return-cases/:returnCaseId/reverse-shipment
  // Seller or platform provides return tracking details; the buyer may also
  // record their own dispatch — they are the party physically shipping, and
  // a seller who approves then goes silent must not dead-end the case.
  app.post('/return-cases/:returnCaseId/reverse-shipment', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const paramsSchema = z.object({ returnCaseId: z.string().min(4).max(64) });
    const bodySchema = z.object({
      carrier: z.string().min(1).max(100),
      trackingNumber: z.string().min(1).max(200),
      labelUrl: z.string().url().optional(),
    });

    const { returnCaseId } = paramsSchema.parse(request.params);
    const payload = bodySchema.parse(request.body ?? {});

    const auth = authUserOf(request);
    const isOperator = operatorRole(auth?.role);

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const result = await client.query<ReturnCaseRow>(
        `SELECT id, order_id, buyer_id, seller_id, basis, status,
                  reason, description, ${returnCaseEvidenceItemsSql('return_cases')} AS evidence_items,
                  return_window_deadline::text, return_carrier, return_tracking_number,
                  return_label_url, inspection_notes, inspection_condition,
                  proposed_remedy, remedy_amount_gbp, requested_amount_gbp,
                  resolution_notes, resolved_at::text,
                  appeal_reason, appealed_at::text,
                  withdrawn_at::text, withdrawal_reason,
                  operator_id, operator_reason,
                  created_at::text, updated_at::text
         FROM return_cases
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [returnCaseId],
      );

      if (!result.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Return case not found' };
      }

      const returnCase = result.rows[0];

      if (
        returnCase.seller_id !== authUserId &&
        returnCase.buyer_id !== authUserId &&
        !isOperator
      ) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only a case participant or an operator can provide reverse shipment details' };
      }

      const previousStatus = returnCase.status;
      const targetStatus: ReturnCaseStatus = 'reverse_shipped';
      // The same three fields are asked for whether or not this case has posted its
      // parcel back, and those are different acts. decideReverseShipment says which
      // one this call is; the state table still decides the one that is a move.
      const decision = decideReverseShipment(
        {
          status: previousStatus,
          returnCarrier: returnCase.return_carrier,
          returnTrackingNumber: returnCase.return_tracking_number,
          returnLabelUrl: returnCase.return_label_url,
        },
        {
          carrier: payload.carrier,
          trackingNumber: payload.trackingNumber,
          labelUrl: payload.labelUrl ?? null,
        },
      );

      if (decision === 'unchanged') {
        // The record already says this. Nothing is written - no UPDATE, so the case
        // does not move through a queue ordered by updated_at, and no timeline
        // event claiming a shipment changed. The caller is told the case is as it
        // already was, which is the truth of the call.
        await client.query('ROLLBACK');
        return {
          ok: true,
          decision,
          returnCaseId,
          status: previousStatus,
          returnCarrier: returnCase.return_carrier ?? payload.carrier,
          returnTrackingNumber: returnCase.return_tracking_number ?? payload.trackingNumber,
        };
      }

      if (decision === 'refuse' || (decision === 'record' && !validateTransition(previousStatus, targetStatus))) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: decision === 'refuse'
            ? returnCase.return_tracking_number
              ? 'The parcel on this return is already accounted for. Its tracking is not open to change.'
              : `Cannot transition from '${previousStatus}' to '${targetStatus}'`
            : `Cannot transition from '${previousStatus}' to '${targetStatus}'`,
        };
      }

      const actorRole = isOperator
        ? 'operator'
        : returnCase.buyer_id === authUserId
          ? 'buyer'
          : 'seller';

      await client.query(
        `UPDATE return_cases
         SET status = $2,
             return_carrier = $3,
             return_tracking_number = $4,
             return_label_url = $5,
             updated_at = NOW()
         WHERE id = $1`,
        [
          returnCaseId,
          targetStatus,
          payload.carrier,
          payload.trackingNumber,
          payload.labelUrl ?? null,
        ],
      );

      // A correction leaves the status where it is - the UPDATE writes the value it
      // already holds - and says what it replaced, so the timeline row can be read
      // as the account of a change rather than as a duplicate dispatch.
      await recordTransition(
        client,
        returnCaseId,
        previousStatus,
        targetStatus,
        authUserId,
        actorRole,
        decision === 'correct' ? 'Reverse shipment details corrected' : 'Reverse shipment dispatched',
        decision === 'correct'
          ? {
            carrier: payload.carrier,
            trackingNumber: payload.trackingNumber,
            replacedCarrier: returnCase.return_carrier,
            replacedTrackingNumber: returnCase.return_tracking_number,
          }
          : { carrier: payload.carrier, trackingNumber: payload.trackingNumber },
      );

      await client.query('COMMIT');

      return {
        ok: true,
        decision,
        returnCaseId,
        status: targetStatus,
        returnCarrier: payload.carrier,
        returnTrackingNumber: payload.trackingNumber,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  // POST /return-cases/:returnCaseId/receipt
  // Seller confirms receipt of returned item.
  app.post('/return-cases/:returnCaseId/receipt', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const paramsSchema = z.object({ returnCaseId: z.string().min(4).max(64) });
    const { returnCaseId } = paramsSchema.parse(request.params);

    const auth = authUserOf(request);
    const isOperator = operatorRole(auth?.role);

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const result = await client.query<ReturnCaseRow>(
        `SELECT id, order_id, buyer_id, seller_id, basis, status,
                  reason, description, ${returnCaseEvidenceItemsSql('return_cases')} AS evidence_items,
                  return_window_deadline::text, return_carrier, return_tracking_number,
                  return_label_url, inspection_notes, inspection_condition,
                  proposed_remedy, remedy_amount_gbp, requested_amount_gbp,
                  resolution_notes, resolved_at::text,
                  appeal_reason, appealed_at::text,
                  withdrawn_at::text, withdrawal_reason,
                  operator_id, operator_reason,
                  created_at::text, updated_at::text
         FROM return_cases
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [returnCaseId],
      );

      if (!result.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Return case not found' };
      }

      const returnCase = result.rows[0];

      if (returnCase.seller_id !== authUserId && !isOperator) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only the seller or an operator can confirm receipt' };
      }

      const previousStatus = returnCase.status;
      const targetStatus: ReturnCaseStatus = 'received';

      if (!validateTransition(previousStatus, targetStatus)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Cannot transition from '${previousStatus}' to '${targetStatus}'`,
        };
      }

      const actorRole = isOperator ? 'operator' : 'seller';

      await client.query(
        `UPDATE return_cases
         SET status = $2, updated_at = NOW()
         WHERE id = $1`,
        [returnCaseId, targetStatus],
      );

      await recordTransition(
        client,
        returnCaseId,
        previousStatus,
        targetStatus,
        authUserId,
        actorRole,
        'Returned item received',
      );

      await client.query('COMMIT');

      return { ok: true, returnCaseId, status: targetStatus };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  // POST /return-cases/:returnCaseId/inspection
  // Seller records inspection results.
  app.post('/return-cases/:returnCaseId/inspection', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const paramsSchema = z.object({ returnCaseId: z.string().min(4).max(64) });
    const bodySchema = z.object({
      notes: z.string().min(1).max(2000),
      condition: z.string().min(1).max(100),
    });

    const { returnCaseId } = paramsSchema.parse(request.params);
    const payload = bodySchema.parse(request.body ?? {});

    const auth = authUserOf(request);
    const isOperator = operatorRole(auth?.role);

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const result = await client.query<ReturnCaseRow>(
        `SELECT id, order_id, buyer_id, seller_id, basis, status,
                  reason, description, ${returnCaseEvidenceItemsSql('return_cases')} AS evidence_items,
                  return_window_deadline::text, return_carrier, return_tracking_number,
                  return_label_url, inspection_notes, inspection_condition,
                  proposed_remedy, remedy_amount_gbp, requested_amount_gbp,
                  resolution_notes, resolved_at::text,
                  appeal_reason, appealed_at::text,
                  withdrawn_at::text, withdrawal_reason,
                  operator_id, operator_reason,
                  created_at::text, updated_at::text
         FROM return_cases
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [returnCaseId],
      );

      if (!result.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Return case not found' };
      }

      const returnCase = result.rows[0];

      if (returnCase.seller_id !== authUserId && !isOperator) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only the seller or an operator can record inspection results' };
      }

      const previousStatus = returnCase.status;
      const targetStatus: ReturnCaseStatus = 'inspected';

      if (!validateTransition(previousStatus, targetStatus)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Cannot transition from '${previousStatus}' to '${targetStatus}'`,
        };
      }

      const actorRole = isOperator ? 'operator' : 'seller';

      await client.query(
        `UPDATE return_cases
         SET status = $2,
             inspection_notes = $3,
             inspection_condition = $4,
             updated_at = NOW()
         WHERE id = $1`,
        [returnCaseId, targetStatus, payload.notes, payload.condition],
      );

      await recordTransition(
        client,
        returnCaseId,
        previousStatus,
        targetStatus,
        authUserId,
        actorRole,
        'Item inspected',
        { condition: payload.condition },
      );

      await client.query('COMMIT');

      return {
        ok: true,
        returnCaseId,
        status: targetStatus,
        inspectionNotes: payload.notes,
        inspectionCondition: payload.condition,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  // POST /return-cases/:returnCaseId/remedy
  // Seller or platform proposes a remedy.
  app.post('/return-cases/:returnCaseId/remedy', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const paramsSchema = z.object({ returnCaseId: z.string().min(4).max(64) });
    const bodySchema = z.object({
      remedy: z.enum(['full_refund', 'partial_refund', 'replacement', 'repair', 'reject']),
      amountGbp: z.number().nonnegative().optional(),
      notes: z.string().max(2000).optional(),
    });

    const { returnCaseId } = paramsSchema.parse(request.params);
    const payload = bodySchema.parse(request.body ?? {});

    const auth = authUserOf(request);
    const isOperator = operatorRole(auth?.role);

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const result = await client.query<ReturnCaseRow>(
        `SELECT id, order_id, buyer_id, seller_id, basis, status,
                  reason, description, ${returnCaseEvidenceItemsSql('return_cases')} AS evidence_items,
                  return_window_deadline::text, return_carrier, return_tracking_number,
                  return_label_url, inspection_notes, inspection_condition,
                  proposed_remedy, remedy_amount_gbp, requested_amount_gbp,
                  resolution_notes, resolved_at::text,
                  appeal_reason, appealed_at::text,
                  withdrawn_at::text, withdrawal_reason,
                  operator_id, operator_reason,
                  created_at::text, updated_at::text
         FROM return_cases
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [returnCaseId],
      );

      if (!result.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Return case not found' };
      }

      const returnCase = result.rows[0];

      if (returnCase.seller_id !== authUserId && !isOperator) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only the seller or an operator can propose a remedy' };
      }

      const previousStatus = returnCase.status;
      const targetStatus: ReturnCaseStatus = 'remedy_proposed';

      if (!validateTransition(previousStatus, targetStatus)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Cannot transition from '${previousStatus}' to '${targetStatus}'`,
        };
      }

      // Remedy amounts are bounded by the paid order total, and only a
      // partial refund carries an explicit amount at all — see
      // resolveRemedyAmountGbp for the contract.
      const orderResult = await client.query<{ total_gbp: number | string }>(
        `SELECT total_gbp FROM orders WHERE id = $1 LIMIT 1`,
        [returnCase.order_id],
      );
      const orderTotalGbp = Number(orderResult.rows[0]?.total_gbp ?? 0);

      const amountResolution = resolveRemedyAmountGbp({
        remedy: payload.remedy,
        amountGbp: payload.amountGbp,
        orderTotalGbp,
      });
      if (!amountResolution.ok) {
        await client.query('ROLLBACK');
        reply.code(422);
        return {
          ok: false,
          error: amountResolution.error,
          code: amountResolution.code,
          orderTotalGbp,
        };
      }

      const remedyAmountGbp = amountResolution.remedyAmountGbp;

      const actorRole = isOperator ? 'operator' : 'seller';

      await client.query(
        `UPDATE return_cases
         SET status = $2,
             proposed_remedy = $3,
             remedy_amount_gbp = $4,
             resolution_notes = COALESCE(resolution_notes, $5),
             updated_at = NOW()
         WHERE id = $1`,
        [
          returnCaseId,
          targetStatus,
          payload.remedy,
          remedyAmountGbp,
          payload.notes ?? null,
        ],
      );

      await recordTransition(
        client,
        returnCaseId,
        previousStatus,
        targetStatus,
        authUserId,
        actorRole,
        payload.notes ?? 'Remedy proposed',
        { remedy: payload.remedy, amountGbp: remedyAmountGbp },
      );

      await client.query('COMMIT');

      return {
        ok: true,
        returnCaseId,
        status: targetStatus,
        proposedRemedy: payload.remedy,
        remedyAmountGbp,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  // POST /return-cases/:returnCaseId/remedy/accept
  // Buyer accepts the proposed remedy.
  app.post('/return-cases/:returnCaseId/remedy/accept', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const paramsSchema = z.object({ returnCaseId: z.string().min(4).max(64) });
    const { returnCaseId } = paramsSchema.parse(request.params);

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const result = await client.query<ReturnCaseRow>(
        `SELECT id, order_id, buyer_id, seller_id, basis, status,
                  reason, description, ${returnCaseEvidenceItemsSql('return_cases')} AS evidence_items,
                  return_window_deadline::text, return_carrier, return_tracking_number,
                  return_label_url, inspection_notes, inspection_condition,
                  proposed_remedy, remedy_amount_gbp, requested_amount_gbp,
                  resolution_notes, resolved_at::text,
                  appeal_reason, appealed_at::text,
                  withdrawn_at::text, withdrawal_reason,
                  operator_id, operator_reason,
                  created_at::text, updated_at::text
         FROM return_cases
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [returnCaseId],
      );

      if (!result.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Return case not found' };
      }

      const returnCase = result.rows[0];

      if (returnCase.buyer_id !== authUserId) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only the buyer can accept a remedy' };
      }

      const previousStatus = returnCase.status;
      // Accepting a 'reject' remedy settles the case outright — there is no
      // fulfilment left to track, so holding it open at remedy_accepted
      // would park it until an operator notices.
      const isRefundRemedy =
        returnCase.proposed_remedy === 'full_refund' ||
        returnCase.proposed_remedy === 'partial_refund';
      const targetStatus: ReturnCaseStatus =
        returnCase.proposed_remedy === 'reject' ? 'closed' : 'remedy_accepted';

      if (!validateTransition(previousStatus, targetStatus)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Cannot transition from '${previousStatus}' to '${targetStatus}'`,
        };
      }

      await client.query(
        `UPDATE return_cases
         SET status = $2,
             resolved_at = CASE WHEN $2 = 'closed' THEN NOW() ELSE resolved_at END,
             updated_at = NOW()
         WHERE id = $1`,
        [returnCaseId, targetStatus],
      );

      await recordTransition(
        client,
        returnCaseId,
        previousStatus,
        targetStatus,
        authUserId,
        'buyer',
        targetStatus === 'closed' ? 'Remedy accepted — case closed' : 'Remedy accepted',
        { remedy: returnCase.proposed_remedy },
      );

      // A refund remedy does NOT advance the case to refund_confirmed here:
      // no money has moved yet. The case stays at remedy_accepted — the
      // truthful "refund approved, processing" state — until a refund
      // execution linked to this case (refund_executions.return_case_id)
      // succeeds, at which point confirmReturnCaseRefund advances it to
      // refund_confirmed. See routes/refunds.ts.
      //
      // Acceptance now creates that linked execution itself: previously
      // nothing did — "Refund approved — processing" could sit forever with
      // no refund process existing. The execution is created with
      // maker_check_status='pending_check' regardless of amount, so a human
      // checker always confirms remedy-linked refunds.
      if (isRefundRemedy && targetStatus === 'remedy_accepted') {
        const orderRow = await client.query<{ total_gbp: number | string }>(
          `SELECT total_gbp FROM orders WHERE id = $1 LIMIT 1`,
          [returnCase.order_id],
        );
        const agreedAmount = Number(
          returnCase.remedy_amount_gbp ?? orderRow.rows[0]?.total_gbp ?? 0,
        );
        if (Number.isFinite(agreedAmount) && agreedAmount > 0) {
          const requestHash = crypto
            .createHash('sha256')
            .update(`return_case_remedy:${returnCaseId}:${agreedAmount}`)
            .digest('hex');
          await client.query(
            `INSERT INTO refund_executions (
               id, order_id, return_case_id, request_hash, amount_gbp,
               initiator_id, initiator_role, status,
               maker_check_status, maker_check_threshold_gbp
             )
             VALUES ($1, $2, $3, $4, $5, 'system', 'system', 'pending', 'pending_check', 0)
             ON CONFLICT (request_hash) DO NOTHING`,
            [
              `rex_${crypto.randomUUID().replace(/-/g, '')}`,
              returnCase.order_id,
              returnCaseId,
              requestHash,
              agreedAmount,
            ],
          );
        }
      }

      await client.query('COMMIT');

      return { ok: true, returnCaseId, status: targetStatus };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  // POST /return-cases/:returnCaseId/remedy/reject
  // Buyer rejects the proposed remedy — escalates to platform (appealed).
  app.post('/return-cases/:returnCaseId/remedy/reject', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const paramsSchema = z.object({ returnCaseId: z.string().min(4).max(64) });
    const bodySchema = z.object({
      reason: z.string().min(1).max(1000),
    });

    const { returnCaseId } = paramsSchema.parse(request.params);
    const payload = bodySchema.parse(request.body ?? {});

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const result = await client.query<ReturnCaseRow>(
        `SELECT id, order_id, buyer_id, seller_id, basis, status,
                  reason, description, ${returnCaseEvidenceItemsSql('return_cases')} AS evidence_items,
                  return_window_deadline::text, return_carrier, return_tracking_number,
                  return_label_url, inspection_notes, inspection_condition,
                  proposed_remedy, remedy_amount_gbp, requested_amount_gbp,
                  resolution_notes, resolved_at::text,
                  appeal_reason, appealed_at::text,
                  withdrawn_at::text, withdrawal_reason,
                  operator_id, operator_reason,
                  created_at::text, updated_at::text
         FROM return_cases
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [returnCaseId],
      );

      if (!result.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Return case not found' };
      }

      const returnCase = result.rows[0];

      if (returnCase.buyer_id !== authUserId) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only the buyer can reject a remedy' };
      }

      const previousStatus = returnCase.status;
      const targetStatus: ReturnCaseStatus = 'appealed';

      if (!validateTransition(previousStatus, targetStatus)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Cannot transition from '${previousStatus}' to '${targetStatus}'`,
        };
      }

      await client.query(
        `UPDATE return_cases
         SET status = $2,
             appeal_reason = $3,
             appealed_at = NOW(),
             updated_at = NOW()
         WHERE id = $1`,
        [returnCaseId, targetStatus, payload.reason],
      );

      await recordTransition(
        client,
        returnCaseId,
        previousStatus,
        targetStatus,
        authUserId,
        'buyer',
        payload.reason,
        { rejectedRemedy: returnCase.proposed_remedy },
      );

      await client.query('COMMIT');

      return { ok: true, returnCaseId, status: targetStatus };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  // POST /return-cases/:returnCaseId/appeal
  // Buyer appeals a rejection.
  app.post('/return-cases/:returnCaseId/appeal', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const paramsSchema = z.object({ returnCaseId: z.string().min(4).max(64) });
    const bodySchema = z.object({
      reason: z.string().min(1).max(1000),
    });

    const { returnCaseId } = paramsSchema.parse(request.params);
    const payload = bodySchema.parse(request.body ?? {});

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const result = await client.query<ReturnCaseRow>(
        `SELECT id, order_id, buyer_id, seller_id, basis, status,
                  reason, description, ${returnCaseEvidenceItemsSql('return_cases')} AS evidence_items,
                  return_window_deadline::text, return_carrier, return_tracking_number,
                  return_label_url, inspection_notes, inspection_condition,
                  proposed_remedy, remedy_amount_gbp, requested_amount_gbp,
                  resolution_notes, resolved_at::text,
                  appeal_reason, appealed_at::text,
                  withdrawn_at::text, withdrawal_reason,
                  operator_id, operator_reason,
                  created_at::text, updated_at::text
         FROM return_cases
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [returnCaseId],
      );

      if (!result.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Return case not found' };
      }

      const returnCase = result.rows[0];

      if (returnCase.buyer_id !== authUserId) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only the buyer can appeal' };
      }

      const previousStatus = returnCase.status;
      const targetStatus: ReturnCaseStatus = 'appealed';

      if (!validateTransition(previousStatus, targetStatus)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Cannot transition from '${previousStatus}' to '${targetStatus}'`,
        };
      }

      await client.query(
        `UPDATE return_cases
         SET status = $2,
             appeal_reason = $3,
             appealed_at = NOW(),
             updated_at = NOW()
         WHERE id = $1`,
        [returnCaseId, targetStatus, payload.reason],
      );

      await recordTransition(
        client,
        returnCaseId,
        previousStatus,
        targetStatus,
        authUserId,
        'buyer',
        payload.reason,
      );

      await client.query('COMMIT');

      return { ok: true, returnCaseId, status: targetStatus };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  // POST /return-cases/:returnCaseId/withdraw
  //
  // The buyer ends a return they started. Until now the only way out of an
  // unanswered request belonged to somebody else: the seller decided, the buyer
  // escalated, or an operator closed it. A request the buyer no longer wanted
  // therefore kept a seller obligation open, and the buyer's own returns list
  // showed a case they had no way to clear.
  //
  // The case still reaches the terminal 'closed' status, so the state machine,
  // the `return_case_status` enum and every surface that already treats closed as
  // settled — orders classification, the returns list, the seller hub queue, the
  // duplicate-request guard — need no change. `withdrawn_at` and
  // `withdrawal_reason` say who ended it and why, which is what stops a
  // withdrawal being read as a refusal. The reason is a code and the note is
  // separate, the shape eBay's buyer-initiated close uses
  // (ReturnCloseRequestParams: return_id + close_reason + comments).
  //
  // Allowed only while the buyer still has the item. From 'reverse_shipped'
  // onward the return is a parcel the seller is expecting, so ending it is not a
  // one-sided decision and the answer names that instead of a bare 409. Because
  // the duplicate guard blocks a new case only while one is active, a buyer who
  // withdraws inside their return window can open another one — the client states
  // that and nothing more.
  app.post('/return-cases/:returnCaseId/withdraw', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const paramsSchema = z.object({ returnCaseId: z.string().min(4).max(64) });
    const bodySchema = z
      .object({
        reason: z.enum(RETURN_WITHDRAWAL_REASONS),
        note: z.string().max(1000).optional(),
      })
      .refine(
        (value) => value.reason !== 'other' || (value.note ?? '').trim().length > 0,
        { message: 'note is required when the reason is other', path: ['note'] },
      );

    const { returnCaseId } = paramsSchema.parse(request.params);
    const payload = bodySchema.parse(request.body ?? {});
    const note = payload.note?.trim() || null;

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const result = await client.query<ReturnCaseRow>(
        `SELECT id, order_id, buyer_id, seller_id, basis, status,
                  reason, description, ${returnCaseEvidenceItemsSql('return_cases')} AS evidence_items,
                  return_window_deadline::text, return_carrier, return_tracking_number,
                  return_label_url, inspection_notes, inspection_condition,
                  proposed_remedy, remedy_amount_gbp, requested_amount_gbp,
                  resolution_notes, resolved_at::text,
                  appeal_reason, appealed_at::text,
                  withdrawn_at::text, withdrawal_reason,
                  operator_id, operator_reason,
                  created_at::text, updated_at::text
         FROM return_cases
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [returnCaseId],
      );

      if (!result.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Return case not found' };
      }

      const returnCase = result.rows[0];

      if (returnCase.buyer_id !== authUserId) {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Only the buyer can withdraw their own return request' };
      }

      const previousStatus = returnCase.status;
      const targetStatus: ReturnCaseStatus = 'closed';

      if (!BUYER_WITHDRAWABLE_STATUSES.includes(previousStatus)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: previousStatus === 'reverse_shipped'
            || previousStatus === 'received'
            || previousStatus === 'inspected'
            ? 'The item is already on its way back — ask Thryft to review the return instead'
            : 'This return has already been settled and cannot be withdrawn',
          status: previousStatus,
        };
      }

      if (!validateTransition(previousStatus, targetStatus)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Cannot transition from '${previousStatus}' to '${targetStatus}'`,
        };
      }

      await client.query(
        `UPDATE return_cases
         SET status = $2,
             withdrawn_at = NOW(),
             withdrawal_reason = $3,
             resolution_notes = COALESCE($4, resolution_notes),
             resolved_at = NOW(),
             updated_at = NOW()
         WHERE id = $1`,
        [returnCaseId, targetStatus, payload.reason, note],
      );

      await recordTransition(
        client,
        returnCaseId,
        previousStatus,
        targetStatus,
        authUserId,
        'buyer',
        payload.reason,
        { withdrawalReason: payload.reason, note },
      );

      await client.query('COMMIT');

      return {
        ok: true,
        returnCaseId,
        status: targetStatus,
        withdrawnAt: new Date().toISOString(),
        withdrawalReason: payload.reason,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  // POST /return-cases/:returnCaseId/close
  // Operator closes the case (terminal).
  app.post('/return-cases/:returnCaseId/close', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const paramsSchema = z.object({ returnCaseId: z.string().min(4).max(64) });
    const bodySchema = z.object({
      resolutionNotes: z.string().min(1).max(2000),
      operatorReason: z.string().max(1000).optional(),
    });

    const { returnCaseId } = paramsSchema.parse(request.params);
    const payload = bodySchema.parse(request.body ?? {});

    const auth = authUserOf(request);
    const isOperator = operatorRole(auth?.role);

    if (!isOperator) {
      reply.code(403);
      return { ok: false, error: 'Only an operator can close a return case' };
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const result = await client.query<ReturnCaseRow>(
        `SELECT id, order_id, buyer_id, seller_id, basis, status,
                  reason, description, ${returnCaseEvidenceItemsSql('return_cases')} AS evidence_items,
                  return_window_deadline::text, return_carrier, return_tracking_number,
                  return_label_url, inspection_notes, inspection_condition,
                  proposed_remedy, remedy_amount_gbp, requested_amount_gbp,
                  resolution_notes, resolved_at::text,
                  appeal_reason, appealed_at::text,
                  withdrawn_at::text, withdrawal_reason,
                  operator_id, operator_reason,
                  created_at::text, updated_at::text
         FROM return_cases
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [returnCaseId],
      );

      if (!result.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Return case not found' };
      }

      const returnCase = result.rows[0];

      const previousStatus = returnCase.status;
      const targetStatus: ReturnCaseStatus = 'closed';

      if (!validateTransition(previousStatus, targetStatus)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Cannot transition from '${previousStatus}' to '${targetStatus}'`,
        };
      }

      await client.query(
        `UPDATE return_cases
         SET status = $2,
             resolution_notes = $3,
             operator_id = $4,
             operator_reason = $5,
             resolved_at = NOW(),
             updated_at = NOW()
         WHERE id = $1`,
        [
          returnCaseId,
          targetStatus,
          payload.resolutionNotes,
          authUserId,
          payload.operatorReason ?? null,
        ],
      );

      await recordTransition(
        client,
        returnCaseId,
        previousStatus,
        targetStatus,
        authUserId,
        'operator',
        payload.resolutionNotes,
        { operatorReason: payload.operatorReason ?? null },
      );

      await client.query('COMMIT');

      return { ok: true, returnCaseId, status: targetStatus };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  // GET /return-cases/:returnCaseId
  // Fetches a single return case with full history.
  app.get('/return-cases/:returnCaseId', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const paramsSchema = z.object({ returnCaseId: z.string().min(4).max(64) });
    const { returnCaseId } = paramsSchema.parse(request.params);

    const client = await db.connect();
    try {
      const result = await client.query<ReturnCaseRow>(
        // The same facts the order-keyed case read carries, including the
        // seller's declared absence. One case must not be explainable on the
        // page that reaches it through the order and unexplained on the page
        // that reaches it directly: the absence line exists to say why a
        // stalled return is stalled, and a reader arriving from the returns list
        // is the reader most in need of that sentence.
        `SELECT rc.id, rc.order_id, rc.buyer_id, rc.seller_id, rc.basis, rc.status,
                rc.reason, rc.description, ${returnCaseEvidenceItemsSql('rc')} AS evidence_items,
                rc.return_window_deadline::text, rc.return_carrier, rc.return_tracking_number,
                rc.return_label_url, rc.inspection_notes, rc.inspection_condition,
                rc.proposed_remedy, rc.remedy_amount_gbp, rc.requested_amount_gbp,
                rc.resolution_notes, rc.resolved_at::text,
                rc.appeal_reason, rc.appealed_at::text,
                rc.withdrawn_at::text, rc.withdrawal_reason,
                rc.operator_id, rc.operator_reason,
                rc.created_at::text, rc.updated_at::text,
                u.holiday_mode AS seller_holiday_mode,
                u.holiday_mode_until::text AS seller_holiday_mode_until
         FROM return_cases rc
         LEFT JOIN users u ON u.id = rc.seller_id
         WHERE rc.id = $1
         LIMIT 1`,
        [returnCaseId],
      );

      if (!result.rowCount) {
        reply.code(404);
        return { ok: false, error: 'Return case not found' };
      }

      const returnCase = result.rows[0];

      const auth = authUserOf(request);
      const isParticipant =
        returnCase.buyer_id === authUserId || returnCase.seller_id === authUserId;
      const isOperator = operatorRole(auth?.role);
      if (!isParticipant && !isOperator) {
        reply.code(403);
        return { ok: false, error: 'Forbidden' };
      }

      const events = await fetchEvents(client, returnCase.id);

      return {
        ok: true,
        returnCase: serializeReturnCase(returnCase),
        events: events.map(serializeEvent),
      };
    } finally {
      client.release();
    }
  });

  // ── Seller return address (migration 436) ───────────────────────────────
  // The seller's declared return destination — where a buyer sends an approved
  // return. Owner-only writes; disclosed to a buyer only through the
  // order-side case read (participant-gated). A seller without one yields null
  // everywhere — fail-closed, never fabricated (§11).

  // GET /users/me/return-address — the seller's own declared address, or null.
  app.get('/users/me/return-address', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const result = await db.query<{
      name: string;
      street: string;
      city: string;
      postcode: string;
    }>(
      `SELECT name, street, city, postcode
       FROM seller_return_addresses
       WHERE user_id = $1
       LIMIT 1`,
      [authUserId],
    );

    if (!result.rowCount) {
      return { ok: true, address: null };
    }
    const row = result.rows[0];
    return {
      ok: true,
      address: { name: row.name, street: row.street, city: row.city, postcode: row.postcode },
    };
  });

  // PUT /users/me/return-address — declare or replace the address (upsert on
  // the owner-unique key). The response echoes the stored row so the client
  // never has to guess what landed.
  const returnAddressBodySchema = z.object({
    name: z.string().trim().min(1).max(120),
    street: z.string().trim().min(1).max(240),
    city: z.string().trim().min(1).max(120),
    postcode: z.string().trim().min(2).max(16),
  });

  app.put('/users/me/return-address', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const parsed = returnAddressBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'Return address fields are invalid' };
    }
    const address = parsed.data;

    await ensureUserExists(authUserId);
    await db.query(
      `INSERT INTO seller_return_addresses (user_id, name, street, city, postcode)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id) DO UPDATE
       SET name = EXCLUDED.name,
           street = EXCLUDED.street,
           city = EXCLUDED.city,
           postcode = EXCLUDED.postcode,
           updated_at = NOW()`,
      [authUserId, address.name, address.street, address.city, address.postcode],
    );

    return { ok: true, address };
  });

  // DELETE /users/me/return-address — remove the declaration. Removing it is
  // honest: case reads then yield null and surfaces say nothing about a
  // destination. `removed` says whether a row was actually there.
  app.delete('/users/me/return-address', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const result = await db.query(
      `DELETE FROM seller_return_addresses WHERE user_id = $1`,
      [authUserId],
    );
    return { ok: true, removed: (result.rowCount ?? 0) > 0 };
  });

  // GET /users/me/return-cases
  // Lists return cases for the current user (as buyer or seller), carrying the
  // item and both parties with each case, and putting the cases waiting on the
  // requesting side first. A buyer with three open returns and one settled one
  // should see the three first, in the same order the orders list counts them.
  // Paged: limit+1 probing answers hasMore/nextOffset from the read itself.
  app.get('/users/me/return-cases', async (request, reply) => {
    const authUserId = resolveAuthenticatedUserId(request);
    if (!authUserId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const querySchema = z.object({
      status: z
        .enum([
          'requested',
          'evidence_review',
          'approved',
          'rejected',
          'reverse_shipped',
          'received',
          'inspected',
          'remedy_proposed',
          'remedy_accepted',
          'refund_confirmed',
          'appealed',
          'closed',
        ])
        .optional(),
      role: z.enum(['buyer', 'seller']).optional(),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      offset: z.coerce.number().int().min(0).default(0),
    });

    const query = querySchema.parse(request.query ?? {});

    const client = await db.connect();
    try {
      const conditions: string[] = [];
      const params: unknown[] = [];
      let paramIndex = 1;

      // rc.* everywhere: the read below joins the order, the listing and both
      // parties, and an unqualified column would resolve against those too.
      if (query.role === 'buyer') {
        conditions.push(`rc.buyer_id = $${paramIndex++}`);
        params.push(authUserId);
      } else if (query.role === 'seller') {
        conditions.push(`rc.seller_id = $${paramIndex++}`);
        params.push(authUserId);
      } else {
        conditions.push(`(rc.buyer_id = $${paramIndex} OR rc.seller_id = $${paramIndex})`);
        paramIndex++;
        params.push(authUserId);
      }

      if (query.status) {
        conditions.push(`rc.status = $${paramIndex++}`);
        params.push(query.status);
      }

      const whereClause = conditions.join(' AND ');

      // Which side of the case the requester is on, from the role they asked
      // with. Only a role-scoped read can put the cases waiting on the reader
      // first; an unscoped one (an operator, or a caller that did not say)
      // keeps plain newest-first order instead of guessing a side.
      const viewerSide =
        query.role === 'buyer' ? 'buyer' : query.role === 'seller' ? 'seller' : null;
      /**
       * Which of these cases are the reader's own work. For a seller that is the awaiting-party
       * rule unchanged - a seller who has asked for more evidence has not answered the request
       * they were asked for, and the case is still theirs to decide. For a buyer it is that rule
       * plus a request for evidence standing against them unanswered: the decision on the case is
       * still the seller's, but the buyer now owes this case a specific thing, and a list that
       * ranked it among the cases waiting on somebody else would bury the one item the buyer was
       * just told to provide.
       *
       * One expression, used below by the ordering and by the count alike, and answered on each
       * row by the same rule carried on this read as `evidence_ask_open`. A header line that
       * counts a case as waiting on you and a row that says nothing about it is the defect these
       * expressions exist to prevent; splitting the two across different predicates is how it
       * comes back.
       */
      const owesViewerSql = viewerSide === 'buyer'
        ? returnCaseOwesBuyerWorkSql('rc')
        : viewerSide === 'seller'
          ? `(${returnCaseAwaitingPartySql('rc')}) = 'seller'`
          : null;
      const orderClause = owesViewerSql
        ? // The same expression the orders list classifies with, so the top of
          // this list and the 'needs action' count can never disagree. Then open
          // cases before settled ones: a settled case reads as history, and the
          // two must not interleave by date alone.
          `ORDER BY (${owesViewerSql}) DESC NULLS LAST, ${returnCaseOpenSql('rc')} DESC NULLS LAST, rc.created_at DESC, rc.id DESC`
        : `ORDER BY ${returnCaseOpenSql('rc')} DESC NULLS LAST, rc.created_at DESC, rc.id DESC`;

      const countResult = await client.query<{ count: string; open_count: string } & Record<string, string>>(
        `SELECT COUNT(*)::text AS count,
                COUNT(*) FILTER (WHERE ${returnCaseOpenSql('rc')})::text AS open_count
                ${owesViewerSql
                  ? `,\n                COUNT(*) FILTER (WHERE ${owesViewerSql})::text AS awaiting_viewer_count`
                  : ''}
         FROM return_cases rc WHERE ${whereClause}`,
        params,
      );
      const total = Number(countResult.rows[0]?.count ?? 0);

      const listParams = [...params, query.limit + 1, query.offset];
      const result = await client.query<ReturnCaseListRow>(
        `SELECT rc.id, rc.order_id, rc.buyer_id, rc.seller_id, rc.basis, rc.status,
                rc.reason, rc.description, ${returnCaseEvidenceItemsSql('rc')} AS evidence_items,
                rc.return_window_deadline::text, rc.return_carrier, rc.return_tracking_number,
                rc.return_label_url, rc.inspection_notes, rc.inspection_condition,
                rc.proposed_remedy, rc.remedy_amount_gbp, rc.requested_amount_gbp,
                rc.resolution_notes, rc.resolved_at::text,
                rc.appeal_reason, rc.appealed_at::text,
                rc.withdrawn_at::text, rc.withdrawal_reason,
                rc.operator_id, rc.operator_reason,
                rc.created_at::text, rc.updated_at::text,
                l.title AS item_title, l.image_url AS item_image_url,
                o.total_gbp AS order_total_gbp,
                bu.username AS buyer_username, su.username AS seller_username,
                su.holiday_mode AS seller_holiday_mode,
                su.holiday_mode_until::text AS seller_holiday_mode_until,
                ${returnCaseAwaitingPartySql('rc')} AS awaiting,
                ${returnCaseEvidenceAskOpenSql('rc')} AS evidence_ask_open
         FROM return_cases rc
         LEFT JOIN orders o ON o.id = rc.order_id
         LEFT JOIN listings l ON l.id = o.listing_id
         LEFT JOIN users bu ON bu.id = rc.buyer_id
         LEFT JOIN users su ON su.id = rc.seller_id
         WHERE ${whereClause}
         ${orderClause}
         -- limit + 1: the extra row exists only to answer 'is there more', and
         -- is never returned.
         LIMIT $${paramIndex++} OFFSET $${paramIndex++}`,
        listParams,
      );

      /**
       * Continuation is by offset here, not by keyset cursor, and the reason is
       * the ordering this list commits to above: it ranks by two computed
       * booleans with NULLS LAST before it ranks by time. A Postgres row-value
       * comparison has no NULLS LAST behaviour, so a cursor taken from the last
       * row would skip or repeat cases exactly at the open/settled boundary —
       * the boundary this list exists to make visible. Paging a fixed ordering is
       * the honest form of continuation for this read, and it is the same
       * { items, hasMore, nextOffset } shape the moodboard and support lists
       * already answer with.
       */
      const hasMore = result.rows.length > query.limit;
      const pageRows = hasMore ? result.rows.slice(0, query.limit) : result.rows;

      return {
        ok: true,
        items: pageRows.map((row) => ({
          ...serializeReturnCase(row),
          // A case on its own is not recognisable in a list: the buyer sees a
          // case number, not the item they asked to send back. These fields
          // carry the item, both parties' names, and which side the case is
          // waiting on - the same facts the order row states for the same case.
          // The seller's absence comes from the same predicate the case card
          // uses, so a stalled return says why it is stalled.
          listContext: {
            itemTitle: row.item_title ?? null,
            itemImageUrl: row.item_image_url ?? null,
            /** The paid order total. A null `requested_amount_gbp` on the case
             *  means the buyer asked for this figure, so the list carries it and
             *  both parties can be told what is actually claimable — the same
             *  basis the Seller Hub prices its return queue on. */
            orderTotalGbp: row.order_total_gbp === null ? null : Number(row.order_total_gbp),
            awaiting: row.awaiting === 'seller' || row.awaiting === 'buyer' ? row.awaiting : null,
            /** Stated by the same expression this list ranks and counts on, so a row the header
             *  counted as waiting on the reader and the line that row renders answer one
             *  question. The seller's side keeps saying only that the decision is theirs: they
             *  asked, so they know - it is the other party who learns something from this. */
            evidenceRequested: row.evidence_ask_open === true,
            buyerUsername: row.buyer_username ?? null,
            sellerUsername: row.seller_username ?? null,
          },
        })),
        total,
        // Counts the reader can act on: how many of these cases are still open,
        // and how many are waiting on the reader's own side. Both come from the
        // same predicates this list orders by and the orders list counts by, so
        // a header line here cannot disagree with either surface. Null when the
        // read was not role-scoped — 'waiting on you' means nothing then.
        openTotal: Number(countResult.rows[0]?.open_count ?? 0),
        awaitingViewerCount: viewerSide
          ? Number(countResult.rows[0]?.awaiting_viewer_count ?? 0)
          : null,
        // Continuation, stated by the read itself rather than derived from the
        // total. nextOffset is null when there is nothing further, so a
        // 'load more' control cannot appear above a list that has ended.
        hasMore,
        nextOffset: hasMore ? query.offset + pageRows.length : null,
        limit: query.limit,
        offset: query.offset,
      };
    } finally {
      client.release();
    }
  });
}
