/**
 * bundleBagPricing — the BundleBag screen's projection of the bundle
 * saving POST /orders will price (W26-B).
 *
 * The server is the price authority: lib/orderPricing.ts prices each
 * order through resolveBundleDiscountContext, which counts a declared
 * sibling only when durable purchase evidence exists — a 'created'
 * sibling order holding a live checkout reservation, or a settled
 * sibling order inside the session window. Orders are written one per
 * listing, so the first (minItems − 1) items checked out have no
 * qualifying sibling evidence yet and price at list — the "anchor"
 * items. This module mirrors that anchor rule so the bag's projected
 * saving never exceeds what the server will charge, using the same
 * integer-pence arithmetic and half-up rounding.
 */

/** Server canon — backend lib/orderPricing.ts BUNDLE_DISCOUNT_MIN_ITEMS. */
export const BUNDLE_DISCOUNT_MIN_ITEMS = 2;
/** POST /orders schema caps bundleListingIds at 24 declared siblings. */
export const BUNDLE_LISTING_IDS_MAX = 24;

/**
 * Project the bundle saving for a same-seller selection, in checkout
 * order (the order the bag will hand items to Checkout). Returns the
 * major-unit saving; 0 when the seller published no offer or the
 * selection can't reach the minimum.
 */
export function projectBundleSaving(
  items: readonly { price: number }[],
  pct: number,
  minItems: number = BUNDLE_DISCOUNT_MIN_ITEMS,
): number {
  if (!Number.isFinite(pct) || pct <= 0) return 0;
  const min = Number.isFinite(minItems) && minItems > 0
    ? Math.round(minItems)
    : BUNDLE_DISCOUNT_MIN_ITEMS;
  if (items.length < min) return 0;
  const clampedPct = Math.min(50, pct);
  let discountPence = 0;
  // Anchors: the first (min − 1) items price at list — no sibling order
  // evidence existed when they were written.
  for (const item of items.slice(min - 1)) {
    discountPence += Math.round((Math.round(item.price * 100) * clampedPct) / 100);
  }
  return discountPence / 100;
}
