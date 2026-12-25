/**
 * Canonical saved-search identity — normalized query + the FULL filter
 * selection. Local checks use one normalized identity; the server hashes
 * canonical raw filter JSON, so equivalent aliases can still be separate
 * server rows. A query-only dedupe silently overwrites facet variants: saving
 * "nike" with size M then "nike" with size L used to collapse into one row
 * while the UI's full-selection check still reported the second variant
 * unsaved — the store then updated the first row's filters, destroying the
 * first alert.
 */

/** Loose view of the persisted SavedSearch.filters shape — every field
 *  optional because older rows and partial writers may omit facets. */
export interface SavedSearchFilterLike {
  brands?: readonly string[] | null;
  sizes?: readonly string[] | null;
  /** Declared colour/material (migration 418) — part of the saved identity
   *  so two searches differing only in a declared facet stay distinct. */
  colours?: readonly string[] | null;
  materials?: readonly string[] | null;
  condition?: string | null;
  conditions?: readonly string[] | null;
  sort?: string | null;
  minPrice?: number | null;
  maxPrice?: number | null;
  priceMin?: number | null;
  priceMax?: number | null;
  category?: string | null;
  categories?: readonly string[] | null;
  includeSold?: boolean | null;
  openToOffers?: boolean | null;
  /** "Free delivery" refinement — part of the saved identity so two searches
   *  differing only in the delivery constraint stay distinct. */
  freeDelivery?: boolean | null;
  minSellerRating?: number | null;
  [key: string]: unknown;
}

/** browseFilters names its price bounds priceMin/priceMax — this adapter
 *  maps the live filter state onto the stored-search identity. */
export interface BrowseFilterLike {
  brands?: readonly string[] | null;
  sizes?: readonly string[] | null;
  colours?: readonly string[] | null;
  materials?: readonly string[] | null;
  condition?: string | null;
  sort?: string | null;
  priceMin?: number | null;
  priceMax?: number | null;
  category?: string | null;
  openToOffers?: boolean | null;
  freeDelivery?: boolean | null;
  minSellerRating?: number | null;
}

/** Query normalization — the same fold every saved-search comparison uses. */
export function savedSearchQueryKey(query: string): string {
  return query.trim().toLowerCase();
}

function sortedCopy(values: readonly string[] | null | undefined): string[] {
  return [...(values ?? [])].sort();
}

// Preserve unknown server facets in the identity rather than collapsing two
// searches that happen to differ only in a field this client does not edit.
function canonicalExtra(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalExtra)
      .sort((a, b) => (JSON.stringify(a) ?? 'null').localeCompare(JSON.stringify(b) ?? 'null'));
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b)).map(([key, v]) => [key, canonicalExtra(v)]));
  }
  return value;
}

/**
 * Stable signature for a filter selection. Facet arrays are sorted so
 * ["Nike","Adidas"] and ["Adidas","Nike"] are the same search — order is a
 * UI accident, not a different query. Scalar facets normalize absent to
 * null/false so a missing key and an explicit default compare equal.
 */
export function savedSearchFilterSignature(filters: SavedSearchFilterLike): string {
  const { brands, sizes, colours, materials, condition, conditions, sort, minPrice, maxPrice, priceMin, priceMax,
    category, categories, includeSold, openToOffers, freeDelivery, minSellerRating, ...extra } = filters;
  return JSON.stringify({
    b: sortedCopy(brands),
    s: sortedCopy(sizes),
    col: sortedCopy(colours),
    mat: sortedCopy(materials),
    c: condition ?? null,
    cs: sortedCopy(conditions),
    so: sort ?? null,
    min: minPrice ?? priceMin ?? null,
    max: maxPrice ?? priceMax ?? null,
    cat: category ?? null,
    cats: sortedCopy(categories),
    sold: includeSold === true,
    ot: openToOffers === true,
    fd: freeDelivery === true,
    rating: minSellerRating ?? null,
    extra: canonicalExtra(extra),
  });
}

/** browseFilters → stored-search identity (priceMin/priceMax rename). */
export function browseFilterSignature(filters: BrowseFilterLike): string {
  return savedSearchFilterSignature({
    brands: filters.brands,
    sizes: filters.sizes,
    colours: filters.colours,
    materials: filters.materials,
    condition: filters.condition,
    sort: filters.sort,
    minPrice: filters.priceMin,
    maxPrice: filters.priceMax,
    category: filters.category,
    openToOffers: filters.openToOffers,
    freeDelivery: filters.freeDelivery,
    minSellerRating: filters.minSellerRating,
  });
}

/** Full identity — query plus filter signature. Two searches are the same
 *  saved search iff both halves match. */
export function savedSearchIdentityKey(query: string, filters: SavedSearchFilterLike): string {
  return `${savedSearchQueryKey(query)}::${savedSearchFilterSignature(filters)}`;
}

/** Native Browse can replay only its own single-category, single-condition
 *  filter contract. Never silently widen a search saved by another client. */
export function hasUnsupportedNativeSavedSearchFilters(filters: SavedSearchFilterLike): boolean {
  if ((filters.conditions?.length ?? 0) > 0 || (filters.categories?.length ?? 0) > 0 || filters.includeSold === true) return true;
  // colours/materials joined the known set with migration 418 — native
  // browse replays them on the wire now, so a saved search carrying them
  // is no longer "unsupported" and must not be refused replay.
  const known = new Set(['brands', 'sizes', 'colours', 'materials', 'condition', 'conditions', 'sort', 'minPrice', 'maxPrice',
    'priceMin', 'priceMax', 'category', 'categories', 'includeSold', 'openToOffers', 'minSellerRating']);
  return Object.entries(filters).some(([key, value]) => {
    if (known.has(key) || value == null || value === false || value === '') return false;
    return !Array.isArray(value) || value.length > 0;
  });
}
