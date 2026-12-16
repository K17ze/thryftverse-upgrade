/**
 * useReturnCaseActionSheet — the state of a return case opened for action.
 *
 * Two surfaces open the same thing. A buyer presses the move on their returns row;
 * a seller presses the move on the queue row in the Seller Hub. Both then need the
 * same four states, and before this both were writing them by hand: which case the
 * reader chose, what the case's own read says about it, what the server said back
 * about the transition the reader attempted, and whether a request is still in
 * flight. Duplicated, those drift — and the drift is invisible until a sheet shows
 * one case's facts under another case's name.
 *
 * The case is read by its own id rather than taken from the row that was pressed.
 * A row is a copy of a case made some seconds ago, and a case can have moved since
 * — including one this same reader acted on from another surface or another device.
 * Acting on a stale copy is how a client sends a transition the server is going to
 * refuse, and a refusal the reader did not expect costs them the turn.
 *
 * A read that comes back empty is a rendered state, not a failure to invent a
 * fallback for: the return may have been settled, withdrawn, or escalated in the
 * meantime, and `caseGoneMessage` is what the sheet says when it is no longer there.
 * Any other failure keeps the server's own wording.
 *
 * Presentation lives in components/returns/ReturnCaseActionSheet.tsx, and the
 * controls are components/orders/ReturnCaseActions.tsx — the only place in this app
 * that decides what a transition costs or how it is worded. Where the refreshed data
 * is shown belongs to the surface, through `onAccepted`.
 *
 * The read is carried whole. A case read comes back with the account of itself the
 * server recorded — every transition, who made it, and what the record carried with
 * it — and a hook that kept only the case would put that decision here, which is
 * where it silently was until both surfaces were found discarding a record their own
 * API had already sent them. So `events` is state with the same lifetime as the case
 * it belongs to: cleared with every read, never held behind another case's name, and
 * refreshed by the same read that refreshes the case — after a transition this sheet
 * sent, and after the other party's.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { parseApiError } from '../lib/apiClient';
import { useRealtimeEvent } from '../platform/realtime/useRealtimeEvent';
import type { ReturnCaseAction } from '../components/orders/ReturnCaseActions';
import type {
  ReturnCase,
  ReturnCaseEvent,
  ReturnCaseRead,
} from '../services/returnsApi';
import { useReturnCaseActions } from './useReturnCaseActions';

export type ReturnCaseSheetPhase = 'reading' | 'ready' | 'failed';

/** What the server said about the transition the reader attempted. `unknown`
 *  is the third ending (§37.7): the transition was sent but its answer was
 *  lost — not a refusal (the server may have committed) and not a success
 *  (no evidence yet). The case re-read below is the resolution. */
export interface ReturnCaseSheetOutcome {
  tone: 'ok' | 'error' | 'unknown';
  text: string;
}

/** Everything the sheet has to show. */
export interface ReturnCaseActionSheetView {
  phase: ReturnCaseSheetPhase;
  /** The case as the server describes it. Null while reading, and after a failed read. */
  returnCase: ReturnCase | null;
  /** The account that read carried with the case: ordered as the server recorded it,
   *  and empty whenever the case itself is not being shown. A failed read renders no
   *  history for the same reason it renders no status: the last account the surface
   *  saw is not evidence for what this case is now. */
  events: ReturnCaseEvent[];
  readError: string | null;
  outcome: ReturnCaseSheetOutcome | null;
  isSubmitting: boolean;
}

export interface ReturnCaseActionSheetState<T> extends ReturnCaseActionSheetView {
  /** The row the reader pressed, kept so the surface names the case in its own words. */
  item: T | null;
  open: (item: T) => void;
  close: () => void;
  retry: () => void;
  run: (action: ReturnCaseAction) => Promise<void>;
}

export interface UseReturnCaseActionSheetOptions<T> {
  /** Which case a row refers to. */
  caseIdOf: (item: T) => string;
  /** The case as it is now, with the account of itself that same read carries.
   *  Null when it is no longer there. */
  loadCase: (returnCaseId: string) => Promise<ReturnCaseRead | null>;
  /** What to say when the read returns nothing. */
  caseGoneMessage: string;
  /** Where the surface re-reads itself after the server accepts a transition. */
  onAccepted?: (action: ReturnCaseAction) => void | Promise<void>;
}

