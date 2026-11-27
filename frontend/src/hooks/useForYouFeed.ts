import React from 'react';
import { useStore } from '../store/useStore';
import { fetchJson } from '../lib/apiClient';
import { mapBackendListingToListing, isDisplayReadyListing, type BackendListingRow } from '../services/listingMapper';
import type { Listing } from '../domain';
import type {
  RecommendationItemVM,
  RecommendationPage,
  ServeMode,
  ImpressionEntry,
} from '../domain/recommendation';
import { deriveScoreBand, deriveServeMode } from '../domain/recommendation';

interface BackendRecommendationItem {
  listing: BackendListingRow;
  score: number;
  model: string;
  policy: 'exploit' | 'explore';
  position: number;
  reasonCodes: string[];
  componentScores: Record<string, number>;
}

interface BackendPagination {
  hasMore: boolean;
  nextCursor: number;
  limit: number;
}

interface BackendRecommendationsResponse {
  source: 'decision_service' | 'cache' | 'fallback' | string;
  serveMode?: string;
  intentVersion?: number;
  decision: {
    requestId: string;
    policyVersion: string;
    featureSchemaVersion: string;
    capabilityLevel: string;
    trainedModel: boolean;
    generatedAt: string;
    explorationRate: number;
    coldStart: boolean;
    diagnostics: Record<string, unknown>;
  };
  items: BackendRecommendationItem[];
  // Additive cursor contract. A backend that predates it omits the field, and
  // the feed stays exactly as finite as it was before — no invented pages.
  pagination?: BackendPagination;
}

// Match the backend's serve window so a page boundary is also a network
// boundary; the backend caps a single ranked slate independently.
const PAGE_SIZE = 24;

interface ForYouFeedState {
  items: RecommendationItemVM[];
  listings: Listing[];
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  /** Refresh failure on a populated feed — the last-good page stays on
   *  screen and the surface renders an inline retry note instead of
   *  swapping the feed for a full error state (FRESH-02). `error` remains
   *  the initial-load / no-content channel. */
  refreshError: string | null;
  serveMode: ServeMode | null;
  requestId: string | null;
  sessionId: string;
  intentVersion: number | null;
  trainedModel: boolean;
  policyVersion: string | null;
  /** Whether more ranked recommendations exist beyond what is loaded. Drives
   *  the feed footer: a real "loading more" affordance only while this is
   *  true, an honest end marker otherwise. */
  hasMore: boolean;
  /** A next-page request is in flight (distinct from the first page loading). */
  isPaginating: boolean;
  /** Loading the next page failed. The loaded pages stay on screen; only the
   *  footer shows a retry affordance — never a blanked feed. While a page is
   *  in this state passive scrolling stops requesting; `retryPage` is the way
   *  back. */
  paginationError: string | null;
  refresh: () => Promise<void>;
  /** Continue the feed as the user scrolls. Refuses a page that already
   *  failed at this cursor, so a dropped connection is not a request loop. */
  loadNextPage: () => Promise<void>;
  /** Deliberate retry of the failed page, from the footer. */
  retryPage: () => Promise<void>;
  confirmImpressions: (entries: ImpressionEntry[]) => Promise<void>;
  /** Remove a listing from the currently served page (e.g. after the user
   *  marks it "not interested") so the suppression is visible immediately,
   *  ahead of the next server-side serve. */
  dismissListing: (listingId: string) => void;
}

