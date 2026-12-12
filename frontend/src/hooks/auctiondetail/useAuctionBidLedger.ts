import React from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { listAuctionBids, type AuctionBidActivity } from '../../services/marketApi';
import { queryKeys } from '../../platform/server/queryKeys';
import { useStore } from '../../store/useStore';
import {
  AUCTION_BID_LEDGER_ROW_BOUND,
  isBidRowOwnedBy,
  resolveBidLedgerCoverage,
} from '../../../../packages/domain/auctionBidLedger';
import type { BidLedgerCoverage } from '../../../../packages/domain/auctionBidLedger';

/**
 * The bid ledger the history sheet reads.
 *
 * The auction detail carries `bidActivity` as a 20-row window; `GET /auctions/:auctionId/bids` is the
 * ledger read. One read is one page: the server caps a page at its own bound, and a lot with a longer
 * history continues through the page's cursor. Reading the first page and titling the list "Bid
 * history" beside a header that states the auction's total was the defect this hook exists to remove —
 * the surface was showing a fifth of the ledger and saying nothing about it. Saying something about it
 * is only half the fix: the other half is letting the reader go on.
 *
 * So this walks the ledger. Each page is asked for at the server's bound and each continuation is the
 * previous page's cursor, which is the (created_at, id) pair the route orders by — so a bid that
 * arrives while the reader is scrolling cannot shift a page boundary, skip a row, or repeat one.
 *
 * The window is still useful — it is the seed the sheet paints with before its own read lands, exactly
 * as the web client keeps it in the cache for the same purpose. A seed is not a ledger though, and
 * `resolveBidLedgerCoverage` answers that separately: only a read that has actually landed may claim
 * how far it reaches.
 *
 * The auction's `bid_count` is the number of standing bids. The ledger also includes retracted rows,
 * so that count cannot measure this list at all; how far a reading reaches comes from the page the
 * server returned, which reads one row beyond what it hands back.
 */

/** One page as this hook holds it: rows tagged with the reader's own, plus what the route said about
 *  the rows behind it. */
interface BidLedgerPage {
  rows: AuctionBidActivity[];
  nextCursor: string | null;
  hasMore: boolean;
}

/** A continuation position, or nothing for the first page. Opaque: it is the pair the route's own
 *  ORDER BY walks, and this hook never reads inside it. */
type BidLedgerPageParam = string | null;

export interface AuctionBidLedgerState {
  rows: AuctionBidActivity[];
  /** Rows are on screen but are not the whole reading — the sheet paints the seed while the ledger
   *  arrives rather than blanking a surface the reader is already looking at. */
  isReading: boolean;
  isError: boolean;
  coverage: BidLedgerCoverage;
  retry: () => void;
  /** Older rows exist beyond these pages and the route gave a cursor that reaches them. */
  canLoadOlder: boolean;
  /** The continuation is in flight. Distinct from `isReading`: the list is not empty and is not
   *  being replaced, it is growing at the end the reader just scrolled to. */
  isReadingOlder: boolean;
  /** The next page failed while the pages already on screen stand. A continuation that did not arrive
   *  is not a failed read of the ledger, and saying so keeps the rows truthful. */
  olderReadFailed: boolean;
  /** The reader extended this ledger and reached its end. Only ever true after a continuation, so it
   *  closes a control the reader used instead of announcing an ending nobody asked about. */
  reachedEnd: boolean;
  loadOlder: () => void;
}

