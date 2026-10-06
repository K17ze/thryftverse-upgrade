import { fetchJson } from '../lib/apiClient';
import { createStableId } from '../utils/createStableId';

// ────────────────────────────────────────────────────────────────────────────
// Seller listing promotions — flat-fee "Sponsored" placement (backend routes
// in /seller/promotions, migrations 301–302). The seller pays a fixed GBP/day fee
// debited from their seller_payable ledger balance once per active day; the
// listing then occupies labelled Sponsored slots in discovery. Organic ranking
// is never altered and every sponsored unit carries a server-stamped
// `disclosure` label — the client renders it verbatim and never infers it.
// ────────────────────────────────────────────────────────────────────────────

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
  /**
   * Machine-readable reason for a system-initiated pause (migration 302):
   * 'listing_unservable' | 'seller_restricted'. NULL for seller-initiated
   * pauses and never-paused promotions — 'exhausted' is not a pause and
   * never carries a reason.
   */
  pausedReason?: string | null;
  startsAt: string;
  /**
   * NULL for Boost-shop enrolments — they are open-ended and run while the
   * boost is on (migration 350; the CHECK constraint makes NULL lawful only
   * for boost-owned rows). Never format a null end as a date.
   */
  endsAt: string | null;
  createdAt: string;
  /** Set when this row was created by a Boost shop enrolment. */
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
  charge: { outcome: 'charged' | 'already_charged' | 'insufficient_balance' | 'not_active'; amountMinor: number };
  replayed?: boolean;
}

export interface PromotionActionResult {
  ok: boolean;
  promotion: SellerPromotion;
  charge?: { outcome: string; amountMinor: number };
}

/**
 * Create + activate a flat-fee promotion. `dailyBudgetMinor` is the GBP/day
 * fee in pence (£1–£500). The first day's fee is debited immediately from
 * the seller's payable balance; subsequent days are charged lazily when the
 * promotion is served. `idempotencyKey` defaults to a stable client id so a
 * retried submit never double-creates or double-charges.
 */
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
      idempotencyKey: input.idempotencyKey ?? createStableId('promotion'),
    }),
  });
}

export async function fetchSellerPromotions(): Promise<SellerPromotion[]> {
  const payload = await fetchJson<{ ok: boolean; promotions: SellerPromotion[] }>(
    '/seller/promotions'
  );
  return payload.promotions ?? [];
}

export async function pauseListingPromotion(promotionId: string): Promise<PromotionActionResult> {
  return fetchJson<PromotionActionResult>(
    `/seller/promotions/${encodeURIComponent(promotionId)}/pause`,
    { method: 'POST' }
  );
}

export async function resumeListingPromotion(promotionId: string): Promise<PromotionActionResult> {
  return fetchJson<PromotionActionResult>(
    `/seller/promotions/${encodeURIComponent(promotionId)}/resume`,
    { method: 'POST' }
  );
}

export async function endListingPromotion(promotionId: string): Promise<PromotionActionResult> {
  return fetchJson<PromotionActionResult>(
    `/seller/promotions/${encodeURIComponent(promotionId)}/end`,
    { method: 'POST' }
  );
}

export async function fetchPromotionStats(promotionId: string): Promise<PromotionStats> {
  const payload = await fetchJson<{ ok: boolean; stats: PromotionStats }>(
    `/seller/promotions/${encodeURIComponent(promotionId)}/stats`
  );
  return payload.stats;
}

// ── Boost shop (migration 350) — whole-shop promotion scope ────────────────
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
  /** Committed per-day cost if every active enrolment charges — the "up to
   *  £X/day" ceiling the UI quotes. */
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
  /** Failure payloads (402 INSUFFICIENT_BALANCE / 409
   *  SHOP_BOOST_ALREADY_ACTIVE) surface these verbatim — never swallowed. */
  code?: string;
  error?: string;
}

/** Status + honest spend/reach rollup. `null` = the seller has no active boost. */
export async function fetchShopBoost(): Promise<ShopBoostStatus | null> {
  const payload = await fetchJson<{ ok: boolean; shopBoost: ShopBoostStatus | null }>(
    '/seller/shop-boost'
  );
  return payload.shopBoost ?? null;
}

/**
 * Enable Boost shop. `perListingDailyBudgetMinor` is the flat GBP/day fee per
 * boosted listing in pence (£1–£500 — same bounds as a standalone promotion).
 * Enrolment + day-1 billing happen server-side before this returns. 402 when
 * the payable balance can't cover one listing's fee; 409 when a boost is
 * already on (the payload then carries the live boost — reconcile, don't
 * treat as an error).
 */
export function enableShopBoost(input: {
  perListingDailyBudgetMinor: number;
}): Promise<ShopBoostEnableResult> {
  return fetchJson<ShopBoostEnableResult>('/seller/shop-boost', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      perListingDailyBudgetMinor: input.perListingDailyBudgetMinor,
    }),
  });
}

/**
 * End the active boost — every enrolment row ends, listings leave Sponsored
 * placements immediately, and no further daily fees post (today's charges
 * already posted stand). 404 NO_ACTIVE_BOOST when nothing is on.
 */
export function endShopBoost(): Promise<{
  ok: boolean;
  shopBoost: { id: string; status: 'ended'; endedAt: string | null };
  endedListings: number;
  code?: string;
  error?: string;
}> {
  return fetchJson('/seller/shop-boost/end', { method: 'POST' });
}

/**
 * Record a buyer tap-through on a Sponsored unit. Fire-and-forget from the
 * tile's press handler — the server dedupes per viewer so a double-tap can't
 * inflate clicks, and the tile never blocks navigation on this call.
 */
export function recordPromotionClick(promotionId: string): void {
  fetchJson(`/promotions/${encodeURIComponent(promotionId)}/click`, {
    method: 'POST',
  }).catch(() => {
    // Analytics-only: a failed click record never surfaces to the user and
    // never blocks the listing navigation it accompanied.
  });
}
