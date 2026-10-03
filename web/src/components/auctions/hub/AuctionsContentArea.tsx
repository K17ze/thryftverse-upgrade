import React from 'react';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { StateGate } from '@/components/flagship/StateGate';
import {
  AuctionCard,
  AuctionResultRow,
  AuctionScheduleRow,
} from '@/components/auctions';
import { AuctionsLiveScope } from './AuctionsLiveScope';
import {
  type AuctionScope,
  AUCTION_EMPTY_ACTION,
  AUCTION_EMPTY_COPY,
} from './AuctionsHubPrimitives';
import type { AuctionViewModel, MyBidStatus } from '@/lib/contracts/auction';
import type { useWatchedAuctionBoard } from '@/lib/hooks/auction-queries';

/** The watching board's grid rhythm — 2/3/4/5 columns, packing a sixth
 *  at ≥1440px (the dense-catalogue amendment: Depop packs ~6 at 1440).
 *  Hairline gutters, flat canvas, no card wrapping. */
const BOARD_GRID =
  'grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 min-[1440px]:grid-cols-6';

/** Board skeleton — mirrors the tile's anatomy (3:4 media, status line,
 *  title, price line) on the content grid's own rhythm, so hydration
 *  settles without a geometry shift. */
function BoardSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className={BOARD_GRID} aria-busy aria-label="Loading auctions">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex flex-col">
          <Skeleton className="aspect-[3/4] w-full rounded-lg" />
          <Skeleton className="mt-2 h-3 w-16" />
          <Skeleton className="mt-1.5 h-4 w-4/5" />
          <Skeleton className="mt-1.5 h-4 w-24" />
        </div>
      ))}
    </div>
  );
}

export function AuctionsContentArea({
  isLoading,
  isError,
  refetch,
  scope,
  isGuest,
  hydrated,
  watchedBoard,
  scoped,
  viewerStatus,
  filtersActive,
  onClearFilters,
  hasNextPage,
  isFetchingNextPage,
  isFetchNextPageError,
  onLoadMore,
  onNavigateAuth,
  onSwitchScope,
}: {
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
  scope: AuctionScope;
  isGuest: boolean;
  hydrated: boolean;
  watchedBoard: ReturnType<typeof useWatchedAuctionBoard>;
  scoped: AuctionViewModel[];
  viewerStatus: Map<string, MyBidStatus>;
  /** A query/price/category constraint is live — the empty state swaps
   *  the scope recovery for a clear-filters recovery. */
  filtersActive: boolean;
  onClearFilters: () => void;
  /** Board pagination — the wire's nextCursor walk. Watching scope reads
   *  a different board, so the row never renders there. */
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  onLoadMore: () => void;
  onNavigateAuth: () => void;
  /** Empty-scope recovery — jumps to the scope that likely has stock. */
  onSwitchScope: (scope: AuctionScope) => void;
}) {
  const emptyAction = AUCTION_EMPTY_ACTION[scope];

  return (
    <section className="mt-6">
      {isLoading ? (
        <BoardSkeleton />
      ) : isError ? (
        /* A failed fetch routes through StateGate — the registry's
           offline copy names a dead connection instead of blaming the
           load, and the retry stays one tap away. */
        <StateGate
          domain="listings"
          isLoading={false}
          isError
          onRetry={refetch}
          copy={{ error: "Couldn't load auctions" }}
        >
          {null}
        </StateGate>
      ) : scope === 'watching' && isGuest ? (
        <EmptyState
          icon="eye"
          title="Sign in to see watched auctions"
          subtitle="Your watchlist lives on your account — sign in to view it."
          actionLabel="Sign in"
          onAction={onNavigateAuth}
        />
      ) : scope === 'watching' && !hydrated ? (
        <BoardSkeleton count={6} />
      ) : scope === 'watching' && watchedBoard.isLoading ? (
        <BoardSkeleton count={6} />
      ) : scope === 'watching' && watchedBoard.isError ? (
        <StateGate
          domain="listings"
          isLoading={false}
          isError
          onRetry={() => void watchedBoard.refetch()}
          copy={{ error: "Couldn't load auctions" }}
        >
          {null}
        </StateGate>
      ) : scoped.length === 0 ? (
        filtersActive ? (
          <EmptyState
            icon="filter"
            title="No auctions match these filters"
            subtitle="Try a different search or widen the filters."
            actionLabel="Clear filters"
            onAction={onClearFilters}
          />
        ) : (
          <EmptyState
            icon={scope === 'watching' ? 'eye' : 'auction'}
            title={AUCTION_EMPTY_COPY[scope].title}
            subtitle={AUCTION_EMPTY_COPY[scope].subtitle}
            actionLabel={emptyAction.label}
            onAction={() => onSwitchScope(emptyAction.scope)}
          />
        )
      ) : scope === 'live' ? (
        <AuctionsLiveScope auctions={scoped} viewerStatus={viewerStatus} />
      ) : scope === 'watching' ? (
        <div className={BOARD_GRID}>
          {scoped.map((auction, index) => (
            <AuctionCard
              key={auction.id}
              auction={auction}
              priority={index < 5}
              viewerStatus={viewerStatus.get(auction.id) ?? null}
            />
          ))}
        </div>
      ) : (
        <ul className="divide-y divide-border-subtle border-y border-border-subtle">
          {scoped.map((auction) =>
            scope === 'upcoming' ? (
              <AuctionScheduleRow key={auction.id} auction={auction} />
            ) : (
              <AuctionResultRow
                key={auction.id}
                auction={auction}
                viewerStatus={viewerStatus.get(auction.id) ?? null}
              />
            ),
          )}
        </ul>
      )}

      {/* Load more — a deliberate step, not a scroll trap: the board
          walks the wire's nextCursor only when the viewer asks. A failed
          append disarms to a quiet inline retry. */}
      {!isLoading && !isError && (hasNextPage || isFetchNextPageError) ? (
        <div className="flex justify-center pt-8">
          {isFetchNextPageError ? (
            <button
              type="button"
              onClick={onLoadMore}
              className="pressable rounded-md px-3 py-2 text-caption font-semibold text-brand"
            >
              Couldn&apos;t load more — try again
            </button>
          ) : (
            <Button
              variant="secondary"
              size="md"
              onClick={onLoadMore}
              disabled={isFetchingNextPage}
              aria-busy={isFetchingNextPage}
            >
              {isFetchingNextPage ? 'Loading…' : 'Load more'}
            </Button>
          )}
        </div>
      ) : null}
    </section>
  );
}
