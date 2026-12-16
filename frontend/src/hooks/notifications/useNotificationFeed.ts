import React from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Swipeable } from 'react-native-gesture-handler';
import { useRealtimeSafe } from '../../platform/realtime';
import { useStore } from '../../store/useStore';
import {
  listNotificationEvents,
  type ListNotificationEventsOptions,
  type NotificationEventType } from '../../services/notificationsApi';
import {
  NotificationCard,
  NotificationFilter,
  NotificationListItem,
  FILTER_EVENT_TYPES,
  mapEventToCard,
  aggregateNotifications,
  groupNotifications,
  flattenNotificationSections } from '../../components/notifications/notificationViewModels';

/**
 * Owns the notifications feed lifecycle: the initial/focus refetch, pull-to-
 * refresh, cursor pagination, the sync error surfaced by banners/empty states,
 * the active filter, the overflow filter sheet visibility, and the derived
 * view-models (filtered → aggregated → grouped → flattened) that FlashList
 * renders.
 *
 * The active filter is sent to the server (`eventType`/`unread` params) so
 * pagination works within the filter — loadMore carries it through. The
 * local `filteredNotifications` pass stays as an idempotent safety net: a
 * server that ignores the params returns an unfiltered page and the local
 * filter still applies; a filtered page passes through unchanged.
 *
 * Per-filter counts come from the server when the response provides them;
 * otherwise they are null and the filter UI renders no count badges rather
 * than counting only the loaded window.
 *
 * Also owns the Swipeable ref registry — refs are registered by row id as
 * FlashList recycles cells, and all open swipe actions are closed on unmount
 * to prevent gesture-handler leaks (RetryableMountingLayerException).
 */
