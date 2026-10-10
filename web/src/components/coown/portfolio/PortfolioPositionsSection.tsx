'use client';

import { useRouter } from 'next/navigation';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Skeleton } from '@/components/ui/Skeleton';
import { PositionsTable, type PositionRow } from '../PositionsTable';

interface PortfolioPositionsSectionProps {
  rows: PositionRow[];
  hasPositions: boolean;
  isError: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
  partial: boolean;
  isOffline: boolean;
  onRetry: () => void;
}

export function PortfolioPositionsSection({
  rows,
  hasPositions,
  isError,
  isLoading,
  isRefreshing,
  partial,
  isOffline,
  onRetry,
}: PortfolioPositionsSectionProps) {
  const router = useRouter();

  return (
    <section className={hasPositions ? 'mt-10' : 'mt-8'} aria-label="Positions">
      <h2 className="text-section-title font-semibold text-text-primary">Positions</h2>
      {isOffline || isError || partial ? <Notice tone="warning" edge="band" role="status" className="mt-4"
        action={!isOffline ? <Button size="sm" variant="quiet" onClick={onRetry} disabled={isRefreshing}>Try again</Button> : undefined}>
        {isOffline ? hasPositions ? 'You’re offline. These are the last loaded holdings.' : 'You’re offline. Reconnect to load your holdings.'
          : partial ? 'Holdings are incomplete. Totals are unavailable until a complete read returns.'
          : 'Couldn’t refresh your holdings. Available rows are shown below.'}
      </Notice> : null}
      {isRefreshing && !isOffline ? <p role="status" className="mt-3 text-caption text-text-muted">Refreshing holdings…</p> : null}
      {hasPositions ? (
        <div className="mt-4">
          <PositionsTable rows={rows} />
        </div>
      ) : isLoading && !isOffline ? (
        <div role="status" aria-busy aria-label="Loading positions" className="mt-4">
          {[0, 1, 2].map((index) => <div key={index} className="flex items-center gap-3 border-b border-border-subtle py-4">
            <Skeleton className="h-10 w-10 shrink-0 rounded-lg" />
            <Skeleton className="h-4 flex-1" /><Skeleton className="h-4 w-20" />
          </div>)}
        </div>
      ) : isError || partial || isOffline ? null : (
        <div className="mt-4 border-b border-border-subtle pb-8">
          <EmptyState
            icon="layers"
            title="No positions yet"
            subtitle="Buy units in any Co-Own market and your portfolio builds itself here."
            actionLabel="Browse markets"
            onAction={() => router.push('/co-own')}
          />
        </div>
      )}
    </section>
  );
}
