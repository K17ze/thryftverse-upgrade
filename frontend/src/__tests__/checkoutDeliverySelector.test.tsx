import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

const colors = vi.hoisted(() => ({ textPrimary: '#171717', textSecondary: '#555555', textMuted: '#777777',
  border: '#dddddd', borderSubtle: '#e5e5e5', brand: '#244f3b' }));
vi.mock('react-native', () => {
  const ReactModule = require('react');
  const Pressable = ({ disabled, onPress, ...props }: Record<string, unknown>) => ReactModule.createElement('Pressable', {
    ...props, disabled, onPress: disabled ? undefined : onPress,
  });
  return { View: 'View', Text: 'Text', Pressable, StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 }, Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default }, I18nManager: { isRTL: false } };
});
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors }) }));
vi.mock('../hooks/useFormattedPrice', () => ({ useFormattedPrice: () => ({ formatFromFiat: (value: number) => `£${value.toFixed(2)}` }) }));
vi.mock('../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => ({
  'deliverySelector.title': 'Delivery options', 'deliverySelector.close': 'Close',
  'deliverySelector.choose': 'Choose this delivery option', 'deliverySelector.updatesTotal': 'Delivery price updates the order total',
  'deliverySelector.tracked': 'Tracked', 'deliverySelector.live': 'Live quote', 'deliverySelector.estimated': 'Estimated',
  'deliverySelector.updating': 'Updating delivery…', 'deliverySelector.empty': 'No delivery options are available. Refresh to check again.',
  'deliverySelector.retry': 'Retry delivery options',
}[key] ?? key) }) }));
vi.mock('../i18n', () => ({ t: (key: string) => ({
  'checkout.postage.default.label': 'Standard delivery', 'checkout.postage.default.eta': 'Estimated delivery',
}[key] ?? key), EN_TRANSLATIONS: {}, ES_TRANSLATION_PATCH: {}, FR_TRANSLATION_PATCH: {}, DE_TRANSLATION_PATCH: {}, maintainedOverridesFor: () => ({}) }));
vi.mock('../components/BottomSheet', () => {
  const ReactModule = require('react');
  return { BottomSheet: ({ children, ...props }: { children: React.ReactNode }) => ReactModule.createElement('BottomSheet', props, children) };
});
vi.mock('@expo/vector-icons', () => {
  const ReactModule = require('react');
  return { Ionicons: ({ name }: { name: string }) => ReactModule.createElement('Icon', { name }) };
});
import { Pressable, Text } from 'react-native';
import { BottomSheet } from '../components/BottomSheet';
import { CheckoutDeliverySelector } from '../components/checkout/CheckoutDeliverySelector';
import type { ShippingQuoteItem } from '../services/commerceApi';

const quote = (overrides: Partial<ShippingQuoteItem> = {}): ShippingQuoteItem => ({
  quoteId: 'quote-live-1', quoteHash: 'hash-1', expiresAt: null, carrierId: 'carrier-1', label: 'Royal Mail Tracked',
  priceFromGbp: 6.25, buyerPostageGbp: 3.75, etaMinDays: 2, etaMaxDays: 4, tracking: true, live: true,
  source: 'live', metadata: {}, shippingPayer: 'buyer', ...overrides,
});

function renderSelector(options: { quotes?: ShippingQuoteItem[]; selectedQuoteId?: string | null; busy?: boolean;
  onSelect?: (value: ShippingQuoteItem) => void; onDismiss?: () => void;
  error?: string; onRefresh?: () => void | Promise<void> } = {}) {
  const onSelect = options.onSelect ?? vi.fn();
  const onDismiss = options.onDismiss ?? vi.fn();
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<CheckoutDeliverySelector visible onDismiss={onDismiss} quotes={options.quotes ?? [quote()]}
    selectedQuoteId={options.selectedQuoteId ?? null} onSelect={onSelect} busy={options.busy}
    error={options.error} onRefresh={options.onRefresh} />); });
  return { renderer, onSelect, onDismiss };
}

function textContents(node: TestRenderer.ReactTestInstance | string): string[] {
  if (typeof node === 'string') return [node];
  return node.children.flatMap((child) => typeof child === 'string' ? [child] : textContents(child));
}

function press(node: TestRenderer.ReactTestInstance): void {
  if (node.props.disabled || typeof node.props.onPress !== 'function') return;
  act(() => node.props.onPress());
}

