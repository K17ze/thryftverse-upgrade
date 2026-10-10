'use client';

import type { ReactNode } from 'react';
import { StateGate } from '@/components/flagship/StateGate';
import { Button } from '@/components/ui/Button';
import { ListEnd } from '@/components/ui/ListEnd';
import { Notice } from '@/components/ui/Notice';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { BoardGrid } from './BoardGrid';
import type { OwnerBoardsResult } from './useOwnerBoards';

/** Board reads merge two independent sources. Keep available boards
 * visible when one fails, and sign off only after pagination is exhausted. */
export function BoardResults({ query, empty, children }: {
  query: OwnerBoardsResult;
  empty: ReactNode;
  children: ReactNode;
}) {
  const hasBoards = query.boards.length > 0;
  if (query.isPaused && !hasBoards) {
    return <EmptyState icon="warning" title="You're offline" subtitle="Your boards will load when you reconnect." compact />;
  }
  return (
    <StateGate
      domain="profile"
      isLoading={query.isLoading && !hasBoards}
      isError={query.isError && !hasBoards}
      onRetry={query.refetch}
      compact
      copy={{ error: 'Couldn’t load boards', errorRecovery: 'Try again to see your collections and moodboards.' }}
      skeleton={
        <div role="status" aria-label="Loading boards" aria-busy>
          <BoardGrid>
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index}>
                <Skeleton className="aspect-product rounded-xl" />
                <Skeleton className="mt-2 h-5 w-3/4" />
                <Skeleton className="mt-1 h-4 w-1/3" />
              </div>
            ))}
          </BoardGrid>
        </div>
      }
    >
      {query.isPaused && hasBoards ? (
        <Notice tone="warning" edge="band" role="status" className="mb-4">You&apos;re offline. Only loaded boards are shown.</Notice>
      ) : query.isError && hasBoards ? (
        <Notice
          tone="warning" edge="band" role="status" className="mb-4"
          action={<Button variant="quiet" size="sm" onClick={query.refetch}>Try again</Button>}
        >Some boards couldn’t load. Your available boards are shown below.</Notice>
      ) : query.isLoading && hasBoards ? (
        <p role="status" className="px-4 pb-3 text-caption text-text-muted sm:px-6">Loading remaining boards…</p>
      ) : null}
      {hasBoards ? children : query.hasMore || query.loadMoreError ? (
        <p role="status" className="px-4 py-8 text-body text-text-muted sm:px-6">
          No visible boards on this page. Load more to continue.
        </p>
      ) : empty}
      {query.hasMore || query.isLoadingMore || query.loadMoreError ? (
        <div className="flex justify-center px-4 py-6">
          <Button variant="outline" size="sm" disabled={query.isLoadingMore || query.isPaused} onClick={query.loadMore}>
            {query.isPaused ? 'Reconnect to load more' : query.isLoadingMore ? 'Loading boards…' : query.loadMoreError ? 'Couldn’t load more — try again' : 'Load more boards'}
          </Button>
        </div>
      ) : hasBoards && !query.isLoading && !query.isError && !query.isPaused ? <ListEnd /> : null}
    </StateGate>
  );
}
