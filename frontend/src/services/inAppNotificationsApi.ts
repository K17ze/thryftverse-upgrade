/**
 * In-App Notification Service — Thryftverse
 *
 * A global, in-memory notification queue that powers transient in-app
 * banners/toasts. This is the presentation layer for real-time notification UX:
 * priority-based ordering, max 3 concurrent banners, and type-aware auto-dismiss.
 *
 * Single-surfacing: every path that presents a persisted event — the
 * push-received listener, the realtime bridge, and the background→foreground
 * catch-up poll — claims the event id in one shared set
 * (claimPersistedEventSurface) before presenting. The first path to claim
 * presents; the others no-op, so an event banners once and bumps the badge
 * once however it is delivered. The in-app banner is the foreground
 * presenter (the OS alert chrome is suppressed there — see App.tsx), and
 * nothing presents over the focused Notifications feed.
 *
 * In production, persisted notifications (order updates, safety outcomes, etc.)
 * are fetched from the backend via notificationsApi and surfaced as banners
 * through `surfacePersistedNotifications` — batched: a backlog beyond two
 * events becomes one summary banner, not a slideshow. In dev mode,
 * notifications created locally via `showNotification` are labelled
 * isDemo: true (per AGENTS.md §11).
 */

import { makeStableId } from '../utils/createStableId';
import { useStore } from '../store/useStore';
import { listNotificationEvents, markNotificationRead } from './notificationsApi';
import { namespaceT } from '../i18n/i18n';
import { getAppNavigationRef } from '../platform/monitoring/appNavigation';

// ---------------------------------------------------------------------------
// Demo mode flag
// ---------------------------------------------------------------------------

/** When true, locally-created notifications are labelled isDemo (dev only). */
export const NOTIFICATION_DEMO_MODE = __DEV__;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type NotificationType =
  | 'success'
  | 'warning'
  | 'error'
  | 'info'
  | 'offer'
  | 'message'
  | 'listing'
  | 'order';

/** Priority controls ordering — higher priority banners show first. */
export type NotificationPriority = 'low' | 'normal' | 'high';

export interface InAppNotification {
  id: string;
  type: NotificationType;
  title: string;
  body?: string;
  /** Optional action button label (e.g. "View", "Reply"). */
  actionLabel?: string;
  /** Optional navigation target or deep-link string for the action button. */
  actionTarget?: string;
  /** Auto-dismiss duration in milliseconds. 0 = sticky (no auto-dismiss). */
  duration: number;
  priority: NotificationPriority;
  createdAt: number;
  /** True when the notification is mock/illustrative (demo mode). */
  isDemo: boolean;
  /**
   * Backend `notification_events.id` when this banner mirrors a persisted
   * event. The persisted event is marked read only when the user engages
   * with the banner (manual dismiss or action tap) — NOT when it auto-
   * dismisses unseen and NOT when it was merely fetched. Surfacing ≠
   * reading; auto-expiry ≠ engagement (RN-report G8).
   */
  persistedEventId?: string;
}

export interface NotificationQueue {
  active: InAppNotification[];
  pending: InAppNotification[];
}

/** Input for showNotification — id/createdAt/isDemo are derived. */
export type ShowNotificationInput = Omit<
  InAppNotification,
  'id' | 'createdAt' | 'isDemo' | 'duration'
> & { duration?: number };

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Maximum concurrent visible banners. */
const MAX_ACTIVE = 3;

/**
 * Catch-up batching threshold. A background→foreground catch-up of at most
 * this many fresh events surfaces each one as its own banner — per-event
 * routes and per-event read-state, the richest presentation. Beyond it the
 * backlog collapses into ONE summary banner ("N new notifications") that
 * opens the feed, where every event stays individually actionable.
 *
 * Chosen at 2 because two 4–6s banners still read as "your notifications";
 * three or more sequential banners are where the slideshow defect begins —
 * the measured case was a 60-event backlog playing for minutes.
 */
const CATCH_UP_INDIVIDUAL_LIMIT = 2;

const PRIORITY_RANK: Record<NotificationPriority, number> = {
  low: 0,
  normal: 1,
  high: 2,
};

/** Default auto-dismiss durations (ms) per type. 0 = sticky. */
const DEFAULT_DURATION_BY_TYPE: Record<NotificationType, number> = {
  success: 4000,
  info: 4000,
  warning: 6000,
  error: 0, // sticky — requires explicit dismiss
  offer: 6000,
  message: 5000,
  listing: 5000,
  order: 5000,
};

const DEFAULT_PRIORITY_BY_TYPE: Record<NotificationType, NotificationPriority> = {
  success: 'normal',
  info: 'low',
  warning: 'high',
  error: 'high',
  offer: 'high',
  message: 'normal',
  listing: 'normal',
  order: 'high',
};

