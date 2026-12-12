import { useEffect, useState } from 'react';
import {
  DEFAULT_SHOP_SORT,
  shopSortParameterFor,
  type ShopSortOption,
} from '../../components/filters/filterTypes';

/**
 * Search and sort for one seller's public shop.
 *
 * The state holds the app's own sort value (`filterTypes.ts`), and the server's name for it is
 * derived on the way out through `shopSortParameterFor`. Holding the wire spelling here instead —
 * `newest`, `price_asc`, `price_desc` — is what made this shop a sort vocabulary of its own, with
 * its own three options and its own labels for orders every other browse in the app already
 * offers in the words its users see.
 */
export function useShopInventorySearch(userId?: string) {
  const [searchText, setSearchText] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<ShopSortOption>(DEFAULT_SHOP_SORT);
  useEffect(() => {
    setSearchText('');
    setQuery('');
    setSort(DEFAULT_SHOP_SORT);
  }, [userId]);
  useEffect(() => {
    const next = searchText.trim();
    if (!next) { setQuery(''); return; }
    const timer = setTimeout(() => setQuery(next), 250);
    return () => clearTimeout(timer);
  }, [searchText]);
  const clearSearch = () => { setSearchText(''); setQuery(''); };
  return { searchText, setSearchText, query, sort, setSort, clearSearch,
    /** The order this request is actually asking for. */
    sortParameter: shopSortParameterFor(sort),
    isDebouncing: searchText.trim() !== query };
}
