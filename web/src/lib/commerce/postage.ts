/**
 * Parcel postage — one seller parcel can contain multiple listing orders.
 * Each buyer-paid item pays its own quote unless its seller explicitly
 * opted into the combined max-quote rate. A parcel is free only when every
 * item in it carries shippingPayer === 'seller' — the same flag the PDP
 * renders as SELLER_COVERED_POSTAGE_LABEL below.
 *
 * This supersedes orderTotals().shippingFee (one flat charge per checkout)
 * on the bag/checkout surfaces. The seller group's displayed total must
 * match its individual listing orders.
 */

import { sellerGroups, type SellerGroup } from '@/lib/data/fixtures';
import { SHIPPING_FEE, protectionFeeFor } from '@/lib/data/fixtures-commerce';
import type { Listing } from '@/lib/contracts/domain';

/** W30-A: the exact buyer-facing copy for a seller-covered postage line —
 *  only ever true when the backend honoured listings.shipping_payer
 *  ('seller' bills the buyer £0 at order write). Never rendered for a
 *  buyer-paid line. */
export const SELLER_COVERED_POSTAGE_LABEL = 'Free delivery — covered by seller';

/**
 * The shipping fact an offer composer states under its amount field —
 * web port of mobile utils/checkoutFlow.offerShippingNote (DEP-035/038):
 * the buyer sees the total-cost implication before submitting. Seller-
 * covered postage is the one stated fact; a buyer-paid or unqualified
 * listing defers to checkout rather than guessing a number the listing
 * does not carry, and a listing that states neither fact renders no
 * line at all.
 */
export function offerShippingNote(
  shippingPayer: string | null | undefined,
  shippingMethod?: string | null,
): string | null {
  if (shippingPayer === 'seller') return SELLER_COVERED_POSTAGE_LABEL;
  if (shippingPayer === 'buyer' || shippingMethod) return 'Shipping calculated at checkout';
  return null;
}

/** Estimate the seller group's postage using its explicit fixture opt-in. */
export function parcelPostageFor(group: SellerGroup): number {
  const buyerPaidCount = group.items.filter((item) => item.shippingPayer !== 'seller').length;
  if (buyerPaidCount === 0) return 0;
  return SHIPPING_FEE * (group.seller?.combinedPostage === true ? 1 : buyerPaidCount);
}

export interface CheckoutTotals {
  items: number;
  protectionFee: number;
  /** Sum of per-item postage, or the seller's opted-in combined rate. */
  shippingFee: number;
  /** Number of seller groups shown in checkout. */
  parcels: number;
  total: number;
}

/** Bag/checkout totals with per-item charges and seller opt-in support. */
export function checkoutTotals(items: Listing[]): CheckoutTotals {
  const groups = sellerGroups(items);
  const itemsSum = items.reduce((sum, l) => sum + l.price, 0);
  const protectionFee = items.reduce((sum, l) => sum + protectionFeeFor(l), 0);
  const shippingFee = groups.reduce((sum, g) => sum + parcelPostageFor(g), 0);
  return {
    items: itemsSum,
    protectionFee,
    shippingFee,
    parcels: groups.length,
    total: itemsSum + protectionFee + shippingFee,
  };
}
