import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Listing } from '../../domain';
import { fetchFilteredListings } from '../../services/listingsApi';
import type { DynamicSignalChip } from '../../services/algorithmicSignalsService';

/** Each selection owns its server cursor; home-feed pages never limit a category. */
export function useDiscoveryCategoryListings(activeCategory: string, chip: DynamicSignalChip) {
  const options = useMemo<Parameters<typeof fetchFilteredListings>[0]>(() => {
    if (activeCategory === 'All') return undefined;
    if (activeCategory === 'New') return { sort: 'newest', limit: 30 };
    if (chip.kind === 'category') return { category: chip.filterKey, limit: 30 };
    if (chip.kind === 'brand') return { brand: chip.filterKey, limit: 30 };
    return { query: chip.filterKey, limit: 30 };
  }, [activeCategory, chip.kind, chip.filterKey]);
  const key = JSON.stringify(options) ?? 'all';
  const activeKey = useRef(key);
  useLayoutEffect(() => { activeKey.current = key; }, [key]);
  const [state, setState] = useState<{ key: string; listings: Listing[]; cursor?: string | null; loading: boolean; loadingMore: boolean; error?: string; pageError?: boolean }>({
    key: 'all', listings: [], loading: false, loadingMore: false,
  });
  const epoch = useRef(0);
  const paging = useRef<number | null>(null);
  const refreshing = useRef<number | null>(null);
  // The cursor whose page already failed. Passive scrolling must not re-read it;
  // only an explicit retry may. Cleared whenever the window is replaced.
  const failedCursor = useRef<string | null>(null);
  const refresh = useCallback(async () => {
    if (activeKey.current !== key) return;
    const request = ++epoch.current;
    paging.current = null;
    refreshing.current = request;
    failedCursor.current = null;
    if (!options) return;
    setState(previous => ({ key, listings: previous.key === key ? previous.listings : [], cursor: previous.key === key ? previous.cursor : undefined, loading: true, loadingMore: false }));
    const result = await fetchFilteredListings(options);
    if (request !== epoch.current) return;
    refreshing.current = null;
    setState(previous => ({
      ...previous, key, loading: false, loadingMore: false,
      listings: result.error ? previous.listings : result.listings,
      cursor: result.error ? previous.cursor : result.nextCursor, error: result.error,
      // A fresh window carries no memory of a previous page failure.
      pageError: false,
    }));
  }, [options, key]);
  useEffect(() => {
    void refresh();
    return () => { epoch.current += 1; };
  }, [refresh]);
  const requestMore = useCallback(async (explicitRetry: boolean) => {
    if (!options || activeKey.current !== key || state.key !== key || state.loading || !state.cursor || refreshing.current === epoch.current || paging.current === epoch.current) return;
    if (!explicitRetry && failedCursor.current === state.cursor) return;
    const request = epoch.current;
    const cursor = state.cursor;
    paging.current = request;
    setState(previous => ({ ...previous, loadingMore: true, error: undefined }));
    const result = await fetchFilteredListings({ ...options, cursor });
    if (request !== epoch.current) return;
    paging.current = null;
    setState(previous => {
      if (result.error) {
        // The cursor is deliberately left where it was: the window still has
        // more data, the same page is what needs re-reading. A page failure is
        // recorded separately from a feed failure — the rows on screen are real
        // and the surface is not "broken".
        failedCursor.current = cursor;
        return { ...previous, loadingMore: false, error: result.error, pageError: true };
      }
      failedCursor.current = null;
      const seen = new Set(previous.listings.map(item => item.id));
      return { ...previous, loadingMore: false, cursor: result.nextCursor, pageError: false,
        listings: [...previous.listings, ...result.listings.filter(item => {
          if (seen.has(item.id)) return false;
          seen.add(item.id);
          return true;
        })] };
    });
  }, [options, key, state.key, state.loading, state.cursor]);
  const loadMore = useCallback(() => requestMore(false), [requestMore]);
  /** Deliberate re-read of the page that failed, from the pagination footer. */
  const retryPage = useCallback(() => requestMore(true), [requestMore]);
  const current = state.key === key;
  return {
    listings: current ? state.listings : [],
    loading: Boolean(options) && (!current || state.loading),
    loadingMore: current && state.loadingMore,
    hasMore: current && Boolean(state.cursor),
    error: current ? state.error : undefined,
    pageError: current && Boolean(state.pageError),
    refresh, loadMore, retryPage,
  };
}
