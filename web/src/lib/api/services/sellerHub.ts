/**
 * Web seller-hub service — mirrors frontend/src/services/sellerHubApi.ts.
 * The overview is a single server-assembled projection; the web UI reads it
 * directly rather than deriving from fixtures.
 */

import { ApiRequestError, fetchJson } from '../http';

export interface SellerHubTaskApi {
  id: string;
  type: string;
  priority: string;
  count: number;
  dueAt: string | null;
  consequence: { kind: 'money' | 'buyer' | 'trust' | 'listing'; amountGbp?: number } | null;
  actionRoute: string;
  actionParams?: Record<string, unknown>;
  actionLabel: string;
}

export interface SellerHubOverviewApi {
  schemaVersion: 2;
  generatedAt: string;
  freshness: Record<string, { asOf: string; state: 'fresh' | 'stale' | 'unavailable' }>;
  tasks: SellerHubTaskApi[];
  topTask: SellerHubTaskApi | null;
  taskSummary: Record<string, number>;
  money: {
    currency: 'GBP';
    availableGbp: number;
    processingGbp: number;
    heldGbp: number;
    nextPayoutAt: string | null;
  } | null;
  inventory: {
    active: number;
    drafts: number;
    paused: number;
    sold: number;
    listedValueGbp: number;
  };
  businessPulse: {
    period: '30d';
    grossSalesGbp: number;
    refundsGbp: number;
    feesGbp: number;
    netSalesGbp: number;
    orders: number;
    completeness: 'complete' | 'partial';
    netSalesPrevPeriodPct: number | null;
    ordersPrevPeriodPct: number | null;
  } | null;
  trust: {
    responseRatePct: number | null;
    avgDispatchDays: number | null;
    totalSales: number;
    positiveRatingPct: number | null;
    calculatedAt: string | null;
  } | null;
  opportunities: Array<{
    listingId: string;
    title: string;
    imageUrl: string | null;
    priceGbp: number | null;
    views30d: number;
  }> | null;
  away: { active: boolean; until: string | null; message: string | null } | null;
}

export async function fetchSellerHubOverview(
  signal?: AbortSignal,
): Promise<SellerHubOverviewApi> {
  const res = await fetchJson<{ ok: boolean; overview: SellerHubOverviewApi }>(
    '/seller-hub/overview',
    undefined,
    { signal },
  );
  return res.overview;
}

export interface SellerInventoryTotals {
  active: number;
  drafts: number;
  paused: number;
  sold: number;
  listedValueGbp: number;
}

export async function fetchSellerInventoryTotals(
  signal?: AbortSignal,
): Promise<SellerInventoryTotals> {
  const res = await fetchJson<{ ok: boolean; totals: SellerInventoryTotals }>(
    '/seller-hub/inventory/totals',
    undefined,
    { signal },
  );
  return res.totals;
}

// ── Seller analytics (self-scoped — :sellerId must be the authed user) ───────

export interface SellerAnalyticsApi {
  totalListings: number;
  activeListings: number;
  totalViews: number;
  totalLikes: number;
  totalSaves: number;
  itemsSold: number;
  revenueGbpMinor: number;
  netSalesGbpMinor: number | null;
  aovGbpMinor: number | null;
  avgRating: number | null;
  reviewCount: number;
  totalSales: number | null;
  comparison: {
    revenueGbpMinor: number;
    itemsSold: number;
    totalViews: number;
    totalLikes: number;
  };
  trend: {
    metric: 'revenue';
    current: Array<{ date: string; value: number }>;
    previous: Array<{ date: string; value: number }>;
  };
}

export async function fetchSellerAnalytics(
  sellerId: string,
  period: '7d' | '30d' | '90d',
  signal?: AbortSignal,
): Promise<SellerAnalyticsApi> {
  const res = await fetchJson<{ ok: boolean; analytics: SellerAnalyticsApi }>(
    `/sellers/${encodeURIComponent(sellerId)}/analytics?period=${period}`,
    undefined,
    { signal },
  );
  return res.analytics;
}

