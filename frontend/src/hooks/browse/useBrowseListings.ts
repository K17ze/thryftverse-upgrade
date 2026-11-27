import { useMemo } from 'react';

import type { Listing } from '../../domain';
import type { BrowseFilterState } from '../../store/useStore';
import { matchesSignal } from '../../services/algorithmicSignalsService';
import type { DynamicSignalChip } from '../../services/algorithmicSignalsService';
import { getSubcategoryToken } from '../../utils/subcategoryToken';

const toKey = (value: string) => value.trim().toLowerCase();

interface UseBrowseListingsOptions {
  listings: Listing[];
  backendListings: Listing[] | null;
  browseFilters: BrowseFilterState;
  categoryId: string;
  subcategoryId?: string;
  title?: string;
  activeSignal: DynamicSignalChip;
}

/**
 * Client-side filter/sort/signal pipeline for BrowseScreen. `dataToRender`
 * applies category, subcategory, query, brand, size, condition, price and
 * sustainability filters plus the selected sort and the active algorithmic
 * signal; `displayListings` prefers backend-filtered results when present.
 * Extracted verbatim — ordering and fail-closed sustainability semantics
 * preserved.
 */
export function useBrowseListings({
  listings,
  backendListings,
  browseFilters,
  categoryId,
  subcategoryId,
  title,
  activeSignal }: UseBrowseListingsOptions) {
  const dataToRender = useMemo(() => {
    const normalizedCategory = toKey(categoryId);
    const normalizedSubcategory = getSubcategoryToken(categoryId, subcategoryId, title);
    const normalizedQuery = browseFilters.query.trim().toLowerCase();
    const selectedBrands = new Set(browseFilters.brands.map((brand) => brand.toLowerCase()));
    const selectedSizes = new Set(browseFilters.sizes.map((size) => size.toLowerCase()));

    // 'search' and 'all' are unscoped browse modes — no real category is
    // literally "all", so applying the category/subcategory predicates there
    // rejected every listing and rendered the grid permanently empty.
    const isUnscopedCategory =
      normalizedCategory === 'search' || normalizedCategory === 'all';

    const baseList = listings.filter((listing) => {
      if (!isUnscopedCategory && listing.category?.toLowerCase() !== normalizedCategory) {
        return false;
      }

      if (!isUnscopedCategory && normalizedSubcategory) {
        return listing.subcategory?.toLowerCase()?.includes(normalizedSubcategory) ?? false;
      }

      return true;
    });

    const filteredList = baseList.filter((listing) => {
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

      if (selectedBrands.size > 0 && !selectedBrands.has(listing.brand?.toLowerCase() ?? '')) {
        return false;
      }

      if (selectedSizes.size > 0 && !selectedSizes.has(listing.size?.toLowerCase() ?? '')) {
        return false;
      }

      if (browseFilters.condition !== 'Any' && listing.condition !== browseFilters.condition) {
        return false;
      }

      // Price range filter (GBP)
      if (browseFilters.priceMin != null && listing.price < browseFilters.priceMin) return false;
      if (browseFilters.priceMax != null && listing.price > browseFilters.priceMax) return false;

      // Open-to-offers facet — only an explicit false excludes (absent =
      // pre-378 rows, platform default is accepting).
      if (browseFilters.openToOffers && listing.acceptsOffers === false) return false;

      // Seller-rating floor — mirrors the server predicate exactly: an
      // unrated seller never passes a floor (even floor 0), because "no
      // rating" is not a good rating. `seller.rating` is absent on feed rows
      // the API did not decorate, so those rows fail closed here too.
      if (browseFilters.minSellerRating != null) {
        const sellerRating = listing.seller?.rating;
        if (sellerRating == null || !Number.isFinite(sellerRating) || sellerRating < browseFilters.minSellerRating) {
          return false;
        }
      }

      return true;
    });

    const sorted = [...filteredList];
    switch (browseFilters.sort) {
      case 'Price: Low to High':
        sorted.sort((a, b) => a.price - b.price);
        break;
      case 'Price: High to Low':
        sorted.sort((a, b) => b.price - a.price);
        break;
      case 'Newest':
        sorted.sort((a, b) => {
          const aDate = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const bDate = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          return bDate - aDate;
        });
        break;
      case 'Most liked':
        sorted.sort((a, b) => b.likes - a.likes);
        break;
      case 'Ending soon':
        // Order by real auction end time; listings without a live auction
        // sink to the end rather than masquerading as ending soon.
        sorted.sort((a, b) => {
          const aDate = a.auctionEndsAt ? new Date(a.auctionEndsAt).getTime() : Infinity;
          const bDate = b.auctionEndsAt ? new Date(b.auctionEndsAt).getTime() : Infinity;
          return aDate - bDate;
        });
        break;
      case 'Recommended':
      default:
        sorted.sort((a, b) => b.likes - a.likes);
        break;
    }

    if (activeSignal.filterKey !== 'all') {
      return sorted.filter((listing) => matchesSignal(listing, activeSignal));
    }

    return sorted;
  }, [browseFilters, categoryId, listings, subcategoryId, title, activeSignal]);

  const displayListings = useMemo(() => {
    if (backendListings !== null) {
      // Every filter-sheet dimension the request serializes — category,
      // subcategory, brands CSV, sizes CSV, condition, price bounds, seller
      // rating floor, query and sort — is applied server-side before
      // pagination. Re-narrowing a sent dimension here would silently shrink
      // an already-filtered page (sparse pages, counts that disagree with the
      // grid). Only client-only predicates still run over the returned page.
      let result = backendListings;
      // Signal rail predicates are client-only (engagement heuristics) —
      // they are never part of the request.
      if (activeSignal.filterKey !== 'all') {
        result = result.filter((l) => matchesSignal(l, activeSignal));
      }
      return result;
    }
    return dataToRender;
  }, [backendListings, dataToRender, activeSignal]);

  return { dataToRender, displayListings, displayCount: displayListings.length };
}
