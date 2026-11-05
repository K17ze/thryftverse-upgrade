import { describe, expect, it } from 'vitest';
import type { Listing } from '@/lib/contracts/domain';
import { sellerGroups } from '@/lib/data/fixtures';
import { checkoutTotalsWithDelivery, parcelPostageCharged } from '@/components/checkout/checkoutViewModel';
import { reviewedOrderTotals } from '@/components/checkout/checkoutPaymentReview';
import { ORDER_DETAILS, protectionFeeFor, recordOrder } from '@/lib/data/fixtures-commerce';
import { checkoutTotals } from '@/lib/commerce/postage';
import type { CheckoutDeliveryQuote } from '@/lib/data/fixtures-checkout';

const listing = (
  id: string,
  sellerId: string,
  shippingPayer: string | null = 'buyer',
  combinedPostage = false,
) => ({
  id,
  title: id,
  brand: null,
  size: null,
  condition: 'Good',
  price: 40,
  images: [],
  likes: 0,
  sellerId,
  seller: { id: sellerId, username: sellerId, avatar: null, combinedPostage },
  category: 'clothing',
  description: '',
  shippingPayer,
}) as Listing;

const quote = (id: string, priceFromGbp: number): CheckoutDeliveryQuote => ({
  quoteId: `quote-${id}`,
  carrierId: 'Royal Mail',
  serviceName: 'Tracked 48',
  priceFromGbp,
  etaMinDays: 2,
  etaMaxDays: 3,
  tracking: true,
  live: true,
});

describe('live combined postage projection', () => {
  it('matches the server payer allocation while keeping separate per-item order totals', () => {
    const items = [listing('lst-a', 'seller-a'), listing('lst-b', 'seller-a')];
    const quotes = {
      'lst-a': [quote('a', 3.25)],
      'lst-b': [quote('b', 4.75)],
    };
    const delivery = { 'seller-a': quotes['lst-a'][0]! };
    const combined = new Map([['seller-a', true]]);

    const parcel = parcelPostageCharged(sellerGroups(items)[0]!, delivery, {
      liveQuotes: quotes,
      combinedPostage: combined,
    });
    const orderTotals = reviewedOrderTotals(
      items,
      quotes,
      new Map([['seller-a', 'Royal Mail']]),
      undefined,
      combined,
    );

    expect(parcel).toMatchObject({ totalGbp: 4.75, combinedApplied: true, itemCount: 2 });
    // The backend chooses the highest quote as payer; the other independent
    // order carries £0 postage. The group ledger must equal those order lines.
    const reviewedPostage = [...orderTotals.entries()].reduce((sum, [id, total]) => {
      const item = items.find((row) => row.id === id)!;
      return sum + Math.round((total - item.price - protectionFeeFor(item)) * 100) / 100;
    }, 0);
    expect(reviewedPostage).toBe(4.75);
    expect(Math.round((orderTotals.get('lst-a')! - 40 - protectionFeeFor(items[0]!)) * 100) / 100).toBe(0);
    expect(Math.round((orderTotals.get('lst-b')! - 40 - protectionFeeFor(items[1]!)) * 100) / 100).toBe(4.75);
  });

  it('sums each quote when the seller has not opted into combined postage', () => {
    const items = [listing('lst-a', 'seller-a'), listing('lst-b', 'seller-a')];
    const quotes = {
      'lst-a': [quote('a', 3.25)],
      'lst-b': [quote('b', 4.75)],
    };
    const parcel = parcelPostageCharged(
      sellerGroups(items)[0]!,
      { 'seller-a': quotes['lst-a'][0]! },
      { liveQuotes: quotes, combinedPostage: new Map([['seller-a', false]]) },
    );
    expect(parcel).toMatchObject({ totalGbp: 8, combinedApplied: false });
    const reviewed = reviewedOrderTotals(
      items,
      quotes,
      new Map([['seller-a', 'Royal Mail']]),
      undefined,
      new Map([['seller-a', false]]),
    );
    const reviewedPostage = [...reviewed.entries()].reduce((sum, [id, total]) => {
      const item = items.find((row) => row.id === id)!;
      return sum + Math.round((total - item.price - protectionFeeFor(item)) * 100) / 100;
    }, 0);
    expect(reviewedPostage).toBe(8);
  });

  it('does not let seller-covered items increase the combined buyer charge', () => {
    const items = [
      listing('lst-a', 'seller-a', 'buyer'),
      listing('lst-b', 'seller-a', 'seller'),
    ];
    const quotes = {
      'lst-a': [quote('a', 3.25)],
      'lst-b': [quote('b', 9.99)],
    };
    const parcel = parcelPostageCharged(
      sellerGroups(items)[0]!,
      { 'seller-a': quotes['lst-a'][0]! },
      { liveQuotes: quotes, combinedPostage: new Map([['seller-a', true]]) },
    );
    expect(parcel).toMatchObject({ totalGbp: 3.25, combinedApplied: false, coveredCount: 1 });
  });

  it('prices fixture checkout and creates one matching order per listing', () => {
    const optedOut = [listing('fixture-off-a', 'seller-off'), listing('fixture-off-b', 'seller-off')];
    const delivery = { 'seller-off': quote('fixture-off', 3.25) };
    expect(checkoutTotals(optedOut).shippingFee).toBe(6.98);
    const totals = checkoutTotalsWithDelivery(optedOut, delivery);
    expect(totals.shippingFee).toBe(6.5);
    const orders = recordOrder(optedOut, {
      delivery: { 'seller-off': { carrierId: 'Royal Mail', serviceName: 'Tracked 48', priceGbp: 3.25 } },
    });
    expect(orders).toHaveLength(2);
    expect(orders.map((order) => order.listingId).sort()).toEqual(['fixture-off-a', 'fixture-off-b']);
    expect(orders.reduce((sum, order) => sum + ORDER_DETAILS[order.id]!.shippingFee, 0)).toBe(6.5);

    const optedIn = [
      listing('fixture-on-a', 'seller-on', 'buyer', true),
      listing('fixture-on-b', 'seller-on', 'buyer', true),
    ];
    const combinedTotals = checkoutTotalsWithDelivery(optedIn, { 'seller-on': delivery['seller-off']! });
    expect(combinedTotals.shippingFee).toBe(3.25);
    const combinedOrders = recordOrder(optedIn, {
      delivery: { 'seller-on': { carrierId: 'Royal Mail', serviceName: 'Tracked 48', priceGbp: 3.25 } },
    });
    expect(combinedOrders).toHaveLength(2);
    expect(combinedOrders.reduce((sum, order) => sum + ORDER_DETAILS[order.id]!.shippingFee, 0)).toBe(3.25);
  });

  it('keeps seller-paid lines free and splits fixture discount without losing pence', () => {
    const items = [
      listing('fixture-mixed-a', 'seller-mixed', 'buyer'),
      listing('fixture-mixed-b', 'seller-mixed', 'seller'),
    ];
    const orders = recordOrder(items, {
      delivery: { 'seller-mixed': { carrierId: 'Evri', serviceName: 'Standard', priceGbp: 2.89 } },
    });
    expect(orders).toHaveLength(2);
    const shipping = orders.map((order) => ORDER_DETAILS[order.id]!.shippingFee);
    expect(shipping.sort()).toEqual([0, 2.89]);
    const discount = orders.reduce((sum, order) => sum + (order.bundleDiscountGbp ?? 0), 0);
    expect(Math.round(discount * 100)).toBe(Math.round(sellerGroups(items)[0]!.discount * 100));
  });
});
