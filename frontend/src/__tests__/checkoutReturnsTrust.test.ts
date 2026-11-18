import { describe, expect, it } from 'vitest';
import {
  resolveCheckoutReturnPolicy,
  resolveCheckoutReturnsTrustLabel,
  resolveCheckoutReturnsDisclosure,
  type CheckoutReturnPolicyLike,
} from '../components/checkout/checkoutViewModels';

// ─────────────────────────────────────────────────────────────────────────────
// Checkout returns disclosure — the trust cluster must render the policy the
// order/quote actually carries, never a universal "14-day returns" claim.
// A seller can refuse returns outright or set a 30/60-day window; showing
// 14 days to those buyers is a false promise (P1 audit finding).
// ─────────────────────────────────────────────────────────────────────────────

const sellerWindowPolicy: CheckoutReturnPolicyLike = {
  accepted: true,
  windowDays: 30,
  returnShippingPayer: 'buyer',
  source: 'seller',
  summary: 'Seller accepts returns within 30 days of delivery. Return postage paid by buyer.',
};

const refusedPolicy: CheckoutReturnPolicyLike = {
  accepted: false,
  windowDays: null,
  returnShippingPayer: null,
  source: 'seller',
  summary: 'This seller does not accept returns.',
};

const statutoryPolicy: CheckoutReturnPolicyLike = {
  accepted: true,
  windowDays: 14,
  returnShippingPayer: 'buyer',
  source: 'platform_statutory',
  summary: 'Returns accepted within 14 days of delivery under the platform statutory return policy.',
};

describe('resolveCheckoutReturnPolicy', () => {
  it('prefers the bound order snapshot — the frozen purchase terms — over a live quote', () => {
    const quotes = [{ quoteId: 'q1', returnPolicy: statutoryPolicy }];
    const boundOrder = { returnPolicy: refusedPolicy };
    expect(resolveCheckoutReturnPolicy('q1', quotes, boundOrder))
      .toEqual({ policy: refusedPolicy, source: 'order' });
  });

  it('uses the selected quote policy for pre-order listing checkout', () => {
    const quotes = [
      { quoteId: 'q1', returnPolicy: sellerWindowPolicy },
      { quoteId: 'q2', returnPolicy: refusedPolicy },
    ];
    expect(resolveCheckoutReturnPolicy('q2', quotes, null))
      .toEqual({ policy: refusedPolicy, source: 'quote' });
  });

  it('falls through to the quote when the bound order predates the snapshot', () => {
    const quotes = [{ quoteId: 'q1', returnPolicy: sellerWindowPolicy }];
    const boundOrder = { returnPolicy: null };
    expect(resolveCheckoutReturnPolicy('q1', quotes, boundOrder))
      .toEqual({ policy: sellerWindowPolicy, source: 'quote' });
  });

  it('returns none when neither artifact carries a policy — quotes minted pre-deploy, auction orders', () => {
    expect(resolveCheckoutReturnPolicy('q1', [{ quoteId: 'q1' }], null))
      .toEqual({ policy: null, source: 'none' });
    expect(resolveCheckoutReturnPolicy(null, [], { returnPolicy: null }))
      .toEqual({ policy: null, source: 'none' });
  });

  it('the bound order wins even when no quote is selected — order-bound checkout may carry no live quote', () => {
    expect(resolveCheckoutReturnPolicy(null, [], { returnPolicy: sellerWindowPolicy }))
      .toEqual({ policy: sellerWindowPolicy, source: 'order' });
    expect(resolveCheckoutReturnPolicy(undefined, [{ quoteId: 'q1', returnPolicy: refusedPolicy }], { returnPolicy: statutoryPolicy }))
      .toEqual({ policy: statutoryPolicy, source: 'order' });
  });

  it('never guesses a quote when nothing is selected — an unselected policy is not evidence', () => {
    // No quoteId means the checkout is not quote-bound; the resolver must
    // not borrow whichever quote happens to carry a policy.
    expect(resolveCheckoutReturnPolicy(null, [{ quoteId: 'q1', returnPolicy: sellerWindowPolicy }], null))
      .toEqual({ policy: null, source: 'none' });
    expect(resolveCheckoutReturnPolicy(undefined, [{ quoteId: 'q1', returnPolicy: sellerWindowPolicy }], { returnPolicy: null }))
      .toEqual({ policy: null, source: 'none' });
  });

  it('follows the current selection when the buyer switches quotes mid-checkout', () => {
    const quotes = [
      { quoteId: 'q1', returnPolicy: sellerWindowPolicy },
      { quoteId: 'q2', returnPolicy: refusedPolicy },
      { quoteId: 'q3' }, // legacy quote minted before the field existed
    ];
    // Switching q1 → q2 swaps the disclosed policy to the newly bound quote.
    expect(resolveCheckoutReturnPolicy('q2', quotes, null))
      .toEqual({ policy: refusedPolicy, source: 'quote' });
    // Switching to a policy-less quote hides the row — it must not keep
    // showing q1's policy or borrow q2's.
    expect(resolveCheckoutReturnPolicy('q3', quotes, null))
      .toEqual({ policy: null, source: 'none' });
    // A stale selection id that matches nothing is 'none', not a fallback.
    expect(resolveCheckoutReturnPolicy('q-gone', quotes, null))
      .toEqual({ policy: null, source: 'none' });
  });

  it('treats an explicit returnPolicy:null quote like an absent key — and never borrows another quote\'s policy', () => {
    const quotes = [
      { quoteId: 'q1', returnPolicy: null },
      { quoteId: 'q2', returnPolicy: sellerWindowPolicy },
    ];
    expect(resolveCheckoutReturnPolicy('q1', quotes, null))
      .toEqual({ policy: null, source: 'none' });
    // A bound order whose returnPolicy key is absent entirely (pre-snapshot
    // legacy shape) falls through to the quote exactly like an explicit null.
    expect(resolveCheckoutReturnPolicy('q2', quotes, {}))
      .toEqual({ policy: sellerWindowPolicy, source: 'quote' });
  });
});