export interface SellerDailyApi {
  date: string;
  views: number;
  likes: number;
  saves: number;
  sales: number;
}

export async function fetchSellerAnalyticsDaily(
  sellerId: string,
  period: '7d' | '30d' | '90d',
  signal?: AbortSignal,
): Promise<SellerDailyApi[]> {
  const res = await fetchJson<{ ok: boolean; days: SellerDailyApi[] }>(
    `/sellers/${encodeURIComponent(sellerId)}/analytics/daily?period=${period}`,
    undefined,
    { signal },
  );
  return res.days;
}

export interface SellerTopPerformerApi {
  id: string;
  title: string;
  priceGbpMinor: number;
  viewsCount: number;
  likesCount: number;
  savedCount: number;
  status: string;
  createdAt: string;
  engagementScore: number;
}

export async function fetchSellerTopPerformers(
  sellerId: string,
  /** The route requires a window — `period` or a startDate+endDate pair
   *  (400 without one). Preset union matches the sibling analytics calls;
   *  30d is the hub's default window. */
  period: '7d' | '30d' | '90d' = '30d',
  signal?: AbortSignal,
): Promise<SellerTopPerformerApi[]> {
  const res = await fetchJson<{ ok: boolean; items: SellerTopPerformerApi[] }>(
    `/sellers/${encodeURIComponent(sellerId)}/analytics/top-performers?period=${period}`,
    undefined,
    { signal },
  );
  return res.items;
}

// ── Per-listing analytics (mobile commerceApi.listingAnalytics) ─────────────
// GET /sellers/:sellerId/analytics/listing/:listingId — self-scoped; every
// field is server-computed (views/saves/offers/purchases, conversion, save
// rate, intent signal, time on market, price history, sold comparables).

export interface SellerListingAnalyticsApi {
  listing: {
    id: string;
    title: string;
    priceGbpMinor: number;
    status: string;
    imageUrl: string | null;
    category: string | null;
    brand: string | null;
    condition: string | null;
    createdAt: string;
    soldAt: string | null;
  };
  views: number;
  saves: number;
  offers: number;
  likes: number;
  purchases: number;
  /** purchases/views % — null when the listing has no views in the window. */
  conversionRate: number | null;
  /** saves/views % — null when views are zero. */
  saveRate: number | null;
  intentSignal:
    | 'high_intent_price_friction'
    | 'low_affinity_photo_needed'
    | 'healthy_velocity'
    | 'stale_reach'
    | null;
  timeOnMarketDays: number;
  priceHistory: Array<{ previousPrice: number; newPrice: number; changedAt: string }>;
  comparables: {
    sampleSize: number;
    minPrice: number | null;
    medianPrice: number | null;
    maxPrice: number | null;
    dateFrom: string | null;
    dateTo: string | null;
  } | null;
}

export async function fetchSellerListingAnalytics(
  sellerId: string,
  listingId: string,
  period: '7d' | '30d' | '90d',
  signal?: AbortSignal,
): Promise<SellerListingAnalyticsApi> {
  const res = await fetchJson<{ ok: boolean; analytics: SellerListingAnalyticsApi }>(
    `/sellers/${encodeURIComponent(sellerId)}/analytics/listing/${encodeURIComponent(listingId)}?period=${period}`,
    undefined,
    { signal },
  );
  return res.analytics;
}

// ── Needs attention (mobile commerceApi.fetchNeedsAttention) ────────────────
// GET /sellers/:sellerId/analytics/attention — active listings under the
// view floor in the window (<10 qualified views), lowest reach first. The
// server computes the verdict; the client only carries it.

export interface SellerNeedsAttentionItem {
  listingId: string;
  title: string;
  coverImageUrl: string | null;
  status: string;
  priceGbp: number;
  category: string | null;
  brand: string | null;
  createdAt: string;
  views: number;
  likes: number;
  offerCount: number;
  reason: string;
  priority: 'high' | 'medium';
}

