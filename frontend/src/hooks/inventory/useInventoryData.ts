import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useStore } from '../../store/useStore';
import { useConnectivity } from '../useConnectivity';
import { fetchUserListingsFromApi, type ListingApiItem } from '../../services/listingsApi';
import { fetchSellerInventoryTotals, type SellerInventoryTotals } from '../../services/sellerHubApi';
import { parseApiError } from '../../lib/apiClient';
import {
  listingMatchesFilterTab,
  type InventoryBrowseScope,
  type InventoryFilterTab,
  type InventorySummary,
} from './types';
import { resolveListingStatus } from '../../../../packages/domain/listingStatus';

const PAGE_SIZE = 50;

/**
 * The seller's own list endpoint returns every status, including rows the
 * seller deleted. A deleted listing is terminal in the command service
 * (`deleted → []`): it has no verb, no price, and no place in a management
 * rail — yet it was rendered among the live rows and excluded from the store
 * totals, so the "All" figure counted fewer rows than the All tab showed.
 * Inventory is the rows a seller still holds; the same scope rule the
 * analytics surface already applies.
 */
function heldListings(items: ListingApiItem[]): ListingApiItem[] {
  return items.filter((item) => resolveListingStatus(item.status) !== 'deleted');
}

/** The server's own scope identity, for comparing requests against responses. */
function scopeKeyOf(scope: InventoryBrowseScope): string {
  return JSON.stringify([scope.status, scope.offers, scope.sort, scope.q]);
}

function requestOf(scope: InventoryBrowseScope) {
  return {
    limit: PAGE_SIZE,
    // A tab that is not a status bucket asks for the whole shelf; the server's
    // own vocabulary decides what each bucket contains, including which legacy
    // spellings belong to Sold.
    ...(scope.status ? { status: scope.status } : {}),
    ...(scope.offers ? { offers: true } : {}),
    // Sent even for the default: the cursor's scope hash includes the ordering,
    // and an omitted sort would leave the client guessing which one it paginates.
    sort: scope.sort,
    ...(scope.q ? { q: scope.q } : {}),
  };
}

/**
 * Owns the inventory data lifecycle for the scope the seller is looking at: the
 * initial and focus revalidation, pull-to-refresh, keyset pagination, server
 * totals, the load error surfaced by the screen's error state, and the derived
 * summary strip.
 *
 * The rows it holds are the server's answer to one scope — one bucket, one
 * ordering, one search term — not the first page of everything with the rest
 * filtered locally. That is what makes a tab's count and the rows under it the
 * same set, and what lets a search cover the shop instead of the loaded window.
 */
