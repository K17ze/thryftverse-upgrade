'use client';

/**
 * ListingManagementToolbar — the filter rail + sort group for
 * /seller-hub/listings. Same grammar as the sibling surfaces: a
 * SegmentedControl for status, the hub's quiet sort buttons, and a
 * truthful count of what's in view.
 */

import React from 'react';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import type {
  ListingFilterBucket,
  ListingSortKey,
  ListingStatusFilter,
} from './listingManagementModel';
import { useLocale } from '@/lib/i18n';

/**
 * The chips a seller can ask the shelf for. The words are the shared inventory
 * vocabulary (`inventory.tabs.*`) the native tab strip uses, so both clients name
 * the same buckets in the reader's language.
 *
 * The native strip also offers `underReview`, which this surface does not: a
 * listing held for review is reachable here only under All. That chip needs
 * filter logic, not a label, so it is not smuggled in as a word.
 */
const FILTERS: { value: ListingStatusFilter; labelKey: string }[] = [
  { value: 'all', labelKey: 'inventory.tabs.all' },
  { value: 'active', labelKey: 'inventory.tabs.active' },
  { value: 'paused', labelKey: 'inventory.tabs.paused' },
  { value: 'sold', labelKey: 'inventory.tabs.sold' },
  { value: 'draft', labelKey: 'inventory.tabs.draft' },
];

/**
 * `newest` and `likes` resolve through the shared sort vocabulary the search and
 * profile surfaces already use. `views` has no shared word: no surface in the
 * catalogue offers a most-viewed option, and this client resolves a missing key
 * by printing the key, so naming one here would put a path on a control. It
 * stays an explicit English literal and a tracked translation gap instead.
 */
const SORTS: { key: ListingSortKey; label: string; labelKey?: string }[] = [
  { key: 'newest', label: 'Newest', labelKey: 'search.sort.newest' },
  { key: 'views', label: 'Views' },
  { key: 'likes', label: 'Likes', labelKey: 'search.sort.mostLiked' },
];

export function ListingManagementToolbar({
  filter,
  onFilter,
  sort,
  onSort,
  counts,
  visibleCount,
  totalCount,
}: {
  filter: ListingStatusFilter;
  onFilter: (f: ListingStatusFilter) => void;
  sort: ListingSortKey;
  onSort: (s: ListingSortKey) => void;
  /** Per-status counts for the tab badges — mirrors mobile's tab counts. */
  counts: Record<ListingFilterBucket, number>;
  visibleCount: number;
  totalCount: number;
}) {
  const { t } = useLocale();
  const options = FILTERS.map((f) => ({
    value: f.value,
    label: t(f.labelKey),
    count: f.value === 'all' ? totalCount : counts[f.value],
  }));
  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
      <SegmentedControl options={options} value={filter} onChange={onFilter} />
      <div className="flex items-center gap-x-2" role="group" aria-label="Sort listings">
        <span className="mr-1 text-meta text-text-muted">
          {visibleCount} of {totalCount}
        </span>
        <span className="text-caption text-text-muted">Sort</span>
        {SORTS.map((s, index) => (
          <React.Fragment key={s.key}>
            {index > 0 ? (
              <span aria-hidden className="h-3 w-px bg-border-subtle" />
            ) : null}
            <button
              type="button"
              onClick={() => onSort(s.key)}
              aria-pressed={sort === s.key}
              className={`pressable relative text-caption after:absolute after:-inset-x-1.5 after:-inset-y-2.5 after:content-[""] ${
                sort === s.key
                  ? 'font-semibold text-text-primary'
                  : 'font-medium text-text-muted hover:text-text-primary'
              }`}
            >
              {s.labelKey ? t(s.labelKey) : s.label}
            </button>
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}
