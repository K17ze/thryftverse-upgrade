import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import NetInfo from '@react-native-community/netinfo';
import { useBackendData } from '../../context/BackendDataContext';
import { useStore } from '../../store/useStore';
import { fetchConversationsFromApi } from '../../services/chatApi';
import { useVisuallyComplete } from '../../performance/visuallyComplete';

/**
 * Owns the inbox data lifecycle: the initial/focus refetch, pull-to-refresh,
 * connectivity state, the sync error surfaced by banners/empty states, and
 * the visually-complete readiness milestones.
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
  // Request-ordering guard: focus refetches, pull-to-refresh and realtime
  // inbox signals (useInboxRealtime → loadConversations) can overlap.
  // Only the newest fetch may write rows/error/loading state, so a slower,
  // staler response can't regress lastMessage/unreadCount on conversation
  // rows. Mirrors the syncRequestIdRef idiom in useConversationMessages.
  const syncRequestIdRef = useRef(0);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      setIsOffline(!state.isConnected);
    });
    return () => unsubscribe();
  }, []);

  const loadBotsFromApi = useStore((state) => state.loadBotsFromApi);
  const loadConversations = useCallback(async () => {
    const requestId = ++syncRequestIdRef.current;
    const isLatestSync = () => requestId === syncRequestIdRef.current;
    setSyncError('');
    setIsLoading(true);
    try {
      const [remoteConversations] = await Promise.all([
        fetchConversationsFromApi(),
        loadBotsFromApi(),
      ]);
      // A response that resolves after a newer sync started is stale —
      // drop it entirely so last-writer-wins can't regress fresher rows.
      if (!isLatestSync()) return;
      for (const conversation of remoteConversations) {
        upsertConversation(conversation);
      }
    } catch (error) {
      if (isLatestSync()) {
        setSyncError((error as Error).message || 'Unable to load conversations.');
      }
    } finally {
      // Only the newest sync owns the loading flag and the loaded marker —
      // a stale completion must not settle them while a newer fetch is
      // still in flight.
      if (isLatestSync()) {
        setIsLoading(false);
        markConversationsLoaded();
      }
    }
  }, [upsertConversation, loadBotsFromApi, markConversationsLoaded]);

  // Refetch on every focus — covers the initial mount and returns from
  // Chat/offers/orders where conversations are created or mutated while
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

  const handleRefresh = async () => {
    // Shares the sync epoch with loadConversations — a pull-to-refresh is
    // newer than any focus/realtime fetch still in flight, and vice versa.
    const requestId = ++syncRequestIdRef.current;
    const isLatestSync = () => requestId === syncRequestIdRef.current;
    // Pull haptic owned by AppRefreshControl — fires once per gesture.
    setRefreshing(true);
    setSyncError('');
    await refreshListings();
    try {
      const [remoteConversations] = await Promise.all([
        fetchConversationsFromApi(),
        loadBotsFromApi(),
      ]);
      if (isLatestSync()) {
        for (const conversation of remoteConversations) {
          upsertConversation(conversation);
        }
      }
    } catch (error) {
      if (isLatestSync()) {
        setSyncError((error as Error).message || 'Unable to refresh conversations.');
      }
    }
    setRefreshing(false);
  };

  return {
    refreshing,
    isLoading,
    syncError,
    isOffline,
    loadConversations,
    handleRefresh,
  };
}
