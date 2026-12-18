'use client';

/**
 * LiveBidHistorySheet — the in-stream bid ledger for one lot: what the
 * dock's "N bids" count expands into. Web port of mobile's
 * LiveBidHistorySheet (commit fff2b2f1a) over the masked endpoint
 * (GET /streaming/sessions/:id/lots/:lotId/bids — liveLotEngine 6b).
 *
 * The row grammar is the web auction ledger's (BidHistory family) — one
 * grammar, not two: the money is the first datum, the server-masked handle
 * sits beneath it, the relative time owns the right column, server-
 * generated proxy rows carry the "Automatic" label, and the standing
 * leader is marked "Top bid" (highest amount, earliest created among
 * ties — the engine's own ordering).
 *
 * Identity privacy: the live ledger endpoint masks every handle at the
 * source and withholds the armed ceiling (the bidder's private commitment
 * — exposing it would leak the number to beat). This surface renders the
 * masked handle verbatim — no client-side masking pass, no "You" badge:
 * the endpoint projects no row ownership, so the surface cannot know which
 * row is the viewer's — fail-closed, no badge rather than a guess.
 *
 * Live prepend: while open, `live.bid.placed` rows for this lot prepend
 * without a refetch — the broadcast already carries the masked handle.
 * Server-generated defence/advance rows are ledger-only (the broadcast
 * carries the incoming row only), so the complete book arrives on the
 * next read; the sheet remounts on every open and re-reads, so those rows
 * arrive with the next open.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { DATA_MODE } from '@/lib/api/client';
import { useChatRealtime } from '@/lib/hooks/chat-realtime';
import { formatPrice, timeAgo } from '@/lib/utils/format';
import * as liveService from '@/lib/api/services/live';

interface LiveBidHistorySheetProps {
  sessionId: string;
  /** The live_lots aggregate id — the identity the ledger endpoint and
   *  the bid broadcast both key on. */
  lotId: string;
  onClose: () => void;
}

/** The broadcast's incoming bid row — the masked-handle projection only
 *  (the room is public; raw ids travel solely in the bidder's own
 *  response). */
interface BroadcastBidRow {
  id?: string;
  amount?: number;
  bidderHandleMasked?: string | null;
  isProxy?: boolean;
  createdAt?: string;
}

export function LiveBidHistorySheet({
  sessionId,
  lotId,
  onClose,
}: LiveBidHistorySheetProps) {
  const qc = useQueryClient();
  const queryKey = ['live-lot-bids', sessionId, lotId] as const;

  // Mounted only while the sheet is open — every open is a fresh read, so
  // the proxy defence/advance rows the broadcast never carries arrive
  // with the next open (the native sheet's refetch-on-reopen contract).
  const { data, isPending, isError, refetch } = useQuery({
    queryKey,
    queryFn: ({ signal }) => liveService.fetchLotBidHistory(sessionId, lotId, signal),
  });

  // Prepend without refetch — the broadcast's row is a committed ledger
  // row (masked handle, incoming bid only). Deduped by id: the read that
  // lands after a broadcast already contains it.
  useChatRealtime({
    topics: [`live.session:${sessionId}`],
    enabled: DATA_MODE === 'live',
    onEvent: (event) => {
      if (event.type !== 'live.bid.placed') return;
      const payload = event.payload ?? {};
      if (payload.lotId !== lotId) return;
      const bid = payload.bid as BroadcastBidRow | undefined;
      // A row the broadcast can't state completely is not prepended —
      // the next read carries the committed book.
      if (!bid?.id || typeof bid.amount !== 'number') return;
      const row: liveService.LiveLotBidRow = {
        id: bid.id,
        amount: bid.amount,
        bidderHandleMasked: bid.bidderHandleMasked ?? '',
        // The broadcast carries the incoming row only; server-generated
        // defence/advance rows are ledger-only.
        isAuto: false,
        isProxy: bid.isProxy === true,
        // Absent stays absent — the row renders no time rather than an
        // invented one.
        createdAt: bid.createdAt ?? '',
      };
      qc.setQueryData<liveService.LiveLotBidRow[]>(queryKey, (prev) => {
        // The read hasn't landed — its response will contain the row.
        if (!prev) return prev;
        if (prev.some((existing) => existing.id === row.id)) return prev;
        return [row, ...prev];
      });
    },
  });

  const rows = data ?? [];
  // The standing leader — the engine's own ordering (highest amount,
  // earliest created among ties). Computed over the rows THIS sheet
  // holds; a broadcast prepend can never outrun the read's book without
  // the amount to prove it.
  let topRowId: string | null = null;
  if (rows.length > 0) {
    let top = rows[0];
    for (const row of rows) {
      if (
        row.amount > top.amount ||
        (row.amount === top.amount && row.createdAt < top.createdAt)
      ) {
        top = row;
      }
    }
    topRowId = top.id;
  }

  return (
    <Sheet open onClose={onClose} title="Bid history" maxWidth={480}>
      <div className="px-5 pb-6 pt-1">
        {isPending ? (
          <div
            role="status"
            aria-busy
            aria-label="Loading bid history"
            className="flex flex-col gap-3 py-2"
          >
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="h-4 w-14" />
              </div>
            ))}
          </div>
        ) : null}

        {isError ? (
          // The read failing is stated here, at the list — an honest error
          // state, never an empty ledger pretending the read succeeded.
          <div role="alert" className="flex items-center gap-2 py-2">
            <span className="min-w-0 flex-1 text-body text-text-secondary">
              Couldn&apos;t load bids.
            </span>
            <button
              type="button"
              onClick={() => void refetch()}
              className="pressable shrink-0 text-caption font-semibold text-text-primary underline-offset-4 hover:underline"
            >
              Try again
            </button>
          </div>
        ) : null}

        {!isPending && !isError && rows.length === 0 ? (
          <p className="py-2 text-body text-text-secondary">
            No bids yet — the opening bid sets the pace.
          </p>
        ) : null}

        {rows.length > 0 ? (
          <>
            {/* aria-live on a list row is unreliable — a visually-hidden
                status region carries the standing top bid for assistive
                tech (the auction ledger's grammar). */}
            <p className="sr-only" role="status">
              {topRowId != null
                ? `Top bid ${formatPrice(
                    rows.find((row) => row.id === topRowId)?.amount ?? 0,
                  )}`
                : 'No bids'}
            </p>
            <ul>
              {rows.map((row) => (
                <li
                  key={row.id}
                  className="flex items-start justify-between gap-3 border-b border-border-subtle py-2.5 last:border-b-0"
                >
                  {/* The ledger row: money first (primary), masked handle
                      beneath, relative time in the right column — the
                      auction sheet's anatomy. */}
                  <div className="min-w-0">
                    <p className="tnum text-caption font-bold text-text-primary">
                      {formatPrice(row.amount)}
                    </p>
                    <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-meta text-text-secondary">
                      {/* The wire value is already server-masked — rendered
                          verbatim, never re-masked or resolved. */}
                      <span className="min-w-0 truncate">
                        {row.bidderHandleMasked}
                      </span>
                      {row.id === topRowId ? (
                        <span className="shrink-0 text-label font-semibold text-success-text">
                          Top bid
                        </span>
                      ) : null}
                      {row.isAuto ? (
                        <span className="shrink-0 italic text-text-muted">
                          Automatic
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <time
                    className="tnum shrink-0 text-meta text-text-muted"
                    dateTime={row.createdAt}
                  >
                    {timeAgo(row.createdAt)}
                  </time>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </Sheet>
  );
}