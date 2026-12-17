import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchLooksFromApi, type LookApiItem } from '../../services/looksApi';

/**
 * One page of the ranked discovery lane. The server's `sort=foryou` walks the
 * published pool by engagement over the recency decay and returns its own
 * opaque rank cursor; this hook only ever sends back what the server minted.
 */
const LOOKS_PAGE_SIZE = 24;

export interface UseLooksExploreResult {
  looks: LookApiItem[];
  /** First read in flight and nothing on screen yet. */
  loading: boolean;
  /** A deeper page is in flight; already-loaded rows stay on screen. */
  loadingMore: boolean;
  /** Whether the server declared a deeper page. A failed request never sets
   *  this false — that would claim the walk ended when it did not. */
  hasMore: boolean;
  /** The first read failed. Distinct from "there are no looks". */
  error: boolean;
  /** A continuation failed. The rows already reached stay; only the failed
   *  page is re-read. */
  pageError: boolean;
  loadMore: () => Promise<void>;
  retryFirstPage: () => void;
  retryLoadMore: () => void;
  /** Pull to refresh / re-focus: re-read from the top of the rank. */
  refresh: () => Promise<void>;
}

/**
 * The paged window behind the Looks explore destination.
 *
 * The rails (home feed break, discovery module) ask for six items and never
 * page — that is right for a rail and wrong for a destination. This is the
 * destination's own walk: a server cursor, an open window until the server
 * closes it, and the same failure posture `useRelatedLooks` keeps — a failed
 * page is held, not retried on every scroll callback, and never reported as
 * the end of the list.
 */
export function useLooksExplore(): UseLooksExploreResult {
  const [looks, setLooks] = useState<LookApiItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState(false);
  const [pageError, setPageError] = useState(false);

  // FlashList can fire onEndReached repeatedly before the state update lands;
  // a ref is the synchronous gate. `failedCursor` is the cursor whose page
  // already rejected, so passive scrolling cannot re-fire it.
  const loadingMoreRef = useRef(false);
  const failedCursorRef = useRef<string | null>(null);
  // A newer first read (refresh, re-focus) supersedes an in-flight one.
  const epochRef = useRef(0);

  const readFirstPage = useCallback(async () => {
    const epoch = ++epochRef.current;
    setLoading(true);
    setError(false);
    setLooks([]);
    setCursor(null);
    setHasMore(true);
    failedCursorRef.current = null;
    try {
      const res = await fetchLooksFromApi({
        status: 'published',
        sort: 'foryou',
        limit: LOOKS_PAGE_SIZE,
      });
      if (epoch !== epochRef.current) return;
      const items = res.items ?? [];
      setLooks(items);
      setCursor(res.nextCursor ?? null);
      // Only a server-issued cursor can extend the walk. A page that ends it
      // closes the scroll affordance instead of spinning on the backend.
      setHasMore(Boolean(res.nextCursor));
    } catch {
      if (epoch !== epochRef.current) return;
      setError(true);
      setHasMore(false);
    } finally {
      if (epoch === epochRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void readFirstPage();
  }, [readFirstPage]);

  const fetchPage = useCallback(async (nextCursor: string, explicitRetry: boolean) => {
    if (loadingMoreRef.current) return;
    if (!explicitRetry && failedCursorRef.current === nextCursor) return;
    const epoch = epochRef.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setPageError(false);
    try {
      const res = await fetchLooksFromApi({
        status: 'published',
        sort: 'foryou',
        limit: LOOKS_PAGE_SIZE,
        cursor: nextCursor,
      });
      if (epoch !== epochRef.current) return;
      const items = res.items ?? [];
      setLooks((previous) => {
        const seen = new Set(previous.map((look) => look.id));
        const fresh = items.filter((look) => !seen.has(look.id));
        return fresh.length === items.length ? [...previous, ...items] : [...previous, ...fresh];
      });
      setCursor(res.nextCursor ?? null);
      setHasMore(Boolean(res.nextCursor));
      failedCursorRef.current = null;
    } catch {
      if (epoch !== epochRef.current) return;
      // The window stays open; the cursor is held and re-read on purpose.
      failedCursorRef.current = nextCursor;
      setPageError(true);
    } finally {
      loadingMoreRef.current = false;
      if (epoch === epochRef.current) setLoadingMore(false);
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (loading || !hasMore || !cursor) return;
    await fetchPage(cursor, false);
  }, [loading, hasMore, cursor, fetchPage]);

  const retryFirstPage = useCallback(() => {
    void readFirstPage();
  }, [readFirstPage]);

  const retryLoadMore = useCallback(() => {
    if (!cursor) return;
    void fetchPage(cursor, true);
  }, [cursor, fetchPage]);

  const refresh = useCallback(async () => {
    await readFirstPage();
  }, [readFirstPage]);

  return {
    looks,
    loading,
    loadingMore,
    hasMore,
    error,
    pageError,
    loadMore,
    retryFirstPage,
    retryLoadMore,
    refresh,
  };
}