describe('CheckoutDeliverySelector', () => {
  it('shows quote metadata and invokes the original quote callback on selection', () => {
    const currentQuote = quote();
    const { renderer, onSelect } = renderSelector({ quotes: [currentQuote] });
    expect(textContents(renderer.root)).toContain('Delivery options');
    expect(textContents(renderer.root)).toContain('Royal Mail Tracked');
    expect(textContents(renderer.root)).toContain('2-4 working days · Tracked · Live quote');
    expect(textContents(renderer.root)).toContain('£3.75');
    const row = renderer.root.findAllByType(Pressable).find((node) => node.props.accessibilityRole === 'radio')!;
    expect(row.props.accessibilityState).toEqual({ checked: false, disabled: false });
    press(row);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(currentQuote);
    act(() => renderer.unmount());
  });

  it('exposes checked/disabled radio state and blocks selection while busy or without a quote id', () => {
    const onSelect = vi.fn();
    const { renderer } = renderSelector({ quotes: [quote(), quote({ quoteId: '', label: 'Unpersisted option' })],
      selectedQuoteId: 'quote-live-1', busy: true, onSelect });
    const rows = renderer.root.findAllByType(Pressable).filter((node) => node.props.accessibilityRole === 'radio');
    expect(rows[0].props.accessibilityState).toEqual({ checked: true, disabled: true });
    expect(rows[1].props.accessibilityState).toEqual({ checked: false, disabled: true });
    press(rows[0]);
    press(rows[1]);
    expect(onSelect).not.toHaveBeenCalled();
    act(() => renderer.unmount());

    const invalidOnly = renderSelector({ quotes: [quote({ quoteId: null, label: 'Legacy option' })], onSelect });
    const legacy = invalidOnly.renderer.root.findAllByType(Pressable).find((node) => node.props.accessibilityRole === 'radio')!;
    expect(legacy.props.disabled).toBe(true);
    expect(legacy.props.accessibilityState.disabled).toBe(true);
    press(legacy);
    expect(onSelect).not.toHaveBeenCalled();
    act(() => invalidOnly.renderer.unmount());
  });

  it('keeps seller-covered wording intact and lets the price wrap in the info cluster', () => {
    const { renderer } = renderSelector({ quotes: [quote({ shippingPayer: 'seller', buyerPostageGbp: 0 })] });
    expect(renderer.root.findByType(BottomSheet).props.scrollable).toBeUndefined();
    expect(renderer.root.findAll((node) => typeof node.type === 'string' && String(node.type) === 'ScrollView')).toHaveLength(0);
    const price = renderer.root.findAllByType(Text).find((node) => node.children.includes('Free delivery — covered by seller'))!;
    const info = price.parent!;
    expect(price.props.numberOfLines).toBeUndefined();
    expect(info.props.style).toMatchObject({ flex: 1, minWidth: 0 });
    expect(textContents(info)).toContain('Free delivery — covered by seller');
    act(() => renderer.unmount());
  });

  it('provides an explicit Close target that dismisses the sheet', () => {
    const { renderer, onDismiss } = renderSelector();
    const close = renderer.root.findAllByType(Pressable).find((node) => node.props.accessibilityLabel === 'Close')!;
    const closeStyle = Object.assign({}, ...close.props.style({ pressed: false }));
    expect(closeStyle.minWidth).toBeGreaterThanOrEqual(44);
    expect(closeStyle.minHeight).toBeGreaterThanOrEqual(44);
    press(close);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());
  });

  it('shows the refresh error with a working retry, then replaces it with refreshed quotes', () => {
    const onRefresh = vi.fn();
    const { renderer, onDismiss, onSelect } = renderSelector({ quotes: [],
      error: 'Shipping could not be refreshed.', onRefresh });
    expect(textContents(renderer.root)).toContain('Shipping could not be refreshed.');
    const retry = renderer.root.findAllByType(Pressable).find((node) => node.props.accessibilityLabel === 'Retry delivery options')!;
    press(retry);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    act(() => renderer.update(<CheckoutDeliverySelector visible onDismiss={onDismiss}
      quotes={[quote()]} selectedQuoteId="quote-live-1" onSelect={onSelect} onRefresh={onRefresh} />));
    expect(textContents(renderer.root)).not.toContain('Shipping could not be refreshed.');
    expect(textContents(renderer.root)).toContain('Royal Mail Tracked');
    act(() => renderer.unmount());
  });

  it('announces loading instead of exposing an empty retry while refresh is pending', () => {
    const onRefresh = vi.fn();
    const { renderer } = renderSelector({ quotes: [], busy: true, onRefresh });
    const status = renderer.root.findAllByType(Text).find((node) => node.children.includes('Updating delivery…'))!;
    expect(status.props.accessibilityLiveRegion).toBe('polite');
    expect(renderer.root.findAllByType(Pressable).filter((node) => node.props.accessibilityLabel === 'Retry delivery options')).toHaveLength(0);
    expect(onRefresh).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });
});
