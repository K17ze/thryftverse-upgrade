import { useMemo, useState } from 'react';
import type { ListingApiItem } from '../../services/listingsApi';
import type { InventoryFilterTab, InventorySortOption } from './types';
import { isSoldBucketStatus } from './types';

/**
 * Owns the inventory filter/search/sort state and the derived
 * filtered + sorted listing list.
 *
 * Filter grammar mirrors eBay's seller-listings rail
 * (seller_hub_lists_filter_* / seller_listings_impl_*):
 *   all          — every row
 *   active       — status 'active'
 *   offers       — pending offers awaiting a response (eBay "Pending offers")
 *   paused       — status 'paused' (eBay "Unsold/Inactive")
 *   draft        — status 'draft'
 *   underReview  — status 'risk_pending' (eBay "Policy violation")
 *   sold         — status 'sold' + 'reserved' (a reserved listing is a sale
 *                  pending payment — eBay files it under Orders)
 */
export function useInventoryFilters(listings: ListingApiItem[]) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<InventoryFilterTab>('all');
  const [sortOption, setSortOption] = useState<InventorySortOption>('recent');
  const [sortMenuOpen, setSortMenuOpen] = useState(false);

  // ── Filtered + sorted list ──
  const filteredListings = useMemo(() => {
    let result = listings;
    switch (activeFilter) {
      case 'all':
        break;
      case 'offers':
        result = result.filter((l) => (l.engagement?.activeOfferCount ?? 0) > 0);
        break;
      case 'underReview':
        result = result.filter((l) => l.status === 'risk_pending');
        break;
      case 'sold':
        // Reserved = sale pending payment — files under Sold (eBay Orders).
        // The bucket predicate is shared with the summary counts so the
        // tab's number always describes the rows the tab reveals.
        result = result.filter((l) => isSoldBucketStatus(l.status));
        break;
      default:
        result = result.filter((l) => l.status === activeFilter);
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      result = result.filter(
        (l) =>
          l.title.toLowerCase().includes(q) ||
          (l.brand ?? '').toLowerCase().includes(q) ||
          (l.category ?? '').toLowerCase().includes(q)
      );
    }
    const sorted = [...result];
    switch (sortOption) {
      case 'price_high':
        sorted.sort((a, b) => b.priceGbp - a.priceGbp);
        break;
      case 'price_low':
        sorted.sort((a, b) => a.priceGbp - b.priceGbp);
        break;
      case 'most_watchers':
        // wishlistCount is the served "watchers" signal on the list
        // endpoint (eBay sorts by watchlist adds the same way).
        sorted.sort(
          (a, b) => (b.engagement?.wishlistCount ?? 0) - (a.engagement?.wishlistCount ?? 0),
        );
        break;
      case 'ending_soonest':
        // auctionEndsAt is served on live-auction rows only — nulls sink.
        sorted.sort((a, b) => {
          const aEnd = a.auctionEndsAt ? new Date(a.auctionEndsAt).getTime() : Number.POSITIVE_INFINITY;
          const bEnd = b.auctionEndsAt ? new Date(b.auctionEndsAt).getTime() : Number.POSITIVE_INFINITY;
          return aEnd - bEnd;
        });
        break;
      case 'recently_updated':
        sorted.sort(
          (a, b) =>
            new Date(b.updatedAt ?? b.createdAt).getTime() -
            new Date(a.updatedAt ?? a.createdAt).getTime(),
        );
        break;
      case 'oldest':
        sorted.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
        break;
      case 'recent':
      default:
        sorted.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        break;
    }
    return sorted;
  }, [listings, activeFilter, searchQuery, sortOption]);

  return {
    searchQuery,
    setSearchQuery,
    activeFilter,
    setActiveFilter,
    sortOption,
    setSortOption,
    sortMenuOpen,
    setSortMenuOpen,
    filteredListings,
  };
}
