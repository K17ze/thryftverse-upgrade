import {
  NEEDS_ACTION_BUYER_STATUSES,
  NEEDS_ACTION_SELLER_STATUSES,
  ACTIVE_STATUSES,
  COMPLETED_STATUSES,
  CANCELLED_STATUSES,
  TERMINAL_STATUSES,
  IN_TRANSIT_STATUSES,
  CARRIER_FAILURE_STATUSES,
  PRE_DISPATCH_ALIASES,
  normaliseOrderStatus as domainNormaliseOrderStatus,
  classifyOrder as domainClassifyOrder,
  isTerminalStatus as domainIsTerminalStatus,
  isCancelledStatus as domainIsCancelledStatus,
  isInTransitStatus as domainIsInTransitStatus,
  isCarrierFailureStatus as domainIsCarrierFailureStatus,
  needsBuyerAction as domainNeedsBuyerAction,
  needsSellerAction as domainNeedsSellerAction,
  needsAction as domainNeedsAction,
  getStatusTone as domainGetStatusTone,
} from '../../../../../packages/domain/orderStatus';
import type {
  OrderClassification,
  OrderRole,
  StatusTone,
} from '../../../../../packages/domain/orderStatus';

export type { OrderClassification, OrderRole, StatusTone };
export {
  NEEDS_ACTION_BUYER_STATUSES,
  NEEDS_ACTION_SELLER_STATUSES,
  ACTIVE_STATUSES,
  COMPLETED_STATUSES,
  CANCELLED_STATUSES,
  TERMINAL_STATUSES,
  IN_TRANSIT_STATUSES,
  CARRIER_FAILURE_STATUSES,
  PRE_DISPATCH_ALIASES,
};

// The status vocabulary itself lives in packages/domain/orderStatus — one
// definition shared with the native app. What stays here is what is genuinely
// web's: the 'pending' -> 'paid' fixture alias below, the English label map,
// and the badge-variant projection.
export function normaliseOrderStatus(status: string): string {
  const key = domainNormaliseOrderStatus(status);
  // Legacy web fixture vocabulary: 'pending' === the backend's 'paid'.
  if (key === 'pending') return 'paid';
  return key;
}

export function classifyOrder(status: string): OrderClassification {
  return domainClassifyOrder(normaliseOrderStatus(status));
}

/** Role-aware classification — 'needs_action' is who-dependent. */
export function classifyOrderForRole(
  status: string,
  role: OrderRole,
): OrderClassification {
  if (needsAction(status, role)) return 'needs_action';
  return classifyOrder(status);
}

export function isInTransitStatus(status: string): boolean {
  return domainIsInTransitStatus(normaliseOrderStatus(status));
}

export function isCarrierFailureStatus(status: string): boolean {
  return domainIsCarrierFailureStatus(normaliseOrderStatus(status));
}

export function isTerminalStatus(status: string): boolean {
  return domainIsTerminalStatus(normaliseOrderStatus(status));
}

export function isCancelledStatus(status: string): boolean {
  return domainIsCancelledStatus(normaliseOrderStatus(status));
}

export function needsBuyerAction(status: string): boolean {
  return domainNeedsBuyerAction(normaliseOrderStatus(status));
}

export function needsSellerAction(status: string): boolean {
  return domainNeedsSellerAction(normaliseOrderStatus(status));
}

export function needsAction(status: string, role: OrderRole): boolean {
  return domainNeedsAction(normaliseOrderStatus(status), role);
}

export const STATUS_LABELS: Record<string, string> = {
  created: 'Awaiting payment',
  paid: 'Paid',
  processing: 'Processing',
  preparing: 'Preparing',
  shipped: 'Shipped',
  'in transit': 'In transit',
  'out for delivery': 'Out for delivery',
  delivered: 'Delivered',
  completed: 'Completed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
  refunding: 'Refund in progress',
  'delivery failed': 'Delivery failed',
  returned: 'Returned',
};

export function humaniseStatus(status: string): string {
  const normalised = normaliseOrderStatus(status);
  if (!normalised) return 'Status unavailable';
  if (STATUS_LABELS[normalised]) return STATUS_LABELS[normalised];
  return normalised
    .split(' ')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function getStatusTone(status: string): StatusTone {
  return domainGetStatusTone(normaliseOrderStatus(status));
}

/** StatusTone → Badge variant. Transit stages get the quieter brand tint,
 *  mirroring the mobile 'social' hue that separates shipped from processing. */
export function statusBadgeVariant(
  status: string,
): 'neutral' | 'success' | 'warning' | 'danger' | 'trust' | 'brand' {
  const key = normaliseOrderStatus(status);
  const tone = getStatusTone(key);
  switch (tone) {
    case 'success': return 'success';
    case 'danger': return 'danger';
    case 'pending': return 'warning';
    case 'active':
      return IN_TRANSIT_STATUSES.has(key) ? 'brand' : 'trust';
    default: return 'neutral';
  }
}
