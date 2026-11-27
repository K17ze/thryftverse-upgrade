import React from 'react';
import { fetchRecommendations } from '../../platform/product/recommendationService';
import type {
  RecommendationItem,
  RecommendationSection,
} from '../../platform/product/recommendationTypes';

/**
 * Continuation feed for the PDP "Explore more" rail.
 *
 * The GET /listings/:id/recommendations `continue_exploring` section already
 * keyset-pages on the backend (created_at,id cursor) and returns a
 * `nextCursor` whenever more rows exist. The rail previously rendered that
 * first page and stopped — a paginatable feed presented as a hard end.
 *
 * This hook owns the continuation: it seeds from the first page the query
 * already delivered, and every `loadMore` asks the backend for the next
 * window with the cursor it handed back. `hasMore` is read straight from the
 * presence of that cursor — never assumed — so the rail never spins on a
 * feed that honestly ends. A failed page keeps what is on screen and reports
 * only through `error` (mirrors the home feed's pagination contract).
 */

const SECTION_KEY = 'continue_exploring' as const;
const PAGE_SIZE = 24;

export interface ContinueExploringFeed {
  /** The section with its items replaced by everything loaded so far, so the
   *  rail renders the accumulated feed rather than only page one. */
  section: RecommendationSection;
  hasMore: boolean;
  isPaginating: boolean;
  /** A page failed. Every loaded tile stays; only the footer reports it. While
   *  it is set, scrolling does not re-read that page — `retryPage` does. */
  error: string | null;
  loadMore: () => Promise<void>;
  /** Deliberate retry of the page that failed, from the rail's footer. */
  retryPage: () => Promise<void>;
}

/** Append a page's items without ever showing the same id twice. The backend
 *  keyset cursor is stable within a page window, but a fresh serve can shift
 *  the pool between requests; the user must not see a duplicate tile. */
export function mergeSectionItems(
  existing: readonly RecommendationItem[],
  incoming: readonly RecommendationItem[],
): RecommendationItem[] {
  if (existing.length === 0) return [...incoming];
  const seen = new Set(existing.map((item) => item.id));
  const additions = incoming.filter((item) => !seen.has(item.id));
  return additions.length > 0 ? [...existing, ...additions] : [...existing];
}

export function useContinueExploringFeed(
  initialSection: RecommendationSection | undefined,
  listingId: string,
): ContinueExploringFeed | null {
  // Seed key is stable for a given first page and changes only when the
  // listing changes or a genuine new first page arrives — the two cases where
  // the accumulated feed must restart. It deliberately ignores `items.length`
  // so a background refetch that returns the same first page cannot wipe a
  // feed the user is mid-way through browsing.
  const seedKey = initialSection
    ? `${listingId}|${initialSection.nextCursor ?? ''}|${initialSection.items[0]?.id ?? ''}`
    : '';

  const [items, setItems] = React.useState<RecommendationItem[]>(
    () => (initialSection ? initialSection.items : []),
  );
  const [cursor, setCursor] = React.useState<string | undefined>(
    () => initialSection?.nextCursor,
  );
  const [hasMore, setHasMore] = React.useState<boolean>(() => !!initialSection?.nextCursor);
  const [isPaginating, setIsPaginating] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const seedRef = React.useRef<string | null>(null);
  const inFlightRef = React.useRef(false);
  // The cursor whose page already failed. A scroll callback is not a request to
  // read it again — on a weak connection that is a loop behind a rail the user
  // is still looking at. The footer's retry is the deliberate ask.
  const failedCursorRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (seedRef.current === seedKey) return;
    seedRef.current = seedKey;
    setItems(initialSection ? initialSection.items : []);
    setCursor(initialSection?.nextCursor);
    setHasMore(!!initialSection?.nextCursor);
    setIsPaginating(false);
    setError(null);
    failedCursorRef.current = null;
  }, [seedKey, initialSection]);

  const requestMore = React.useCallback(async (explicitRetry: boolean) => {
    if (!listingId || !cursor || inFlightRef.current) return;
    if (!explicitRetry && failedCursorRef.current === cursor) return;
    inFlightRef.current = true;
    setIsPaginating(true);
    setError(null);
    try {
      const res = await fetchRecommendations({
        listingId,
        sections: [SECTION_KEY],
        limit: PAGE_SIZE,
        cursor,
      });
      const next = res.sections.find((s) => s.key === SECTION_KEY);
      // A continuation that returns no matching section means the feed has
      // honestly ended — stop rather than re-request the same window.
      if (!next) {
        setHasMore(false);
        return;
      }
      setItems((prev) => mergeSectionItems(prev, next.items));
      setCursor(next.nextCursor);
      setHasMore(!!next.nextCursor);
      failedCursorRef.current = null;
    } catch {
      // Keep every already-loaded tile; only the footer reports the failure.
      failedCursorRef.current = cursor;
      setError('Could not load more right now.');
    } finally {
      inFlightRef.current = false;
      setIsPaginating(false);
    }
  }, [listingId, cursor]);

  const loadMore = React.useCallback(
    () => requestMore(false),
    [requestMore],
  );

  /** The footer's deliberate retry of the page that failed. */
  const retryPage = React.useCallback(
    () => requestMore(true),
    [requestMore],
  );

  if (!initialSection) return null;

  return {
    section: { ...initialSection, items },
    hasMore,
    isPaginating,
    error,
    loadMore,
    retryPage,
  };
}
