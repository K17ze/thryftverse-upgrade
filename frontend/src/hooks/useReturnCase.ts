import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { getReturnCaseById, getOrderReturnCase } from '../services/returnsApi';
import { useRealtimeEvent } from '../platform/realtime/useRealtimeEvent';
import type { ReturnCase, ReturnCaseEvent } from '../services/returnsApi';

export interface UseReturnCaseResult {
  returnCase: ReturnCase | null;
  events: ReturnCaseEvent[];
  /** True only for the first load — subsequent refreshes are silent. */
  isLoading: boolean;
  refresh: () => Promise<void>;
}

/**
 * Fetches a return case, by the route the reader took to it.
 *
 * With only an order, the order's current case is the answer. With a case id — a
 * reader who picked one off their own list of returns — that case is the answer,
 * because an order can legitimately hold a settled case and an open one: a
 * request the buyer withdrew frees the slot for another. Naming the case is a
 * promise about which one the screen will show, and the screen keeps it.
 *
 * The promise gives up in one direction only, and the server says when: if a
 * transition arrives for a *different* case of this order — most often the buyer
 * opened a new one from the support flow while this page was behind it — the page
 * about an order shows the case that order is now in. A pin is a navigation
 * intent, not a permanent blindfold.
 *
 * A 404 (no case) maps to `returnCase: null` — that is a valid state, not an
 * error. Other failures keep the last known case so a transient error doesn't
 * blank the card.
 */
export function useReturnCase(
  orderId: string | undefined,
  returnCaseId?: string,
): UseReturnCaseResult {
  const [returnCase, setReturnCase] = useState<ReturnCase | null>(null);
  const [events, setEvents] = useState<ReturnCaseEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [pinnedCaseId, setPinnedCaseId] = useState<string | undefined>(returnCaseId);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Being pointed at a case is a new question about the same order: the screen
  // re-answers it instead of continuing to answer the previous one.
  useEffect(() => {
    setPinnedCaseId(returnCaseId);
  }, [returnCaseId]);

  const refresh = useCallback(async () => {
    if (!orderId && !pinnedCaseId) {
      setIsLoading(false);
      return;
    }
    try {
      let result: { returnCase: ReturnCase; events: ReturnCaseEvent[] } | null = null;
      if (pinnedCaseId) {
        result = await getReturnCaseById(pinnedCaseId);
        // The exact case this reader asked for is no longer there. Fall back to
        // the order's current case rather than showing nothing, and let the card
        // state the case it actually holds — never the requested one from memory.
        if (!result && orderId) result = await getOrderReturnCase(orderId);
      } else if (orderId) {
        result = await getOrderReturnCase(orderId);
      }
      if (!isMountedRef.current) return;
      setReturnCase(result?.returnCase ?? null);
      setEvents(result?.events ?? []);
    } catch {
      // Keep the last known state on transient failures.
    } finally {
      if (isMountedRef.current) setIsLoading(false);
    }
  }, [orderId, pinnedCaseId]);

  useEffect(() => {
    setIsLoading(true);
    void refresh();
  }, [refresh]);

  // Refetch when the screen regains focus so seller-side updates (label
  // issued, decision made) surface without a manual refresh.
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  // While the order is open, the other party's move arrives as it happens:
  // the server publishes each committed transition on the order's topic
  // (buyer and seller only). The event is a signal, not the state - the case
  // is refetched from the read this screen is on, so a dropped or reordered
  // event can never leave the card showing a status the server does not hold.
  // Topics are lowercased server-side, so the subscription is too.
  const transition = useRealtimeEvent<{ returnCaseId: string; toStatus: string }>(
    orderId ? `order:${orderId.toLowerCase()}` : '',
    'return_case.transitioned',
  );
  useEffect(() => {
    if (!transition) return;
    const movedCaseId = transition.payload?.returnCaseId ?? null;
    if (pinnedCaseId && movedCaseId && movedCaseId !== pinnedCaseId) {
      // A different case of this order just moved. The reader's pin named the
      // case they asked about; the order has since gone somewhere else, and a
      // page about an order does not keep describing a case the order has left
      // behind. Re-reading through the order shows the case it now points at.
      // When the event names no case, the pin stays - nothing here says it
      // should be given up.
      setPinnedCaseId(undefined);
      return;
    }
    void refresh();
  }, [transition, pinnedCaseId, refresh]);

  return { returnCase, events, isLoading, refresh };
}