export async function fetchNeedsAttention(
  sellerId: string,
  options: {
    limit?: number;
    /** Preset window, or an exact startDate+endDate pair (both required
     *  together — the backend rejects a lone bound). */
    period?: '7d' | '30d' | '90d';
    startDate?: string;
    endDate?: string;
  } = {},
  signal?: AbortSignal,
): Promise<SellerNeedsAttentionItem[]> {
  const params = new URLSearchParams();
  params.set('limit', String(options.limit ?? 10));
  if (options.startDate && options.endDate) {
    params.set('startDate', options.startDate);
    params.set('endDate', options.endDate);
  } else {
    params.set('period', options.period ?? '30d');
  }
  const res = await fetchJson<{ ok: boolean; items: SellerNeedsAttentionItem[] }>(
    `/sellers/${encodeURIComponent(sellerId)}/analytics/attention?${params.toString()}`,
    undefined,
    { signal },
  );
  return res.items;
}

// ── Seller standards (mobile sellerStandardsApi.ts) ─────────────────────────
// GET /sellers/:sellerId/standards — recomputed operational metrics, program
// tier and per-criterion defects. Verbatim projection, never recomputed here.

export type SellerStandardsTier = 'standard' | 'performer' | 'top_performer';

export interface SellerStandardsMetrics {
  ordersShipped: number;
  salesVolume: number;
  averageShipTimeDays: number;
  cancellationRate: number;
  returnCaseRate: number;
}

export interface SellerStandardsDefect {
  metric: string;
  threshold: number;
  actual: number;
  gap: number;
}

export interface SellerStandards {
  metrics: SellerStandardsMetrics | null;
  tier: SellerStandardsTier;
  defects: SellerStandardsDefect[];
  appealsAvailable: boolean;
}

export async function fetchSellerStandards(
  sellerId: string,
  signal?: AbortSignal,
): Promise<SellerStandards> {
  const res = await fetchJson<{
    ok: boolean;
    metrics: SellerStandardsMetrics | null;
    tier: SellerStandardsTier;
    defects: SellerStandardsDefect[];
    appealsAvailable: boolean;
  }>(`/sellers/${encodeURIComponent(sellerId)}/standards`, undefined, { signal });
  return {
    metrics: res.metrics,
    tier: res.tier,
    defects: res.defects,
    appealsAvailable: res.appealsAvailable,
  };
}

// POST /sellers/:sellerId/standards/appeal — file an appeal against a defect
// (mobile sellerStandardsApi.submitStandardsAppeal). Creates a review record;
// it never mutates the tier. The backend dedupes on (seller, defect metric)
// while an appeal is open — `alreadyOpen` marks that idempotent replay.

export type StandardsAppealGrounds =
  | 'factual_error'
  | 'carrier_delay'
  | 'system_error'
  | 'mitigating_circumstance';

export interface SubmitStandardsAppealInput {
  /** One of SellerStandardsDefect.metric — the criterion being appealed. */
  defectMetric: string;
  grounds: StandardsAppealGrounds;
  details: string;
  evidenceUrls?: string[];
}

export async function submitStandardsAppeal(
  sellerId: string,
  input: SubmitStandardsAppealInput,
): Promise<{ appealId: string; alreadyOpen: boolean }> {
  const res = await fetchJson<{ ok: boolean; appealId: string; alreadyOpen?: boolean }>(
    `/sellers/${encodeURIComponent(sellerId)}/standards/appeal`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        defectMetric: input.defectMetric,
        grounds: input.grounds,
        details: input.details,
        evidenceUrls: input.evidenceUrls,
      }),
    },
  );
  return { appealId: res.appealId, alreadyOpen: res.alreadyOpen === true };
}

// ── Seller programme (GET /seller-hub/programme) ────────────────────────────
// The backend-owned performance-programme qualification: current tier,
// per-criterion pass/fail with threshold vs actual, and the tier ladder's
// thresholds — all projected verbatim from PROGRAM_CRITERIA in
// lib/sellerPerformance. The client never derives or invents thresholds;
// `measured:false` means no committed orders in the 90-day window.

export interface SellerProgrammeCriterionCount {
  met: boolean;
  value: number;
  required: number;
}

