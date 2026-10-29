'use client';

import { Chip } from '@/components/ui/Chip';
import { ScopedSearchField } from '@/components/ui/ScopedSearchField';
import {
  HUB_SORTS,
  type HubSortKey,
  type HubView,
} from './hubTypes';

interface HubMarketControlsProps {
  view: HubView;
  query: string;
  onQueryChange: (q: string) => void;
  segments: string[];
  segment: string;
  onSegmentChange: (s: string) => void;
  sort: HubSortKey;
  onSortChange: (sort: HubSortKey) => void;
  count: number;
  hasMore?: boolean;
  isLoading?: boolean;
  resultsUnavailable?: boolean;
}

export function HubMarketControls({
  view,
  query,
  onQueryChange,
  segments,
  segment,
  onSegmentChange,
  sort,
  onSortChange,
  count,
  hasMore,
  isLoading,
  resultsUnavailable,
}: HubMarketControlsProps) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <ScopedSearchField
        value={query}
        onChange={onQueryChange}
        placeholder={view === 'watchlist' ? 'Search watchlist' : view === 'offerings' ? 'Search offerings' : 'Search markets'}
        aria-label="Search markets"
        className="min-w-44 flex-1"
      />
      <div
        className="no-scrollbar -mx-1 flex flex-1 gap-2 overflow-x-auto px-1"
        role="group"
        aria-label="Filter by category"
      >
        {segments.map((s) => (
          <Chip key={s} selected={segment === s} onClick={() => onSegmentChange(s)}>
            {s}
          </Chip>
        ))}
      </div>
      <select
        value={sort}
        onChange={(e) => onSortChange(e.target.value as HubSortKey)}
        aria-label="Sort markets"
        className="min-h-11 rounded-md border border-border bg-transparent px-3 text-meta text-text-secondary focus:border-text-muted"
      >
        {HUB_SORTS.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
      <p className="text-meta text-text-muted tnum" aria-live="polite">
        {isLoading ? 'Loading markets…' : resultsUnavailable ? 'Results unavailable' : `${count}${hasMore ? '+' : ''} ${count === 1 && !hasMore ? 'market' : 'markets'}`}
      </p>
    </div>
  );
}
