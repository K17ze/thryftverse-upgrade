'use client';

/**
 * ClosetListingsSection — the filterable listings body shared by the public
 * closet (/u/[username]) and the owner closet (/profile). Owns filter + sort
 * state and renders the shared ClosetFilterControls chrome (toolbar → chip
 * rail → applied chips), then the ClosetGrid — with a scoped
 * empty state when filters eliminate everything.
 *
 * Facets are derived from the items handed in (the For sale / Sold segment
 * or the full owner closet), so counts and options are always truthful.
 * Mount with a `key` when the result set changes context (e.g. segment
 * switch) to reset the filters.
 */

import { useMemo, useState, type ReactNode } from 'react';
import type { Listing } from '@/lib/contracts/domain';
import { EmptyState } from '@/components/ui/EmptyState';
import type { AppIconName } from '@/components/ui/Icon';
import { ClosetGrid, ClosetGridSkeleton } from '@/components/profile/ClosetGrid';
import { EditableClosetTile } from './EditableClosetTile';
import { ClosetFilterControls } from './ClosetFilterControls';
import {
  applyClosetFilters,
  EMPTY_CLOSET_FILTERS,
  sortClosetListings,
  type ClosetFilters,
  type ClosetSortKey,
} from './closetFilters';

interface ClosetListingsSectionProps {
  items: Listing[];
  isLoading?: boolean;
  /** Empty state when the closet itself (not the filtered result) is empty. */
  emptyIcon?: AppIconName;
  emptyTitle?: string;
  emptySubtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Owner mode — tiles carry a quiet Edit affordance → /sell?edit=<id>. */
  editable?: boolean;
  /** Stick the search/sort/filter toolbar under the profile tab rail so
   *  controls survive scrolling a deep closet. */
  stickyToolbar?: boolean;
  /** Trailing affordance (e.g. a ListEnd marker) — rendered only when the
   *  filtered grid actually shows items, so a filtered-empty state never
   *  carries a "you've reached the end" sign-off under it. */
  footer?: ReactNode;
}

export function ClosetListingsSection({
  items,
  isLoading,
  emptyIcon = 'bag',
  emptyTitle = 'Nothing here yet',
  emptySubtitle,
  actionLabel,
  onAction,
  editable = false,
  stickyToolbar = false,
  footer,
}: ClosetListingsSectionProps) {
  const [filters, setFilters] = useState<ClosetFilters>(EMPTY_CLOSET_FILTERS);
  const [sort, setSort] = useState<ClosetSortKey>('newest');

  const filtered = useMemo(
    () => sortClosetListings(applyClosetFilters(items, filters), sort),
    [items, filters, sort],
  );

  const clearAll = () => setFilters(EMPTY_CLOSET_FILTERS);

  if (isLoading) return <ClosetGridSkeleton />;

  // Empty closet — the page's copy owns this state, no chrome around it.
  if (items.length === 0) {
    return (
      <ClosetGrid
        items={items}
        emptyIcon={emptyIcon}
        emptyTitle={emptyTitle}
        emptySubtitle={emptySubtitle}
        actionLabel={actionLabel}
        onAction={onAction}
      />
    );
  }

  return (
    <div>
      <ClosetFilterControls
        items={items}
        filters={filters}
        onFiltersChange={setFilters}
        sort={sort}
        onSortChange={setSort}
        filteredCount={filtered.length}
        sticky={stickyToolbar ? 'tabs' : undefined}
      />

      {filtered.length === 0 ? (
        <EmptyState
          icon="filter"
          title="No items match"
          subtitle="Nothing in this closet fits those filters — try removing one."
          actionLabel="Clear filters"
          onAction={clearAll}
          compact
        />
      ) : editable ? (
        <div className="grid grid-cols-2 gap-[max(4px,var(--density-row-gap))] px-4 sm:grid-cols-3 sm:px-6 lg:grid-cols-5 xl:grid-cols-6">
          {filtered.map((item) => (
            <EditableClosetTile key={item.id} item={item} />
          ))}
        </div>
      ) : (
        <ClosetGrid items={filtered} />
      )}

      {filtered.length > 0 ? footer : null}
    </div>
  );
}
