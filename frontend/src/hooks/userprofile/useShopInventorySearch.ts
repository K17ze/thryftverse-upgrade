import { useEffect, useState } from 'react';
import type { UserListingSort } from '../../services/listingsApi';

export function useShopInventorySearch(userId?: string) {
  const [searchText, setSearchText] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<UserListingSort>('newest');
  useEffect(() => {
    setSearchText('');
    setQuery('');
    setSort('newest');
  }, [userId]);
  useEffect(() => {
    const next = searchText.trim();
    if (!next) { setQuery(''); return; }
    const timer = setTimeout(() => setQuery(next), 250);
    return () => clearTimeout(timer);
  }, [searchText]);
  const clearSearch = () => { setSearchText(''); setQuery(''); };
  return { searchText, setSearchText, query, sort, setSort, clearSearch,
    isDebouncing: searchText.trim() !== query };
}
