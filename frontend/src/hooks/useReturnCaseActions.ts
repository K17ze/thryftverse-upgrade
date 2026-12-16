/**
 * useReturnCaseActions — the one place a return-case transition is dispatched.
 *
 * Every control `ReturnCaseActions` renders maps 1:1 to a backend route in
 * routes/returns.ts. Those calls belonged to one screen, so a second surface
 * that wanted the same actions would have had to copy sixty lines of switch
 * statements and the copy would drift the first time a transition changed. This
 * is the owner of that switch: what each transition costs, what it says when the
 * server accepts it, and what it says when the server refuses.
 *
 * The wording lives here and the presentation does not. `run` answers with an
 * outcome carrying the message; a page beside an order puts it in a toast, a
 * sheet puts it in itself, and neither invents a success the server did not give.
 * On refusal the message is the server's own — a case whose item is already on
 * its way back is not the buyer's to end, and no surface here explains a rule it
 * did not decide.
 *
 * What each surface re-reads after an accepted transition stays with that
 * surface, through `onAccepted`. This hook does not guess at another screen's
 * cache.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { isMutationOutcomeUnknown, parseApiError } from '../lib/apiClient';
import { useConnectivity } from './useConnectivity';
import {
  acceptReturnRemedy,
  appealReturnCase,
  confirmReturnReceipt,
  provideReturnShipment,
  proposeReturnRemedy,
  recordReturnInspection,
  rejectReturnRemedy,
  removeReturnCaseEvidence,
  respondToReturnCase,
  requestReturnCaseEvidence,
  submitReturnEvidence,
  withdrawReturnCase,
} from '../services/returnsApi';
import type { ReturnCaseAction } from '../components/orders/ReturnCaseActions';

export interface ReturnCaseActionOutcome {
  /** The server accepted the transition. */
  ok: boolean;
  /**
   * The transition was sent but its answer was lost — a dropped response, a
   * 5xx, or no answer at all (§37.7). Meaningful only when `ok` is false:
   * some of these gates move money (a remedy acceptance queues a refund
   * execution), so the outcome is never rendered as a refusal (the server
   * may have committed) and never as a success (no evidence yet). The
   * caller's case re-read is the resolution.
   */
  unknown?: boolean;
  /** The server's wording on refusal; the accepted copy otherwise; the
   *  pending line when the outcome is unknown. */
  message: string;
}

export interface UseReturnCaseActionsOptions {
  /** Runs after the server accepted the transition. */
  onAccepted?: (action: ReturnCaseAction) => void | Promise<void>;
}

export interface UseReturnCaseActionsResult {
  /** True while a transition request is in flight. Controls rendered from
   *  ReturnCaseActions take this as their busy state. */
  isSubmitting: boolean;
  run: (returnCaseId: string, action: ReturnCaseAction) => Promise<ReturnCaseActionOutcome>;
}

