/**
 * editListingViewModels — pure edit-flow contracts (F4).
 *
 * Covers:
 *   - hydration of the create-parity fields (subcategory, sustainability
 *     tags, material composition, weight),
 *   - dirty-tracking for those fields (an order-insensitive tag compare),
 *   - display-name → taxonomy-id resolution for the completeness policy
 *     (Women › Shoes must bind the size-bound SHOES_POLICY — without the
 *     mapping every listing degrades to the default policy),
 *   - weight input bounds matching the PATCH schema (positive, ≤1000kg).
 */
import { describe, expect, it } from 'vitest';

import {
  hydrateEditListingFields,
  computeEditListingHasChanges,
  buildEditListingPolicyValues,
  validateEditListingFields,
  type EditListingFieldValues,
} from './editListingViewModels';
import { evaluateListingCompleteness } from '../../contracts/listingCategoryPolicy';
import { TAXONOMY_SEED } from '../../contracts/taxonomy';
import type { ListingApiItem } from '../../services/listingsApi';

const fields = (over: Partial<EditListingFieldValues> = {}): EditListingFieldValues => ({
  title: 'Vintage trainers',
  description: 'Barely worn vintage trainers',
  price: '45',
  originalPrice: '',
  minOfferPct: '',
  acceptsOffers: true,
  category: 'Women',
  subcategory: 'Shoes',
  brand: 'Nike',
  size: '7',
  condition: 'Very good',
  sustainabilityTags: ['vintage'],
  materialComposition: '80% leather',
  weightKg: '0.9',
  shippingMethod: 'standard',
  shippingPayer: 'buyer',
  ...over,
});

const listing = (over: Partial<ListingApiItem> = {}): ListingApiItem => ({
  id: 'lst-1',
  sellerId: 'seller-1',
  title: 'Vintage trainers',
  description: 'Barely worn vintage trainers',
  priceGbp: 45,
  category: 'Women',
  subcategory: 'Shoes',
  brand: 'Nike',
  size: '7',
  condition: 'Very good',
  sustainabilityTags: ['vintage'],
  materialComposition: '80% leather',
  weightKg: 0.9,
  shippingMethod: 'standard',
  shippingPayer: 'buyer',
  images: ['https://cdn.test/pic.jpg'],
  status: 'active',
  ...over,
} as unknown as ListingApiItem);

const noMedia = {
  hasLocalItems: false,
  removedRemoteIds: [],
  remoteMediaOrder: [],
  initialRemoteOrder: [],
};

describe('hydrateEditListingFields', () => {
  it('carries subcategory, tags, material and weight into the form values', () => {
    const v = hydrateEditListingFields(listing(), ['Women', 'Men']);
    expect(v.subcategory).toBe('Shoes');
    expect(v.sustainabilityTags).toEqual(['vintage']);
    expect(v.materialComposition).toBe('80% leather');
    expect(v.weightKg).toBe('0.9');
  });

  it('defaults absent parity fields to empty (pre-migration rows)', () => {
    const v = hydrateEditListingFields(
      listing({ subcategory: undefined, sustainabilityTags: undefined, materialComposition: undefined, weightKg: undefined } as Partial<ListingApiItem>),
    );
    expect(v.subcategory).toBe('');
    expect(v.sustainabilityTags).toEqual([]);
    expect(v.materialComposition).toBe('');
    expect(v.weightKg).toBe('');
  });
});

describe('computeEditListingHasChanges — parity fields are dirty-tracked', () => {
  it('is clean when the form matches the listing', () => {
    expect(computeEditListingHasChanges(listing(), fields(), noMedia, ['Women', 'Men'])).toBe(false);
  });

  it.each([
    ['subcategory', fields({ subcategory: 'Clothing' })],
    ['materialComposition', fields({ materialComposition: '100% rubber' })],
    ['weightKg', fields({ weightKg: '1.2' })],
  ])('flags a changed %s', (_label, v) => {
    expect(computeEditListingHasChanges(listing(), v, noMedia, ['Women', 'Men'])).toBe(true);
  });

  it('flags a tag set change, but not a reordered identical set', () => {
    expect(
      computeEditListingHasChanges(listing(), fields({ sustainabilityTags: ['vintage', 'pre-loved'] }), noMedia, ['Women', 'Men']),
    ).toBe(true);
    expect(
      computeEditListingHasChanges(
        listing({ sustainabilityTags: ['vintage', 'pre-loved'] } as Partial<ListingApiItem>),
        fields({ sustainabilityTags: ['pre-loved', 'vintage'] }),
        noMedia,
        ['Women', 'Men'],
      ),
    ).toBe(false);
  });
});

describe('buildEditListingPolicyValues — taxonomy id resolution', () => {
  it('resolves display names to policy ids so the shoes size rule binds', () => {
    const completeness = evaluateListingCompleteness(
      buildEditListingPolicyValues(
        fields({ size: '' }),
        [{ id: 'm1', uri: 'file:///a.jpg', kind: 'image', source: 'local', status: 'draft' }],
        TAXONOMY_SEED.categories,
      ),
    );
    expect(completeness.missingRequired).toContain('size');
    expect(completeness.canActivate).toBe(false);
  });

  it('does not require size for the same listing under Clothing', () => {
    const completeness = evaluateListingCompleteness(
      buildEditListingPolicyValues(
        fields({ subcategory: 'Clothing', size: '' }),
        [{ id: 'm1', uri: 'file:///a.jpg', kind: 'image', source: 'local', status: 'draft' }],
        TAXONOMY_SEED.categories,
      ),
    );
    expect(completeness.missingRequired).not.toContain('size');
  });
});

describe('validateEditListingFields — weight contract bounds', () => {
  const missing: [] = [];
  const media = 1;

  // '-1' is not a reject case: the input path runs sanitizeDecimalInput,
  // which strips the '-' before validation — a negative weight is
  // unreachable from the field, same as the save payload.
  it.each(['0', 'abc', '1001', ''])(
    'rejects out-of-contract weight %p (empty is omitted, not validated)',
    (w) => {
      const result = validateEditListingFields(fields({ weightKg: w }), media, missing);
      if (w === '') {
        expect(result).toBe('');
      } else {
        expect(result).toBe('Enter a valid weight up to 1000 kg.');
      }
    },
  );

  it('accepts an in-contract weight', () => {
    expect(validateEditListingFields(fields({ weightKg: '0.45' }), media, missing)).toBe('');
  });
});
