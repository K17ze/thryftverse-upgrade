import type { DispatchExtension, FulfilmentSnapshot } from '@/lib/contracts/domain';
import {
  type OrderRole,
  type StatusTone,
  normaliseOrderStatus,
  IN_TRANSIT_STATUSES,
  humaniseStatus,
  getStatusTone,
} from './orderStatusModel';
import {
  resolveOrderCapabilityCore,
  resolveNextActionHintId,
  resolveEtaWindow,
} from '../../../../../packages/domain/orderCapabilities';
import type { OrderAction } from '../../../../../packages/domain/orderCapabilities';

export type { OrderAction };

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
  /** Immutable purchased-service snapshot. */
  fulfilmentSnapshot?: FulfilmentSnapshot | null;
  /** Server-computed ship-by deadline — wins over the snapshot value. */
  shipByDate?: string | null;
  /** Latest pending dispatch extension (server-provided). */
  dispatchExtension?: DispatchExtension | null;
  isSubmitting?: boolean;
}

export interface OrderCapability {
  primaryAction: OrderAction | null;
  secondaryActions: OrderAction[];
  statusLabel: string;
  statusTone: StatusTone;
  nextActionHint: string | null;
  shipByDate: string | null;
  etaWindow: string | null;
  serviceName: string | null;
  deliveryMode: FulfilmentSnapshot['deliveryMode'];
  canDispatch: boolean;
  canProposeExtension: boolean;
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

export function formatEtaWindow(minDays: number | null, maxDays: number | null): string | null {
  // Same rule as the native app: packages/domain/orderCapabilities owns the
  // window, this client only words it in English. The copy used to be its own
  // template literals here, which is how "1 days" and a divergent single-bound
  // rule reached the browser while the app said something else.
  const window = resolveEtaWindow({ minDays, maxDays });
  if (!window) return null;
  return window.kind === 'range'
    ? `${window.minDays}–${window.maxDays} days`
    : `${window.days} day${window.days === 1 ? '' : 's'}`;
}

/**
 * The web client's hint strings, keyed by the semantic ids the domain core
 * emits (the same leaf names as the app's orders.hint.* catalogue). The
 * state → id decision lives in packages/domain/orderCapabilities so the two
 * clients cannot drift — this table is only the English projection.
 */
const HINT_STRINGS: Record<string, string> = {
  issueOpen: 'Issue request open',
  buyerPay: 'Complete payment',
  buyerDeliveryFailed: 'Report the failed delivery',
  buyerReturned: 'Report the returned parcel',
  buyerInTransit: 'Track your parcel',
  buyerDeliveredAuto: 'Automatic feedback recorded',
  buyerDeliveredReview: 'Review submitted',
  buyerDeliveredCheck: 'Check your item',
  sellerPaid: 'Dispatch this order',
  sellerDeliveryFailed: 'Carrier reported a failed delivery',
  sellerReturned: 'Parcel is being returned to you',
  sellerDelivered: 'Order complete',
};

export function getNextActionHintInternal(
  key: string,
  role: OrderRole,
  hasOpenResolution: boolean,
  hasReview: boolean,
  reviewIsAuto: boolean,
  isInTransit: boolean,
  isDelivered: boolean,
): string | null {
  const id = resolveNextActionHintId({
    key, role, hasOpenResolution, hasReview, reviewIsAuto, isInTransit, isDelivered,
  });
  return id == null ? null : (HINT_STRINGS[id] ?? null);
}

/**
 * The single canonical capability resolver for order actions.
 *
 * Every surface that renders an order action — Order Detail, Orders list
 * rows, inbox strips — MUST consume this resolver rather than recomputing
 * canShip/canDeliver condition trees (audit finding #3).
 *
 * The action rules live in packages/domain/orderCapabilities, shared with
 * the native app — including the verification-dispatch hold the previous
 * web copy lacked (this context simply never sets the field until the web
 * order payload carries it). This wrapper adds only the web projections:
 * status label/tone, the English hint string, and the ETA window.
 */
export function resolveCapabilities(ctx: OrderCapabilityContext): OrderCapability {
  const core = resolveOrderCapabilityCore(ctx);
  const { nextActionHintId, etaMinDays, etaMaxDays, ...rest } = core;
  return {
    ...rest,
    statusLabel: humaniseStatus(ctx.status),
    statusTone: getStatusTone(ctx.status),
    nextActionHint: nextActionHintId == null ? null : (HINT_STRINGS[nextActionHintId] ?? null),
    etaWindow: formatEtaWindow(etaMinDays, etaMaxDays),
  };
}

export function getNextActionHint(
  status: string,
  role: OrderRole,
): string | null {
  const key = normaliseOrderStatus(status);
  return getNextActionHintInternal(
    key, role, false, false, false,
    IN_TRANSIT_STATUSES.has(key),
    key === 'delivered' || key === 'completed',
  );
}
