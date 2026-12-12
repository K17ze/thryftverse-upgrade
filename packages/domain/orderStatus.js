'use strict';
/**
 * Order lifecycle status vocabulary — one definition for every client.
 *
 * Three clients used to carry this vocabulary by hand: the native app's
 * components/orders/orderCapabilities.ts (private copies), the browser client's
 * components/orders/capabilities/orderStatusModel.ts (exported copies), and the
 * API's route-level classification (semantic mirror in SQL/handlers). The sets
 * below are the single source; each client keeps only what is genuinely its
 * own — the app's i18n'd projections and return-case overlay, the web client's
 * 'pending'->'paid' fixture alias and badge-variant map, the API's persistence
 * predicates. Statuses the backend adds must land here first, then propagate.
 *
 * Vocabulary notes carried over verbatim from the copies this replaces:
 *  - Carrier-failure states ('delivery failed', 'returned') stay Active — the
 *    shipment failed but money is still in flight and the order needs
 *    resolution. Burying them in history would hide live money.
 *  - 'refunding' groups with the cancelled bucket — the backend history filter
 *    does the same — but it is NOT terminal: the provider outcome is still
 *    resolving, so the UI shows it as pending money, not a settled loss.
 *  - In-transit statuses are where the buyer's primary action is tracking,
 *    NOT confirming receipt (which releases escrowed funds).
 *
 * TWO VOCABULARIES LIVE IN THIS FILE, AND THEY ARE NOT THE SAME VOCABULARY.
 *
 * An ORDER STATUS is what the marketplace knows about the trade: money
 * captured, item dispatched, buyer confirmed, refund resolving. It is the
 * `orders.status` column, and the list the API can persist is
 * PERSISTED_ORDER_STATUSES below.
 *
 * A PARCEL EVENT is what a carrier reported about a box: it was scanned, it
 * moved, it is out for delivery, it was lost. Those facts live in
 * `order_parcel_events.event_type`, they arrive many times per order, and they
 * do not all have an order-status counterpart — the order stays 'shipped'
 * while its parcel is scanned 'in_transit', 'out_for_delivery', 'lost'.
 *
 * The leak this file used to carry: carrier vocabulary sat inside the order
 * vocabulary, so every surface that wanted shipment progress asked the order
 * status for it and got 'shipped'. 'in transit' and 'out for delivery' are
 * parcel facts spelled with underscores in the carrier table; 'processing' and
 * 'preparing' are intermediates no order row has ever held. They remain
 * accepted as input (LEGACY_ORDER_STATUS_ALIASES) because the API's own SQL
 * classification filter lists them and older exports used them — but they are
 * documented here as aliases, not as stages, and progress is now derived from
 * the carrier rows themselves by resolveShipmentProgress.
 */

const NEEDS_ACTION_BUYER_STATUSES = new Set(['created']);
const NEEDS_ACTION_SELLER_STATUSES = new Set(['paid']);
const ACTIVE_STATUSES = new Set([
  'created', 'paid', 'processing', 'preparing',
  'shipped', 'in transit', 'out for delivery',
  'delivery failed', 'returned',
]);
const COMPLETED_STATUSES = new Set(['delivered', 'completed']);
const CANCELLED_STATUSES = new Set(['cancelled', 'refunded', 'refunding']);
const TERMINAL_STATUSES = new Set([
  'delivered', 'completed', 'cancelled', 'refunded', 'returned',
]);
const IN_TRANSIT_STATUSES = new Set([
  'shipped', 'in transit', 'out for delivery',
]);
const CARRIER_FAILURE_STATUSES = new Set(['delivery failed', 'returned']);

/**
 * What the `orders.status` column can hold. This is the API's own
 * `COMMERCE_ORDER_STATUSES` (backend/api/src/index.ts) in the spaced form
 * clients see; `orderStatus.test.cjs` asserts the two lists against each other
 * so neither can gain or lose a status without the other noticing.
 */
const PERSISTED_ORDER_STATUSES = new Set([
  'created', 'paid', 'shipped', 'delivered', 'completed', 'cancelled',
  'refunded', 'refunding', 'delivery failed', 'returned',
]);

/**
 * Spellings that are accepted on input and produced by nothing. 'in transit'
 * and 'out for delivery' are carrier events under this file's normalisation;
 * 'processing' and 'preparing' are invented intermediates the order table has
 * never held. Kept so classification stays stable for older rows and for the
 * API's SQL filter — never as stages a surface may branch on. A surface that
 * needs shipment progress reads resolveShipmentProgress instead.
 */
const LEGACY_ORDER_STATUS_ALIASES = new Set([
  'processing', 'preparing', 'in transit', 'out for delivery',
]);

