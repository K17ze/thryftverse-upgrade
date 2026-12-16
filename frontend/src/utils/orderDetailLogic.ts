import type { ThemeColors } from '../theme/ThemeContext';
import { namespaceT } from '../i18n/i18n';
import type { CommerceOrder, OrderParcelEvent } from '../services/commerceApi';
import type { TimelineEntry } from '../components/orders/OrderTrackingTimeline';
import { formatShortDateTime } from './dateFormat';
import {
  LEGACY_ORDER_STATUS_ALIASES,
  PARCEL_DELIVERY_EVENTS,
  PARCEL_EVENT_TYPES,
  PARCEL_FAILURE_EVENTS,
  PARCEL_PROGRESS_EVENTS,
  PERSISTED_ORDER_STATUSES,
  TERMINAL_STATUSES as SHARED_TERMINAL_STATUSES,
  getStatusTone as sharedStatusTone,
  normaliseOrderStatus as sharedNormaliseOrderStatus,
  parcelEventTimestamp as sharedParcelEventTimestamp,
  resolveParcelFailureKind,
} from '../../../packages/domain/orderStatus';
import type { StatusTone } from '../../../packages/domain/orderStatus';
import { resolveEtaWindow } from '../../../packages/domain/orderCapabilities';

// --- Status normalisation ---
// The vocabulary itself — which spellings are order statuses, which are carrier
// events, which tones a status earns — lives in packages/domain/orderStatus and
// is shared with the web client and the API's own classification filter. What
// this file owns is the app's projection of that vocabulary: copy keys, colours,
// and the timeline. It does not define stages of its own.

export function normaliseOrderStatus(status?: string): string {
  return sharedNormaliseOrderStatus(status ?? '');
}

/**
 * Every spelling this app will label: what the order table can hold, plus the
 * aliases it accepts on input from older rows and other feeds (documented in
 * the shared owner). A status that appears here and not there is drift, and the
 * domain parity gate fails on it.
 */
export const KNOWN_STATUSES: ReadonlySet<string> = new Set([
  ...PERSISTED_ORDER_STATUSES,
  ...LEGACY_ORDER_STATUS_ALIASES,
]);

export function isKnownStatus(normalised: string): boolean {
  return KNOWN_STATUSES.has(normalised);
}

/**
 * The label a person reads for a status. Takes the server's own spelling and
 * normalises it here: `statusKey === normaliseOrderStatus(...)` at every call
 * site is how two owners of this function drifted apart in the first place. Call
 * sites that already normalised are unaffected — normalising is idempotent.
 */
