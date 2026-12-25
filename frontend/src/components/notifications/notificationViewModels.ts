import {
  NotificationEvent,
  NotificationEventType,
  NotificationEventV2,
  NotificationObjectRef,
  NotificationAttentionLevel,
  NotificationRoute,
  NotificationRouteAction,
  readPayloadString,
  upgradeToV2 } from '../../services/notificationsApi';
import { namespaceT } from '../../i18n/i18n';

// No 'like' member: marketplace likes do NOT push-notify by design (noise —
// every reference app's like flow is in-feed, not a notification category),
// so no emitter produces a like card and the dead grammar was deleted rather
// than wired. A 'look'-shaped objectRef degrades to 'generic' below.
export type NotificationCardType = 'new_item' | 'review' | 'order' | 'price' | 'resolution' | 'auction' | 'generic';

export type NotificationCard = {
  id: string;
  itemImage: string;
  title: string;
  body: string;
  text: string;
  time: string;
  type: NotificationCardType;
  read: boolean;
  createdAt: string;
  payload: Record<string, unknown>;
  eventType: NotificationEventType;
  actorUserId: string | null;
  actorUsername: string | null;
  actorDisplayName: string | null;
  actorAvatar: string | null;
  route: NotificationRoute | null;
  /** Whether this event requires user action (outbid, ship order, dispute). */
  requiresAction: boolean;
  /** Structured aggregation key from the V2 registry (e.g. "listing:lst_42"). */
  aggregationKey: string | null;
  /** V2 attention priority — critical/action/important/info. */
  attention: NotificationAttentionLevel;
  /** Structured object reference from the V2 registry (label used for aggregation text). */
  objectRef?: NotificationObjectRef;
  /** Aggregated notification count — when >1, this card represents N similar events. */
  aggregatedCount?: number;
  /** Actor names for aggregated notifications (first few). */
  aggregatedActors?: string[];
  /** Member event ids for aggregated cards — mutations fan out to these;
   *  the synthetic `agg:` id is a render key, not a server-resolvable id. */
  aggregatedIds?: string[];
  /**
   * Member event ids that were UNREAD when the card was built. Mark-read
   * fans out to these only — already-read members 404 server-side
   * (NOTIFICATION_NOT_FOUND) and would reject the whole Promise.all.
   */
  aggregatedUnreadIds?: string[];
  /** Number of member events that were unread when the card was built —
   *  drives correct badge-count decrement on mark-read. */
  aggregatedUnreadCount?: number;
  /** V2 structured event — passed to role-specific row presenters. */
  v2Event: NotificationEventV2;
};

/**
 * Flattened list item used by FlashList. Each section header becomes a
 * `'header'` item followed by its `'item'` rows, so FlashList can recycle
 * cells by type via `getItemType`.
 */
export type NotificationListItem =
  | { type: 'header'; sectionTitle: string; unreadCount: number; isAttention: boolean; itemCount: number }
  | { type: 'item'; card: NotificationCard };

export type NotificationFilter =
  | 'all'
  | 'unread'
  | 'order'
  | 'new_item'
  | 'review'
  | 'price'
  | 'auction'
  | 'messages'
  | 'social'
  | 'system';

// The complete filter set, rendered as a selection list inside the overflow
// bottom sheet (label + count + checkmark). The screen's information
// hierarchy stays attention-first (Needs attention, Today, Yesterday,
// Earlier) rather than split across pseudo-tabs.
export const OVERFLOW_FILTERS: { key: NotificationFilter }[] = [
  { key: 'all' },
  { key: 'unread' },
  { key: 'order' },
  { key: 'new_item' },
  { key: 'review' },
  { key: 'price' },
  { key: 'auction' },
  { key: 'messages' },
  { key: 'social' },
  { key: 'system' },
];