/**
 * The two aliases that describe a parcel not yet handed to the carrier. They
 * split the alias set in two: 'processing'/'preparing' sit before the handoff,
 * 'in transit'/'out for delivery' describe one already with the carrier. A
 * seller-facing queue has to tell those apart or it will ask someone to dispatch
 * a parcel that has gone.
 */
const PRE_DISPATCH_ALIASES = new Set(['processing', 'preparing']);

/**
 * What a carrier can report. The authoritative list is the
 * `order_parcel_events.event_type` CHECK constraint (migration 325), which
 * admits 'handoff_asserted' (added by migration 171) that the API's own
 * `PARCEL_EVENT_TYPES` constant omits. Clients follow the persisted list;
 * `orderStatus.test.cjs` asserts this one against the migration.
 */
const PARCEL_EVENT_TYPES = new Set([
  'picked_up', 'in_transit', 'out_for_delivery', 'delivered', 'collection_confirmed',
  'delivery_failed', 'returned', 'handoff_asserted', 'lost', 'damaged',
]);
/** The parcel is moving. These have no order-status counterpart. */
const PARCEL_PROGRESS_EVENTS = new Set(['picked_up', 'in_transit', 'out_for_delivery']);
/** The parcel reached its destination or the buyer collected it. */
const PARCEL_DELIVERY_EVENTS = new Set(['delivered', 'collection_confirmed']);
/** The parcel failed. */
const PARCEL_FAILURE_EVENTS = new Set(['delivery_failed', 'returned', 'lost', 'damaged']);
/** A seller's claim that the handoff happened — not a carrier scan. */
const PARCEL_SELLER_ASSERTIONS = new Set(['handoff_asserted']);

