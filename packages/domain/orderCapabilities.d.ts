import type { OrderRole } from './orderStatus';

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

export type FulfilmentDeliveryMode = 'integrated' | 'manual' | 'local' | 'unknown';

export interface FulfilmentSnapshot {
  quoteId: string | null;
  quoteHash: string | null;
  carrierId: string | null;
  serviceCode: string | null;
  serviceName: string | null;
  deliveryMode: FulfilmentDeliveryMode;
  etaMinDays: number | null;
  etaMaxDays: number | null;
  trackingIncluded: boolean;
  shipByDate: string | null;
  destinationSummary: string | null;
  parcelProfile: { maxWeightKg: number | null; maxLengthCm: number | null } | null;
  dispatchSlaDays?: number | null;
}

export interface DispatchExtension {
  id: string;
  days: number;
  proposedShipBy: string;
  proposedBy: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: string;
}

export interface OrderCapabilityCoreContext {
  status: string;
  role: OrderRole;
  hasOpenResolution: boolean;
  hasReview: boolean;
  reviewIsAuto?: boolean;
  hasTracking: boolean;
  fulfilmentSnapshot?: FulfilmentSnapshot | null;
  shipByDate?: string | null;
  dispatchExtension?: DispatchExtension | null;
  verificationBlocksDispatch?: boolean | null;
  isSubmitting?: boolean;
}

export interface OrderCapabilityCore {
  primaryAction: OrderAction | null;
  secondaryActions: OrderAction[];
  shipByDate: string | null;
  etaMinDays: number | null;
  etaMaxDays: number | null;
  serviceName: string | null;
  deliveryMode: FulfilmentDeliveryMode;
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
  nextActionHintId: string | null;
}

export declare const NEXT_ACTION_HINT_IDS: readonly string[];
export declare const EXPLANATION_IDS: readonly string[];

export declare function resolveExplanationId(key: string, role: OrderRole): string | null;

export declare function resolveNextActionHintId(args: {
  key: string;
  role: OrderRole;
  hasOpenResolution?: boolean;
  hasReview?: boolean;
  reviewIsAuto?: boolean;
  isInTransit?: boolean;
  isDelivered?: boolean;
}): string | null;

/**
 * The shape `resolveEtaWindow` returns: a stated delivery window, or null when
 * the data states none. Never a string — wording is each client's own.
 */
export type EtaWindow =
  | { kind: 'single'; days: number }
  | { kind: 'range'; minDays: number; maxDays: number };

/**
 * One rule for turning fulfilment-snapshot day bounds into a delivery window,
 * shared by every client that renders an ETA. Fractional quotes round up (an
 * ETA is a promise; rounding down promises a delivery the data does not
 * support) and inverted bounds read as the window the seller meant.
 */
export declare function resolveEtaWindow(args: {
  minDays?: number | null;
  maxDays?: number | null;
}): EtaWindow | null;

/**
 * A dispatch deadline read as calendar days, shared by every surface that shows a
 * seller how long they have left. `null` when no deadline is stated — clients do
 * not invent one.
 */
export interface DispatchDeadline {
  /** Whole calendar days: 0 is today, 1 is tomorrow, negative has passed. */
  daysLeft: number;
  isOverdue: boolean;
  isUrgent: boolean;
}

export declare function resolveDispatchDeadline(args: {
  shipByDate?: string | null;
  /** Injectable clock so a test can pin what a given moment means. */
  now?: number | Date;
}): DispatchDeadline | null;

export declare function resolveOrderCapabilityCore(
  ctx: OrderCapabilityCoreContext,
): OrderCapabilityCore;
