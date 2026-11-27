/**
 * Which name a listing is allowed to publish for its delivery service.
 *
 * `listings.shipping_method` is one free-text column that two different
 * writers share: a seller typing their own service ("Royal Mail tracked"), and
 * this app's sell flow writing a machine key ('standard'). Shown raw, the key
 * reaches a buyer as lowercase text in the seller's language — and next to a
 * structured contract that already publishes a label, the listing then carries
 * two competing names for one promise.
 *
 * These tests pin the owner's rule: a value this app authored is named with
 * this app's words in the reader's language, a value a person wrote stays
 * theirs, a single published service may be named, and two services get no
 * name at all.
 */
import { describe, expect, it } from 'vitest';
import {
  describeListingPostage,
  describeListedService,
  resolveListingPurchaseTerms,
} from '../platform/product/listingPurchaseTerms';
import type { ListingCommerceContext } from '../platform/product/listingDetailContract';
import { sellerCoveredPostageLabel } from '../utils/checkoutFlow';
import { englishCopy } from './helpers/englishCopy';
import '../i18n/i18n';

const tListing = (key: string, values?: Record<string, string | number>) => englishCopy('listing', key, values);
const fiat = (price: number) => `£${price.toFixed(2)}`;

const terms = (context: Partial<ListingCommerceContext>) => resolveListingPurchaseTerms({
  itemPrice: 40,
  currency: 'GBP',
  ...context,
} as ListingCommerceContext);

describe('naming a listing’s delivery service', () => {
  it('names a service this app authored with this app’s words', () => {
    expect(describeListedService('standard')).toBe(tListing('shipping.standard'));
    expect(describeListedService('express')).toBe(tListing('shipping.express'));
  });

  it('still recognises its own key when a stored row capitalises it', () => {
    expect(describeListedService('Standard')).toBe(tListing('shipping.standard'));
  });

  it('leaves a seller’s own description of their service exactly as written', () => {
    expect(describeListedService('Royal Mail tracked, signed for')).toBe('Royal Mail tracked, signed for');
  });

  it('names nothing when there is no service', () => {
    for (const value of [null, undefined, '   ', '']) expect(describeListedService(value)).toBeNull();
  });
});

describe('what the purchase-terms resolver publishes', () => {
  it('publishes the app-authored key as a service a buyer can read', () => {
    const resolved = terms({ shippingMethod: 'standard', shippingPayer: 'seller' });
    expect(resolved.legacyService).toBe(tListing('shipping.standard'));
    expect(resolved.advertisedService).toBe(tListing('shipping.standard'));
  });

  it('keeps the seller’s own words as the published name when they wrote them', () => {
    const resolved = terms({ shippingMethod: 'Collect via Whistl', shippingPayer: 'buyer' });
    expect(resolved.advertisedService).toBe('Collect via Whistl');
  });

  it('names the one service a structured contract publishes', () => {
    const resolved = terms({
      shippingPayer: 'buyer',
      shippingMethod: 'standard',
      shippingOptions: {
        mode: 'calculated',
        options: [{ key: 'standard', label: 'Standard delivery', priceGbp: 0, estimatedDays: '3' }],
        localPickup: false,
      },
    });
    expect(resolved.advertisedService).toBe('Standard delivery');
    // The legacy column is superseded once a structured contract exists, so it
    // is not a second name for the same promise.
    expect(resolved.legacyService).toBeNull();
  });

  it('refuses to name one service when the listing offers two', () => {
    const resolved = terms({
      shippingPayer: 'buyer',
      shippingMethod: 'standard',
      shippingOptions: {
        mode: 'flat',
        options: [
          { key: 'standard', label: 'Standard delivery', priceGbp: 3.49, estimatedDays: '2-4' },
          { key: 'express', label: 'Express delivery', priceGbp: 6.99, estimatedDays: '1-2' },
        ],
        localPickup: false,
      },
    });
    expect(resolved.advertisedService).toBeNull();
    expect(resolved.legacyService).toBeNull();
  });
});

describe('the shipping sentence a buyer reads before opening the terms', () => {
  it('names the published service in the app’s words, not the wire key', () => {
    const resolved = terms({ shippingMethod: 'standard', shippingPayer: 'seller' });
    const summary = describeListingPostage(resolved, fiat, tListing).deliverySummary;
    expect(summary).toBe(`${sellerCoveredPostageLabel()} · ${tListing('shipping.standard')}`);
    expect(summary).not.toContain('· standard');
  });

  it('prices the offer without naming one of two services', () => {
    const resolved = terms({
      shippingPayer: 'buyer',
      shippingOptions: {
        mode: 'flat',
        options: [
          { key: 'standard', label: 'Standard delivery', priceGbp: 3.49, estimatedDays: '2-4' },
          { key: 'express', label: 'Express delivery', priceGbp: 6.99, estimatedDays: '1-2' },
        ],
        localPickup: false,
      },
    });
    const summary = describeListingPostage(resolved, fiat, tListing).deliverySummary;
    expect(summary).toBe(tListing('detail.buying.listedShippingFrom', { price: '£3.49' }));
    expect(summary).not.toContain('Standard delivery');
    expect(summary).not.toContain('Express delivery');
  });
});
