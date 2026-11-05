'use client';

/**
 * useNotificationFeedActions — the /notifications row-action cluster the
 * page delegates to: mark-all (cursor write + live re-read), per-row open
 * (mark-read fan-out over aggregated unread member ids) and dismiss
 * (focus parking + member fan-out over aggregated ids). All three ride
 * the persisted notificationCursor overlay — the same store the header
 * badge reads — so a write here lands everywhere at once.
 */

import { useQueryClient } from '@tanstack/react-query';
import { DATA_MODE } from '@/lib/api/client';
import { focusAdjacentGroupControl } from '@/lib/a11y/focus';
import { useToast } from '@/components/ui/Toast';
import { useNotificationCursor } from '@/lib/store/notificationCursor';
import type { NotificationRowModel } from './viewModel';

export function useNotificationFeedActions() {
  const qc = useQueryClient();
  const { show } = useToast();
  const markRead = useNotificationCursor((s) => s.markRead);
  const markAllRead = useNotificationCursor((s) => s.markAllRead);
  const dismissNotification = useNotificationCursor((s) => s.dismissNotification);

  const handleMarkAll = () => {
    markAllRead();
    // Live mode re-reads the server flags so the cursor stays a mirror,
    // not the only truth. The feed re-fetches and the header badge
    // re-reads the count endpoint — unfetched unread rows can't hide
    // behind the local overlay.
    if (DATA_MODE === 'live') {
      void qc.invalidateQueries({ queryKey: ['notifications', 'unread-count'] });
      void qc.invalidateQueries({ queryKey: ['notification-feed'] });
    }
  };

  /** Mark-read — aggregated cards carry a synthetic `agg:` id, so the
   *  write fans out to the group's UNREAD member event ids (native
   *  unreadMemberIds): already-read members would 404 the live edge and
   *  churn the write set for nothing. A row with no resolved href is a
   *  dead end — mobile answers the same tap with its noDestination
   *  toast rather than silently swallowing the press. */
  const openRow = (n: NotificationRowModel) => {
    for (const id of n.aggregatedUnreadIds ?? [n.id]) markRead(id);
    if (!n.href) show('No linked destination for this notification yet.', 'info');
  };

  /** Dismiss unmounts the row while its button may hold focus — park
   *  focus on the adjacent row's primary control first (the swipe-left
   *  Clear's keyboard grammar), falling back to the page landmark when
   *  the dismissed row was the only one left. Aggregated cards fan the
   *  delete out to every member id (native memberIds). */
  const dismissRow = (n: NotificationRowModel) => {
    const parked = focusAdjacentGroupControl(
      document.activeElement,
      '[data-notification-row]',
      '[data-notification-open]',
    );
    if (!parked) {
      document.getElementById('main-content')?.focus({ preventScroll: true });
    }
    for (const id of n.aggregatedIds ?? [n.id]) dismissNotification(id);
  };

  return { handleMarkAll, openRow, dismissRow };
}
