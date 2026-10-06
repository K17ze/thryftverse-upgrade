/**
 * bundlePricing — the live-mode bundle ledger (W26-B).
 *
 * The server is the price authority: POST /orders prices each order
 * through lib/orderPricing.ts (backend) and persists the discount on the
 * order row. This module is the client-side PROJECTION of that same math
 * — same integer-pence arithmetic, same half-up rounding, same policy
 * constants — so the bag and checkout ledgers show exactly the number the
 * server will charge, and never a fixture-invented figure.
 *
 * The percent is server-provided only: GET /sellers/:id publishes
 * bundleDiscountPct (the seller's postage-bundle-discount setting, gated
 * on the flag being on). A pct the server didn't emit is 0 — no discount
 * line, no savings claim.
 *
 * Rounding rule (matches backend): amounts convert to integer pence at
 * the boundary; each item's discount is roundHalfUp(pricePence × pct/100)
 * — per-ITEM, matching the one-order-per-listing write — and the Buyer
 * Protection fee charges on the discounted subtotal.
 *
 * Evidence anchor (review-B H1): a sibling only counts when the database
 * holds a REAL order for it — orders are written one per item, in bag
 * order, so the first (minItems − 1) items of a seller group are created
 * before enough sibling orders exist to prove the bundle. Those anchor
 * items price at list; the saving lands on the items created alongside
 * them. The projection mirrors that: the group qualifies on size, but
 * only items at index ≥ minItems − 1 are discounted — displayed never
 * exceeds charged.
 */

import type { Listing } from '@/lib/contracts/domain';
import { protectionFeeFor } from '@/lib/data/fixtures-commerce';

/** Server canon — lib/orderPricing.ts BUNDLE_DISCOUNT_MIN_ITEMS. */
export const BUNDLE_DISCOUNT_MIN_ITEMS = 2;
export const BUNDLE_DISCOUNT_MAX_PCT = 50;

const toPence = (gbp: number) => Math.max(0, Math.round(gbp * 100));
const round2 = (n: number) => Math.round(n * 100) / 100;

const clampPct = (pct: number | null | undefined): number =>
  Number.isFinite(pct ?? NaN)
    ? Math.min(BUNDLE_DISCOUNT_MAX_PCT, Math.max(0, Math.round(Number(pct))))
    : 0;

/** Buyer Protection fee on a net amount — the integer-pence mirror of
 *  backend platformChargePence (5% + £0.70, min 2%, round-half-up). */
export function protectionFeeOnNetGbp(netPriceGbp: number): number {
  const pence = toPence(netPriceGbp);
  if (pence <= 0) return 0;
  return Math.round(Math.max(pence * 0.05 + 70, pence * 0.02)) / 100;
}

export interface LiveBundleSellerLine {
  /** The seller's server-published percent. */
  pct: number;
  /** Σ per-item discounts for this seller's group (major units). */
  savingGbp: number;
  itemCount: number;
}

export interface LiveBundlePlan {
  /** Total bundle saving across every qualifying seller group. */
  discountGbp: number;
  /** sellerId → the group's discount line (only qualifying sellers). */
  bySeller: ReadonlyMap<string, LiveBundleSellerLine>;
  /** Buyer Protection fee charged on the NET item prices — the figure
   *  the ledger shows when a discount applies (server parity). */
  protectionFeeGbp: number;
  /** listingId → net item price after the per-item discount. */
  netPriceByListingId: ReadonlyMap<string, number>;
}

/**
 * Project the checkout bundle over the buyer's items using the
 * server-published pct per seller. A seller group qualifies only when it
 * reaches the item minimum AND the seller emitted a positive pct —
 * anything else is no discount at all.
 *
 * `minItems` is the seller's published bundleDiscountMinItems — a single
 * number (single-seller surfaces) or a sellerId→min map (bag/checkout,
 * where several sellers each carry their own threshold). A seller whose
 * threshold isn't met shows no projected saving — the server stays the
 * authority; this only keeps the projection from inflating.
 */
export function liveBundlePlan(
  items: Array<Pick<Listing, 'id' | 'price' | 'sellerId' | 'priceWithProtection'>>,
  pctBySeller: ReadonlyMap<string, number>,
  minItems: number | ReadonlyMap<string, number> = BUNDLE_DISCOUNT_MIN_ITEMS,
): LiveBundlePlan {
  const groups = new Map<string, typeof items>();
  for (const item of items) {
    const existing = groups.get(item.sellerId);
    if (existing) existing.push(item);
    else groups.set(item.sellerId, [item]);
  }

  const bySeller = new Map<string, LiveBundleSellerLine>();
  const netPriceByListingId = new Map<string, number>();
  let discountPence = 0;
  let protectionFeeGbp = 0;

  for (const [sellerId, groupItems] of groups) {
    const pct = clampPct(pctBySeller.get(sellerId));
    // The seller's published minimum — a map entry per seller for
    // multi-seller ledgers, the shared constant otherwise.
    const sellerMin = typeof minItems === 'number'
      ? minItems
      : (minItems.get(sellerId) ?? BUNDLE_DISCOUNT_MIN_ITEMS);
    const minCount = Math.max(
      1,
      Number.isFinite(sellerMin) ? Math.round(sellerMin) : BUNDLE_DISCOUNT_MIN_ITEMS,
    );
    const qualifies = pct > 0 && groupItems.length >= minCount;
    let groupPence = 0;
    for (const [index, item] of groupItems.entries()) {
      const pricePence = toPence(item.price);
      // Per-item round-half-up — the server writes one order per listing,
      // so each item's discount is computed on its own price. Items
      // created before the group reaches the seller's minimum
      // (index < minCount − 1) are anchors: no qualifying sibling orders
      // existed at their write, so they price at list.
      const discounted = qualifies && index >= minCount - 1;
      const itemDiscountPence = discounted ? Math.round((pricePence * pct) / 100) : 0;
      const netPence = pricePence - itemDiscountPence;
      groupPence += itemDiscountPence;
      netPriceByListingId.set(item.id, netPence / 100);
      // Fee on the discounted amount for bundled items; undiscounted
      // items keep the canonical protectionFeeFor (it prefers the
      // server-rounded priceWithProtection when the listing carries it).
      protectionFeeGbp += discounted
        ? protectionFeeOnNetGbp(netPence / 100)
        : protectionFeeFor(item);
    }
    if (qualifies && groupPence > 0) {
      bySeller.set(sellerId, {
        pct,
        savingGbp: groupPence / 100,
        itemCount: groupItems.length,
      });
      discountPence += groupPence;
    }
  }

  return {
    discountGbp: discountPence / 100,
    bySeller,
    protectionFeeGbp: round2(protectionFeeGbp),
    netPriceByListingId,
  };
}

/** The seller's offer rendered as rule copy — "15% off 2+ items". */
export function bundleRuleLabel(pct: number, minItems: number = BUNDLE_DISCOUNT_MIN_ITEMS): string {
  return `${clampPct(pct)}% off ${minItems}+ items`;
}

/**
 * The aggregate ledger label for a live bundle saving — one qualifying
 * seller names its pct ("Bundle saving (15% off)"); several sellers can
 * each price a different pct, so the shared line reads "Bundle saving"
 * and the per-parcel rows carry each seller's own rate.
 */
export function liveBundleLedgerLabel(
  bySeller: ReadonlyMap<string, LiveBundleSellerLine> | null | undefined,
): string {
  if (!bySeller || bySeller.size === 0) return 'Bundle saving';
  if (bySeller.size === 1) {
    return `Bundle saving (${[...bySeller.values()][0]!.pct}% off)`;
  }
  return 'Bundle saving';
}
