import React from 'react';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { useToast } from '../../context/ToastContext';
import { useStore } from '../../store/useStore';
import {
  markNotificationRead,
  markAllNotificationsRead,
  deleteNotificationEvent,
  type NotificationRoute,
  type NotificationRouteAction } from '../../services/notificationsApi';
import { respondDispatchExtension } from '../../services/commerceApi';
import { ApiRequestError } from '../../lib/apiClient';
import { resolveNotificationRoute } from '../../utils/notificationRouting';
import { namespaceT } from '../../i18n/i18n';
import { haptics } from '../../utils/haptics';
import type { NotificationCard } from '../../components/notifications/notificationViewModels';

/**
 * The backend returns 404 NOTIFICATION_NOT_FOUND for events that are already
 * read or deleted — for a mark-read fan-out that is a success outcome, not a
 * failure. Tolerating it prevents a stale member from rolling back the whole
 * aggregated card.
 */
function isNotificationNotFound(error: unknown): boolean {
  if (!(error instanceof ApiRequestError)) return false;
  if (error.status === 404) return true;
  const details = error.details;
  return (
    typeof details === 'object' &&
    details !== null &&
    (details as { code?: unknown }).code === 'NOTIFICATION_NOT_FOUND'
  );
}

async function markEventReadTolerant(eventId: string): Promise<void> {
  try {
    await markNotificationRead(eventId);
  } catch (error) {
    if (isNotificationNotFound(error)) return;
    throw error;
  }
}

// Wait for every member before reconciling: Promise.all rejects early while
// other writes may still succeed after the ensuing feed refresh.
async function settleMemberWrites(writes: Promise<void>[]): Promise<void> {
  const results = await Promise.allSettled(writes);
  if (results.some((result) => result.status === 'rejected')) {
    throw new Error('One or more notification updates failed');
  }
}

type NavT = NativeStackNavigationProp<RootStackParamList>;

export interface UseNotificationActionsParams {
  notifications: NotificationCard[];
  setNotifications: React.Dispatch<React.SetStateAction<NotificationCard[]>>;
  hasUnread: boolean;
  /**
   * Fired after a mutation succeeds server-side — the owner silently
   * re-syncs the feed so filtered lists and server filter-counts converge
   * back to truth (e.g. a row marked read inside the 'unread' filter is
   * actually removed, and the unread tab badge recomputes).
   */
  onMutated?: () => void;
}

/**
 * Owns the notification mutation actions: swipe-to-mark-read, swipe-to-dismiss,
 * mark-all-read, and open (mark read + route resolution + navigation).
 * Each action updates local state optimistically and rolls back on failure,
 * mirroring the store's badge count so the tab badge stays in sync (§37.6).
 */
