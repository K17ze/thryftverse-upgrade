/**
 * useNotificationRealtime — consumes the `notifications.user:{userId}`
 * realtime topic the backend publishes from queueUserNotification.
 *
 * On `notification.queued`:
 *   - claim the event id in the shared surfaced set, then present the
 *     in-app banner via presentPersistedEvent. The claim is shared with the
 *     push-received listener and the catch-up poll, so one event surfaces
 *     exactly once no matter which path delivers it first — and when the
 *     realtime connection is down, the push path is the fallback presenter
 *     (it claims the same set, so it never doubles this one).
 *   - bump the global unread badge (notificationCount) — only when the
 *     event was newly claimed, so a realtime event the catch-up poll or the
 *     push path already accounted for never double-counts
 *   - quiet-hours-deferred events (deferredUntil set) skip the banner but
 *     still bump the badge — the event is feed-visible immediately
 *
 * Presentation note: this used to call surfacePersistedEvent after having
 * already claimed the id — the second claim failed and the banner was
 * silently dropped, so realtime events bumped the badge without ever
 * presenting. presentPersistedEvent presents an already-claimed event.
 *
 * Mount once inside RealtimeProvider (see NotificationRealtimeBridge in
 * App.tsx). NotificationsScreen additionally re-syncs its feed on these
 * events via useNotificationFeed's own subscription.
 */
import { useEffect } from 'react';
import { useRealtimeSafe } from '../../platform/realtime';
import { useStore } from '../../store/useStore';
import {
  claimPersistedEventSurface,
  presentPersistedEvent,
} from '../../services/inAppNotificationsApi';

interface NotificationQueuedPayload {
  id?: string;
  title?: string;
  body?: string;
  eventType?: string;
  actorUserId?: string | null;
  imageUrl?: string | null;
  route?: { screen: string; params?: Record<string, unknown> } | null;
  /** ISO timestamp — set when quiet hours deferred the push. */
  deferredUntil?: string | null;
}

export function useNotificationRealtime(): void {
  const ctx = useRealtimeSafe();
  const client = ctx?.client;
  const userId = useStore((s) => s.currentUser?.id);
  const isAuthenticated = useStore((s) => s.isAuthenticated);
  const topic = userId ? `notifications.user:${userId}` : null;

  useEffect(() => {
    if (!client || !topic || !isAuthenticated) return;

    client.subscribe([topic]);
    const unsubscribe = client.on<NotificationQueuedPayload>(topic, (envelope) => {
      if (envelope.type !== 'notification.queued') return;
      const payload = envelope.payload;
      if (!payload?.id || !payload.title || !payload.eventType) return;

      const deferred = typeof payload.deferredUntil === 'string' && payload.deferredUntil.length > 0;
      const isNew = claimPersistedEventSurface(payload.id);
      if (!isNew) return;

      // Badge truth: bump exactly once per event. The claim above is the
      // shared gate — an event the catch-up poll or the push-received path
      // already accounted for never double-counts here, and vice versa.
      useStore.getState().setNotificationCount(
        useStore.getState().notificationCount + 1,
      );

      // Quiet-hours-deferred events are feed-visible now but must not
      // banner during the DND window — claim consumed, no toast.
      if (deferred) return;
      presentPersistedEvent({
        id: payload.id,
        eventType: payload.eventType,
        title: payload.title,
        body: payload.body ?? '',
        route: payload.route ?? null,
      });
    });

    return () => {
      unsubscribe();
      client.unsubscribe([topic]);
    };
  }, [client, topic, isAuthenticated]);
}