// No per-filter icons — the label is the object (AGENTS.md §4 anti
// label-everything). The filter sheet is a selection list, not a settings
// catalogue: label + count + checkmark is the complete grammar.
//
// High-frequency scopes get one-tap access. The filter sheet lists every scope.
export const PRIMARY_FILTERS: { key: NotificationFilter }[] = [
  { key: 'all' },
  { key: 'unread' },
  { key: 'order' },
];

export function filterLabelForKey(key: NotificationFilter): string {
  return namespaceT('notifications')(`filters.${key}`);
}

/**
 * The badge display cap — the largest unread number the notification badge
 * renders before the overflow form. Mirrors the backend's
 * NOTIFICATION_BADGE_DISPLAY_CAP (GET /notifications/unread-count caps its
 * `displayCount` at the same value); notificationBackendParity.test.ts
 * locks the two constants equal so the server-canonical cap and the
 * client-rendered cap cannot drift.
 */
export const NOTIFICATION_BADGE_DISPLAY_CAP = 99;

/**
 * The notification bell badge label. The store's count is the RAW unread
 * total — every propagation path (realtime bump, mark-read decrement, feed
 * resync) does arithmetic on it — so the cap is applied here at render:
 * the count up to the cap, the cap's overflow form past it. Zero (or less)
 * renders no badge: null tells the caller to hide it rather than showing
 * "0".
 */
export function notificationBadgeLabel(count: number): string | null {
  if (count <= 0) return null;
  if (count > NOTIFICATION_BADGE_DISPLAY_CAP) {
    return `${NOTIFICATION_BADGE_DISPLAY_CAP}+`;
  }
  return String(count);
}

/**
 * Direct mapping from known NotificationEventType → NotificationCardType.
 * This is the structured contract: category is NEVER derived from title/body text.
 * All event types in the V2 registry are covered here.
 */
