'use client';

/**
 * AuctionsBoardToolbar — the desktop board header inside the scope
 * panel: the board search field on the left, the live-order toggle
 * pinned right (filters live in the rail; sort stays beside the
 * results it orders — the catalogue convention). Hidden below lg,
 * where AuctionsFilterSortBar's chip grammar owns both controls, and
 * absent on the watching scope (a personal board — no constraints).
 */

import { Chip } from '@/components/ui/Chip';
import { Icon } from '@/components/ui/Icon';
import type { AuctionScope } from './AuctionsHubPrimitives';

export function AuctionsBoardToolbar({
  scope,
  queryInput,
  onQueryChange,
  isLoading,
  isError,
  scopedLength,
  liveSort,
  onSelectLiveSort,
}: {
  scope: AuctionScope;
  /** Immediate input value — the workflow debounces it into the wire's
   *  `query` param. */
  queryInput: string;
  onQueryChange: (value: string) => void;
  isLoading: boolean;
  isError: boolean;
  scopedLength: number;
  liveSort: 'ending' | 'bids';
  onSelectLiveSort: (sort: 'ending' | 'bids') => void;
}) {
  if (scope === 'watching') return null;

  /** Live-scope ordering — same gate as the mobile toolbar: the board
   *  needs more than one lot for an order claim to mean anything. */
  const showSort =
    scope === 'live' && !isLoading && !isError && scopedLength > 1;

  return (
    <div className="mt-5 hidden items-center justify-between gap-4 lg:mt-0 lg:flex">
      <label className="relative block w-60 shrink-0">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted">
          <Icon name="search" size={16} />
        </span>
        <input
          type="search"
          value={queryInput}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Search auctions"
          aria-label="Search auctions"
          enterKeyHint="search"
          className="h-9 w-full rounded-md border border-border bg-input pl-9 pr-8 text-body text-input-text placeholder:text-text-muted focus:border-text-muted [&::-webkit-search-cancel-button]:hidden"
        />
        {queryInput ? (
          <button
            type="button"
            aria-label="Clear auction search"
            onClick={() => onQueryChange('')}
            className="pressable absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-text-muted hover:text-text-primary"
          >
            <Icon name="close" size={14} />
          </button>
        ) : null}
      </label>
      {showSort ? (
        <div
          className="flex items-center gap-2"
          role="group"
          aria-label="Sort live auctions"
        >
          {(
            [
              { key: 'ending' as const, label: 'Ending soon', icon: 'clock' as const },
              { key: 'bids' as const, label: 'Most bids', icon: 'fire' as const },
            ]
          ).map((option) => (
            <Chip
              key={option.key}
              selected={liveSort === option.key}
              icon={option.icon}
              onClick={() => onSelectLiveSort(option.key)}
            >
              {option.label}
            </Chip>
          ))}
        </div>
      ) : null}
    </div>
  );
}
