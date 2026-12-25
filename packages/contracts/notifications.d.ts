/**
 * Notification wire contracts — the `/notifications/*` surface shared by the
 * mobile app, the web app and the API.
 *
 * Source of truth: backend/api/src/routes/notifications.ts (events list,
 * unread count, read/dismiss, preferences, devices, web-push) and
 * backend/api/src/lib/notificationEventRegistry.ts (the V2 semantic
 * registry the backend projects onto every event row via
 * `upgradeNotificationEventV2`).
 *
 * `eventType` is a free-form DB column; {@link NotificationEventType} is the
 * client-declared vocabulary — unknown types still arrive on the wire and
 * consumers must degrade honestly (the V2 fields may be absent on rows
 * written before the registry shipped).
 *
 * Type-only module: consumers use `import type`.
 */

export type PushProvider = 'expo';
export type PushPlatform = 'ios' | 'android' | 'web';

/**
 * The notification event vocabulary. Mirrors the union the mobile app has
 * always declared plus the dotted `support.*` types the support routes emit;
 * the backend registry (lib/notificationEventRegistry.ts) is the semantic
 * metadata source, not an exhaustive type list — the column is free-form.
 */
export type NotificationEventType =
  | 'order_created'
  | 'order_paid'
  | 'order_cancelled'
  | 'order_dispatched'
  | 'order_in_transit'
  | 'order_out_for_delivery'
  | 'order_delivered'
  | 'order_refunded'
  | 'order_dispatch_sla_breach'
  | 'order_delivery_failed'
  | 'order_parcel_lost'
  | 'order_parcel_damaged'
  | 'order_verification_verdict'
  | 'order_verification_decision_required'
  | 'order_verification_sla_breached'
  | 'order_verification_refund_initiated'
  | 'resolution_opened'
  | 'resolution_status_changed'
  | 'review_received'
  | 'review_response_received'
  | 'review_moderated'
  | 'chat_message'
  | 'payout_processed'
  | 'refund_completed'
  | 'payment_failed'
  | 'auction_outbid'
  | 'auction_won'
  | 'auction_ending_soon'
  | 'auction_bid'
  | 'auction_prebid'
  | 'auction_bid_retracted'
  | 'auction_cancelled'
  | 'auction_reserve_not_met'
  | 'auction_sold_awaiting_payment'
  | 'auction_payment_expired'
  | 'auction_sold'
  | 'auction_started'
  | 'auction_lost'
  | 'offer_created'
  | 'offer_countered'
  | 'offer_accepted'
  | 'offer_declined'
  | 'offer_expired'
  | 'offer_cancelled'
  | 'smart_sell_decision'
  // The seller shared one of their coupons with a listing's likers — a perk
  // that arrives, not a demand (backend registry: commerce/important/no-action).
  | 'coupon_blast'
  | 'new_follower'
  | 'follow_received'
  // Look-comment engagement — emitted by POST /looks/:lookId/comments:
  // a comment on a look notifies its creator; a reply notifies the root
  // comment's author. Self-comments never notify. Aggregation is done at
  // the source (a windowed per-(look, actor) idempotency key), so a burst
  // of comments mints at most one row per window.
  | 'look_commented'
  | 'look_comment_replyed'
  | 'price_drop'
  | 'new_listing_from_followed_seller'
  | 'saved_search_match'
  | 'interest_relisted'
  | 'wanted_item_response'
  | 'wanted_item_match'
  | 'live_started'
  | 'live_outbid'
  | 'dispatch_extension_proposed'
  | 'dispatch_extension_responded'
  | 'support_case_opened'
  | 'scheduled_publication_success'
  | 'scheduled_publication_blocked'
  | 'scheduled_publication_failed'
  | 'listing_auto_relisted'
  | 'listing_scheduled_activated'
  | 'listing_scheduled_held'
  | 'listing_scheduled_blocked'
  | 'support.operator_reply'
  | 'support.information_requested'
  | 'support.case_resolved'
  | 'support.appeal_requested'
  | 'support.resolution_accepted'
  | 'coown_buyout_accepted'
  | 'coown_verification_demanded'
  | 'coown_verification_responded'
  | 'coown_price_alert_triggered'
  | 'coown_drip_receipt'
  | 'coown_order_filled'
  | 'coown_order_partially_filled'
  | 'coown_order_cancelled'
  | 'coown_order_expired'
  | 'coown_order_rejected'
  | 'coown_syndicate_funded'
  | 'coown_syndicate_executed'
  | 'coown_syndicate_dissolved'
  | 'coown_buyout_opened'
  | 'coown_buyout_expired'
  | 'coown_buyout_settled'
  | 'ops_alert'
  | 'safety_outcome'
  // Account security — emitted by backend lib/securityNotifications.ts at
  // the session-issue and password-change sites. Informational (the owner is
  // owed the notice; nothing demands action), system role, routed to the
  // AccountSecurity surface.
  | 'security_new_device_login'
  | 'security_password_changed'
  | 'generic';

