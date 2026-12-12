/**
 * Seller Hub view models — pure mappers from service/store data to the
 * module prop shapes. Kept out of the screen so the orchestrator stays lean
 * and the mappings stay unit-testable.
 */

import { isTerminalStatus, normaliseOrderStatus } from '../../utils/orderDetailLogic';
import { awaitsDispatch } from '../../../../packages/domain/orderStatus';
import { formatFiatAmount, numberFormatFor } from '../../utils/currency';
import { CURRENCIES, DEFAULT_CURRENCY_CODE, type SupportedCurrencyCode } from '../../constants/currencies';
import type { CommerceUserOrder } from '../../services/commerceApi';
import type { ListingApiItem } from '../../services/listingsApi';
import type { SellerHubOverview, SellerHubTask } from '../../services/sellerHubApi';
import type { SellerOrderPreview } from './SellerOrdersModule';
import type { SellerThumbRailItem } from './SellerThumbRail';

type MoneyFormatter = (value: number | null | undefined) => string;

interface ListingLike {
  id: string;
  title: string | null;
  price: number | null;
  images: string[];
  sellerId: string | null;
  isSold?: boolean | null;
}

/**
 * The seller's own money, written in the currency it arrives in.
 *
 * Every figure this screen shows is stamped with its currency at the source: `SellerHubMoney.currency`
 * (`services/sellerHubApi.ts:51-57`) and the backend writes the currency beside the money it emits
 * (`backend/api/src/routes/creatorAnalytics.ts:880,1147,1171`, `routes/auctions.ts:1149,1346`). This
 * mapper is the last step before a pound sign reaches the seller, so it is where that stamp is either
 * honoured or thrown away.
 *
 * Depop, read out of its shipped APK, is built the other way. `com.depop.mc8.G()` is the only money
 * formatter in that app — `return new ymf(K(), w());` (`com.depop.mc8.java:532-533`) — where `K()` is
 * `NumberFormat.getCurrencyInstance(wqh.a())` (evidence ev_10cd45897f1027c0e395e747a797f7017f8347a8e524de720a05217db091492d)
 * and `w()` is `DecimalFormatSymbols.getInstance(wqh.a())` (evidence ev_53956138646875262f88a58f44dd57325fec2edc779c8747c2f7a6f4213a59fc),
 * and `wqh.a()` is `Locale.getDefault()` from `LocaleModule_ProvideUserLocaleFactory` (evidence ev_825670707a1590199705a5b59de4c5511e3b8441415f0fc9c6630b693361cf0b).
 * The reader's locale supplies grouping and separators; the currency is supplied per call, as an
 * argument: `ymf.a(bigDecimal, currency, false)` at `partial_refunds/app/PartialRefundsFragment.java:131,306,367`
 * and `partial_refunds/view/RefundFixedAmountCell.java:176`, and that one instance is injected into some
 * forty classes rather than each screen formatting money for itself.
 *
 * Thryftverse already has the same shape in `utils/currency.ts`, which reads a currency's conventions
 * out of `CURRENCIES` (`GBP → en-GB`, `INR → en-IN`, `JPY → ja-JP`), and in
 * `CreatorAnalyticsEarnings.tsx:30-69`, which passes the ledger currency the API reported. What this
 * mapper had instead was a second `Intl` configuration with `en-GB` typed into it and a currency implied
 * by the function's name. The compact presentation of a six-figure aggregate stays here — that is this
 * screen's layout decision. The symbol, the locale, the grouping and the decimals come from the
 * currency, which is the only place they are decided in this app.
 */
export function formatLedgerMoney(
  amount: number | null | undefined,
  currency: SupportedCurrencyCode = DEFAULT_CURRENCY_CODE,
): string {
  if (amount == null || !Number.isFinite(amount)) return '—';
  if (Math.abs(amount) < 100_000) return formatFiatAmount(amount, currency);

  const meta = CURRENCIES[currency];
  try {
    // The compact presentation is this screen's layout decision; the formatter
    // itself is the money module's, and it is built once for the shape rather
    // than once per row of the earnings ledger.
    return numberFormatFor(meta.locale, {
      style: 'currency',
      currency,
      notation: 'compact',
      maximumFractionDigits: 1,
      minimumFractionDigits: 0,
    }).format(amount);
  } catch {
    return formatFiatAmount(amount, currency);
  }
}

/**
 * Dispatch work leads by its earliest confirmed ship-by — the same
 * bucketing sort=work applies server-side. Orders the seller can no longer
 * dispatch (dispatched, awaiting the buyer, failures mid-resolution) trail
 * the dispatch queue; settled history keeps its recency order last.
 *
 * The queue is the shared vocabulary's `awaitsDispatch`, not a set of status
 * spellings kept here: this file used to hold its own {paid, processing,
 * preparing} list, which is the same answer for any row the API can produce
 * and a private one besides.
 */

