import React from 'react';
import { useStore } from '../store/useStore';
import { useBackendData } from '../context/BackendDataContext';
import type { Listing } from '../domain';

interface SavedSearchAlertResult {
  newMatches: number;
  searchId: string;
  query: string;
  matchedListingIds: string[];
}

/**
 * Checks all saved searches with alerts enabled against the current listings
 * in BackendDataContext. Returns the number of new matches per saved search
 * since the last check.
 *
 * This runs client-side as a polling mechanism — when the listings refresh
 * (via the BackendDataContext polling or pull-to-refresh), this hook
 * evaluates whether any new listings match saved search criteria. It drives
 * the in-app "N new" badges only; durable push alerts are delivered by the
 * server-side matcher (POST /listings activation → saved_search_match
 * notifications), which works while the app is closed.
 *
 * Matching logic:
 * - Query: case-insensitive substring match on title, brand, category, subcategory
 * - Brand filter: listing brand must be in the saved brands list
 * - Size filter: listing size must be in the saved sizes list
 * - Condition filter: listing condition must match (if not 'Any')
 * - openToOffers + minSellerRating: same semantics as the server matcher in
 *   backend/api/src/routes/savedSearches.ts — an opt-out (`acceptsOffers ===
 *   false`) excludes, and an unrated seller fails EVERY rating floor.
 *
 * "New" is measured against `lastCheckedAt`, falling back to the search's
 * `createdAt`: a listing that already matched when the search was saved is
 * not "new". `lastCheckedAt` advances ONLY on explicit user action — opening
 * the search in SavedSearchesScreen or "mark all seen" (Depop DEP-053: the
 * savedSearchHighlight dot clears when the search is opened). A passive
 * evaluation must never stamp it: the previous version wrote `lastCheckedAt =
 * now` here, which invalidated the very counts the screen had just computed —
 * every "N new" badge flashed for one commit then self-erased.
 *
 * The hook updates `lastMatchCount` (the last evaluated count record) so the
 * UI can show "N new" badges.
 */
export function useSavedSearchAlerts(): SavedSearchAlertResult[] {
  const savedSearches = useStore((s) => s.savedSearches);
  const updateSavedSearchMeta = useStore((s) => s.updateSavedSearchMeta);
  const { listings } = useBackendData();

  const results = React.useMemo<SavedSearchAlertResult[]>(() => {
    return savedSearches
      // Local intent can be shown in the saved-search list while syncing, but
      // it must not produce an alert badge until the server row is confirmed.
      .filter((s) => s.alertsEnabled && s.syncStatus === 'confirmed')
      .map((search) => {
        const matched = listings.filter((listing) => listingMatchesSearch(listing, search));
        const newMatchedIds = matched.map((l) => l.id);
        const newCount = countNewSavedSearchMatches(matched, search);

        return {
          newMatches: newCount,
          searchId: search.id,
          query: search.query,
          matchedListingIds: newMatchedIds,
        };
      });
  }, [savedSearches, listings]);

  // Record the latest evaluated count. This must NOT touch `lastCheckedAt`:
  // that stamp is the "the user actually looked" marker, advanced only by
  // opening the search or "mark all seen". Writing it here made every badge
  // self-erasing — the stamp invalidated the counts just computed.
  React.useEffect(() => {
    results.forEach((result) => {
      const search = savedSearches.find((s) => s.id === result.searchId);
      if (!search) return;
      if (search.lastMatchCount !== result.newMatches) {
        updateSavedSearchMeta(result.searchId, {
          lastMatchCount: result.newMatches,
        });
      }
    });
  }, [results, savedSearches, updateSavedSearchMeta]);

  return results;
}

function parseIsoTs(iso?: string): number | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  return Number.isNaN(ts) ? null : ts;
}

/**
 * Count matches that are genuinely "new": created after `lastCheckedAt` — or,
 * when the user has never checked, after the search itself was saved. A match
 * that existed at save time was part of the result set the user already saw,
 * so `createdAt` is the correct floor, not "everything counts". A listing with
 * no `createdAt` can never prove it is new, so it is not counted.
 */
export function countNewSavedSearchMatches(
  matched: readonly Listing[],
  search: { createdAt?: string; lastCheckedAt?: string },
): number {
  const baseline = parseIsoTs(search.lastCheckedAt) ?? parseIsoTs(search.createdAt);
  if (baseline === null) return matched.length;
  return matched.filter((listing) => {
    const createdTs = parseIsoTs(listing.createdAt);
    return createdTs !== null && createdTs > baseline;
  }).length;
}

