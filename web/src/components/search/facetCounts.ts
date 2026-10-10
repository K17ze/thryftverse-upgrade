/**
 * Facet counting — counts from the current result set, using the active
 * brand/size matching contract (exact text search or substring browse).
 * Counts describe the held rows, not an unseen catalogue. For each facet
 * group the base set is "listings passing every other active filter", so
 * each option's count describes matching held rows. Live paginated rows
 * cannot establish catalogue-wide availability or a future query total.
 *
 * Facets are multi-select (union within a dimension): a selected option's
 * count is what that option contributes on top of the relaxed base — the
 * same per-option tally eBay and Vinted show against their checkboxes.
 */

import type { Listing } from '@/lib/contracts/domain';
import {
  CONDITION_OPTIONS,
  hasFreeDelivery,
  isOnSale,
  listingColourNames,
  type ListingFilters,
} from '@/components/filters/filterTypes';
import { listingOpenToOffers } from '@/lib/contracts/domain';
import { COLOR_VOCAB } from '@/components/visualsearch/visualSearchTypes';
import { orderSizeOptions } from '@/components/filters/sizeOrdering';

export type FacetMatchMode = 'exact' | 'substring';
const matchesValue = (value: string, selected: string, mode: FacetMatchMode) =>
  mode === 'exact' ? value === selected : value.toLowerCase().includes(selected.toLowerCase());

export type FacetGroupKey =
  | 'category'
  | 'brand'
  | 'size'
  | 'condition'
  | 'colour'
  | 'sold'
  | 'sale'
  | 'offers'
  | 'freeship';

export interface FacetOption {
  /** Value written into ListingFilters when selected. */
  value: string;
  label: string;
  count: number | null;
  /** Colour facets carry the vocabulary swatch for a swatch-dot row. */
  swatch?: string;
}

/** Listings passing every filter except the named group's dimension. */
function baseExcept(
  listings: Listing[],
  filters: ListingFilters,
  group: FacetGroupKey,
  matchMode: FacetMatchMode = 'substring',
): Listing[] {
  const brands = filters.brands.map((b) => b.trim()).filter(Boolean);
  const sizes = filters.sizes.map((s) => s.trim()).filter(Boolean);
  const categories = filters.categories.map((c) => c.toLowerCase());
  return listings.filter((l) => {
    if (group !== 'sold' && !filters.includeSold && (l.isSold || l.status === 'sold')) {
      return false;
    }
    if (
      group !== 'condition' &&
      filters.conditions.length > 0 &&
      !filters.conditions.includes(l.condition)
    ) {
      return false;
    }
    if (filters.priceMin != null && l.price < filters.priceMin) return false;
    if (filters.priceMax != null && l.price > filters.priceMax) return false;
    if (
      group !== 'category' &&
      categories.length > 0 &&
      !categories.includes(l.category.toLowerCase())
    ) {
      return false;
    }
    if (
      group !== 'size' &&
      sizes.length > 0 &&
      !sizes.some((s) => matchesValue(l.size ?? '', s, matchMode))
    ) {
      return false;
    }
    if (
      group !== 'brand' &&
      brands.length > 0 &&
      !brands.some((b) => matchesValue(l.brand ?? '', b, matchMode))
    ) {
      return false;
    }
    if (group !== 'colour' && filters.colours.length > 0) {
      const named = listingColourNames(l);
      if (!filters.colours.some((c) => named.includes(c))) return false;
    }
    if (group !== 'sale' && filters.onSale && !isOnSale(l)) return false;
    if (
      group !== 'offers' &&
      filters.openToOffers &&
      !listingOpenToOffers(l)
    ) {
      return false;
    }
    if (
      group !== 'freeship' &&
      filters.freeDelivery &&
      !hasFreeDelivery(l)
    ) {
      return false;
    }
    return true;
  });
}

/** Tally helper — counts keyed by lowercase value. */
function tally(listings: Listing[], key: (l: Listing) => string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const l of listings) {
    const k = key(l);
    if (!k) continue;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return counts;
}

