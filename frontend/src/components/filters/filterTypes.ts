// Shared filter-domain types and option constants for FilterScreen and its
// extracted components. Kept as a single source of truth so the screen,
// section components and hooks all agree on the option vocabulary.

// Sort *values* are a persisted contract (browseFilters.sort, the AsyncStorage
// sort preference, saved searches), so they never change. The visible labels do:
// they now match the vocabulary com.ebay.mobile 6.277.0.3 ships, decoded from its
// 10,532 string resources with aapt2 (`Best Match`, `Newly listed`,
// `Price + Shipping: lowest first`, `Ending soonest`, `Distance: nearest first`).
// Two deliberate deviations, because the label must describe what this app does:
//   - eBay's price sorts are *price + shipping*; ours sort item price only, so the
//     label says "price" and not "price + shipping" until a shipping estimate is
//     part of the sort key (audit G5).
//   - "Distance: nearest first" is absent: there is no geodata to sort by.

export type SortOption = 'Recommended' | 'Newest' | 'Price: Low to High' | 'Price: High to Low' | 'Most liked' | 'Ending soon';
export type ConditionOption = 'Any' | string;

export const SORT_OPTIONS: Array<{ value: SortOption; label: string; accessibilityLabel: string }> = [
  { value: 'Recommended', label: 'Best Match', accessibilityLabel: 'Sort by best match' },
  { value: 'Newest', label: 'Newly listed', accessibilityLabel: 'Sort by newly listed' },
  { value: 'Price: Low to High', label: 'Price: lowest first', accessibilityLabel: 'Sort by price, lowest first' },
  { value: 'Price: High to Low', label: 'Price: highest first', accessibilityLabel: 'Sort by price, highest first' },
  { value: 'Most liked', label: 'Most liked', accessibilityLabel: 'Sort by most liked items' },
];

// "Ending soon" only applies to auction listings — it is meaningless for
// fixed-price browse/search, so it is excluded unless the filter context is
// an auction category (mirrors BrowseScreen.getSortOptions).
export const AUCTION_SORT_OPTION: { value: SortOption; label: string; accessibilityLabel: string } = {
  value: 'Ending soon',
  label: 'Ending soonest',
  accessibilityLabel: 'Sort by ending soonest' };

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

/** Canonical sort list for a context — SORT_OPTIONS plus the auction-only
 *  option when the context qualifies. */
export function getContextualSortOptions(
  categoryId: string,
  searchQuery?: string,
): Array<{ value: SortOption; label: string; accessibilityLabel: string }> {
  return isAuctionSortContext(categoryId, searchQuery)
    ? [...SORT_OPTIONS, AUCTION_SORT_OPTION]
    : SORT_OPTIONS;
}
