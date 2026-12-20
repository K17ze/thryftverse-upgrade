import React from 'react';
import type { ViewToken } from 'react-native';
import { fetchRecommendations } from '../../platform/product/recommendationService';
import { confirmRecommendationImpressions } from '../../platform/product/recommendationImpressions';
import { reportRapidSkip } from '../../platform/product/engagementSignals';
import { useRecommendationImpressions } from '../useRecommendationImpressions';
import type { ImpressionEntry } from '../../domain';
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
  /** Which serve emitted each item in the accumulated feed. This rail is the one
   *  section the backend keyset-pages, so its items come from several different
   *  serves; an impression has to be confirmed by the one that produced it or the
   *  backend finds no row to update and nothing is recorded. */
  serveByListing: ReadonlyMap<string, string>;
  /** Wire to the rail's list. Receives the items this person actually reached. */
  onViewableItemsChanged: (info: { changed: ViewToken[]; viewableItems: ViewToken[] }) => void;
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
  /** The serve that produced `initialSection`, or null when the response carried
   *  none. Null means impressions from page one stay unconfirmed. */
  initialRequestId?: string | null,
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
  // Serve identity per item, accumulated alongside the items. First write for a
  // listing wins: an item that reappears in a later page was already served to
  // this person by the earlier one, and that is the serve its impression row belongs to.
  const serveByListingRef = React.useRef<Map<string, string>>(new Map());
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
    // The first page belongs to the serve that answered the listing request; later
    // pages record their own. Resetting here is what keeps a new listing from
    // inheriting the previous one's attribution.
    serveByListingRef.current = new Map();
    if (initialRequestId && initialSection) {
      for (const item of initialSection.items) {
        serveByListingRef.current.set(item.id, initialRequestId);
      }
    }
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
      // Record the serve that produced this page before merging it in. Each
      // continuation is its own request with its own impression rows, so an item
      // from page three cannot be confirmed against page one's serve.
      const pageRequestId = typeof res.decision?.requestId === 'string' && res.decision.requestId.trim().length > 0
        ? res.decision.requestId.trim()
        : null;
      if (pageRequestId) {
        for (const item of next.items) {
          if (!serveByListingRef.current.has(item.id)) {
            serveByListingRef.current.set(item.id, pageRequestId);
          }
        }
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

  /* This is the only recommendation surface on product detail that spans several
     serves — every continuation is a new request with its own impression rows.
     Confirming through `serveByListing` rather than the first page's serve is what
     lets an item from page three be attributed to the serve that produced it;
     otherwise the backend finds no row to update and nothing is recorded. */
  const onViewableItemsChanged = useRecommendationImpressions(
    React.useCallback((entries: ImpressionEntry[]) => {
      void confirmRecommendationImpressions(entries, (listingId) => {
        const requestId = serveByListingRef.current.get(listingId);
        return requestId ? { requestId } : null;
      });
    }, []),
    // Dwell verdicts leave through the same attribution grammar as the
    // confirmations: the serve that produced the listing, or an honest
    // unattributed write when no tracked serve emitted it.
    React.useCallback((listingId: string, dwellMs: number) => {
      void reportRapidSkip(
        listingId,
        { surface: 'pdp', resolveRequestId: (id) => serveByListingRef.current.get(id) ?? null },
        dwellMs,
      );
    }, []),
  ).onViewableItemsChanged;

  if (!initialSection) return null;

  return {
    section: { ...initialSection, items },
    hasMore,
    isPaginating,
    error,
    loadMore,
    retryPage,
    serveByListing: serveByListingRef.current,
    onViewableItemsChanged,
  };
}