export interface SellerProgrammeCriteria {
  lifetimeOrders: SellerProgrammeCriterionCount;
  orders90d: SellerProgrammeCriterionCount;
  sales90d: SellerProgrammeCriterionCount;
  shipTime90d: { met: boolean; value: number; requiredHours: number };
  cancellationRate90d: { met: boolean; value: number; maxRate: number };
  returnCaseRate90d: { met: boolean; value: number; maxRate: number };
}

export interface SellerProgramme {
  /** False when the seller has no committed orders in the 90-day window —
   *  the UI renders the unmeasured state, never zeroed "facts". */
  measured: boolean;
  tier: SellerStandardsTier;
  qualified: boolean;
  evaluatedAt: string;
  nextEvaluationAt: string;
  metrics: {
    lifetimeOrders: number;
    orders90d: number;
    sales90dGbp: number;
    averageShipTimeHours90d: number;
    cancellationRate90d: number;
    returnCaseRate90d: number;
  } | null;
  criteria: SellerProgrammeCriteria;
  thresholds: {
    /** The five base criteria for the Performer tier. */
    performer: {
      lifetimeOrders: number;
      orders90d: number;
      sales90dGbp: number;
      maxShipTimeHours: number;
      maxCancellationRate: number;
      maxReturnCaseRate: number;
    };
    /** The additional (tighter) criteria the Top performer tier requires —
     *  on top of the full base set staying met. */
    topPerformer: {
      lifetimeOrders: number;
      maxShipTimeHours: number;
      maxCancellationRate: number;
    };
  };
}

export async function fetchSellerProgramme(
  signal?: AbortSignal,
): Promise<SellerProgramme> {
  const res = await fetchJson<{ ok: boolean; programme: SellerProgramme }>(
    '/seller-hub/programme',
    undefined,
    { signal },
  );
  return res.programme;
}

// ── Batch command (mobile sellerHubApi.submitSellerHubBatchCommand) ─────────
// POST /seller-hub/batch-command — durable per-item receipts; a partial batch
// is a truthful result, never rolled back on the client.

export type SellerHubBatchCommand = 'pause' | 'resume' | 'delete' | 'edit';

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
  patch?: SellerHubListingEditPatch;
}

export interface SellerHubBatchResult {
  listingId: string;
  state: 'applied' | 'rejected' | 'conflict';
  newStatus?: string;
  reason?: string;
  currentStatus?: string;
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
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ command, items, idempotencyKey }),
  });
}

// ── Promotions (mobile promotionsApi.ts — flat-fee "Sponsored" placement) ────
// The seller pays a fixed GBP/day fee debited from the payable balance once
// per active UTC day; the listing occupies labelled Sponsored slots. Stats are
// real posted spend + deduped impression/click events — never estimates.

export type PromotionStatus = 'active' | 'paused' | 'exhausted' | 'ended';
export type PromotionDurationDays = 7 | 14 | 30;

export const PROMOTION_MIN_DAILY_BUDGET_MINOR = 100;
export const PROMOTION_MAX_DAILY_BUDGET_MINOR = 50_000;
export const PROMOTION_DURATIONS_DAYS: readonly PromotionDurationDays[] = [7, 14, 30];

export interface SellerPromotion {
  id: string;
  listingId: string;
  status: PromotionStatus;
  dailyBudgetMinor: number;
  dailyBudgetGbp: number;
  spendDay: string | null;
  chargedTodayMinor: number;
  pausedReason?: string | null;
  startsAt: string;
  /** NULL for Boost-shop enrolments — they run while the boost is on. */
  endsAt: string | null;
  createdAt: string;
  /** Set when the promotion was created by a Boost shop enrolment. */
  shopBoostId?: string | null;
  listingTitle?: string | null;
  listingImageUrl?: string | null;
  totalSpendMinor?: number;
  totalSpendGbp?: number;
}

