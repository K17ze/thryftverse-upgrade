import type { NotificationEntry } from '@/lib/contracts/domain';
import type { NotificationRowModel } from './notificationTypes';

/** Adapt a NotificationEntry (already in row shape). The service may
 *  attach actionability meta (NotificationEntryWithAction) — read it
 *  through the declared optional fields, never fabricate it. */
export function fromNotificationEntry(n: NotificationEntry): NotificationRowModel {
  const actioned = n as NotificationEntry & {
    requiresAction?: boolean;
    actionLabel?: string;
  };
  return {
    id: n.id,
    kind: n.kind,
    text: n.text,
    time: n.time,
    image: n.image,
    isActor: n.isActor === true,
    href: n.href,
    unread: n.unread === true,
    // Wire actorUserId — never a fixture lookup; absent means the event
    // carried no actor and the Follow back stays hidden.
    actorId: n.kind === 'follow' ? n.actorUserId : undefined,
    requiresAction: actioned.requiresAction === true,
    actionLabel: actioned.actionLabel,
    aggregatedIds: n.aggregatedIds,
    aggregatedUnreadIds: n.aggregatedUnreadIds,
    aggregatedCount: n.aggregatedCount,
    createdAt: n.createdAt,
  };
}
