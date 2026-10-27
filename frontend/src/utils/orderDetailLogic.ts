import type { ThemeColors } from '../theme/ThemeContext';
import { t } from '../i18n';
import type { CommerceOrder, OrderParcelEvent } from '../services/commerceApi';
import type { TimelineEntry } from '../components/orders/OrderTrackingTimeline';
import { formatShortDateTime } from './dateFormat';

// --- Status normalisation ---

export function normaliseOrderStatus(status?: string): string {
  return (status ?? '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

export const KNOWN_STATUSES = new Set([
  'created',
  'paid',
  'processing',
  'preparing',
  'shipped',
  'in transit',
  'out for delivery',
  'delivered',
  'completed',
  'cancelled',
  'refunded',
  'refunding',
  'delivery failed',
  'returned',
]);

export function isKnownStatus(normalised: string): boolean {
  return KNOWN_STATUSES.has(normalised);
}

export function humaniseStatus(normalised: string): string {
  if (!normalised) {
    return 'Status unavailable';
  }

  const map: Record<string, string> = {
    'created': 'Awaiting payment',
    'paid': 'Paid',
    'processing': 'Processing',
    'preparing': 'Preparing',
    'shipped': 'Shipped',
    'in transit': 'In transit',
    'out for delivery': 'Out for delivery',
    'delivered': 'Delivered',
    'completed': 'Completed',
    'cancelled': 'Cancelled',
    'refunded': 'Refunded',
    'refunding': 'Refund in progress',
    'delivery failed': 'Delivery failed',
    'returned': 'Returned',
  };

  if (map[normalised]) {
    return map[normalised];
  }

  return normalised
    .split(' ')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function getStatusExplanation(normalised: string): string {
  if (!normalised) {
    return 'The current status of this order is unavailable.';
  }

  const map: Record<string, string> = {
    'created': 'Payment has not been confirmed yet.',
    'paid': 'Payment has been confirmed. The seller has been notified.',
    'processing': 'The order is being processed.',
    'preparing': 'The seller is preparing the item.',
    'shipped': 'The parcel has been dispatched.',
    'in transit': 'The carrier has your parcel.',
    'out for delivery': 'The parcel is out for delivery today.',
    'delivered': 'Delivery has been confirmed.',
    'completed': 'This order is complete.',
    'cancelled': 'This order was cancelled.',
    'refunded': 'This order was refunded.',
    'refunding': 'A refund is in progress for this order. The outcome will update automatically.',
    'delivery failed': 'The carrier could not complete delivery.',
    'returned': 'The parcel was returned to the sender.',
  };

  if (map[normalised]) {
    return map[normalised];
  }

  return 'The current status of this order is not fully recognised.';
}

export type StatusTone = 'pending' | 'active' | 'success' | 'danger' | 'muted';

export function getStatusTone(normalised: string): StatusTone {
  if (normalised === 'created') return 'pending';
  if (normalised === 'paid' || normalised === 'processing' || normalised === 'preparing') return 'active';
  if (normalised === 'shipped' || normalised === 'in transit' || normalised === 'out for delivery') return 'active';
  if (normalised === 'delivered' || normalised === 'completed') return 'success';
  if (normalised === 'refunding') return 'pending';
  if (normalised === 'cancelled' || normalised === 'refunded' || normalised === 'delivery failed' || normalised === 'returned') return 'danger';
  return 'muted';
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

export const TERMINAL_STATUSES = new Set([
  'delivered',
  'completed',
  'cancelled',
  'refunded',
  'returned',
]);

export function isTerminalStatus(normalised: string): boolean {
  return TERMINAL_STATUSES.has(normalised);
}

// --- Parcel event display ---

/**
 * The discrete carrier-reported failure kind for a parcel event.
 * 'lost'/'damaged' are carrier facts (audit R40): rows ingested before the
 * ingestion path admitted the discrete event_type carry the truth on
 * `payload.carrierEventType` under event_type 'delivery_failed'; newer
 * writes use the dedicated event types (migration 325).
 */
export function resolveParcelFailureKind(
  event: Pick<OrderParcelEvent, 'eventType' | 'payload'>
): 'lost' | 'damaged' | null {
  if (event.eventType === 'lost' || event.eventType === 'damaged') {
    return event.eventType;
  }

  if (event.eventType === 'delivery_failed') {
    const carrierEventType = event.payload?.carrierEventType;
    if (carrierEventType === 'lost' || carrierEventType === 'damaged') {
      return carrierEventType;
    }
  }

  return null;
}

export function getParcelEventDisplay(
  event: Pick<OrderParcelEvent, 'eventType' | 'payload'>
): { label: string; subtitle: string } {
  const failureKind = resolveParcelFailureKind(event);
  if (failureKind === 'lost') {
    return {
      label: t('orderDetail.tracking.event.lost.label'),
      subtitle: t('orderDetail.tracking.event.lost.subtitle'),
    };
  }
  if (failureKind === 'damaged') {
    return {
      label: t('orderDetail.tracking.event.damaged.label'),
      subtitle: t('orderDetail.tracking.event.damaged.subtitle'),
    };
  }

  const eventType = event.eventType;
  switch (eventType) {
    case 'picked_up':
      return { label: 'Picked up', subtitle: 'Carrier collected the parcel from the seller.' };
    case 'in_transit':
      return { label: 'In transit', subtitle: 'Parcel is moving through the carrier network.' };
    case 'out_for_delivery':
      return { label: 'Out for delivery', subtitle: 'Parcel is out for delivery today.' };
    case 'delivered':
      return { label: 'Delivered', subtitle: 'Delivery confirmed.' };
    case 'collection_confirmed':
      return { label: 'Collection confirmed', subtitle: 'Collection has been confirmed.' };
    case 'delivery_failed':
      return { label: 'Delivery failed', subtitle: 'Carrier attempted delivery but could not complete it.' };
    case 'returned':
      return { label: 'Returned', subtitle: 'Parcel is being returned to the sender.' };
    case 'handoff_asserted':
      // A seller assertion, not carrier evidence — honest attribution so
      // the buyer doesn't read it as a verified carrier scan.
      return { label: 'Dropped off (seller reported)', subtitle: 'The seller marked the parcel as handed to the carrier — awaiting the first carrier scan.' };
    default:
      return { label: 'Carrier update', subtitle: 'Carrier event received.' };
  }
}

// --- Timeline semantic keys ---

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
  const value = event.occurredAt ?? event.receivedAt;
  const timestamp = Date.parse(value);

  return Number.isFinite(timestamp)
    ? timestamp
    : Number.MAX_SAFE_INTEGER;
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
  const entries: TimelineEntry[] = [];
  const represented = new Set<TimelineSemanticKey>();

  entries.push({
    id: 'created',
    label: 'Order created',
    subtitle: 'The order was placed.',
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
      label: 'Payment confirmed',
      subtitle: 'Payment has been confirmed.',
      date: formatTimelineDate(order?.paidAt),
      state: 'completed',
    });
    represented.add('paid');
  }

  const hasShippedParcelEvent = parcelEvents.some(
    (e) => e.eventType === 'picked_up' || e.eventType === 'in_transit'
  );
  if (order?.shippedAt && !hasShippedParcelEvent) {
    entries.push({
      id: 'shipped',
      label: 'Shipped',
      subtitle: 'The parcel has been dispatched.',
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
    const isFailure =
      event.eventType === 'delivery_failed'
      || event.eventType === 'returned'
      || event.eventType === 'lost'
      || event.eventType === 'damaged';
    const semanticKey = PARCEL_EVENT_SEMANTIC_KEY[event.eventType];
    entries.push({
      id: `parcel_${event.id}`,
      label: display.label,
      subtitle: display.subtitle,
      date: formatTimelineDate(event.occurredAt ?? event.receivedAt),
      state: isFailure ? 'failure' : 'completed',
    });
    represented.add(semanticKey);
  }

  const hasDeliveredParcelEvent = parcelEvents.some(
    (e) => e.eventType === 'delivered' || e.eventType === 'collection_confirmed'
  );
  if (order?.deliveredAt && !hasDeliveredParcelEvent) {
    entries.push({
      id: 'delivered',
      label: 'Delivered',
      subtitle: 'Delivery has been confirmed.',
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
      label: 'Issue reported',
      subtitle: 'A support request is open for this order. Funds remain held in escrow.',
      state: 'active',
    });
    represented.add('issue_reported');
  }

  if (extras?.hasReview && !represented.has('review_submitted')) {
    entries.push({
      id: 'review_submitted',
      label: extras.reviewIsAuto ? 'Automatic feedback' : 'Review submitted',
      subtitle: extras.reviewIsAuto
        ? 'Left automatically — no review was submitted within the feedback window.'
        : 'You reviewed this order.',
      date: formatTimelineDate(extras?.reviewCreatedAt ?? extras?.deliveredAt),
      state: 'completed',
    });
    represented.add('review_submitted');
  }

  if (extras?.slaBreach && !represented.has('dispatch_sla_breach')) {
    entries.push({
      id: 'dispatch_sla_breach',
      label: 'Dispatch deadline missed',
      subtitle: 'The seller did not dispatch by the ship-by date. A service-level flag was recorded.',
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

// --- ETA window formatting from fulfilment snapshot ---

/**
 * Formats a human-readable ETA window (e.g. "2–3 days", "1 day") from a
 * fulfilment snapshot's min/max day fields. Returns null when neither is
 * present.
 */
export function formatEtaWindowFromSnapshot(
  snapshot: { etaMinDays: number | null; etaMaxDays: number | null } | null | undefined
): string | null {
  if (!snapshot) return null;
  const min = snapshot.etaMinDays;
  const max = snapshot.etaMaxDays;
  if (min == null && max == null) return null;
  if (min != null && max != null && min !== max) {
    return `${min}–${max} days`;
  }
  const single = min ?? max;
  if (single == null) return null;
  return `${single} day${single === 1 ? '' : 's'}`;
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

/**
 * Determines whether the latest parcel event is stale (> 48h old) while the
 * order is still in a transit state. Used to surface a "tracking may be
 * delayed" warning to the buyer.
 */
export function isStaleTrackingEvent(
  latestParcelEvent: OrderParcelEvent | null,
  normalisedStatus: string,
  staleThresholdHours = 48
): boolean {
  if (!latestParcelEvent) return false;
  if (
    normalisedStatus !== 'shipped' &&
    normalisedStatus !== 'in transit' &&
    normalisedStatus !== 'out for delivery'
  ) {
    return false;
  }
  const lastTime = latestParcelEvent.occurredAt ?? latestParcelEvent.receivedAt;
  const lastMs = new Date(lastTime).getTime();
  if (Number.isNaN(lastMs)) return false;
  const hoursSince = (Date.now() - lastMs) / (60 * 60 * 1000);
  return hoursSince > staleThresholdHours;
}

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
