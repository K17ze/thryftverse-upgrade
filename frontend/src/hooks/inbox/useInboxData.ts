import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import NetInfo from '@react-native-community/netinfo';
import { useBackendData } from '../../context/BackendDataContext';
import { useStore } from '../../store/useStore';
import { fetchConversationsFromApi } from '../../services/chatApi';
import { useVisuallyComplete } from '../../performance/visuallyComplete';

/**
 * Owns the inbox data lifecycle: the initial/focus refetch, pull-to-refresh,
 * connectivity state, the sync error surfaced by banners/empty states, the
 * visually-complete readiness milestones, and the window the list is allowed to
 * reach into.
 *
 * ## The window
 *
 * The inbox is ordered by recent activity, so "the rest of the list" is not a
 * fixed thing — a new message moves a conversation to the top. The server hands
 * back a keyset cursor naming the last row of the page it gave (`nextCursor`),
 * this hook holds it, and a deeper page is requested by asking for the rows
 * after it. That is the same window contract the For-You wall, the orders list
 * and this endpoint's own message and media lists use.
 *
 * Two decisions inside it are load-bearing:
 *   - `hasMore` is the only reason a deeper page can be offered. The list has
 *     no affordance that promises rows the server has not said exist.
 *   - a page failure is not a sync failure. `paginationError` keeps the rows
 *     the user is already reading and offers a retry on the footer; `syncError`
 *     would replace the list with an error surface for what is one page short.
 */
