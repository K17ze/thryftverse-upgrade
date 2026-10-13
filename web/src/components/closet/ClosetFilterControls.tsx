'use client';

/**
 * ClosetFilterControls — the filter chrome shared by every surface that
 * browses one seller's listing set: the closet (/u/[username], /profile)
 * and the bundle builder (/u/[username]/bundle). One grammar, three rows
 * that earn their place:
 *   1. toolbar — search (flexes) + sort + the Filters sheet trigger,
 *   2. chip rail — Price drops → All → stocked brands,
 *   3. applied-filter chips — removable, with "N of M" truth.
 * Facets come from `extractClosetFacets(items)`, so options and counts
 * are always the seller's real inventory — dead facets never render.
 */

import { useMemo, useState } from 'react';
import type { Listing } from '@/lib/contracts/domain';
import { CollapsibleChrome } from '@/components/layout/CollapsibleChrome';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Icon } from '@/components/ui/Icon';
import { ClosetBrandRail } from './ClosetBrandRail';
import { ClosetFilterSheet } from './ClosetFilterSheet';
import { ClosetSortControl } from './ClosetSortControl';
import {
  categoryLabel,
  countActiveClosetFilters,
  countClosetFacetFilters,
  EMPTY_CLOSET_FILTERS,
  extractClosetFacets,
  facetHasChoice,
  priceDropCount,
  type ClosetFilters,
  type ClosetSortKey,
} from './closetFilters';

interface ClosetFilterControlsProps {
  /** The unfiltered listing set — facets and counts derive from it. */
  items: Listing[];
  filters: ClosetFilters;
  onFiltersChange: (next: ClosetFilters) => void;
  sort: ClosetSortKey;
  onSortChange: (sort: ClosetSortKey) => void;
  /** Live count of listings matching `filters` — sheet CTA + "N of M". */
  filteredCount: number;
  searchPlaceholder?: string;
  /** Page gutters — false when the caller's container already pads
   *  (e.g. the bundle builder's two-column grid). */
  padded?: boolean;
  /** Sticky pin: 'tabs' sits flush under the profile tab rail (56px
   *  header + 48px rail = 104; 64 + 48 = 112 from md), 'header' sits
   *  under the site header alone (bundle builder has no tab rail). */
  sticky?: 'tabs' | 'header';
}

/** Applied-filter token — the thin-outline chip grammar (Vinted parity:
 *  hairline border, no fill); the × affordance is the named action, the
 *  label is inert text. */
function RemovableChip({
  label,
  removeLabel,
  onRemove,
}: {
  label: string;
  removeLabel?: string;
  onRemove: () => void;
}) {
  return (
    <Chip onRemove={onRemove} removeLabel={removeLabel ?? `Remove ${label} filter`}>
      {label}
    </Chip>
  );
}

