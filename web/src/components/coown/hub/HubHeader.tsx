'use client';

import { CoOwnNav } from '@/components/coown/CoOwnNav';

interface HubHeaderProps {
  openCount: number;
  pausedCount: number;
  exitingCount: number;
  totalCount: number;
}

export function HubHeader({
  openCount,
  pausedCount,
  exitingCount,
  totalCount,
}: HubHeaderProps) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        <h1 className="text-editorial-display text-text-primary">Co-Own</h1>
        {totalCount > 0 ? <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-text-secondary">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-coown-up" aria-hidden="true" />
            <span className="tnum">
              {openCount} open · {totalCount} loaded
            </span>
          </span>
          {pausedCount > 0 ? (
            <>
              <span aria-hidden="true" className="text-text-muted">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-warning" aria-hidden="true" />
                <span className="tnum">{pausedCount} paused</span>
              </span>
            </>
          ) : null}
          {exitingCount > 0 ? (
            <>
              <span aria-hidden="true" className="text-text-muted">·</span>
              <span className="tnum">{exitingCount} exiting</span>
            </>
          ) : null}
        </p> : null}
      </div>
      <CoOwnNav />
    </header>
  );
}
