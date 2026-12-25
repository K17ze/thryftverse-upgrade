import { useMemo } from 'react';
import type { Listing } from '../../domain';
import { getSubcategoryToken } from '../../utils/subcategoryToken';
import type { ConditionOption } from '../../components/filters/filterTypes';

interface Params {
  listings: Listing[];
  categoryId: string;
  subcategoryId?: string;
  title?: string;
  /** Persisted browse query — participates in the count, same as Apply does. */
  query: string;
  selectedBrands: string[];
  selectedSizes: string[];
  selectedCondition: ConditionOption;
  priceMin: string;
  priceMax: string;
  /** "Open to offers" draft — participates like the other facets so the
   *  count preview matches the applied set. */
  openToOffers?: boolean;
  /** "Free delivery" draft — seller-covered postage only; same fail-closed
   *  predicate the server and the tile read. */
  freeDelivery?: boolean;
  /** Seller-rating floor draft (0–5); null/absent = no floor. Counted with
   *  the same strict predicate as the server: unrated sellers excluded. */
  minSellerRating?: number | null;
}

const toKey = (value: string) => value.trim().toLowerCase();

// Client-side count of listings matching the current draft selection —
// mirrors the predicate applied on Apply. In search context this is only an
// approximation against the local snapshot; the header handles that honesty.
export function useFilterResultCount({
  listings,
  categoryId,
  subcategoryId,
  title,
  query,
  selectedBrands,
  selectedSizes,
  selectedCondition,
  priceMin,
  priceMax,
  openToOffers,
  freeDelivery,
  minSellerRating,
}: Params): number {
  return useMemo(() => {
    const normalizedCategory = toKey(categoryId);
    const normalizedSubcategory = getSubcategoryToken(categoryId, subcategoryId, title);
    const normalizedQuery = query.trim().toLowerCase();
    const selectedBrandKeys = new Set(selectedBrands.map((brand) => brand.toLowerCase()));
    const selectedSizeKeys = new Set(selectedSizes.map((size) => size.toLowerCase()));

    return listings.filter((listing) => {
      // 'search' and 'all' are both unscoped contexts — 'all' is the
      // marketplace-wide browse bucket, so scoping the count to a literal
      // "all" category would report zero for every draft (same fix as
      // useBrowseListings' backend-filter gate).
      const scoped = normalizedCategory !== 'search' && normalizedCategory !== 'all';
      if (scoped && listing.category?.toLowerCase() !== normalizedCategory) {
        return false;
      }

      if (scoped && normalizedSubcategory) {
        if (!listing.subcategory?.toLowerCase()?.includes(normalizedSubcategory)) {
          return false;
        }
      }

      if (normalizedQuery) {
        const searchable = [
          listing.title,
          listing.brand,
          listing.description,
          listing.category,
          listing.subcategory,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();

        if (!searchable?.includes(normalizedQuery)) {
          return false;
        }
      }

      if (selectedBrandKeys.size > 0 && !selectedBrandKeys.has(listing.brand?.toLowerCase() ?? '')) {
        return false;
      }

      if (selectedSizeKeys.size > 0 && !selectedSizeKeys.has(listing.size?.toLowerCase() ?? '')) {
        return false;
      }

      if (selectedCondition !== 'Any' && listing.condition !== selectedCondition) {
        return false;
      }

      // Price range filter (GBP)
      const minVal = priceMin.trim() ? Number(priceMin.trim()) : null;
      const maxVal = priceMax.trim() ? Number(priceMax.trim()) : null;
      if (minVal != null && !Number.isNaN(minVal) && listing.price < minVal) return false;
      if (maxVal != null && !Number.isNaN(maxVal) && listing.price > maxVal) return false;

      // Only an explicit false excludes — absent rows are platform-default
      // (accepting), mirroring the server predicate.
      if (openToOffers && listing.acceptsOffers === false) return false;

      // "Free delivery" — the same fail-closed `shipping_payer = 'seller'`
      // truth the server predicate and the tile's postage claim read.
      if (freeDelivery && listing.shippingPayer !== 'seller') return false;

      // Seller-rating floor — same strict predicate as the server: a seller
      // with no rating never passes a floor (even 0), because "no rating" is
      // not a good rating. A rated seller compares against the floor.
      if (minSellerRating != null) {
        const sellerRating = listing.seller?.rating;
        if (sellerRating == null || !Number.isFinite(sellerRating) || sellerRating < minSellerRating) return false;
      }

      return true;
    }).length;
  }, [
    listings,
    categoryId,
    subcategoryId,
    title,
    query,
    selectedBrands,
    selectedSizes,
    selectedCondition,
    priceMin,
    priceMax,
    openToOffers,
    freeDelivery,
    minSellerRating,
  ]);
}
