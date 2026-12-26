/**
 * Seller Hub API — server-backed aggregate for the Seller Hub OS (v2).
 *
 * Per closure program 05_SELLER_HUB_AND_PROFILE_OS and Report 17:
 * no frontend approximation of financial KPIs. All money, tasks, and
 * inventory counts come from the server aggregate endpoint.
 *
 * The v2 contract adds:
 * - schemaVersion, freshness per source
 * - cross-domain tasks (ship orders, offers, listing issues, payout holds)
 * - money posture (available, processing, held, next payout)
 * - business pulse from settled order/ledger facts (not asking price)
 * - topTask for the first-viewport dominant object
 */

import { fetchJson } from '../lib/apiClient';
// The return-case vocabulary belongs to the returns surface. The hub queue is
// about the same cases the order page answers, so it borrows the same types
// rather than inventing a seller-hub dialect of them.
import type { ReturnCaseStatus, ReturnRemedy } from './returnsApi';

// ── Task types ──
// Mirrors the backend union in `routes/sellerHub.ts:48-69`. `respond_return_case`
// is a buyer's return case waiting on the seller's answer: the order it was opened
// against is where that answer is given, so its actionParams carry an orderId.
export type SellerHubTaskType =
  | 'ship_order'
  | 'respond_offer'
  | 'respond_return_case'
  | 'listing_issue'
  | 'catalogue_awaiting'
  | 'verification_demand'
  | 'payout_hold';

export type SellerHubTaskPriority = 'critical' | 'high' | 'normal' | 'low';

export interface SellerHubTask {
  id: string;
  type: SellerHubTaskType;
  priority: SellerHubTaskPriority;
  count: number;
  dueAt: string | null;
  consequence: { kind: 'money' | 'buyer' | 'trust' | 'listing'; amountGbp?: number } | null;
  actionRoute: string;
  /**
   * Backend-emitted deep-link params for `actionRoute` — e.g. the seller/
   * needs-action scope for MyOrders, or the real batchId for
   * CatalogImportProgress. Absent params mean the route's default surface.
   */
  actionParams?: Record<string, unknown>;
  actionLabel: string;
}

export interface SellerHubFreshnessEntry {
  asOf: string;
  state: 'fresh' | 'stale' | 'unavailable';
}

export interface SellerHubMoney {
  currency: 'GBP';
  availableGbp: number;
  processingGbp: number;
  heldGbp: number;
  nextPayoutAt: string | null;
}

/**
 * Seller trust posture, projected from the backend-owned seller_trust row.
 * Null when the seller has no trust row — render nothing (fail-closed).
 * Individual signals may be null — hide per-signal chips, never placeholders.
 */
export interface SellerHubTrust {
  responseRatePct: number | null;
  avgDispatchDays: number | null;
  totalSales: number;
  positiveRatingPct: number | null;
  /** Last recompute time of the projection. Null when unknown. */
  calculatedAt: string | null;
}

/**
 * Near-winner: an active listing with real 30-day view volume and zero
 * 30-day sales. Empty array = none found; null = source unavailable.
 */
export interface SellerHubOpportunity {
  listingId: string;
  title: string;
  imageUrl: string | null;
  priceGbp: number | null;
  views30d: number;
}

/**
 * The seller's own away state, evaluated server-side with the same
 * effective-away predicate the commerce gates use. `active` is only true
 * while the pause is in force — a past return date already expired it.
 * Null when the source row could not be read; the UI renders nothing.
 */
export interface SellerHubAway {
  active: boolean;
  until: string | null;
  message: string | null;
  /**
   * Return cases whose seller response window closed inside this declared
   * absence. Being away pauses new orders; it does not pause a claim a buyer
   * has already opened against something already sold, so the obligations that
   * ran during the pause are named here rather than discovered on return.
   * Counted server-side (routes/sellerHub.ts) because only the server holds the
   * absence interval and the case windows — the client never derives either.
   * Null when the return-case source could not be read, which renders nothing;
   * 0 means the seller is away and nothing has passed them.
   */
  returnWindowsClosedWhileAway: number | null;
}

export interface SellerHubBusinessPulse {
  period: '30d';
  grossSalesGbp: number;
  refundsGbp: number;
  feesGbp: number;
  netSalesGbp: number;
  orders: number;
  completeness: 'complete' | 'partial';
  /**
   * Net sales change vs the previous 30-day period (percentage points).
   * Null when the previous period had zero sales (division by zero avoided).
   */
  netSalesPrevPeriodPct: number | null;
  /**
   * Order count change vs the previous 30-day period (percentage points).
   * Null when the previous period had zero orders.
   */
  ordersPrevPeriodPct: number | null;
}

