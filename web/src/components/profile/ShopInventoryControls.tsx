'use client';

/**
 * ShopInventoryControls — port of the native ShopInventoryControls row on
 * the Listings tab: a shop-local search field (debounced upstream into
 * the listings query) plus the sort trigger. The trigger shows the
 * current sort label and opens a sheet with the three catalogue sorts as
 * radio options — same Sheet grammar as BoardSortControl /
 * ClosetSortControl, radio semantics on the options.
 */

import { useState } from 'react';
import { ScopedSearchField } from '@/components/ui/ScopedSearchField';
import { Sheet } from '@/components/ui/Sheet';
import { Chip } from '@/components/ui/Chip';
import { Icon } from '@/components/ui/Icon';
import type { UserListingSort } from '@/lib/api/services/listings';

export const SHOP_SORT_OPTIONS: { value: UserListingSort; label: string }[] = [
  { value: 'newest', label: 'Newest' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
];

interface ShopInventoryControlsProps {
  /** Immediate field value — the parent debounces it into the query. */
  searchText: string;
  onSearchChange: (value: string) => void;
  sort: UserListingSort;
  onSortChange: (sort: UserListingSort) => void;
}

export function ShopInventoryControls({
  searchText,
  onSearchChange,
  sort,
  onSortChange,
}: ShopInventoryControlsProps) {
  const [sortOpen, setSortOpen] = useState(false);
  const current =
    SHOP_SORT_OPTIONS.find((o) => o.value === sort) ?? SHOP_SORT_OPTIONS[0];

  return (
    <div className="flex items-center gap-2 px-4 pb-3 sm:px-6">
      <ScopedSearchField
        className="min-w-0 flex-1"
        value={searchText}
        onChange={onSearchChange}
        placeholder="Search this shop"
        aria-label="Search this shop"
        clearLabel="Clear search"
        maxLength={120}
      />
      {/* Same thin-outline chip grammar as the closet/board sort
          triggers — the chevron carries the dropdown meaning. */}
      <Chip
        icon="sort"
        onClick={() => setSortOpen(true)}
        aria-haspopup="dialog"
        aria-label={`Sort items, currently ${current.label}`}
      >
        {current.label}
        <Icon name="chevronDown" size={14} className="text-text-muted" />
      </Chip>

      <Sheet open={sortOpen} onClose={() => setSortOpen(false)} title="Sort items" maxWidth={400}>
        <ul className="py-2" role="radiogroup" aria-label="Sort items">
          {SHOP_SORT_OPTIONS.map((o) => {
            const active = o.value === sort;
            return (
              <li key={o.value}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    onSortChange(o.value);
                    setSortOpen(false);
                  }}
                  className="pressable flex h-12 w-full items-center justify-between px-5 text-left hover:bg-surface-alt"
                >
                  <span
                    className={`text-body ${
                      active
                        ? 'font-semibold text-text-primary'
                        : 'text-text-secondary'
                    }`}
                  >
                    {o.label}
                  </span>
                  {active ? (
                    <Icon name="check" size={18} className="text-brand" />
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      </Sheet>
    </div>
  );
}
