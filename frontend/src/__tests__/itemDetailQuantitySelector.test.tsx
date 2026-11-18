import React from 'react';
import { StyleSheet } from 'react-native';
import { describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      textPrimary: '#111111',
      textSecondary: '#666666',
      textMuted: '#999999',
      textInverse: '#FFFFFF',
      surface: '#FFFFFF',
      surfaceAlt: '#F5F5F5',
      border: '#DDDDDD',
      borderSubtle: '#EEEEEE',
      borderInteractive: '#888888',
    },
    isDark: false,
  }),
}));

vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    currencyCode: 'GBP',
    formatFromFiat: (value: number) => `£${value.toFixed(2)}`,
  }),
}));

// i18n initialises on import (expo-localization is mocked in setup.ts);
// the real 'listing' namespace resource drives the rendered copy.
import '../i18n/i18n';

// The buying section only needs the commerce-detail shell for this contract;
// its heavy children (media rails, sheets) are outside the quantity gate.
vi.mock('../components/commerce/detail', () => {
  const React = require('react');
  return {
    CommerceDetailSection: ({ children }: { children?: React.ReactNode }) =>
      React.createElement('CommerceDetailSection', null, children),
    CommerceDetailDisclosureRow: (props: Record<string, unknown>) =>
      React.createElement('CommerceDetailDisclosureRow', props),
    ShippingReturnsInfo: () => null,
    SustainabilityImpact: () => null,
  };
});
import { ItemDetailQuantitySelector } from '../components/itemdetail/ItemDetailQuantitySelector';
import { ItemDetailBuyingSection } from '../components/itemdetail/ItemDetailBuyingSection';
import { Control } from '../theme/designTokens';
import type { ListingCommerceContext } from '../platform/product';

function hostNodes(
  renderer: TestRenderer.ReactTestRenderer,
  predicate: (node: TestRenderer.ReactTestInstance) => boolean,
) {
  return renderer.root.findAll(
    (node) => typeof node.type === 'string' && predicate(node),
  );
}

function stepButtons(renderer: TestRenderer.ReactTestRenderer) {
  return hostNodes(
    renderer,
    (node) =>
      node.props.accessibilityRole === 'button'
      && (node.props.accessibilityLabel === 'Decrease quantity'
        || node.props.accessibilityLabel === 'Increase quantity')
      && typeof node.props.onPress === 'function',
  );
}

function stepButton(renderer: TestRenderer.ReactTestRenderer, label: string) {
  const match = stepButtons(renderer).find(
    (node) => node.props.accessibilityLabel === label,
  );
  if (!match) throw new Error(`No "${label}" step was rendered`);
  return match;
}

function quantityValue(renderer: TestRenderer.ReactTestRenderer) {
  const matches = hostNodes(
    renderer,
    (node) =>
      String(node.type) === 'Text'
      && node.props.accessibilityLiveRegion === 'polite',
  );
  expect(matches).toHaveLength(1);
  return matches[0];
}

function texts(renderer: TestRenderer.ReactTestRenderer): string[] {
  return hostNodes(renderer, (node) => String(node.type) === 'Text')
    .map((node) => node.props.children)
    .filter((child): child is string => typeof child === 'string');
}

function renderSelector(
  overrides: Partial<React.ComponentProps<typeof ItemDetailQuantitySelector>> = {},
) {
  const onChange = overrides.onChange ?? vi.fn();
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <ItemDetailQuantitySelector
        quantity={2}
        max={5}
        {...overrides}
        onChange={onChange}
      />,
    );
  });
  return { renderer, onChange };
}

const baseCommerce: ListingCommerceContext = {
  itemPrice: 45,
  currency: 'GBP',
};

function renderSection(
  overrides: Partial<React.ComponentProps<typeof ItemDetailBuyingSection>> = {},
) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <ItemDetailBuyingSection
        purchaseSummary="terms present"
        commerce={baseCommerce}
        listingId="listing-1"
        onShowPurchaseDetails={vi.fn()}
        {...overrides}
      />,
    );
  });
  return renderer;
}