/**
 * One of the seller's own open return cases, as the hub read it. Mirrors
 * `routes/sellerHub.ts` SellerOverviewV2.returnCases.
 *
 * `stepInEligibleAt` is the server's response-window value, passed through
 * untouched: the queue reads its deadline from it through
 * `getStepInState` (utils/returnCase.ts) exactly as the order page does, and
 * never computes a window locally. `requestedAmountGbp` null means the buyer
 * asked for the paid total, which is what `orderTotalGbp` states.
 *
 * `proposedRemedy` / `remedyAmountGbp` are what the seller last put on the case
 * and its figure, both null until a remedy is recorded. They are here so the
 * seller's queue can price the case the way the buyer's ledger prices it — with
 * `resolveReturnCaseClaim` (utils/returnCase.ts) — rather than quoting the
 * original request at a claim that has already moved past it.
 */
export interface SellerHubOpenReturnCase {
  returnCaseId: string;
  orderId: string;
  listingId: string;
  title: string;
  imageUrl: string | null;
  status: ReturnCaseStatus;
  requestedAmountGbp: number | null;
  proposedRemedy: ReturnRemedy | null;
  remedyAmountGbp: number | null;
  orderTotalGbp: number;
  openedAt: string;
  stepInEligibleAt: string | null;
  /**
   * What the case records about the parcel that carries the item back.
   *
   * The queue asks a seller to confirm an arrival or inspect an item, and both
   * are judgements about a delivery. The carrier and reference the buyer recorded
   * have to travel with the row that asks, or the seller has to leave the queue to
   * find them. Rendered through describeReturnCaseShipment, the same function the
   * buyer's ledger renders them with, so the two sides of one case describe its
   * parcel the same way. Nulls mean the case records nothing, and the row states
   * nothing rather than an empty claim about a parcel.
   */
  returnCarrier: string | null;
  returnTrackingNumber: string | null;
  returnLabelUrl: string | null;
  /**
   * Whether a request for more evidence is standing on this case, unanswered.
   *
   * Computed by the returns module's own predicate on the read that ranks this queue
   * (backend/api/src/routes/sellerHub.ts, returnCaseEvidenceAskOpenSql), which is the same
   * expression the seller's returns ledger is ranked and counted with - so the two surfaces the
   * same seller uses cannot describe one case differently. It is not a status and not a party: the
   * decision on the case is still the seller's, and `stepInEligibleAt` above is still running on
   * it. What it changes is only what a row may honestly say about what it is waiting on.
   */
  evidenceRequested: boolean;
}

export interface SellerHubOverview {
  schemaVersion: 2;
  generatedAt: string;
  freshness: Record<string, SellerHubFreshnessEntry>;
  tasks: SellerHubTask[];
  topTask: SellerHubTask | null;
  taskSummary: Record<string, number>;
  /**
   * The obligations behind a `respond_return_case` task row. Null when the
   * source could not be read (render nothing, same as the absent task); an
   * empty array means the seller genuinely has no case open against them.
   */
  returnCases: SellerHubOpenReturnCase[] | null;
  money: SellerHubMoney | null;
  inventory: {
    active: number;
    drafts: number;
    paused: number;
    sold: number;
    listedValueGbp: number;
  };
  businessPulse: SellerHubBusinessPulse | null;
  trust: SellerHubTrust | null;
  opportunities: SellerHubOpportunity[] | null;
  away: SellerHubAway | null;
}

interface SellerHubOverviewResponse {
  ok: boolean;
  overview: SellerHubOverview;
}

export async function fetchSellerHubOverview(): Promise<SellerHubOverview> {
  const response = await fetchJson<SellerHubOverviewResponse>('/seller-hub/overview');
  return response.overview;
}

export interface SellerInventoryTotals {
  active: number;
  drafts: number;
  paused: number;
  sold: number;
  /** Held by review. Counted because a held listing is inventory the seller is waiting on. */
  underReview: number;
  /** Queued to go live at a time the seller set. */
  scheduled: number;
  /**
   * Listings with a pending offer awaiting an answer. Counted by the same aggregate, with the same
   * definition the Offers tab asks the server for, so the tab's number and its rows are one set.
   */
  offers: number;
  listedValueGbp: number;
}

interface SellerInventoryTotalsResponse {
  ok: boolean;
  totals: SellerInventoryTotals;
}

export async function fetchSellerInventoryTotals(): Promise<SellerInventoryTotals> {
  const response = await fetchJson<SellerInventoryTotalsResponse>('/seller-hub/inventory/totals');
  return response.totals;
}

// ── Seller momentum (Depop listing-screen grammar, OBSERVED via REA) ──

export interface SellerMomentum {
  /** Listings created today — the DATABASE's calendar day, never the device's. */
  listedToday: number;
  /** Cumulative non-deleted listings the seller has ever posted. */
  listingsPosted: number;
}