/**
 * Client-side replica of the server alert matcher's constraint set
 * (backend/api/src/routes/savedSearches.ts `matchesSavedSearch`). Exported so
 * the parity test can pin the semantics the badge counts rely on — a drift
 * here makes the in-app "N new" badge disagree with the push alerts the
 * server actually sends.
 */
export function listingMatchesSearch(
  listing: Listing,
  search: {
    query: string;
    filters: {
      brands?: string[];
      sizes?: string[];
      condition?: string;
      /** Web multi-select vocabulary — rows saved on web persist the
       *  plural shape; badge counts must evaluate them too (the
       *  server-side matcher already honours both). */
      categories?: string[];
      category?: string;
      conditions?: string[];
      minPrice?: number;
      maxPrice?: number;
      priceMin?: number;
      priceMax?: number;
      openToOffers?: boolean;
      freeDelivery?: boolean;
      minSellerRating?: number | null;
    };
  }
): boolean {
  const query = search.query.trim().toLowerCase();
  const tokens = query.split(/\s+/).filter(Boolean);

  // Query matching — all tokens must match somewhere
  if (tokens.length > 0) {
    const title = (listing.title ?? '').toLowerCase();
    const brand = (listing.brand ?? '').toLowerCase();
    const category = (listing.category ?? '').toLowerCase();
    const subcategory = (listing.subcategory ?? '').toLowerCase();
    const description = (listing.description ?? '').toLowerCase();

    const allMatch = tokens.every((token) =>
      title.includes(token) ||
      brand.includes(token) ||
      category.includes(token) ||
      subcategory.includes(token) ||
      description.includes(token)
    );
    if (!allMatch) return false;
  }

  // Brand filter
  const brands = search.filters.brands ?? [];
  if (brands.length > 0) {
    const listingBrand = (listing.brand ?? '').toLowerCase();
    const brandMatch = brands.some(
      (b) => listingBrand.includes(b.toLowerCase())
    );
    if (!brandMatch) return false;
  }

  // Size filter
  const sizes = search.filters.sizes ?? [];
  if (sizes.length > 0) {
    const listingSize = (listing.size ?? '').toLowerCase();
    const sizeMatch = sizes.some(
      (s) => listingSize.includes(s.toLowerCase())
    );
    if (!sizeMatch) return false;
  }

  // Condition filter — singular (native) and plural (web) rows coexist.
  const conditions = [
    ...(search.filters.conditions ?? []),
    ...(search.filters.condition ? [search.filters.condition] : []),
  ].filter((c) => c !== 'Any');
  if (conditions.length > 0) {
    if (!conditions.includes(listing.condition ?? '')) return false;
  }

  // Category filter — web saves carry the plural slug array.
  const categories = [
    ...(search.filters.categories ?? []),
    ...(search.filters.category ? [search.filters.category] : []),
  ].map((c) => c.trim().toLowerCase()).filter(Boolean);
  if (categories.length > 0) {
    const listingCategory = (listing.category ?? '').trim().toLowerCase();
    const match =
      listingCategory !== '' &&
      categories.some(
        (c) =>
          listingCategory === c ||
          listingCategory.includes(c) ||
          c.includes(listingCategory)
      );
    if (!match) return false;
  }

  // Price bounds — both key spellings exist on stored rows.
  const price = listing.price;
  if (Number.isFinite(price)) {
    const lo = search.filters.minPrice ?? search.filters.priceMin;
    const hi = search.filters.maxPrice ?? search.filters.priceMax;
    if (lo !== undefined && price < lo) return false;
    if (hi !== undefined && price > hi) return false;
  }

  // "Open to offers" — same rule as the server matcher: only a bare `false`
  // opts out; absent/null is the platform default (accepting). A truthy
  // `!== true` check would hide listings whose seller never touched the
  // setting.
  if (search.filters.openToOffers === true && listing.acceptsOffers === false) {
    return false;
  }

  // "Free delivery" — same fail-closed rule as the server matcher: only
  // seller-covered postage matches; an undeclared payer is not a free claim.
  if (search.filters.freeDelivery === true && listing.shippingPayer !== 'seller') {
    return false;
  }

  // Seller-rating floor — strict like browse/search and the server matcher:
  // an unrated seller is excluded at EVERY floor, including 0 ("no rating is
  // not a good rating").
  const minSellerRating = search.filters.minSellerRating;
  if (typeof minSellerRating === 'number' && Number.isFinite(minSellerRating)) {
    const rating = listing.seller?.rating;
    if (rating == null || !Number.isFinite(rating) || rating < minSellerRating) {
      return false;
    }
  }

  return true;
}
