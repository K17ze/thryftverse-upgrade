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
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { parseApiError } from '../lib/apiClient';
import type { ReturnCaseAction } from '../components/orders/ReturnCaseActions';
import type { ReturnCase } from '../services/returnsApi';
import { useReturnCaseActions } from './useReturnCaseActions';

export type ReturnCaseSheetPhase = 'reading' | 'ready' | 'failed';

/** What the server said about the transition the reader attempted. */
export interface ReturnCaseSheetOutcome {
  tone: 'ok' | 'error';
  text: string;
}

/** Everything the sheet has to show. */
export interface ReturnCaseActionSheetView {
  phase: ReturnCaseSheetPhase;
  /** The case as the server describes it. Null while reading, and after a failed read. */
  returnCase: ReturnCase | null;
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
  /** The case as it is now. Null when it is no longer there. */
  loadCase: (returnCaseId: string) => Promise<ReturnCase | null>;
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
  const [readError, setReadError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ReturnCaseSheetOutcome | null>(null);

  const isMountedRef = useRef(true);
  // Only the newest read may land in the sheet. Pressing a second row while the
  // first read is still in flight must not put one case's facts behind another
  // case's name; closing the sheet retires the token for the same reason.
  const readTokenRef = useRef(0);
  const itemRef = useRef<T | null>(null);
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

  const read = useCallback(async (target: T) => {
    const token = readTokenRef.current + 1;
    readTokenRef.current = token;
    setPhase('reading');
    setReturnCase(null);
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
      setReturnCase(current);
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
      setOutcome({ tone: 'error', text: result.message });
      return;
    }
    setOutcome({ tone: 'ok', text: result.message });
    // The case has moved. Read it again so the sheet shows the next move it
    // actually permits instead of the one just taken.
    await read(target);
  }, [read]);

  return {
    item,
    phase,
    returnCase,
    readError,
    outcome,
    isSubmitting: transitions.isSubmitting,
    open,
    close,
    retry,
    run,
  };
}