// ---------------------------------------------------------------------------
// Internal state
// ---------------------------------------------------------------------------

let queue: NotificationQueue = { active: [], pending: [] };
const subscribers = new Set<(notifications: InAppNotification[]) => void>();
const dismissTimers = new Map<string, ReturnType<typeof setTimeout>>();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function generateId(): string {
  return makeStableId('ian');
}

function resolveDuration(type: NotificationType, duration?: number): number {
  if (typeof duration === 'number') return duration;
  return DEFAULT_DURATION_BY_TYPE[type] ?? 4000;
}

function resolvePriority(
  type: NotificationType,
  priority?: NotificationPriority,
): NotificationPriority {
  return priority ?? DEFAULT_PRIORITY_BY_TYPE[type] ?? 'normal';
}

function sortByPriority(notifications: InAppNotification[]): InAppNotification[] {
  // Stable sort by priority rank (descending), then by createdAt (ascending).
  return [...notifications].sort((a, b) => {
    const rankDelta = PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
    if (rankDelta !== 0) return rankDelta;
    return a.createdAt - b.createdAt;
  });
}

function emit(): void {
  const snapshot = getActiveNotifications();
  subscribers.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {
      // Subscriber errors must never break the queue.
    }
  });
}

function scheduleAutoDismiss(notification: InAppNotification): void {
  if (notification.duration <= 0) return; // sticky
  const existing = dismissTimers.get(notification.id);
  if (existing) clearTimeout(existing);
  dismissTimers.set(
    notification.id,
    setTimeout(() => {
      // Auto-expiry is not engagement — the banner timed out whether or not
      // the user saw it, so the persisted event must stay unread (G8).
      dismissNotification(notification.id, { autoExpired: true });
    }, notification.duration),
  );
}

