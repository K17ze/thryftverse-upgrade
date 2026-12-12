import { describe, expect, it } from 'vitest';
import type { ShippingQuoteItem } from '../services/commerceApi';
import {
  buildShippingQuoteDestinationKey,
  resolveCheckoutPostageFee,
  resolveSelectedShippingQuoteForDestination,
  selectRefreshedShippingQuote,
  toPostageOptionFromQuote,
} from '../utils/checkoutFlow';

function quote(overrides: Partial<ShippingQuoteItem> = {}): ShippingQuoteItem {
  return {
    quoteId: 'quote-a',
    quoteHash: 'hash-a',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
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

  it('drops expired and malformed prices before honoring a recommendation', () => {
    const expired = quote({ quoteId: 'expired', expiresAt: '2025-01-01T00:00:00.000Z' });
    const invalid = quote({ quoteId: 'invalid', buyerPostageGbp: NaN });
    const valid = quote({ quoteId: 'valid' });
    expect(selectRefreshedShippingQuote(
      { quoteId: 'expired', carrierId: 'carrier-a' }, [expired, invalid, valid], expired
    )).toBe(valid);
  });
});

describe('resolveSelectedShippingQuoteForDestination', () => {
  it('never enables payment with a quote requested for a different address', () => {
    const oldDestination = buildShippingQuoteDestinationKey({ buyerId: 'buyer', listingId: 'listing', addressId: 12, postcode: 'SW1A 1AA', declaredValueGbp: 45 });
    const newDestination = buildShippingQuoteDestinationKey({ buyerId: 'buyer', listingId: 'listing', addressId: 99, postcode: 'E1 6AN', declaredValueGbp: 45 });
    expect(resolveSelectedShippingQuoteForDestination(
      [quote({ quoteId: 'old-address-quote' })], 'old-address-quote', oldDestination, newDestination,
    )).toBeNull();
  });

  it('rejects an expired quote even when the address still matches', () => {
    const destination = buildShippingQuoteDestinationKey({ buyerId: 'buyer', listingId: 'listing', addressId: 12, postcode: 'sw1a1aa', declaredValueGbp: 45 });
    expect(resolveSelectedShippingQuoteForDestination(
      [quote({ quoteId: 'expired', expiresAt: '2025-01-01T00:00:00.000Z' })], 'expired', destination, destination,
    )).toBeNull();
  });

  it('returns the persisted live quote for the selected address', () => {
    const current = quote({ quoteId: 'current' });
    const destination = buildShippingQuoteDestinationKey({ buyerId: 'buyer', listingId: 'listing', addressId: 12, postcode: 'SW1A1AA', declaredValueGbp: 45 });
    expect(resolveSelectedShippingQuoteForDestination([current], 'current', destination, destination)).toBe(current);
  });

  it('normalizes postcode formatting but binds to the submitted declared value', () => {
    const spaced = buildShippingQuoteDestinationKey({ buyerId: 'buyer', listingId: 'listing', addressId: 12, postcode: 'sw1a 1aa', declaredValueGbp: 45 });
    const normalized = buildShippingQuoteDestinationKey({ buyerId: 'buyer', listingId: 'listing', addressId: 12, postcode: 'SW1A1AA', declaredValueGbp: 45 });
    const repriced = buildShippingQuoteDestinationKey({ buyerId: 'buyer', listingId: 'listing', addressId: 12, postcode: 'SW1A1AA', declaredValueGbp: 46 });
    expect(spaced).toBe(normalized);
    expect(repriced).not.toBe(normalized);
  });
});

describe('resolveCheckoutPostageFee', () => {
  it('previews the selected server quote before a bound order is rebound', () => {
    expect(resolveCheckoutPostageFee({
      selectedQuote: quote({ buyerPostageGbp: 7.1, priceFromGbp: 9.2 }),
      boundOrderPostageFeeGbp: 4.5,
      fallbackPostageFeeGbp: 4.5,
    })).toBe(7.1);
  });

  it('keeps seller-covered postage at zero and retains stored order fee without a current quote', () => {
    expect(resolveCheckoutPostageFee({
      selectedQuote: quote({ shippingPayer: 'seller', buyerPostageGbp: undefined, priceFromGbp: 9.2 }),
      boundOrderPostageFeeGbp: 4.5,
      fallbackPostageFeeGbp: 4.5,
    })).toBe(0);
    expect(resolveCheckoutPostageFee({
      selectedQuote: null,
      boundOrderPostageFeeGbp: 4.5,
      fallbackPostageFeeGbp: 3.2,
    })).toBe(4.5);
  });
});

describe('toPostageOptionFromQuote — seller-covered postage honesty', () => {
  it('bills a seller-covered quote at £0 even when the pre-v2 payload carries no buyerPostageGbp', () => {
    // Regression: a seller-paid quote minted before postage model v2 has no
    // buyerPostageGbp field. The checkout total chain reads
    // `buyerPostageGbp ?? priceFromGbp`, so an absent field used to charge
    // the carrier's label price beside a "Free delivery — covered by
    // seller" row — an overstated total the server then repriced.
    const sellerCovered = quote({
      shippingPayer: 'seller',
      buyerPostageGbp: undefined,
      priceFromGbp: 6.4,
    });
    const option = toPostageOptionFromQuote(sellerCovered);
    expect(option.sellerCovered).toBe(true);
    expect(option.buyerPostageGbp).toBe(0);
    // The downstream total chain must resolve to zero, never the label price.
    expect(option.buyerPostageGbp ?? option.priceFromGbp).toBe(0);
  });

  it('keeps an explicit buyerPostageGbp on a seller-covered quote verbatim', () => {
    const option = toPostageOptionFromQuote(
      quote({ shippingPayer: 'seller', buyerPostageGbp: 0, priceFromGbp: 6.4 }),
    );
    expect(option.buyerPostageGbp).toBe(0);
    expect(option.sellerCovered).toBe(true);
  });

  it('keeps the label-price fallback for a buyer-paid quote with no buyerPostageGbp', () => {
    const option = toPostageOptionFromQuote(
      quote({ shippingPayer: 'buyer', buyerPostageGbp: undefined, priceFromGbp: 4.25 }),
    );
    expect(option.sellerCovered).toBe(false);
    expect(option.buyerPostageGbp).toBeUndefined();
    expect(option.buyerPostageGbp ?? option.priceFromGbp).toBe(4.25);
  });
});
