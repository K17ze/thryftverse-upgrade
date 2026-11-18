export type OrderClassification =
  | 'needs_action'
  | 'active'
  | 'completed'
  | 'cancelled'
  | 'unknown';

export type OrderRole = 'buyer' | 'seller';

export type StatusTone = 'pending' | 'active' | 'success' | 'danger' | 'muted';

export declare const NEEDS_ACTION_BUYER_STATUSES: ReadonlySet<string>;
export declare const NEEDS_ACTION_SELLER_STATUSES: ReadonlySet<string>;
export declare const ACTIVE_STATUSES: ReadonlySet<string>;
export declare const COMPLETED_STATUSES: ReadonlySet<string>;
export declare const CANCELLED_STATUSES: ReadonlySet<string>;
export declare const TERMINAL_STATUSES: ReadonlySet<string>;
export declare const IN_TRANSIT_STATUSES: ReadonlySet<string>;
export declare const CARRIER_FAILURE_STATUSES: ReadonlySet<string>;

export declare function normaliseOrderStatus(status: string): string;
export declare function classifyOrder(status: string): OrderClassification;
export declare function isTerminalStatus(status: string): boolean;
export declare function isCancelledStatus(status: string): boolean;
export declare function isInTransitStatus(status: string): boolean;
export declare function isCarrierFailureStatus(status: string): boolean;
export declare function needsBuyerAction(status: string): boolean;
export declare function needsSellerAction(status: string): boolean;
export declare function needsAction(status: string, role: OrderRole): boolean;
export declare function getStatusTone(status: string): StatusTone;