export function useReturnCaseActions(
  options: UseReturnCaseActionsOptions = {},
): UseReturnCaseActionsResult {
  const { t } = useAppTranslation('orders');
  const [isSubmitting, setIsSubmitting] = useState(false);
  // The device's own answer about the wire — the input the unknown-outcome
  // classification reads (the wallet family threads it through identically).
  const { isOffline } = useConnectivity();
  const isMountedRef = useRef(true);
  // The guard a disabled control cannot be trusted to provide on its own: two
  // surfaces, or one surface pressed twice, must not send two transitions of the
  // same case at the same moment.
  const inFlightRef = useRef(false);
  const onAcceptedRef = useRef(options.onAccepted);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    onAcceptedRef.current = options.onAccepted;
  }, [options.onAccepted]);

  const run = useCallback(async (
    returnCaseId: string,
    action: ReturnCaseAction,
  ): Promise<ReturnCaseActionOutcome> => {
    if (inFlightRef.current) {
      return { ok: false, message: t('returnCase.outcome.busy') };
    }

    inFlightRef.current = true;
    setIsSubmitting(true);
    try {
      let message = '';
      switch (action.type) {
        case 'decision':
          await respondToReturnCase(returnCaseId, {
            decision: action.decision,
            reason: action.reason,
          });
          message = action.decision === 'approved'
            ? t('returnCase.outcome.decisionApproved')
            : t('returnCase.outcome.decisionDeclined');
          break;
        case 'reverse_shipment': {
          const shipment = await provideReturnShipment(returnCaseId, {
            carrier: action.carrier,
            trackingNumber: action.trackingNumber,
            labelUrl: action.labelUrl,
          });
          // A first recording and a correction are submitted from the same form, and
          // a call that changed nothing is submitted from it just as easily. What
          // the record says it took is what the reader is told.
          message = shipment.decision === 'correct'
            ? t('returnCase.outcome.trackingCorrected')
            : shipment.decision === 'unchanged'
              ? t('returnCase.outcome.trackingUnchanged')
              : t('returnCase.outcome.trackingAdded');
          break;
        }
        case 'receipt':
          await confirmReturnReceipt(returnCaseId);
          message = t('returnCase.outcome.markedReceived');
          break;
        case 'inspection':
          await recordReturnInspection(returnCaseId, {
            notes: action.notes,
            condition: action.condition,
          });
          message = t('returnCase.outcome.inspectionRecorded');
          break;
        case 'remedy':
          await proposeReturnRemedy(returnCaseId, {
            remedy: action.remedy,
            amountGbp: action.amountGbp,
            notes: action.notes,
          });
          message = t('returnCase.outcome.remedyProposed');
          break;
        case 'remedy_accept':
          await acceptReturnRemedy(returnCaseId);
          message = t('returnCase.outcome.remedyAccepted');
          break;
        case 'remedy_reject':
          await rejectReturnRemedy(returnCaseId, action.reason);
          message = t('returnCase.outcome.remedyDeclinedReview');
          break;
        case 'appeal':
          await appealReturnCase(returnCaseId, action.reason);
          message = t('returnCase.outcome.appealSubmitted');
          break;
        case 'withdraw':
          // The buyer ending their own request. On success the case is closed and
          // the seller has been told; on refusal the server's own wording is what
          // shows.
          await withdrawReturnCase(returnCaseId, action.reason, action.note);
          message = t('returnCase.outcome.withdrawn');
          break;
        case 'evidence': {
          // Verified upload URLs only — the file picker's own states gate what a
          // caller can put in this action, and the server re-validates the window and
          // the room. This route appends, and nothing else, so the line can state the
          // one thing it is true to state. The state the case ends in is the server's
          // answer, which the caller re-reads.
          await submitReturnEvidence(returnCaseId, action.urls);
          message = t('returnCase.outcome.evidenceAdded');
          break;
        }
        case 'evidence-remove': {
          // One named attachment off the buyer's own case. The wording says which thing
          // it did — the record's answer is about that id, so a line about "the
          // attachments" would describe a change the reader did not make — and it stops
          // there: the route leaves the case's state and its other attachments where
          // they were, so claiming anything more would be a claim this call did not earn.
          await removeReturnCaseEvidence(returnCaseId, action.evidenceId);
          message = t('returnCase.outcome.evidenceRemoved');
          break;
        }
        case 'evidence-request': {
          // The seller's own request, recorded as their stated act. The note they wrote is what
          // the case's account quotes back as theirs and what the buyer's surface shows them, so
          // this line only states what the record now holds: it does not repeat the note, and it
          // claims no more than the notice the transition emits with it, which is the same basis
          // the withdrawal line above already speaks from.
          await requestReturnCaseEvidence(returnCaseId, action.note);
          message = t('returnCase.outcome.evidenceRequested');
          break;
        }
      }

      await onAcceptedRef.current?.(action);
      return { ok: true, message };
    } catch (error) {
      const parsed = parseApiError(error);
      if (isMutationOutcomeUnknown(parsed, isOffline)) {
        // §37.7 — the transition was sent but its answer was lost. The case
        // may have moved (and some of these gates queue money): the outcome
        // is pending, never a refusal and never a success. The routes are
        // status-guarded, so a replay cannot double-transition — the caller's
        // case re-read is what resolves the ambiguity to the record's truth.
        return { ok: false, unknown: true, message: t('returnCase.outcome.unknown') };
      }
      return { ok: false, unknown: false, message: parsed.message };
    } finally {
      inFlightRef.current = false;
      if (isMountedRef.current) setIsSubmitting(false);
    }
  }, [t, isOffline]);

  return { run, isSubmitting };
}
