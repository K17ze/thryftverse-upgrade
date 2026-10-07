import React from 'react';
import { Icon } from '@/components/ui/Icon';
import {
  type AuctionPriceBand,
  type AuctionScope,
  AUCTION_PRICE_BANDS,
  priceBandVisible,
} from './AuctionsHubPrimitives';
import type { useAuctionFacets } from '@/lib/hooks/auction-queries';

export function AuctionsFilterSortBar({
  scope,
  facets,
  selectedCategories,
  onToggleCategory,
  queryInput,
  onQueryChange,
  priceBand,
  onSelectPrice,
  isLoading,
  isError,
  scopedLength,
  liveSort,
  onSelectLiveSort,
}: {
  scope: AuctionScope;
  facets?: ReturnType<typeof useAuctionFacets>['facets'];
  selectedCategories: ReadonlySet<string>;
  onToggleCategory: (categoryId: string) => void;
  /** Immediate input value — the workflow debounces it into the wire's
   *  `query` param. */
  queryInput: string;
  onQueryChange: (value: string) => void;
  /** Single-select band; re-tapping the active chip clears it. */
  priceBand: AuctionPriceBand | null;
  onSelectPrice: (band: AuctionPriceBand | null) => void;
  isLoading: boolean;
  isError: boolean;
  scopedLength: number;
  liveSort: 'ending' | 'bids';
  onSelectLiveSort: (sort: 'ending' | 'bids') => void;
}) {
  // Price chips exist only while the facet spectrum is real — a
  // single-price board (min === max) makes every band a dead filter.
  const priceBands =
    scope !== 'watching' && facets && facets.price.min < facets.price.max
      ? AUCTION_PRICE_BANDS.filter((band) =>
          priceBandVisible(band, facets.price.min, facets.price.max),
        )
      : [];

  /** Live-scope ordering — ending soonest is the default; the board can
   *  flip to the contested lots. Rendered only while the board has more
   *  than one lot to order. */
  const showSort =
    scope === 'live' && !isLoading && !isError && scopedLength > 1;

  return (
    <>
      {/* Board search + category filter — one chip-row grammar: a compact
          field at chip height beside facet-driven category chips, each a
          real constraint with its live count. Category chips hide when
          the inventory has ≤1 category or no facets (a facet failure
          narrows nothing); the field stands alone either way. */}
      {scope !== 'watching' ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <label className="relative block w-full sm:w-60">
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
          {(facets?.categories.length ?? 0) > 1 ? (
            <div
              className="flex flex-wrap items-center gap-x-2 gap-y-1"
              role="group"
              aria-label="Filter by category"
            >
              <span className="text-meta text-text-muted">Category</span>
              {facets!.categories.map((category, index) => {
                const active = selectedCategories.has(category.id);
                return (
                  <React.Fragment key={category.id}>
                    {index > 0 ? (
                      <span aria-hidden className="h-3.5 w-px bg-border-subtle" />
                    ) : null}
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => onToggleCategory(category.id)}
                      className={`pressable relative text-body after:absolute after:-inset-y-1 after:content-[""] ${
                        active
                          ? 'font-semibold text-text-primary'
                          : 'font-medium text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {category.label.charAt(0).toUpperCase() + category.label.slice(1)}
                      <span className="tnum font-normal text-text-muted">
                        {' '}{category.count}
                      </span>
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* One toolbar row for the secondary constraints — price bands on
          the left (single-select over the facet's real spectrum; only
          bands that can still match are offered), the live-order toggle
          pinned right (filters left, sort right — the catalogue
          convention). Either half renders the row. */}
      {priceBands.length > 0 || showSort ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-2">
          {priceBands.length > 0 ? (
            <div
              className="flex flex-wrap items-center gap-x-2 gap-y-1"
              role="group"
              aria-label="Filter by price"
            >
              <span className="text-meta text-text-muted">Price</span>
              {priceBands.map((band, index) => {
                const active = priceBand?.key === band.key;
                return (
                  <React.Fragment key={band.key}>
                    {index > 0 ? (
                      <span aria-hidden className="h-3.5 w-px bg-border-subtle" />
                    ) : null}
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => onSelectPrice(active ? null : band)}
                      className={`pressable relative text-body after:absolute after:-inset-y-1 after:content-[""] ${
                        active
                          ? 'font-semibold text-text-primary'
                          : 'font-medium text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {band.label}
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          ) : null}
          {showSort ? (
            <div
              className="ml-auto flex items-center gap-2"
              role="group"
              aria-label="Sort live auctions"
            >
              <span className="text-meta text-text-muted">Sort</span>
              {(
                [
                  { key: 'ending' as const, label: 'Ending soon' },
                  { key: 'bids' as const, label: 'Most bids' },
                ]
              ).map((option, index) => (
                <React.Fragment key={option.key}>
                  {index > 0 ? (
                    <span aria-hidden className="h-3.5 w-px bg-border-subtle" />
                  ) : null}
                  <button
                    type="button"
                    aria-pressed={liveSort === option.key}
                    onClick={() => onSelectLiveSort(option.key)}
                    className={`pressable relative text-body font-medium after:absolute after:-inset-y-1 after:content-[""] ${
                      liveSort === option.key
                        ? 'font-semibold text-text-primary'
                        : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {option.label}
                  </button>
                </React.Fragment>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
