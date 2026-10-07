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
  type ListingFilters,
} from './filterTypes';
import {
  SectionLabel,
  FacetChips,
  CheckRow,
  toggleValue,
} from './FilterPrimitives';
import { PriceRangeField } from './PriceRangeField';
import { useFilterSheetWorkflow } from './useFilterSheetWorkflow';

interface FilterSheetProps {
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
}: FilterSheetProps) {
  const {
    categoryOptions,
    canonicalCategory,
    toggleCategory,
    brandOptions,
    sizeOptions,
    colourOptions,
    conditionCounts,
    soldCount,
    saleCount,
    offersCount,
    freeDeliveryCount,
    toggleCondition,
  } = useFilterSheetWorkflow(listings, filters, onChange);

  return (
    <Sheet open={open} onClose={onClose} title="Filters" maxWidth={480}>
      <div className="flex min-h-full flex-col">
        <div className="flex-1 space-y-7 px-5 py-5">
          {onSaveSearch ? (
            <button
              type="button"
              onClick={onSaveSearch}
              className="pressable -mx-2 flex h-11 w-[calc(100%+16px)] items-center gap-3 rounded-md px-2 text-left text-body-emphasis font-medium text-text-primary hover:bg-surface-alt"
            >
              <Icon name="bookmark" size={18} className="text-text-secondary" />
              Save search
            </button>
          ) : null}

          {/* Section order: Category → Brand → Size → Colour → Condition → Show → Price */}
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
                {categoryOptions.map((o) => (
                  <Chip
                    key={o.value}
                    selected={filters.categories.some(
                      (c) => canonicalCategory(c) === o.value,
                    )}
                    onClick={() => toggleCategory(o.value)}
                  >
                    {o.label}
                    {/* Counter appended as "(12)" — eBay chip grammar:
                        the numeral rides the label, never "12 selected". */}
                    <span className="tnum opacity-60">({o.count})</span>
                  </Chip>
                ))}
              </div>
            </section>
          )}

          {brandOptions.length > 0 ? (
            <section>
              <SectionLabel>Brand</SectionLabel>
              <FacetChips
                options={brandOptions}
                selected={filters.brands}
                onToggle={(o) =>
                  onChange({
                    ...filters,
                    brands: toggleValue(filters.brands, o.label),
                  })
                }
              />
            </section>
          ) : null}

          {sizeOptions.length > 0 ? (
            <section>
              <SectionLabel>Size</SectionLabel>
              <FacetChips
                options={sizeOptions}
                selected={filters.sizes}
                onToggle={(o) =>
                  onChange({
                    ...filters,
                    sizes: toggleValue(filters.sizes, o.label),
                  })
                }
              />
            </section>
          ) : null}

          {colourOptions.length > 0 ? (
            <section>
              <SectionLabel>Colour</SectionLabel>
              <FacetChips
                options={colourOptions}
                selected={filters.colours}
                onToggle={(o) =>
                  onChange({
                    ...filters,
                    colours: toggleValue(filters.colours, o.value),
                  })
                }
              />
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
                  count={conditionCounts.get(c) ?? 0}
                  onToggle={() => toggleCondition(c)}
                />
              ))}
            </div>
          </section>

          {soldCount > 0 ||
          saleCount > 0 ||
          offersCount > 0 ||
          freeDeliveryCount > 0 ||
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
                    count={saleCount}
                    onToggle={() =>
                      onChange({ ...filters, onSale: !filters.onSale })
                    }
                  />
                ) : null}
                {offersCount > 0 || filters.openToOffers ? (
                  <CheckRow
                    label="Open to offers"
                    checked={filters.openToOffers}
                    count={offersCount}
                    onToggle={() =>
                      onChange({
                        ...filters,
                        openToOffers: !filters.openToOffers,
                      })
                    }
                  />
                ) : null}
                {freeDeliveryCount > 0 || filters.freeDelivery ? (
                  <CheckRow
                    label="Free delivery"
                    checked={filters.freeDelivery}
                    count={freeDeliveryCount}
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
                    count={soldCount}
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
