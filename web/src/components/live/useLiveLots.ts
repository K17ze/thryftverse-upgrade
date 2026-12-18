'use client';

/**
 * In-show lot queue — live mode only. The session-topic SSE channel
 * (useLiveRealtimeChannel → useChatRealtime) invalidates these keys on
 * live.bid.placed / live.current_lot.update / lot.* frames; the short
 * polls stay the baseline for guests, a dropped stream and anything the
 * event merge doesn't cover. Fixture/demo sessions have no lot engine
 * behind them; the dock renders nothing there rather than mock a queue
 * (the honest-absence rule).
 *
 * mode 'ended' serves the replay: the settled queue is fetched once —
 * an ended show's lots don't move, so nothing polls — and the rail can
 * keep unsold items shoppable with sold states intact.
 */

import { useQuery } from '@tanstack/react-query';
import { DATA_MODE } from '@/lib/api/client';
import * as liveService from '@/lib/api/services/live';

export interface LiveLotBoard {
  /** The lot on the table — null when the host hasn't pinned one. */
  currentLot: liveService.LiveLot | null;
  /** Scheduled lots in position order — the "Next up" source. */
  queue: liveService.LiveLot[];
  /** Lots already settled (sold / passed / cancelled), position order. */
  settled: liveService.LiveLot[];
  /** The full queue list — identity resolution for surfaces that need the
   *  lot's live_lots aggregate id even while it is open (queue/settled
   *  derive subsets of it; the ledger endpoint keys on the aggregate id). */
  lots: liveService.LiveLot[];
  isLoading: boolean;
}

export type LiveLotsMode = 'live' | 'ended' | false;

export function useLiveLots(sessionId: string | null, mode: LiveLotsMode): LiveLotBoard {
  const enabled = DATA_MODE === 'live' && mode !== false && sessionId != null;
  const live = mode === 'live';

  const lotsQuery = useQuery({
    queryKey: ['live-lots', sessionId],
    enabled,
    refetchInterval: live ? 5000 : false,
    queryFn: ({ signal }) => liveService.fetchSessionLots(sessionId as string, signal),
  });
  const currentQuery = useQuery({
    queryKey: ['live-current-lot', sessionId],
    enabled: enabled && live,
    refetchInterval: 2500,
    queryFn: ({ signal }) => liveService.fetchCurrentLot(sessionId as string, signal),
  });

  const lots = lotsQuery.data ?? [];
  return {
    currentLot: live ? currentQuery.data ?? null : null,
    queue: lots.filter((lot) => lot.status === 'scheduled'),
    settled: lots.filter(
      (lot) => lot.status === 'sold' || lot.status === 'passed' || lot.status === 'cancelled',
    ),
    lots,
    isLoading: lotsQuery.isLoading && currentQuery.isLoading,
  };
}