/**
 * Category options — one entry per category present in the result set,
 * ordered by the caller's taxonomy map (department order), zero-count
 * categories omitted. `names` maps every storable spelling (node id,
 * display name — l.category is mixed-vocabulary) to its label; counts are
 * merged per canonical slug so an id-stored row and a name-stored row
 * land on one option that emits the canonical value.
 */
export function categoryFacets(
  listings: Listing[],
  filters: ListingFilters,
  names: Map<string, string>,
  canonical?: Map<string, string>,
  matchMode: FacetMatchMode = 'substring',
): FacetOption[] {
  const base = baseExcept(listings, filters, 'category', matchMode);
  const counts = tally(base, (l) => l.category.toLowerCase());
  // Merge every alias's tally into its canonical slug first — id-stored
  // and name-stored rows both count toward the one option.
  const merged = new Map<string, number>();
  for (const [key, count] of counts) {
    const slug = canonical?.get(key) ?? key;
    merged.set(slug, (merged.get(slug) ?? 0) + count);
  }
  const options: FacetOption[] = [];
  const emitted = new Set<string>();
  for (const [key, label] of names) {
    const slug = canonical?.get(key) ?? key;
    if (emitted.has(slug)) continue;
    const count = merged.get(slug);
    if (count) {
      options.push({ value: slug, label, count });
      emitted.add(slug);
    }
  }
  return options;
}

