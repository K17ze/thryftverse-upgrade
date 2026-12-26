/**
 * Commerce-order wire contracts — the orders domain shared by the mobile app,
 * the web app and the API.
 *
 * Source of truth: backend/api/src/index.ts order routes.
 *  - `serializeCheckoutOrder` (index.ts ~L34803) builds the `order` payload on
 *    POST /orders, its idempotent replays and PATCH /orders/:orderId/checkout.
 *  - GET /orders/:orderId (~L36817) emits the detail projection.
 *  - GET /users/:userId/orders (~L37336) emits the paged list projection.
 *
 * Money fields are GBP major-unit numbers. Timestamps are ISO-8601 except
 * where a serializer passes a Postgres ::text value through — clients must
 * not assume `Date.parse` succeeds and should normalise at their boundary.
 *
 * Type-only module: consumers use `import type`.
 */

import type { CheckoutReservationStatus } from './offers';

// ── Postage (W30-A, migration 354) ──────────────────────────────────────────

/** How `postageFeeGbp` was priced — the server-persisted classification. */
export type PostageModel =
  | 'per_item'
  | 'seller_covered'
  | 'combined_payer'
  | 'combined_member';

/** Frozen group breakdown from `quote_snapshot.postage` — the audit a
 *  receipt reads to name WHY a line was free ("seller_covered") or shared
 *  ("combined_*"). Null on orders written before postage model v2. */
export interface PostageBreakdown {
  model: PostageModel;
  /** The listing's shipping_payer frozen at write — 'seller' lines bill the
   *  buyer £0 regardless of carrier label price. */
  shippingPayer: 'buyer' | 'seller' | null;
  /** The line's single-item buyer postage (0 when seller-covered). */
  itemPostageGbp: number;
  /** Combined-group facts — present on combined_* models only. */
  groupListingIds?: string[];
  groupPostageGbp?: number;
  payerListingId?: string | null;
}

/** Immutable seller-authored shop text captured into the order's
 *  quote_snapshot at checkout — survives later storefront edits. */
export interface OrderSellerPolicySnapshot {
  storefrontId: string;
  revision: number;
  capturedAt: string;
  policies: {
    shipping: string | null;
    returns: string | null;
    additional: string | null;
  };
}

/** The listing's resolved return policy, frozen into the order's
 *  quote_snapshot at checkout (via the shipping quote's metadata). Mirrors
 *  the backend `PdpReturnPolicy` emit — `accepted: false` is an explicit
 *  seller refusal, `source: 'platform_statutory'` is the 14-day fallback.
 *  Null on orders written before the snapshot existed and on order kinds
 *  that never carried a quote (e.g. auction buy-now) — an honest absence,
 *  never a fabricated window. */
export interface OrderReturnPolicySnapshot {
  accepted: boolean;
  windowDays: number | null;
  refundType: 'money_back' | 'money_back_or_replacement' | null;
  returnShippingPayer: 'buyer' | 'seller' | null;
  conditions: null;
  source: 'seller' | 'platform_statutory';
  summary: string;
}

// ── Fulfilment / dispatch ───────────────────────────────────────────────────

/** Immutable purchased-shipping snapshot — survives the seller's later
 *  shipping-settings changes. The seller's dispatch flow shows the exact
 *  service the buyer paid for. */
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
  parcelProfile: {
    maxWeightKg: number | null;
    maxLengthCm: number | null;
  } | null;
  /** Dispatch SLA in days snapshotted at purchase (server-provided). */
  dispatchSlaDays?: number | null;
}

/** Seller-proposed dispatch extension — only 'pending' extensions surface
 *  on the order payload; accepted/declined ones are folded into shipByDate. */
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

// ── Party references ────────────────────────────────────────────────────────

/** Joined party identity on order reads — username + avatar only; the full
 *  profile is a separate fetch. */
export interface OrderPartyRef {
  id: string;
  username: string;
  avatar: string | null;
}

// ── Checkout / create payload ───────────────────────────────────────────────