function generateSessionId(): string {
  const bytes = new Uint8Array(8);
  const globalCrypto = (globalThis as unknown as {
    crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array };
  }).crypto;
  if (typeof globalCrypto?.getRandomValues === 'function') {
    globalCrypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

interface MappedServe {
  page: RecommendationPage;
  pagination: BackendPagination;
}

function mapResponseToServe(
  payload: BackendRecommendationsResponse,
  sessionId: string,
  surface: string,
): MappedServe {
  const { decision, source, serveMode: explicitServeMode, intentVersion: explicitIntentVersion } = payload;
  const serveMode = (explicitServeMode as ServeMode) ?? deriveServeMode(source, decision.coldStart);

  const items: RecommendationItemVM[] = payload.items.flatMap((item) => {
    const listing = mapBackendListingToListing(item.listing);
    if (!isDisplayReadyListing(listing)) return [];

    return [{
      listing,
      score: item.score,
      scoreBand: deriveScoreBand(item.score, item.policy),
      model: item.model,
      policy: item.policy,
      position: item.position,
      reasonCodes: item.reasonCodes,
      componentScores: item.componentScores,
      candidateSources: [{
        source: 'recent_sql_keyset',
        sourceRank: item.position,
        sourceScore: item.score,
        retrievalVersion: 'v1',
      }],
      selectionPropensity: null,
      explanationToken: null,
      // Every item is attributed to the serve that emitted it, so impressions
      // and feedback resolve to the correct page once the feed spans several.
      serveRequestId: decision.requestId,
    }];
  });

  // Absent pagination means a pre-cursor backend: the served list is the whole
  // feed and there is nothing more to load. That is the truthful reading, not a
  // capability we assume.
  const pagination: BackendPagination = payload.pagination ?? {
    hasMore: false,
    nextCursor: payload.items.length,
    limit: PAGE_SIZE,
  };

  const page: RecommendationPage = {
    requestId: decision.requestId,
    sessionId,
    surface,
    serveMode,
    policyVersion: decision.policyVersion,
    featureSchemaVersion: decision.featureSchemaVersion,
    trainedModel: decision.trainedModel,
    capabilityLevel: decision.capabilityLevel,
    generatedAt: decision.generatedAt,
    explorationRate: decision.explorationRate,
    intentVersion: explicitIntentVersion ?? 0,
    items,
  };

  return { page, pagination };
}

// Append a page's items to the accumulated feed without ever showing the same
// listing twice. Between pages the candidate pool can shift (a listing sells,
// a new one publishes) and a position-based cursor can repeat an id; the user
// must not see the same card twice, so the append is keyed on listing id.
function appendItems(
  existing: RecommendationItemVM[],
  incoming: RecommendationItemVM[],
): RecommendationItemVM[] {
  if (existing.length === 0) return incoming;
  const seen = new Set(existing.map((item) => item.listing.id));
  const additions = incoming.filter((item) => !seen.has(item.listing.id));
  return additions.length > 0 ? [...existing, ...additions] : existing;
}

export function useForYouFeed(surface: string = 'home'): ForYouFeedState {
  const currentUser = useStore((s) => s.currentUser);
  const [page, setPage] = React.useState<RecommendationPage | null>(null);
  const [isLoading, setIsLoading] = React.useState(false);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [refreshError, setRefreshError] = React.useState<string | null>(null);
  const [hasMore, setHasMore] = React.useState(false);
  const [isPaginating, setIsPaginating] = React.useState(false);
  const [paginationError, setPaginationError] = React.useState<string | null>(null);

  const userId = currentUser?.id ?? null;
  const sessionIdRef = React.useRef(generateSessionId());

  // ── Request identity (FRESH-02) ──
  // Monotonic epoch bumped whenever the feed identity (signed-in user +
  // surface) changes. Both the initial fetch and pull-to-refresh capture
  // the epoch that issued them; any async write landing after the epoch
  // has moved on is discarded, so a slow response from a previous identity
  // can never clobber the new identity's page or error state.
  const feedEpochRef = React.useRef(0);
  // Same-identity serialization (P2): the epoch only guards CROSS-identity
  // staleness — two overlapping loads for the SAME identity both pass the
  // epoch check, so whichever resolves last wins and the earlier finally
  // can clear isRefreshing under the newer request. A second load issued
  // while one is already in flight for this identity is skipped: the
  // in-flight response is at least as fresh as what a duplicate would
  // return, and skipping removes the last-writer-wins window entirely.
  const inFlightEpochRef = React.useRef<number | null>(null);
  // A page-continuation request is a different kind of load: it must not
  // overlap another page or a refresh for the same identity, but it does not
  // occupy the first-page in-flight slot (so a refresh can still interrupt).
  const pagingInFlightEpochRef = React.useRef<number | null>(null);
  // Latest committed page, readable inside the stable load callback —
  // decides whether a refresh failure keeps last-good content (inline
  // `refreshError`) or is a no-content failure (`error` channel).
  const pageRef = React.useRef<RecommendationPage | null>(null);
  // Mirror of the served items for stable impression attribution: an entry is
  // confirmed against the serve that produced its listing, not the first page.
  const itemsRef = React.useRef<RecommendationItemVM[]>([]);
  React.useEffect(() => {
    pageRef.current = page;
    itemsRef.current = page?.items ?? [];
  }, [page]);

  // Cursor state for continuation. Kept in refs so the stable loadNextPage
  // callback never reads a stale closure, and mirrored to state for the footer.
  const cursorRef = React.useRef(0);
  const hasMoreRef = React.useRef(false);
  // The cursor position whose page just failed. Scrolling must not keep
  // re-issuing a page that already failed — on a flaky connection that is a
  // request loop running behind a feed the user is reading, and it cannot
  // succeed until the user asks. The footer's retry is the deliberate path.
  const failedPageCursorRef = React.useRef<number | null>(null);

  // Identity change is the ONLY place the cached page is cleared: the old
  // page belongs to a different user/surface and must not linger. Declared
  // before the load effect so the epoch bump lands before the new fetch.
  React.useEffect(() => {
    feedEpochRef.current += 1;
    setPage(null);
    setError(null);
    setRefreshError(null);
    // A new identity starts a new feed: forget the cursor entirely rather
    // than page into another user's ranked slate.
    cursorRef.current = 0;
    hasMoreRef.current = false;
    failedPageCursorRef.current = null;
    setHasMore(false);
    setIsPaginating(false);
    setPaginationError(null);
    // Any in-flight request is now a dead epoch — its finally is guarded,
    // so the pending flags are released here instead of leaking.
    setIsLoading(false);
    setIsRefreshing(false);
  }, [userId, surface]);

  const loadForYouFeed = React.useCallback(
    async (isRefresh: boolean) => {
      const epoch = feedEpochRef.current;
      if (!userId) {
        setPage(null);
        setError(null);
        setRefreshError(null);
        return;
      }
      // A load for this identity is already in flight — a duplicate would
      // only reopen the last-writer-wins window. Skip it.
      if (inFlightEpochRef.current === epoch) return;
      inFlightEpochRef.current = epoch;

      if (isRefresh) {
        setIsRefreshing(true);
        setRefreshError(null);
      } else {
        setIsLoading(true);
        setError(null);
      }

      try {
        const payload = await fetchJson<BackendRecommendationsResponse>(
          `/recommendations/${encodeURIComponent(userId)}?surface=${encodeURIComponent(surface)}&sessionId=${encodeURIComponent(sessionIdRef.current)}&limit=${PAGE_SIZE}`
        );

        // A response that lands after the identity moved on belongs to a
        // dead request — drop it rather than clobbering the new identity's
        // state.
        if (epoch !== feedEpochRef.current) return;

        const { page: mapped, pagination } = mapResponseToServe(payload, sessionIdRef.current, surface);
        // The first page of a (re)load defines the cursor for continuation.
        cursorRef.current = pagination.nextCursor;
        hasMoreRef.current = pagination.hasMore;
        // A new window supersedes any page failure from the previous one.
        failedPageCursorRef.current = null;
        setHasMore(pagination.hasMore);
        setPaginationError(null);
        setPage(mapped);
        setError(null);
        setRefreshError(null);
      } catch {
        if (epoch !== feedEpochRef.current) return;
        // Transport diagnostics can contain URLs and request/session IDs.
        // This channel is rendered directly in the feed's recovery state.
        const message = 'Try again in a moment.';
        // FRESH-02: a failed refresh on a populated feed keeps the
        // last-good page on screen — the failure surfaces as a distinct
        // inline `refreshError`, never a blanked feed. With no cached
        // content the failure is a no-content error state instead.
        if (isRefresh && pageRef.current) {
          setRefreshError(message);
        } else {
          setError(message);
        }
      } finally {
        // Release the in-flight slot before the epoch check — the slot is
        // only cleared by the request that holds it, so a dead-epoch
        // request can never free a newer identity's slot.
        if (inFlightEpochRef.current === epoch) inFlightEpochRef.current = null;
        if (epoch !== feedEpochRef.current) return;
        if (isRefresh) {
          setIsRefreshing(false);
        } else {
          setIsLoading(false);
        }
      }
    },
    [userId, surface]
  );

  React.useEffect(() => {
    void loadForYouFeed(false);
  }, [loadForYouFeed]);

  const refresh = React.useCallback(() => loadForYouFeed(true), [loadForYouFeed]);

  // Continue the feed with the next ranked window. It never blanks what is
  // already on screen: a failed page sets only `paginationError`, and a
  // dead-epoch response is discarded exactly like a first-page response.
  // `explicitRetry` is the footer's deliberate tap: passive scrolling refuses
  // to re-issue a page that already failed at this cursor.
  const requestNextPage = React.useCallback(async (explicitRetry: boolean) => {
    const epoch = feedEpochRef.current;
    if (!userId) return;
    // Nothing to continue into, or the ranked feed honestly ends here.
    if (!pageRef.current || !hasMoreRef.current) return;
    // A first-page/refresh load is running for this identity: continue after
    // it settles rather than racing it.
    if (inFlightEpochRef.current === epoch) return;
    if (pagingInFlightEpochRef.current === epoch) return;
    // The page at this position already failed. Scrolling again must not
    // turn that into a request loop behind a feed the user is reading.
    if (!explicitRetry && failedPageCursorRef.current === cursorRef.current) return;
    pagingInFlightEpochRef.current = epoch;
    setIsPaginating(true);
    setPaginationError(null);

    try {
      const payload = await fetchJson<BackendRecommendationsResponse>(
        `/recommendations/${encodeURIComponent(userId)}?surface=${encodeURIComponent(surface)}&sessionId=${encodeURIComponent(sessionIdRef.current)}&limit=${PAGE_SIZE}&after=${cursorRef.current}`
      );
      if (epoch !== feedEpochRef.current) return;

      const { page: next, pagination } = mapResponseToServe(payload, sessionIdRef.current, surface);
      const previous = pageRef.current;
      if (!previous) return;
      const merged = appendItems(previous.items, next.items);
      cursorRef.current = pagination.nextCursor;
      hasMoreRef.current = pagination.hasMore;
      failedPageCursorRef.current = null;
      setHasMore(pagination.hasMore);
      // Serve metadata stays the original feed identity; only the item set
      // grows. Each appended item carries its own serve attribution.
      setPage({ ...previous, items: merged });
    } catch {
      if (epoch !== feedEpochRef.current) return;
      failedPageCursorRef.current = cursorRef.current;
      setPaginationError('Could not load more.');
    } finally {
      if (pagingInFlightEpochRef.current === epoch) pagingInFlightEpochRef.current = null;
      if (epoch !== feedEpochRef.current) return;
      setIsPaginating(false);
    }
  }, [userId, surface]);

  const loadNextPage = React.useCallback(
    () => requestNextPage(false),
    [requestNextPage],
  );

  /** The footer's deliberate retry of the page that failed. */
  const retryPage = React.useCallback(
    () => requestNextPage(true),
    [requestNextPage],
  );

  const confirmImpressions = React.useCallback(
    async (entries: ImpressionEntry[]) => {
      if (entries.length === 0) return;
      const serveByListing = new Map<string, string>();
      for (const item of itemsRef.current) {
        if (item.serveRequestId) serveByListing.set(item.listing.id, item.serveRequestId);
      }
      const fallbackRequestId = pageRef.current?.requestId ?? null;

      // A viewable flush can span tiles from several pages. Each entry is
      // attributed to the serve that emitted its listing so the backend's
      // request-scoped impression row matches; entries whose serve can no
      // longer be identified fall back to the feed's own serve.
      const grouped = new Map<string, ImpressionEntry[]>();
      for (const entry of entries) {
        const requestId = serveByListing.get(entry.listingId) ?? fallbackRequestId;
        if (!requestId) continue;
        const bucket = grouped.get(requestId);
        if (bucket) bucket.push(entry);
        else grouped.set(requestId, [entry]);
      }

      for (const [requestId, bucket] of grouped) {
        try {
          await fetchJson(
            '/recommendations/impressions',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ requestId, entries: bucket }),
            },
            { maxRetries: 1, timeoutMs: 8000 }
          );
        } catch {
          // Best-effort: viewability confirmation failure is non-fatal.
        }
      }
    },
    []
  );

  const dismissListing = React.useCallback((listingId: string) => {
    setPage((prev) =>
      prev
        ? { ...prev, items: prev.items.filter((vm) => vm.listing.id !== listingId) }
        : prev
    );
  }, []);

  const items = page?.items ?? [];
  const listings = React.useMemo(() => items.map((vm) => vm.listing), [items]);

  return {
    items,
    listings,
    isLoading,
    isRefreshing,
    error,
    refreshError,
    serveMode: page?.serveMode ?? null,
    requestId: page?.requestId ?? null,
    sessionId: sessionIdRef.current,
    intentVersion: page?.intentVersion ?? null,
    trainedModel: page?.trainedModel ?? false,
    policyVersion: page?.policyVersion ?? null,
    hasMore,
    isPaginating,
    paginationError,
    refresh,
    loadNextPage,
    retryPage,
    confirmImpressions,
    dismissListing,
  };
}
