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
import { parseApiError } from '../lib/apiClient';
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

export type ReturnCaseActionOutcome =
  | { ok: true; message: string }
  | { ok: false; message: string };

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
  const [isSubmitting, setIsSubmitting] = useState(false);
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
      return { ok: false, message: 'Already sending — one action at a time.' };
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
          message = action.decision === 'approved' ? 'Return approved.' : 'Return declined.';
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
            ? 'Return tracking corrected.'
            : shipment.decision === 'unchanged'
              ? 'That is already the tracking on this return.'
              : 'Return tracking added.';
          break;
        }
        case 'receipt':
          await confirmReturnReceipt(returnCaseId);
          message = 'Return marked as received.';
          break;
        case 'inspection':
          await recordReturnInspection(returnCaseId, {
            notes: action.notes,
            condition: action.condition,
          });
          message = 'Inspection recorded.';
          break;
        case 'remedy':
          await proposeReturnRemedy(returnCaseId, {
            remedy: action.remedy,
            amountGbp: action.amountGbp,
            notes: action.notes,
          });
          message = 'Remedy proposed to the buyer.';
          break;
        case 'remedy_accept':
          await acceptReturnRemedy(returnCaseId);
          message = 'Remedy accepted.';
          break;
        case 'remedy_reject':
          await rejectReturnRemedy(returnCaseId, action.reason);
          message = 'Declined — Thryft will review this case.';
          break;
        case 'appeal':
          await appealReturnCase(returnCaseId, action.reason);
          message = 'Appeal submitted — Thryft will review this case.';
          break;
        case 'withdraw':
          // The buyer ending their own request. On success the case is closed and
          // the seller has been told; on refusal the server's own wording is what
          // shows.
          await withdrawReturnCase(returnCaseId, action.reason, action.note);
          message = 'Return withdrawn. The seller has been told.';
          break;
        case 'evidence': {
          // Verified upload URLs only — the file picker's own states gate what a
          // caller can put in this action, and the server re-validates the window and
          // the room. This route appends, and nothing else, so the line can state the
          // one thing it is true to state. The state the case ends in is the server's
          // answer, which the caller re-reads.
          await submitReturnEvidence(returnCaseId, action.urls);
          message = 'Evidence added to this return.';
          break;
        }
        case 'evidence-remove': {
          // One named attachment off the buyer's own case. The wording says which thing
          // it did — the record's answer is about that id, so a line about "the
          // attachments" would describe a change the reader did not make — and it stops
          // there: the route leaves the case's state and its other attachments where
          // they were, so claiming anything more would be a claim this call did not earn.
          await removeReturnCaseEvidence(returnCaseId, action.evidenceId);
          message = 'That attachment is no longer on this return.';
          break;
        }
        case 'evidence-request': {
          // The seller's own request, recorded as their stated act. The note they wrote is what
          // the case's account quotes back as theirs and what the buyer's surface shows them, so
          // this line only states what the record now holds: it does not repeat the note, and it
          // claims no more than the notice the transition emits with it, which is the same basis
          // the withdrawal line above already speaks from.
          await requestReturnCaseEvidence(returnCaseId, action.note);
          message = 'The buyer has been asked for more evidence on this return.';
          break;
        }
      }

      await onAcceptedRef.current?.(action);
      return { ok: true, message };
    } catch (error) {
      return { ok: false, message: parseApiError(error).message };
    } finally {
      inFlightRef.current = false;
      if (isMountedRef.current) setIsSubmitting(false);
    }
  }, []);

  return { run, isSubmitting };
}
