/**
 * Return-case helpers — pure functions shared by the refund request surface
 * and the return status card. Kept side-effect free so they can be unit
 * tested without rendering.
 */

import {
  RETURN_CASE_CLOSED_STATUSES,
  RETURN_REQUEST_OPTIONS,
  type ReturnBasis,
  type ReturnCase,
  type ReturnCaseEvent,
  type ReturnCaseListItem,
  type ReturnRemedy,
  type ReturnCaseStatus,
} from '../services/returnsApi';
import { formatFullDateTime, formatRelativeTime, formatShortDate } from './dateFormat';
import { isVideoUri } from './media';
import {
  RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES as DOMAIN_EVIDENCE_ACCEPTING,
  RETURN_CASE_BUYER_WITHDRAWABLE_STATUSES as DOMAIN_BUYER_WITHDRAWABLE,
} from '../../../packages/domain/returnCaseStatus';
import { namespaceT } from '../i18n/i18n';

export type RefundAmountError = 'required' | 'invalid' | 'exceeds_total';

/**
 * Parses a GBP amount typed by the user. Accepts "12", "12.5", "£12.50";
 * returns null for empty/unparseable input. Rounds to pence.
 */
export function parseRefundAmountInput(rawText: string): number | null {
  const normalised = rawText.trim().replace(/[£$\s,]/g, '');
  if (!normalised) return null;
  const value = Number(normalised);
  if (!Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

/**
 * Validates a requested refund amount against the paid order total.
 * The backend enforces the same bound (REFUND_AMOUNT_EXCEEDS_TOTAL) — this
 * is the client-side mirror so the user gets feedback before submit.
 */
export function validateRequestedRefundAmount(
  rawText: string,
  orderTotalGbp: number,
): { amountGbp: number | null; error: RefundAmountError | null } {
  if (!rawText.trim()) {
    return { amountGbp: null, error: 'required' };
  }
  const parsed = parseRefundAmountInput(rawText);
  if (parsed === null || parsed <= 0) {
    return { amountGbp: null, error: 'invalid' };
  }
  if (parsed > orderTotalGbp + 1e-9) {
    return { amountGbp: null, error: 'exceeds_total' };
  }
  return { amountGbp: parsed, error: null };
}

export type StepInState =
  /** No seller response is pending — case moved past the waiting states. */
  | 'not_applicable'
  /** Still inside the seller response window. */
  | 'pending'
  /** Window elapsed — the buyer may ask the platform to step in. */
  | 'eligible'
  /** Platform review already requested (case status is 'appealed'). */
  | 'escalated';

/**
 * Derives the step-in affordance state from the server-provided fields.
 * `stepInEligibleAt` is authoritative — never compute a window locally.
 */
export function getStepInState(
  returnCase: Pick<ReturnCase, 'status' | 'stepInEligibleAt'>,
  now: Date = new Date(),
): { state: StepInState; eligibleAt: string | null } {
  if (returnCase.status === 'appealed') {
    return { state: 'escalated', eligibleAt: null };
  }
  if (!returnCase.stepInEligibleAt) {
    return { state: 'not_applicable', eligibleAt: null };
  }
  const eligibleAtMs = new Date(returnCase.stepInEligibleAt).getTime();
  if (!Number.isFinite(eligibleAtMs)) {
    return { state: 'not_applicable', eligibleAt: null };
  }
  return now.getTime() >= eligibleAtMs
    ? { state: 'eligible', eligibleAt: returnCase.stepInEligibleAt }
    : { state: 'pending', eligibleAt: returnCase.stepInEligibleAt };
}

/**
 * The one line a buyer needs about the seller's declared absence.
 *
 * Holiday mode is a hard pause on new purchases, and it moves the seller's
 * dispatch deadlines. It does not pause a claim the buyer has already opened and
 * it does not move `stepInEligibleAt`, which stays authoritative for when this
 * case can be escalated — the same rule the backend applies to the seller's own
 * obligations (backend src/lib/sellerAway.ts, routes/sellerHub.ts). A buyer who
 * can read "Listings are paused" on the seller's profile needs this surface to
 * say plainly whether their request is paused with it, because the default
 * assumption is that it is.
 *
 * Returns null — render nothing — when the case is not waiting on the seller,
 * when this read did not resolve the counterparty (`sellerAway` null or absent,
 * the same unknown-is-not-zero convention the Seller Hub uses), when the seller
 * was read and is not away, or when the published return date cannot be read.
 * The second clause only appears when the absence outlasts the buyer's own
 * escalation date, which is the case where being away would otherwise change
 * what the buyer decides to do.
 */
export function resolveSellerAbsenceNotice(
  returnCase: Pick<ReturnCase, 'sellerAway' | 'stepInEligibleAt'>,
  state: StepInState,
): string | null {
  const t = namespaceT('orders');
  const away = returnCase.sellerAway ?? null;
  if (away?.active !== true) return null;
  if (state !== 'pending' && state !== 'eligible') return null;

  const published = away.until;
  const backAt = published === null ? null : Date.parse(published);
  if (published !== null && !Number.isFinite(backAt)) return null;

  const fact = published === null
    ? t('returnCase.absence.paused')
    : t('returnCase.absence.awayUntil', { date: formatShortDate(published) });

  const stepInAt = returnCase.stepInEligibleAt === null
    ? null
    : new Date(returnCase.stepInEligibleAt).getTime();
  const outlastsTheWindow = stepInAt !== null
    && Number.isFinite(stepInAt)
    && (backAt === null || backAt > stepInAt);

  return outlastsTheWindow
    ? t('returnCase.absence.withStepIn', { fact })
    : t('returnCase.absence.plain', { fact });
}

/** Human-readable label for a return case status. */
export const RETURN_CASE_STATUS_LABELS: Record<ReturnCase['status'], string> = {
  requested: 'Return requested — waiting for the seller',
  evidence_review: 'Return under review',
  approved: 'Return approved',
  rejected: 'Return declined',
  reverse_shipped: 'Return on its way to the seller',
  received: 'Return received by the seller',
  inspected: 'Return inspected',
  remedy_proposed: 'Remedy proposed',
  remedy_accepted: 'Remedy accepted',
  refund_confirmed: 'Refund confirmed',
  appealed: 'Thryft is reviewing this case',
  closed: 'Case closed',
};

const REFUND_REMEDIES: ReadonlySet<ReturnCase['proposedRemedy']> = new Set([
  'full_refund',
  'partial_refund',
]);

/**
 * Truthful status line for a return case.
 *
 * `remedy_accepted` only means the buyer accepted the proposal. For a refund
 * remedy the money has NOT moved at that point — it moves when a linked
 * refund execution succeeds and the case reaches `refund_confirmed` — so the
 * copy reads "approved, processing" rather than implying the refund landed.
 * `refund_confirmed` is only reachable from a succeeded refund execution, so
 * its label stays "Refund confirmed".
 *
 * A case the buyer ended themselves is also `closed`, and reading it as "Case
 * closed" tells both parties the wrong story: the buyer hears their own decision
 * as something that happened to them, and the seller cannot tell whether they
 * were refused or released. `withdrawnAt` is only ever set by the buyer's own
 * withdraw route, so where a read carries it the label says who ended it. The
 * wording stays neutral about the viewer because both parties read this label.
 *
 * A case with a request for more evidence standing on it is named by what is outstanding for it,
 * not by the status code it is parked on. 'Return under review' and 'Return requested — waiting
 * for the seller' both describe a case whose facts are still being gathered as if they were not:
 * the seller who asked is told a decision is coming that they have deliberately paused, and the
 * buyer who was asked sees a case that reads as somebody else's turn. Naming the evidence
 * outstanding says the true thing about the case — that its facts are incomplete and the missing
 * part belongs to the buyer — and it is the same fact the row's own action line and the case's
 * account are built from. A host that was not given the record for it gets the status label
 * unchanged: no claim, no render.
 */
export function getReturnCaseStatusLabel(
  returnCase: Pick<ReturnCase, 'status' | 'proposedRemedy'> & Pick<ReturnCase, 'withdrawnAt'>,
  evidenceRecord: ReturnCaseEvidenceRecord = {},
): string {
  const t = namespaceT('orders');
  if (returnCaseEvidenceAskOutstanding(returnCase, evidenceRecord)) {
    return t('returnCase.statusLabel.evidenceOutstanding');
  }
  if (
    returnCase.status === 'remedy_accepted' &&
    returnCase.proposedRemedy !== null &&
    REFUND_REMEDIES.has(returnCase.proposedRemedy)
  ) {
    return t('returnCase.statusLabel.refundApprovedProcessing');
  }
  if (returnCase.status === 'closed' && returnCase.withdrawnAt) {
    return t('returnCase.statusLabel.withdrawn');
  }
  const fallback = RETURN_CASE_STATUS_LABELS[returnCase.status] ?? returnCase.status;
  return t(`returnCase.statusLabel.${returnCase.status}`, { defaultValue: fallback });
}

/**
 * Mirror of the backend RETURN_WINDOW_DAYS (routes/returns.ts). Once a case
 * exists the server-stored `returnWindowDeadline` is authoritative — this
 * constant only gates whether the return topic is offered at all.
 */
export const RETURN_WINDOW_DAYS = 14;

/**
 * Whether a return can still be requested for an order delivered at
 * `deliveredAtIso`. Null/unparseable input defers to the server — hiding the
 * topic on missing data would lock out legitimate returns, and the backend
 * re-enforces the window regardless.
 */
export function isWithinReturnWindow(
  deliveredAtIso: string | null,
  now: Date = new Date(),
): boolean {
  if (!deliveredAtIso) return true;
  const delivered = new Date(deliveredAtIso).getTime();
  if (!Number.isFinite(delivered)) return true;
  const deadline = delivered + RETURN_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  return now.getTime() <= deadline;
}

/**
 * The statuses in which a return still has a move the buyer can make, and the
 * words that name that move.
 *
 * This is the client mirror of the server's transition table
 * (backend src/routes/returns.ts: VALID_TRANSITIONS) restricted to buyer-side
 * moves, and it is the same gate ReturnCaseActions renders its controls from:
 * every entry here names a control that surface actually offers, and a list row
 * asks this function before it offers one. A row that offers a control with
 * nothing behind it is the same lie as a button that only shows a toast.
 *
 * Deliberately absent: 'reverse_shipped', 'received' and 'inspected' — the
 * parcel is the other side's to open; 'appealed' — the decision is Thryft's;
 * 'remedy_accepted' and 'refund_confirmed' — the outcome is agreed and the money
 * is on its way; 'closed' — a case the buyer already ended. For those the row
 * says what the case is, and offers nothing to press.
 */
const BUYER_RETURN_ACTIONS: ReadonlyMap<ReturnCaseStatus, string> = new Map([
  ['requested', 'Add evidence or withdraw'],
  ['evidence_review', 'Add evidence or withdraw'],
  ['approved', 'Add tracking or withdraw'],
  ['remedy_proposed', 'Accept or decline this offer'],
  ['rejected', 'Appeal this decision'],
]);

/**
 * The statuses in which a return is waiting on the **seller**, and the words that
 * name the move they owe. Same construction as BUYER_RETURN_ACTIONS, same source
 * of truth: the server's transition table and the role gates in
 * backend src/routes/returns.ts, and the controls ReturnCaseActions renders for
 * `role: 'seller'` — approve or decline a request, supply the carrier and tracking
 * for a label they issued, confirm the parcel arrived, record the inspection,
 * propose the remedy.
 *
 * Deliberately absent: 'remedy_proposed' — an offer is the buyer's to answer, and
 * a seller who answers it again would contradict the state they are waiting on;
 * 'remedy_accepted' and 'refund_confirmed' — the refund is executed by the
 * platform (confirmReturnCaseRefund records that transition as 'operator'), so a
 * seller has nothing to do and no right to claim a control; 'appealed' — the
 * decision is Thryft's; 'closed' — finished.
 *
 * A queue that offered a control in any of those states would be a queue telling a
 * seller they are holding something up when they are not.
 */
const SELLER_RETURN_ACTIONS: ReadonlyMap<ReturnCaseStatus, string> = new Map([
  ['requested', 'Approve or decline this request'],
  ['evidence_review', 'Approve or decline this request'],
  ['approved', 'Add return tracking'],
  ['reverse_shipped', 'Confirm the item arrived'],
  ['received', 'Record the inspection'],
  ['inspected', 'Propose a remedy'],
]);

/**
 * The action a buyer is allowed to take on a case at this status, or null when
 * the case is not theirs to move. `label` is what a control in front of that
 * action should say — short, and only ever what the surface behind it can do.
 */
export function buyerReturnAction(
  status: ReturnCaseStatus,
): { label: string } | null {
  const t = namespaceT('orders');
  const label = BUYER_RETURN_ACTIONS.get(status);
  return label ? { label: t(`returnCase.actions.buyer.${status}`, { defaultValue: label }) } : null;
}

/**
 * The action a seller is allowed to take on a case at this status, or null when
 * the case is not theirs to move. Same contract as buyerReturnAction, and the
 * same rule about `label`: it may only ever say what the surface behind it can
 * actually do.
 */
export function sellerReturnAction(
  status: ReturnCaseStatus,
): { label: string } | null {
  const t = namespaceT('orders');
  const label = SELLER_RETURN_ACTIONS.get(status);
  return label ? { label: t(`returnCase.actions.seller.${status}`, { defaultValue: label }) } : null;
}

/**
 * Statuses where the case has an ending to report.
 *
 * The server's set of endings plus 'rejected'. The widening is stated rather than
 * invented: the server still counts a declined case as open, because an appeal can
 * change it, while a reader looking at their own history is asking a different
 * question — does this case have an ending to show — and for that a refusal is an
 * ending. Any surface that needs the wider grouping uses this one and says so here;
 * it does not keep a private copy that can drift.
 */
export const RETURN_CASE_HAS_OUTCOME_STATUSES: ReadonlySet<ReturnCaseStatus> =
  new Set<ReturnCaseStatus>([...RETURN_CASE_CLOSED_STATUSES, 'rejected']);

/** What the figure a case carries actually is. */
export type ReturnCaseClaimBasis = 'refunded' | 'agreed' | 'offered' | 'claimable';

export interface ReturnCaseClaim {
  amountGbp: number;
  basis: ReturnCaseClaimBasis;
}

/** The word that goes with the figure in a sentence, for copy and for screen
 *  readers. £25.00 is a very different fact as an offer, an agreement, a claim, or
 *  money that has already landed, and a surface that shows the number without the
 *  word is asking the reader to guess which one it is. */
export const RETURN_CASE_CLAIM_WORDS: Record<ReturnCaseClaimBasis, string> = {
  refunded: 'refunded',
  agreed: 'agreed',
  offered: 'offered',
  claimable: 'claimed',
};

/**
 * The figure a case carries, and what it is — asked the same way by every surface
 * that prices a return.
 *
 * Two surfaces used to price the same case differently, which is how a seller was
 * told one number about a claim and the buyer another. A request with no stated
 * amount is a request for the paid total (backend routes/returns.ts prices a full
 * refund on the order total, and resolveRemedyAmountGbp stores that figure for a
 * full refund), so the total is stated instead of nothing. Once the seller has put
 * a figure on the case, the figure the reader needs is that one, not the original
 * request: an offer they are deciding, an amount both sides have settled on and the
 * refund is being executed, or money that has already landed. A replacement or a
 * repair carries no figure at all, and a declined return carries none either —
 * null means *no money to state*, and a surface must render nothing rather than
 * £0.00.
 *
 * `orderTotalGbp` is passed separately because the two reads carry it in different
 * places: the buyer's list nests it in `listContext` (a case whose order could not
 * be read has null there and prices nothing), the seller's hub queue carries it on
 * the row. Both facts come from the server; neither is invented here.
 */
export function resolveReturnCaseClaim(
  caseFacts: Pick<
    ReturnCase,
    'status' | 'proposedRemedy' | 'remedyAmountGbp' | 'requestedAmountGbp'
  >,
  orderTotalGbp: number | null,
): ReturnCaseClaim | null {
  if (caseFacts.status === 'refund_confirmed') {
    // refund_confirmed is only reachable from a succeeded refund execution
    // (confirmReturnCaseRefund), so the amount on the case is the amount paid.
    return caseFacts.remedyAmountGbp === null
      ? null
      : { amountGbp: caseFacts.remedyAmountGbp, basis: 'refunded' };
  }
  if (
    caseFacts.proposedRemedy !== null &&
    REFUND_REMEDIES.has(caseFacts.proposedRemedy) &&
    caseFacts.remedyAmountGbp !== null
  ) {
    // An accepted remedy is not on the table any more: the case has agreed it and
    // the refund is being executed. Calling that an offer would understate what the
    // reader has already done.
    return {
      amountGbp: caseFacts.remedyAmountGbp,
      basis: caseFacts.status === 'remedy_accepted' ? 'agreed' : 'offered',
    };
  }
  if (RETURN_CASE_HAS_OUTCOME_STATUSES.has(caseFacts.status)) return null;
  const claimable = caseFacts.requestedAmountGbp ?? orderTotalGbp;
  return claimable === null ? null : { amountGbp: claimable, basis: 'claimable' };
}

/**
 * The words a case is known by on any surface that names it: the listing it came
 * from, or the order it came from when that listing no longer exists. A deleted
 * item is still a real case, so naming it never means inventing a title. Shared
 * because the surface that acts on a case has to name the same case the row named,
 * in the same words.
 */
export function returnCaseRowTitle(
  item: Pick<ReturnCaseListItem, 'orderId' | 'listContext'>,
): string {
  const t = namespaceT('orders');
  const orderRef = item.orderId.slice(0, 8).toUpperCase();
  return item.listContext.itemTitle ?? t('returnCase.rowTitle.fallback', { ref: orderRef });
}

/**
 * The states whose existence proves the item was posted back.
 *
 * These are the only states the server's own state table can reach after a
 * reverse shipment has been recorded (backend src/routes/returns.ts
 * VALID_TRANSITIONS: reverse_shipped → received → inspected → remedy_proposed →
 * remedy_accepted → refund_confirmed). 'appealed' and 'closed' are deliberately
 * absent: both are reachable from states before the item is on its way —
 * a buyer stepping in over a silent seller, or a buyer ending a return they
 * started — so those two states carry no promise about a parcel, and a surface
 * must not make one.
 */
export const RETURN_CASE_POSTED_STATUSES: ReadonlySet<ReturnCaseStatus> =
  new Set<ReturnCaseStatus>([
    'reverse_shipped',
    'received',
    'inspected',
    'remedy_proposed',
    'remedy_accepted',
    'refund_confirmed',
  ]);

/** One line about the parcel a return case records. */
export interface ReturnCaseShipmentLine {
  /** What a surface renders. The reference is stated complete: a tracking number
   *  that is cut short is not usable for the thing it is read out for. */
  text: string;
  /** The same line as speech, for the reader who is not shown it. */
  spoken: string;
}

/**
 * What this case says about the parcel that carries the item back.
 *
 * A return is a delivery before it is a refund. `return_carrier` and
 * `return_tracking_number` are written by POST /return-cases/:id/reverse-shipment
 * — which a buyer, a seller or an operator may post — and every read of a case
 * carries them, but only the order page has ever said anything about them. A
 * seller whose queue asks them to confirm an item arrived had no way to see the
 * tracking the buyer recorded without leaving the queue, and a buyer checking
 * whether their return is moving could not see what they sent.
 *
 * Three things are held apart here. A carrier and a reference are different
 * facts: a case that records a reference with no carrier states the reference
 * alone, and never invents a carrier to make the sentence read better. Whether
 * the parcel has been *sent* is a fact about the state, not about the columns —
 * a reference recorded on an approved case is a label someone arranged, not a
 * parcel in motion, so the verb follows RETURN_CASE_POSTED_STATUSES. And a case
 * that records nothing returns null, which is what every surface reads as
 * "render nothing": an empty line about a parcel is a claim about a parcel.
 *
 * The line never says who sent it. The row records a shipment, not which party
 * posted it, and a sentence naming a sender on the other party's own surface is
 * a guess about a person.
 */
export function describeReturnCaseShipment(
  caseFacts: Pick<ReturnCase, 'status' | 'returnCarrier' | 'returnTrackingNumber'>,
): ReturnCaseShipmentLine | null {
  const t = namespaceT('orders');
  const carrier = caseFacts.returnCarrier?.trim() ?? '';
  const reference = caseFacts.returnTrackingNumber?.trim() ?? '';
  if (!carrier && !reference) return null;

  const posted = RETURN_CASE_POSTED_STATUSES.has(caseFacts.status);
  if (posted) {
    return {
      text: carrier
        ? t('returnCase.shipment.sent.textCarrier', { carrier, reference })
        : t('returnCase.shipment.sent.textReference', { reference }),
      spoken: carrier
        ? t('returnCase.shipment.sent.spokenCarrier', { carrier, reference })
        : t('returnCase.shipment.sent.spokenReference', { reference }),
    };
  }
  // Nothing in this app's state table puts a parcel on its way before
  // 'reverse_shipped', so this branch is defensive: a reference that reached a
  // case whose item is still in the reader's hands is stated as a reference,
  // which is all the row can evidence.
  return {
    text: carrier
      ? t('returnCase.shipment.tracking.textCarrier', { reference, carrier })
      : t('returnCase.shipment.tracking.textReference', { reference }),
    spoken: carrier
      ? t('returnCase.shipment.tracking.spokenCarrier', { reference, carrier })
      : t('returnCase.shipment.tracking.spokenReference', { reference }),
  };
}

/**
 * Whether the parcel a return records may still be restated, and what a control
 * that does it should be called.
 *
 * Mirrors decideReverseShipment (backend src/routes/returns.ts), the server's own
 * answer to the same question: 'reverse_shipped' is the state in which a case
 * carries a reference that everyone is still acting on - the seller is looking for
 * a parcel under it - so a participant who stated it wrongly must be able to
 * restate it. Nothing is offered before that state, because recording a parcel for
 * the first time is a different act and is already named in BUYER_RETURN_ACTIONS
 * and SELLER_RETURN_ACTIONS; nothing is offered after it, because once a receipt
 * has been recorded the tracking belongs to a delivery somebody has confirmed.
 *
 * Deliberately kept out of those two maps. They name the step a reader is owed an
 * answer about, and a correction is not owed. A row or a queue that presented it as
 * an obligation would tell someone they are holding their own return up because
 * they mistyped a number, which is not what is happening.
 */
export function returnCaseShipmentCorrection(
  caseFacts: Pick<ReturnCase, 'status' | 'returnCarrier' | 'returnTrackingNumber'>,
): { label: string } | null {
  const t = namespaceT('orders');
  if (caseFacts.status !== 'reverse_shipped') return null;
  if (!caseFacts.returnCarrier?.trim() && !caseFacts.returnTrackingNumber?.trim()) return null;
  return { label: t('returnCase.shipment.correction') };
}

/**
 * The states a return is still the buyer's own to end — the client mirror of the
 * server's BUYER_WITHDRAWABLE_STATUSES (backend src/routes/returns.ts). From
 * 'reverse_shipped' on, the return is a parcel a seller is expecting, so ending it
 * is no longer a one-sided decision and the route answers 409.
 *
 * It lives here, and not beside the control that offers the ending, because the same
 * fact decides two different things: which move a reader is offered, and what the
 * record of a closed case says about who ended it. Two mirrors of one server table
 * is how a control and its own history start disagreeing about a return.
 */
export const RETURN_CASE_WITHDRAWABLE_STATUSES: ReadonlySet<ReturnCaseStatus> =
  DOMAIN_BUYER_WITHDRAWABLE;

/** One line of the account a return case keeps of itself. */
export interface ReturnCaseAccountLine {
  /** The record's own id. A line is keyed by the event, never by a position. */
  id: string;
  /** What happened, attributed. The reader's own acts read as "You", the other
   *  side's as "The buyer" or "The seller", and a decision the platform made is
   *  named by the platform. */
  text: string;
  /** A second line, present only where the record holds a fact the first line
   *  cannot carry: the words someone gave for a decision, the condition an
   *  inspection recorded, the reference a tracking correction replaced. */
  detail: string | null;
  /** The same line as speech. A reader who is not shown the list is given the
   *  date, not "3 days ago". */
  spoken: string;
  /** The visual time, worded by the shared formatter. Null when the record's
   *  timestamp cannot be read: a line with no time is honest, a wrong time is not. */
  at: string | null;
}

export interface ReturnCaseAccountReader {
  /** Which side of the case is reading. It decides only whether a line says "You". */
  viewerRole: 'buyer' | 'seller';
  /** Each surface injects its own currency. The words belong to the record. */
  formatAmount: (amountGbp: number) => string;
}

type AccountPhrase = {
  /** The act, as a returnCase.account.* catalogue key resolved at read time. Worded
   *  to follow the actor ("You", "The buyer", "The seller" or "Thryft"). The
   *  catalogue — not this map — owns the words, so the phrase follows the
   *  reader's locale. */
  acted: string;
  /** The same fact with nobody named. A record whose actor this client has no words
   *  for is stated as a fact, because inventing a person is a lie about a person. */
  unnamed: string;
  /** Interpolation values the keys carry (attachment counts, amounts). */
  params?: Record<string, string | number | boolean>;
  /**
   * Whether the words this record holds in `reason` are words a person chose. Half
   * of that column is bookkeeping this application writes for itself, and quoting
   * it would be this application quoting itself.
   */
  quotable: boolean;
};

const ACCOUNT_PHRASES: Record<ReturnCaseStatus, AccountPhrase> = {
  requested: {
    acted: 'returnCase.account.phrases.requested.acted',
    unnamed: 'returnCase.account.phrases.requested.unnamed',
    quotable: false,
  },
  evidence_review: {
    acted: 'returnCase.account.phrases.evidence_review.acted',
    unnamed: 'returnCase.account.phrases.evidence_review.unnamed',
    quotable: false,
  },
  approved: {
    acted: 'returnCase.account.phrases.approved.acted',
    unnamed: 'returnCase.account.phrases.approved.unnamed',
    quotable: true,
  },
  rejected: {
    acted: 'returnCase.account.phrases.rejected.acted',
    unnamed: 'returnCase.account.phrases.rejected.unnamed',
    quotable: true,
  },
  reverse_shipped: {
    acted: 'returnCase.account.phrases.reverse_shipped.acted',
    unnamed: 'returnCase.account.phrases.reverse_shipped.unnamed',
    quotable: false,
  },
  received: {
    acted: 'returnCase.account.phrases.received.acted',
    unnamed: 'returnCase.account.phrases.received.unnamed',
    quotable: false,
  },
  inspected: {
    acted: 'returnCase.account.phrases.inspected.acted',
    unnamed: 'returnCase.account.phrases.inspected.unnamed',
    quotable: true,
  },
  remedy_proposed: {
    acted: 'returnCase.account.phrases.remedy_proposed.acted',
    unnamed: 'returnCase.account.phrases.remedy_proposed.unnamed',
    quotable: true,
  },
  remedy_accepted: {
    acted: 'returnCase.account.phrases.remedy_accepted.acted',
    unnamed: 'returnCase.account.phrases.remedy_accepted.unnamed',
    quotable: false,
  },
  refund_confirmed: {
    acted: 'returnCase.account.phrases.refund_confirmed.acted',
    unnamed: 'returnCase.account.phrases.refund_confirmed.unnamed',
    quotable: false,
  },
  appealed: {
    acted: 'returnCase.account.phrases.appealed.acted',
    unnamed: 'returnCase.account.phrases.appealed.unnamed',
    quotable: true,
  },
  closed: {
    acted: 'returnCase.account.phrases.closed.acted',
    unnamed: 'returnCase.account.phrases.closed.unnamed',
    quotable: true,
  },
};

/** The phrases routes write into `reason` when nobody said anything. A line that
 *  quotes one of them is quoting this application, not a person. */
const ACCOUNT_BOOKKEEPING: ReadonlySet<string> = new Set([
  'Return request submitted',
  'Additional evidence uploaded',
  'Evidence changed on the case',
  'Evidence removed from the case',
  'Reverse shipment dispatched',
  'Reverse shipment details corrected',
  'Returned item received',
  'Item inspected',
  'Refund executed',
  'Remedy proposed',
  'Remedy accepted',
  'Remedy accepted — case closed',
]);

/**
 * The remedies a record can name. Display nouns live in the catalogue
 * (returnCase.remedyNouns.*) — this set only validates that a stored value is a
 * remedy this client knows, so an unknown server value stays unnamed rather than
 * being dressed up as a known one.
 */
const KNOWN_REMEDIES: ReadonlySet<string> = new Set([
  'full_refund',
  'partial_refund',
  'replacement',
  'repair',
  'reject',
]);

function accountActor(
  actorRole: string,
  viewerRole: 'buyer' | 'seller',
  t: ReturnType<typeof namespaceT>,
): string | null {
  if (actorRole === viewerRole) return t('returnCase.actor.you');
  if (actorRole === 'buyer') return t('returnCase.actor.buyer');
  if (actorRole === 'seller') return t('returnCase.actor.seller');
  if (actorRole === 'operator') return t('returnCase.actor.platform');
  return null;
}

function recordString(metadata: Record<string, unknown>, key: string): string | null {
  const value = metadata[key];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function recordNumber(metadata: Record<string, unknown>, key: string): number | null {
  const value = metadata[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function recordRemedy(value: unknown): ReturnRemedy | null {
  if (typeof value !== 'string' || !KNOWN_REMEDIES.has(value)) return null;
  return value as ReturnRemedy;
}

/**
 * The wording for one transition. The destination is the fact, but the same
 * destination is reached for different reasons, and a line that reads the
 * destination alone gets some of them wrong: a case ended by the buyer is not a
 * case settled, a reference restated is not a parcel sent again, and a case sent to
 * Thryft after a silent seller is not an appeal against a decision.
 */
function accountPhrase(event: ReturnCaseEvent, base: AccountPhrase): AccountPhrase {
  const from = event.fromStatus;
  const to = event.toStatus;

  if (from === to && to === 'reverse_shipped') {
    return {
      acted: 'returnCase.account.special.trackingCorrected.acted',
      unnamed: 'returnCase.account.special.trackingCorrected.unnamed',
      quotable: false,
    };
  }

  if (to === 'evidence_review') {
    const metadata = event.metadata ?? {};
    if (metadata.evidenceRequested === true) {
      // The same destination, reached by the other party, for the opposite reason. A line that
      // read the state here would tell a buyer that photographs had arrived on the day the seller
      // asked for them. The note is quotable because the route put the seller's own words in the
      // record, which is the only thing `quotable` ever means.
      return {
        acted: 'returnCase.account.special.evidenceRequested.acted',
        unnamed: 'returnCase.account.special.evidenceRequested.unnamed',
        quotable: true,
      };
    }
  }

  // An act on the attachments is named from the counts the record carries, whichever
  // state the case was in when it happened. The destination is not the fact here: an
  // attachment taken back off a case at 'requested' moves the case nowhere, and a line
  // that read the state instead of the record told that reader the buyer had asked for
  // the return again. The counts are the routes' own, written in the same transaction
  // as the change (POST .../evidence and DELETE .../evidence/:evidenceId in
  // routes/returns.ts), so they are the record talking.
  const evidenceCounts = event.metadata ?? {};
  const removed = recordNumber(evidenceCounts, 'removedCount');
  if (removed !== null && removed > 0) {
    const added = recordNumber(evidenceCounts, 'addedCount') ?? 0;
    if (added > 0) {
      // A swap keeps both halves of what it did. Length arithmetic would report nothing
      // happening on the day the seller's decision changed shape.
      return {
        acted: 'returnCase.account.special.attachmentsSwapped.acted',
        unnamed: 'returnCase.account.special.attachmentsSwapped.unnamed',
        params: { removed, added },
        quotable: false,
      };
    }
    return {
      acted: 'returnCase.account.special.attachmentsRemoved.acted',
      unnamed: 'returnCase.account.special.attachmentsRemoved.unnamed',
      params: { count: removed },
      quotable: false,
    };
  }

  if (to === 'closed') {
    if (from !== null && RETURN_CASE_WITHDRAWABLE_STATUSES.has(from)) {
      return {
        acted: 'returnCase.account.special.withdrawEnded.acted',
        unnamed: 'returnCase.account.special.withdrawEnded.unnamed',
        quotable: false,
      };
    }
    if (from === 'remedy_proposed') {
      // The route that closes a case from an offer is the reader accepting that no
      // remedy would be offered. Anything else from that state is an acceptance or
      // an escalation, and both are recorded under their own state.
      return {
        acted: 'returnCase.account.special.noRemedyAccepted.acted',
        unnamed: 'returnCase.account.special.noRemedyAccepted.unnamed',
        quotable: false,
      };
    }
    return base;
  }

  if (to === 'appealed') {
    if (from === 'remedy_proposed') {
      return {
        acted: 'returnCase.account.special.remedyDeclined.acted',
        unnamed: 'returnCase.account.special.remedyDeclined.unnamed',
        quotable: true,
      };
    }
    const metadata = event.metadata ?? {};
    const window = recordNumber(metadata, 'responseWindowHours');
    if (recordString(metadata, 'trigger') === 'seller_no_response' && window !== null) {
      // Nothing was decided, so there is no decision to appeal against: the
      // response window the seller is given ran out and the buyer used the step-in.
      return {
        acted: 'returnCase.account.special.stepIn.acted',
        unnamed: 'returnCase.account.phrases.appealed.unnamed',
        quotable: false,
      };
    }
    return base;
  }

  return base;
}

function accountDetail(
  event: ReturnCaseEvent,
  phrase: AccountPhrase,
  t: ReturnType<typeof namespaceT>,
): string | null {
  const metadata = event.metadata ?? {};
  const to = event.toStatus;

  if (to === 'reverse_shipped' && event.fromStatus === to) {
    const replaced = recordString(metadata, 'replacedTrackingNumber');
    const replacedCarrier = recordString(metadata, 'replacedCarrier');
    if (!replaced) return null;
    return t('returnCase.account.detail.replacedTracking', {
      replaced: replacedCarrier ? `${replacedCarrier} ${replaced}` : replaced,
    });
  }

  if (to === 'closed' && event.fromStatus !== null
    && RETURN_CASE_WITHDRAWABLE_STATUSES.has(event.fromStatus)) {
    // The route stores the buyer's own note beside the code they chose. The code is
    // this application's category; the note is the reader's sentence, and only the
    // sentence may be shown as one.
    const note = recordString(metadata, 'note');
    return note ? `“${note}”` : null;
  }

  if (to === 'appealed') {
    const window = recordNumber(event.metadata ?? {}, 'responseWindowHours');
    if (recordString(metadata, 'trigger') === 'seller_no_response' && window !== null) {
      return t('returnCase.account.detail.sellerWindow', { hours: window });
    }
  }

  if (to === 'inspected') {
    // What the seller wrote when they recorded the item is the fact the buyer is
    // waiting on: it is the reason an offer of a partial refund, or no remedy, was
    // made. The record carries it as text the seller typed, so it is quoted as
    // theirs.
    const condition = recordString(metadata, 'condition');
    if (condition) return `“${condition}”`;
  }

  if (!phrase.quotable) return null;
  const reason = typeof event.reason === 'string' ? event.reason.trim() : '';
  if (reason.length < 2 || ACCOUNT_BOOKKEEPING.has(reason)) return null;
  return `“${reason}”`;
}

function offeredRemedy(
  metadata: Record<string, unknown>,
  formatAmount: (amountGbp: number) => string,
  t: ReturnType<typeof namespaceT>,
): { named: string; unnamed: string } | null {
  const remedy = recordRemedy(metadata.remedy);
  const amount = recordNumber(metadata, 'amountGbp');
  const isRefund = metadata.remedy === 'full_refund' || metadata.remedy === 'partial_refund';
  const refundAmount = isRefund && amount !== null ? formatAmount(amount) : null;

  if (remedy === 'reject') {
    return {
      named: t('returnCase.remedyOffer.noRemedy.named'),
      unnamed: t('returnCase.remedyOffer.noRemedy.unnamed'),
    };
  }
  if (remedy !== null) {
    const noun = t(`returnCase.remedyNouns.${remedy}`);
    if (refundAmount !== null) {
      return {
        named: t('returnCase.remedyOffer.nounAmount.named', { noun, amount: refundAmount }),
        unnamed: t('returnCase.remedyOffer.nounAmount.unnamed', { noun, amount: refundAmount }),
      };
    }
    return {
      named: t('returnCase.remedyOffer.nounOnly.named', { noun }),
      unnamed: t('returnCase.remedyOffer.nounOnly.unnamed', { noun }),
    };
  }
  if (amount !== null) {
    const figure = formatAmount(amount);
    return {
      named: t('returnCase.remedyOffer.amountOnly.named', { amount: figure }),
      unnamed: t('returnCase.remedyOffer.amountOnly.unnamed', { amount: figure }),
    };
  }
  return null;
}

/**
 * The account of a return case, newest first.
 *
 * A return is decided by people acting on it, and this application already keeps a
 * full account of those acts: every transition is recorded with who made it, from
 * which state to which, what they said about it, and what the record carried with
 * it — a figure, a remedy, a replaced tracking number, an inspection condition.
 * Both case reads serve it (`GET /return-cases/:id` and
 * `GET /orders/:orderId/return-case`), and both surfaces threw it away. A buyer who
 * was refused could not see why. A seller whose item came back could not see who
 * had confirmed it. A correction to a tracking number, which exists precisely so
 * the other side is not left watching for a parcel under the wrong reference, left
 * no trace anyone could read.
 *
 * So each line states one recorded act and stops there. The subject comes from the
 * row's role, never from a guess about who is likely to have done it, and a role
 * this client has no words for yields a line that names no person. The destination
 * state is the fact, so a state this application cannot name produces no line at
 * all. Money appears only in a line that carries a number — a refund that is
 * "processing" is never stated as money moved, because `remedy_accepted` is an
 * acceptance and not a payment. And the words a person gave are quoted only where
 * the route put their own words in the record; where it wrote a phrase for its own
 * audit, the line says the act and quotes nothing.
 *
 * Newest first, like every other ledger in this app. A reader who opens a case in
 * the middle of a dispute is asking what has just happened to it.
 */
export function describeReturnCaseAccount(
  events: readonly ReturnCaseEvent[] | null | undefined,
  reader: ReturnCaseAccountReader,
): ReturnCaseAccountLine[] {
  const t = namespaceT('orders');
  if (!events || events.length === 0) return [];

  const lines: ReturnCaseAccountLine[] = [];
  for (const event of [...events].reverse()) {
    const base = ACCOUNT_PHRASES[event.toStatus];
    if (!base) continue;

    const phrase = accountPhrase(event, base);
    const metadata = event.metadata ?? {};
    const actor = accountActor(event.actorRole, reader.viewerRole, t);

    let acted = t(phrase.acted, phrase.params);
    let unnamed = t(phrase.unnamed, phrase.params);

    if (event.toStatus === 'requested') {
      const amount = recordNumber(metadata, 'requestedAmountGbp');
      if (amount !== null) {
        const figure = reader.formatAmount(amount);
        acted = t('returnCase.account.requestedAmount.acted', { amount: figure });
        unnamed = t('returnCase.account.requestedAmount.unnamed', { amount: figure });
      }
    } else if (event.toStatus === 'remedy_proposed') {
      const offered = offeredRemedy(metadata, reader.formatAmount, t);
      if (offered) {
        acted = offered.named;
        unnamed = offered.unnamed;
      }
    } else if (event.toStatus === 'remedy_accepted') {
      const remedy = recordRemedy(metadata.remedy);
      if (remedy === 'reject') {
        acted = t('returnCase.account.special.noRemedyAccepted.acted');
        unnamed = t('returnCase.account.special.noRemedyAccepted.unnamed');
      } else if (remedy !== null) {
        const noun = t(`returnCase.remedyNouns.${remedy}`);
        acted = t('returnCase.account.acceptedNoun.acted', { noun });
        unnamed = t('returnCase.account.acceptedNoun.unnamed', { noun });
      }
    }

    const detail = accountDetail(event, phrase, t);
    const when = formatFullDateTime(event.createdAt);
    const spokenParts = [actor ? `${actor} ${acted}` : unnamed];
    if (detail) spokenParts.push(detail.replace(/\.$/, ''));
    if (when) spokenParts.push(when);

    lines.push({
      id: event.id,
      text: actor ? `${actor} ${acted}` : unnamed,
      detail,
      spoken: spokenParts.join('. '),
      at: formatRelativeTime(event.createdAt) || null,
    });
  }

  return lines;
}

/**
 * The entitlement a return rests on, said out loud.
 *
 * `return_cases.basis` is decided when the case is opened (backend
 * src/routes/returns.ts:1076-1086): 'protection' only when the order carried a
 * buyer protection fee, 'statutory' when it did not, 'voluntary' for a seller's
 * own declared policy. Both case reads serve it, the Seller Hub's open-return row
 * carries it, and not one surface in this app has ever said a word about it — so
 * the only person who has to decide a return has been deciding without the fact
 * that says what the decision is being taken under. Declining a return the buyer
 * paid for protection on is a different act from declining one that rests on
 * general rights, and the screen gave the seller no way to know which they were
 * doing.
 *
 * The sentence is a copy of that row and nothing more: it does not promise an
 * outcome, a coverage amount or an obligation, because the record states an
 * entitlement, not a verdict. A basis this client has no wording for renders
 * nothing — the server's vocabulary can outgrow this one, and when it does the
 * honest surface is the silent one.
 *
 * Stated while the validity of the return itself is what is in play. Once the party
 * who could have contested it has accepted the return — the item is on its way back,
 * received, inspected, a remedy has been offered, agreed or paid
 * (RETURN_CASE_POSTED_STATUSES)
 * — what remains in dispute is the remedy, not the return, and the surface's job at
 * those stages is the delivery and the money. A case that was requested, is waiting
 * on evidence, was declined, was appealed or has been closed is still a case somebody
 * is reading a decision in, so the entitlement stays there.
 */
/** The reason a return was opened, named from the category the record holds. */
export interface ReturnCaseReasonLine {
  readonly code: string;
  /** What the category is called, in the words every surface of this product uses for
   *  it — the same strings the merchant dashboard's picker has always shown. */
  readonly label: string;
  /** One line saying what the category means, so a name is never the only thing a
   *  reader is given. */
  readonly guidance: string;
}

/**
 * The reason a return was raised, stated from the category the case record carries.
 *
 * `return_cases.reason` used to hold whatever a client put there: the creation route
 * accepted free text, the dashboard sent a category id from its own picker, and this app
 * sent the literal string 'return' for every case it opened. That is why no surface could
 * say what a case was about — the field that exists to say it said the same thing about a
 * damaged item and a wrong size. The categories are now the server's (RETURN_REQUEST_REASONS
 * in backend src/routes/returns.ts, validated by z.enum), mirrored here the way the
 * withdrawal vocabulary already is, so one case is not named differently by two clients.
 *
 * This is not a summary of the buyer's account and never replaces it: what they wrote is a
 * separate column and is quoted by describeReturnCaseStatement. A category names what a
 * case is about; a person's sentence is what happened. Both are shown because they are
 * different facts.
 *
 * Fail-closed on a value this list does not name. A case opened before the taxonomy exists
 * keeps whatever it was given, and a surface that dressed that up as a category would be
 * claiming a thing the record never said (§11) — so it says nothing here and lets the
 * buyer's own words carry the section.
 */
const RETURN_CASE_REASON_LABELS: Partial<Record<string, { label: string; guidance: string }>> =
  Object.fromEntries(
    RETURN_REQUEST_OPTIONS.map((option) => [
      option.code,
      { label: option.label, guidance: option.guidance },
    ]),
  );

export function describeReturnCaseReason(
  caseFacts: Pick<ReturnCase, 'reason'>,
): ReturnCaseReasonLine | null {
  const t = namespaceT('orders');
  const code = typeof caseFacts.reason === 'string' ? caseFacts.reason.trim() : '';
  if (code.length === 0) return null;
  const named = RETURN_CASE_REASON_LABELS[code];
  if (!named) return null;
  return {
    code,
    label: t(`returnCase.reasons.${code}.label`, { defaultValue: named.label }),
    guidance: t(`returnCase.reasons.${code}.guidance`, { defaultValue: named.guidance }),
  };
}

/**
 * What a case's reason asked for as evidence, and what the case actually holds.
 *
 * The requirement is the server's, not this client's: RETURN_REQUEST_MEDIA_REQUIREMENTS in
 * backend src/routes/returns.ts states the minimum each kind of claim turns on, and
 * evidenceExpectationForReason puts it on every case read. That is the shape the reference
 * uses too — eBay's return evidence module carries `minimumPhotosRequired` as a nullable
 * Integer beside `photoRequiredReturnReasons` and a message for the case that is short of it
 * (ev_105b4798c0680bd2fe23bad7824b68cb560be405dfa607c80b5a11b1b379) — and it matters here
 * because this app's own screen used to hold the policy locally and had it backwards: a
 * return was recorded as needing no photographs at all, so every return the app opened
 * carried none, while a complaint about the same damage was shown a picker.
 *
 * Null, deliberately, in three cases: the reason asks for nothing, the reason is one this
 * client cannot read, or the read predates the field. All three leave a surface with nothing
 * true to say about a shortfall, and it says nothing (§11). Null also when the case has what
 * its reason asked for — a case that is not short of evidence has nothing to report about
 * evidence.
 */
export interface ReturnCaseEvidenceShortfall {
  readonly minimumCount: number;
  readonly attachedCount: number;
  readonly shortBy: number;
  /** Stated as what the record holds, never as a prediction about how the case ends. */
  readonly line: string;
}

export function describeReturnCaseEvidenceShortfall(
  caseFacts: Pick<ReturnCase, 'evidenceExpectation' | 'evidence'>,
): ReturnCaseEvidenceShortfall | null {
  const expectation = caseFacts.evidenceExpectation;
  if (!expectation || typeof expectation.minimumCount !== 'number' || expectation.minimumCount <= 0) {
    return null;
  }
  const attached = Array.isArray(caseFacts.evidence) ? caseFacts.evidence.length : 0;
  if (attached >= expectation.minimumCount) return null;
  const minimum = expectation.minimumCount;
  const t = namespaceT('orders');
  return {
    minimumCount: minimum,
    attachedCount: attached,
    shortBy: minimum - attached,
    line: t('returnCase.evidenceShortfall.line', {
      minimum,
      unit: t(`returnCase.evidenceShortfall.unit_${minimum === 1 ? 'one' : 'other'}`),
      attached,
      aux: t(`returnCase.evidenceShortfall.aux_${attached === 1 ? 'one' : 'other'}`),
    }),
  };
}

const RETURN_CASE_ENTITLEMENT_LINES: Record<ReturnBasis, string> = {
  protection:
    'Buyer protection was paid for on this order, and this return was opened under it.',
  statutory:
    'This return rests on statutory rights — no buyer protection was paid on the order.',
  voluntary: 'This return was opened under the seller’s own returns policy.',
};

export function describeReturnCaseEntitlement(
  caseFacts: Pick<ReturnCase, 'basis' | 'status'>,
): string | null {
  const t = namespaceT('orders');
  if (RETURN_CASE_POSTED_STATUSES.has(caseFacts.status)) return null;
  // Widened on purpose: the lookup must stay total for a basis this client has
  // never been told about, and an unknown one states nothing.
  const lines: Partial<Record<ReturnBasis, string>> = RETURN_CASE_ENTITLEMENT_LINES;
  const english = lines[caseFacts.basis];
  if (english === undefined) return null;
  return t(`returnCase.entitlement.${caseFacts.basis}`, { defaultValue: english });
}

/** One buyer's own account of the item, attributed and quoted as theirs. */
export interface ReturnCaseStatementLine {
  readonly attribution: string;
  readonly quote: string;
  readonly spoken: string;
}

/**
 * The buyer's own words about the item, which is what a return case is being
 * decided on.
 *
 * `return_cases.description` is written once, by POST /orders/:orderId/return-case,
 * and never rewritten — it is the statement the seller is answering and the one the
 * buyer themselves submitted, and no surface has ever shown it to either of them.
 * Attribution is part of the fact, so the wording names who wrote it and when they
 * wrote it, and it changes with the reader: the same record reads as "You wrote…" to
 * the person who wrote it and as "The buyer wrote…" to the person deciding.
 *
 * The words are not summarised, categorised or smoothed into a claim basis; the
 * claim grammar (resolveReturnCaseClaim) already does that job for the money, and a
 * person's sentence is not a field. What is said here is only that someone wrote
 * this, and then what they wrote. A surface that shows less of it says so by cutting
 * it short in front of the reader, with the ellipsis doing the telling.
 */
export function describeReturnCaseStatement(
  caseFacts: Pick<ReturnCase, 'description'>,
  viewerRole: 'buyer' | 'seller',
): ReturnCaseStatementLine | null {
  const t = namespaceT('orders');
  const text = (caseFacts.description ?? '').trim();
  if (text.length === 0) return null;
  const attribution = t(
    viewerRole === 'buyer' ? 'returnCase.statement.youWrote' : 'returnCase.statement.buyerWrote',
  );
  return {
    attribution,
    quote: `“${text}”`,
    spoken: `${attribution}. ${text}.`,
  };
}

/**
 * Names one attachment on a case, for a reader who cannot see it.
 *
 * Only the buyer may attach evidence to a return case — the server answers 403 with
 * "Only the buyer can upload evidence" (src/routes/returns.ts:1285-1289) — so the
 * attribution here is the server's rule, not an assumption about who is in the
 * picture. The ordinal and total are said because a list of thumbnails is not a
 * count to anyone reading it out, and because a tile that failed to load must still
 * be a known tile. "Attachment" rather than "photo": the column holds verified media
 * URLs, and this app's own evidence flow accepts documents and video as well.
 */
export function returnCaseEvidenceLabel(
  index: number,
  total: number,
  viewerRole: 'buyer' | 'seller',
): string {
  const t = namespaceT('orders');
  return t(
    viewerRole === 'buyer' ? 'returnCase.evidenceLabel.youAdded' : 'returnCase.evidenceLabel.buyerAdded',
    { index: index + 1, total },
  );
}

/**
 * The label for the control that takes one of those attachments back off the case.
 *
 * Named by ordinal and total for the same reason the attachment itself is: a reader who cannot
 * see the strip has no way to know which of several things a control acts on, and a control
 * that says "remove" without saying what it removes is an instruction with no object. The verb
 * says "off this return" rather than "delete" because nothing is deleted from the record's
 * history — the case keeps the account line saying the attachment was taken off, which is what
 * the seller is told (§11: the label must match what actually happens).
 *
 * Only the buyer ever sees this control, because only the buyer may change a case's evidence
 * (returns.ts answers anyone else 403), so there is no second wording for a seller's point of
 * view and inventing one would be describing a control that does not exist.
 */
export function returnCaseEvidenceRemoveLabel(index: number, total: number): string {
  const t = namespaceT('orders');
  return t('returnCase.evidenceRemove', { index: index + 1, total });
}

/** One attachment, in the position the case record holds it in, with the words a
 *  surface is allowed to say about it. `id` is the record's own identity for the
 *  attachment (return_case_evidence.id), and it is what a removal control acts
 *  with: the tile a reader pointed at and the row the server will take off are
 *  then the same thing by construction, not by position-matching — which is what
 *  a flat array could not promise when one address appeared on a case twice. */
export interface ReturnCaseEvidenceAttachment {
  readonly id: string;
  readonly uri: string;
  readonly index: number;
  readonly total: number;
  /** The label for this one attachment, already named for the reader looking at it. */
  readonly label: string;
  /** Whether the record's own URI says this is a moving picture. */
  readonly isVideo: boolean;
}

/**
 * The attachments a buyer added to a case, resolved once so that the row of tiles,
 * the full-size viewer and the words on both cannot disagree.
 *
 * A surface that filtered this list its own way would be deciding what the buyer
 * submitted: a blank entry is not an attachment, so it goes; a repeat is a repeat in
 * the record, so it stays, because a surface that silently de-duplicates tells the
 * reader the buyer sent fewer things than they sent. The ordinal and total travel
 * with each entry for the same reason a tracking number is stated complete — the
 * count is part of what the attachment means.
 *
 * `isVideo` comes from the app's own URI rule (utils/media.ts isVideoUri), the same
 * rule the media viewer uses to decide what it is playing, so no surface labels a
 * moving picture a photograph. eBay's evidence module reaches the same conclusion
 * through `ReturnPhotoModuleTransformer`, which hands the cells an
 * `imageLoaderFactory` and a `returnMediaGalleryComposeEvent` (its own
 * AfterSalesMediaGalleryComposeEvent) rather than leaving each cell to guess.
 */
export function describeReturnCaseEvidence(
  caseFacts: Pick<ReturnCase, 'evidence'>,
  viewerRole: 'buyer' | 'seller',
): ReturnCaseEvidenceAttachment[] {
  const items = (caseFacts.evidence ?? []).filter(
    (item) =>
      item !== null
      && typeof item.mediaUrl === 'string'
      && item.mediaUrl.trim().length > 0,
  );
  const total = items.length;
  return items.map((item, index) => ({
    id: item.id,
    uri: item.mediaUrl,
    index,
    total,
    label: returnCaseEvidenceLabel(index, total, viewerRole),
    isVideo: isVideoUri(item.mediaUrl),
  }));
}

/**
 * The most attachments one return case will hold.
 *
 * This is the server's number, not a product rule this application invented: both of
 * its contracts cap the list at 20 — `evidenceMediaUrls: z.array(z.string().url()).max(20)`
 * at creation and the same `.max(20)` on an append (backend
 * src/routes/returns.ts:976 and :1249). A surface that offered more room than the
 * record has would offer a submission the record refuses, and the reader would learn
 * the limit by being turned away. services/supportEvidence.ts documents the same
 * convention for the tighter ticket cap, and the server re-checks it on every write
 * regardless of what is stated here.
 *
 * eBay's evidence module carries the ceiling in the same place the control is
 * rendered: `aftersales.rtn.wiremodel.PhotoModule` holds `maximumPhotosAllowed`,
 * `minimumPhotosRequired`, `photoInstruction` and `photoRequiredReturnReasons`
 * (ev_105b4798c0680bd2fe23bad782d6824b68cb560be405dfa607c80b5a11b1b379) — the
 * limit is known to the thing that picks the photographs, not discovered at submit.
 * What that reference has and this application does not is a *minimum* per reason:
 * the server here states no expected count, so nothing here says one (§11).
 */
export const RETURN_CASE_EVIDENCE_LIMIT = 20;

/** The states the server accepts an append in — the same two the route checks
 *  (returns.ts:1292-1294). Evidence belongs to a case whose facts are still the
 *  buyer's to change. */
export const RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES: ReadonlySet<ReturnCaseStatus> =
  DOMAIN_EVIDENCE_ACCEPTING;

/** How much room a case has left, and whether this reader is the one who may use it. */
export interface ReturnCaseEvidenceRoom {
  /** How many more attachments this case will still take. */
  readonly room: number;
  /** Whether a control should be offered at all. */
  readonly canAdd: boolean;
  /** Whether this reader may take an attachment back off the case. The window is the same one
   *  the append route accepts, and the condition is the record's own: a case holding nothing
   *  has nothing to take off it, however much room it has. */
  readonly canEdit: boolean;
}

/**
 * The room a case still has for attachments, and whether this reader may use it.
 *
 * Both halves are the server's rules, read from the record's own facts: only the
 * buyer can add an attachment or take one back (returns.ts answers anyone else 403 on
 * both routes — "Only the buyer can upload evidence", "Only the buyer can change
 * evidence on this case"), and only while the case is at `requested` or
 * `evidence_review`. The arithmetic is
 * the server's too — capacity is counted from the rows as stored, because that is what the
 * server counts (returns.ts, RETURN_CASE_EVIDENCE_LIMIT, which the route enforces against
 * the attachments the case will hold rather than against one request), while the tiles a reader sees
 * are counted by describeReturnCaseEvidence, which drops entries that are not attachments.
 * Those two numbers are allowed to differ, and neither is used for the other's job.
 *
 * A reader who cannot change anything, or a case in a state the record will not accept an edit
 * in, returns null rather than a room of zero: `ReturnCaseActions` renders the append control
 * from this, so a null here is what keeps a control that the record would refuse off the
 * surface (§11) — a button that only ever produces an error is the defect that section names.
 * A case that is full returns a room of zero with canAdd false: it has nothing left to take,
 * and it can still have something taken off it, which is a different question with a different
 * answer.
 */
export function describeReturnCaseEvidenceRoom(
  caseFacts: Pick<ReturnCase, 'status' | 'evidence'>,
  viewerRole: 'buyer' | 'seller',
): ReturnCaseEvidenceRoom | null {
  if (viewerRole !== 'buyer') return null;
  if (!RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES.has(caseFacts.status)) return null;

  const held = Array.isArray(caseFacts.evidence) ? caseFacts.evidence.length : 0;
  const room = Math.max(0, RETURN_CASE_EVIDENCE_LIMIT - held);
  return { room, canAdd: room > 0, canEdit: held > 0 };
}

/**
 * A request for more evidence that this record is still waiting on.
 *
 * The state a case sits in while its evidence is being gathered - 'evidence_review' - is named
 * for a request, and until POST /return-cases/:id/evidence-request existed the only thing that
 * could reach it was the buyer uploading. So the state described a request this application could
 * not make, while the same record already stated to both parties that the case was short of what
 * its reason asks for. A shortfall with no verb beside it is the mirror of a control that only
 * produces a refusal: the seller is told the case is thin and is offered Approve or Decline,
 * which are the two answers that do not need the evidence.
 *
 * The reference keeps that request inside the case rather than in a message thread.
 * aftersales.rtn.wiremodel.ReturnCommentModule carries a comment as a field group with headings
 * naming what each comment is for - commentContent, commentSubHeadingMap,
 * getAdditionalCommentsSubHeadingMap() (ev_31cf4d837968d8789082e5348c597d8f0913e7563c6f92e56f3eaa3790ae8d24) -
 * and aftersales.rtn.wiremodel.MessageSummaryModule puts the exchange (comments) beside the
 * case's own document (document: SummaryCardDisplay) on the return surface itself
 * (ev_86771c4e93dfcad7cdeae2ddf019ac52fcbe9c0eb0994dac2c34b3bcd39a6bb5), both verified against
 * the shipped base.apk and recorded in .flagship/w189/rea-return-comment-and-message.txt.
 * Thryftverse has no comment thread on a return case; what it has is an account of every act on
 * the case, and the ask is one of those acts, so that is where it is read from.
 *
 * Outstanding, here, means exactly one thing and it is the record's: the most recent act on this
 * case - read in the same order the account reads it - is the request, and the case is still in a
 * state where evidence can change. Anything done after it answers it: an upload, an attachment
 * taken back, a decision, an escalation, the buyer ending their own return. That is a blunt rule,
 * and it is the honest one available without a table of requests: a case that has moved on is not
 * waiting for anything, and a surface is not allowed to keep asking a buyer for something the
 * record shows somebody has already acted on (§11). A per-request record with its own resolution
 * is what would replace this, and it needs the same evidence identity the removal control needs.
 */
export interface ReturnCaseEvidenceAsk {
  /** What the seller said they need, quoted as theirs. Null only where the record holds the ask
   *  without a note, which the route does not accept. */
  readonly note: string | null;
  /** One sentence about the outstanding request, worded to the reader in front of it - the same
   *  attribution describeReturnCaseStatement uses, so the person who asked is named as the person
   *  who asked. */
  readonly line: string;
}

/** What a surface has been given about a case's record, for the one question "is a request for
 *  more evidence still standing on this case". A case read carries the events; a list of cases
 *  does not read each case's events and carries the server's answer to this same question on the
 *  row instead (backend routes/returns.ts, returnCaseEvidenceAskOpenSql, surfaced as
 *  listContext.evidenceRequested and returnCase.evidenceRequested). Neither field is a guess about
 *  intent, and neither is present when the read did not ask. */
export interface ReturnCaseEvidenceRecord {
  readonly events?: readonly ReturnCaseEvent[] | null;
  readonly stated?: unknown;
}

/**
 * Whether a request for more evidence is standing on this case unanswered.
 *
 * The same rule as the server's, from whichever part of the record this surface was given. The
 * events win where they exist, because they are the record and they are the only place what was
 * asked is written; where a surface has only the row-level answer the server computed, that answer
 * is used as given. Both readings are "the most recent act on the case is the request", not "a
 * request was once made": an attachment added afterwards answers it, and so does a decision.
 *
 * A case outside the window in which evidence can still change it (RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES)
 * has no outstanding request, whatever its events say, because there is nothing left for one to
 * ask for - which is the same bound both evidence routes enforce.
 *
 * No evidence, no claim: a surface holding neither is told false, and renders nothing.
 */
export function returnCaseEvidenceAskOutstanding(
  caseFacts: Pick<ReturnCase, 'status'>,
  record: ReturnCaseEvidenceRecord,
): boolean {
  if (!RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES.has(caseFacts.status)) return false;
  const events = record.events;
  if (Array.isArray(events) && events.length > 0) {
    const last = events[events.length - 1];
    return Boolean(last) && (last?.metadata ?? {}).evidenceRequested === true;
  }
  return record.stated === true;
}

export function describeReturnCaseEvidenceAsk(
  caseFacts: Pick<ReturnCase, 'status'>,
  events: readonly ReturnCaseEvent[] | null | undefined,
  viewerRole: 'buyer' | 'seller',
): ReturnCaseEvidenceAsk | null {
  const t = namespaceT('orders');
  if (!Array.isArray(events) || events.length === 0) return null;
  if (!returnCaseEvidenceAskOutstanding(caseFacts, { events })) return null;

  const last = events[events.length - 1];
  const raw = typeof last?.reason === 'string' ? last.reason.trim() : '';
  const note = raw.length > 0 ? raw : null;
  const asked = t(
    viewerRole === 'seller' ? 'returnCase.evidenceAsk.youAsked' : 'returnCase.evidenceAsk.sellerAsked',
  );
  return {
    note,
    line: note
      ? t('returnCase.evidenceAsk.lineWithNote', { asked, note })
      : t('returnCase.evidenceAsk.linePlain', { asked }),
  };
}