export interface PromotionStats {
  promotionId: string;
  status: PromotionStatus;
  totalSpendMinor: number;
  totalSpendGbp: number;
  chargedDays: number;
  lastChargeDay: string | null;
  chargedTodayMinor: number;
  impressions: number;
  clicks: number;
}

export interface CreatePromotionResult {
  ok: boolean;
  promotion: SellerPromotion;
  charge?: {
    outcome: 'charged' | 'already_charged' | 'insufficient_balance' | 'not_active';
    amountMinor: number;
  };
  replayed?: boolean;
  /** Failure payloads carry these — surfaced verbatim, never swallowed. */
  code?: string;
  error?: string;
}

export async function createListingPromotion(input: {
  listingId: string;
  dailyBudgetMinor: number;
  durationDays: PromotionDurationDays;
  idempotencyKey?: string;
}): Promise<CreatePromotionResult> {
  return fetchJson<CreatePromotionResult>('/seller/promotions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      listingId: input.listingId,
      dailyBudgetMinor: input.dailyBudgetMinor,
      durationDays: input.durationDays,
      idempotencyKey:
        input.idempotencyKey ??
        (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `promo-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`),
    }),
  });
}

export async function fetchSellerPromotions(
  signal?: AbortSignal,
): Promise<SellerPromotion[]> {
  const payload = await fetchJson<{ ok: boolean; promotions: SellerPromotion[] }>(
    '/seller/promotions',
    undefined,
    { signal },
  );
  return payload.promotions ?? [];
}

// ── Seller coupons (migration 428) ────────────────────────────────────────
// The eBay seller-marketing coupon family (CreateCouponActivity grammar,
// OBSERVED via REA). Redeem is the buyer-side validation the bag reads;
// use counting happens at order creation, never here.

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

export async function fetchSellerCoupons(
  signal?: AbortSignal,
): Promise<SellerCoupon[]> {
  const payload = await fetchJson<{ ok: boolean; coupons?: SellerCoupon[] }>(
    '/seller/coupons',
    undefined,
    { signal },
  );
  return payload.coupons ?? [];
}

export async function createSellerCoupon(input: {
  code?: string;
  discountPct: number;
  minSubtotalGbp?: number;
  maxUses?: number;
  expiresAt?: string;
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
    throw new ApiRequestError(payload.error ?? 'The coupon could not be created', undefined, payload);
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
    throw new ApiRequestError(payload.error ?? 'The coupon could not be sent', undefined, payload);
  }
  return {
    delivered: payload.delivered ?? 0,
    skipped: payload.skipped ?? 0,
    code: payload.code ?? '',
    discountPct: payload.discountPct ?? 0,
  };
}

/** Buyer-side validation (the checkout's seam). The server answers its own
 *  fail-closed code (COUPON_NOT_FOUND / INACTIVE / EXPIRED / EXHAUSTED /
 *  BELOW_MINIMUM) as a thrown ApiRequestError whose message IS the copy —
 *  never re-worded. Validation never consumes a use; the order-creation
 *  transaction counts it. */
export interface CouponRedemption {
  code: string;
  discountPct: number;
  discountGbp: number;
  minSubtotalGbp: number | null;
}

export async function redeemCoupon(
  code: string,
  subtotalGbp: number,
): Promise<CouponRedemption> {
  const payload = await fetchJson<{
    ok: boolean;
    code?: string;
    discountPct?: number;
    discountGbp?: number;
    minSubtotalGbp?: number | null;
    error?: string;
  }>('/coupons/redeem', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, subtotalGbp }),
  });
  if (!payload.ok) {
    throw new ApiRequestError(payload.error ?? 'That code is not valid', undefined, payload);
  }
  return {
    code: payload.code ?? code.toUpperCase(),
    discountPct: payload.discountPct ?? 0,
    discountGbp: payload.discountGbp ?? 0,
    minSubtotalGbp: payload.minSubtotalGbp ?? null,
  };
}

// ── Listing Bump (migration 423) ─────────────────────────────────────────
// The one-off paid re-surfacing action — the counterpart of the daily-fee
// promotion. The fee table is server-owned (GET /seller/bump-pricing); the
// UI never hardcodes a price. Failures (402 insufficient balance, 409
// already active) surface as thrown ApiRequestErrors whose `details` carry
// the server's code — the sheet renders them verbatim, never swallows them.

