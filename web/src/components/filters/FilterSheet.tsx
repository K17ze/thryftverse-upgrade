'use client';

/**
 * FilterSheet — the sub-lg facet editor for search/category/browse results.
 * Factored into domain subcomponents:
 * - FilterPrimitives: SectionLabel, FacetChips, CheckRow, FIELD styling
 * - useFilterSheetWorkflow: counted facets derivation, directory categories, canonical logic
 *
 * CTA count contract (eBay filtering grammar): the primary action carries
 * the live result count — "See 1,204 results". Facets apply immediately
 * (every toggle writes through), so the number is always the set the grid
 * will show on dismiss — never a pending-state guess. When no honest
 * number exists yet (live fetch in flight) the CTA degrades to "Show
 * results" rather than fabricating one. The backend reports a catalogue
 * total per query+filters but no cap, so no "5,000+" state exists to
 * render.
 *
 * Reset rule (eBay): "Clear all" only earns its place when two or more
 * filters are active — a single selection is removed by its own chip or
 * checkbox, and a global reset next to it is noise.
 */

import { Sheet } from '@/components/ui/Sheet';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Icon } from '@/components/ui/Icon';
import type { Listing } from '@/lib/contracts/domain';
import {
  CONDITION_OPTIONS,
  countActiveFilters,
  EMPTY_FILTERS,
  SELLER_RATING_FLOORS,
  type ListingFilters,
} from './filterTypes';
import {
  SectionLabel,
  FacetChips,
  CheckRow,
  RadioRow,
  toggleValue,
} from './FilterPrimitives';
import { PriceRangeField } from './PriceRangeField';
import { MySizesFilterChips } from './MySizesFilterChips';
import { useFilterSheetWorkflow } from './useFilterSheetWorkflow';
import type { FacetMatchMode } from '@/components/search/facetCounts';
import { catalogueFacetOptions, toggleCatalogueValue } from '@/components/search/catalogueFacetOptions';
import { CatalogueFacetStatus, type CatalogueFacetState } from '@/components/search/CatalogueFacetStatus';

interface FilterSheetProps {
  catalogueFacets?: CatalogueFacetState;
  limitedCatalogueScope?: boolean;
  countsKnown?: boolean;
  matchMode?: FacetMatchMode;
  open: boolean;
  onClose: () => void;
  listings: Listing[];
  filters: ListingFilters;
  onChange: (next: ListingFilters) => void;
  /** Live result count for the current filter set — null while no honest
   *  number exists (live fetch in flight); the CTA drops the numeral
   *  rather than showing a stale or fabricated one. */
  resultCount: number | null;
  hideCategory?: boolean;
  /** The surface's server-side scope for the price-histogram facet —
   *  forwarded to PriceRangeField (absent → plain slider, no fetch). */
  histogramScope?: {
    query?: string;
    category?: string;
    subcategory?: string;
  };
  onSaveSearch?: () => void;
}