export function useReturnCaseActionSheet<T>(
  options: UseReturnCaseActionSheetOptions<T>,
): ReturnCaseActionSheetState<T> {
  const [item, setItem] = useState<T | null>(null);
  const [phase, setPhase] = useState<ReturnCaseSheetPhase>('reading');
  const [returnCase, setReturnCase] = useState<ReturnCase | null>(null);
  const [events, setEvents] = useState<ReturnCaseEvent[]>([]);
  const [readError, setReadError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ReturnCaseSheetOutcome | null>(null);

  const isMountedRef = useRef(true);
  // Only the newest read may land in the sheet. Pressing a second row while the
  // first read is still in flight must not put one case's facts behind another
  // case's name; closing the sheet retires the token for the same reason.
  const readTokenRef = useRef(0);
  const itemRef = useRef<T | null>(null);
  // The case currently on screen in the sheet, mirrored so a realtime arrival can
  // be judged against what the sheet is actually describing rather than against a
  // closure built several renders ago.
  const caseRef = useRef<ReturnCase | null>(null);
  const optionsRef = useRef(options);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  useEffect(() => {
    caseRef.current = returnCase;
  }, [returnCase]);

  const read = useCallback(async (target: T) => {
    const token = readTokenRef.current + 1;
    readTokenRef.current = token;
    setPhase('reading');
    setReturnCase(null);
    setEvents([]);
    setReadError(null);
    try {
      const current = await optionsRef.current.loadCase(
        optionsRef.current.caseIdOf(target),
      );
      if (!isMountedRef.current || readTokenRef.current !== token) return;
      if (!current) {
        setPhase('failed');
        setReadError(optionsRef.current.caseGoneMessage);
        return;
      }
      setPhase('ready');
      setReturnCase(current.returnCase);
      setEvents(current.events);
    } catch (error) {
      if (!isMountedRef.current || readTokenRef.current !== token) return;
      setPhase('failed');
      setReadError(parseApiError(error).message);
    }
  }, []);

  const open = useCallback((target: T) => {
    setOutcome(null);
    itemRef.current = target;
    setItem(target);
    void read(target);
  }, [read]);

  const close = useCallback(() => {
    // An in-flight read no longer has anywhere to land.
    readTokenRef.current += 1;
    itemRef.current = null;
    setItem(null);
    setOutcome(null);
  }, []);

  const retry = useCallback(() => {
    if (!itemRef.current) return;
    void read(itemRef.current);
  }, [read]);

  const transitions = useReturnCaseActions({
    onAccepted: (action) => optionsRef.current.onAccepted?.(action),
  });
  const transitionRef = useRef(transitions.run);
  useEffect(() => {
    transitionRef.current = transitions.run;
  }, [transitions.run]);

  const run = useCallback(async (action: ReturnCaseAction) => {
    const target = itemRef.current;
    if (!target) return;
    const result = await transitionRef.current(
      optionsRef.current.caseIdOf(target),
      action,
    );
    if (!isMountedRef.current) return;
    if (!result.ok) {
      // The server's own wording, in the sheet that asked, above the form the
      // reader can still correct. Not a toast behind a sheet they are looking at.
      // An unknown outcome (§37.7) is neither: the pending line states what
      // is true of the attempt, and the case re-read — the sheet's own natural
      // read-back — resolves it to the record's truth instead of leaving the
      // reader on a guess. A refusal keeps no re-read: the form above is the
      // reader's to correct.
      setOutcome({ tone: result.unknown ? 'unknown' : 'error', text: result.message });
      if (result.unknown) {
        await read(target);
      }
      return;
    }
    setOutcome({ tone: 'ok', text: result.message });
    // The case has moved. Read it again so the sheet shows the next move it
    // actually permits instead of the one just taken.
    await read(target);
  }, [read]);

  // While a case is open for action, the other party's move arrives as it happens.
  // The server publishes every committed transition on the order's own topic
  // (backend workers/handlers/outboxDrainHandler.ts) — the channel the order page
  // already listens on (hooks/useReturnCase.ts); topics are lowercased, so this is
  // too. The topic comes from the case the sheet is showing rather than from the row
  // that opened it, because the case read is the authority on which order the case
  // belongs to and a row is only ever a copy of one.
  //
  // The event is a signal, not the state: the case is read again through the same
  // read that opened the sheet, so a dropped or reordered event cannot leave the sheet
  // offering a move the server has already refused, or holding a status the case no
  // longer has. That is the difference between a sheet that stays useful and one that
  // keeps offering a button for a step somebody else already took.
  const shownOrderId = returnCase?.orderId ?? null;
  const otherPartyMove = useRealtimeEvent<{ returnCaseId?: string; toStatus?: string }>(
    shownOrderId ? `order:${shownOrderId.toLowerCase()}` : '',
    'return_case.transitioned',
  );
  useEffect(() => {
    if (!otherPartyMove) return;
    const shown = caseRef.current;
    const target = itemRef.current;
    if (!shown || !target) return;
    const movedCaseId = otherPartyMove.payload?.returnCaseId;
    if (
      typeof movedCaseId === 'string' &&
      movedCaseId.length > 0 &&
      movedCaseId !== shown.id
    ) {
      // An order can hold a settled case and an open one. The sheet was opened on a
      // named case; another case of the same order moving says nothing about this one.
      return;
    }
    const toStatus = otherPartyMove.payload?.toStatus;
    if (typeof toStatus === 'string' && toStatus === shown.status) {
      // Already describing that state — usually the sheet's own re-read after a
      // transition it just sent. Nothing to correct, and no second read to spend.
      return;
    }
    void read(target);
  }, [otherPartyMove, read]);

  return {
    item,
    phase,
    returnCase,
    events,
    readError,
    outcome,
    isSubmitting: transitions.isSubmitting,
    open,
    close,
    retry,
    run,
  };
}