export function useNotificationActions({
  notifications,
  setNotifications,
  hasUnread,
  onMutated,
}: UseNotificationActionsParams) {
  const navigation = useNavigation<NavT>();
  const { show } = useToast();
  const t = namespaceT('notifications');
  // Tab/app badge propagation (§37.6): mark-as-read must update the global
  // unread count immediately, not wait for the next app-state poll.
  const setNotificationCount = useStore((state) => state.setNotificationCount);
  const userId = useStore((state) => state.currentUser?.id ?? null);
  const identity = React.useRef({ userId, generation: 0, mounted: true });
  const bulkReadInFlight = React.useRef<number | null>(null);
  const [bulkReadGeneration, setBulkReadGeneration] = React.useState<number | null>(null);
  if (identity.current.userId !== userId) {
    identity.current = { userId, generation: identity.current.generation + 1, mounted: true };
  }
  React.useEffect(() => {
    identity.current.mounted = true;
    return () => { identity.current.mounted = false; };
  }, []);
  const isCurrent = (generation: number, owner: string | null) =>
    identity.current.mounted && identity.current.generation === generation &&
    (useStore.getState().currentUser?.id ?? null) === owner;

  // Aggregated cards carry a synthetic `agg:` render id — mutations must fan
  // out to the real member event ids or they silently no-op server-side.
  const memberIds = (notification: NotificationCard): string[] =>
    notification.aggregatedIds ?? [notification.id];

  // Mark-read fans out to UNREAD members only. Already-read members 404
  // server-side; even with the tolerant wrapper, targeting only unread
  // members keeps the write set honest.
  const unreadMemberIds = (notification: NotificationCard): string[] =>
    notification.aggregatedUnreadIds ??
    (notification.aggregatedIds ? notification.aggregatedIds : [notification.id]);

  const handleSwipeMarkRead = React.useCallback(
    async (notification: NotificationCard) => {
      if (notification.read) return;
      const { generation, userId: owner } = identity.current;
      const previousRead = notification.read;
      const unreadDelta = notification.aggregatedUnreadCount ?? 1;
      const ids = new Set(unreadMemberIds(notification));
      setNotifications((prev) =>
        prev.map((item) => (ids.has(item.id) ? { ...item, read: true } : item))
      );
      try {
        await settleMemberWrites(unreadMemberIds(notification).map(markEventReadTolerant));
        if (!isCurrent(generation, owner)) return;
        setNotificationCount(Math.max(0, useStore.getState().notificationCount - unreadDelta));
        show(t('toasts.markedRead'), 'success');
        onMutated?.();
      } catch {
        if (!isCurrent(generation, owner)) return;
        setNotifications((prev) =>
          prev.map((item) => (ids.has(item.id) ? { ...item, read: previousRead } : item))
        );
        // Some members may have succeeded before another request failed.
        onMutated?.();
        show(t('toasts.markReadFailed'), 'error');
      }
    },
    [show, setNotifications, setNotificationCount, onMutated]
  );

  const handleSwipeDismiss = React.useCallback(
    (notification: NotificationCard) => {
      const { generation, userId: owner } = identity.current;
      const previousNotifications = notifications;
      // Dismissing an unread card removes it from the feed — mirror the
      // badge decrement optimistically and restore it if the delete fails.
      const unreadDelta = notification.read
        ? 0
        : (notification.aggregatedUnreadCount ?? 1);
      const ids = new Set(memberIds(notification));
      setNotifications((previous) => previous.filter((item) => !ids.has(item.id)));
      if (unreadDelta > 0) {
        setNotificationCount(Math.max(0, useStore.getState().notificationCount - unreadDelta));
      }
      haptics.tap();
      void settleMemberWrites(memberIds(notification).map(deleteNotificationEvent)).then(() => {
        if (!isCurrent(generation, owner)) return;
        onMutated?.();
      }).catch(() => {
        if (!isCurrent(generation, owner)) return;
        setNotifications((current) => {
          const restored = [...current];
          for (const [index, item] of previousNotifications.entries()) {
            if (ids.has(item.id) && !restored.some((existing) => existing.id === item.id)) {
              restored.splice(Math.min(index, restored.length), 0, item);
            }
          }
          return restored;
        });
        if (unreadDelta > 0) {
          setNotificationCount(useStore.getState().notificationCount + unreadDelta);
        }
        onMutated?.();
        show(t('toasts.deleteFailed'), 'error');
      });
    },
    [notifications, show, setNotifications, setNotificationCount, onMutated]
  );

  const handleMarkAllAsRead = React.useCallback(async () => {
    const { generation, userId: owner } = identity.current;
    if (bulkReadInFlight.current === generation) return;
    if (!hasUnread) {
      show(t('toasts.allCaughtUp'), 'info');
      return;
    }

    bulkReadInFlight.current = generation;
    setBulkReadGeneration(generation);
    haptics.tap();
    const previousNotifications = notifications;
    setNotifications((previous) => previous.map((item) => ({ ...item, read: true })));
    try {
      await markAllNotificationsRead();
      if (!isCurrent(generation, owner)) return;
      setNotificationCount(0);
      haptics.success();
      show(t('toasts.markedAllRead'), 'success');
      onMutated?.();
    } catch {
      if (!isCurrent(generation, owner)) return;
      const previouslyUnread = new Set(previousNotifications.filter((item) => !item.read).map((item) => item.id));
      setNotifications((current) => current.map((item) =>
        previouslyUnread.has(item.id) ? { ...item, read: false } : item
      ));
      onMutated?.();
      show(t('toasts.markAllFailed'), 'error');
    } finally {
      if (bulkReadInFlight.current === generation) {
        bulkReadInFlight.current = null;
        if (isCurrent(generation, owner)) setBulkReadGeneration(null);
      }
    }
  }, [hasUnread, notifications, show, setNotifications, setNotificationCount, onMutated]);

  /**
   * Navigate to a route-contract target. `resolveNotificationRoute`
   * validates the screen name and required params — an action route that
   * fails validation falls back to the notification's primary route rather
   * than navigating somewhere broken.
   */
  const navigateToRoute = React.useCallback(
    (route: NotificationRoute | null | undefined, payload: Record<string, unknown> | null | undefined): boolean => {
      const resolved = resolveNotificationRoute(route, payload);
      if (!resolved) return false;
      const navigateTo = navigation.navigate as (
        screen: string,
        params?: Record<string, unknown>
      ) => void;
      navigateTo(resolved.screen, 'params' in resolved ? resolved.params : undefined);
      return true;
    },
    [navigation]
  );

  /** Optimistic mark-read shared by open and inline-action paths. */
  const markReadOptimistic = React.useCallback(
    (notification: NotificationCard) => {
      if (notification.read) return;
      const { generation, userId: owner } = identity.current;
      const previousRead = notification.read;
      const unreadDelta = notification.aggregatedUnreadCount ?? 1;
      const ids = new Set(unreadMemberIds(notification));
      setNotifications((previous) =>
        previous.map((item) => (ids.has(item.id) ? { ...item, read: true } : item))
      );
      void settleMemberWrites(unreadMemberIds(notification).map(markEventReadTolerant)).then(() => {
        if (!isCurrent(generation, owner)) return;
        setNotificationCount(Math.max(0, useStore.getState().notificationCount - unreadDelta));
        onMutated?.();
      }).catch(() => {
        if (!isCurrent(generation, owner)) return;
        setNotifications((previous) =>
          previous.map((item) => (ids.has(item.id) ? { ...item, read: previousRead } : item))
        );
        onMutated?.();
      });
    },
    [setNotifications, setNotificationCount, onMutated]
  );

  const handleOpenNotification = React.useCallback(
    (notification: NotificationCard) => {
      markReadOptimistic(notification);

      if (navigateToRoute(notification.route, notification.payload)) {
        return;
      }

      // Actor-driven social events (new_follower, follows) may carry no
      // object route — the actor's profile is the honest destination, not
      // a dead-end toast. Restricted to the social role so system events
      // without a route still report "no destination" truthfully.
      if (notification.v2Event.semanticRole === 'social' && notification.actorUserId) {
        navigation.navigate('UserProfile', { userId: notification.actorUserId });
        return;
      }

      show(t('toasts.noDestination'), 'info');
    },
    [navigation, show, markReadOptimistic, navigateToRoute]
  );

  /**
   * Execute a route-contract inline action (RN-report G2). Only verbs the
   * contract declares are honoured:
   *
   * - `dispatch_extension_respond` → POST
   *   /orders/:id/dispatch-extension/respond — the same endpoint the
   *   OrderDetail extension card calls. Success toasts the outcome and
   *   re-syncs; failure toasts and leaves the row untouched (the event
   *   itself was already marked read optimistically).
   * - `navigate` (or a server 'open' action) → deep link through
   *   resolveNotificationRoute, falling back to the primary route.
   *
   * The notification is marked read on ANY action press — taking the verb
   * is engagement with the event.
   */
  const handleNotificationAction = React.useCallback(
    (notification: NotificationCard, action: NotificationRouteAction) => {
      markReadOptimistic(notification);

      if (
        action.kind === 'dispatch_extension_respond' &&
        action.orderId &&
        typeof action.accept === 'boolean'
      ) {
        haptics.tap();
        const { generation, userId: owner } = identity.current;
        void respondDispatchExtension(action.orderId, action.accept, action.extensionId)
          .then(() => {
            if (!isCurrent(generation, owner)) return;
            show(
              t(action.accept ? 'toasts.extensionAccepted' : 'toasts.extensionDeclined'),
              'success',
            );
            onMutated?.();
          })
          .catch(() => {
            if (!isCurrent(generation, owner)) return;
            show(t('toasts.actionFailed'), 'error');
          });
        return;
      }

      // Navigation verbs — explicit action route first (e.g. the bid sheet),
      // then the notification's primary route.
      if (action.route && navigateToRoute(action.route, notification.payload)) {
        return;
      }
      if (navigateToRoute(notification.route, notification.payload)) {
        return;
      }
      show(t('toasts.noDestination'), 'info');
    },
    [markReadOptimistic, navigateToRoute, show, onMutated]
  );

  return {
    isMarkingAllRead: bulkReadGeneration === identity.current.generation,
    handleSwipeMarkRead,
    handleSwipeDismiss,
    handleMarkAllAsRead,
    handleOpenNotification,
    handleNotificationAction,
  };
}