/** Brand options — distinct values, contract-matched counts, busiest first. */
export function brandFacets(
  listings: Listing[],
  filters: ListingFilters,
  matchMode: FacetMatchMode = 'substring',
): FacetOption[] {
  const base = baseExcept(listings, filters, 'brand', matchMode);
  const seen = new Map<string, string>(); // lowercase → display value
  for (const l of base) {
    const brand = l.brand?.trim();
    if (!brand) continue;
    const key = brand.toLowerCase();
    if (!seen.has(key)) seen.set(key, brand);
  }
  return [...seen.entries()]
    .map(([key, label]) => ({
      value: key,
      label,
      // Search uses exact values; queryless browse uses substring matching.
      count: base.filter((l) => matchesValue(l.brand ?? '', label, matchMode)).length,
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/**
 * Size options — distinct sizes with contract-matched counts, ordered by
 * the domain's own order (see sizeOrdering.ts): alphabetic ladders first,
 * then numeric and regional tables, each ascending inside its own system.
 * Previously "busiest first", which on a mixed-notation catalogue renders
 * `M · L · S · UK 8 · 40R · UK 10` — three systems interleaved, and a
 * facet you cannot scan is a facet you skip. No size is converted or invented.
 */
export function sizeFacets(
  listings: Listing[],
  filters: ListingFilters,
  matchMode: FacetMatchMode = 'substring',
): FacetOption[] {
  const base = baseExcept(listings, filters, 'size', matchMode);
  const seen = new Map<string, string>(); // lowercase → display value
  for (const l of base) {
    const s = l.size?.trim();
    if (s) seen.set(s.toLowerCase(), s);
  }
  return orderSizeOptions(
    [...seen.entries()].map(([key, label]) => ({
      value: key,
      label,
      count: base.filter((l) => matchesValue(l.size ?? '', label, matchMode)).length,
    })),
  );
}

/** Condition options — canonical order, zero-count entries omitted. */
export function conditionFacets(
  listings: Listing[],
  filters: ListingFilters,
  matchMode: FacetMatchMode = 'substring',
): FacetOption[] {
  const base = baseExcept(listings, filters, 'condition', matchMode);
  const counts = tally(base, (l) => l.condition);
  return CONDITION_OPTIONS.filter((c) => (counts.get(c) ?? 0) > 0).map((c) => ({
    value: c,
    label: c,
    count: counts.get(c) ?? 0,
  }));
}

/**
 * Colour options — the shared COLOR_VOCAB names actually present in the
 * relaxed result set (a listing qualifies only if its own text names the
 * colour — the strict facet rule applyListingFilters applies), with the
 * vocabulary swatch so the option renders as a swatch-dot row.
 */
export function colourFacets(
  listings: Listing[],
  filters: ListingFilters,
  matchMode: FacetMatchMode = 'substring',
): FacetOption[] {
  const base = baseExcept(listings, filters, 'colour', matchMode);
  const counts = new Map<string, number>();
  for (const l of base) {
    for (const name of listingColourNames(l)) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  return COLOR_VOCAB.filter((c) => (counts.get(c.name) ?? 0) > 0).map((c) => ({
    value: c.name,
    label: c.name,
    count: counts.get(c.name) ?? 0,
    swatch: `rgb(${c.rgb[0]}, ${c.rgb[1]}, ${c.rgb[2]})`,
  }));
}

/**
 * Sold-count for the availability toggle — the number of sold listings the
 * relaxed set would add (what "Sold items" contributes on this result set).
 */
export function soldFacetCount(
  listings: Listing[],
  filters: ListingFilters,
  matchMode: FacetMatchMode = 'substring',
): number {
  const base = baseExcept(listings, filters, 'sold', matchMode);
  return base.filter((l) => l.isSold === true || l.status === 'sold').length;
}

/**
 * On-sale count for the "On sale" toggle — the marked-down listings the
 * relaxed set holds (what selecting "On sale" keeps on this result set).
 */
export function saleFacetCount(
  listings: Listing[],
  filters: ListingFilters,
  matchMode: FacetMatchMode = 'substring',
): number {
  const base = baseExcept(listings, filters, 'sale', matchMode);
  return base.filter(isOnSale).length;
}

/**
 * Open-to-offers count — the offerable listings the relaxed set holds
 * (the platform rule in domain.listingOpenToOffers, so the count is real
 * even though the wire emits no per-listing flag).
 */
export function offersFacetCount(
  listings: Listing[],
  filters: ListingFilters,
  matchMode: FacetMatchMode = 'substring',
): number {
  const base = baseExcept(listings, filters, 'offers', matchMode);
  return base.filter(listingOpenToOffers).length;
}

/**
 * Free-delivery count — seller-covered (or declared-£0) postage rows in
 * the relaxed set (hasFreeDelivery — the same predicate the filter and
 * the tile's postage claim share).
 */
export function freeDeliveryFacetCount(
  listings: Listing[],
  filters: ListingFilters,
  matchMode: FacetMatchMode = 'substring',
): number {
  const base = baseExcept(listings, filters, 'freeship', matchMode);
  return base.filter(hasFreeDelivery).length;
}

/**
 * Options for a multi-select facet — the relaxed-base tally plus, when a
 * URL-seeded value isn't among them, appended selected options carrying
 * their real contract-matched counts
 * so they stay visible and removable.
 */
export function optionsWithSelected(
  listings: Listing[],
  filters: ListingFilters,
  dim: 'brand' | 'size',
  matchMode: FacetMatchMode = 'substring',
): FacetOption[] {
  const base =
    dim === 'brand'
      ? brandFacets(listings, filters, matchMode)
      : sizeFacets(listings, filters, matchMode);
  const selected = dim === 'brand' ? filters.brands : filters.sizes;
  const missing = selected.filter(
    (v) => v.trim() && !base.some((o) => o.value === v.trim().toLowerCase()),
  );
  if (missing.length === 0) return base;
  const relaxed = baseExcept(listings, filters, dim, matchMode);
  const extra = missing.map((raw) => {
    const sel = raw.trim().toLowerCase();
    return {
      value: sel,
      label: raw.trim(),
      count: relaxed.filter((l) => matchesValue(dim === 'brand' ? l.brand ?? '' : l.size ?? '', raw.trim(), matchMode)).length,
    };
  });
  return dim === 'brand' ? [...base, ...extra] : orderSizeOptions([...base, ...extra]);
}