export function ClosetFilterControls({
  items,
  filters,
  onFiltersChange,
  sort,
  onSortChange,
  filteredCount,
  searchPlaceholder = 'Search this closet',
  padded = true,
  sticky,
}: ClosetFilterControlsProps) {
  const [sheetOpen, setSheetOpen] = useState(false);

  const facets = useMemo(() => extractClosetFacets(items), [items]);
  const priceDrops = useMemo(() => priceDropCount(items), [items]);

  const facetCount = countClosetFacetFilters(filters);
  const activeCount = countActiveClosetFilters(filters);
  const showFiltersButton =
    facetHasChoice(facets.brands) ||
    facetHasChoice(facets.sizes) ||
    facetHasChoice(facets.conditions) ||
    facetHasChoice(facets.categories);

  const set = (patch: Partial<ClosetFilters>) =>
    onFiltersChange({ ...filters, ...patch });
  const clearAll = () => onFiltersChange(EMPTY_CLOSET_FILTERS);
  const removeSize = (size: string) =>
    onFiltersChange({ ...filters, sizes: filters.sizes.filter((s) => s !== size) });
  const removeCondition = (c: (typeof filters.conditions)[number]) =>
    onFiltersChange({
      ...filters,
      conditions: filters.conditions.filter((x) => x !== c),
    });

  const gutter = padded ? 'px-4 sm:px-6' : '';
  const stickyClass =
    sticky === 'tabs'
      ? 'sticky top-26 z-elevated bg-background pt-2.5 md:top-30'
      : sticky === 'header'
        ? 'sticky top-14 z-elevated bg-background pt-2.5 md:top-18'
        : '';

  const query = filters.query.trim();

  return (
    <>
      {/* Toolbar — one row: search flexes, sort + filters hold their width
          (mobile ClosetToolbar parity). When `sticky` is set the wrapper
          also carries the shared scroll-away grammar — pinned flush under
          the header it retreats on scroll-down; pinned under the tab rail
          it travels the extra clearance to fully clear the masthead.
          Unpinned callers get an inert wrapper. */}
      <CollapsibleChrome
        className={`flex items-center gap-2 ${gutter} pb-2.5 ${stickyClass} flex-wrap sm:flex-nowrap`}
      >
        {/* On a 390px viewport the sort + filter controls leave ~90px —
            the field wraps to its own full-width row rather than clip its
            placeholder mid-word; sm+ restores the single-row grammar. */}
        <div className="relative min-w-0 basis-full order-last flex-1 sm:order-none sm:basis-auto">
          <Icon
            name="search"
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
          />
          <input
            value={filters.query}
            onChange={(e) => set({ query: e.target.value })}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            autoComplete="off"
            className="h-9 w-full rounded-md border border-transparent bg-surface-alt pl-9 pr-10 text-body text-input-text placeholder:text-text-muted focus:border-border"
          />
          {filters.query.length > 0 ? (
            <button
              type="button"
              onClick={() => set({ query: '' })}
              aria-label="Clear search"
              className="pressable absolute right-1 top-1/2 flex h-11 w-9 -translate-y-1/2 items-center justify-center rounded-full text-text-muted hover:text-text-primary"
            >
              <Icon name="close" size={14} />
            </button>
          ) : null}
        </div>
        <ClosetSortControl value={sort} onChange={onSortChange} />
        {showFiltersButton ? (
          <Button
            variant="outline"
            size="sm"
            icon="filter"
            onClick={() => setSheetOpen(true)}
          >
            Filters{facetCount > 0 ? ` · ${facetCount}` : ''}
          </Button>
        ) : null}
      </CollapsibleChrome>

      {/* Chip rail — "Price drops" leads (mobile ClosetPriceDropChip
          parity), then All + the brands they stock. The rail earns its row
          when the closet has discounted items or a real brand choice. */}
      {facets.brands.length > 1 || priceDrops > 0 ? (
        <ClosetBrandRail
          brands={facets.brands.length > 1 ? facets.brands : []}
          active={filters.brand}
          onSelect={(brand) => set({ brand })}
          priceDrops={priceDrops}
          priceDropsSelected={filters.priceDropsOnly}
          onTogglePriceDrops={() => set({ priceDropsOnly: !filters.priceDropsOnly })}
          padded={padded}
        />
      ) : null}

      {activeCount > 0 ? (
        <div className={`flex flex-wrap items-center gap-1.5 ${gutter} pb-3`}>
          {query ? (
            <RemovableChip
              label={`“${query}”`}
              removeLabel="Remove search filter"
              onRemove={() => set({ query: '' })}
            />
          ) : null}
          {filters.brand ? (
            <RemovableChip
              label={filters.brand}
              removeLabel={`Remove brand filter ${filters.brand}`}
              onRemove={() => set({ brand: null })}
            />
          ) : null}
          {filters.sizes.map((s) => (
            <RemovableChip
              key={s}
              label={`Size ${s}`}
              removeLabel={`Remove size filter ${s}`}
              onRemove={() => removeSize(s)}
            />
          ))}
          {filters.conditions.map((c) => (
            <RemovableChip
              key={c}
              label={c}
              removeLabel={`Remove condition filter ${c}`}
              onRemove={() => removeCondition(c)}
            />
          ))}
          {filters.category ? (
            <RemovableChip
              label={categoryLabel(filters.category)}
              removeLabel={`Remove category filter ${categoryLabel(filters.category)}`}
              onRemove={() => set({ category: null })}
            />
          ) : null}
          {filters.priceDropsOnly ? (
            <RemovableChip
              label="Price drops"
              removeLabel="Remove price-drops filter"
              onRemove={() => set({ priceDropsOnly: false })}
            />
          ) : null}
          <button
            type="button"
            onClick={clearAll}
            className="pressable ml-1 text-caption font-medium text-text-secondary hover:text-text-primary"
          >
            Clear all
          </button>
          <span className="tnum ml-auto text-meta text-text-muted">
            {filteredCount} of {items.length}
          </span>
        </div>
      ) : null}

      <ClosetFilterSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        filters={filters}
        onChange={onFiltersChange}
        facets={facets}
        resultCount={filteredCount}
      />
    </>
  );
}
