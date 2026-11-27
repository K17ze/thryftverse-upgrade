'use strict';
/**
 * Order capability resolution — one definition of which actions an order
 * offers each party, shared by every client that renders order surfaces.
 *
 * Two clients carried this resolver by hand: the native app's
 * components/orders/orderCapabilities.ts and the browser client's
 * components/orders/capabilities/orderActionCapabilities.ts. The copies were
 * near-verbatim and already drifting — the app gates seller dispatch on the
 * server-derived verification hold (POST /orders/:id/ship answers 409
 * VERIFICATION_PENDING) while the web copy had no such field, so the browser
 * could offer an action the API would refuse. The rules below are the single
 * source; each client keeps only what is genuinely its own — i18n'd or
 * hardcoded status labels, hint strings, ETA formatting, badge colours.
 *
 * What this module deliberately does NOT return: display strings. Status
 * labels, action hints and ETA windows are projections each client renders
 * in its own language, so the core returns the semantic `nextActionHintId`
 * (the orders.hint.* leaf name — the vocabulary both clients already share)
 * and the raw ETA day bounds; clients map id → string and format days.
 *
 * Money-safety invariants carried verbatim from the copies this replaces:
 *  - Seller paid → primary is `dispatch` (guided fulfilment), NEVER a bare
 *    mark-shipped mutation.
 *  - Buyer in-transit → primary is `track_order`. Receipt confirmation
 *    releases escrowed funds and is NOT available during transit — only
 *    authoritative delivery grants it.
 *  - Carrier failure keeps money in flight: the buyer's primary is the
 *    resolution path, tracking stays a secondary evidence action.
 *  - Cancellation is only legal while unpaid ('created'); paid orders route
 *    through the return/refund flow.
 */

const {
  normaliseOrderStatus,
  CANCELLED_STATUSES,
  IN_TRANSIT_STATUSES,
  CARRIER_FAILURE_STATUSES,
} = require('./orderStatus.js');

/**
 * Semantic ids for the "what happens next" hint line. These ARE the
 * orders.hint.* leaf names in the app's catalogue — the web client maps the
 * same ids to its English strings, so a new hint state lands here first and
 * propagates to both clients' string tables.
 */
const NEXT_ACTION_HINT_IDS = Object.freeze([
  'issueOpen',
  'buyerPay',
  'buyerDeliveryFailed',
  'buyerReturned',
  'buyerInTransit',
  'buyerDeliveredAuto',
  'buyerDeliveredReview',
  'buyerDeliveredCheck',
  'sellerPaid',
  'sellerDeliveryFailed',
  'sellerReturned',
  'sellerDelivered',
]);

/**
 * Semantic ids for the passive state-explanation line — the
 * orders.explanation.* leaf names in the app's catalogue. Same contract as
 * NEXT_ACTION_HINT_IDS: the web client maps the same ids to its English
 * strings. 'refunding' is included even though it groups with cancelled for
 * lifecycle purposes — money is still moving, and an empty explanation
 * would read as a dead end (the web copy already said "Refund in progress.").
 */
const EXPLANATION_IDS = Object.freeze([
  'createdBuyer',
  'createdSeller',
  'paidSeller',
  'paidBuyer',
  'inTransit',
  'outForDelivery',
  'deliveredBuyer',
  'deliveredSeller',
  'completed',
  'cancelled',
  'refunded',
  'refunding',
  'returned',
  'deliveryFailed',
]);

/**
 * The state → explanation-id decision shared by both clients' experience
 * projections. `key` is the normalised order status. Returns null for
 * states with no authored explanation (unknown statuses).
 */
function resolveExplanationId(key, role) {
  if (key === 'created') return role === 'buyer' ? 'createdBuyer' : 'createdSeller';
  if (key === 'paid') return role === 'seller' ? 'paidSeller' : 'paidBuyer';
  if (key === 'shipped' || key === 'in transit') return 'inTransit';
  if (key === 'out for delivery') return 'outForDelivery';
  if (key === 'delivered') return role === 'buyer' ? 'deliveredBuyer' : 'deliveredSeller';
  if (key === 'completed') return 'completed';
  if (key === 'cancelled') return 'cancelled';
  if (key === 'refunded') return 'refunded';
  if (key === 'refunding') return 'refunding';
  if (key === 'returned') return 'returned';
  if (key === 'delivery failed') return 'deliveryFailed';
  return null;
}

/**
 * The state → hint-id decision, shared by the full capability resolver and
 * the standalone getNextActionHint projections. `key` is the normalised
 * order status; the boolean flags are the same inputs resolveCapabilities
 * derives internally.
 */
