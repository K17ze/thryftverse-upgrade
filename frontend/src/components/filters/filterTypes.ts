// Shared filter-domain types and option vocabulary for FilterScreen, Browse,
// Category detail and the discovery search results view. Kept as a single
// source of truth so every surface agrees on the same option set.
//
// This file owns the *values* only. The values are a persisted contract —
// browseFilters.sort, the AsyncStorage sort preference, saved searches — so
// they never change. The words belong to the `filters` namespace and are read
// through useContextualSortOptions(), which is the only place that turns a
// value into a label. Keeping the two apart is what makes the sort rail
// translatable: a hardcoded English label in a module constant can never be
// localised, and the four surfaces that used to read one had four chances to
// drift.

export type SortOption = 'Recommended' | 'Newest' | 'Price: Low to High' | 'Price: High to Low' | 'Most liked' | 'Ending soon';
export type ConditionOption = 'Any' | string;

// Sort vocabulary reverse-engineered from com.ebay.mobile 6.277.0.3, decoded
// from its 10,532 string resources with aapt2 (`Best Match`, `Newly listed`,
// `Price + Shipping: lowest first`, `Ending soonest`, `Distance: nearest
// first`). Two deliberate deviations, because a label has to describe what
// this app actually sorts by:
//   - eBay's price sorts are *price + shipping*; ours sort item price only,
//     so the label says "price" until a shipping estimate joins the sort key
//     (audit G5).
//   - "Distance: nearest first" is absent: there is no geodata to sort by.
export const SORT_OPTION_VALUES: readonly SortOption[] = [
  'Recommended',
  'Newest',
  'Price: Low to High',
  'Price: High to Low',
  'Most liked',
];

// "Ending soon" only applies to auction listings — it is meaningless for
// fixed-price browse/search, so it joins the list only when the filter
// context qualifies (see isAuctionSortContext).
export const AUCTION_SORT_VALUE: SortOption = 'Ending soon';

export function isSortOptionValue(value: string): value is SortOption {
  return (SORT_OPTION_VALUES as readonly string[]).includes(value) || value === AUCTION_SORT_VALUE;
}

/**
 * Single auction-context predicate — a category OR a query mentioning
 * auctions qualifies. Previously the browse menu checked both while
 * FilterScreen checked only the category, so a search for "auction watch"
 * silently hid the 'Ending soon' option.
 */
export function isAuctionSortContext(categoryId: string, searchQuery?: string): boolean {
  return (
    categoryId.toLowerCase().includes('auction') ||
    (searchQuery?.toLowerCase().includes('auction') ?? false)
  );
}

/** Canonical sort list for a context — the default options plus the
 *  auction-only one when the context qualifies. Values only: the caller
 *  renders them through useContextualSortOptions(). */
export function contextualSortValues(
  categoryId: string,
  searchQuery?: string,
): SortOption[] {
  return isAuctionSortContext(categoryId, searchQuery)
    ? [...SORT_OPTION_VALUES, AUCTION_SORT_VALUE]
    : [...SORT_OPTION_VALUES];
}

/** Whether a persisted sort value is selectable in this context — the check
 *  BrowseScreen and the sort-preference restore make before honouring a
 *  stored sort. */
export function isSortValueAllowedInContext(
  value: string,
  categoryId: string,
  searchQuery?: string,
): boolean {
  return isSortOptionValue(value) && contextualSortValues(categoryId, searchQuery).includes(value as SortOption);
}

/**
 * Which order each listings browse is asked for, in the server's own spelling
 * (`backend/api/src/lib/listingSort.ts` and the query builders that use it).
 *
 * The two listings browses do **not** answer the same set, and the difference is a fact about
 * them rather than a preference: the public catalogue can rank per viewer (`recommended`) and has
 * no `oldest`; a shop's own browse answers `oldest` and `recently_updated` for the person who
 * owns the shelf, has no viewer to recommend to, and has no auction context that would make
 * 'Ending soon' mean anything.
 *
 * These mappings used to live inside each caller — a `SORT_MAP` in the browse hook, a switch in
 * the category screen, another map in the discovery search hook, and a three-entry array hardcoded
 * in the shop's own sort control. A menu spelled beside its surface is how an app ends up offering
 * a sort its query rejects, or hiding a sort its query has answered for months.
 */
export type ListingsSortParameter = 'newest' | 'price_asc' | 'price_desc' | 'most_liked' | 'ending_soon' | 'recommended';

const BROWSE_SORT_PARAMETERS: Record<SortOption, ListingsSortParameter> = {
  Recommended: 'recommended',
  Newest: 'newest',
  'Price: Low to High': 'price_asc',
  'Price: High to Low': 'price_desc',
  'Most liked': 'most_liked',
  'Ending soon': 'ending_soon',
};

/** The orders one seller's shop can be asked for. 'Recommended' is absent because that read ranks
 *  per viewer and a shop browse has no viewer to rank for; 'Ending soon' is absent because it is
 *  auction-context-only in this app and a shop page is not one. */
export type ShopSortOption = 'Newest' | 'Price: Low to High' | 'Price: High to Low' | 'Most liked';
export type ShopSortParameter = 'newest' | 'price_asc' | 'price_desc' | 'most_liked';

const SHOP_SORT_PARAMETERS: Record<ShopSortOption, ShopSortParameter> = {
  Newest: 'newest',
  'Price: Low to High': 'price_asc',
  'Price: High to Low': 'price_desc',
  'Most liked': 'most_liked',
};

/** Menu order, and the only values a shop's state may hold. */
export const SHOP_SORT_VALUES: readonly ShopSortOption[] = [
  'Newest',
  'Most liked',
  'Price: Low to High',
  'Price: High to Low',
];

export const DEFAULT_SHOP_SORT: ShopSortOption = 'Newest';

export function browseSortParameterFor(value: SortOption): ListingsSortParameter {
  return BROWSE_SORT_PARAMETERS[value];
}

export function shopSortParameterFor(value: ShopSortOption): ShopSortParameter {
  return SHOP_SORT_PARAMETERS[value];
}
