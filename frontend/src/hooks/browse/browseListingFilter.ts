import type { Listing } from '../../domain';
import type { BrowseFilterState } from '../../store/useStore';

/**
 * The browse listing filter and sort pipeline, in one place.
 *
 * Two surfaces narrow a listing grid by the same set of facets — Browse and the
 * category detail page — and each carried its own copy of the chain. The copies
 * were not the same. The category page applied brand, size, condition, price,
 * open-to-offers and the seller-rating floor, but not the text query, while its
 * own sort control was already scoped to `browseFilters.query`. So a person could
 * carry a query into a category and the sort options would describe a search
 * while the grid silently ignored it. A duplicated rule is not only a maintenance
 * problem: this one was already lying to the buyer.
 *
 * Fail-closed semantics are preserved deliberately, because they are the part a
 * second copy is most likely to get wrong:
 *   - an explicit `false` is the only thing that excludes a listing from
 *     "open to offers"; an absent value is not a refusal (pre-378 rows, and the
 *     platform default, is accepting);
 *   - an unrated seller never passes a rating floor, not even a floor of 0 —
 *     "no rating" is not a good rating, and feed rows the API did not decorate
 *     therefore fail closed here too;
 *   - a listing with no live auction sinks to the end of "ending soon" rather
 *     than masquerading as one.
 */

const QUERY_SEARCHABLE_FIELDS = [
  'title',
  'brand',
  'description',
  'category',
  'subcategory',
] as const;

/**
 * Whether a listing matches a free-text query. Substring matching over the
 * descriptive fields only — never price or numeric data, which the facets above
 * already express precisely. An empty query matches everything.
 */
export function matchesBrowseQuery(listing: Listing, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return true;
  const searchable = QUERY_SEARCHABLE_FIELDS
    .map((field) => listing[field as keyof Listing])
    .filter((value): value is string => typeof value === 'string' && value.length > 0)
    .join(' ')
    .toLowerCase();
  return searchable.includes(query);
}

/**
 * The full facet chain: text query, brand, size, condition, price, open-to-offers
 * and seller rating. `listing` passes only if it satisfies every facet the buyer
 * actually selected.
 */
export function passesBrowseFilters(listing: Listing, browseFilters: BrowseFilterState): boolean {
  if (!matchesBrowseQuery(listing, browseFilters.query)) return false;

  if (browseFilters.brands.length > 0) {
    const selected = new Set(browseFilters.brands.map((brand) => brand.toLowerCase()));
    if (!selected.has(listing.brand?.toLowerCase() ?? '')) return false;
  }

  if (browseFilters.sizes.length > 0) {
    const selected = new Set(browseFilters.sizes.map((size) => size.toLowerCase()));
    if (!selected.has(listing.size?.toLowerCase() ?? '')) return false;
  }

  // Declared colour/material (migration 418) — the server filters these as
  // exact matches on the generated columns; the client chain mirrors that
  // grammar so a fixture/degraded path never diverges from the wire. A row
  // that declares nothing fails closed against a selection, exactly like
  // the SQL `l.colour = ANY(...)` predicate.
  if (browseFilters.colours.length > 0) {
    const selected = new Set(browseFilters.colours.map((colour) => colour.trim().toLowerCase()));
    if (!selected.has(listing.colour?.trim().toLowerCase() ?? '')) return false;
  }

  if (browseFilters.materials.length > 0) {
    const selected = new Set(browseFilters.materials.map((material) => material.trim().toLowerCase()));
    if (!selected.has(listing.material?.trim().toLowerCase() ?? '')) return false;
  }

  if (browseFilters.condition !== 'Any' && listing.condition !== browseFilters.condition) return false;

  if (browseFilters.priceMin != null && listing.price < browseFilters.priceMin) return false;
  if (browseFilters.priceMax != null && listing.price > browseFilters.priceMax) return false;

  if (browseFilters.openToOffers && listing.acceptsOffers === false) return false;

  // "Free delivery" — the same fail-closed `shipping_payer = 'seller'` truth
  // the server predicate and the tile's postage claim read. An undeclared
  // payer is not a free claim.
  if (browseFilters.freeDelivery && listing.shippingPayer !== 'seller') return false;

  if (browseFilters.minSellerRating != null) {
    const sellerRating = listing.seller?.rating;
    if (sellerRating == null || !Number.isFinite(sellerRating) || sellerRating < browseFilters.minSellerRating) {
      return false;
    }
  }

  return true;
}

const auctionEndMs = (listing: Listing): number =>
  listing.auctionEndsAt ? new Date(listing.auctionEndsAt).getTime() : Infinity;

/**
 * Order a list by the persisted sort value. Mutates the array it is given, like
 * the two copies it replaces did — callers pass a copy when they need the
 * original.
 */
export function sortBrowseListings(listings: Listing[], sort: BrowseFilterState['sort']): Listing[] {
  switch (sort) {
    case 'Price: Low to High':
      listings.sort((a, b) => a.price - b.price);
      break;
    case 'Price: High to Low':
      listings.sort((a, b) => b.price - a.price);
      break;
    case 'Newest':
      listings.sort((a, b) => {
        const aDate = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const bDate = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return bDate - aDate;
      });
      break;
    case 'Most liked':
      listings.sort((a, b) => b.likes - a.likes);
      break;
    case 'Ending soon':
      listings.sort((a, b) => auctionEndMs(a) - auctionEndMs(b));
      break;
    case 'Recommended':
    default:
      listings.sort((a, b) => b.likes - a.likes);
      break;
  }
  return listings;
}