function resolveNextActionHintId({
  key,
  role,
  hasOpenResolution = false,
  hasReview = false,
  reviewIsAuto = false,
  isInTransit = false,
  isDelivered = false,
}) {
  if (hasOpenResolution) return 'issueOpen';

  if (role === 'buyer') {
    if (key === 'created') return 'buyerPay';
    if (key === 'delivery failed') return 'buyerDeliveryFailed';
    if (key === 'returned') return 'buyerReturned';
    if (isInTransit) return 'buyerInTransit';
    if (isDelivered) {
      // Inspection window first, then review. Auto feedback is labelled
      // truthfully — the buyer did not submit a review.
      if (hasReview) return reviewIsAuto ? 'buyerDeliveredAuto' : 'buyerDeliveredReview';
      return 'buyerDeliveredCheck';
    }
  }

  if (role === 'seller') {
    if (key === 'paid') return 'sellerPaid';
    if (key === 'delivery failed') return 'sellerDeliveryFailed';
    if (key === 'returned') return 'sellerReturned';
    if (isDelivered) return 'sellerDelivered';
  }

  return null;
}

/**
 * Resolve the capability core for an order context. Returns every field of
 * the clients' OrderCapability EXCEPT the display strings (statusLabel,
 * statusTone, nextActionHint, etaWindow) — those are projections each client
 * adds. `nextActionHintId` and `etaMinDays`/`etaMaxDays` are the raw material
 * for its hint and ETA-window strings.
 *
 * ctx.verificationBlocksDispatch is the server verdict that the bound
 * item-verification record holds dispatch; absent/null means no hold. A
 * client whose payload does not carry the field simply never sets it.
 */
function resolveOrderCapabilityCore(ctx) {
  const key = normaliseOrderStatus(ctx.status);
  const isCancelled = CANCELLED_STATUSES.has(key);
  const isDelivered = key === 'delivered' || key === 'completed';
  const isInTransit = IN_TRANSIT_STATUSES.has(key);
  const isCarrierFailure = CARRIER_FAILURE_STATUSES.has(key);
  const isPaid = key === 'paid';
  const isCreated = key === 'created';
  const submitting = ctx.isSubmitting ?? false;

  const snap = ctx.fulfilmentSnapshot ?? null;
  const serviceName = snap?.serviceName ?? snap?.carrierId ?? null;
  const deliveryMode = snap?.deliveryMode ?? 'unknown';
  // The server-computed order.shipByDate already accounts for the latest
  // accepted dispatch extension; the snapshot value is only a fallback for
  // older payloads that predate the top-level field.
  const shipByDate = ctx.shipByDate ?? snap?.shipByDate ?? null;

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

  let primaryAction = null;
  const secondaryActions = [];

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
  // for surfaces that render them inline.
  if (canContact) {
    secondaryActions.push('contact');
  }
  if (canViewReceipt) {
    secondaryActions.push('view_receipt');
  }
  if (shouldViewReview && primaryAction !== 'view_review') {
    secondaryActions.push('view_review');
  }

  const nextActionHintId = resolveNextActionHintId({
    key,
    role: ctx.role,
    hasOpenResolution: ctx.hasOpenResolution,
    hasReview: ctx.hasReview,
    reviewIsAuto: ctx.reviewIsAuto === true,
    isInTransit,
    isDelivered,
  });

  return {
    primaryAction,
    secondaryActions,
    shipByDate,
    etaMinDays: snap?.etaMinDays ?? null,
    etaMaxDays: snap?.etaMaxDays ?? null,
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
    nextActionHintId,
  };
}

/**
 * An ETA window from the two day bounds a fulfilment snapshot carries.
 *
 * Ten call sites across the two clients converted these bounds by hand, under
 * three different rules: one required both bounds and so said nothing when the
 * seller quoted a single number; one accepted either bound; one built English
 * text with a template literal — `3 days`, untranslated — on the surface every
 * seller opens to dispatch. The same order could therefore read differently on
 * the buyer's detail screen and the seller's fulfilment screen.
 *
 * The rule is one rule. Only the wording belongs to a client, so this returns a
 * shape and never a string: `{ kind: 'single', days }`, `{ kind: 'range',
 * minDays, maxDays }`, or null when nothing is stated. A client with no window
 * to state renders no window — it does not invent one.
 *
 * Day bounds are promises about a parcel, so a fractional quote rounds up: a
 * quoted 2.5 days must never render as "2 days", because that promises a
 * delivery the data does not support.
 */
function resolveEtaWindow(args) {
  const quotedMin = usableDayBound(args && args.minDays);
  const quotedMax = usableDayBound(args && args.maxDays);
  if (quotedMin === null && quotedMax === null) return null;

  // Both bounds present but inverted — a bad carrier quote or a hand-edited
  // postage profile — states the window the seller meant, not a broken string.
  const low = quotedMin !== null && quotedMax !== null
    ? Math.min(quotedMin, quotedMax)
    : (quotedMin !== null ? quotedMin : quotedMax);
  const high = quotedMin !== null && quotedMax !== null
    ? Math.max(quotedMin, quotedMax)
    : low;

  if (low === high) return { kind: 'single', days: low };
  return { kind: 'range', minDays: low, maxDays: high };
}

/** A number the data actually states as a day count, or null for "unstated". */
function usableDayBound(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const whole = Math.ceil(value);
  return whole < 0 ? null : whole;
}

module.exports = {
  NEXT_ACTION_HINT_IDS,
  EXPLANATION_IDS,
  resolveNextActionHintId,
  resolveExplanationId,
  resolveEtaWindow,
  resolveOrderCapabilityCore,
};