export function humaniseStatus(status: string): string {
  const normalised = normaliseOrderStatus(status);
  if (!normalised) {
    return namespaceT('orders')('status.unavailable');
  }

  // Labels live in the orders catalogue so the order surfaces read in the
  // reader's language; an unrecognised status still degrades to a
  // title-cased form of whatever the server sent.
  if (KNOWN_STATUSES.has(normalised)) {
    return namespaceT('orders')(`status.${normalised}.label`);
  }

  return normalised
    .split(' ')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function getStatusExplanation(status: string): string {
  const normalised = normaliseOrderStatus(status);
  if (!normalised) {
    return namespaceT('orders')('status.unavailableExplanation');
  }

  if (KNOWN_STATUSES.has(normalised)) {
    return namespaceT('orders')(`status.${normalised}.explanation`);
  }

  return namespaceT('orders')('status.unrecognisedExplanation');
}

export type { StatusTone };

/**
 * The tone a status earns. Until now this file kept its own table, and the two
 * tables disagreed: this one painted 'paid' as active (brand colour) while the
 * shared owner — which the order-capability projection, the chat strip and the
 * web client all read — painted it 'pending', because a paid order is waiting
 * on the seller. Same order, same state, two colours depending on which
 * surface you happened to be looking at. The shared precedence wins: 'pending'
 * means the trade is waiting on someone, which is what 'paid' is.
 *
 * Callers pass an already-normalised status; re-normalising here is idempotent
 * and keeps the owner uncallable by accident.
 */
export function getStatusTone(normalised: string): StatusTone {
  return sharedStatusTone(normalised);
}

export function resolveStatusColor(tone: StatusTone, colors: ThemeColors): string {
  switch (tone) {
    case 'success': return colors.successText;
    case 'active': return colors.brand;
    case 'danger': return colors.dangerText;
    case 'pending': return colors.warningText;
    default: return colors.textMuted;
  }
}

/** Maps a status tone to its subtle background token — replaces hex-alpha hacks. */
export function resolveStatusSubtleColor(tone: StatusTone, colors: ThemeColors): string {
  switch (tone) {
    case 'success': return colors.successSubtle;
    case 'active': return colors.brandSubtle;
    case 'danger': return colors.dangerSubtle;
    case 'pending': return colors.warningSubtle;
    default: return colors.surfaceAlt;
  }
}

// --- Date formatting ---

export function formatTimelineDate(value?: string | null): string | undefined {
  if (!value) {
    return undefined;
  }

  // An order timeline is a trade-history row, which is the case utils/dateFormat.ts documents its inline
  // timestamp format for: the reader's own language, day-first or month-first the way that language reads
  // it, grouped the way that language groups. This function built its own option list with `undefined` as
  // the locale, which is the device's locale rather than the language the app is being read in, and always
  // month-first - so a buyer reading in Deutsch saw their own order history written the American way while
  // every other history surface in the app wrote it theirs.
  //
  // What this function owns and the library does not is its contract: an absent or unreadable date means
  // the row is not rendered at all. The library returns an empty string for a value it cannot read, so the
  // empty string is converted back to undefined rather than becoming a timeline entry with no date on it.
  return formatShortDateTime(value) || undefined;
}

// --- Terminal status check ---

/** The same set the shared owner and the API history filter use. */
export const TERMINAL_STATUSES: ReadonlySet<string> = SHARED_TERMINAL_STATUSES;

export function isTerminalStatus(normalised: string): boolean {
  return SHARED_TERMINAL_STATUSES.has(normalised);
}

// --- Parcel event display ---
// The carrier facts themselves — which event types exist, which are progress,
// delivery or failure, where a row's timestamp comes from, and what a discrete
// lost/damaged really means — are owned by packages/domain/orderStatus and read
// from there. What this file owns is the copy key for a carrier fact.

export function getParcelEventDisplay(
  event: Pick<OrderParcelEvent, 'eventType' | 'payload'>
): { label: string; subtitle: string } {
  const t = namespaceT('orders');
  const failureKind = resolveParcelFailureKind(event);
  const eventKey = failureKind ?? event.eventType;
  // A row this app has no words for is described as what it is — a carrier
  // update — rather than being given an invented status. Unknown copy is a
  // translation gap, not a licence to guess.
  const suffix = PARCEL_EVENT_TYPES.has(eventKey) ? eventKey : 'carrier_update';
  return {
    label: t(`tracking.event.${suffix}.label`),
    subtitle: t(`tracking.event.${suffix}.subtitle`),
  };
}

// --- Timeline semantic keys ---

/**
 * The identity space a timeline deduplicates across, and it is deliberately not
 * either vocabulary. A buyer's timeline interleaves two kinds of fact — what
 * the trade did (order statuses, resolution rows) and what the carrier said
 * (parcel events) — and a row must not be printed twice because both sources
 * describe the same moment. So the merge keys span both: 'shipped' from the
 * order row and 'in_transit' from a carrier row are the same event on a
 * timeline, while 'handoff_asserted' stays its own row because a seller's claim
 * and a carrier's confirmation are not the same fact. These keys exist only
 * here; they are not stages anything else may branch on.
 */
export type TimelineSemanticKey =
  | 'created'
  | 'paid'
  | 'shipped'
  | 'picked_up'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'collection_confirmed'
  | 'delivery_failed'
  | 'lost'
  | 'damaged'
  | 'returned'
  | 'cancelled'
  | 'refunded'
  | 'refunding'
  | 'completed'
  | 'processing'
  | 'preparing'
  | 'issue_reported'
  | 'review_submitted'
  | 'dispatch_sla_breach'
  | 'handoff_asserted'
  | 'unknown';

export const PARCEL_EVENT_SEMANTIC_KEY: Record<OrderParcelEvent['eventType'], TimelineSemanticKey> = {
  picked_up: 'picked_up',
  in_transit: 'in_transit',
  out_for_delivery: 'out_for_delivery',
  delivered: 'delivered',
  collection_confirmed: 'collection_confirmed',
  delivery_failed: 'delivery_failed',
  lost: 'lost',
  damaged: 'damaged',
  returned: 'returned',
  // Own key — a seller assertion must never collapse into the
  // carrier-confirmed 'shipped' semantic.
  handoff_asserted: 'handoff_asserted',
};

export function getStatusSemanticKey(normalisedStatus: string): TimelineSemanticKey {
  const map: Record<string, TimelineSemanticKey> = {
    'created': 'created',
    'paid': 'paid',
    'processing': 'processing',
    'preparing': 'preparing',
    'shipped': 'shipped',
    'in transit': 'in_transit',
    'out for delivery': 'out_for_delivery',
    'delivered': 'delivered',
    'completed': 'completed',
    'cancelled': 'cancelled',
    'refunded': 'refunded',
    'refunding': 'refunding',
    'delivery failed': 'delivery_failed',
    'returned': 'returned',
  };

  return map[normalisedStatus] ?? 'unknown';
}

// --- Parcel event timestamp ---

export function parcelEventTimestamp(event: OrderParcelEvent): number {
  return sharedParcelEventTimestamp(event);
}

// --- Timeline builder ---

export interface TimelineExtras {
  hasOpenResolution?: boolean;
  hasReview?: boolean;
  /** TRUE when the order's review row is platform-generated feedback — the
   * buyer never submitted a review before the feedback window elapsed.
   * The timeline renders truthful copy ("Left automatically — no review
   * submitted") instead of "You reviewed this order." */
  reviewIsAuto?: boolean;
  /** Review row timestamp — the auto-feedback write time, or the buyer's
   * submission time for a manual review. */
  reviewCreatedAt?: string | null;
  /** Recorded seller dispatch-SLA breach flag (order_sla_breaches). */
  slaBreach?: { breachType: string; shipBy: string; detectedAt: string } | null;
  deliveredAt?: string | null;
}

export function buildTimelineEntries(
  normalisedStatus: string,
  order: CommerceOrder | null,
  parcelEvents: OrderParcelEvent[],
  extras?: TimelineExtras
): TimelineEntry[] {
  const t = namespaceT('orders');
  const entries: TimelineEntry[] = [];
  const represented = new Set<TimelineSemanticKey>();

  entries.push({
    id: 'created',
    label: t('timeline.created.label'),
    subtitle: t('timeline.created.subtitle'),
    date: formatTimelineDate(order?.createdAt),
    state: 'completed',
  });
  represented.add('created');

  // 'refunding' is payment-proven: a refund can only exist on an order
  // whose payment was captured.
  const paymentProvenStatuses: TimelineSemanticKey[] = [
    'paid', 'processing', 'preparing', 'shipped', 'in_transit',
    'out_for_delivery', 'delivered', 'completed', 'refunded', 'refunding',
    'returned', 'delivery_failed',
  ];
  const currentSemanticKey = getStatusSemanticKey(normalisedStatus);

  if (paymentProvenStatuses.includes(currentSemanticKey)) {
    entries.push({
      id: 'paid',
      label: t('timeline.paid.label'),
      subtitle: t('timeline.paid.subtitle'),
      date: formatTimelineDate(order?.paidAt),
      state: 'completed',
    });
    represented.add('paid');
  }

  const hasShippedParcelEvent = parcelEvents.some((e) => PARCEL_PROGRESS_EVENTS.has(e.eventType));
  if (order?.shippedAt && !hasShippedParcelEvent) {
    entries.push({
      id: 'shipped',
      label: t('timeline.shipped.label'),
      subtitle: t('timeline.shipped.subtitle'),
      date: formatTimelineDate(order.shippedAt),
      state: 'completed',
    });
    represented.add('shipped');
  }

  const sortedEvents = [...parcelEvents].sort(
    (a, b) => parcelEventTimestamp(a) - parcelEventTimestamp(b)
  );

  for (const event of sortedEvents) {
    const display = getParcelEventDisplay(event);
    const semanticKey = PARCEL_EVENT_SEMANTIC_KEY[event.eventType];
    entries.push({
      id: `parcel_${event.id}`,
      label: display.label,
      subtitle: display.subtitle,
      date: formatTimelineDate(event.occurredAt ?? event.receivedAt),
      // Which carrier facts are failures is the owner's answer, not this
      // function's guess about which strings look bad.
      state: PARCEL_FAILURE_EVENTS.has(event.eventType) ? 'failure' : 'completed',
    });
    represented.add(semanticKey);
  }

  const hasDeliveredParcelEvent = parcelEvents.some((e) => PARCEL_DELIVERY_EVENTS.has(e.eventType));
  if (order?.deliveredAt && !hasDeliveredParcelEvent) {
    entries.push({
      id: 'delivered',
      label: t('timeline.delivered.label'),
      subtitle: t('timeline.delivered.subtitle'),
      date: formatTimelineDate(order.deliveredAt),
      state: 'completed',
    });
    represented.add('delivered');
  }

  if (normalisedStatus !== 'created' && !represented.has(currentSemanticKey)) {
    const isFailure =
      currentSemanticKey === 'delivery_failed' ||
      currentSemanticKey === 'returned' ||
      currentSemanticKey === 'cancelled' ||
      currentSemanticKey === 'refunded';
    const isTerminal = isTerminalStatus(normalisedStatus);
    entries.push({
      id: 'current_status',
      label: humaniseStatus(normalisedStatus),
      subtitle: getStatusExplanation(normalisedStatus),
      date: formatTimelineDate(order?.updatedAt),
      state: isFailure ? 'failure' : isTerminal ? 'completed' : 'active',
    });
    represented.add(currentSemanticKey);
  }

  if (extras?.hasOpenResolution && !represented.has('issue_reported')) {
    entries.push({
      id: 'issue_reported',
      label: t('timeline.issueReported.label'),
      subtitle: t('timeline.issueReported.subtitle'),
      state: 'active',
    });
    represented.add('issue_reported');
  }

  if (extras?.hasReview && !represented.has('review_submitted')) {
    entries.push({
      id: 'review_submitted',
      label: t(extras.reviewIsAuto ? 'timeline.reviewAuto.label' : 'timeline.reviewManual.label'),
      subtitle: extras.reviewIsAuto
        ? t('timeline.reviewAuto.subtitle')
        : t('timeline.reviewManual.subtitle'),
      date: formatTimelineDate(extras?.reviewCreatedAt ?? extras?.deliveredAt),
      state: 'completed',
    });
    represented.add('review_submitted');
  }

  if (extras?.slaBreach && !represented.has('dispatch_sla_breach')) {
    entries.push({
      id: 'dispatch_sla_breach',
      label: t('timeline.slaBreach.label'),
      subtitle: t('timeline.slaBreach.subtitle'),
      date: formatTimelineDate(extras.slaBreach.detectedAt),
      state: 'failure',
    });
    represented.add('dispatch_sla_breach');
  }

  return entries;
}

// --- Checkout-hold notice resolution ---

/**
 * The hold-liveness rule on its own, for a surface that renders a checkout hold
 * without an order-status context (the checkout screen). `resolveOrderHoldNotice`
 * below is this same rule behind the unpaid-order gate, so the two surfaces
 * answer from one implementation rather than two readings of one column.
 *
 * - 'converted' means the hold became the sale — nothing to show.
 * - 'expired'/'cancelled' are server-released holds: they read as lapsed even
 *   if no clock has caught the deadline yet.
 * - `reservationExpired` is the server's own answer to "has this hold's deadline
 *   passed", computed by the database that stores the column and enforced by the
 *   pay path (410 CHECKOUT_RESERVATION_EXPIRED). It decides: the same instant
 *   asked of the server and of the device can give different answers, and only
 *   one of them is the answer the API acts on. A device reading a lapsed hold as
 *   live offers Pay on an order the server will refuse; a device reading a live
 *   hold as lapsed tells the buyer their chance has gone while it is open.
 * - `clockState` is the fallback for payloads that carry no server answer
 *   (older backends): the device's reading of the same deadline, used as a
 *   display approximation and never as truth about the hold.
 */
export function resolveHoldLiveness(
  reservationStatus: 'active' | 'converted' | 'expired' | 'cancelled' | null | undefined,
  reservationExpired: boolean | null | undefined,
  clockState: 'held' | 'lapsed' | null | undefined,
): 'held' | 'lapsed' | null {
  if (reservationStatus === 'converted') return null;
  if (reservationStatus === 'expired' || reservationStatus === 'cancelled') {
    return 'lapsed';
  }
  if (reservationExpired === true) return 'lapsed';
  if (reservationExpired === false) return 'held';
  return clockState ?? null;
}

/**
 * Decides what the order hold notice says. Returns null when no notice should
 * render.
 *
 * - Only an unpaid ('created') order can have a live hold.
 * - Beyond that gate this is `resolveHoldLiveness`, unchanged.
 */
export function resolveOrderHoldNotice(
  normalisedStatus: string,
  reservationStatus: 'active' | 'converted' | 'expired' | 'cancelled' | null | undefined,
  reservationExpired: boolean | null | undefined,
  clockState: 'held' | 'lapsed' | null | undefined,
): 'held' | 'lapsed' | null {
  if (normaliseOrderStatus(normalisedStatus) !== 'created') return null;
  return resolveHoldLiveness(reservationStatus, reservationExpired, clockState);
}

// --- Escrow release facts on the order surface ---

/**
 * The set of things this app is allowed to say about money that is still held
 * for the seller. Both order surfaces render from this set: `EscrowBanner` for a
 * paid or shipped order, `InspectionBanner` for a delivered one.
 *
 * The facts come from GET /orders/:orderId, which projects them in the same
 * statement that loads the order (backend src/lib/escrowRelease.ts) — the same
 * definition the seller's earnings read projects and the same window test the
 * escrow release sweep acts on. Before that, both banners compared the stated
 * instant against the phone's clock and drew their own conclusions from the
 * order status, so the same order could be "released in 2 days" to one device
 * and past its window to another, and the sentence that appeared was chosen by
 * `normalisedStatus` rather than by anything about the money.
 *
 * - 'awaiting_delivery': paid or shipped. The release requires a *delivered*
 *  order (the sweep pays out on `status = 'delivered'`), which is why the old
 *  wording "funds are held until the seller dispatches" was wrong: dispatch is
 *  not the condition money moves on.
 * - 'confirm_to_release': delivered with no scheduled release stated. Buyer
 *  confirmation is the path that releases it, and no date may be named.
 * - 'protection_window': delivered, window still open, and the stated instant is
 *  the moment the surface may name.
 * - 'window_closed': the window the sweep waits for has ended. This outranks a
 *  stated 'protection_window' reason, because it is the stronger claim — it names
 *  what happens next.
 * - 'unspecified': the read stated nothing, or stated something this app does
 *  not know. A generic line, never an invented cause. A delivery that failed is
 *  'unspecified' here on purpose: its explanation belongs to the parcel-failure
 *  surface, not to a banner about money.
 *
 * Money already released is `null`: nothing to say, and the timeline already
 * carries the date. Absence is never coerced to 'not held' — an unstated hold is
 * still a hold the buyer was told about.
 */
export type EscrowReleaseState =
  | 'awaiting_delivery'
  | 'confirm_to_release'
  | 'protection_window'
  | 'window_closed'
  | 'unspecified';

export interface EscrowReleaseFacts {
  /** moneyProjection.escrowState — the backend rung, passed through unchanged. */
  escrowState?: string | null;
  /** moneyProjection.releaseWindowClosed — the release sweep's window test. */
  releaseWindowClosed?: boolean | null;
  /** moneyProjection.releasedAt — stated release means the money is with the seller. */
  releasedAt?: string | null;
}

/**
 * Decides which of those statements the read actually supports. Returns null when
 * nothing should render. The server's answer wins wherever it exists; the rung
 * vocabulary is not re-derived here, and an unrecognised value lands on the
 * generic line.
 */
export function resolveEscrowReleaseState(
  facts: EscrowReleaseFacts | null | undefined,
): EscrowReleaseState | null {
  const releasedAt = typeof facts?.releasedAt === 'string' && facts.releasedAt.trim() !== ''
    ? facts.releasedAt
    : null;
  const stated = typeof facts?.escrowState === 'string' ? facts.escrowState.trim() : '';
  if (releasedAt !== null || stated === 'released') return null;
  if (facts?.releaseWindowClosed === true) return 'window_closed';
  switch (stated) {
    case 'awaiting_delivery':
      return 'awaiting_delivery';
    case 'release_not_scheduled':
      return 'confirm_to_release';
    case 'protection_window':
      return 'protection_window';
    default:
      return 'unspecified';
  }
}

/**
 * A 'protection_window' line only names a date the read stated. Without
 * `estimatedReleaseAt` there is no deadline to promise, and the honest render is
 * the generic line rather than a date invented from `delivered_at`.
 */
export function escrowProtectionWindowDate(
  state: EscrowReleaseState | null,
  estimatedReleaseAt: string | null | undefined,
): string | null {
  if (state !== 'protection_window') return null;
  if (typeof estimatedReleaseAt !== 'string' || estimatedReleaseAt.trim() === '') return null;
  if (Number.isNaN(new Date(estimatedReleaseAt).getTime())) return null;
  return estimatedReleaseAt;
}

// --- Receipt "what happens next" ---

export type ReceiptNextStep = 'pay' | 'dispatch' | 'deliver' | 'confirm_review';

/**
 * The forward path a receipt can truthfully promise for a non-terminal
 * order. 'created' leads with payment (the seller will not dispatch an
 * unpaid order); transit statuses lead with delivery, not a dispatch that
 * already happened. 'refunding', carrier-failure, terminal and unknown
 * statuses resolve to null — the receipt must not present a seller-
 * dispatch pipeline for an order that is not on one.
 */
export function resolveReceiptNextSteps(
  normalisedStatus: string
): { steps: ReceiptNextStep[]; activeIndex: number } | null {
  switch (normalisedStatus) {
    case 'created':
      return { steps: ['pay', 'dispatch', 'deliver', 'confirm_review'], activeIndex: 0 };
    case 'paid':
    case 'processing':
    case 'preparing':
      return { steps: ['dispatch', 'deliver', 'confirm_review'], activeIndex: 0 };
    case 'shipped':
    case 'in transit':
    case 'out for delivery':
      return { steps: ['deliver', 'confirm_review'], activeIndex: 0 };
    default:
      return null;
  }
}

// --- Review eligibility timestamp ---

/**
 * Computes the timestamp (ms) at which a buyer becomes eligible to review
 * an order. Prefers a server-derived `reviewEligibleAt`; falls back to
 * `deliveredAt + eligibleHours` (default 72h). Returns null when no
 * delivery timestamp is available.
 */
export function computeReviewEligibleAtMs(
  order: CommerceOrder | null,
  eligibleHours = 72
): number | null {
  if (!order) return null;
  const serverEligible = (order as any)?.reviewEligibleAt;
  if (serverEligible) {
    const ms = new Date(serverEligible).getTime();
    if (Number.isFinite(ms)) return ms;
  }
  const deliveredAt = order.deliveredAt;
  if (!deliveredAt) return null;
  const ms = new Date(deliveredAt).getTime();
  if (!Number.isFinite(ms)) return null;
  return ms + eligibleHours * 60 * 60 * 1000;
}

/**
 * The auto-feedback horizon the review-defer disclosure states, in epoch ms —
 * or null when nothing may be disclosed.
 *
 * The horizon itself is the order read's `autoFeedbackAt`, projected by the
 * backend from the auto-feedback sweep's own rule (backend
 * lib/autoFeedback.ts — the same anchor, window and no-review guard the
 * sweep evaluates). This resolver adds only the rendering gates, and they
 * fail closed:
 *
 *  - no order, no stated horizon, or an unparseable one → nothing to say;
 *  - a review row already exists (buyer-authored or platform-generated) →
 *    the horizon is spent; the review, not a warning about it, is the story;
 *  - a horizon in the past → a disclosure is a pre-warning, and it only
 *    reads as one while the date is still ahead. A past horizon with no
 *    review is the sweep's backlog or a deferred rail — the copy would be
 *    noise, and the review row when it lands is the truth.
 *
 * The client never computes the horizon from `deliveredAt`: the window lives
 * in backend policy (config.autoFeedbackWindowDays), and a client-side guess
 * is exactly the fabricated trust signal §37.5 forbids.
 */
export function resolveAutoFeedbackNoticeMs(
  order: CommerceOrder | null | undefined,
  hasAnyReview: boolean,
  nowMs: number,
): number | null {
  if (!order || hasAnyReview) return null;
  const stated = order.autoFeedbackAt;
  if (!stated) return null;
  const ms = new Date(stated).getTime();
  if (!Number.isFinite(ms)) return null;
  if (ms <= nowMs) return null;
  return ms;
}

// --- ETA window formatting from fulfilment snapshot ---

/**
 * Formats a human-readable ETA window ("2–3 days", "1 day") from a fulfilment
 * snapshot's min/max day fields. Returns null when neither is present.
 *
 * The window itself is resolved by `resolveEtaWindow` in
 * packages/domain/orderCapabilities — the same rule the seller-fulfilment panel,
 * the order capabilities projection and the web client use. Only the wording is
 * local here: `orders.eta.window.*`, the ETA vocabulary every supported locale
 * carries. This function used to decide single-vs-range on its own, which is how
 * the app ended up with three different answers for one order.
 */
export function formatEtaWindowFromSnapshot(
  snapshot: { etaMinDays: number | null; etaMaxDays: number | null } | null | undefined
): string | null {
  const window = resolveEtaWindow({
    minDays: snapshot?.etaMinDays,
    maxDays: snapshot?.etaMaxDays,
  });
  if (!window) return null;
  const t = namespaceT('orders');
  return window.kind === 'range'
    ? t('eta.window.range', { min: window.minDays, max: window.maxDays })
    : t('eta.window.day', { count: window.days });
}

// --- Estimated delivery date parsing ---

/**
 * Parses the server-derived `estimatedDeliveryAt` ISO string on an order
 * into a Date. Returns null when absent or invalid. The client must not
 * invent a delivery date — it only formats the server value.
 */
export function parseEstimatedDeliveryDate(
  order: CommerceOrder | null
): Date | null {
  if (!order) return null;
  const serverEta = (order as any)?.estimatedDeliveryAt;
  if (!serverEta) return null;
  const d = new Date(serverEta);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

// --- Stale tracking detection ---

// --- Package summary formatting ---

/**
 * Formats a compact package summary (weight · dimensions) from a
 * fulfilment snapshot's parcel profile. Returns null when no profile data
 * is available.
 */
export function formatPackageSummary(
  snapshot: { parcelProfile: { maxWeightKg: number | null; maxLengthCm: number | null } | null } | null | undefined
): string | null {
  if (!snapshot) return null;
  const profile = snapshot.parcelProfile;
  if (!profile) return null;
  const parts: string[] = [];
  if (profile.maxWeightKg != null) {
    parts.push(profile.maxWeightKg < 1
      ? `${Math.round(profile.maxWeightKg * 1000)}g`
      : `${profile.maxWeightKg}kg`);
  }
  if (profile.maxLengthCm != null) {
    parts.push(`≤${profile.maxLengthCm}cm`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}