const EVENT_TYPE_CARD_MAP: Record<NotificationEventType, NotificationCardType> = {
  order_created: 'order',
  order_paid: 'order',
  order_cancelled: 'order',
  order_dispatched: 'order',
  order_in_transit: 'order',
  order_out_for_delivery: 'order',
  order_delivered: 'order',
  order_refunded: 'order',
  order_dispatch_sla_breach: 'order',
  order_delivery_failed: 'order',
  order_parcel_lost: 'order',
  order_parcel_damaged: 'order',
  order_verification_verdict: 'order',
  order_verification_decision_required: 'order',
  order_verification_sla_breached: 'order',
  order_verification_refund_initiated: 'order',
  resolution_opened: 'resolution',
  resolution_status_changed: 'resolution',
  review_received: 'review',
  review_response_received: 'review',
  review_moderated: 'review',
  chat_message: 'generic',
  payout_processed: 'order',
  refund_completed: 'order',
  payment_failed: 'order',
  auction_outbid: 'auction',
  auction_won: 'auction',
  auction_ending_soon: 'auction',
  auction_bid: 'auction',
  auction_prebid: 'auction',
  auction_bid_retracted: 'auction',
  live_outbid: 'auction',
  auction_cancelled: 'auction',
  auction_reserve_not_met: 'auction',
  auction_sold_awaiting_payment: 'auction',
  auction_payment_expired: 'auction',
  auction_sold: 'auction',
  auction_started: 'auction',
  auction_lost: 'auction',
  offer_created: 'order',
  offer_countered: 'order',
  offer_accepted: 'order',
  offer_declined: 'order',
  offer_expired: 'order',
  offer_cancelled: 'order',
  smart_sell_decision: 'order',
  coupon_blast: 'order',
  new_follower: 'generic',
  follow_received: 'generic',
  // Look-comment engagement renders through the social row family
  // (dispatched on semanticRole); like the other social types it carries no
  // dedicated card grammar of its own.
  look_commented: 'generic',
  look_comment_replyed: 'generic',
  price_drop: 'price',
  new_listing_from_followed_seller: 'new_item',
  saved_search_match: 'new_item',
  // A relisted item the buyer asked about arrives as a new-item card — the
  // clone listing with its media is the object; the interest history is the
  // reason it is in this buyer's list, not a separate card grammar.
  interest_relisted: 'new_item',
  // "In Search Of" demand news — item/demand bucket, matching the backend
  // registry's filter classification (a response names the seller's listing;
  // a match routes to the wanted-item board). Both read as new-item cards.
  wanted_item_response: 'new_item',
  wanted_item_match: 'new_item',
  live_started: 'new_item',
  dispatch_extension_proposed: 'order',
  dispatch_extension_responded: 'order',
  // A buyer opened a case against the order. There is no seller case inbox —
  // the seller answers on the order — so this is an order card carrying the
  // order, not a support card carrying a case.
  support_case_opened: 'order',
  scheduled_publication_success: 'generic',
  scheduled_publication_blocked: 'generic',
  scheduled_publication_failed: 'generic',
  // Listing lifecycle (auto-relist + the scheduled-publish ladder: activated,
  // held, blocked). Same class as the publication lifecycle above — a status
  // announcement about the seller's own listing pipeline, not an interaction
  // card; the backend registry buckets them identically.
  listing_auto_relisted: 'generic',
  listing_scheduled_activated: 'generic',
  listing_scheduled_held: 'generic',
  listing_scheduled_blocked: 'generic',
  'support.operator_reply': 'resolution',
  'support.information_requested': 'resolution',
  'support.case_resolved': 'resolution',
  'support.appeal_requested': 'resolution',
  'support.resolution_accepted': 'resolution',
  coown_buyout_accepted: 'order',
  coown_verification_demanded: 'order',
  coown_verification_responded: 'order',
  coown_price_alert_triggered: 'order',
  coown_drip_receipt: 'order',
  coown_order_filled: 'order',
  coown_order_partially_filled: 'order',
  coown_order_cancelled: 'order',
  coown_order_expired: 'order',
  coown_order_rejected: 'order',
  coown_syndicate_funded: 'order',
  coown_syndicate_executed: 'order',
  coown_syndicate_dissolved: 'order',
  coown_buyout_opened: 'order',
  coown_buyout_expired: 'order',
  coown_buyout_settled: 'order',
  ops_alert: 'generic',
  safety_outcome: 'generic',
  // Account security — the account is the subject, not a marketplace
  // object; the generic row family carries it with the protection mark and
  // the state in the accent and copy (SystemNotificationRow).
  security_new_device_login: 'generic',
  security_password_changed: 'generic',
  generic: 'generic', // resolved further by objectRef below
};

/**
 * For generic events (which don't have a specific event type in the registry),
 * infer the card type from the structured object reference — never from text.
 */
function cardTypeFromObjectRef(objectRef: NotificationObjectRef | undefined): NotificationCardType {
  if (!objectRef) return 'generic';
  switch (objectRef.type) {
    case 'listing':
      return 'new_item';
    case 'order':
      return 'order';
    case 'auction':
      return 'auction';
    // 'look' deliberately has no card mapping: no registry objectExtractor
    // emits it and no likes emitter exists — marketplace likes are in-feed,
    // never a notification category. A look-shaped payload on a generic
    // event falls through to 'generic' rather than resurrecting dead grammar.
    case 'poster':
      return 'new_item';
    case 'conversation':
      return 'generic';
    case 'wallet':
      return 'order';
    case 'live_session':
      return 'new_item';
    default:
      return 'generic';
  }
}

/**
 * Resolve the notification card type using the V2 registry — never from title/body text.
 * Known event types use a direct mapping; generic events fall back to objectRef shape.
 */
function resolveCardType(v2Event: NotificationEventV2): NotificationCardType {
  if (v2Event.eventType !== 'generic') {
    return EVENT_TYPE_CARD_MAP[v2Event.eventType] ?? 'generic';
  }
  return cardTypeFromObjectRef(v2Event.objectRef);
}

