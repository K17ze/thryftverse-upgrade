/**
 * Checkout view model — pure derivations for /checkout, keeping the page
 * thin. Ports of the mobile components/checkout/checkoutViewModels.ts
 * semantics, adapted to the web's multi-parcel (per-seller) bag:
 *
 *  - checkoutTotalsWithDelivery: the ledger when each buyer-paid parcel
 *    carries a chosen delivery quote instead of the flat fee.
 *  - buildPartialDataPrompt: one quiet banner naming the first missing
 *    capability (address → payment), mirroring buildPartialDataPrompt.
 *  - computeCheckoutSteps: the Delivery/Payment/Review dot states.
 */

import type { Listing, PaymentMethod } from '@/lib/contracts/domain';
import type { AppIconName } from '@/components/ui/Icon';
import { sellerGroups, type SellerGroup } from '@/lib/data/fixtures';
import { protectionFeeFor } from '@/lib/data/fixtures-commerce';
import { SELLER_COVERED_POSTAGE_LABEL } from '@/lib/commerce/postage';
import type { CheckoutTotals } from '@/lib/commerce/postage';
import {
  defaultParcelQuote,
  type CheckoutDeliveryQuote,
} from '@/lib/data/fixtures-checkout';

/** Parcel selection map — chosen quote per sellerId. Parcels without an
 *  entry ride the default quote (the flat-fee equivalent). */
export type DeliverySelection = Record<string, CheckoutDeliveryQuote>;

/** A parcel the seller ships on their own tab — no buyer-paid delivery
 *  choice exists for it (shippingPayer === 'seller' on every item). The
 *  backend honours listings.shipping_payer at order-write (W30-A), so
 *  this reads true in live mode too — a fully covered parcel bills £0. */
export function parcelSellerCovered(group: SellerGroup): boolean {
  return (
    group.items.length > 0 &&
    group.items.every((item) => item.shippingPayer === 'seller')
  );
}

/** Per-item postage honesty — a seller-paid line bills the buyer £0
 *  server-side; only those lines may wear this label. Re-exported from
 *  lib/commerce/postage so PDP/tile surfaces share the same string. */
export { SELLER_COVERED_POSTAGE_LABEL };
/** The opt-in group rate — rendered only when the server-published
 *  seller flag (GET /sellers/:id → combinedPostage) is on. */
export const COMBINED_POSTAGE_LABEL = 'Combined postage';

/** Read a seller's combined-postage opt-in from either container shape
 *  the caller carries (Map from useSellerBundlePcts, or a plain record). */
export function sellerCombinedOptIn(
  map: ReadonlyMap<string, boolean> | Record<string, boolean> | undefined,
  sellerId: string,
): boolean {
  if (!map) return false;
  if (typeof (map as ReadonlyMap<string, boolean>).get === 'function') {
    return (map as ReadonlyMap<string, boolean>).get(sellerId) === true;
  }
  return (map as Record<string, boolean>)[sellerId] === true;
}

/** The quote a parcel is priced on — the buyer's pick, or the default
 *  catalogue quote. Seller-covered parcels return null (no charge).
 *  `allowDefault: false` (live mode) returns null for unresolved parcels —
 *  a fabricated estimate must never price a live order summary. */
export function parcelQuote(
  group: SellerGroup,
  selection: DeliverySelection,
  opts?: { allowDefault?: boolean },
): CheckoutDeliveryQuote | null {
  if (parcelSellerCovered(group)) return null;
  return selection[group.sellerId] ?? (opts?.allowDefault === false ? null : defaultParcelQuote());
}

/** Postage for one parcel under the selection — 0 when seller-covered. */
export function parcelPostageWithSelection(
  group: SellerGroup,
  selection: DeliverySelection,
  opts?: { allowDefault?: boolean },
): number {
  return parcelQuote(group, selection, opts)?.priceFromGbp ?? 0;
}

/**
 * The quote one bag item will actually bind at order-create — the exact
 * pick the payment path makes (useCheckoutPaymentExecution): the parcel's
 * chosen carrier when the item quotes it, else the item's first
 * server-issued quote. Shared so the ledger can never drift from the
 * charge.
 */
export function pickItemShippingQuote(
  quotes: CheckoutDeliveryQuote[],
  wantedCarrier: string | undefined,
): CheckoutDeliveryQuote | null {
  return (
    quotes.find((q) => q.quoteId && q.carrierId === wantedCarrier) ??
    quotes.find((q) => q.quoteId) ??
    null
  );
}

