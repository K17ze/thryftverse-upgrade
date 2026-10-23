import { describe, expect, it } from 'vitest';
import type { ShippingQuoteItem } from '../services/commerceApi';
import { selectRefreshedShippingQuote } from '../utils/checkoutFlow';

function quote(overrides: Partial<ShippingQuoteItem> = {}): ShippingQuoteItem {
  return {
    quoteId: 'quote-a',
    quoteHash: 'hash-a',
    expiresAt: '2026-10-20T12:00:00.000Z',
    carrierId: 'carrier-a',
    label: 'Tracked delivery',
    priceFromGbp: 4.25,
    buyerPostageGbp: 4.25,
    shippingPayer: 'buyer',
    etaMinDays: 2,
    etaMaxDays: 3,
    tracking: true,
    live: true,
    source: 'live',
    metadata: {},
    ...overrides,
  };
}

describe('selectRefreshedShippingQuote', () => {
  it('retains the exact persisted quote id', () => {
    const exact = quote({ quoteId: 'quote-current' });
    expect(selectRefreshedShippingQuote(
      { quoteId: 'quote-current', carrierId: 'old-carrier' },
      [quote(), exact]
    )).toBe(exact);
  });

  it('retains a rotated quote by carrier only when that carrier has one persisted quote', () => {
    const rotated = quote({ quoteId: 'quote-new', priceFromGbp: 5.1 });
    expect(selectRefreshedShippingQuote(
      { quoteId: 'quote-expired', carrierId: 'carrier-a' },
      [rotated, quote({ quoteId: null, carrierId: 'carrier-a' })]
    )).toBe(rotated);
  });

  it('returns the complete refreshed quote including new price and policy snapshot', () => {
    const snapshot = {
      storefrontId: 'shop-1', revision: 9, capturedAt: '2026-10-19T12:00:00.000Z',
      policies: { shipping: 'Ships Monday', returns: null, additional: null },
    };
    const fresh = quote({ quoteId: 'quote-current', priceFromGbp: 6.75, sellerPolicySnapshot: snapshot });
    const selected = selectRefreshedShippingQuote(
      { quoteId: 'quote-current', carrierId: 'carrier-a' },
      [fresh]
    );
    expect(selected).toBe(fresh);
    expect(selected).toMatchObject({ priceFromGbp: 6.75, sellerPolicySnapshot: snapshot });
  });

  it('uses the attached server recommendation for an initial generic fallback option', () => {
    const recommended = quote({ quoteId: 'quote-recommended', carrierId: 'carrier-b' });
    expect(selectRefreshedShippingQuote(
      { quoteId: null, carrierId: 'generic-default-carrier' },
      [quote(), recommended],
      recommended
    )).toBe(recommended);
  });

  it('falls back to recommendation or first persisted quote when the old carrier is unavailable', () => {
    const first = quote({ quoteId: 'quote-first' });
    const recommended = quote({ quoteId: 'quote-recommended', carrierId: 'carrier-b' });
    expect(selectRefreshedShippingQuote(
      { quoteId: 'quote-old', carrierId: 'removed-carrier' }, [first, recommended], recommended
    )).toBe(recommended);
    expect(selectRefreshedShippingQuote(
      { quoteId: 'quote-old', carrierId: 'removed-carrier' }, [first, recommended]
    )).toBe(first);
  });

  it('does not guess when multiple persisted quotes share the previous carrier', () => {
    const first = quote({ quoteId: 'quote-first' });
    const second = quote({ quoteId: 'quote-second' });
    expect(selectRefreshedShippingQuote(
      { quoteId: 'quote-rotated', carrierId: 'carrier-a' }, [first, second]
    )).toBe(first);
  });

  it('rejects non-persisted or foreign recommended payloads', () => {
    const actual = quote({ quoteId: 'quote-actual' });
    const nullIdRecommendation = quote({ quoteId: null });
    const foreignRecommendation = quote({ quoteId: 'quote-foreign' });
    expect(selectRefreshedShippingQuote(
      { quoteId: null, carrierId: null }, [actual], nullIdRecommendation
    )).toBe(actual);
    expect(selectRefreshedShippingQuote(
      { quoteId: null, carrierId: null }, [actual], foreignRecommendation
    )).toBe(actual);
  });

  it('returns null when no persisted quotes exist', () => {
    expect(selectRefreshedShippingQuote(
      { quoteId: 'old-quote', carrierId: 'carrier-a' },
      [quote({ quoteId: null })],
      quote({ quoteId: 'foreign-quote' })
    )).toBeNull();
  });
});