function formatRelativeTime(value: string): string {
  const t = namespaceT('notifications');
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return t('time.now');
  }

  const diffMs = Date.now() - parsed.getTime();
  const minutes = Math.max(0, Math.floor(diffMs / 60_000));
  if (minutes < 1) {
    return t('time.now');
  }

  if (minutes < 60) {
    return `${minutes}m`;
  }

  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h`;
  }

  const days = Math.floor(hours / 24);
  if (days === 1) {
    return t('time.yesterday');
  }
  if (days < 7) {
    return `${days}d`;
  }

  // Absolute branch — carry the year when the stamp isn't from this year,
  // so a notification from last year can't read as an ambiguous "Jan 5".
  const sameYear = parsed.getFullYear() === new Date().getFullYear();
  return parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' as const }) });
}

export function mapEventToCard(event: NotificationEvent): NotificationCard {
  const title = event.title.trim();
  const body = event.body.trim();
  const v2 = upgradeToV2(event);
  return {
    id: event.id,
    itemImage: event.imageUrl ?? '',
    title,
    body,
    text: `${title} ${body}`.trim(),
    time: formatRelativeTime(event.createdAt),
    type: resolveCardType(v2),
    read: !!event.readAt,
    createdAt: event.createdAt,
    payload: event.payload,
    eventType: event.eventType,
    actorUserId: event.actorUserId,
    actorUsername: event.actorUsername,
    actorDisplayName: event.actorDisplayName,
    actorAvatar: event.actorAvatar,
    route: event.route,
    requiresAction: v2.requiresAction,
    aggregationKey: v2.aggregationKey,
    attention: v2.attention,
    objectRef: v2.objectRef,
    v2Event: v2 };
}

/**
 * Aggregate similar notifications of the same type within a 24h window.
 * Merges events like "X dropped the price on your saved item" into
 * "X and 2 others dropped the price on …" — Instagram-style notification
 * grouping.
 *
 * Only aggregates the social/engagement card types (price drops, new items).
 * Order and resolution notifications are never aggregated (each is unique and
 * actionable). 'like' was removed with the dead like-card grammar — no
 * emitter produces one.
 */
const AGGREGATABLE_TYPES: NotificationCardType[] = ['price', 'new_item'];
const AGGREGATION_WINDOW_HOURS = 24;

export function aggregateNotifications(notifications: NotificationCard[]): NotificationCard[] {
  const now = Date.now();
  const groups: Map<string, NotificationCard[]> = new Map();
  const standalone: NotificationCard[] = [];

  for (const notif of notifications) {
    const ageHours = Math.max(0, (now - new Date(notif.createdAt).getTime()) / 3_600_000);
    if (!AGGREGATABLE_TYPES.includes(notif.type) || ageHours > AGGREGATION_WINDOW_HOURS) {
      standalone.push(notif);
      continue;
    }

    // Use the V2 registry's structured aggregation key when available.
    // Falls back to type+listingId for legacy events without a registry
    // entry, and finally to the event id itself — two events that share
    // no key must NEVER merge into one aggregated card.
    const groupKey =
      notif.aggregationKey ??
      `${notif.type}:${typeof notif.payload.listingId === 'string' ? notif.payload.listingId : notif.id}`;

    const existing = groups.get(groupKey);
    if (existing) {
      existing.push(notif);
    } else {
      groups.set(groupKey, [notif]);
    }
  }

  const result: NotificationCard[] = [...standalone];

  for (const group of groups.values()) {
    if (group.length <= 1) {
      result.push(group[0]);
      continue;
    }

    group.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const primary = group[0];
    const actorNames = group
      .map((n) => n.actorDisplayName || n.actorUsername)
      .filter((name): name is string => Boolean(name));
    const uniqueActorNames = [...new Set(actorNames)];

    const t = namespaceT('notifications');
    const count = group.length;
    const othersCount = count - 1;
    const firstActor = uniqueActorNames[0] || t('a11y.someone');

    // Build clean aggregated text using the notification type — not regex parsing.
    // "username and N others dropped the price on your saved item" — plural
    // form resolves through the aggregation.text_one/_other catalogue pair
    // via `count`.
    const actionVerbByType: Record<string, string> = {
      price: t('aggregation.verb.price'),
      new_item: t('aggregation.verb.new_item') };
    const action = actionVerbByType[primary.type] ?? t('aggregation.verb.fallback');

    // Use the V2 registry's structured object label — never regex-parse body text.
    const object = primary.objectRef?.label ?? t('rows.social.yourItem');

    const aggregatedText = t('aggregation.text', { count: othersCount, actor: firstActor, action, object });

    result.push({
      ...primary,
      id: `agg:${primary.id}`,
      text: aggregatedText,
      aggregatedCount: count,
      aggregatedActors: uniqueActorNames.slice(0, 5),
      aggregatedIds: group.map((n) => n.id),
      aggregatedUnreadIds: group.filter((n) => !n.read).map((n) => n.id),
      aggregatedUnreadCount: group.filter((n) => !n.read).length,
      read: group.every((n) => n.read),
      v2Event: {
        ...primary.v2Event,
        readAt: group.every((n) => n.read) ? primary.v2Event.readAt : null } });
  }

  result.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return result;
}

type NotificationGroupKey = 'attention' | 'today' | 'yesterday' | 'earlier';

const NOTIFICATION_GROUP_ORDER: NotificationGroupKey[] = ['attention', 'today', 'yesterday', 'earlier'];

// Section titles resolve through the notifications namespace at grouping
// time so a locale change rewrites the next render pass.
function notificationGroupLabel(key: NotificationGroupKey): string {
  return namespaceT('notifications')(`sections.${key}`);
}

export interface NotificationSection {
  title: string;
  data: NotificationCard[];
  unreadCount: number;
  isAttention?: boolean;
}

function getNotificationGroupKey(createdAt: string): NotificationGroupKey {
  const now = new Date();
  const created = new Date(createdAt);
  if (Number.isNaN(created.getTime())) return 'earlier';

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // The previous calendar day, built as a calendar day. Subtracting 86,400,000 ms from local
  // midnight is not yesterday: on the two transitions of a daylight-saving year a local day is
  // 23 or 25 hours, so a fixed 24-hour step lands an hour off the true boundary. Measured
  // 2026-11-19 in Europe/London against the shipped rule: on 30 March 2026 the boundary sat at
  // 28 March 23:00 instead of 29 March 00:00, so a notification created at 28 March 23:30 —
  // two calendar days back — appeared under "Yesterday"; on 26 October 2026 the boundary sat at
  // 25 October 01:00 instead of 00:00, so a notification created at 25 October 00:30 — genuinely
  // yesterday, the first hour of the 25-hour day — was hidden under "Earlier". Ordinary days are
  // unaffected (both formulas give the same boundary). `Date` resolves day 0 to the previous
  // month's last day, so this stays one expression and is correct in every offset the app ships to.
  const startOfYesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);

  if (created >= startOfToday) return 'today';
  if (created >= startOfYesterday) return 'yesterday';
  return 'earlier';
}

export function groupNotifications(notifications: NotificationCard[]): NotificationSection[] {
  const buckets: Record<NotificationGroupKey, NotificationCard[]> = {
    attention: [],
    today: [],
    yesterday: [],
    earlier: [] };

  notifications.forEach((notification) => {
    // Action-required events go into the "Needs attention" section,
    // separated from the time-based sections so they are obvious.
    if (notification.requiresAction) {
      buckets.attention.push(notification);
      return;
    }
    const groupKey = getNotificationGroupKey(notification.createdAt);
    buckets[groupKey].push(notification);
  });

  for (const key of NOTIFICATION_GROUP_ORDER) {
    buckets[key].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  const sections: NotificationSection[] = [];
  for (const key of NOTIFICATION_GROUP_ORDER) {
    const data = buckets[key];
    if (data.length === 0) continue;
    const unreadCount = data.filter((n) => !n.read).length;
    sections.push({ title: notificationGroupLabel(key), data, unreadCount, isAttention: key === 'attention' });
  }

  return sections;
}

/**
 * The event object a role presenter should render. Aggregated cards carry a
 * composed sentence ("Alex and 2 others dropped the price on X") in
 * `card.text`; social rows already render aggregation through
 * `aggregatedActors`, but the other role presenters only read
 * `event.title`/`event.body` — without this override an aggregated
 * commerce/auction/financial/system card silently showed just the primary
 * event. Returns the event unchanged for non-aggregated cards and for the
 * social role (which has its own aggregation path).
 */
export function resolveNotificationDisplayEvent(card: NotificationCard): NotificationEventV2 {
  if (card.aggregatedCount != null && card.aggregatedCount > 1 && card.v2Event.semanticRole !== 'social') {
    return { ...card.v2Event, title: card.text, body: '' };
  }
  return card.v2Event;
}

/**
 * Flatten sections into a single array so FlashList can recycle cells.
 * Each section becomes a header item followed by its data items.
 */
export function flattenNotificationSections(sections: NotificationSection[]): NotificationListItem[] {
  const items: NotificationListItem[] = [];
  for (const section of sections) {
    items.push({
      type: 'header',
      sectionTitle: section.title,
      unreadCount: section.unreadCount,
      isAttention: !!section.isAttention,
      itemCount: section.data.length });
    for (const card of section.data) {
      items.push({ type: 'item', card });
    }
  }
  return items;
}

/**
 * Filter key → the event types it covers. Sent to `listNotificationEvents`
 * so the server filters the page itself instead of the client filtering a
 * ≤30-row window. 'all' and 'unread' are not listed — 'all' sends no
 * filter; 'unread' uses the `unread` flag.
 */
export const FILTER_EVENT_TYPES: Record<Exclude<NotificationFilter, 'all' | 'unread'>, NotificationEventType[]> = {
  order: [
    'order_created',
    'order_paid',
    'order_cancelled',
    'order_dispatched',
    'order_in_transit',
    'order_out_for_delivery',
    'order_delivered',
    'order_refunded',
    'order_dispatch_sla_breach',
    'order_delivery_failed',
    'order_parcel_lost',
    'order_parcel_damaged',
    'order_verification_verdict',
    'order_verification_decision_required',
    'order_verification_sla_breached',
    'order_verification_refund_initiated',
    'payout_processed',
    'refund_completed',
    'payment_failed',
    'dispatch_extension_proposed',
    'dispatch_extension_responded',
    // A case on an order is answered on the order, so it belongs in the same
    // filter as the order it was opened against.
    'support_case_opened',
    // Return/refund resolution lifecycle — order-scoped commerce emitted by
    // routes/returns.ts; mirrors the server NOTIFICATION_FILTER_EVENT_TYPES.
    'resolution_opened',
    'resolution_status_changed',
    'offer_created',
    'offer_countered',
    'offer_accepted',
    'offer_declined',
    'offer_expired',
    'offer_cancelled',
    'smart_sell_decision',
    // Seller-shared coupon to a listing's likers — commerce bucket with the
    // offer family (server counts must match the client bucket query).
    'coupon_blast',
    // Co-own financial events render as 'order' cards — the commerce
    // bucket is the filter grouping they belong to (no co-own filter
    // exists). Includes the earlier-registered co-own types so the whole
    // family is reachable from one filter.
    'coown_buyout_accepted',
    'coown_verification_demanded',
    'coown_verification_responded',
    'coown_price_alert_triggered',
    'coown_drip_receipt',
    'coown_order_filled',
    'coown_order_partially_filled',
    'coown_order_cancelled',
    'coown_order_expired',
    'coown_order_rejected',
    'coown_syndicate_funded',
    'coown_syndicate_executed',
    'coown_syndicate_dissolved',
    'coown_buyout_opened',
    'coown_buyout_expired',
    'coown_buyout_settled',
  ],
  new_item: ['new_listing_from_followed_seller', 'saved_search_match', 'interest_relisted', 'wanted_item_response', 'wanted_item_match', 'live_started'],
  review: ['review_received', 'review_response_received', 'review_moderated'],
  price: ['price_drop'],
  auction: [
    'auction_outbid',
    'auction_won',
    'auction_ending_soon',
    'auction_bid',
    'auction_prebid',
    'auction_bid_retracted',
    'live_outbid',
    'auction_cancelled',
    'auction_reserve_not_met',
    'auction_sold_awaiting_payment',
    'auction_payment_expired',
    'auction_sold',
    'auction_started',
    'auction_lost',
  ],
  // Direct-message traffic — chat plus the support.* thread family. Mirrors
  // the server bucket and the 'messages' push-preference category.
  messages: [
    'chat_message',
    'support.operator_reply',
    'support.information_requested',
    'support.case_resolved',
    'support.appeal_requested',
    'support.resolution_accepted',
  ],
  // People-interaction events — audience growth plus look-comment
  // engagement. Mirrors the server NOTIFICATION_FILTER_EVENT_TYPES.social.
  // 'follow_received' is a union alias that is never emitted (emitters use
  // 'new_follower'), so it stays out of the bucket.
  social: ['new_follower', 'look_commented', 'look_comment_replyed'],
  // Platform/account events — publication lifecycle, ops alerts, safety
  // outcomes, account security, and the 'generic' catch-all. Mirrors the
  // server NOTIFICATION_FILTER_EVENT_TYPES.system.
  system: [
    'scheduled_publication_success',
    'scheduled_publication_blocked',
    'scheduled_publication_failed',
    'listing_auto_relisted',
    'listing_scheduled_activated',
    'listing_scheduled_held',
    'listing_scheduled_blocked',
    'ops_alert',
    'safety_outcome',
    // Account security — lib/securityNotifications.ts (new-platform sign-in,
    // password rotation). Platform/account events, so they ride the system
    // bucket exactly like the publication lifecycle above.
    'security_new_device_login',
    'security_password_changed',
    'generic',
  ],
};

/**
 * Resolve the quiet action label for an action-required card. Returns
 * undefined when the event needs no action or has no route — the row then
 * renders no affordance. Route-aware so the seller-side dispatch breach
 * reads "Dispatch now" while the same event type routed to OrderDetail
 * reads as a review action.
 */
export function resolveCardActionLabel(card: NotificationCard): string | undefined {
  if (!card.requiresAction) return undefined;
  const screen = card.route?.screen;
  if (!screen) return undefined;

  const t = namespaceT('notifications');
  if (screen === 'SellerFulfilment') return t('actions.dispatchNow');
  switch (card.eventType) {
    case 'dispatch_extension_proposed':
      return t('actions.respond');
    case 'order_verification_decision_required':
      return t('actions.reviewReport');
    case 'coown_verification_demanded':
      return t('actions.respond');
    case 'live_outbid':
      return t('actions.bidAgain');
    case 'offer_created':
    case 'offer_countered':
      return t('actions.reviewOffer');
    case 'offer_accepted':
      return t('actions.completeCheckout');
    case 'support.information_requested':
    case 'support.appeal_requested':
      return t('actions.reply');
    case 'scheduled_publication_blocked':
    case 'scheduled_publication_failed':
      return t('actions.review');
    case 'resolution_opened':
      return t('actions.respond');
    case 'resolution_status_changed':
      // Only reached when the server raised this change to an action - a
      // return offer to accept or decline, an approval that asks for the
      // item back. "View" would hide that the next move is the reader's.
      return t('actions.respond');
    case 'support_case_opened':
      // The seller owes the buyer a reply on the order. Naming it "View"
      // hides the obligation the notification exists to create.
      return t('actions.respond');
    default:
      return t('actions.view');
  }
}

/**
 * Inline action verbs for an action-required card (RN-report G2).
 *
 * Returns route-contract `actions[]` ONLY for verbs backed by a real
 * endpoint or a declared route param — never a label that silently
 * navigates. Supported today:
 *
 * - dispatch_extension_proposed → Accept / Decline via
 *   POST /orders/:id/dispatch-extension/respond (payload carries
 *   orderId + extensionId).
 * - auction_started → "Place bid" deep-link to AuctionDetail with
 *   openBidSheet (declared route param, same as auction_outbid emits).
 * - auction_outbid → "Bid again" deep-link to AuctionDetail with
 *   openBidSheet + initialBidAmount prefilled from minimumNextBidGbp.
 *
 * Everything else returns [] and the row falls back to the quiet
 * actionLabel → open-route affordance. Server-emitted route.actions pass
 * through validated when present (forward-compatible contract).
 */
export function resolveCardActions(card: NotificationCard): NotificationRouteAction[] {
  if (!card.requiresAction) return [];
  // Aggregated cards fan out to N member events — a mutation verb cannot
  // honestly target "the" event, so they keep the navigation affordance.
  if ((card.aggregatedCount ?? 1) > 1) return [];

  // Server-provided contract actions win when the backend emits them.
  const serverActions = card.route?.actions;
  if (Array.isArray(serverActions) && serverActions.length > 0) {
    return serverActions.filter(isWellFormedRouteAction).slice(0, 2);
  }

  const payload = card.payload ?? {};
  const orderId = readPayloadString(payload, 'orderId');
  const extensionId = readPayloadString(payload, 'extensionId');
  if (card.eventType === 'dispatch_extension_proposed' && orderId) {
    return [
      {
        id: 'accept_extension',
        labelKey: 'actions.acceptExtension',
        kind: 'dispatch_extension_respond',
        orderId,
        extensionId,
        accept: true,
      },
      {
        id: 'decline_extension',
        labelKey: 'actions.declineExtension',
        kind: 'dispatch_extension_respond',
        destructive: true,
        orderId,
        extensionId,
        accept: false,
      },
    ];
  }

  const auctionId = readPayloadString(payload, 'auctionId');
  if (card.eventType === 'auction_started' && auctionId) {
    return [
      {
        id: 'place_bid',
        labelKey: 'actions.placeBid',
        kind: 'navigate',
        route: { screen: 'AuctionDetail', params: { auctionId, openBidSheet: true } },
      },
    ];
  }
  if (card.eventType === 'auction_outbid' && auctionId) {
    const minimumNextBid =
      typeof payload.minimumNextBidGbp === 'number' ? payload.minimumNextBidGbp : undefined;
    return [
      {
        id: 'bid_again',
        labelKey: 'actions.bidAgain',
        kind: 'navigate',
        route: {
          screen: 'AuctionDetail',
          params: {
            auctionId,
            openBidSheet: true,
            ...(minimumNextBid !== undefined ? { initialBidAmount: minimumNextBid } : {}),
          },
        },
      },
    ];
  }

  return [];
}

/** A server-emitted action is only honoured when it names a verb we can
 *  execute — label, kind, and the fields that kind requires. Anything else
 *  is dropped rather than rendered as a dead button. */
function isWellFormedRouteAction(action: NotificationRouteAction): boolean {
  if (typeof action.id !== 'string' || action.id.length === 0) return false;
  if (typeof action.label !== 'string' && typeof action.labelKey !== 'string') return false;
  if (action.kind === 'dispatch_extension_respond') {
    return (
      typeof action.orderId === 'string' &&
      action.orderId.length > 0 &&
      typeof action.accept === 'boolean'
    );
  }
  // navigate (or unspecified) — must name a screen.
  return typeof action.route?.screen === 'string' || action.id === 'open';
}
