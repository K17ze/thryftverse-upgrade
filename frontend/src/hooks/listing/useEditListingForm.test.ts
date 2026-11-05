/**
 * useEditListingForm — stale-error clearing + create-parity fields (F4).
 *
 * Two contracts the edit form used to break:
 *   1. Only the free-text setters cleared `errorMsg`; picker and toggle
 *      setters (category, subcategory, brand, size, condition, shipping,
 *      offers) left the stale inline error visible after the field was
 *      already fixed. Every setter now clears it.
 *   2. `subcategory`, `sustainabilityTags`, `materialComposition` and
 *      `weightKg` hydrate from the listing record into form state —
 *      create publishes them; edit must not silently drop them.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';

import { useEditListingForm } from './useEditListingForm';
import type { ListingApiItem } from '../../services/listingsApi';

// ── House renderHook (mirrors hooks/useInfiniteList.test.ts) ──
function renderHook<TResult, TProps>(render: (props: TProps) => TResult) {
  const result = { current: undefined as unknown as TResult };

  function TestComponent({ hookProps }: { hookProps: TProps }) {
    result.current = render(hookProps);
    return null;
  }

  let testRenderer: TestRenderer.ReactTestRenderer;
  act(() => {
    testRenderer = TestRenderer.create(
      React.createElement(TestComponent, { hookProps: {} as TProps }));
  });

  return {
    result,
    unmount: () => {
      act(() => {
        testRenderer.unmount();
      });
    },
  };
}

const settersThatMustClearError: Array<keyof ReturnType<typeof useEditListingForm>> = [
  'setTitle',
  'setDescription',
  'setPrice',
  'setOriginalPrice',
  'setMinOfferPct',
  'setAcceptsOffers',
  'setCategory',
  'setSubcategory',
  'setBrand',
  'setSize',
  'setCondition',
  'setSustainabilityTags',
  'setMaterialComposition',
  'setWeightKg',
  'setShippingMethod',
  'setShippingPayer',
];

const setterArgs: Record<string, unknown> = {
  setAcceptsOffers: true,
  setSustainabilityTags: ['vintage'],
  setShippingMethod: 'express',
  setShippingPayer: 'seller',
};

describe('useEditListingForm — picker/toggle setters clear the stale error', () => {
  it.each(settersThatMustClearError)('%s clears errorMsg', (name) => {
    const { result, unmount } = renderHook(() => useEditListingForm());
    act(() => {
      result.current.setErrorMsg('Select a size');
    });
    expect(result.current.errorMsg).toBe('Select a size');
    act(() => {
      (result.current[name] as (v: unknown) => void)(setterArgs[name] ?? 'x');
    });
    expect(result.current.errorMsg).toBe('');
    unmount();
  });

  it('the value actually updates on a picker setter (not just the error)', () => {
    const { result, unmount } = renderHook(() => useEditListingForm());
    act(() => {
      result.current.setCategory('Women');
      result.current.setSubcategory('Shoes');
      result.current.setSize('7');
    });
    expect(result.current.values.category).toBe('Women');
    expect(result.current.values.subcategory).toBe('Shoes');
    expect(result.current.values.size).toBe('7');
    unmount();
  });
});

describe('useEditListingForm — hydrate carries the create-parity fields', () => {
  it('hydrates subcategory, sustainability tags, material and weight', () => {
    const { result, unmount } = renderHook(() => useEditListingForm());
    const listing = {
      id: 'lst-1',
      title: 'Vintage trainers',
      description: 'Barely worn vintage trainers',
      priceGbp: 45,
      category: 'Women',
      subcategory: 'Shoes',
      brand: 'Nike',
      size: '7',
      condition: 'Very good',
      sustainabilityTags: ['vintage', 'pre-loved'],
      materialComposition: '80% leather, 20% rubber',
      weightKg: 0.9,
      shippingMethod: 'standard',
      shippingPayer: 'buyer',
    } as unknown as ListingApiItem;

    act(() => {
      result.current.hydrate(listing, ['Women', 'Men']);
    });

    expect(result.current.values.subcategory).toBe('Shoes');
    expect(result.current.values.sustainabilityTags).toEqual(['vintage', 'pre-loved']);
    expect(result.current.values.materialComposition).toBe('80% leather, 20% rubber');
    expect(result.current.values.weightKg).toBe('0.9');
    unmount();
  });
});