/**
 * Route-contract inline action (RN-report G2). A notification route may carry
 * `actions[]` describing verbs the recipient can take without opening the
 * destination first. Two honest kinds exist:
 *
 * - `navigate` (default): deep-link — optionally to a different target than
 *   the row's primary route (e.g. a bid sheet rather than the auction page).
 * - `dispatch_extension_respond`: a real mutation — POST
 *   /orders/:id/dispatch-extension/respond with accept true/false. Only
 *   emitted for dispatch_extension_proposed events whose payload carries
 *   orderId + extensionId.
 *
 * Anything else is deliberately absent: offer accept/decline lives in the
 * offer chat card (it can counter-offer), and dispatch needs the fulfilment
 * form — those stay navigation actions, never fabricated inline mutations.
 */
export interface NotificationRouteAction {
  /** Stable verb id — 'accept_extension' | 'decline_extension' | 'place_bid' | 'bid_again' | 'open'. */
  id: string;
  /** i18n key under notifications.actions.* — resolved client-side. */
  labelKey?: string;
  /** Literal label for server-provided copy (used when labelKey is absent). */
  label?: string;
  /** 'navigate' follows a route; mutation kinds call a real endpoint. */
  kind?: 'navigate' | 'dispatch_extension_respond';
  /** Destructive styling hint (decline verbs). */
  destructive?: boolean;
  // dispatch_extension_respond fields — all required for that kind.
  orderId?: string;
  extensionId?: string;
  accept?: boolean;
  // Navigate target — validated through the client's route resolver.
  route?: { screen: string; params?: Record<string, unknown> };
}

/** The `route` column on notification_events — deep-link target plus
 *  optional inline action verbs. */
export interface NotificationRoute {
  screen: string;
  params?: Record<string, unknown>;
  /** Optional inline action verbs — see NotificationRouteAction. */
  actions?: NotificationRouteAction[];
}

export interface NotificationDevice {
  id: number;
  userId: string;
  provider: PushProvider;
  platform: PushPlatform;
  token?: string;
  tokenRedacted?: boolean;
  platformLabel?: string;
  isActive: boolean;
  appVersion: string | null;
  createdAt: string;
  lastSeenAt: string;
}

/** GET /notifications/devices row — the listed device omits userId. */
export type ListedNotificationDevice = Omit<NotificationDevice, 'userId'>;

export type NotificationPriority = 'urgent' | 'normal' | 'low';

/** One row of GET /notifications/events `items` — the base event plus the
 *  V2 semantic fields the backend projects when the registry knows the
 *  event type (absent on rows written before the V2 contract shipped and
 *  on locally-constructed rows). */
export interface NotificationEvent {
  id: string;
  userId: string;
  channel: string;
  title: string;
  body: string;
  payload: Record<string, unknown>;
  status:
    | 'queued'
    | 'ticketed'
    | 'sent'
    | 'failed'
    | 'suppressed'
    | 'in_app_only';
  providerMessageId: string | null;
  providerError: string | null;
  createdAt: string;
  sentAt: string | null;
  eventType: NotificationEventType;
  actorUserId: string | null;
  actorUsername: string | null;
  actorDisplayName: string | null;
  actorAvatar: string | null;
  readAt: string | null;
  imageUrl: string | null;
  route: NotificationRoute | null;
  priority?: NotificationPriority;
  /** Server-emitted V2 semantic fields — present on API responses since
   *  the V2 contract shipped; absent on locally-constructed rows. */
  semanticRole?: NotificationSemanticRole;
  attention?: NotificationAttentionLevel;
  requiresAction?: boolean;
  aggregationKey?: string | null;
  objectRef?: NotificationObjectRef;
}

// ============================================================================
// Notification V2 — structured semantic contract
// ----------------------------------------------------------------------------
// The V2 contract replaces text-based category inference (deriveCardType,
// parsePayloadEvent, regex object extraction) with a structured event
// registry. The semantic role, attention level, and action requirement are
// looked up from the event type — never derived from title/body text. This
// makes the contract localizable, testable, and art-directable.
// ============================================================================

export type NotificationSemanticRole =
  | 'social'
  | 'commerce'
  | 'auction'
  | 'financial'
  | 'system';

export type NotificationAttentionLevel =
  | 'critical'
  | 'action'
  | 'important'
  | 'info';

export interface NotificationObjectRef {
  type:
    | 'listing'
    | 'order'
    | 'auction'
    | 'look'
    | 'poster'
    | 'conversation'
    | 'wallet'
    | 'live_session';
  id: string;
  label?: string;
  imageUrl?: string;
}

export interface NotificationActorRef {
  userId: string;
  displayName: string;
  avatarUrl?: string;
}