export function useAuctionBidLedger(options: {
  auctionId: string | null;
  /** The ledger is read when a reader asks for it, not on every detail open. */
  active: boolean;
  /** The detail's window, used only to paint the first frame. */
  seed?: AuctionBidActivity[];
  /** The lot's own record. Every transaction that can change the book — a bid, a retraction, an
   *  early close — refreshes this value, and a ledger read is stale the moment it changes. */
  revision?: unknown;
}): AuctionBidLedgerState {
  const { auctionId, active, seed, revision } = options;
  const viewerId = useStore((state) => state.currentUser?.id ?? null);
  const queryClient = useQueryClient();
  // The detail screen re-renders on clock ticks. A key rebuilt each render would make the staleness
  // effect below fire on every one of them, so the key belongs to the lot, not to the render.
  const queryKey = React.useMemo(
    () => queryKeys.auction.bids(auctionId ?? 'none'),
    [auctionId],
  );

  // The standalone ledger projection does not emit the viewer flag the detail read always carries, and
  // the row contract types it as absent for that reason. `isBidRowOwnedBy` is the shared precedence
  // both clients use: the declared answer first, the identity comparison where it is absent.
  const resolveRows = React.useCallback(
    (rows: Array<AuctionBidActivityPartialRow>) =>
      rows.map((row) => ({ ...row, isViewer: isBidRowOwnedBy(row, viewerId) })),
    [viewerId],
  );

  const query = useInfiniteQuery({
    queryKey,
    // A page is requested at the server's own bound because the completeness claim below is a claim
    // about that number. The cursor is what makes it a page instead of a ceiling.
    queryFn: async ({ pageParam }): Promise<BidLedgerPage> => {
      const page = await listAuctionBids(auctionId as string, {
        limit: AUCTION_BID_LEDGER_ROW_BOUND,
        cursor: pageParam ?? undefined,
      });
      return { rows: resolveRows(page.items), nextCursor: page.nextCursor, hasMore: page.hasMore };
    },
    // The first page has no cursor; every later one is the previous page's (created_at, id) pair.
    initialPageParam: null as BidLedgerPageParam,
    // A page may only be followed when the route both says older rows exist and hands back the pair
    // that reaches them. One without the other is not a continuation.
    getNextPageParam: (lastPage): BidLedgerPageParam | undefined =>
      lastPage.hasMore && typeof lastPage.nextCursor === 'string' ? lastPage.nextCursor : undefined,
    enabled: active && Boolean(auctionId),
  });

  // The write and the read are separate calls, so the read has to be told. A transaction that changes
  // the book refreshes the lot's record, and a ledger held from before that point is a list of rows
  // that no longer match the count above them.
  React.useEffect(() => {
    if (!auctionId) return;
    queryClient.invalidateQueries({ queryKey });
  }, [queryClient, queryKey, auctionId, revision]);

  // A seed is only a visual bridge, and it stays out of the query cache: a failed read must not later
  // be mistaken for a cached ledger, and a bridge must not be mistaken for a reading.
  const seedRows = seed && seed.length > 0 ? resolveRows(seed) : [];
  const pages = query.data?.pages ?? [];
  const rows = pages.length > 0 ? pages.flatMap((page) => page.rows) : seedRows;
  const lastPage = pages.length > 0 ? pages[pages.length - 1] : null;

  const coverage: BidLedgerCoverage = !lastPage
    ? { state: 'unknown', shown: rows.length }
    : resolveBidLedgerCoverage({
        requested: AUCTION_BID_LEDGER_ROW_BOUND,
        returned: rows.length,
        // The route's own answer, when it gave one. It read one row past the page it returned.
        hasMore: lastPage.hasMore,
      });

  const canLoadOlder = query.hasNextPage === true;

  return {
    rows,
    isReading: query.isPending || query.isFetching,
    // True whenever the ledger read failed, including while a seed is still on screen: rows that are
    // already visible are disclosure, and a read that failed is a fact the reader has to be told at the
    // point they are looking at an incomplete list. The surface decides how to show both.
    isError: query.isError,
    coverage,
    retry: () => {
      void query.refetch();
    },
    canLoadOlder,
    isReadingOlder: query.isFetchingNextPage,
    // `isFetchNextPageError`, not `isError`: the pages that arrived are a real reading of the ledger,
    // and a continuation that did not arrive must not make them read as a failed read.
    olderReadFailed: query.isFetchNextPageError,
    reachedEnd: pages.length > 1 && query.hasNextPage === false,
    loadOlder: () => {
      if (!canLoadOlder || query.isFetchingNextPage) return;
      void query.fetchNextPage();
    },
  };
}

/** A ledger row as the standalone route returns it: every field of the detail window except the viewer
 *  flag, which that projection does not emit. */
type AuctionBidActivityPartialRow = Omit<AuctionBidActivity, 'isViewer'> & { isViewer?: boolean };