export function FilterSheet({
  open,
  onClose,
  listings,
  filters,
  onChange,
  resultCount,
  hideCategory,
  histogramScope,
  onSaveSearch,
  matchMode,
  countsKnown = true,
  catalogueFacets,
  limitedCatalogueScope = false,
}: FilterSheetProps) {
  const {
    categoryOptions,
    canonicalCategory,
    toggleCategory,
    brandOptions: localBrandOptions,
    sizeOptions: localSizeOptions,
    colourOptions,
    materialOptions,
    conditionCounts,
    soldCount,
    saleCount,
    offersCount,
    freeDeliveryCount,
    toggleCondition,
  } = useFilterSheetWorkflow(listings, filters, onChange, matchMode);
  const catalogueCountsKnown = !!catalogueFacets && !catalogueFacets.pending && !catalogueFacets.failed;
  const brandOptions = catalogueFacets ? catalogueFacetOptions(catalogueFacets.data?.groups.brands, filters.brands, 'brand', catalogueCountsKnown) : localBrandOptions;
  const sizeOptions = catalogueFacets ? catalogueFacetOptions(catalogueFacets.data?.groups.sizes, filters.sizes, 'size', catalogueCountsKnown) : localSizeOptions;
  // Server-backed since the category wave — the alias-merged department
  // group with catalogue-wide counts under the current scope; the local
  // derivation stays the fixture/degraded fallback. Selected=[] so the
  // sheet's chips render exactly the server's department options (the
  // 'All' chip beside them clears the dimension).
  const categoryChipOptions = catalogueFacets ? catalogueFacetOptions(catalogueFacets.data?.groups.category, [], 'category', catalogueCountsKnown) : categoryOptions;
  // Server-backed since migration 418 — the declared colour/material facets
  // with catalogue-wide counts; the held-set derivation stays the
  // fixture/degraded fallback.
  const colourOptionsFinal = catalogueFacets ? catalogueFacetOptions(catalogueFacets.data?.groups.colours, filters.colours, 'colour', catalogueCountsKnown) : colourOptions;
  const materialOptionsFinal = catalogueFacets ? catalogueFacetOptions(catalogueFacets.data?.groups.materials, filters.materials, 'material', catalogueCountsKnown) : materialOptions;
  // Server-backed shipping facet — the free-delivery count over the WHOLE
  // catalogue under the current scope (the group self-relaxes its own clause,
  // so a selected toggle never counts itself out). The page-scoped held-set
  // derivation stays the fixture/degraded fallback, exactly like the other
  // server-backed groups.
  const serverFreeDeliveryCount = catalogueFacets?.data?.groups.shipping?.options.find(
    (option) => option.value === 'free',
  )?.count;
  const freeDeliveryCountFinal =
    catalogueCountsKnown && serverFreeDeliveryCount !== undefined
      ? serverFreeDeliveryCount
      : freeDeliveryCount;

  return (
    <Sheet open={open} onClose={onClose} title="Filters" maxWidth={480}>
      <div className="flex min-h-full flex-col">
        <div className="flex-1 space-y-7 px-5 py-5">
          {catalogueFacets ? <CatalogueFacetStatus state={catalogueFacets} limitedScope={limitedCatalogueScope} /> : null}
          {onSaveSearch ? (
            <button
              type="button"
              onClick={onSaveSearch}
              className="pressable -mx-2 flex h-11 w-[calc(100%+16px)] items-center gap-3 rounded-md px-2 text-left text-body font-medium text-text-primary hover:bg-surface-alt"
            >
              <Icon name="bookmark" size={18} className="text-text-secondary" />
              Save search
            </button>
          ) : null}

          {/* Section order: Category → Brand → Size → Colour → Material → Condition → Seller rating → Show → Price */}
          {hideCategory ? null : (
            <section>
              <SectionLabel>Category</SectionLabel>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <Chip
                  selected={filters.categories.length === 0}
                  onClick={() => onChange({ ...filters, categories: [] })}
                >
                  All
                </Chip>
                {categoryChipOptions.map((o) => (
                  <Chip
                    key={o.value}
                    selected={filters.categories.some(
                      (c) => canonicalCategory(c) === o.value,
                    )}
                    onClick={() => toggleCategory(o.value)}
                  >
                    {o.label}
                    {/* Counter appended as "(12)" — eBay chip grammar:
                        the numeral rides the label, never "12 selected".
                        Server-backed groups gate on the facet fetch state. */}
                    <span className="tnum opacity-60" aria-label={(catalogueFacets ? catalogueCountsKnown : countsKnown) ? undefined : 'Count unavailable'}>({(catalogueFacets ? catalogueCountsKnown : countsKnown) ? o.count : '—'})</span>
                  </Chip>
                ))}
              </div>
            </section>
          )}

          {brandOptions.length > 0 || catalogueFacets ? (
            <section>
              <SectionLabel>Brand</SectionLabel>
              <FacetChips
                options={brandOptions}
                countsKnown={catalogueFacets ? catalogueCountsKnown : countsKnown}
                preserveValueCase={!!catalogueFacets}
                searchLabel="brand"
                selected={filters.brands}
                onToggle={(o) =>
                  onChange({
                    ...filters,
                    brands: catalogueFacets ? toggleCatalogueValue(filters.brands, o.value) : toggleValue(filters.brands, o.label),
                  })
                }
              />
              {brandOptions.length === 0 ? <p className="mt-2 text-caption text-text-muted">{catalogueFacets?.pending ? 'Loading options…' : catalogueFacets?.failed ? 'Options unavailable' : 'No options available'}</p> : null}
            </section>
          ) : null}

          {sizeOptions.length > 0 || catalogueFacets ? (
            <section>
              <SectionLabel>Size</SectionLabel>
              {/* The buyer's declared sizes (migration 426) — one tap instead
                  of retyping. Self-hides for guests/empty profiles. */}
              <MySizesFilterChips
                active={open}
                selected={filters.sizes}
                onToggle={(label) =>
                  onChange({ ...filters, sizes: toggleValue(filters.sizes, label) })
                }
              />
              <FacetChips
                options={sizeOptions}
                countsKnown={catalogueFacets ? catalogueCountsKnown : countsKnown}
                preserveValueCase={!!catalogueFacets}
                searchLabel="size"
                selected={filters.sizes}
                onToggle={(o) =>
                  onChange({
                    ...filters,
                    sizes: catalogueFacets ? toggleCatalogueValue(filters.sizes, o.value) : toggleValue(filters.sizes, o.label),
                  })
                }
              />
              {sizeOptions.length === 0 ? <p className="mt-2 text-caption text-text-muted">{catalogueFacets?.pending ? 'Loading options…' : catalogueFacets?.failed ? 'Options unavailable' : 'No options available'}</p> : null}
            </section>
          ) : null}

          {colourOptionsFinal.length > 0 || catalogueFacets ? (
            <section>
              <SectionLabel>Colour</SectionLabel>
              <FacetChips
                options={colourOptionsFinal}
                countsKnown={catalogueFacets ? catalogueCountsKnown : countsKnown}
                preserveValueCase={!!catalogueFacets}
                selected={filters.colours}
                onToggle={(o) =>
                  onChange({
                    ...filters,
                    colours: toggleValue(filters.colours, o.value),
                  })
                }
              />
              {colourOptionsFinal.length === 0 ? <p className="mt-2 text-caption text-text-muted">{catalogueFacets?.pending ? 'Loading options…' : catalogueFacets?.failed ? 'Options unavailable' : 'No options available'}</p> : null}
            </section>
          ) : null}

          {materialOptionsFinal.length > 0 || catalogueFacets ? (
            <section>
              <SectionLabel>Material</SectionLabel>
              <FacetChips
                options={materialOptionsFinal}
                countsKnown={catalogueFacets ? catalogueCountsKnown : countsKnown}
                preserveValueCase={!!catalogueFacets}
                selected={filters.materials}
                onToggle={(o) =>
                  onChange({
                    ...filters,
                    materials: toggleValue(filters.materials, o.value),
                  })
                }
              />
              {materialOptionsFinal.length === 0 ? <p className="mt-2 text-caption text-text-muted">{catalogueFacets?.pending ? 'Loading options…' : catalogueFacets?.failed ? 'Options unavailable' : 'No options available'}</p> : null}
            </section>
          ) : null}

          <section>
            <SectionLabel>Condition</SectionLabel>
            <div className="mt-1">
              {CONDITION_OPTIONS.map((c) => (
                <CheckRow
                  key={c}
                  label={c}
                  checked={filters.conditions.includes(c)}
                  count={countsKnown ? conditionCounts.get(c) ?? 0 : null}
                  onToggle={() => toggleCondition(c)}
                />
              ))}
            </div>
          </section>

          {/* eBay "Seller rating" — single-select floor. Radio semantics:
              picking a rung replaces the floor, re-picking clears it. No
              counts: the facet engine tallies option values, not floors. */}
          <section>
            <SectionLabel>Seller rating</SectionLabel>
            <div className="mt-1" role="radiogroup" aria-label="Seller rating">
              {SELLER_RATING_FLOORS.map((floor) => (
                <RadioRow
                  key={floor}
                  label={`${floor} & up`}
                  checked={filters.minSellerRating === floor}
                  onToggle={() =>
                    onChange({
                      ...filters,
                      minSellerRating: filters.minSellerRating === floor ? null : floor,
                    })
                  }
                />
              ))}
            </div>
          </section>

          {soldCount > 0 ||
          saleCount > 0 ||
          offersCount > 0 ||
          freeDeliveryCountFinal > 0 ||
          filters.includeSold ||
          filters.onSale ||
          filters.openToOffers ||
          filters.freeDelivery ? (
            <section>
              <SectionLabel>Show</SectionLabel>
              <div className="mt-1">
                {saleCount > 0 || filters.onSale ? (
                  <CheckRow
                    label="On sale"
                    checked={filters.onSale}
                    count={countsKnown ? saleCount : null}
                    onToggle={() =>
                      onChange({ ...filters, onSale: !filters.onSale })
                    }
                  />
                ) : null}
                {offersCount > 0 || filters.openToOffers ? (
                  <CheckRow
                    label="Open to offers"
                    checked={filters.openToOffers}
                    count={countsKnown ? offersCount : null}
                    onToggle={() =>
                      onChange({
                        ...filters,
                        openToOffers: !filters.openToOffers,
                      })
                    }
                  />
                ) : null}
                {freeDeliveryCountFinal > 0 || filters.freeDelivery ? (
                  <CheckRow
                    label="Free delivery"
                    checked={filters.freeDelivery}
                    count={countsKnown ? freeDeliveryCountFinal : null}
                    onToggle={() =>
                      onChange({
                        ...filters,
                        freeDelivery: !filters.freeDelivery,
                      })
                    }
                  />
                ) : null}
                {soldCount > 0 || filters.includeSold ? (
                  <CheckRow
                    label="Sold items"
                    checked={filters.includeSold}
                    count={countsKnown ? soldCount : null}
                    onToggle={() =>
                      onChange({ ...filters, includeSold: !filters.includeSold })
                    }
                  />
                ) : null}
              </div>
            </section>
          ) : null}

          <section>
            <SectionLabel>Price</SectionLabel>
            <PriceRangeField
              variant="sheet"
              listings={listings}
              filters={filters}
              onChange={onChange}
              histogramScope={histogramScope}
            />
          </section>
        </div>

        <div className="sticky bottom-0 flex items-center gap-2 border-t border-border-subtle bg-surface px-5 py-4">
          {/* Reset rule (eBay): a bulk clear only exists when two or more
              filters are active — with one selection its own chip or
              checkbox removes it directly. */}
          {countActiveFilters(filters) > 1 ? (
            <Button
              variant="quiet"
              size="sm"
              onClick={() => onChange(EMPTY_FILTERS)}
            >
              Clear all
            </Button>
          ) : null}
          <Button variant="primary" size="md" fullWidth onClick={onClose}>
            <span className="tnum">
              {resultCount != null
                ? `See ${resultCount.toLocaleString('en-GB')} results`
                : 'Show results'}
            </span>
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
