export type OrderClassification =
  | 'needs_action'
  | 'active'
  | 'completed'
  | 'cancelled'
  | 'unknown';

import type { ThemeColors } from '../../theme/ThemeContext';
import { RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES, sellerReturnAction } from '../../utils/returnCase';
import type { ReturnCaseStatus } from '../../services/returnsApi';
import { namespaceT } from '../../i18n/i18n';

export type OrderRole = 'buyer' | 'seller';

export type StatusTone = 'pending' | 'active' | 'success' | 'danger' | 'muted';

export function normaliseOrderStatus(status: string): string {
  return status
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

const NEEDS_ACTION_BUYER_STATUSES = new Set(['created']);
const NEEDS_ACTION_SELLER_STATUSES = new Set(['paid']);
const ACTIVE_STATUSES = new Set([
  'created', 'paid', 'processing', 'preparing',
  'shipped', 'in transit', 'out for delivery',
  // Carrier-failure states stay Active — the shipment failed but money is
  // still in flight and the order needs resolution. Mirrors the backend
  // classification set; burying them in history would hide live money.
  'delivery failed', 'returned',
]);
const COMPLETED_STATUSES = new Set(['delivered', 'completed']);
// 'refunding' groups with the cancelled bucket — the backend history filter
// does the same — but it is NOT terminal: the provider outcome is still
// resolving, so the UI shows it as pending money, not a settled loss.
const CANCELLED_STATUSES = new Set(['cancelled', 'refunded', 'refunding']);
const TERMINAL_STATUSES = new Set([
  'delivered', 'completed', 'cancelled', 'refunded', 'returned',
]);

// In-transit statuses where the parcel is moving through the carrier network.
// For these, the buyer's primary action is tracking — NOT confirming receipt
// (which releases escrowed funds and is a high-consequence action).
const IN_TRANSIT_STATUSES = new Set([
  'shipped', 'in transit', 'out for delivery',
]);

// Carrier-failure statuses — the parcel is not moving toward the buyer but
// the tracking trail remains the authoritative evidence both parties need.
const CARRIER_FAILURE_STATUSES = new Set(['delivery failed', 'returned']);

export function classifyOrder(status: string): OrderClassification {
  const key = normaliseOrderStatus(status);
  if (CANCELLED_STATUSES.has(key)) return 'cancelled';
  if (COMPLETED_STATUSES.has(key)) return 'completed';
  if (ACTIVE_STATUSES.has(key)) return 'active';
  return 'unknown';
}

export function isTerminalStatus(status: string): boolean {
  return TERMINAL_STATUSES.has(normaliseOrderStatus(status));
}

export function isCancelledStatus(status: string): boolean {
  const key = normaliseOrderStatus(status);
  return key === 'cancelled' || key === 'refunded' || key === 'refunding';
}

export function needsBuyerAction(status: string): boolean {
  return NEEDS_ACTION_BUYER_STATUSES.has(normaliseOrderStatus(status));
}

export function needsSellerAction(status: string): boolean {
  return NEEDS_ACTION_SELLER_STATUSES.has(normaliseOrderStatus(status));
}

/** Who an open return case on the order is waiting on (server-derived). */
export type ReturnCaseAwaiting = 'seller' | 'buyer' | null;

export function needsAction(
  status: string,
  role: OrderRole,
  returnCaseAwaiting: ReturnCaseAwaiting = null,
  returnCaseEvidenceRequested: boolean = false,
): boolean {
  // A return case waiting on the viewer is their work whatever the order's
  // own status - mirrors the backend needs_action predicate, so a page-scoped
  // fallback count agrees with the server count.
  if (returnCaseAwaiting === role) return true;
  // And so is a case that has asked the viewer for evidence it has not been
  // given, even though the decision on it still belongs to the other side.
  // Mirrors returnCaseOwesBuyerWorkSql, which composes exactly this for the
  // buyer and leaves the seller's side as the awaiting-party rule alone.
  if (role === 'buyer' && returnCaseEvidenceRequested === true) return true;
  return role === 'buyer'
    ? needsBuyerAction(status)
    : needsSellerAction(status);
}

/**
 * The one line a list row says about a return case that is waiting on the
 * viewer. The seller is told when the buyer can escalate - the date is the
 * reason to answer now; the buyer is told the decision is theirs. A case
 * waiting on the other party says nothing here: "Resolution in progress"
 * already covers it, and the viewer has nothing to do.
 *
 * The seller's line is additionally gated by `sellerReturnAction`, the client
 * mirror of the moves this case actually permits them. The server's
 * `returnCaseAwaitingPartySql` counts 'remedy_accepted' as waiting on the seller,
 * and that is true in the sense that the money has not moved - but executing the
 * refund requires operator or admin authority (routes/refunds.ts:712), so there is
 * nothing the seller can be told to do about it. A row that says "Return waiting
 * on you" in a state where the reader has no move is a row blaming them for
 * someone else's step, and the row already states the case's actual state.
 *
 * A request for more evidence is the one thing a row states for a viewer the case is *not*
 * waiting on for its decision. `awaiting` says the seller still owes the answer; the request says
 * the buyer owes an attachment first, and those are two facts about one case rather than one fact
 * twice - which is why this is checked on its own terms before the awaiting gate, not folded into
 * it. The seller keeps the deadline line unchanged, because asking for evidence is not an answer
 * to the request they were asked for and their window is still running. The buyer's line is gated
 * by the same bound the server's predicate uses (RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES): a row
 * may only offer the reader a step the case can still take.
 */
export function returnCaseActionLine(input: {
  role: OrderRole;
  awaiting: ReturnCaseAwaiting;
  status: string | null;
  respondBy: string | null;
  evidenceRequested?: boolean;
  now?: number;
  formatDate: (iso: string) => string;
}): { text: string; overdue: boolean } | null {
  if (
    input.role === 'buyer'
    && input.evidenceRequested === true
    && typeof input.status === 'string'
    && RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES.has(input.status as ReturnCaseStatus)
  ) {
    return { text: 'Add the evidence the seller asked for', overdue: false };
  }
  if (!input.awaiting || input.awaiting !== input.role) return null;
  if (input.role === 'buyer') {
    return { text: 'Return offer — accept or decline', overdue: false };
  }
  if (typeof input.status !== 'string' || !sellerReturnAction(input.status as ReturnCaseStatus)) {
    return null;
  }
  const verb = input.status === 'requested' || input.status === 'evidence_review'
    ? 'Respond to return'
    : 'Return waiting on you';
  if (!input.respondBy) return { text: verb, overdue: false };
  const due = new Date(input.respondBy).getTime();
  if (!Number.isFinite(due)) return { text: verb, overdue: false };
  if ((input.now ?? Date.now()) >= due) {
    return { text: `${verb} — buyer can escalate now`, overdue: true };
  }
  return { text: `${verb} by ${input.formatDate(input.respondBy)}`, overdue: false };
}

// The statuses the orders catalogue carries a label for; anything else
// degrades to a title-cased form of the server's own word.
const ORDER_STATUS_I18N_KEYS: ReadonlySet<string> = new Set([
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

export function humaniseStatus(status: string): string {
  const normalised = normaliseOrderStatus(status);
  if (!normalised) return namespaceT('orders')('status.unavailable');
  if (ORDER_STATUS_I18N_KEYS.has(normalised)) {
    return namespaceT('orders')(`status.${normalised}.label`);
  }
  return normalised
    .split(' ')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Maps a normalised order status to a semantic tone, then resolves that tone
 * to a theme token colour. This replaces the former hardcoded hex map and
 * ensures status badges are fully theme-aware (light/dark/high-contrast).
 *
 * Tone mapping (informed by August 2026 mobile UX research):
 *  - pending  (created/awaiting payment)  → warning (amber)
 *  - active   (processing/preparing)      → commerceTrust (blue)
 *  - active   (shipped/in transit/OFD)    → social (muted mauve — distinct from processing blue)
 *  - success  (delivered/completed)       → success (green)
 *  - danger   (cancelled/refunded/failed) → danger (red)
 *  - muted    (unknown)                   → textMuted
 */
export function getStatusColor(
  status: string,
  colorsOrFallback: ThemeColors | string = '#888',
): string {
  const key = normaliseOrderStatus(status);
  const tone = getStatusTone(key);

  // Backward-compat: if a plain string fallback is passed, use legacy hex.
  if (typeof colorsOrFallback === 'string') {
    const LEGACY_HEX: Record<StatusTone, string> = {
      pending: '#B8742E',
      active: key === 'shipped' || key === 'in transit' || key === 'out for delivery' ? '#6B3245' : '#06489A',
      success: '#215634',
      danger: '#9b0202',
      muted: colorsOrFallback,
    };
    return LEGACY_HEX[tone];
  }

  const colors = colorsOrFallback;
  switch (tone) {
    case 'success':
      return colors.successText;
    case 'danger':
      return colors.dangerText;
    case 'pending':
      return colors.warningText;
    case 'active':
      // Transit stages get a distinct hue from processing stages so buyers
      // can scan the list and immediately see "shipped" vs "preparing".
      if (key === 'shipped' || key === 'in transit' || key === 'out for delivery') {
        return colors.social;
      }
      return colors.commerceTrust;
    default:
      return colors.textMuted;
  }
}

/**
 * Status badge as a semantic token pair — background tint + foreground ink.
 *
 * Every order surface that renders a status pill (orders ledger row, receipt
 * stamp, detail header) must draw both halves from the theme's `*Subtle` /
 * `*Text` roles rather than concatenating an alpha suffix onto a resolved
 * colour (`${color}15` is a hex-alpha hack the token contract exists to
 * replace). The foreground returned here is exactly what `getStatusColor`
 * resolves for the same status, so a badge cannot drift into showing one
 * colour on the dot and a different one on the label.
 *
 * Tone → token map (mirrors getStatusColor's branch logic):
 *  - success  → successSubtle  / successText
 *  - danger   → dangerSubtle   / dangerText
 *  - pending  → warningSubtle  / warningText
 *  - active   → commerceTrustSubtle / commerceTrust for pre-transit stages;
 *               discoverySubtle / social for in-transit stages (the rose
 *               accent family — discoverySubtle is its only published tint)
 *  - muted    → surfaceAlt     / textMuted (same neutral chip orderDetailLogic
 *               uses for unrecognised statuses)
 */
export function getStatusBadgeColors(
  status: string,
  colors: ThemeColors,
): { background: string; foreground: string } {
  const key = normaliseOrderStatus(status);
  const tone = getStatusTone(key);
  switch (tone) {
    case 'success':
      return { background: colors.successSubtle, foreground: colors.successText };
    case 'danger':
      return { background: colors.dangerSubtle, foreground: colors.dangerText };
    case 'pending':
      return { background: colors.warningSubtle, foreground: colors.warningText };
    case 'active':
      if (key === 'shipped' || key === 'in transit' || key === 'out for delivery') {
        return { background: colors.discoverySubtle, foreground: colors.social };
      }
      return { background: colors.commerceTrustSubtle, foreground: colors.commerceTrust };
    default:
      return { background: colors.surfaceAlt, foreground: colors.textMuted };
  }
}

export function getStatusTone(status: string): StatusTone {
  const key = normaliseOrderStatus(status);
  if (key === 'refunding') return 'pending';
  // Carrier failure is not a calm active state — it needs attention.
  if (key === 'delivery failed' || key === 'returned') return 'danger';
  if (CANCELLED_STATUSES.has(key)) return 'danger';
  if (COMPLETED_STATUSES.has(key)) return 'success';
  if (NEEDS_ACTION_BUYER_STATUSES.has(key) || NEEDS_ACTION_SELLER_STATUSES.has(key)) return 'pending';
  if (ACTIVE_STATUSES.has(key)) return 'active';
  return 'muted';
}

// ─── Immutable fulfilment snapshot ───────────────────────────────────────────
//
// The buyer's selected shipping service must survive purchase as an immutable
// snapshot on the order. This prevents a seller's later shipping-settings
// change from altering what the buyer paid for. See P0.2 / audit finding #2.

export interface FulfilmentSnapshot {
  quoteId: string | null;
  quoteHash: string | null;
  carrierId: string | null;
  serviceCode: string | null;
  serviceName: string | null;
  deliveryMode: 'integrated' | 'manual' | 'local' | 'unknown';
  etaMinDays: number | null;
  etaMaxDays: number | null;
  trackingIncluded: boolean;
  shipByDate: string | null;
  destinationSummary: string | null;
  parcelProfile: { maxWeightKg: number | null; maxLengthCm: number | null } | null;
  /** Dispatch SLA in days snapshotted at purchase (server-provided). */
  dispatchSlaDays?: number | null;
}

// ─── Dispatch extension ──────────────────────────────────────────────────────
//
// When a seller cannot meet the ship-by deadline they may propose a dispatch
// extension; the buyer must accept it before the new deadline takes effect.
// The order payload only surfaces the latest PENDING extension — accepted /
// declined extensions are already folded into the server-computed shipByDate.

export interface DispatchExtension {
  id: string;
  /** Number of extra days requested on top of the current ship-by date. */
  days: number;
  /** The proposed new ship-by deadline (ISO). */
  proposedShipBy: string;
  /** User id of the proposer (always the seller — enforced server-side). */
  proposedBy: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: string;
}

// ─── Capability resolution ──────────────────────────────────────────────────

export interface OrderCapabilityContext {
  status: string;
  role: OrderRole;
  hasOpenResolution: boolean;
  hasReview: boolean;
  /**
   * TRUE when the order's review row is platform-generated auto feedback
   * (is_auto). Hints copy labels it "Automatic feedback recorded", never
   * "Review submitted" — the buyer did not author it.
   */
  reviewIsAuto?: boolean;
  hasTracking: boolean;
  /**
   * Immutable purchased-service snapshot. When present, the seller's guided
   * dispatch flow shows the exact service the buyer paid for and suppresses
   * the generic carrier picker.
   */
  fulfilmentSnapshot?: FulfilmentSnapshot | null;
  /**
   * Server-computed ship-by deadline on the order payload. Takes precedence
   * over `fulfilmentSnapshot.shipByDate` — the server already folds in any
   * accepted dispatch extension, so this is the authoritative deadline.
   */
  shipByDate?: string | null;
  /**
   * Latest pending dispatch extension (server-provided). Only 'pending'
   * extensions are surfaced on the order payload.
   */
  dispatchExtension?: DispatchExtension | null;
  /**
   * Server verdict that the bound item-verification record holds dispatch
   * (remote check not yet released). Null or absent means no hold — the
   * client never infers one from the verification path alone.
   */
  verificationBlocksDispatch?: boolean | null;
  isSubmitting?: boolean;
}

export interface OrderCapability {
  primaryAction: OrderAction | null;
  secondaryActions: OrderAction[];
  statusLabel: string;
  statusTone: StatusTone;
  nextActionHint: string | null;
  /** Ship-by deadline ISO string — server-computed value wins, snapshot is the fallback. */
  shipByDate: string | null;
  /** Human-readable ETA window, e.g. "2–3 days". */
  etaWindow: string | null;
  /** The exact service the buyer paid for (from the immutable snapshot). */
  serviceName: string | null;
  /** Whether the purchased service is carrier-integrated (label/QR) vs manual. */
  deliveryMode: FulfilmentSnapshot['deliveryMode'];
  canDispatch: boolean;
  /** Seller may propose a dispatch extension (paid, none already pending). */
  canProposeExtension: boolean;
  /** Buyer may accept/decline a pending dispatch extension. */
  canRespondExtension: boolean;
  canConfirmDelivery: boolean;
  canTrack: boolean;
  canInspect: boolean;
  canCancel: boolean;
  canReportIssue: boolean;
  shouldViewResolution: boolean;
  canReview: boolean;
  shouldViewReview: boolean;
  canViewReceipt: boolean;
  canContact: boolean;
}

export type OrderAction =
  | 'pay'
  | 'dispatch'
  | 'propose_extension'
  | 'respond_extension'
  | 'confirm_delivery'
  | 'cancel'
  | 'report_issue'
  | 'view_resolution'
  | 'leave_review'
  | 'view_review'
  | 'view_receipt'
  | 'track_order'
  | 'inspect'
  | 'contact';

/**
 * The single canonical capability resolver for order actions.
 *
 * Every surface that renders an order action — Order Detail, Orders list rows,
 * Chat transaction strip, Seller Hub, notifications — MUST consume this
 * resolver. Screens must not independently recompute canShip/canDeliver/
 * canCancel condition trees (audit finding #3).
 *
 * Key semantic rules (informed by Vinted/Depop August 2026 research):
 *
 *  - Seller paid → primary is `dispatch` (guided fulfilment), NEVER a direct
 *    generic "mark shipped" mutation. The guided flow knows the buyer-selected
 *    service, deadline, and label/QR requirements.
 *  - Buyer in-transit → primary is `track_order`. Receipt confirmation is
 *    NOT available during transit — it releases escrowed funds and must
 *    only be available after authoritative delivery.
 *  - Buyer delivered → primary is `inspect` (check your item). Only after the
 *    inspection window does the review become primary. This mirrors Vinted's
 *    2-day buyer protection window after delivery.
 */
export function resolveCapabilities(ctx: OrderCapabilityContext): OrderCapability {
  const key = normaliseOrderStatus(ctx.status);
  const isCancelled = CANCELLED_STATUSES.has(key);
  const isDelivered = key === 'delivered' || key === 'completed';
  const isInTransit = IN_TRANSIT_STATUSES.has(key);
  const isCarrierFailure = CARRIER_FAILURE_STATUSES.has(key);
  const isPaid = key === 'paid';
  const isCreated = key === 'created';
  const isTerminal = TERMINAL_STATUSES.has(key);
  const submitting = ctx.isSubmitting ?? false;

  const snap = ctx.fulfilmentSnapshot ?? null;
  const serviceName = snap?.serviceName ?? snap?.carrierId ?? null;
  const deliveryMode = snap?.deliveryMode ?? 'unknown';
  // The server-computed order.shipByDate already accounts for the latest
  // accepted dispatch extension; the snapshot value is only a fallback for
  // older payloads that predate the top-level field.
  const shipByDate = ctx.shipByDate ?? snap?.shipByDate ?? null;
  const etaWindow = formatEtaWindow(snap?.etaMinDays ?? null, snap?.etaMaxDays ?? null);

  // A remote item check that has not released dispatch blocks it outright —
  // POST /orders/:id/ship answers 409 VERIFICATION_PENDING, so offering the
  // action would only fail at tap time.
  const verificationHold = ctx.verificationBlocksDispatch === true;
  const canDispatch = ctx.role === 'seller' && isPaid && !submitting && !verificationHold;
  // Only 'pending' extensions are surfaced on the order payload, and only
  // sellers can propose — so a pending extension seen by a buyer is always
  // seller-proposed and awaiting their response.
  const pendingExtension = ctx.dispatchExtension?.status === 'pending'
    ? ctx.dispatchExtension
    : null;
  const canProposeExtension = ctx.role === 'seller' && isPaid && !pendingExtension && !submitting;
  const canRespondExtension = ctx.role === 'buyer' && isPaid && pendingExtension != null && !submitting;
  // Tracking evidence stays useful through carrier failure — the trail is
  // exactly what a failed-delivery or returned-parcel dispute needs.
  const canTrack = (isInTransit || isCarrierFailure) && ctx.hasTracking;
  const canInspect = ctx.role === 'buyer' && isDelivered && !ctx.hasReview && !submitting;
  // Receipt confirmation releases escrowed funds — a high-consequence money
  // action. It must NOT be available while the parcel is merely in transit.
  // Only authoritative delivery (status='delivered') grants this capability
  // by default. A server capability envelope may grant an exception with
  // an explicit policy version/reason, but the client must never infer it
  // from a transit status string.
  const canConfirmDelivery = ctx.role === 'buyer' && isDelivered && !submitting;
  // Cancellation is only legal while the order is unpaid ('created') —
  // POST /orders/:id/cancel rejects paid orders with 409 and directs the
  // buyer to the return/refund flow, which `report_issue` below already
  // surfaces for every non-created, non-cancelled order.
  const canCancel = ctx.role === 'buyer' && isCreated && !ctx.hasOpenResolution && !submitting;
  const canReportIssue = !isCancelled && !isCreated && !ctx.hasOpenResolution && !submitting;
  const shouldViewResolution = ctx.hasOpenResolution;
  const canReview = ctx.role === 'buyer' && isDelivered && !ctx.hasReview && !submitting;
  const shouldViewReview = ctx.role === 'buyer' && isDelivered && ctx.hasReview;
  const canViewReceipt = true;
  const canContact = !isCancelled;

  let primaryAction: OrderAction | null = null;
  const secondaryActions: OrderAction[] = [];

  if (ctx.role === 'buyer') {
    if (isCreated) {
      primaryAction = 'pay';
    } else if (isInTransit) {
      // Track parcel is the calm in-transit primary. With no carrier
      // tracking there is NO primary — never 'confirm_delivery': it
      // releases escrowed funds and must wait for authoritative delivery.
      primaryAction = canTrack ? 'track_order' : null;
    } else if (isCarrierFailure) {
      // Money is still in flight — the buyer's primary is the resolution
      // path, not tracking. Tracking remains a secondary evidence action.
      primaryAction = ctx.hasOpenResolution ? 'view_resolution' : 'report_issue';
    } else if (isDelivered) {
      // After delivery, the buyer should inspect before confirming/reviewing.
      primaryAction = canInspect ? 'inspect' : (ctx.hasReview ? 'view_review' : 'leave_review');
    }
  } else {
    // Seller: paid → guided dispatch. Never a direct generic mark-shipped.
    if (isPaid) primaryAction = 'dispatch';
    // Carrier failure — the seller's evidence action is the tracking trail.
    else if (isCarrierFailure && canTrack) primaryAction = 'track_order';
  }

  // Secondary actions — ordered by priority/relevance.
  if (shouldViewResolution && primaryAction !== 'view_resolution') {
    secondaryActions.push('view_resolution');
  }
  // Tracking is always useful when in-transit, even if it's the primary.
  if (canTrack && primaryAction !== 'track_order') {
    secondaryActions.push('track_order');
  }
  // Receipt confirmation — only after authoritative delivery.
  // It releases funds and is never available during transit. Primary
  // actions never include confirm_delivery, so no dedup check is needed.
  if (canConfirmDelivery) {
    secondaryActions.push('confirm_delivery');
  }
  if (canReportIssue && !shouldViewResolution && primaryAction !== 'report_issue') {
    secondaryActions.push('report_issue');
  }
  if (canReview && primaryAction !== 'leave_review') {
    secondaryActions.push('leave_review');
  }
  if (canCancel && primaryAction !== 'pay') {
    secondaryActions.push('cancel');
  }
  // Dispatch-extension actions are intentionally NOT pushed into
  // secondaryActions: propose/respond are two-option or sheet-driven flows
  // rendered as dedicated inline UI, not single-slot footer actions. They are
  // exposed as capability flags (canProposeExtension / canRespondExtension)
  // and OrderAction vocabulary for surfaces that render them inline.
  if (canContact) {
    secondaryActions.push('contact');
  }
  if (canViewReceipt) {
    secondaryActions.push('view_receipt');
  }
  if (shouldViewReview && primaryAction !== 'view_review') {
    secondaryActions.push('view_review');
  }

  const nextActionHint = getNextActionHintInternal(
    key, ctx.role, ctx.hasOpenResolution, ctx.hasReview,
    ctx.reviewIsAuto === true, isInTransit, isDelivered,
  );

  return {
    primaryAction,
    secondaryActions,
    statusLabel: humaniseStatus(ctx.status),
    statusTone: getStatusTone(ctx.status),
    nextActionHint,
    shipByDate,
    etaWindow,
    serviceName,
    deliveryMode,
    canDispatch,
    canProposeExtension,
    canRespondExtension,
    canConfirmDelivery,
    canTrack,
    canInspect,
    canCancel,
    canReportIssue,
    shouldViewResolution,
    canReview,
    shouldViewReview,
    canViewReceipt,
    canContact,
  };
}

function formatEtaWindow(minDays: number | null, maxDays: number | null): string | null {
  if (minDays == null && maxDays == null) return null;
  if (minDays != null && maxDays != null && minDays !== maxDays) {
    return `${minDays}–${maxDays} days`;
  }
  const single = minDays ?? maxDays;
  if (single == null) return null;
  return `${single} day${single === 1 ? '' : 's'}`;
}

function getNextActionHintInternal(
  key: string,
  role: OrderRole,
  hasOpenResolution: boolean,
  hasReview: boolean,
  reviewIsAuto: boolean,
  isInTransit: boolean,
  isDelivered: boolean,
): string | null {
  if (hasOpenResolution) return 'Issue request open';

  if (role === 'buyer') {
    if (key === 'created') return 'Complete payment';
    if (key === 'delivery failed') return 'Report the failed delivery';
    if (key === 'returned') return 'Report the returned parcel';
    if (isInTransit) return 'Track your parcel';
    if (isDelivered) {
      // Inspection window first, then review. Auto feedback is labelled
      // truthfully — the buyer did not submit a review.
      if (hasReview) return reviewIsAuto ? 'Automatic feedback recorded' : 'Review submitted';
      return 'Check your item';
    }
  }

  if (role === 'seller') {
    if (key === 'paid') return 'Dispatch this order';
    if (key === 'delivery failed') return 'Carrier reported a failed delivery';
    if (key === 'returned') return 'Parcel is being returned to you';
    if (isDelivered) return 'Order complete';
  }

  if (key === 'cancelled' || key === 'refunded') return null;

  return null;
}

export function getNextActionHint(
  status: string,
  role: OrderRole
): string | null {
  const key = normaliseOrderStatus(status);
  return getNextActionHintInternal(
    key, role, false, false, false,
    IN_TRANSIT_STATUSES.has(key),
    key === 'delivered' || key === 'completed',
  );
}

// ─── Canonical order experience projection ───────────────────────────────────
//
// Per P0-3: "Create one domain projection: resolveOrderExperience(...)"
// Screens consume the projection; they do not reinterpret status strings.
// This eliminates the semantic duplication between orderCapabilities.ts
// and OrderDetailScreen.tsx (local status normalization, labels, tones,
// terminal sets, timeline mapping).

export interface OrderExperienceContext {
  status: string;
  role: OrderRole;
  hasOpenResolution: boolean;
  hasReview: boolean;
  hasTracking: boolean;
  fulfilmentSnapshot?: FulfilmentSnapshot | null;
  /** Server-computed ship-by deadline on the order payload (wins over snapshot). */
  shipByDate?: string | null;
  /** Latest pending dispatch extension (server-provided). */
  dispatchExtension?: DispatchExtension | null;
  isSubmitting?: boolean;
  /** Server-provided inspection window deadline (ISO). */
  inspectionDeadlineAt?: string | null;
  /** Server-provided estimated delivery date (ISO). */
  estimatedDeliveryAt?: string | null;
  /** Server-provided escrow release estimate (ISO). */
  estimatedReleaseAt?: string | null;
}

export interface OrderExperience {
  /** Canonical state key (normalised status). */
  stateKey: string;
  /** Human-readable display label. */
  label: string;
  /** Visual tone for badges/indicators. */
  tone: StatusTone;
  /** Whether this is a terminal state. */
  terminal: boolean;
  /** Passive explanation of the current state. */
  explanation: string;
  /** Next action hint for the viewer. */
  nextActionHint: string | null;
  /** Primary action for the viewer. */
  primaryAction: OrderAction | null;
  /** Secondary actions, ordered by relevance. */
  secondaryActions: OrderAction[];
  /** Capabilities (same as resolveCapabilities). */
  capabilities: OrderCapability;
  /** Server-derived inspection deadline (ISO), if available. */
  inspectionDeadlineAt: string | null;
  /** Server-derived estimated delivery (ISO), if available. */
  estimatedDeliveryAt: string | null;
  /** Server-derived escrow release estimate (ISO), if available. */
  estimatedReleaseAt: string | null;
  /** Whether the inspection window is open. */
  inspectionWindowOpen: boolean;
}

function getExplanation(key: string, role: OrderRole): string {
  if (key === 'created') return role === 'buyer' ? 'Payment pending.' : 'Awaiting buyer payment.';
  if (key === 'paid') return role === 'seller' ? 'Buyer has paid. Dispatch your item.' : 'Payment received. Seller is preparing your order.';
  if (key === 'shipped' || key === 'in transit') return 'Your parcel is on its way.';
  if (key === 'out for delivery') return 'Your parcel is out for delivery today.';
  if (key === 'delivered') return role === 'buyer' ? 'Your item has been delivered. Check it before confirming.' : 'Item delivered to buyer.';
  if (key === 'completed') return 'Order complete.';
  if (key === 'cancelled') return 'This order was cancelled.';
  if (key === 'refunded') return 'This order was refunded.';
  if (key === 'returned') return 'This order was returned.';
  if (key === 'delivery failed') return 'Delivery was attempted but failed.';
  return '';
}

/**
 * The single canonical order experience projection.
 *
 * Every surface that renders order state — Order Detail, My Orders, Chat
 * transaction strip, Seller Hub, notifications — MUST consume this
 * projection. Screens must not independently normalize status strings,
 * compute labels, tones, or terminal sets.
 *
 * Per P0-3: "No route screen may normalize status strings independently."
 */
export function resolveOrderExperience(ctx: OrderExperienceContext): OrderExperience {
  const capabilities = resolveCapabilities(ctx);
  const key = normaliseOrderStatus(ctx.status);
  const terminal = TERMINAL_STATUSES.has(key);
  const inspectionDeadlineAt = ctx.inspectionDeadlineAt ?? null;
  const estimatedDeliveryAt = ctx.estimatedDeliveryAt ?? null;
  const estimatedReleaseAt = ctx.estimatedReleaseAt ?? null;

  // Inspection window is open only after delivery and before the deadline.
  const isDelivered = key === 'delivered' || key === 'completed';
  const inspectionWindowOpen = isDelivered && !ctx.hasReview && (
    inspectionDeadlineAt == null || new Date(inspectionDeadlineAt).getTime() > Date.now()
  );

  return {
    stateKey: key,
    label: capabilities.statusLabel,
    tone: capabilities.statusTone,
    terminal,
    explanation: getExplanation(key, ctx.role),
    nextActionHint: capabilities.nextActionHint,
    primaryAction: capabilities.primaryAction,
    secondaryActions: capabilities.secondaryActions,
    capabilities,
    inspectionDeadlineAt,
    estimatedDeliveryAt,
    estimatedReleaseAt,
    inspectionWindowOpen,
  };
}