export function useInboxData() {
  const { refreshListings } = useBackendData();
  const upsertConversation = useStore((state) => state.upsertConversation);
  const markConversationsLoaded = useStore((state) => state.markConversationsLoaded);
  const reportReady = useVisuallyComplete('Inbox');
  const [refreshing, setRefreshing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [syncError, setSyncError] = useState('');
  const [isOffline, setIsOffline] = useState(false);
  /** True when the server said the conversation list continues past this window. */
  const [hasMoreConversations, setHasMoreConversations] = useState(false);
  /** True while a deeper page is in flight — the footer's loading treatment. */
  const [loadingMoreConversations, setLoadingMoreConversations] = useState(false);
  /** Set when a deeper page failed. Kept apart from `syncError` by design. */
  const [paginationError, setPaginationError] = useState(false);
  // Request-ordering guard: focus refetches, pull-to-refresh and realtime
  // inbox signals (useInboxRealtime → loadConversations) can overlap.
  // Only the newest fetch may write rows/error/loading state, so a slower,
  // staler response can't regress lastMessage/unreadCount on conversation
  // rows. Mirrors the syncRequestIdRef idiom in useConversationMessages.
  const syncRequestIdRef = useRef(0);
  // The cursor for the next page. A ref rather than state: it is never read
  // during render, and re-rendering on every page would re-run the memoized
  // row renderer for no user-visible difference.
  const nextPageCursorRef = useRef<string | null>(null);
  // The cursor whose page just failed. A scroll callback is not an intent to
  // re-read it: on a weak connection that is a request loop running behind a
  // list the user is already reading. The footer's retry is the deliberate ask.
  const failedPageCursorRef = useRef<string | null>(null);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      setIsOffline(!state.isConnected);
    });
    return () => unsubscribe();
  }, []);

  const loadBotsFromApi = useStore((state) => state.loadBotsFromApi);

  /**
   * Fetch one window of the conversation list and merge it into the store.
   *
   * @param after - the server cursor to continue from, or nothing for the
   *                window the inbox starts at
   * @param ownership - which state this fetch is allowed to settle. Deeper
   *                    pages must not raise the list-wide loading flag or the
   *                    sync error; they own the footer and nothing else.
   */
  const fetchWindow = useCallback(
    async (
      after: string | null,
      ownership: 'window' | 'page',
    ): Promise<boolean> => {
      const requestId = ++syncRequestIdRef.current;
      const isLatestSync = () => requestId === syncRequestIdRef.current;
      const isDeeperPage = after !== null;

      if (ownership === 'window') {
        setSyncError('');
        setIsLoading(true);
      } else {
        setPaginationError(false);
        setLoadingMoreConversations(true);
      }

      try {
        const [page] = await Promise.all([
          fetchConversationsFromApi(isDeeperPage ? { before: after } : {}),
          loadBotsFromApi(),
        ]);
        // A response that resolves after a newer sync started is stale —
        // drop it entirely so last-writer-wins can't regress fresher rows.
        if (!isLatestSync()) return false;

        for (const conversation of page.items) {
          upsertConversation(conversation);
        }

        // A window-start fetch resets the window; a deeper fetch continues it.
        // The cursor advances only when the server both said there is more and
        // named the row to continue after — otherwise the next page would be
        // asked for by guessing.
        nextPageCursorRef.current = page.hasMore && page.nextCursor
          ? page.nextCursor
          : null;
        setHasMoreConversations(page.hasMore);
        // A window that landed answered: no page is in the failed state.
        failedPageCursorRef.current = null;
        return true;
      } catch (error) {
        if (isLatestSync()) {
          if (ownership === 'window') {
            setSyncError((error as Error).message || 'Unable to load conversations.');
          } else {
            // Keep the cursor: the footer's retry asks for the same page again.
            failedPageCursorRef.current = after;
            setPaginationError(true);
          }
        }
        return false;
      } finally {
        // Only the newest sync owns the loading flag and the loaded marker —
        // a stale completion must not settle them while a newer fetch is
        // still in flight.
        if (isLatestSync()) {
          if (ownership === 'window') {
            setIsLoading(false);
            markConversationsLoaded();
          } else {
            setLoadingMoreConversations(false);
          }
        }
      }
    },
    [upsertConversation, loadBotsFromApi, markConversationsLoaded],
  );

  // Public shape unchanged: the screen, the realtime subscription and the
  // error banner all call this as a fire-and-forget `() => Promise<void>`.
  const loadConversations = useCallback(async () => {
    await fetchWindow(null, 'window');
  }, [fetchWindow]);

  /**
   * Continue the window one page deeper.
   *
   * Two entry points, because the two asks are different. The list's
   * end-of-scroll handler asks passively and is refused while the page at that
   * cursor has already failed — otherwise a dropped connection becomes a request
   * loop behind a list the user is reading. The footer's retry asks deliberately
   * and re-reads the held cursor. Both decline when the server has not said more
   * exists, and while the list-wide fetch owns the request.
   */
  const requestMore = useCallback((explicitRetry: boolean) => {
    const cursor = nextPageCursorRef.current;
    if (!cursor || loadingMoreConversations) return;
    if (!explicitRetry && failedPageCursorRef.current === cursor) return;
    void fetchWindow(cursor, 'page');
  }, [fetchWindow, loadingMoreConversations]);

  const loadMoreConversations = useCallback(() => requestMore(false), [requestMore]);
  const retryConversationPage = useCallback(() => requestMore(true), [requestMore]);

  // Refetch on every focus — covers the initial mount and returns from
  // Chat/offers where conversations are created or mutated while
  // this screen stayed mounted. The skeleton only renders when the list
  // is empty (`isLoading && !visibleConversations.length`), so refocus
  // with existing rows refreshes silently.
  useFocusEffect(
    useCallback(() => {
      void loadConversations();
    }, [loadConversations])
  );

  // Readiness milestones: 'data-ready' when the initial conversation fetch
  // settles (isLoading flips false in loadConversations' finally — covering
  // both success and error), 'interaction-ready' with it since the list and
  // composer entry points are usable once the skeleton clears.
  useEffect(() => {
    if (!isLoading) {
      reportReady('data-ready');
      reportReady('interaction-ready');
    }
  }, [isLoading, reportReady]);

  const handleRefresh = useCallback(async () => {
    // Shares the sync epoch with loadConversations — a pull-to-refresh is
    // newer than any focus/realtime fetch still in flight, and vice versa.
    setRefreshing(true);
    // A refresh is the user asking for the top of the list, so the window
    // starts again from the top with it. Anything deeper the user already
    // read stays in the store; the window simply no longer claims it.
    nextPageCursorRef.current = null;
    failedPageCursorRef.current = null;
    setPaginationError(false);
    await refreshListings();
    const settled = await fetchWindow(null, 'window');
    if (!settled) {
      // fetchWindow owns the sync error for a failed window; the spinner still
      // has to stop, or the gesture never resolves.
      setRefreshing(false);
      return;
    }
    setRefreshing(false);
  }, [fetchWindow, refreshListings]);

  return {
    refreshing,
    isLoading,
    syncError,
    isOffline,
    loadConversations,
    handleRefresh,
    /** Whether the conversation list continues past what is on screen. The
     *  only signal the footer's "load more" treatment is allowed to read. */
    hasMoreConversations,
    loadingMoreConversations,
    /** A deeper page failed. The rows already on screen remain truthful while
     *  it is set; `retryConversationPage` re-reads that page. */
    paginationError,
    loadMoreConversations,
    retryConversationPage,
  };
}