/** The order shape `serializeCheckoutOrder` emits — POST /orders (201),
 *  idempotent POST /orders replays, and PATCH /orders/:orderId/checkout.
 *  This is the narrowest order projection: no party joins, no deadlines. */
export interface OrderCheckoutPayload {
  id: string;
  buyerId: string;
  sellerId: string;
  listingId: string;
  /** Units bought, from the order's frozen quote snapshot. */
  quantity?: number;
  /** NET merchandise amount — the gross list price is `listSubtotalGbp`. */
  subtotalGbp: number;
  buyerProtectionFeeGbp: number;
  /** Same value under the settlement-ledger name — orders has no separate
   *  platform-charge column; the buyer-protection fee IS the charge. */
  platformChargeGbp: number;
  postageFeeGbp: number;
  /** W26-B bundle discount — the applied seller-funded amount, the pct
   *  snapshot, and the reconstructed gross item price. Absent/zero on
   *  orders written before the discount existed. */
  bundleDiscountGbp: number;
  bundleDiscountPct: number;
  listSubtotalGbp: number;
  /** Coupon money line (migrations 428/429) — the buyer-applied seller
   *  coupon: the deduction the order carried and the code snapshot taken at
   *  creation (survives the coupon row's deletion). Absent/zero on orders
   *  written before coupons existed. */
  couponDiscountGbp?: number;
  couponCode?: string | null;
  /** Delivery note (migration 431) — the buyer's optional instruction to the
   *  seller, verbatim as written at checkout. Null/absent on orders that
   *  carried none. */
  deliveryNote?: string | null;
  /** The closed postage-model vocabulary — written only by orderPricing;
   *  legacy rows without the column project 'per_item'. */
  postageModel: PostageModel;
  postage: PostageBreakdown | null;
  sellerPolicySnapshot: OrderSellerPolicySnapshot | null;
  returnPolicy: OrderReturnPolicySnapshot | null;
  /** The frozen bundle set from quote_snapshot — length > 1 means the
   *  returnPolicy snapshot describes only the primary listing and per-item
   *  policies may differ. Null on single-item and pre-snapshot orders. */
  bundleListingIds: string[] | null;
  totalGbp: number;
  status: string;
  addressId: number | null;
  paymentMethodId: number | null;
  shippingCarrierId: string | null;
  shippingProvider: string | null;
  trackingNumber: string | null;
  shippingLabelUrl: string | null;
  shippingQuoteGbp: number | null;
  verificationRequested: boolean;
  /** Listing-hold deadline (reservation TTL preferred over the order
   *  column). Null on orders that took no hold. */
  checkoutExpiresAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** The server-published verification rule block on POST /orders and
 *  PATCH /orders/:orderId/checkout responses — clients render from it
 *  verbatim; absent means the backend doesn't project the rule. */
export interface OrderVerificationRule {
  requested: boolean;
  autoIncluded: boolean;
  thresholdGbp: number;
  path?: 'remote_check' | 'pre_verified' | null;
  /** The produced record id, once the order transaction created/rebound one. */
  recordId?: string | null;
  /** Published remote_check promise — verdict SLA in business days. */
  slaBusinessDays?: number | null;
}

/** POST /orders response (201) — also the shape idempotent replays return
 *  with `idempotent: true`. */
export interface CreateOrderResponse {
  ok: true;
  idempotent: boolean;
  /** The listing_checkout_reservations hold the order took out — the
   *  checkout_expires_at TTL the buyer must pay within, plus the
   *  database's own answer about that deadline in the transaction that
   *  wrote it. */
  checkout?: {
    reservationId?: string;
    expiresAt?: string | null;
    expired?: boolean | null;
    quoteVersion?: string;
    quoteHash?: string;
  };
  order: OrderCheckoutPayload;
  verification?: OrderVerificationRule;
}

// ── Detail payload (GET /orders/:orderId) ───────────────────────────────────

/** Server-computed escrow projection on the detail read — the scheduled
 *  auto-release, the settled release timestamp (null until released), and
 *  the read's own judgement about that money, all projected inside the
 *  statement that loads the order (backend lib/escrowRelease.ts). */
export interface OrderMoneyProjection {
  estimatedReleaseAt: string | null;
  releasedAt: string | null;
  /** Why the money has not reached the seller yet (escrow state machine). */
  escrowState?: string | null;
  /** The release sweep's window test, evaluated by the same statement. */
  releaseWindowClosed?: boolean | null;
}

/** Recorded seller SLA defect (migration 284) — the platform's
 *  auto-feedback sweep flagged the order past its effective ship-by. A
 *  platform notice, never buyer-authored feedback. */
export interface OrderSlaBreach {
  breachType: string;
  shipBy: string;
  detectedAt: string;
}

/** Verification pointer fields the detail read emits — the party report
 *  itself lives on GET /orders/:orderId/verification; the order payload
 *  carries only what the client needs to decide whether to fetch it.
 *  `verificationBlocksDispatch` is null when there is no record — absence
 *  is not a hold. */
export interface OrderVerificationPointers {
  verificationRequested?: boolean;
  verificationRecordId?: string | null;
  verificationPath?: 'remote_check' | 'pre_verified' | null;
  verificationBlocksDispatch?: boolean | null;
}

/** GET /orders/:orderId `order` payload — party-gated (buyer, seller,
 *  admin). Union of the checkout columns plus the detail-only joins:
 *  parties, deadlines, escrow projection, fulfilment snapshot, reservation
 *  state and the open-resolution flag. */
export interface OrderDetailPayload extends OrderVerificationPointers {
  id: string;
  buyerId: string;
  sellerId: string;
  listingId: string;
  subtotalGbp: number;
  /** Gross list price — subtotalGbp is the NET amount after bundleDiscountGbp. */
  listSubtotalGbp: number;
  bundleDiscountGbp: number;
  bundleDiscountPct: number;
  /** Coupon money line (migrations 428/429) — the deduction the order
   *  carried and the code snapshot taken at creation. Absent/zero on
   *  orders written before coupons existed. */
  couponDiscountGbp?: number;
  couponCode?: string | null;
  /** Delivery note (migration 431) — the buyer's optional instruction to the
   *  seller, verbatim as written at checkout; both parties read it here.
   *  Null/absent on orders that carried none. */
  deliveryNote?: string | null;
  buyerProtectionFeeGbp: number;
  platformChargeGbp: number;
  postageFeeGbp: number;
  postageModel: PostageModel;
  postage: PostageBreakdown | null;
  sellerPolicySnapshot: OrderSellerPolicySnapshot | null;
  returnPolicy: OrderReturnPolicySnapshot | null;
  /** The frozen bundle set from quote_snapshot — length > 1 means the
   *  returnPolicy snapshot describes only the primary listing and per-item
   *  policies may differ. Null on single-item and pre-snapshot orders. */
  bundleListingIds: string[] | null;
  totalGbp: number;
  status: string;
  addressId: number | null;
  paymentMethodId: number | null;
  shippingCarrierId: string | null;
  shippingProvider: string | null;
  trackingNumber: string | null;
  shippingLabelUrl: string | null;
  shippingQuoteGbp: number | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  /** ISO timestamp the buyer paid; anchors the paid milestone + dispatch
   *  SLA clock. */
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Server-derived deadlines the client renders without recomputing
   *  policy. shipByDate already folds in any accepted dispatch extension. */
  shipByDate: string | null;
  inspectionDeadlineAt: string | null;
  /** The buyer-silence horizon the auto-feedback sweep records at (ISO-8601)
   *  — the same anchor + window + no-review guard the sweep evaluates
   *  (backend lib/autoFeedback.ts). The review-defer disclosure renders this
   *  date; a client must never compute one from deliveredAt. Null when the
   *  order cannot earn the projection: not a reviewable status, a review row
   *  already exists, or no anchor timestamp. */
  autoFeedbackAt: string | null;
  slaBreach: OrderSlaBreach | null;
  fulfilmentSnapshot: FulfilmentSnapshot | null;
  /** Latest pending dispatch extension awaiting buyer response, or null. */
  dispatchExtension: DispatchExtension | null;
  moneyProjection: OrderMoneyProjection | null;
  /** Checkout-reservation contract — the listing-hold deadline plus the
   *  reservation's own identity/state so a surface can tell an active hold
   *  from a released one. */
  checkoutExpiresAt: string | null;
  reservationId: string | null;
  /** listing_checkout_reservations.status — the closed hold-state
   *  vocabulary declared by migration 067. */
  reservationStatus: CheckoutReservationStatus | null;
  /** Whether the hold behind this order has lapsed — the server's answer,
   *  decided by the database clock. Never re-derive from the device clock. */
  reservationExpired: boolean;
  /** Server-derived open-resolution flag — an open protection ticket or
   *  non-closed return case. Same predicate the list endpoint projects. */
  hasOpenResolution: boolean;
  buyer: OrderPartyRef | null;
  seller: OrderPartyRef | null;
}

export interface OrderDetailResponse {
  ok: true;
  order: OrderDetailPayload;
}

// ── List projection (GET /users/:userId/orders) ─────────────────────────────

/** The order's open return case and who it is waiting on — null when there
 *  is none. `respondBy` is the seller's response window (after it the buyer
 *  can ask for a step-in); null whenever the case is not waiting on the
 *  seller. `evidenceRequested` is the other clock on the same case and
 *  cannot be derived from `awaiting`. */
export interface OrderReturnCaseSummary {
  id: string;
  status: string;
  awaiting: 'seller' | 'buyer' | null;
  respondBy: string | null;
  evidenceRequested?: boolean;
}

/** One row of GET /users/:userId/orders `items` — the list projection.
 *  Narrower than the detail read: no party objects (buyerUsername /
 *  sellerUsername strings instead), no paidAt/escrow/deadline-estimate
 *  fields, but it DOES carry the server-derived shipByDate,
 *  fulfilmentSnapshot, reservation state, postage breakdown and the
 *  returnCase summary so list rows render without a detail fetch. */
export interface OrderListItem {
  id: string;
  buyerId: string;
  sellerId: string;
  listingId: string;
  listingTitle: string | null;
  listingImageUrl: string | null;
  status: string;
  /** NET merchandise amount — the gross list price is `listSubtotalGbp`. */
  subtotalGbp: number;
  bundleDiscountGbp: number;
  bundleDiscountPct: number;
  listSubtotalGbp: number;
  /** Coupon money line (migrations 428/429) — list rows can state the
   *  applied deduction without a detail fetch. */
  couponDiscountGbp?: number;
  couponCode?: string | null;
  postageFeeGbp: number;
  postageModel: PostageModel;
  postage: PostageBreakdown | null;
  sellerPolicySnapshot: OrderSellerPolicySnapshot | null;
  returnPolicy: OrderReturnPolicySnapshot | null;
  /** The frozen bundle set from quote_snapshot — length > 1 means the
   *  returnPolicy snapshot describes only the primary listing and per-item
   *  policies may differ. Null on single-item and pre-snapshot orders. */
  bundleListingIds: string[] | null;
  totalGbp: number;
  checkoutExpiresAt: string | null;
  reservationId: string | null;
  reservationStatus: CheckoutReservationStatus | null;
  reservationExpired: boolean;
  trackingNumber: string | null;
  shippingProvider: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
  buyerUsername: string | null;
  sellerUsername: string | null;
  /** Server-computed: a buyer-authored review exists (platform auto-feedback
   *  rows don't set it). List read only — the detail read omits it. */
  hasReview: boolean;
  /** The buyer-silence horizon the auto-feedback sweep records at (ISO-8601)
   *  — the same projection the detail read ships. Null when the order cannot
   *  earn it (not a reviewable status, a review exists, no anchor). */
  autoFeedbackAt: string | null;
  /** Server-derived: an open protection claim / return / support ticket is
   *  attached to this order. */
  hasOpenResolution: boolean;
  returnCase: OrderReturnCaseSummary | null;
  /** Server-derived ship-by deadline (ISO) — the latest accepted dispatch
   *  extension wins, otherwise paid_at + dispatch_sla_days. */
  shipByDate: string | null;
  fulfilmentSnapshot: FulfilmentSnapshot | null;
}

export interface UserOrdersResponse {
  ok: true;
  /** Server-truthful count of orders needing this user's action — a
   *  page-scoped count would under-report past page one. */
  needsActionCount: number;
  items: OrderListItem[];
  nextCursor: string | null;
}

// ── Parcel events ───────────────────────────────────────────────────────────

/** One carrier-scan row from GET /orders/:orderId/parcel/events. */
export interface OrderParcelEvent {
  id: number;
  provider: string;
  eventType:
    | 'picked_up'
    | 'in_transit'
    | 'out_for_delivery'
    | 'delivered'
    | 'collection_confirmed'
    | 'delivery_failed'
    | 'returned'
    /** Discrete carrier-reported failures (migration 325). Webhook-ingested
     *  rows may still carry event_type 'delivery_failed' with the discrete
     *  kind on payload.carrierEventType. */
    | 'lost'
    | 'damaged'
    /** Seller-asserted drop-off for integrated-label orders — NOT carrier
     *  evidence. Written by POST /orders/:id/fulfilment/handoff-assertion. */
    | 'handoff_asserted';
  providerEventId: string | null;
  trackingId: string | null;
  occurredAt: string | null;
  receivedAt: string;
  payload: Record<string, unknown>;
}

export interface OrderParcelEventsResponse {
  ok: true;
  source: 'orders_with_parcel_events' | 'orders_status_only';
  order: {
    id: string;
    status: string;
    trackingNumber: string | null;
    shippingProvider: string | null;
    shippedAt: string | null;
    deliveredAt: string | null;
  };
  items: OrderParcelEvent[];
}

// ── Authentication pipeline (GET /orders/:orderId/authentication) ───────────

/** Pipeline statuses emitted by the backend authentication pipeline
 *  (backend lib/authenticationPipeline.ts), plus two endpoint-level
 *  states: 'not_requested' (order never asked for verification) and
 *  'request_pending' (the durable orders.verification_requested flag is
 *  set but the Redis pipeline record is absent). */
export type OrderAuthenticationStatus =
  | 'not_requested'
  | 'request_pending'
  | 'pending_ai_triage'
  | 'ai_triage_complete'
  | 'pending_expert_review'
  | 'expert_review_complete'
  | 'pending_lab_analysis'
  | 'lab_analysis_complete'
  | 'authenticated'
  | 'counterfeit'
  | 'inconclusive'
  | 'cancelled';

export interface OrderAuthentication {
  requested: boolean;
  status: OrderAuthenticationStatus;
  request: {
    id: string;
    listingId: string;
    tier: 1 | 2 | 3 | 4;
    status: OrderAuthenticationStatus;
    createdAt: string;
    updatedAt: string;
    completedAt: string | null;
    aiTriage: {
      confidenceScore: number;
      recommendation: 'pass' | 'review' | 'fail';
      /** Always true — AI triage is a preliminary assessment, not a guarantee. */
      isPreliminary: true;
      triagedAt: string;
    } | null;
    expertReview: { verdict: string; completedAt: string | null } | null;
    labReport: { result: string; submittedAt: string } | null;
    badge: {
      type: 'AI_VERIFIED' | 'EXPERT_VERIFIED' | 'LAB_CERTIFIED';
      certificateId: string;
      authenticator: string;
      method: string;
      confidenceLevel: number;
      issuedAt: string;
      expiresAt: string | null;
    } | null;
  } | null;
  storage?: {
    /** Pipeline state is Redis-backed with a 90-day TTL — not archival. */
    persistence: 'ephemeral';
    recordExpiresAt: string | null;
  };
}

// ── Verification record (GET /orders/:id/verification) ──────────────────────

export type OrderVerificationVerdict =
  | 'matches'
  | 'differs_acceptable'
  | 'differs_drastically';

export type OrderVerificationBuyerDecision =
  | 'accepted'
  | 'refund_requested'
  | 'auto_refund';

/** The verification record behind the authentication pipeline — path,
 *  method, verdict and the buyer-decision window. The two decision writes
 *  open only while a differs_* verdict is recorded and its window is open;
 *  both are idempotent and answer 409 VERIFICATION_NO_WINDOW when there is
 *  nothing to decide. */
export interface OrderVerificationRecord {
  recordId: string;
  path: 'remote_check' | 'pre_verified';
  status: string;
  method: string | null;
  verdict: OrderVerificationVerdict | null;
  verdictNotes: string | null;
  authenticityResult: 'authentic' | 'counterfeit' | 'inconclusive' | null;
  /** Open buyer-decision window — set only on a differs_* verdict. */
  buyerDecisionDueAt: string | null;
  buyerDecision: OrderVerificationBuyerDecision | null;
  buyerDecidedAt: string | null;
  certificateId: string | null;
  dispatchReleasedAt: string | null;
}

// ── Live sale receipt (GET /orders/:orderId/sale-receipt) ───────────────────

/** Clip verdicts the API emits — each non-'available' state is an honest
 *  reason, never a fabricated clip. */
export type SaleReceiptClipStatus =
  | 'available'
  | 'pending'
  | 'no_recording'
  | 'recording_disabled'
  | 'expired';

/** One sanitized sale-moment entry — 'bid' rows come from the bid ledger,
 *  'lot.*' rows from the lot event log. */
export interface SaleReceiptTimelineEntry {
  type: string;
  at: string;
  actorId?: string | null;
  amountGbp?: number | null;
  orderId?: string | null;
  extensionCount?: number | null;
}

/** Party-gated sale-moment receipt for orders won during a live show.
 *  `receipt: null` on the wire means the order was not a live sale
 *  (honest absence, not an error). */
export interface OrderSaleReceipt {
  orderId: string;
  lotId: string;
  sessionId: string;
  sessionTitle: string;
  listingId: string;
  lotNumber: number;
  soldAt: string;
  salePriceGbp: number;
  currency: string;
  /** Bounded retention deadline — the API withholds the clip past this. */
  receiptExpiresAt: string | null;
  expired: boolean;
  issuedAt?: string | null;
  clip: {
    status: SaleReceiptClipStatus;
    /** Session recording URL — only present when status is 'available'. */
    url: string | null;
    /** Lot-open/close offsets inside the session recording (seconds). */
    startSeconds: number | null;
    endSeconds: number | null;
    /** 'session_recording' — the URL is the whole-show recording; the
     *  bounds mark the sale segment inside it. */
    source: 'session_recording' | null;
  };
  timeline: SaleReceiptTimelineEntry[];
}

// ── Order money-movement ledger (GET /orders/:orderId/ledger) ───────────────

/** One posted double-entry leg of an order's money movement — a row of
 *  `ledger_entries` keyed by the order (`source_id = orderId`). The
 *  projection admits the three order-keyed source types: the payment charge
 *  (`order_payment`), the escrow release (`order_delivery`) and the order's
 *  refunds and their reversals (`refund`). `items: []` is the honest empty
 *  projection — the ledger tables may be absent, or nothing has posted yet —
 *  and is never read as a fabricated zero. */
export interface OrderLedgerEntry {
  id: number;
  /** Which side of the leg this entry posts against. For a viewer's own legs
   *  (the ones whose `account` they own) the direction is the viewer's
   *  in/out: credit is money in, debit is money out. */
  direction: 'debit' | 'credit';
  /** Major units, always positive — the sign is carried by `direction`,
   *  never folded into the amount. */
  amountGbp: number;
  sourceType: 'order_payment' | 'order_delivery' | 'refund';
  /** Open on purpose: a line type this build has never seen still renders
   *  (humanized, neutral) instead of being dropped or mislabeled. */
  lineType: string;
  createdAt: string;
  account: {
    ownerType: 'platform' | 'user';
    ownerId: string;
    code: string;
  };
  counterparty: {
    ownerType: 'platform' | 'user';
    ownerId: string;
    code: string;
  };
}