function normaliseOrderStatus(status) {
  return String(status ?? '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function classifyOrder(status) {
  const key = normaliseOrderStatus(status);
  if (CANCELLED_STATUSES.has(key)) return 'cancelled';
  if (COMPLETED_STATUSES.has(key)) return 'completed';
  if (ACTIVE_STATUSES.has(key)) return 'active';
  return 'unknown';
}

function isTerminalStatus(status) {
  return TERMINAL_STATUSES.has(normaliseOrderStatus(status));
}

function isCancelledStatus(status) {
  return CANCELLED_STATUSES.has(normaliseOrderStatus(status));
}

function isInTransitStatus(status) {
  return IN_TRANSIT_STATUSES.has(normaliseOrderStatus(status));
}

function isCarrierFailureStatus(status) {
  return CARRIER_FAILURE_STATUSES.has(normaliseOrderStatus(status));
}

function needsBuyerAction(status) {
  return NEEDS_ACTION_BUYER_STATUSES.has(normaliseOrderStatus(status));
}

function needsSellerAction(status) {
  return NEEDS_ACTION_SELLER_STATUSES.has(normaliseOrderStatus(status));
}

function needsAction(status, role) {
  return role === 'buyer' ? needsBuyerAction(status) : needsSellerAction(status);
}

/**
 * Whether the seller still owes the handoff. 'paid' is the only state this API
 * persists that means it; the pre-dispatch aliases are accepted so an older row
 * is not filed into the wrong queue. Once the parcel is with the carrier, or the
 * trade settled or cancelled, the dispatch work is over.
 */
function awaitsDispatch(status) {
  const key = normaliseOrderStatus(status);
  if (isTerminalStatus(key) || isCancelledStatus(key) || isInTransitStatus(key)) return false;
  return key === 'paid' || PRE_DISPATCH_ALIASES.has(key);
}

// --- Parcel facts ---

/**
 * Order of carrier rows by the time the carrier says they happened. A row whose
 * timestamp cannot be read sorts last: it is real evidence about the parcel, so
 * it must not vanish from a timeline; it simply cannot anchor a claim about
 * when something occurred.
 */
function parcelEventTimestamp(event) {
  const timestamp = Date.parse(event.occurredAt ?? event.receivedAt);
  return Number.isFinite(timestamp) ? timestamp : Number.MAX_SAFE_INTEGER;
}

/**
 * The discrete carrier failure kind behind an event. Rows ingested before the
 * ingestion path admitted 'lost'/'damaged' carry the truth on
 * `payload.carrierEventType` under event_type 'delivery_failed'; newer writes
 * use the dedicated event types (migration 325). Both shapes are read here so
 * the timeline shows the carrier truth for either.
 */
function resolveParcelFailureKind(event) {
  if (event.eventType === 'lost' || event.eventType === 'damaged') {
    return event.eventType;
  }
  if (event.eventType === 'delivery_failed') {
    const payload = event.payload;
    const carrierEventType = payload && typeof payload === 'object' ? payload.carrierEventType : undefined;
    if (carrierEventType === 'lost' || carrierEventType === 'damaged') {
      return carrierEventType;
    }
  }
  return null;
}

/**
 * Where the parcel actually is, from the carrier rows.
 *
 * Returns null when the order row does not describe a live shipment — nothing
 * was dispatched, or the trade already settled, so there is no parcel position
 * to report and no surface should imply one.
 *
 * Otherwise the stage comes from the newest carrier row that says something
 * about the box. 'handoff_asserted' is deliberately excluded: a seller
 * asserting a handoff is not a carrier scan, and treating one as progress is
 * how a parcel that nobody has collected yet starts looking like it is moving.
 * When the order row is already a carrier failure and no carrier row says
 * otherwise, the failure is the order's own state, so the stage is 'failed'.
 *
 * `lastEvent` and `lastSeenAt` are the evidence, not a summary: surfaces render
 * the carrier's own words from them and never invent a stage of their own.
 */
function resolveShipmentProgress(orderStatus, parcelEvents, options) {
  const { staleThresholdHours = 48, now = Date.now() } = options ?? {};
  const status = normaliseOrderStatus(orderStatus);
  const liveShipment = isInTransitStatus(status) || isCarrierFailureStatus(status);
  if (!liveShipment) return null;

  const informative = (parcelEvents ?? [])
    .filter(
      (event) =>
        PARCEL_PROGRESS_EVENTS.has(event.eventType) ||
        PARCEL_DELIVERY_EVENTS.has(event.eventType) ||
        PARCEL_FAILURE_EVENTS.has(event.eventType),
    )
    .sort((a, b) => parcelEventTimestamp(a) - parcelEventTimestamp(b));
  const lastEvent = informative.length > 0 ? informative[informative.length - 1] : null;

  if (!lastEvent) {
    return {
      stage: isCarrierFailureStatus(status) ? 'failed' : 'awaiting_carrier_scan',
      lastEvent: null,
      lastSeenAt: null,
      isStale: false,
      failureKind: null,
    };
  }

  const lastSeenAt = lastEvent.occurredAt ?? lastEvent.receivedAt ?? null;
  const failureKind = resolveParcelFailureKind(lastEvent);
  let stage;
  if (PARCEL_FAILURE_EVENTS.has(lastEvent.eventType)) {
    stage = 'failed';
  } else if (PARCEL_DELIVERY_EVENTS.has(lastEvent.eventType)) {
    stage = 'delivered';
  } else if (lastEvent.eventType === 'out_for_delivery') {
    stage = 'out_for_delivery';
  } else if (lastEvent.eventType === 'in_transit') {
    stage = 'in_transit';
  } else {
    stage = 'with_carrier';
  }

  // A parcel that is still moving can go quiet. A parcel the carrier already
  // delivered, lost or returned is not quiet — it has an outcome, and telling
  // the reader "tracking may be delayed" about it is the wrong sentence.
  const stillMoving = stage === 'with_carrier' || stage === 'in_transit' || stage === 'out_for_delivery';
  const seenAt = Date.parse(lastSeenAt ?? '');
  const isStale = stillMoving && Number.isFinite(seenAt) && (now - seenAt) / 3600000 > staleThresholdHours;

  return { stage, lastEvent, lastSeenAt, isStale, failureKind };
}

function getStatusTone(status) {
  const key = normaliseOrderStatus(status);
  if (key === 'refunding') return 'pending';
  if (key === 'delivery failed' || key === 'returned') return 'danger';
  if (CANCELLED_STATUSES.has(key)) return 'danger';
  if (COMPLETED_STATUSES.has(key)) return 'success';
  if (NEEDS_ACTION_BUYER_STATUSES.has(key) || NEEDS_ACTION_SELLER_STATUSES.has(key)) return 'pending';
  if (ACTIVE_STATUSES.has(key)) return 'active';
  return 'muted';
}

module.exports = {
  NEEDS_ACTION_BUYER_STATUSES,
  NEEDS_ACTION_SELLER_STATUSES,
  ACTIVE_STATUSES,
  COMPLETED_STATUSES,
  CANCELLED_STATUSES,
  TERMINAL_STATUSES,
  IN_TRANSIT_STATUSES,
  CARRIER_FAILURE_STATUSES,
  PERSISTED_ORDER_STATUSES,
  LEGACY_ORDER_STATUS_ALIASES,
  PRE_DISPATCH_ALIASES,
  PARCEL_EVENT_TYPES,
  PARCEL_PROGRESS_EVENTS,
  PARCEL_DELIVERY_EVENTS,
  PARCEL_FAILURE_EVENTS,
  PARCEL_SELLER_ASSERTIONS,
  normaliseOrderStatus,
  classifyOrder,
  isTerminalStatus,
  isCancelledStatus,
  isInTransitStatus,
  isCarrierFailureStatus,
  needsBuyerAction,
  needsSellerAction,
  needsAction,
  awaitsDispatch,
  getStatusTone,
  parcelEventTimestamp,
  resolveParcelFailureKind,
  resolveShipmentProgress,
};