/** What a parcel's postage will actually be charged as. */
export interface ParcelPostageCharge {
  /** The charge — a Σ over per-item buyer-paid quotes in live mode (one
   *  order per item, each binding its own commerce_shipping_quotes row),
   *  the MAX single-item quote when the seller opted into combined
   *  postage, or the single parcel quote in fixture mode. */
  totalGbp: number;
  /** Set only when every charged item prices identically — enables the
   *  "N × £X" rollup grammar. null when per-item rates differ. */
  eachGbp: number | null;
  /** Items the charge covers — the group's BUYER-PAID items in live mode
   *  (seller-covered lines bill £0 and don't appear here), 1 in fixture
   *  (one charge per parcel). */
  itemCount: number;
  /** W30-A: the charge is the group's max single-item quote because the
   *  seller opted into combined postage — only ever true off the
   *  server-published flag, never a client guess. */
  combinedApplied?: boolean;
  /** Items the seller posts on their own tab (shippingPayer 'seller') —
   *  they bill £0 and wear SELLER_COVERED_POSTAGE_LABEL. */
  coveredCount?: number;
}

/**
 * The postage a parcel will be CHARGED — not what the parcel model
 * implies. W27-D + W30-A: live checkout creates one order per item, each
 * binding its own quote; POST /orders then prices postage server-side:
 *
 *  - a `shippingPayer === 'seller'` item bills £0 (seller-covered),
 *  - a buyer-paid item bills its bound quote, and
 *  - when the seller opted into combined postage (the server-published
 *    `combinedPostage` flag), the group's buyer-paid items bill the MAX
 *    single-item quote between them, not the sum.
 *
 * The same rule runs in lib/orderPricing.ts — this projection exists so
 * the ledger can't diverge from the charge. Only the fixture catalogue
 * charges once per parcel — fixture recordOrder mirrors that.
 *
 * Returns null while a BUYER-PAID item's quote is unresolved — callers
 * render "Calculating…" rather than a partial figure that under-reads
 * the coming charge. Seller-paid items never gate: they bill £0 whatever
 * the carrier label costs.
 */
export function parcelPostageCharged(
  group: SellerGroup,
  selection: DeliverySelection,
  opts?: {
    allowDefault?: boolean;
    /** Live mode — the per-item quote map (listingId → quotes). When
     *  present the charge is priced per item; absent is fixture mode. */
    liveQuotes?: Record<string, CheckoutDeliveryQuote[]>;
    /** Live mode — sellerId → the server-published combined-postage
     *  opt-in (GET /sellers/:id). Absent = per-item summation. */
    combinedPostage?: ReadonlyMap<string, boolean> | Record<string, boolean>;
  },
): ParcelPostageCharge | null {
  const liveQuotes = opts?.liveQuotes;
  if (!liveQuotes) {
    if (parcelSellerCovered(group)) {
      return { totalGbp: 0, eachGbp: null, itemCount: 0, coveredCount: group.items.length };
    }
    const quote = parcelQuote(group, selection, opts);
    return quote
      ? { totalGbp: quote.priceFromGbp, eachGbp: null, itemCount: 1 }
      : null;
  }

  // Live: one order per item. Seller-covered items bill £0 (the server
  // honours shipping_payer); buyer-paid items each bill their bound
  // quote — or share the group's max quote when the seller opted in.
  const wantedCarrier = selection[group.sellerId]?.carrierId;
  const combinedOptIn = sellerCombinedOptIn(opts?.combinedPostage, group.sellerId);
  const eachPence: number[] = [];
  let coveredCount = 0;
  for (const item of group.items) {
    if (item.shippingPayer === 'seller') {
      coveredCount += 1;
      continue;
    }
    const pick = pickItemShippingQuote(liveQuotes[item.id] ?? [], wantedCarrier);
    if (!pick) return null;
    eachPence.push(Math.round(pick.priceFromGbp * 100));
  }
  const combinedApplied = combinedOptIn && eachPence.length > 1;
  const totalPence = combinedApplied
    ? Math.max(...eachPence)
    : eachPence.reduce((sum, p) => sum + p, 0);
  return {
    totalGbp: totalPence / 100,
    eachGbp:
      !combinedApplied && eachPence.length > 1 && eachPence.every((p) => p === eachPence[0])
        ? eachPence[0]! / 100
        : null,
    itemCount: eachPence.length,
    combinedApplied,
    coveredCount,
  };
}

/** True while any charged postage can't be resolved — live waits on every
 *  item's own quote (one order per item); the postage and total lines
 *  render "Calculating…" rather than a fabricated figure. */
