import type { OrderVerificationRecord } from '../../services/commerceApi';
import { namespaceT } from '../../i18n/i18n';

/**
 * Why the buyer-decision actions are (or are not) offered.
 *
 * The backend opens the decision only while a `differs_*` verdict is recorded
 * and its window is still open; it answers 409 VERIFICATION_NO_WINDOW
 * otherwise. The client must reach the same verdict locally so the buttons are
 * never shown for a window the server has already closed (silence at the
 * deadline auto-refunds, which is not a decision the buyer can undo).
 */
export type VerificationDecisionReason =
  | 'no_record'
  | 'no_verdict'
  | 'not_differs'
  | 'already_decided'
  | 'window_closed'
  | 'open';

export interface VerificationDecisionAvailability {
  reason: VerificationDecisionReason;
  /** True only when both actions may be sent. */
  available: boolean;
  /** ISO deadline for the decision, when one is open or just closed. */
  dueAt: string | null;
  title: string | null;
  detail: string | null;
}

const DIFFERS_VERDICTS: ReadonlySet<string> = new Set(['differs_acceptable', 'differs_drastically']);

function hoursLeft(dueAt: string, now: number): number {
  return Math.max(0, Math.ceil((Date.parse(dueAt) - now) / (60 * 60 * 1000)));
}

/**
 * @param record verification record, or null when the order has none
 * @param now epoch ms — injected so the window boundary is testable
 */
export function orderVerificationDecisionAvailability(
  record: OrderVerificationRecord | null,
  now: number
): VerificationDecisionAvailability {
  // Resolved at call time, not module scope — a locale change must reach the
  // next render, not the first import (see i18n/i18n.ts namespaceT contract).
  const t = namespaceT('orders');
  if (!record) {
    return { reason: 'no_record', available: false, dueAt: null, title: null, detail: null };
  }
  if (!record.verdict) {
    return { reason: 'no_verdict', available: false, dueAt: record.buyerDecisionDueAt, title: null, detail: null };
  }
  if (!DIFFERS_VERDICTS.has(record.verdict)) {
    return { reason: 'not_differs', available: false, dueAt: record.buyerDecisionDueAt, title: null, detail: null };
  }
  if (record.buyerDecision) {
    const decided = record.buyerDecision === 'refund_requested'
      ? t('verification.decidedRefund')
      : t('verification.decidedAccept');
    return {
      reason: 'already_decided',
      available: false,
      dueAt: record.buyerDecisionDueAt,
      title: t('verification.decidedTitle'),
      detail: decided,
    };
  }
  // A differs_* verdict with no deadline is still decidable: the server only
  // refuses at the boundary, and inventing a deadline would be a false clock.
  if (record.buyerDecisionDueAt && Date.parse(record.buyerDecisionDueAt) <= now) {
    return {
      reason: 'window_closed',
      available: false,
      dueAt: record.buyerDecisionDueAt,
      title: t('verification.windowClosedTitle'),
      detail: t('verification.windowClosedDetail'),
    };
  }

  const dueAt = record.buyerDecisionDueAt;
  const title = record.verdict === 'differs_drastically'
    ? t('verification.differsDrasticTitle')
    : t('verification.differsSlightTitle');
  const windowText = dueAt
    ? t('verification.windowDetailHours', { hours: hoursLeft(dueAt, now) })
    : t('verification.windowDetail');
  const notes = (record.verdictNotes ?? '').trim();
  return {
    reason: 'open',
    available: true,
    dueAt,
    title,
    detail: notes ? `${notes} ${windowText}` : windowText,
  };
}