describe('ItemDetailQuantitySelector', () => {
  it('steps down and up inside the bounds', () => {
    const { renderer, onChange } = renderSelector({ quantity: 3, max: 5 });

    act(() => stepButton(renderer, 'Decrease quantity').props.onPress());
    expect(onChange).toHaveBeenLastCalledWith(2);

    act(() => stepButton(renderer, 'Increase quantity').props.onPress());
    expect(onChange).toHaveBeenLastCalledWith(4);
    expect(onChange).toHaveBeenCalledTimes(2);

    act(() => renderer.unmount());
  });

  it('clamps the displayed value to 1..max and disables the bound that cannot move', () => {
    const low = renderSelector({ quantity: 0, max: 5 });
    expect(quantityValue(low.renderer).props.children).toBe(1);
    expect(stepButton(low.renderer, 'Decrease quantity').props.accessibilityState).toEqual({
      disabled: true,
    });
    expect(stepButton(low.renderer, 'Increase quantity').props.accessibilityState).toEqual({
      disabled: false,
    });
    act(() => low.renderer.unmount());

    const high = renderSelector({ quantity: 9, max: 5 });
    expect(quantityValue(high.renderer).props.children).toBe(5);
    expect(stepButton(high.renderer, 'Decrease quantity').props.accessibilityState).toEqual({
      disabled: false,
    });
    expect(stepButton(high.renderer, 'Increase quantity').props.accessibilityState).toEqual({
      disabled: true,
    });
    act(() => high.renderer.unmount());
  });

  it('never emits past either bound, even when a bound press is invoked directly', () => {
    const low = renderSelector({ quantity: 1, max: 5 });
    act(() => stepButton(low.renderer, 'Decrease quantity').props.onPress());
    expect(low.onChange).not.toHaveBeenCalled();
    act(() => low.renderer.unmount());

    const high = renderSelector({ quantity: 5, max: 5 });
    act(() => stepButton(high.renderer, 'Increase quantity').props.onPress());
    expect(high.onChange).not.toHaveBeenCalled();
    act(() => high.renderer.unmount());
  });

  it('disables both steps when the whole control is disabled', () => {
    const { renderer, onChange } = renderSelector({
      quantity: 3,
      max: 5,
      disabled: true,
    });
    expect(stepButton(renderer, 'Decrease quantity').props.accessibilityState).toEqual({
      disabled: true,
    });
    expect(stepButton(renderer, 'Increase quantity').props.accessibilityState).toEqual({
      disabled: true,
    });
    act(() => stepButton(renderer, 'Decrease quantity').props.onPress());
    act(() => stepButton(renderer, 'Increase quantity').props.onPress());
    expect(onChange).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  it('labels each step as a real 44pt button and announces the value politely', () => {
    const { renderer } = renderSelector({ quantity: 3, max: 5 });
    const decrement = stepButton(renderer, 'Decrease quantity');
    const increment = stepButton(renderer, 'Increase quantity');

    for (const button of [decrement, increment]) {
      expect(button.props.accessibilityRole).toBe('button');
      expect(button.props.accessibilityState).toEqual({ disabled: false });
      const box = StyleSheet.flatten(button.props.style({ pressed: false }));
      expect(box.width).toBe(Control.hit);
      expect(box.height).toBe(Control.hit);
    }

    expect(decrement.props.accessibilityLabel).toBe('Decrease quantity');
    expect(increment.props.accessibilityLabel).toBe('Increase quantity');

    const value = quantityValue(renderer);
    expect(value.props.accessibilityLiveRegion).toBe('polite');
    expect(value.props.accessibilityLabel).toBe('Quantity 3');
    expect(value.props.children).toBe(3);

    act(() => renderer.unmount());
  });
});

describe('ItemDetailBuyingSection quantity gating', () => {
  it('renders no availability fact and no stepper when quantityAvailable is absent or null', () => {
    const absent = renderSection();
    expect(stepButtons(absent)).toHaveLength(0);
    expect(texts(absent).some((text) => text.endsWith(' available'))).toBe(false);
    act(() => absent.unmount());

    const nulled = renderSection({ quantityAvailable: null });
    expect(stepButtons(nulled)).toHaveLength(0);
    expect(texts(nulled).some((text) => text.endsWith(' available'))).toBe(false);
    act(() => nulled.unmount());
  });

  it('states "Only 1 available" and withholds the stepper for a unique item', () => {
    const onSelectQuantity = vi.fn();
    const renderer = renderSection({
      quantityAvailable: 1,
      selectedQuantity: 1,
      onSelectQuantity,
    });

    expect(texts(renderer)).toContain('Only 1 available');
    expect(stepButtons(renderer)).toHaveLength(0);
    expect(onSelectQuantity).not.toHaveBeenCalled();

    act(() => renderer.unmount());
  });

  it('states the count and exposes a wired stepper on a multi-quantity listing', () => {
    const onSelectQuantity = vi.fn();
    const renderer = renderSection({
      quantityAvailable: 4,
      selectedQuantity: 2,
      onSelectQuantity,
    });

    expect(texts(renderer)).toContain('4 available');
    expect(quantityValue(renderer).props.children).toBe(2);

    act(() => stepButton(renderer, 'Increase quantity').props.onPress());
    expect(onSelectQuantity).toHaveBeenCalledWith(3);

    act(() => stepButton(renderer, 'Decrease quantity').props.onPress());
    expect(onSelectQuantity).toHaveBeenCalledWith(1);

    act(() => renderer.unmount());
  });

  it('states availability without offering a dead stepper when selection is not wired', () => {
    const renderer = renderSection({ quantityAvailable: 4 });

    expect(texts(renderer)).toContain('4 available');
    expect(stepButtons(renderer)).toHaveLength(0);

    act(() => renderer.unmount());
  });
});
