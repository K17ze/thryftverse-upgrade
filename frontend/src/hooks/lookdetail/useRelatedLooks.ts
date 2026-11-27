import { useState, useEffect, useCallback, useRef } from 'react';
import { fetchRelatedLooksFromApi, type LookApiItem } from '../../services/looksApi';

export interface UseRelatedLooksResult {
  relatedLooks: LookApiItem[];
  relatedLoading: boolean;
  relatedLoadingMore: boolean;
  /** Whether the server declared a deeper page. A failed request never sets
   *  this false — that would claim the exploration ended when it did not. */
  relatedHasMore: boolean;
  relatedError: boolean;
  /** Infinite-scroll: load more related looks when the user nears the bottom. */
  loadMoreRelated: () => Promise<void>;
  /** Retry the initial related-looks fetch after an error. */
  retryRelatedFetch: () => void;
  /** Deliberate retry of the page that failed — preserves already-loaded items. */
  retryLoadMore: () => void;
}

/**
 * Owns the "More to explore" masonry-grid domain: the backend
 * /looks/:lookId/related endpoint with tag-overlap ranking and cursor
 * pagination for infinite scroll. Replaces the former two horizontal rails
 * (more-from-creator + similar-looks) with a single dense masonry grid that
 * flows directly from the detail.
 */
export function useRelatedLooks(look: LookApiItem | null): UseRelatedLooksResult {
  const [relatedLooks, setRelatedLooks] = useState<LookApiItem[]>([]);
  const [relatedCursor, setRelatedCursor] = useState<string | null>(null);
  const [relatedLoading, setRelatedLoading] = useState(false);
  const [relatedLoadingMore, setRelatedLoadingMore] = useState(false);
  const [relatedHasMore, setRelatedHasMore] = useState(true);
  const [relatedError, setRelatedError] = useState(false);

  // Ref guard prevents race condition: FlashList can fire onEndReached
  // multiple times before setRelatedLoadingMore(true) propagates through
  // React's async state update, causing duplicate API calls and duplicate
  // items. The ref check is synchronous.
  const loadingMoreRef = useRef(false);
  // The cursor whose page already failed, so passive scrolling cannot re-fire it.
  const failedCursorRef = useRef<string | null>(null);

  // Related looks — server-ranked by tag overlap, cursor-paginated for
  // infinite scroll. Runs after the look loads.
  useEffect(() => {
    if (!look?.creator?.id) return;
    let cancelled = false;

    setRelatedLoading(true);
    setRelatedLooks([]);
    setRelatedCursor(null);
    setRelatedHasMore(true);
    setRelatedError(false);
    failedCursorRef.current = null;
    fetchRelatedLooksFromApi(look.id, { limit: 24 })
      .then((res) => {
        if (cancelled) return;
        setRelatedLooks(res.items);
        setRelatedCursor(res.nextCursor ?? null);
        setRelatedHasMore(!!res.nextCursor);
      })
      .catch(() => {
        if (cancelled) return;
        setRelatedError(true);
        setRelatedHasMore(false);
      })
      .finally(() => {
        if (!cancelled) setRelatedLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [look]);

  // Shared page fetch — reads the cursor passed in so retries are not
  // hostage to stale guard closures. `explicitRetry` separates the footer's
  // deliberate retry from a scroll callback that keeps firing at the bottom
  // of the grid while the same page is unreachable.
  const fetchPage = useCallback(async (cursor: string, explicitRetry: boolean) => {
    if (!look || loadingMoreRef.current) return;
    if (!explicitRetry && failedCursorRef.current === cursor) return;
    loadingMoreRef.current = true;
    setRelatedLoadingMore(true);
    setRelatedError(false);
    try {
      const res = await fetchRelatedLooksFromApi(look.id, { cursor, limit: 24 });
      // Dedup guard — prevents duplicate items if the race-condition ref
      // guard ever fails or the backend cursor pagination has edge cases.
      setRelatedLooks((prev) => {
        const existingIds = new Set(prev.map(l => l.id));
        const fresh = res.items.filter(l => !existingIds.has(l.id));
        return fresh.length === res.items.length ? [...prev, ...res.items] : [...prev, ...fresh];
      });
      setRelatedCursor(res.nextCursor ?? null);
      setRelatedHasMore(!!res.nextCursor);
      failedCursorRef.current = null;
    } catch {
      // Non-fatal — surface a retry affordance in the footer. The window is
      // still open; hasMore stays exactly as the server declared it.
      failedCursorRef.current = cursor;
      setRelatedError(true);
    } finally {
      loadingMoreRef.current = false;
      setRelatedLoadingMore(false);
    }
  }, [look]);

  // Infinite-scroll: load more related looks when the user nears the bottom.
  const loadMoreRelated = useCallback(async () => {
    if (relatedLoading || !relatedHasMore || !relatedCursor) return;
    await fetchPage(relatedCursor, false);
  }, [relatedLoading, relatedHasMore, relatedCursor, fetchPage]);

  // Retry the initial related-looks fetch after an error.
  const retryRelatedFetch = useCallback(() => {
    if (!look) return;
    setRelatedError(false);
    setRelatedLoading(true);
    setRelatedLooks([]);
    setRelatedCursor(null);
    setRelatedHasMore(true);
    failedCursorRef.current = null;
    fetchRelatedLooksFromApi(look.id, { limit: 24 })
      .then((res) => {
        setRelatedLooks(res.items);
        setRelatedCursor(res.nextCursor ?? null);
        setRelatedHasMore(!!res.nextCursor);
      })
      .catch(() => {
        setRelatedError(true);
        setRelatedHasMore(false);
      })
      .finally(() => setRelatedLoading(false));
  }, [look]);

  // The footer's deliberate retry of the page that failed. It needs no
  // compensation: a failed page never closed the window, so the cursor is
  // still the cursor and hasMore is still what the server said.
  const retryLoadMore = useCallback(() => {
    if (!relatedCursor) return;
    void fetchPage(relatedCursor, true);
  }, [relatedCursor, fetchPage]);

  return {
    relatedLooks,
    relatedLoading,
    relatedLoadingMore,
    relatedHasMore,
    relatedError,
    loadMoreRelated,
    retryRelatedFetch,
    retryLoadMore,
  };
}
