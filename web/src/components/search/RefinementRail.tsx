'use client';

/**
 * RefinementRail — the desktop (lg+) refinement column behind search,
 * category and browse results. eBay grammar: collapsible facet groups
 * (Category, Brand, Size, Colour, Condition, Show, Price), each option
 * carrying its real count from the current result set, "Show more" past
 * six options. Brand/size/category/colour are multi-select checkboxes —
 * union semantics like the mobile sheet. Counts come from facetCounts.ts
 * — what the grid would show on click, never a fabricated tally. Mobile
 * keeps the sheet/toolbar pattern.
 */

import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { RadioMark } from '@/components/ui/CheckMark';
import { useCategoryDirectory } from './useCategoryDirectory';
import type { Listing, ListingCondition } from '@/lib/contracts/domain';
import type { ListingFilters } from '@/components/filters/filterTypes';
import {
  categoryFacets,
  colourFacets,
  conditionFacets,
  freeDeliveryFacetCount,
  offersFacetCount,
  optionsWithSelected,
  saleFacetCount,
  soldFacetCount,
  type FacetOption,
} from './facetCounts';
import { FacetOptionRow } from './FacetOptionRow';
import { PriceRangeField } from '@/components/filters/PriceRangeField';

const MAX_VISIBLE = 6;

/** One selectable scope in the rail's navigation tree. */
export interface RailNavigationOption {
  key: string;
  label: string;
  /** Live count for the scope — omitted when the host has no honest number. */
  count?: number;
  active: boolean;
  onSelect: () => void;
}

/**
 * Single-select scope tree at the head of the rail — the eBay "department
 * tree" slot. Hosts whose chip rail is the scope control (/category subs)
 * pass it here so lg+ gets the rail grammar while the chips stay the
 * mobile surface. Radio semantics, not facet checkboxes: picking a row
 * replaces the scope rather than unioning into it.
 */
export interface RailNavigation {
  title: string;
  options: RailNavigationOption[];
}

interface RefinementRailProps {
  /** The current result set — facet counts derive from this, unfiltered. */
  listings: Listing[];
  filters: ListingFilters;
  onChange: (next: ListingFilters) => void;
  /** Hide the category group on category-scoped surfaces. */
  hideCategory?: boolean;
  /** The surface's server-side scope for the price-histogram facet —
   *  forwarded to PriceRangeField (absent → plain slider, no fetch). */
  histogramScope?: {
    query?: string;
    category?: string;
    subcategory?: string;
  };
  /** Scope tree rendered as the first rail group (see RailNavigation). */
  navigation?: RailNavigation;
  /** Cold-load hint — while the result set is still arriving there are no
   *  honest counts, so the rail keeps its silhouette with skeleton groups
   *  instead of collapsing to a lone Price section. */
  loading?: boolean;
  activeCount: number;
  onClearAll: () => void;
}

interface FacetGroup {
  key: string;
  title: string;
  options: FacetOption[];
  /** Is this option value currently applied? */
  isSelected: (o: FacetOption) => boolean;
  /** Apply / clear one option value. */
  toggle: (o: FacetOption) => void;
}

/** Toggle one value in/out of a multi-select list (case-insensitive). */
function toggleValue(list: string[], value: string): string[] {
  const v = value.toLowerCase();
  return list.some((x) => x.toLowerCase() === v)
    ? list.filter((x) => x.toLowerCase() !== v)
    : [...list, value];
}