export interface BumpPricingRow {
  durationDays: 1 | 3 | 7;
  priceMinor: number;
  priceGbp: string;
}

export interface ListingBumpState {
  id: string;
  listingId: string;
  sellerId: string;
  priceMinor: number;
  durationDays: number;
  chargedAt: string;
  expiresAt: string;
  status: 'active' | 'expired';
}

export interface ListingBumpStateResult {
  ok: boolean;
  active: ListingBumpState | null;
  latest: ListingBumpState | null;
  pricing: BumpPricingRow[];
}

export interface CreateListingBumpResult {
  ok: boolean;
  bump?: ListingBumpState;
  replayed?: boolean;
}

export async function fetchBumpPricing(
  signal?: AbortSignal,
): Promise<BumpPricingRow[]> {
  const payload = await fetchJson<{ ok: boolean; pricing: BumpPricingRow[] }>(
    '/seller/bump-pricing',
    undefined,
    { signal },
  );
  return payload.pricing ?? [];
}

export async function fetchListingBumpState(
  listingId: string,
  signal?: AbortSignal,
): Promise<ListingBumpStateResult> {
  return fetchJson<ListingBumpStateResult>(
    `/listings/${encodeURIComponent(listingId)}/bump`,
    undefined,
    { signal },
  );
}

export async function createListingBump(input: {
  listingId: string;
  durationDays: 1 | 3 | 7;
  idempotencyKey?: string;
}): Promise<CreateListingBumpResult> {
  return fetchJson<CreateListingBumpResult>(
    `/listings/${encodeURIComponent(input.listingId)}/bump`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        durationDays: input.durationDays,
        idempotencyKey:
          input.idempotencyKey ??
          (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `bump-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`),
      }),
    },
  );
}

export interface PromotionActionResult {
  ok: boolean;
  promotion: SellerPromotion;
  charge?: { outcome: string; amountMinor: number };
  code?: string;
  error?: string;
}

export function pauseListingPromotion(promotionId: string): Promise<PromotionActionResult> {
  return fetchJson<PromotionActionResult>(
    `/seller/promotions/${encodeURIComponent(promotionId)}/pause`,
    { method: 'POST' },
  );
}

export function resumeListingPromotion(promotionId: string): Promise<PromotionActionResult> {
  return fetchJson<PromotionActionResult>(
    `/seller/promotions/${encodeURIComponent(promotionId)}/resume`,
    { method: 'POST' },
  );
}

export function endListingPromotion(promotionId: string): Promise<PromotionActionResult> {
  return fetchJson<PromotionActionResult>(
    `/seller/promotions/${encodeURIComponent(promotionId)}/end`,
    { method: 'POST' },
  );
}

export async function fetchPromotionStats(
  promotionId: string,
  signal?: AbortSignal,
): Promise<PromotionStats> {
  const payload = await fetchJson<{ ok: boolean; stats: PromotionStats }>(
    `/seller/promotions/${encodeURIComponent(promotionId)}/stats`,
    undefined,
    { signal },
  );
  return payload.stats;
}

// ── Boost shop (migration 350) — whole-shop promotion scope ─────────────────
// One toggle boosts every live listing. Billing is unchanged: each boosted
// listing carries its own flat per-day fee at the boost's per-listing budget,
// so the honest daily cost is per-listing budget × boosted listings. Every
// figure here is real posted state — no estimates, no fee-on-sale.

/** One live enrolment row under Boost shop — the per-listing breakdown
 *  behind the aggregate rollup. Every figure is real posted state. */
export interface ShopBoostEnrolment {
  listingId: string;
  /** NULL when the listing row can't be joined — the UI falls back, never
   *  fabricates a title. */
  title: string | null;
  thumb: string | null;
  /** This enrolment's flat daily fee — the boost's per-listing budget. */
  dailyBudgetMinor: number;
  /** Posted for the current UTC day — 0 when today's fee hasn't billed. */
  spendTodayMinor: number;
  /** Lifetime posted spend under this enrolment. */
  totalSpendMinor: number;
  status: PromotionStatus;
}