export function postagePendingFor(
  items: Listing[],
  selection: DeliverySelection,
  liveQuotes?: Record<string, CheckoutDeliveryQuote[]>,
  combinedPostage?: ReadonlyMap<string, boolean> | Record<string, boolean>,
): boolean {
  return sellerGroups(items).some(
    (g) =>
      parcelPostageCharged(g, selection, {
        allowDefault: liveQuotes ? false : undefined,
        liveQuotes,
        combinedPostage,
      }) === null,
  );
}

/** Bag/checkout totals with per-parcel delivery choices — same shape as
 *  checkoutTotals so OrderSummary keeps one contract.
 *
 *  W27-D: pass `liveQuotes` in live mode — the shipping fee then sums
 *  every item's own bound quote (the server charges one order per item),
 *  never once per parcel. Unresolved items contribute 0 but flag the
 *  ledger pending via postagePendingFor, so the total shows "—". */
export function checkoutTotalsWithDelivery(
  items: Listing[],
  selection: DeliverySelection,
  opts?: {
    allowDefault?: boolean;
    liveQuotes?: Record<string, CheckoutDeliveryQuote[]>;
    /** sellerId → server-published combined-postage opt-in. */
    combinedPostage?: ReadonlyMap<string, boolean> | Record<string, boolean>;
  },
): CheckoutTotals {
  const groups = sellerGroups(items);
  const itemsSum = items.reduce((sum, l) => sum + l.price, 0);
  const protectionFee = items.reduce((sum, l) => sum + protectionFeeFor(l), 0);
  const shippingPence = groups.reduce((sum, g) => {
    const charge = parcelPostageCharged(g, selection, opts);
    return sum + Math.round((charge?.totalGbp ?? 0) * 100);
  }, 0);
  const shippingFee = shippingPence / 100;
  return {
    items: itemsSum,
    protectionFee,
    shippingFee,
    parcels: groups.length,
    total: Math.round((itemsSum + protectionFee) * 100 + shippingPence) / 100,
  };
}

// ── Partial-data prompt (mobile buildPartialDataPrompt) ──────────────────────

export interface CheckoutPartialDataPrompt {
  icon: AppIconName;
  message: string;
  actionLabel: string;
  onAction: () => void;
}

/**
 * One quiet prompt naming the first missing capability — the checkout is
 * still usable, this just says what's missing. Priority mirrors mobile:
 * address before payment (delivery quotes can't resolve without a
 * destination anyway).
 */
export function buildPartialDataPrompt({
  isLoading,
  addressLoaded,
  paymentLoaded,
  onAddAddress,
  onAddPayment,
}: {
  isLoading: boolean;
  addressLoaded: boolean;
  paymentLoaded: boolean;
  onAddAddress: () => void;
  onAddPayment: () => void;
}): CheckoutPartialDataPrompt | null {
  if (isLoading) return null;

  if (!addressLoaded) {
    return {
      icon: 'location',
      message: 'Add a delivery address to continue.',
      actionLabel: 'Add address',
      onAction: onAddAddress,
    };
  }
  if (!paymentLoaded) {
    return {
      icon: 'card',
      message: 'Add a payment method to continue.',
      actionLabel: 'Add payment',
      onAction: onAddPayment,
    };
  }
  return null;
}

// ── Progress dots (mobile computeCheckoutStepCompletion) ─────────────────────

/**
 * Delivery / Payment / Review completion for the dot row:
 *  - delivery: an address exists and every buyer-paid parcel resolves a
 *    delivery service (the default quote means they always do).
 *  - payment: a chargeable method is selected — a saved card, or the 1ZE
 *    wallet when its settled balance covers the order.
 *  - review: everything above; the Pay button is live.
 */
export function computeCheckoutSteps({
  hasAddress,
  parcelsHaveDelivery,
  selectedPayment,
  useOnezeWallet,
  onezeSettled,
  onezeRequired,
}: {
  hasAddress: boolean;
  parcelsHaveDelivery: boolean;
  /** The selected saved method, already filtered for expiry. */
  selectedPayment: PaymentMethod | null;
  useOnezeWallet: boolean;
  /** Settled 1ZE pocket balance (0 when unknown). */
  onezeSettled: number;
  /** 1ZE amount the order needs. */
  onezeRequired: number;
}): { delivery: boolean; payment: boolean; review: boolean } {
  const delivery = hasAddress && parcelsHaveDelivery;
  const payment = useOnezeWallet
    ? onezeSettled >= onezeRequired
    : !!selectedPayment;
  return { delivery, payment, review: delivery && payment };
}
