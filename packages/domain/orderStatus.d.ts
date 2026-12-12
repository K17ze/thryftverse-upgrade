export type OrderClassification =
  | 'needs_action'
  | 'active'
  | 'completed'
  | 'cancelled'
  | 'unknown';

export type OrderRole = 'buyer' | 'seller';

export type StatusTone = 'pending' | 'active' | 'success' | 'danger' | 'muted';

/** Where the parcel is, from the carrier rows — never from an order status. */
export type ShipmentStage =
  | 'awaiting_carrier_scan'
  | 'with_carrier'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'failed';

export type ParcelFailureKind = 'lost' | 'damaged';

/** The shape a parcel-event row must have for these rules to read it. */
export interface ParcelEventLike {
  eventType: string;
  occurredAt?: string | null;
  receivedAt?: string | null;
  payload?: unknown;
}

export interface ShipmentProgress {
  stage: ShipmentStage;
  /** The carrier row this position is derived from — the evidence, not a summary. */
  lastEvent: ParcelEventLike | null;
  lastSeenAt: string | null;
  /** True only while the parcel is still moving and has gone quiet. */
  isStale: boolean;
  failureKind: ParcelFailureKind | null;
}

export declare const NEEDS_ACTION_BUYER_STATUSES: ReadonlySet<string>;
export declare const NEEDS_ACTION_SELLER_STATUSES: ReadonlySet<string>;
export declare const ACTIVE_STATUSES: ReadonlySet<string>;
export declare const COMPLETED_STATUSES: ReadonlySet<string>;
export declare const CANCELLED_STATUSES: ReadonlySet<string>;
export declare const TERMINAL_STATUSES: ReadonlySet<string>;
export declare const IN_TRANSIT_STATUSES: ReadonlySet<string>;
export declare const CARRIER_FAILURE_STATUSES: ReadonlySet<string>;
/** What the `orders.status` column can hold. */
export declare const PERSISTED_ORDER_STATUSES: ReadonlySet<string>;
/** Accepted on input, produced by nothing. Never branch on these. */
export declare const LEGACY_ORDER_STATUS_ALIASES: ReadonlySet<string>;
/** The aliases that sit before the parcel reaches the carrier. */
export declare const PRE_DISPATCH_ALIASES: ReadonlySet<string>;
export declare const PARCEL_EVENT_TYPES: ReadonlySet<string>;
export declare const PARCEL_PROGRESS_EVENTS: ReadonlySet<string>;
export declare const PARCEL_DELIVERY_EVENTS: ReadonlySet<string>;
export declare const PARCEL_FAILURE_EVENTS: ReadonlySet<string>;
export declare const PARCEL_SELLER_ASSERTIONS: ReadonlySet<string>;

export declare function normaliseOrderStatus(status: string): string;
export declare function classifyOrder(status: string): OrderClassification;
export declare function isTerminalStatus(status: string): boolean;
export declare function isCancelledStatus(status: string): boolean;
export declare function isInTransitStatus(status: string): boolean;
export declare function isCarrierFailureStatus(status: string): boolean;
export declare function needsBuyerAction(status: string): boolean;
export declare function needsSellerAction(status: string): boolean;
export declare function needsAction(status: string, role: OrderRole): boolean;
export declare function awaitsDispatch(status: string): boolean;
export declare function getStatusTone(status: string): StatusTone;
export declare function parcelEventTimestamp(event: ParcelEventLike): number;
export declare function resolveParcelFailureKind(event: ParcelEventLike): ParcelFailureKind | null;
export declare function resolveShipmentProgress(
  orderStatus: string,
  parcelEvents: readonly ParcelEventLike[],
  options?: { staleThresholdHours?: number; now?: number },
): ShipmentProgress | null;
