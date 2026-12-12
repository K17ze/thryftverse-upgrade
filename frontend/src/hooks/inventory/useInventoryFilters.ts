import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  InventoryBrowseScope,
  InventoryFilterTab,
  InventorySortOption,
} from './types';
import {
  inventorySortServerKey,
  inventoryTabRequest,
} from './types';

/**
 * Owns *what the seller is looking at* — the tab, the ordering and the search
 * term — and turns it into the request the data owner sends to the server.
 *
 * It used to own the rows themselves: it filtered and sorted the loaded page in
 * the client. That produced a surface that was subtly untrue in three ways at
 * once. A search matched only the first 50 loaded rows while the server searches
 * title, brand, category and description across the whole shop. Four of the seven
 * sort options re-ordered that same window. And a tab whose count came from the
 * server aggregate revealed only the slice of that bucket that happened to be in
 * the window — "Sold (37)" opening nine rows.
 *
 * The buyer-facing shop surface already had the right mechanism
 * (`useShopInventorySearch` + `useUserListingsInfinite`): debounce the term, ask
 * the server for the scope, paginate with its cursor, reset when the scope
 * changes. The seller's own inventory screen never used it. This is that same
 * grammar, on the surface that needed it most.
 *
 * Filter grammar mirrors eBay's seller-listings rail
 * (seller_hub_lists_filter_* / seller_listings_impl_*):
 *   all          — every row the seller holds
 *   active       — the Active bucket
 *   offers       — pending offers awaiting a response (eBay "Pending offers")
 *   scheduled    — queued to go live at a time the seller set
 *   paused       — deliberately unpublished, resumable
 *   draft        — never published
 *   underReview  — held by moderation (eBay "Policy violation")
 *   sold         — the Sold bucket, which is where a sale awaiting payment is filed
 */
export function useInventoryFilters() {
  // `searchText` is what is in the field; `searchQuery` is the term that has been
  // asked for. Asking the server on every keystroke would send a request per
  // character and tear the list down between them.
  const [searchText, setSearchText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<InventoryFilterTab>('all');
  const [sortOption, setSortOption] = useState<InventorySortOption>('recent');
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const committedRef = useRef(searchQuery);
  committedRef.current = searchQuery;

  useEffect(() => {
    const term = searchText.trim();
    if (term === committedRef.current) return;
    if (!term) {
      committedRef.current = '';
      setSearchQuery('');
      return;
    }
    const timer = setTimeout(() => {
      committedRef.current = term;
      setSearchQuery(term);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchText]);

  const clearSearch = useCallback(() => {
    committedRef.current = '';
    setSearchText('');
    setSearchQuery('');
  }, []);

  const scope = useMemo<InventoryBrowseScope>(() => ({
    ...inventoryTabRequest(activeFilter),
    sort: inventorySortServerKey(sortOption),
    q: searchQuery,
  }), [activeFilter, sortOption, searchQuery]);

  /** True between typing and the request that follows — the list on screen is the previous term's. */
  const isSearchPending = searchText.trim() !== searchQuery;

  return {
    searchText,
    setSearchText,
    searchQuery,
    clearSearch,
    isSearchPending,
    activeFilter,
    setActiveFilter,
    sortOption,
    setSortOption,
    sortMenuOpen,
    setSortMenuOpen,
    scope,
  };
}