describe('resolveCheckoutReturnsTrustLabel', () => {
  it('states a seller refusal instead of promising returns', () => {
    expect(resolveCheckoutReturnsTrustLabel(refusedPolicy)).toBe('Returns not accepted');
  });

  it('renders the seller window verbatim — 14 is not universal', () => {
    expect(resolveCheckoutReturnsTrustLabel(sellerWindowPolicy)).toBe('30-day returns');
    expect(resolveCheckoutReturnsTrustLabel(statutoryPolicy)).toBe('14-day returns');
  });

  it('notes seller-paid return postage when the policy says so', () => {
    expect(
      resolveCheckoutReturnsTrustLabel({ ...sellerWindowPolicy, returnShippingPayer: 'seller' }),
    ).toBe('30-day returns · free return postage');
  });

  it('handles an accepted policy with no window', () => {
    expect(
      resolveCheckoutReturnsTrustLabel({ accepted: true, windowDays: null, summary: 'x' }),
    ).toBe('Returns accepted');
  });

  it('never renders legacy accepted:null as a refusal — uses the server summary', () => {
    expect(
      resolveCheckoutReturnsTrustLabel({ accepted: null, summary: 'Returns confirmed at checkout.' }),
    ).toBe('Returns confirmed at checkout.');
    expect(resolveCheckoutReturnsTrustLabel({ accepted: null, summary: null })).toBeNull();
    expect(resolveCheckoutReturnsTrustLabel({ accepted: null })).toBeNull();
  });

  it('hides the row when no policy exists', () => {
    expect(resolveCheckoutReturnsTrustLabel(null)).toBeNull();
  });

  it('hides the row for bundles — per-item policies can differ across the group', () => {
    expect(resolveCheckoutReturnsTrustLabel(sellerWindowPolicy, { isBundle: true })).toBeNull();
    expect(resolveCheckoutReturnsTrustLabel(refusedPolicy, { isBundle: true })).toBeNull();
  });
});

describe('resolveCheckoutReturnsDisclosure', () => {
  // The cost-breakdown sheet used to print a universal "Returns accepted
  // within 14 days. Refunds issued to your original payment method." to every
  // buyer — the same false promise as the trust cluster, on a second surface.
  // It must render the server-authored summary the order/quote actually froze.
  it('renders the seller-authored summary verbatim — not a fixed 14-day literal', () => {
    expect(resolveCheckoutReturnsDisclosure(sellerWindowPolicy)).toBe(sellerWindowPolicy.summary);
    expect(resolveCheckoutReturnsDisclosure(statutoryPolicy)).toBe(statutoryPolicy.summary);
  });

  it('states a seller refusal in the breakdown instead of promising returns', () => {
    expect(resolveCheckoutReturnsDisclosure(refusedPolicy)).toBe('This seller does not accept returns.');
  });

  it('hides the disclosure when no authoritative policy exists', () => {
    expect(resolveCheckoutReturnsDisclosure(null)).toBeNull();
  });

  it('hides the disclosure for bundles — per-item policies can differ', () => {
    expect(resolveCheckoutReturnsDisclosure(sellerWindowPolicy, { isBundle: true })).toBeNull();
    expect(resolveCheckoutReturnsDisclosure(refusedPolicy, { isBundle: true })).toBeNull();
  });

  it('falls back to the server summary for legacy accepted:null, never a refusal', () => {
    expect(
      resolveCheckoutReturnsDisclosure({ accepted: null, summary: 'Returns confirmed at checkout.' }),
    ).toBe('Returns confirmed at checkout.');
  });

  it('hides the disclosure when the policy carries no usable summary', () => {
    expect(resolveCheckoutReturnsDisclosure({ accepted: true, windowDays: 14 })).toBeNull();
    expect(resolveCheckoutReturnsDisclosure({ accepted: null, summary: null })).toBeNull();
    expect(resolveCheckoutReturnsDisclosure({ accepted: true, summary: '   ' })).toBeNull();
  });
});