function promotePending(): void {
  while (queue.active.length < MAX_ACTIVE && queue.pending.length > 0) {
    const next = queue.pending.shift()!;
    queue.active = [...queue.active, next];
    scheduleAutoDismiss(next);
  }
  // Keep active sorted by priority for stable stacking.
  queue.active = sortByPriority(queue.active);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Show a notification. Returns the generated id.
 * High-priority notifications are promoted ahead of lower-priority pending ones.
 */
export function showNotification(input: ShowNotificationInput): string {
  const id = generateId();
  const notification: InAppNotification = {
    id,
    type: input.type,
    title: input.title,
    body: input.body,
    actionLabel: input.actionLabel,
    actionTarget: input.actionTarget,
    duration: resolveDuration(input.type, input.duration),
    priority: resolvePriority(input.type, input.priority),
    createdAt: Date.now(),
    isDemo: NOTIFICATION_DEMO_MODE,
    persistedEventId: input.persistedEventId,
  };

  if (queue.active.length < MAX_ACTIVE) {
    queue.active = sortByPriority([...queue.active, notification]);
    scheduleAutoDismiss(notification);
  } else {
    // Insert into pending by priority so high-priority items surface first.
    queue.pending = sortByPriority([...queue.pending, notification]);
  }

  emit();
  return id;
}

/**
 * Dismiss a single notification by id (removes from active + pending).
 *
 * Read-state contract (RN-report G8): a persisted event is marked read only
 * on user engagement — manual dismiss (X / swipe-up) or action tap. The
 * auto-dismiss timer passes `autoExpired: true` and leaves the event
 * unread: a banner that timed out before the user engaged must not consume
 * the unread state it carried, or the feed loses an event nobody saw.
 */
export function dismissNotification(
  id: string,
  options?: { autoExpired?: boolean },
): void {
  const dismissed =
    queue.active.find((n) => n.id === id) ??
    queue.pending.find((n) => n.id === id);
  queue.active = queue.active.filter((n) => n.id !== id);
  queue.pending = queue.pending.filter((n) => n.id !== id);
  // Engagement dismissal — the user saw the banner and chose to close it.
  // Mark the persisted event read and drop the unread badge it carried
  // (realtime bumped it +1 on arrival). Best-effort: the banner is already
  // gone regardless of the mutation's outcome. The decrement is consumed
  // per event id — the tray-tap path may already have dropped this event's
  // badge within the banner's window, and one event decrements exactly
  // once across the dismissal paths.
  if (!options?.autoExpired && dismissed?.persistedEventId) {
    markNotificationRead(dismissed.persistedEventId).catch(() => {});
    if (consumeNotificationBadgeDecrement(dismissed.persistedEventId)) {
      const s = useStore.getState();
      s.setNotificationCount(Math.max(0, s.notificationCount - 1));
    }
  }
  const timer = dismissTimers.get(id);
  if (timer) {
    clearTimeout(timer);
    dismissTimers.delete(id);
  }
  promotePending();
  emit();
}

/** Returns a snapshot of currently active (visible) notifications. */
export function getActiveNotifications(): InAppNotification[] {
  return [...queue.active];
}

/** Clear all active and pending notifications. */
export function clearAll(): void {
  dismissTimers.forEach((timer) => clearTimeout(timer));
  dismissTimers.clear();
  queue = { active: [], pending: [] };
  emit();
}

/**
 * Subscribe to active-notification changes. Returns an unsubscribe function.
 * The callback receives a snapshot of active notifications on every change.
 */
export function subscribe(
  callback: (notifications: InAppNotification[]) => void,
): () => void {
  subscribers.add(callback);
  // Emit current state immediately so late subscribers hydrate.
  callback(getActiveNotifications());
  return () => {
    subscribers.delete(callback);
  };
}

// ---------------------------------------------------------------------------
// Persisted notification bridge
// ---------------------------------------------------------------------------
//
// Fetches unread notifications from the backend API and surfaces them as
// in-app banners. This closes the loop for safety outcome notifications —
// when a moderator decides a case, the reporter sees the outcome as a banner.
//
// Already-surfaced event IDs are tracked to avoid re-surfacing on repeated
// calls (e.g. from a polling hook).

const surfacedEventIds = new Set<string>();

/** Dedupe-set bound — the set lives for the app session, so without a cap
 *  it grows one entry per surfaced event forever. 500 matches the web
 *  read-cursor overlay cap (notificationCursor MAX_CLEARED_IDS): an id
 *  evicted this far back is older than any page the 2-page catch-up poll
 *  can still fetch, so the eviction can never re-banner a live event. */
const MAX_SURFACED_EVENT_IDS = 500;

/** Minimal shape shared by the feed API row and the realtime payload. */
export interface PersistedNotificationEventLike {
  id: string;
  eventType: string;
  title: string;
  body: string;
  route?: { screen: string; params?: Record<string, unknown> } | null;
}

/**
 * Claim an event id in the surfaced set. Returns true when the event was
 * not seen before. Realtime consumers use this to dedupe badge bumps even
 * when no banner should show (e.g. quiet-hours-deferred pushes).
 */
export function claimPersistedEventSurface(eventId: string): boolean {
  if (surfacedEventIds.has(eventId)) return false;
  surfacedEventIds.add(eventId);
  if (surfacedEventIds.size > MAX_SURFACED_EVENT_IDS) {
    // Sets iterate in insertion order — the first key is the oldest claim.
    const oldest = surfacedEventIds.values().next().value;
    if (oldest !== undefined) surfacedEventIds.delete(oldest);
  }
  return true;
}

/**
 * Session-lifetime set of event ids whose local badge decrement has
 * already been consumed. The claim set above gates the +1 (one bump per
 * delivered event); this gates the −1 (one decrement per engaged event).
 * The two dismissal paths — an OS tray tap and an in-app banner dismiss —
 * both mark the persisted event read and drop the badge it carried, and
 * both can fire for the SAME event within the banner's 4–6s window (tap
 * the tray notification, then dismiss the still-visible banner). Without
 * this guard the badge drops below truth until the next count poll.
 * Bounded and evicted exactly like the claim set: an id evicted this far
 * back is older than any banner still on screen — only an OS-tray re-tap
 * 500+ engagements deep could re-decrement, and the next count poll
 * corrects it.
 */
const badgeDecrementedEventIds = new Set<string>();

/**
 * Consume the local badge decrement for a persisted event. Returns true
 * the first time an event id is engaged this session and false for every
 * later dismissal path — the idempotency the claim family gives the +1,
 * applied to the −1. Callers decrement only when this returns true.
 */
export function consumeNotificationBadgeDecrement(eventId: string): boolean {
  if (badgeDecrementedEventIds.has(eventId)) return false;
  badgeDecrementedEventIds.add(eventId);
  if (badgeDecrementedEventIds.size > MAX_SURFACED_EVENT_IDS) {
    const oldest = badgeDecrementedEventIds.values().next().value;
    if (oldest !== undefined) badgeDecrementedEventIds.delete(oldest);
  }
  return true;
}

/**
 * True while the Notifications feed is the focused screen. A banner drawn
 * over the feed it summarises is noise: the feed resyncs those events
 * itself (its realtime subscription, its focus refetch, pull-to-refresh,
 * and the app-state resync in useNotificationFeed). Callers still claim and
 * badge — only the presentation is suppressed, so the event is never
 * re-bannered on a later foreground and the unread count stays honest.
 *
 * Reads the app's single navigation ref — the same source the push-tap and
 * banner-action paths navigate through. No ref / not ready (boot, tests)
 * answers false: banners surface normally.
 */
export function isNotificationsFeedFocused(): boolean {
  const route = getAppNavigationRef()?.getCurrentRoute();
  return route?.name === 'NotificationsList';
}

/**
 * Present an already-claimed persisted event as an in-app banner. For
 * callers that claimed the event themselves (the realtime bridge, the
 * catch-up poll) so the claim happens exactly once per event. Focus-gated:
 * while the Notifications feed is the focused screen the claim stands but
 * nothing is presented — the feed is the surface for those events.
 */
export function presentPersistedEvent(event: PersistedNotificationEventLike): void {
  if (isNotificationsFeedFocused()) return;
  showNotification({
    type: mapEventTypeToBannerType(event.eventType),
    title: event.title,
    body: event.body,
    actionLabel: event.route ? namespaceT('notifications')('actions.view') : undefined,
    actionTarget: event.route
      ? `${event.route.screen}${event.route.params ? `:${JSON.stringify(event.route.params)}` : ''}`
      : undefined,
    priority: 'normal',
    persistedEventId: event.id,
  });
}

/**
 * Claim a persisted event and present it as an in-app banner, deduplicated
 * by event id. Shared by every presentation path — the push-received
 * listener, the realtime bridge, and the catch-up poll — so one event can
 * never banner or badge-count twice: the first path to claim presents, the
 * others no-op.
 *
 * Returns true when the event was newly CLAIMED (the badge truth signal).
 * That is not the same as a banner having been shown — the focus gate can
 * claim without presenting.
 */
export function surfacePersistedEvent(
  event: PersistedNotificationEventLike,
): boolean {
  if (!claimPersistedEventSurface(event.id)) return false;
  presentPersistedEvent(event);
  return true;
}

function mapEventTypeToBannerType(eventType: string): NotificationType {
  if (eventType === 'safety_outcome') return 'info';
  if (eventType.startsWith('order_') || eventType === 'refund_completed') return 'order';
  if (eventType === 'chat_message') return 'message';
  if (eventType.startsWith('auction_')) return 'listing';
  if (eventType === 'review_received') return 'listing';
  return 'info';
}

/**
 * Catch-up after backgrounding: fetch recent events and account for every
 * unread one the banner system has not seen this session.
 *
 * Batching: at most CATCH_UP_INDIVIDUAL_LIMIT fresh events each surface as
 * their own banner; beyond that the backlog becomes ONE summary banner
 * ("N new notifications") that opens the feed, where every event remains
 * individually actionable. A 60-event backlog used to become a multi-minute
 * slideshow of sequential 4–6s banners.
 *
 * Focus gate: while the Notifications feed is the focused screen nothing is
 * presented — the feed resyncs these events itself. Claims still stand, so
 * the events are never re-bannered on a later foreground.
 *
 * Read-state contract: an event stays unread until the user engages with
 * its banner — manual dismiss or action tap (see dismissNotification).
 * Merely fetching, queueing, or letting a banner auto-expire must not
 * consume the unread state — the user may never have seen it (G8). The
 * summary banner carries no persistedEventId: engaging with a count is not
 * engagement with any one event.
 *
 * Returns the number of newly claimed events this pass accounted for. The
 * count is what was actually read — a backlog larger than the 2-page fetch
 * window is represented by its evidenced portion; the feed stays the full
 * truth.
 */
export async function surfacePersistedNotifications(): Promise<number> {
  const fresh: PersistedNotificationEventLike[] = [];
  let cursor: string | null = null;

  // Fetch up to 2 pages of recent events to catch up after backgrounding.
  for (let page = 0; page < 2; page++) {
    const { items, nextCursor } = await listNotificationEvents({ limit: 30, cursor });
    for (const event of items) {
      if (event.readAt) continue;
      if (claimPersistedEventSurface(event.id)) {
        fresh.push(event);
      }
    }
    if (!nextCursor) break;
    cursor = nextCursor;
  }

  if (fresh.length === 0) return 0;

  // Focus gate — claimed, not presented (see isNotificationsFeedFocused).
  // The count still reports what this pass accounted for.
  if (isNotificationsFeedFocused()) return fresh.length;

  if (fresh.length <= CATCH_UP_INDIVIDUAL_LIMIT) {
    for (const event of fresh) {
      presentPersistedEvent(event);
    }
    return fresh.length;
  }

  // One summary banner for the whole backlog — the eBay/Instagram grammar
  // for "you missed a few things", not a per-event replay of them.
  showNotification({
    type: 'info',
    title: namespaceT('notifications')('banner.catchUpSummary', { count: fresh.length }),
    actionLabel: namespaceT('notifications')('actions.view'),
    actionTarget: 'NotificationsList',
    priority: 'normal',
  });
  return fresh.length;
}

/** Test-only helper to reset internal state between tests. */
export function __resetForTesting(): void {
  dismissTimers.forEach((timer) => clearTimeout(timer));
  dismissTimers.clear();
  queue = { active: [], pending: [] };
  subscribers.clear();
  surfacedEventIds.clear();
  badgeDecrementedEventIds.clear();
}
