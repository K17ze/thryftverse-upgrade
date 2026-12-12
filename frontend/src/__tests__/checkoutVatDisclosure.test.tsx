/**
 * Checkout VAT disclosure — eBay order-summary position and math.
 *
 * The marketplace charges VAT-inclusive GBP prices. These tests lock the
 * integer-pence decomposition and prove the disclosure row sits directly
 * after shipping, before any discount/total row, without changing a charge.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

const colors = vi.hoisted(() => ({
  background: '#ffffff',
  surface: '#f5f5f5',
  surfaceAlt: '#f0f0f0',
  textPrimary: '#171717',
  textSecondary: '#555555',
  textMuted: '#777777',
  textInverse: '#ffffff',
  border: '#e0e0e0',
  brand: '#0066cc',
  successText: '#007a33',
}));

vi.mock('react-native', () => {
  const React = require('react');
  const host = (name: string) =>
    React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      React.createElement(name, { ...props, ref }));
  return {
    View: host('View'),
    Text: host('Text'),
    Pressable: host('Pressable'),
    StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
    // The real translation module reads these two (src/i18n/i18n.ts:35, :239-243). Without them
    // the module fails to load and the whole suite contributes no tests at all.
    Platform: { OS: 'ios', select: (choices: Record<string, unknown>) => choices.ios ?? choices.default },
    I18nManager: { isRTL: false, forceRTL: () => {}, allowRTL: () => {} },
    AccessibilityInfo: {
      isReduceMotionEnabled: () => Promise.resolve(false),
      addEventListener: () => ({ remove: () => {} }),
    },
  };
});

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors, isDark: false }),
}));

// The hook is stubbed only so the render needs no translation provider. The words themselves
// come from the real commerce catalogue, because the assertions below are row-order assertions
// made against the labels a buyer actually reads ("Delivery", "VAT included", "Buyer protection").
// Returning the key for anything not named here made those labels unfindable.
vi.mock('../i18n/useAppTranslation', async () => {
  const { namespaceT } = await import('../i18n/i18n');
  const t = namespaceT('commerce');
  return { useAppTranslation: () => ({ t, i18n: {} }) };
});

vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/checkout/PulsingDot', () => ({ PulsingDot: () => null }));
vi.mock('../utils/haptics', () => ({ haptics: { tap: vi.fn(), press: vi.fn() } }));
vi.mock('../components/BottomSheet', () => {
  const React = require('react');
  return {
    BottomSheet: ({ visible, children }: { visible: boolean; children?: React.ReactNode }) =>
      visible ? React.createElement('View', null, children) : null,
  };
});
import { CheckoutFooter } from '../components/checkout/CheckoutFooter';
import { CheckoutBreakdownSheet } from '../components/checkout/CheckoutBreakdownSheet';
import {
  UK_VAT_STANDARD_RATE,
  computeIncludedVatGbp,
} from '../components/checkout/vatDisclosure';

function textNodes(node: unknown): string[] {
  if (node == null || typeof node === 'boolean') return [];
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (Array.isArray(node)) return node.flatMap(textNodes);
  const children = (node as { children?: unknown }).children;
  return children == null ? [] : textNodes(children);
}

function textsOf(tree: TestRenderer.ReactTestRenderer): string[] {
  return textNodes(tree.toJSON());
}

const footerProps = {
  itemLabel: '£100.00',
  deliveryLabel: '£3.49',
  protectionLabel: '£5.00',
  totalLabel: '£108.49',
  onPressSummary: () => {},
  payLabel: 'Pay £108.49',
  payDisabled: false,
  isSubmitting: false,
  walletAvailable: false,
  showApplePay: false,
  showGooglePay: false,
  onPay: () => {},
  onWalletPay: () => {},
  reducedMotion: true,
};

function renderFooter(vatIncludedLabel?: string, walletAppliedLabel?: string) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <CheckoutFooter
        {...footerProps}
        vatIncludedLabel={vatIncludedLabel}
        walletAppliedLabel={walletAppliedLabel}
      />,
    );
  });
  return tree;
}

describe('VAT-included math', () => {
  it('decomposes a gross amount in integer pence and reconciles exactly', () => {
    expect(UK_VAT_STANDARD_RATE).toBe(0.2);
    const vat = computeIncludedVatGbp(100);
    expect(vat.taxIncluded).toBe(true);
    expect(vat.vatRate).toBe(0.2);
    expect(vat.grossPence).toBe(10000);
    expect(vat.vatPence).toBe(1667); // 10000 − 8333.333… → 1666.67 → 1667
    expect(vat.netPence).toBe(8333);
    expect(vat.taxIncludedGbp).toBe(16.67);
    expect(vat.netOfVatGbp).toBe(83.33);

    for (const gross of [0, 0.01, 0.99, 9.99, 42, 100, 108.49, 999.99]) {
      const item = computeIncludedVatGbp(gross);
      expect(item.vatPence + item.netPence).toBe(item.grossPence);
      expect(item.grossPence).toBe(Math.round(gross * 100));
      expect(item.taxIncluded).toBe(true);
    }
  });

  it('discloses £7.00 of VAT on the £42 bundle basket without repricing it', () => {
    // £40 item − 10% bundle = £36 net; £2.50 protection; £3.50 postage.
    // The buyer still pays £42.00; £7.00 of it is the disclosed VAT.
    const basket = computeIncludedVatGbp(42);
    expect(basket.vatPence).toBe(700);
    expect(basket.netPence).toBe(3500);
    expect(basket.grossPence).toBe(4200);
  });

  it('zero and non-finite amounts disclose zero, never a charge', () => {
    for (const gross of [0, Number.NaN, Number.POSITIVE_INFINITY]) {
      const vat = computeIncludedVatGbp(gross);
      expect(vat.vatPence).toBe(0);
      expect(vat.netPence).toBe(0);
      expect(vat.taxIncludedGbp).toBe(0);
    }
  });
});

describe('CheckoutFooter VAT disclosure', () => {
  it('renders after Delivery, before Buyer protection and wallet discounts', () => {
    const tree = renderFooter('£7.00', '£10.00');
    const texts = textsOf(tree);
    const delivery = texts.indexOf('Delivery');
    const vat = texts.indexOf('VAT included');
    const vatValue = texts.indexOf('£7.00');
    const protection = texts.indexOf('Buyer protection fee');
    const wallet = texts.indexOf('Wallet applied');
    const total = texts.indexOf('Total');

    expect(delivery).toBeGreaterThanOrEqual(0);
    expect(vat).toBeGreaterThan(delivery);
    expect(vatValue).toBe(vat + 1);
    expect(protection).toBeGreaterThan(vatValue);
    expect(wallet).toBeGreaterThan(protection);
    expect(total).toBeGreaterThan(wallet);

    // Nothing the buyer pays is changed by adding the row.
    expect(texts).toContain('£108.49');
    expect(texts).toContain('£100.00');
    expect(texts).toContain('£3.49');
    expect(texts).toContain('£5.00');
  });

  it('still discloses the rate when no formatted component is supplied', () => {
    const texts = textsOf(renderFooter());
    const vat = texts.indexOf('VAT included');
    expect(vat).toBeGreaterThan(texts.indexOf('Delivery'));
    expect(texts[vat + 1]).toBe('20%');
    expect(texts).toContain('£108.49');
  });

  it('keeps the VAT row in the summary accessibility label', () => {
    const tree = renderFooter('£7.00');
    const summary = tree.root.findAll(
      (node) =>
        typeof node.props.accessibilityLabel === 'string'
        && node.props.accessibilityLabel.startsWith('Order summary.'),
    )[0];
    expect(summary.props.accessibilityLabel).toContain('VAT included £7.00');
    expect(summary.props.accessibilityLabel.indexOf('VAT included'))
      .toBeGreaterThan(summary.props.accessibilityLabel.indexOf('Delivery'));
    expect(summary.props.accessibilityLabel.indexOf('VAT included'))
      .toBeLessThan(summary.props.accessibilityLabel.indexOf('Buyer protection'));
  });
});

describe('CheckoutBreakdownSheet VAT disclosure', () => {
  it('renders after Delivery and before the discount/total rows', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <CheckoutBreakdownSheet
          visible
          onDismiss={() => {}}
          itemLabel="£100.00"
          protectionLabel="£5.00"
          deliveryRowLabel="Delivery"
          deliveryLabel="£3.49"
          vatIncludedLabel="£7.00"
          bundleSavingLabel="£10.00"
          bundleSavingPct={10}
          walletAppliedLabel="£10.00"
          useBalance
          totalLabel="£98.49"
        />,
      );
    });

    const texts = textsOf(tree);
    const delivery = texts.indexOf('Delivery');
    const vat = texts.indexOf('VAT included');
    const vatValue = texts.indexOf('£7.00');
    const saving = texts.indexOf('Bundle saving (10% off)');
    const savingValue = texts.indexOf('−£10.00');
    const wallet = texts.indexOf('Wallet balance applied');
    const total = texts.indexOf('Total');

    expect(delivery).toBeGreaterThanOrEqual(0);
    expect(vat).toBeGreaterThan(delivery);
    expect(vatValue).toBe(vat + 1);
    expect(saving).toBeGreaterThan(vatValue);
    expect(savingValue).toBe(saving + 1);
    expect(wallet).toBeGreaterThan(savingValue);
    expect(total).toBeGreaterThan(wallet);
    // The payable figure is untouched by the disclosure row.
    expect(texts).toContain('£98.49');
  });
});

describe('CheckoutBreakdownSheet returns disclosure', () => {
  // P1 audit: the breakdown sheet (opened from the footer's "full cost
  // breakdown and returns policy") printed a universal "Returns accepted
  // within 14 days…" to every buyer, contradicting the per-listing policy the
  // trust cluster now resolves. It must render the frozen server summary and
  // hide the row when no authoritative policy exists.
  const baseProps = {
    visible: true,
    onDismiss: () => {},
    itemLabel: '£100.00',
    protectionLabel: '£5.00',
    deliveryRowLabel: 'Delivery',
    deliveryLabel: '£3.49',
    useBalance: false,
    totalLabel: '£108.49',
  };

  function renderSheet(returnsDisclosure?: string | null) {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <CheckoutBreakdownSheet {...baseProps} returnsDisclosure={returnsDisclosure} />,
      );
    });
    return textsOf(tree);
  }

  it('renders the evidence-backed policy summary the order froze', () => {
    const summary = 'Seller accepts returns within 30 days of delivery. Return postage paid by buyer.';
    expect(renderSheet(summary)).toContain(summary);
  });

  it('states a seller refusal rather than a universal return promise', () => {
    const texts = renderSheet('This seller does not accept returns.');
    expect(texts).toContain('This seller does not accept returns.');
    expect(texts.some((t) => t.includes('Returns accepted within 14 days'))).toBe(false);
    expect(texts.some((t) => t.includes('Refunds issued to your original payment method'))).toBe(false);
  });

  it('hides the policy row when no authoritative disclosure exists', () => {
    for (const absent of [undefined, null, '']) {
      const texts = renderSheet(absent);
      expect(texts.some((t) => t.toLowerCase().includes('return'))).toBe(false);
    }
  });
});