export interface ShopBoostStatus {
  id: string;
  status: 'active' | 'ended';
  perListingDailyBudgetMinor: number;
  perListingDailyBudgetGbp: number;
  startedAt: string;
  endedAt: string | null;
  /** Listings currently serving under the boost. */
  boostedListings: number;
  pausedListings: number;
  /** Enrolments that stopped because the payable balance ran out. */
  exhaustedListings: number;
  /** Committed per-day cost if every active enrolment charges. */
  dailyTotalMinor: number;
  dailyTotalGbp: number;
  /** Actually posted for the current UTC day. */
  chargedTodayMinor: number;
  /** Lifetime posted spend under this boost. */
  totalSpendMinor: number;
  totalSpendGbp: number;
  impressions: number;
  clicks: number;
  /** Per-listing breakdown — live enrolments only (ended rows drop out),
   *  top spenders first, bounded server-side at 500. Optional so a
   *  pre-breakdown payload still parses. */
  enrolments?: ShopBoostEnrolment[];
}

export interface ShopBoostEnrolmentReport {
  enrolled: number;
  chargedToday: number;
  /** Enrolments whose listing-day fee already posted under another
   *  promotion — same-day coverage is never billed twice. */
  coveredToday?: number;
  exhaustedToday: number;
  unservableToday: number;
}

export interface ShopBoostEnableResult {
  ok: boolean;
  shopBoost: ShopBoostStatus;
  enrolment?: ShopBoostEnrolmentReport;
  code?: string;
  error?: string;
}

export async function fetchShopBoost(
  signal?: AbortSignal,
): Promise<ShopBoostStatus | null> {
  const payload = await fetchJson<{ ok: boolean; shopBoost: ShopBoostStatus | null }>(
    '/seller/shop-boost',
    undefined,
    { signal },
  );
  return payload.shopBoost ?? null;
}

export function enableShopBoost(input: {
  perListingDailyBudgetMinor: number;
}): Promise<ShopBoostEnableResult> {
  return fetchJson<ShopBoostEnableResult>('/seller/shop-boost', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ perListingDailyBudgetMinor: input.perListingDailyBudgetMinor }),
  });
}

export function endShopBoost(): Promise<{
  ok: boolean;
  shopBoost: { id: string; status: 'ended'; endedAt: string | null };
  endedListings: number;
  code?: string;
  error?: string;
}> {
  return fetchJson('/seller/shop-boost/end', { method: 'POST' });
}

// ── Account preferences (mobile accountApi.ts) ───────────────────────────────
// GET/PATCH /users/me/preferences — the real user-settings endpoint. The
// seller-hub shop settings surface uses it for holiday/away mode; the backend
// rejects past return dates and clears stored away fields when holiday mode
// turns off.

export interface AccountPreferences {
  holidayMode: boolean;
  holidayModeUntil: string | null;
  /** Seller-authored note shown to buyers while away; null clears it. */
  awayMessage: string | null;
  privateProfile: boolean;
}

export interface UpdateAccountPreferencesInput {
  holidayMode?: boolean;
  /** ISO-8601 future instant, or null to clear. Ignored while holidayMode
   *  stays off — the store never keeps a stale "until". */
  holidayModeUntil?: string | null;
  awayMessage?: string | null;
}

export async function fetchAccountPreferences(
  signal?: AbortSignal,
): Promise<AccountPreferences> {
  const res = await fetchJson<{ ok: boolean; preferences: AccountPreferences }>(
    '/users/me/preferences',
    undefined,
    { signal },
  );
  return res.preferences;
}

export async function updateAccountPreferences(
  input: UpdateAccountPreferencesInput,
): Promise<AccountPreferences> {
  const res = await fetchJson<{ ok: boolean; preferences: AccountPreferences }>(
    '/users/me/preferences',
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return res.preferences;
}