function orderDeadlineMs(order: CommerceUserOrder): number | null {
  const ms = order.shipByDate ? Date.parse(order.shipByDate) : NaN;
  return Number.isFinite(ms) ? ms : null;
}

function byNewest(a: CommerceUserOrder, b: CommerceUserOrder): number {
  return Date.parse(b.createdAt) - Date.parse(a.createdAt);
}

function byDeadlineThenNewest(a: CommerceUserOrder, b: CommerceUserOrder): number {
  const aDue = orderDeadlineMs(a);
  const bDue = orderDeadlineMs(b);
  if (aDue === null && bDue === null) return byNewest(a, b);
  if (aDue === null) return 1;
  if (bDue === null) return -1;
  return aDue - bDue || byNewest(a, b);
}

export function toOrderPreviews(orders: CommerceUserOrder[]): SellerOrderPreview[] {
  const dispatchable: CommerceUserOrder[] = [];
  const otherActive: CommerceUserOrder[] = [];
  const settled: CommerceUserOrder[] = [];
  for (const order of orders) {
    const status = normaliseOrderStatus(order.status);
    if (isTerminalStatus(status)) settled.push(order);
    else if (awaitsDispatch(status)) dispatchable.push(order);
    else otherActive.push(order);
  }
  dispatchable.sort(byDeadlineThenNewest);
  settled.sort(byNewest);
  return [...dispatchable, ...otherActive, ...settled]
    .slice(0, 6)
    .map((order) => ({
      id: order.id,
      title: order.listingTitle || 'Ordered item',
      imageUri: order.listingImageUrl,
      totalGbp: order.totalGbp,
      status: order.status,
      createdAt: order.createdAt,
      shipByDate: order.shipByDate ?? null,
    }));
}

/**
 * Ship-order tasks are covered by the order rail — keep task rows for
 * everything else (offers, listing issues, payout holds, imports).
 */
export function splitTasks(
  overview: Pick<SellerHubOverview, 'tasks' | 'topTask'>,
  hasOrderRail: boolean
): { tasks: SellerHubTask[]; topTask: SellerHubTask | null } {
  const tasks = overview.tasks.filter((t) => t.type !== 'ship_order' || !hasOrderRail);
  const topTask =
    overview.topTask && tasks.some((t) => t.id === overview.topTask!.id)
      ? overview.topTask
      : null;
  return { tasks, topTask };
}

function toRailItem(listing: ListingLike, formatMoney: MoneyFormatter): SellerThumbRailItem {
  return {
    id: listing.id,
    imageUri: listing.images?.[0] ?? null,
    label: listing.title || 'Saved piece',
    meta: listing.price != null ? formatMoney(listing.price) : undefined,
  };
}

/** Saved + wishlisted pieces resolved against the listings cache. */
export function toSavedRailItems(
  savedIds: string[],
  wishlistIds: string[],
  listings: ListingLike[],
  formatMoney: MoneyFormatter
): SellerThumbRailItem[] {
  const ids = new Set([...savedIds, ...wishlistIds]);
  return listings.filter((l) => ids.has(l.id)).slice(0, 6).map((l) => toRailItem(l, formatMoney));
}

/**
 * Seller Hub triage summary — the seller's next action, stated once.
 * Pure and unit-testable: ship count plus the sum of evidenced consequence
 * amounts. Zero at-stake omits money language at the call site.
 */
export function summarizeTriage(
  tasks: SellerHubTask[]
): { pendingOrdersCount: number; atStakeGbp: number } {
  return {
    pendingOrdersCount: tasks
      .filter((t) => t.type === 'ship_order')
      .reduce((sum, t) => sum + t.count, 0),
    atStakeGbp: tasks.reduce(
      (sum, t) =>
        sum + (t.consequence?.amountGbp != null && t.consequence.amountGbp > 0 ? t.consequence.amountGbp : 0),
      0,
    ),
  };
}

/** The seller's own live catalog, from the dedicated own-listings endpoint. */
export function toOwnListingRailItems(
  items: ListingApiItem[],
  formatMoney: MoneyFormatter
): SellerThumbRailItem[] {
  return items
    .filter((l) => l.status !== 'sold' && l.status !== 'deleted' && l.status !== 'removed')
    .slice(0, 6)
    .map((l) => ({
      id: l.id,
      imageUri: l.images?.[0] ?? l.imageUrl ?? null,
      label: l.title || 'Your listing',
      meta: l.priceGbp != null ? formatMoney(l.priceGbp) : undefined,
    }));
}