export function useNotificationFeed() {
  const [notifications, setNotifications] = React.useState<NotificationCard[]>([]);
  const [isLoading, setIsLoading] = React.useState(false);
  const [isLoadingMore, setIsLoadingMore] = React.useState(false);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = React.useState(false);
  const [cursor, setCursor] = React.useState<string | null>(null);
  const [hasMore, setHasMore] = React.useState(false);
  // The cursor whose page already failed. Scrolling to the end of the feed is a
  // passive ask; on a weak connection it would re-issue the same broken page on
  // every pass. The footer's retry is the deliberate one.
  const failedCursorRef = React.useRef<string | null>(null);
  const [hasSyncError, setHasSyncError] = React.useState(false);
  const [activeFilter, setActiveFilter] = React.useState<NotificationFilter>('all');
  const [overflowVisible, setOverflowVisible] = React.useState(false);
  const [serverFilterCounts, setServerFilterCounts] = React.useState<Record<NotificationFilter, number> | null>(null);
  const swipeableRefs = React.useRef<Record<string, Swipeable | null>>({});
  // Only the newest first-page request may replace the feed. Pagination is
  // tied to that same generation so an old cursor cannot append to a refresh.
  const requestGeneration = React.useRef(0);
  const currentUserId = useStore((state) => state.currentUser?.id ?? null);
  const currentFilter = React.useRef(activeFilter);
  if (currentFilter.current !== activeFilter) {
    currentFilter.current = activeFilter;
    requestGeneration.current += 1;
  }
  // The feed's filterCounts include the server-authoritative unread total —
  // publish it to the global badge store on every sync so the tab badge
  // can't drift from the feed's own truth.
  const setNotificationCount = useStore((state) => state.setNotificationCount);

  // Clean up stale Swipeable refs on unmount. When FlashList recycles items,
  // the Swipeable component's ref callback fires with null, but the ref map
  // can retain stale entries. Clearing on unmount prevents gesture handler
  // leaks that contribute to the RetryableMountingLayerException crash.
  React.useEffect(() => {
    return () => {
      requestGeneration.current += 1;
      // Close any open swipe actions before the screen unmounts.
      for (const id of Object.keys(swipeableRefs.current)) {
        swipeableRefs.current[id]?.close();
      }
      swipeableRefs.current = {};
    };
  }, []);

  // Loaded-page unread count. The server-wide truth lives in
  // serverFilterCounts.unread — `unreadCount` prefers it so the header
  // badge/mark-all button reflect unread rows beyond page one; a server
  // that supplies no counts falls back to the loaded window.
  const loadedUnreadCount = React.useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);
  const unreadCount = serverFilterCounts?.unread ?? loadedUnreadCount;

  /** Translate the UI filter into list query params. */
  const filterOptionsFor = React.useCallback(
    (filter: NotificationFilter): Pick<ListNotificationEventsOptions, 'eventTypes' | 'unread'> => {
      if (filter === 'all') return {};
      if (filter === 'unread') return { unread: true };
      return { eventTypes: FILTER_EVENT_TYPES[filter] };
    },
    []
  );

  const syncNotifications = React.useCallback(
    async (options?: { silent?: boolean }) => {
      const generation = ++requestGeneration.current;
      setIsLoadingMore(false);
      setIsRefreshing(false);
      if (!options?.silent) {
        setIsLoading(true);
      } else {
        setIsLoading(false);
      }

      try {
        const { items, nextCursor, filterCounts } = await listNotificationEvents({
          limit: 30,
          ...filterOptionsFor(activeFilter),
        });
        if (generation !== requestGeneration.current) return;
        setNotifications(items.map(mapEventToCard));
        setCursor(nextCursor);
        setHasMore(!!nextCursor);
        setHasSyncError(false);
        setLoadMoreFailed(false);
        failedCursorRef.current = null;
        if (filterCounts) {
          const counts = filterCounts as Record<NotificationFilter, number>;
          setServerFilterCounts(counts);
          if (typeof counts.unread === 'number') {
            setNotificationCount(counts.unread);
          }
        }
      } catch {
        if (generation === requestGeneration.current) setHasSyncError(true);
      } finally {
        if (generation === requestGeneration.current && !options?.silent) {
          setIsLoading(false);
        }
      }
    },
    [activeFilter, filterOptionsFor, setNotificationCount]
  );

  const requestMorePage = React.useCallback(
    async (explicitRetry: boolean) => {
      if (!hasMore || isLoadingMore || !cursor) return;
      if (!explicitRetry && failedCursorRef.current === cursor) return;
      const generation = requestGeneration.current;
      setIsLoadingMore(true);
      setLoadMoreFailed(false);
      try {
        const { items, nextCursor } = await listNotificationEvents({
          limit: 30,
          cursor,
          ...filterOptionsFor(activeFilter),
        });
        if (generation !== requestGeneration.current) return;
        setNotifications((prev) => {
          const existingIds = new Set(prev.map((n) => n.id));
          const newItems = items.map(mapEventToCard).filter((n) => !existingIds.has(n.id));
          return [...prev, ...newItems];
        });
        setCursor(nextCursor);
        setHasMore(!!nextCursor);
        failedCursorRef.current = null;
      } catch {
        // Surface a retryable footer instead of silently failing — otherwise
        // the user has no signal that more items exist but failed to load.
        if (generation === requestGeneration.current) {
          failedCursorRef.current = cursor;
          setLoadMoreFailed(true);
        }
      } finally {
        if (generation === requestGeneration.current) setIsLoadingMore(false);
      }
    },
    [cursor, hasMore, isLoadingMore, activeFilter, filterOptionsFor]
  );

  const loadMore = React.useCallback(
    () => requestMorePage(false),
    [requestMorePage]
  );

  /** The footer's deliberate retry of the page that failed. */
  const retryPage = React.useCallback(
    () => requestMorePage(true),
    [requestMorePage]
  );

  // Stable ref so the focus effect doesn't re-subscribe (and double-fetch)
  // every time the filter changes the sync callback's identity.
  const syncRef = React.useRef(syncNotifications);
  syncRef.current = syncNotifications;

  // Notifications belong to one signed-in account. Clear cached rows and
  // invalidate in-flight requests synchronously on identity changes so an
  // old account's slower response cannot repopulate the newly signed-in
  // user's feed. A new account gets a silent first-page fetch immediately.
  const previousUserId = React.useRef(currentUserId);
  React.useLayoutEffect(() => {
    if (previousUserId.current === currentUserId) return;
    previousUserId.current = currentUserId;
    requestGeneration.current += 1;
    setNotifications([]);
    setServerFilterCounts(null);
    setCursor(null);
    setHasMore(false);
    setHasSyncError(false);
    setLoadMoreFailed(false);
    setIsLoading(false);
    setIsLoadingMore(false);
    setIsRefreshing(false);
    setNotificationCount(0);
    if (currentUserId) void syncRef.current({ silent: true });
  }, [currentUserId, setNotificationCount]);

  useFocusEffect(
    React.useCallback(() => {
      void syncRef.current();
    }, [])
  );

  // The catch-up poll suppresses banners while this screen is focused — a
  // banner over the focused feed is noise — on the premise that the feed is
  // the surface for those events. That premise needs the feed to resync when
  // the app returns to the foreground: navigation focus does not fire on an
  // app-state change, and realtime replay may be unavailable (gap too large
  // to replay). Silent resync on 'active' — the same convention
  // useUnreadNotificationCount uses for the badge.
  React.useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void syncRef.current({ silent: true });
    });
    return () => subscription.remove();
  }, []);

  // Realtime: a `notification.queued` event on the user's topic means the
  // feed is stale — silently resync so the new row and its filter-count
  // deltas appear without a pull-to-refresh. Debounced: a burst of queued
  // events (batch sends) collapses into one fetch.
  const rtCtx = useRealtimeSafe();
  const rtClient = rtCtx?.client;
  const rtUserId = useStore((s) => s.currentUser?.id);
  React.useEffect(() => {
    if (!rtClient || !rtUserId) return;
    const topic = `notifications.user:${rtUserId}`;
    rtClient.subscribe([topic]);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = rtClient.on(topic, (envelope) => {
      if (envelope.type !== 'notification.queued') return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void syncRef.current({ silent: true }), 400);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
      rtClient.unsubscribe([topic]);
    };
  }, [rtClient, rtUserId]);

  // Refetch when the filter changes — the server (or the local fallback
  // filter pass) narrows the result set, and pagination must restart from
  // a fresh cursor within that filter. Silent so the current list stays
  // on screen while the filtered page loads.
  const didMountRef = React.useRef(false);
  React.useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    void syncNotifications({ silent: true });
  }, [activeFilter, syncNotifications]);

  const handleRefresh = React.useCallback(async () => {
    // Pull haptic owned by AppRefreshControl — fires once per gesture.
    const generation = ++requestGeneration.current;
    setIsLoadingMore(false);
    setIsLoading(false);
    setIsRefreshing(true);
    try {
      const { items, nextCursor, filterCounts } = await listNotificationEvents({
        limit: 30,
        ...filterOptionsFor(activeFilter),
      });
      if (generation !== requestGeneration.current) return;
      setNotifications(items.map(mapEventToCard));
      setCursor(nextCursor);
      setHasMore(!!nextCursor);
      setHasSyncError(false);
      setLoadMoreFailed(false);
      if (filterCounts) {
        const counts = filterCounts as Record<NotificationFilter, number>;
        setServerFilterCounts(counts);
        if (typeof counts.unread === 'number') {
          setNotificationCount(counts.unread);
        }
      }
    } catch {
      if (generation === requestGeneration.current) setHasSyncError(true);
    } finally {
      if (generation === requestGeneration.current) setIsRefreshing(false);
    }
  }, [activeFilter, filterOptionsFor, setNotificationCount]);

  // Idempotent fallback: when the server already applied the filter this
  // pass is a no-op; when it ignored the params it still narrows the window.
  // Membership is by eventType (the same list sent to the server), NOT by
  // card type — 'messages'/'social'/'system' buckets have no card-type
  // counterpart, and 'resolution' cards sit inside the order bucket.
  const filteredNotifications = React.useMemo(() => {
    if (activeFilter === 'all') return notifications;
    if (activeFilter === 'unread') return notifications.filter((n) => !n.read);
    const bucketTypes: readonly NotificationEventType[] = FILTER_EVENT_TYPES[activeFilter];
    return notifications.filter((n) => bucketTypes.includes(n.eventType));
  }, [notifications, activeFilter]);

  const sections = React.useMemo(
    () => groupNotifications(aggregateNotifications(filteredNotifications)),
    [filteredNotifications]
  );

  // Flatten sections into a single array so FlashList can recycle cells.
  // Each section becomes a header item followed by its data items.
  const flattenedData = React.useMemo<NotificationListItem[]>(
    () => flattenNotificationSections(sections),
    [sections]
  );

  // Mark-all-read stays reachable while ANY unread exist — loaded or not.
  const hasUnread = React.useMemo(
    () => loadedUnreadCount > 0 || (serverFilterCounts?.unread ?? 0) > 0,
    [loadedUnreadCount, serverFilterCounts]
  );

  const registerSwipeableRef = React.useCallback(
    (id: string, ref: Swipeable | null) => {
      swipeableRefs.current[id] = ref;
    },
    []
  );

  return {
    notifications,
    setNotifications,
    isLoading,
    isLoadingMore,
    loadMoreFailed,
    hasSyncError,
    isRefreshing,
    activeFilter,
    setActiveFilter,
    overflowVisible,
    setOverflowVisible,
    swipeableRefs,
    registerSwipeableRef,
    unreadCount,
    hasUnread,
    // null when the server didn't supply counts — the filter UI shows no
    // badges rather than counting only the loaded window.
    filterCounts: serverFilterCounts,
    flattenedData,
    syncNotifications,
    loadMore,
    /** Deliberate retry of the page that failed, from the feed's footer. */
    retryPage,
    handleRefresh,
  };
}
