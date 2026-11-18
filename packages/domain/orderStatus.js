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
  normaliseOrderStatus,
  classifyOrder,
  isTerminalStatus,
  isCancelledStatus,
  isInTransitStatus,
  isCarrierFailureStatus,
  needsBuyerAction,
  needsSellerAction,
  needsAction,
  getStatusTone,
};
