import { describe, expect, it } from 'vitest';
import { resolveCheckoutSellerPolicyReview } from '../components/checkout/checkoutViewModels';
import type { SellerPolicySnapshot } from '../services/storefrontApi';

const firstSnapshot: SellerPolicySnapshot = {
  storefrontId: 'store-a', revision: 3, capturedAt: '2026-10-01T10:00:00Z',
  policies: { shipping: 'First quote shipping.', returns: null, additional: null },
};
const secondSnapshot: SellerPolicySnapshot = {
  storefrontId: 'store-b', revision: 8, capturedAt: '2026-10-02T10:00:00Z',
  policies: { shipping: 'Second quote shipping.', returns: 'Second quote return terms.', additional: null },
};
const orderSnapshot: SellerPolicySnapshot = {
  storefrontId: 'order-store', revision: 2, capturedAt: '2026-10-03T10:00:00Z',
  policies: { shipping: 'Bound order shipping.', returns: null, additional: null },
};

describe('resolveCheckoutSellerPolicyReview', () => {
  it('selects the snapshot belonging to the selected quote when the buyer switches quotes', () => {
    const quotes = [
      { quoteId: 'quote-a', sellerPolicySnapshot: firstSnapshot },
      { quoteId: 'quote-b', sellerPolicySnapshot: secondSnapshot },
    ];
    expect(resolveCheckoutSellerPolicyReview('quote-a', quotes, { sellerPolicySnapshot: orderSnapshot }))
      .toEqual({ snapshot: firstSnapshot, source: 'quote' });
    expect(resolveCheckoutSellerPolicyReview('quote-b', quotes, { sellerPolicySnapshot: orderSnapshot }))
      .toEqual({ snapshot: secondSnapshot, source: 'quote' });
  });

  it('keeps selected quote absence, null, and legacy snapshots from falling back to the bound order', () => {
    const boundOrder = { sellerPolicySnapshot: orderSnapshot };
    expect(resolveCheckoutSellerPolicyReview('quote-null', [{ quoteId: 'quote-null', sellerPolicySnapshot: null }], boundOrder))
      .toEqual({ snapshot: null, source: 'quote' });
    expect(resolveCheckoutSellerPolicyReview('quote-legacy', [{ quoteId: 'quote-legacy' }], boundOrder))
      .toEqual({ snapshot: null, source: 'quote' });
    expect(resolveCheckoutSellerPolicyReview('quote-missing', [], boundOrder))
      .toEqual({ snapshot: null, source: 'quote' });
  });

  it('uses the bound-order snapshot only when there is no selected quote', () => {
    expect(resolveCheckoutSellerPolicyReview(null, [], { sellerPolicySnapshot: orderSnapshot }))
      .toEqual({ snapshot: orderSnapshot, source: 'order' });
    expect(resolveCheckoutSellerPolicyReview(undefined, [], { sellerPolicySnapshot: null }))
      .toEqual({ snapshot: null, source: 'order' });
    expect(resolveCheckoutSellerPolicyReview(undefined, [], null))
      .toEqual({ snapshot: null, source: 'order' });
  });
});