export function useInventoryData(scope: InventoryBrowseScope) {
  const { isOffline } = useConnectivity();
  const currentUser = useStore((state) => state.currentUser);

  const [listings, setListings] = useState<ListingApiItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isScopeLoading, setIsScopeLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [totals, setTotals] = useState<SellerInventoryTotals | null>(null);
  // Error-channel split (useWalletData's refreshError pattern, 4cb4ad5b).
  // `error` is the LOAD channel: this scope's read has never succeeded, so
  // nothing is on screen and the full error state is the honest surface.
  // `refreshError` is the REFRESH channel: this scope's rows are on screen
  // and a later read failed — they stay, and the failure rides the inline
  // notice instead of a silent stale list.
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  // Whether this scope has ever loaded successfully. An empty bucket is a
  // legitimate answer, so `listings` cannot tell a loaded-empty scope from a
  // never-loaded one — the ledger lives here. Reset on scope change: the new
  // bucket's first read is a load, never a refresh over the previous
  // bucket's rows.
  const hasLoadedRef = useRef(false);
  // Tracks whether rows exist so focus revalidates silently instead of
  // unmounting the list behind a full-screen loading state.
  const hasRowsRef = useRef(false);
  // The cursor whose page already failed. Reaching the end of the inventory
  // list is a passive ask; without this it re-issues the same broken page on
  // every pass. The footer's retry is the deliberate one.
  const failedCursorRef = useRef<string | null>(null);
  // The scope the most recent request was asked for, and the request still
  // awaiting. Reading the live scope from a ref keeps `load` referentially
  // stable — the row-action handlers depend on it — while still letting a
  // mutation refresh pick up whatever the seller is now looking at.
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const activeScopeKeyRef = useRef<string | null>(null);
  const inFlightScopeKeyRef = useRef<string | null>(null);

  const load = useCallback(async (silent = false) => {
    const activeScope = scopeRef.current;
    const key = scopeKeyOf(activeScope);
    if (!currentUser?.id) {
      setIsLoading(false);
      setIsScopeLoading(false);
      return;
    }
    // A different scope is a different question: the rows it answers cannot be
    // the rows already on screen, so they are dropped rather than kept under a
    // tab they do not belong to. A revalidation of the same scope is not.
    const isScopeChange = activeScopeKeyRef.current !== null && activeScopeKeyRef.current !== key;
    activeScopeKeyRef.current = key;
    inFlightScopeKeyRef.current = key;
    setError(null);
    // A new attempt supersedes the previous failure: the inline notice
    // describes the last attempt, and this one is in flight.
    setRefreshError(null);
    if (isScopeChange) {
      setListings([]);
      setCursor(null);
      setHasMore(false);
      setLoadMoreError(null);
      failedCursorRef.current = null;
      hasRowsRef.current = false;
      // The rows above belonged to the previous scope — this bucket's first
      // read is the load channel, never a refresh failure over another
      // bucket's listings.
      hasLoadedRef.current = false;
      setIsScopeLoading(true);
    } else if (!silent && !hasRowsRef.current) {
      setIsLoading(true);
    }
    try {
      const [res, invTotals] = await Promise.all([
        fetchUserListingsFromApi(currentUser.id, requestOf(activeScope)),
        fetchSellerInventoryTotals().catch(() => null),
      ]);
      // A slow answer to a question the seller has already moved on from must
      // not paint the previous bucket's rows under the tab they just opened.
      if (scopeKeyOf(scopeRef.current) !== key) return;
      // The read succeeded: these rows are now last-good data, so a later
      // failed revalidation is a refresh failure over them, not a load failure.
      hasLoadedRef.current = true;
      const held = heldListings(res.items);
      setListings(held);
      hasRowsRef.current = held.length > 0;
      setCursor(res.nextCursor ?? null);
      setHasMore(Boolean(res.nextCursor));
      // `null` means the totals endpoint failed — keep the previous totals
      // if any, and let the summary mark itself partial otherwise. Each
      // load retries the fetch, so a transient failure self-heals.
      if (invTotals) setTotals(invTotals);
    } catch (err) {
      if (scopeKeyOf(scopeRef.current) !== key) return;
      const isNetworkError = isOffline || (err instanceof Error && /network|fetch|timeout/i.test(err.message));
      const parsed = parseApiError(err, isNetworkError ? 'You appear to be offline. Check your connection and try again.' : undefined);
      // With this scope's rows on screen a failed revalidation is a REFRESH
      // failure: the retained rows stay and the failure rides the inline
      // notice. The full error state is reserved for the load channel — a
      // scope whose read never succeeded, so nothing is on screen to keep.
      if (hasLoadedRef.current) {
        setRefreshError(parsed.message);
      } else {
        setError(parsed.message);
      }
    } finally {
      // Only the request that still owns the screen may clear its own loading
      // state; a stale answer leaving it cleared would dismiss a newer request's
      // skeleton early.
      if (inFlightScopeKeyRef.current === key) {
        inFlightScopeKeyRef.current = null;
        setIsLoading(false);
        setIsScopeLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [currentUser?.id, isOffline]);

  const requestMore = useCallback(async (explicitRetry: boolean) => {
    const activeScope = scopeRef.current;
    const key = scopeKeyOf(activeScope);
    if (!currentUser?.id || isLoadingMore || !hasMore || !cursor) return;
    // Scrolling asks for the next window; the footer's retry asks for the one
    // that already failed. Without the distinction a weak connection turns the
    // end of the list into a request loop.
    if (!explicitRetry && failedCursorRef.current === cursor) return;
    setIsLoadingMore(true);
    setLoadMoreError(null);
    try {
      // The cursor carries the scope it was issued for — the server refuses one
      // that was made for another bucket, ordering or search term.
      const res = await fetchUserListingsFromApi(currentUser.id, { ...requestOf(activeScope), cursor });
      if (scopeKeyOf(scopeRef.current) !== key) return;
      setListings((prev) => [...prev, ...heldListings(res.items)]);
      setCursor(res.nextCursor ?? null);
      setHasMore(Boolean(res.nextCursor));
      failedCursorRef.current = null;
    } catch (err) {
      if (scopeKeyOf(scopeRef.current) !== key) return;
      // Non-fatal — the list footer renders a retry row so the failure is
      // visible and recoverable without a pull-to-refresh.
      failedCursorRef.current = cursor;
      setLoadMoreError(parseApiError(err, 'Could not load more listings').message);
    } finally {
      setIsLoadingMore(false);
    }
  }, [currentUser?.id, isLoadingMore, hasMore, cursor]);

  const loadMore = useCallback(() => requestMore(false), [requestMore]);

  // The footer's deliberate retry of the page that failed.
  const retryLoadMore = useCallback(() => {
    void requestMore(true);
  }, [requestMore]);

  // A new scope is a new question, asked as soon as it is chosen.
  useEffect(() => {
    void load(false);
  }, [load, scope.status, scope.sort, scope.q]);

  useFocusEffect(
    useCallback(() => {
      // A scope this effect did not just fetch is the scope effect's job; a
      // request already awaiting this scope needs no second one.
      const key = scopeKeyOf(scopeRef.current);
      if (inFlightScopeKeyRef.current === key || activeScopeKeyRef.current !== key) return;
      // Silent revalidate: once rows exist, a focus refresh updates them in
      // place without toggling the full-screen loading state.
      void load(hasRowsRef.current);
    }, [load])
  );

  const onRefresh = useCallback(() => {
    setIsRefreshing(true);
    void load(true);
  }, [load]);

  // ── Derived summary from server totals (uncapped) ──
  const summary: InventorySummary | null = useMemo(() => {
    if (totals) {
      return {
        // Every status the aggregate counts. The store total used to be
        // active + drafts + paused + sold, which silently dropped the held and queued listings —
        // so the strip and the "All" tab figure were smaller than the rows the All tab showed.
        total:
          totals.active + totals.drafts + totals.paused + totals.sold
          + totals.underReview + totals.scheduled,
        active: totals.active,
        sold: totals.sold,
        paused: totals.paused,
        draft: totals.drafts,
        underReview: totals.underReview,
        scheduled: totals.scheduled,
        offers: totals.offers,
        totalValue: totals.listedValueGbp,
        isPartial: false,
      };
    }
    // Totals endpoint unreachable. The figures below may only be counted from
    // loaded rows when those rows are an unfiltered, unsearched read of the
    // shelf — which is the All tab. A bucket tab answers one bucket, so it
    // cannot speak for the others, and null means the strip does not render
    // rather than claiming a store total it never saw. isPartial labels the
    // window it is counting as exactly that.
    const countsWholeShelf = scope.status === null && !scope.offers && scope.q === '';
    if (!countsWholeShelf || listings.length === 0) return null;
    const countBucket = (tab: InventoryFilterTab) =>
      listings.filter((l) => listingMatchesFilterTab(l.status, tab)).length;
    const active = listings.filter((l) => listingMatchesFilterTab(l.status, 'active'));
    const totalValue = active.reduce((sum, l) => sum + l.priceGbp, 0);
    return {
      total: listings.length,
      active: active.length,
      sold: countBucket('sold'),
      paused: countBucket('paused'),
      draft: countBucket('draft'),
      underReview: countBucket('underReview'),
      scheduled: countBucket('scheduled'),
      // Same definition the server's offers filter and the totals aggregate use.
      offers: listings.filter((l) => (l.engagement?.activeOfferCount ?? 0) > 0).length,
      totalValue,
      isPartial: true };
  }, [listings, totals, scope.status, scope.offers, scope.q]);

  return {
    listings,
    setListings,
    isLoading,
    isScopeLoading,
    isRefreshing,
    isLoadingMore,
    loadMoreError,
    isOffline,
    error,
    /** Refresh failure with this scope's rows on screen — the inline-notice
     *  channel. `error` stays null whenever this is set. */
    refreshError,
    summary,
    load,
    loadMore,
    retryLoadMore,
    onRefresh,
  };
}