export function RefinementRail({
  listings,
  filters,
  onChange,
  hideCategory,
  histogramScope,
  navigation,
  loading,
  activeCount,
  onClearAll,
}: RefinementRailProps) {
  const navigationName = useId();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [expandedOptions, setExpandedOptions] = useState<Record<string, boolean>>({});
  const railRef = useRef<HTMLDivElement>(null);
  // Clear-all unmounts its own button the moment the write lands —
  // remember the intent so focus lands on the first facet group instead
  // of dropping to <body>.
  const clearFocusPending = useRef(false);

  useLayoutEffect(() => {
    if (!clearFocusPending.current || activeCount > 0) return;
    clearFocusPending.current = false;
    railRef.current?.querySelector('button')?.focus();
  }, [activeCount]);

  const { categories: directoryCategories } = useCategoryDirectory();
  const categoryNames = useMemo(
    () =>
      new Map(
        directoryCategories.flatMap((c) => [
          [c.slug, c.name] as const,
          [c.name.toLowerCase(), c.name] as const,
        ]),
      ),
    [directoryCategories],
  );
  // spelling → canonical value — id-stored and name-stored rows merge
  // into one option (see FilterSheet).
  const categoryCanonical = useMemo(
    () =>
      new Map(
        directoryCategories.flatMap((c) => [
          [c.slug, c.slug] as const,
          [c.name.toLowerCase(), c.slug] as const,
        ]),
      ),
    [directoryCategories],
  );

  const groups = useMemo<FacetGroup[]>(() => {
    const g: FacetGroup[] = [];

    if (!hideCategory) {
      // Selected slugs that aren't present in the result set stay visible
      // (honest 0) so they can be unchecked here.
      const catOptions = categoryFacets(listings, filters, categoryNames, categoryCanonical);
      for (const slug of filters.categories) {
        const canonical = categoryCanonical.get(slug.toLowerCase()) ?? slug.toLowerCase();
        if (!catOptions.some((o) => o.value === canonical)) {
          catOptions.push({
            value: canonical,
            label: categoryNames.get(canonical) ?? categoryNames.get(slug.toLowerCase()) ?? slug,
            count: 0,
          });
        }
      }
      g.push({
        key: 'category',
        title: 'Category',
        options: catOptions,
        isSelected: (o) =>
          filters.categories.some(
            (c) => (categoryCanonical.get(c.toLowerCase()) ?? c.toLowerCase()) === o.value,
          ),
        // Canonical-aware toggle — a stored display-name spelling counts
        // as the same option, so unchecking drops every alias of the
        // value instead of leaving a stuck-selected ghost.
        toggle: (o) => {
          const canonicalOf = (c: string) =>
            categoryCanonical.get(c.toLowerCase()) ?? c.toLowerCase();
          const selected = filters.categories.some((c) => canonicalOf(c) === o.value);
          onChange({
            ...filters,
            categories: selected
              ? filters.categories.filter((c) => canonicalOf(c) !== o.value)
              : [...filters.categories, o.value],
          });
        },
      });
    }

    g.push(
      {
        key: 'size',
        title: 'Size',
        options: optionsWithSelected(listings, filters, 'size'),
        isSelected: (o) =>
          filters.sizes.some((s) => s.trim().toLowerCase() === o.value),
        toggle: (o) =>
          onChange({ ...filters, sizes: toggleValue(filters.sizes, o.label) }),
      },
      {
        key: 'brand',
        title: 'Brand',
        options: optionsWithSelected(listings, filters, 'brand'),
        isSelected: (o) =>
          filters.brands.some((b) => b.trim().toLowerCase() === o.value),
        toggle: (o) =>
          onChange({ ...filters, brands: toggleValue(filters.brands, o.label) }),
      },
      {
        key: 'colour',
        title: 'Colour',
        options: colourFacets(listings, filters),
        isSelected: (o) =>
          filters.colours.some((c) => c.toLowerCase() === o.value.toLowerCase()),
        toggle: (o) =>
          onChange({ ...filters, colours: toggleValue(filters.colours, o.value) }),
      },
      {
        key: 'condition',
        title: 'Condition',
        options: conditionFacets(listings, filters),
        isSelected: (o) => filters.conditions.includes(o.label as ListingCondition),
        toggle: (o) => {
          const c = o.label as ListingCondition;
          onChange({
            ...filters,
            conditions: filters.conditions.includes(c)
              ? filters.conditions.filter((x) => x !== c)
              : [...filters.conditions, c],
          });
        },
      },
      {
        // eBay "Show only" grammar — marked-down, offerable, free-
        // delivery and sold listings surface on demand, each with its
        // real relaxed-base count.
        key: 'sold',
        title: 'Show',
        options: [
          {
            value: 'sale',
            label: 'On sale',
            count: saleFacetCount(listings, filters),
          },
          {
            value: 'offers',
            label: 'Open to offers',
            count: offersFacetCount(listings, filters),
          },
          {
            value: 'freeship',
            label: 'Free delivery',
            count: freeDeliveryFacetCount(listings, filters),
          },
          {
            value: 'sold',
            label: 'Sold items',
            count: soldFacetCount(listings, filters),
          },
        ],
        isSelected: (o) =>
          o.value === 'sale'
            ? filters.onSale
            : o.value === 'offers'
              ? filters.openToOffers
              : o.value === 'freeship'
                ? filters.freeDelivery
                : filters.includeSold,
        toggle: (o) =>
          o.value === 'sale'
            ? onChange({ ...filters, onSale: !filters.onSale })
            : o.value === 'offers'
              ? onChange({ ...filters, openToOffers: !filters.openToOffers })
              : o.value === 'freeship'
                ? onChange({ ...filters, freeDelivery: !filters.freeDelivery })
                : onChange({ ...filters, includeSold: !filters.includeSold }),
      },
    );

    return g;
  }, [listings, filters, hideCategory, categoryNames, categoryCanonical, onChange]);

  // Groups with no refinements under the current combination disappear —
  // an empty facet list is noise, not honesty. The Show group stays while
  // any of its rows carries a count or a selection so the escapes
  // ("On sale", "Sold items") remain discoverable.
  const activeGroups = groups.filter(
    (g) =>
      g.options.length > 0 &&
      (g.key !== 'sold' ||
        g.options.some((o) => o.count > 0 || g.isSelected(o))),
  );

  return (
    <div ref={railRef} className="pb-4">
      {/* No "Refine" heading — the groups label themselves. The row only
          exists to host Clear all, and only while two or more facets are
          applied (eBay reset rule — a single selection is removed by its
          own checkbox, so a bulk clear beside it is noise). */}
      {activeCount > 1 ? (
        <div className="flex h-9 items-center justify-end">
          <button
            type="button"
            onClick={() => {
              clearFocusPending.current = true;
              onClearAll();
            }}
            className="pressable rounded-md px-1.5 text-caption font-semibold text-text-secondary hover:text-text-primary"
          >
            Clear all
          </button>
        </div>
      ) : null}

      <ul className="divide-y divide-border-subtle border-b border-border-subtle">
        {/* Scope tree — the host's chip-rail scope transplanted into the
            rail on lg+. Radio rows: one active scope, never a union. */}
        {navigation ? (
          <li className="py-1.5">
            <button
              type="button"
              aria-expanded={!(collapsed.__nav ?? false)}
              onClick={() =>
                setCollapsed((c) => ({ ...c, __nav: !(c.__nav ?? false) }))
              }
              className="pressable flex h-10 w-full items-center justify-between text-left"
            >
              <span className="text-body-emphasis font-semibold text-text-primary">
                {navigation.title}
              </span>
              <Icon
                name="chevronUp"
                size={16}
                className={`text-text-muted transition-transform duration-200 ${
                  (collapsed.__nav ?? false) ? 'rotate-180' : ''
                }`}
              />
            </button>
            {!(collapsed.__nav ?? false) ? (
              <div role="radiogroup" aria-label={navigation.title} className="mt-0.5">
                {navigation.options.map((o) => (
                    <label
                      key={o.key}
                      className="pressable flex h-10 w-full cursor-pointer items-center gap-2.5 text-left"
                    >
                      <input
                        type="radio"
                        name={navigationName}
                        value={o.key}
                        checked={o.active}
                        onChange={o.onSelect}
                        aria-label={o.label}
                        className="peer sr-only"
                      />
                      <RadioMark checked={o.active} className="peer-focus-visible:ring-2 peer-focus-visible:ring-inset peer-focus-visible:ring-brand" />
                      <span
                        className={`min-w-0 flex-1 truncate text-body ${
                          o.active
                            ? 'font-semibold text-text-primary'
                            : 'text-text-secondary'
                        }`}
                      >
                        {o.label}
                      </span>
                      {o.count != null && o.count > 0 ? (
                        <span className="tnum shrink-0 text-caption text-text-muted">
                          {o.count}
                        </span>
                      ) : null}
                    </label>
                ))}
              </div>
            ) : null}
          </li>
        ) : null}

        {/* Cold load — no honest counts yet, so the rail holds its
            silhouette: group headers plus a few option rows under the
            first, all skeleton bars. */}
        {loading && activeGroups.length === 0
          ? Array.from({ length: 4 }, (_, i) => (
              <li key={`facet-skeleton-${i}`} className="py-1.5" aria-hidden>
                <div className="flex h-10 items-center">
                  <span className="skeleton h-4 w-24 rounded-md" />
                </div>
                {i === 0 ? (
                  <ul className="mt-0.5">
                    {[0, 1, 2].map((r) => (
                      <li key={r} className="flex h-11 items-center gap-2.5">
                        <span className="skeleton h-4.5 w-4.5 shrink-0 rounded-sm" />
                        <span className="skeleton h-4 w-3/5 rounded-md" />
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))
          : activeGroups.map((group) => {
          const isCollapsed = collapsed[group.key] ?? false;
          const showAll = expandedOptions[group.key] ?? false;
          const visible = showAll
            ? group.options
            : group.options.slice(0, MAX_VISIBLE);
          const hidden = group.options.length - visible.length;

          return (
            <li key={group.key} className="py-1.5">
              <button
                type="button"
                aria-expanded={!isCollapsed}
                onClick={() =>
                  setCollapsed((c) => ({ ...c, [group.key]: !isCollapsed }))
                }
                className="pressable flex h-10 w-full items-center justify-between text-left"
              >
                <span className="text-body-emphasis font-semibold text-text-primary">
                  {group.title}
                </span>
                <Icon
                  name="chevronUp"
                  size={16}
                  className={`text-text-muted transition-transform duration-200 ${
                    isCollapsed ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {!isCollapsed ? (
                <>
                  <ul className="mt-0.5">
                    {visible.map((o) => (
                      <FacetOptionRow
                        key={o.value}
                        option={o}
                        selected={group.isSelected(o)}
                        onToggle={() => group.toggle(o)}
                      />
                    ))}
                  </ul>
                  {hidden > 0 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedOptions((e) => ({
                          ...e,
                          [group.key]: !showAll,
                        }))
                      }
                      aria-expanded={showAll}
                      className="pressable mt-0.5 flex h-8 items-center gap-1 rounded-md px-1 text-caption font-semibold text-text-secondary hover:text-text-primary"
                    >
                      {showAll ? 'Show less' : `Show ${hidden} more`}
                      <Icon name={showAll ? 'chevronUp' : 'chevronDown'} size={14} />
                    </button>
                  ) : null}
                </>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="pt-3">
        <h3 className="text-body-emphasis font-semibold text-text-primary">
          Price
        </h3>
        <PriceRangeField
          variant="rail"
          listings={listings}
          filters={filters}
          onChange={onChange}
          histogramScope={histogramScope}
        />
      </div>
    </div>
  );
}