/** The V2 projection — every field the registry resolves for the event
 *  type, guaranteed present on rows the backend upgrades. */
export interface NotificationEventV2 extends NotificationEvent {
  /** Structured semantic role — never derived from title/body text */
  semanticRole: NotificationSemanticRole;
  /** Whether this event requires user action (outbid, ship order, dispute) */
  requiresAction: boolean;
  /** Structured aggregation key — e.g. "social.look_liked:look123" */
  aggregationKey: string | null;
  /** Attention priority — critical/action/important/info */
  attention: NotificationAttentionLevel;
  /** Structured object reference for presentation */
  objectRef?: NotificationObjectRef;
  /** Structured actor reference */
  actorRef?: NotificationActorRef;
}

// ── Response envelopes ──────────────────────────────────────────────────────

/** GET /notifications/events — `filteredCount` is only present when a
 *  filter param was supplied; `filterCounts` is always present (per-filter
 *  tab badges describe the user's whole non-suppressed set). */
export interface NotificationEventsResponse {
  ok: true;
  items: NotificationEvent[];
  nextCursor: string | null;
  unreadCount?: number;
  filteredCount?: number;
  filterCounts?: Record<string, number>;
}

export interface NotificationUnreadCountResponse {
  ok: true;
  /** Raw unread total — every non-suppressed event with `read_at IS NULL`. */
  unreadCount: number;
  /** Unread events that require user action — the same classification the
   *  feed's "Needs attention" section uses (V2 registry `requiresAction`
   *  plus the producer payload raise), so badge and feed can never disagree.
   *  A raw subset count, not display-capped. Absent on backends predating
   *  the split — clients must treat absent as unknown, not zero. */
  urgentCount?: number;
  /** `unreadCount` capped for badge display at the iOS-convention 99 —
   *  render it as-is; compare `unreadCount` against the cap for the
   *  overflow ("99+") form. Absent on backends predating the split. */
  displayCount?: number;
}

// ── Devices ─────────────────────────────────────────────────────────────────

export interface RegisterNotificationDeviceInput {
  token: string;
  provider?: PushProvider;
  platform: PushPlatform;
  appVersion?: string;
  metadata?: Record<string, unknown>;
}

export interface RegisterNotificationDeviceResponse {
  ok: true;
  device: NotificationDevice;
}

export interface ListNotificationDevicesResponse {
  ok: true;
  devices: ListedNotificationDevice[];
}

// ── Preferences ─────────────────────────────────────────────────────────────

export type NotificationPreviewPolicy = 'full' | 'sender_only' | 'hidden';

/** User-level quiet window — wall-clock hours (0–23) in `timezone`.
 *  On the wire the start/end may arrive as `startHour`/`endHour` ints or
 *  the legacy `start`/`end` "HH:mm" strings; clients normalise once. */
export interface NotificationQuietHours {
  enabled: boolean;
  startHour: number;
  endHour: number;
  /** IANA timezone — the server evaluates the window in this zone. */
  timezone?: string;
}

/** The quiet-hours patch clients send — resolved hour-of-day form. The
 *  PUT schema additionally accepts `start`/`end` as "HH:mm" strings and
 *  `null` to clear the window; clients normalise before sending. */
export interface NotificationQuietHoursPatch {
  enabled: boolean;
  startHour: number;
  endHour: number;
  /** IANA timezone — the server evaluates the window in this zone. */
  timezone?: string;
}

/** GET /notifications/preferences response. `previewPolicies` is the
 *  per-category map; `previewPolicy` is the scalar user-level form —
 *  'sender_only' honestly reports a mixed posture. `masterEnabled` is the
 *  master pause sentinel (absent/true means notifications are not paused). */
export interface NotificationPreferencesResponse {
  ok: true;
  /** Per-category on/off — the GET emits every push category (default true). */
  preferences: Record<string, boolean>;
  previewPolicies?: Record<string, NotificationPreviewPolicy>;
  previewPolicy?: NotificationPreviewPolicy;
  quietHours?: {
    enabled?: boolean;
    startHour?: number;
    endHour?: number;
    start?: number | string;
    end?: number | string;
    timezone?: string;
  } | null;
  masterEnabled?: boolean;
}

/** PUT/POST /notifications/preferences body — every field optional so one
 *  slice can persist alone (the route's hasWrites check only needs one
 *  present). A scalar previewPolicy applies uniformly to every category;
 *  the record form sets categories individually. */
export interface NotificationPreferencesUpdate {
  preferences?: Record<string, boolean>;
  /** Master pause — persisted as the 'master' sentinel row. Absent leaves
   *  the stored value unchanged. */
  masterEnabled?: boolean;
  /** `null` clears the stored window. */
  quietHours?: NotificationQuietHoursPatch | null;
  previewPolicy?:
    | NotificationPreviewPolicy
    | Record<string, NotificationPreviewPolicy>;
}
