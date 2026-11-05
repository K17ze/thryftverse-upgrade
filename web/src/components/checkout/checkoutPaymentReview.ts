import type { Listing } from '@/lib/contracts/domain';
import type { CheckoutDeliveryQuote } from '@/lib/data/fixtures-checkout';
import { protectionFeeFor } from '@/lib/data/fixtures-commerce';
import { protectionFeeOnNetGbp } from '@/lib/commerce/bundlePricing';
import { pickItemShippingQuote } from './checkoutViewModel';

/** Per-order consent amounts from the same prices and quotes as the ledger.
 * Combined postage belongs to the largest quote, with the server's ID tie-break.
 * These amounts constrain payment; they never override server pricing. */
export function reviewedOrderTotals(
  items: Listing[],
  quotes: Record<string, CheckoutDeliveryQuote[]>,
  carriers: ReadonlyMap<string, string | undefined>,
  netPrices: ReadonlyMap<string, number> | undefined,
  combined: ReadonlyMap<string, boolean> | undefined,
  allowFixtureSellerPreference = true,
): ReadonlyMap<string, number> {
  const postage = new Map<string, number>();
  for (const item of items) {
    const quote = pickItemShippingQuote(quotes[item.id] ?? [], carriers.get(item.sellerId));
    if (item.shippingPayer !== 'seller' && !quote) continue;
    postage.set(item.id, item.shippingPayer === 'seller' ? 0 : Math.round(quote!.priceFromGbp * 100));
  }
  const totals = new Map<string, number>();
  for (const item of items) {
    if (!postage.has(item.id)) continue;
    const group = items.filter((sibling) => sibling.sellerId === item.sellerId);
    let shipping = postage.get(item.id)!;
    const configuredCombined = combined?.get(item.sellerId);
    const combinedEnabled =
      configuredCombined ?? (allowFixtureSellerPreference && item.seller?.combinedPostage === true);
    if (combinedEnabled && group.length > 1) {
      if (group.some((sibling) => !postage.has(sibling.id))) continue;
      const payer = [...group].sort((a, b) => postage.get(b.id)! - postage.get(a.id)! || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0]!;
      shipping = payer.id === item.id ? shipping : 0;
    }
    const net = netPrices?.get(item.id) ?? item.price;
    const fee = net < item.price ? protectionFeeOnNetGbp(net) : protectionFeeFor(item);
    totals.set(item.id, (Math.round(net * 100) + Math.round(fee * 100) + shipping) / 100);
  }
  return totals;
}