interface SellerMomentumResponse {
  ok: boolean;
  momentum: SellerMomentum;
}

export async function fetchSellerMomentum(): Promise<SellerMomentum> {
  const response = await fetchJson<SellerMomentumResponse>('/seller/momentum');
  return response.momentum;
}

// ── Batch command types ──

export type SellerHubBatchCommand = 'pause' | 'resume' | 'delete' | 'edit';

/**
 * Field-edit patch for the 'edit' batch command. Mirrors the backend
 * `listingEditPatchSchema` — the same whitelist PATCH /listings/:id
 * accepts, minus `status` (lifecycle transitions go through the canonical
 * command service) and cover media (verified-upload flow is per-listing).
 */
export interface SellerHubListingEditPatch {
  title?: string;
  description?: string;
  priceGbp?: number;
  category?: string;
  brand?: string;
  size?: string;
  condition?: string;
  originalPriceGbp?: number;
  shippingMethod?: string;
  shippingPayer?: string;
}

export interface SellerHubBatchItem {
  listingId: string;
  expectedVersion?: number;
  /** 'edit' command only — the field patch to apply. */
  patch?: SellerHubListingEditPatch;
}

export interface SellerHubBatchResult {
  listingId: string;
  state: 'applied' | 'rejected' | 'conflict';
  newStatus?: string;
  reason?: string;
  currentStatus?: string;
  /** 'edit' command only — the field keys actually written. */
  appliedFields?: string[];
}

export interface SellerHubBatchResponse {
  ok: boolean;
  batchId: string;
  idempotencyKey: string;
  state: 'complete' | 'partial';
  results: SellerHubBatchResult[];
  appliedCount: number;
  rejectedCount: number;
  conflictCount: number;
}

export async function submitSellerHubBatchCommand(
  command: SellerHubBatchCommand,
  items: SellerHubBatchItem[],
  idempotencyKey: string,
): Promise<SellerHubBatchResponse> {
  return fetchJson<SellerHubBatchResponse>('/seller-hub/batch-command', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({ command, items, idempotencyKey }),
  });
}

/* ─── Seller coupons (migrations 428/429) ─── */

export type SellerCouponState = 'active' | 'disabled' | 'expired' | 'exhausted';

export interface SellerCoupon {
  id: string;
  code: string;
  discountPct: number;
  minSubtotalGbp: number | null;
  maxUses: number | null;
  usesCount: number;
  expiresAt: string | null;
  active: boolean;
  state: SellerCouponState;
  createdAt: string;
}

/** The seller's discount codes (eBay CreateCouponActivity grammar, OBSERVED
 *  via REA). The server derives each row's honest state; the UI never
 *  re-derives expiry or exhaustion from the handset clock. */
export async function fetchSellerCoupons(): Promise<SellerCoupon[]> {
  const payload = await fetchJson<{ ok: boolean; coupons?: SellerCoupon[] }>('/seller/coupons');
  return payload.coupons ?? [];
}

export async function createSellerCoupon(input: {
  code?: string;
  discountPct: number;
}): Promise<SellerCoupon> {
  const payload = await fetchJson<{ ok: boolean; coupon?: SellerCoupon; error?: string }>(
    '/seller/coupons',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  if (!payload.ok || !payload.coupon) {
    throw new Error(payload.error ?? 'The coupon could not be created');
  }
  return payload.coupon;
}

export async function setSellerCouponActive(id: string, active: boolean): Promise<void> {
  await fetchJson<{ ok: boolean }>(`/seller/coupons/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ active }),
  });
}

export async function removeSellerCoupon(id: string): Promise<void> {
  await fetchJson<{ ok: boolean }>(`/seller/coupons/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/** eBay SendCouponActivity grammar (OBSERVED via REA): share one of the
 *  seller's own coupons with a listing's likers. The response states the
 *  real reach — delivered likers and skipped remainder — never a claim the
 *  fan-out didn't make. */
export async function blastCouponToListing(
  listingId: string,
  couponId: string,
): Promise<{ delivered: number; skipped: number; code: string; discountPct: number }> {
  const payload = await fetchJson<{
    ok: boolean;
    delivered?: number;
    skipped?: number;
    code?: string;
    discountPct?: number;
    error?: string;
  }>(`/listings/${encodeURIComponent(listingId)}/coupon-blast`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ couponId }),
  });
  if (!payload.ok) {
    throw new Error(payload.error ?? 'The coupon could not be sent');
  }
  return {
    delivered: payload.delivered ?? 0,
    skipped: payload.skipped ?? 0,
    code: payload.code ?? '',
    discountPct: payload.discountPct ?? 0,
  };
}
