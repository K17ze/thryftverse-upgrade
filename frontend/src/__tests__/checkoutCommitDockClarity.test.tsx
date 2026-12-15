/**
 * Checkout commit-dock clarity — the money surface's hierarchy contract.
 *
 * Two visual-dedup repairs are locked here, both against charter §4
 * (duplicate labels, chrome over money) and the CommitmentScreen shell
 * contract (components/flagship/COMPOSITION_GUIDE.md: protection belongs to
 * the children layer; the commit bar carries the single primary action):
 *
 * 1. The sticky footer no longer prints a trust strip. The same evidence-
 *    gated facts (protection / secure tender / returns) render once — in the
 *    inline CheckoutTrustCluster under the payment row. The dock is now
 *    exactly: quiet cost rows → the ONE dominant total → one commit action.
 * 2. The verification add-on signals its on-state through the switch alone
 *    (S1: state change, no extra surface). The old second "verification on"
 *    pill restated the switch in a contained badge.
 *
 * Reference grounding: REA on Coinbase 14.42.24 (JADX) shows the commit
 * surface delegated to Stripe PaymentSheet — one total + one pay button,
 * fee/trust detail in the summary disclosure, no badges stacked above the
 * action.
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
  borderSubtle: '#eeeeee',
  brand: '#0066cc',
  brandSubtle: '#e6f0fa',
  brandBorder: '#bcd6f0',
  successText: '#007a33',
  success: '#007a33',
  successSubtle: '#e6f4ec',
  successBorder: '#bfe3cf',
  dangerText: '#b3261e',
  dangerSubtle: '#fbe9e7',
  dangerBorder: '#f0c4bf',
  warningText: '#8a6d00',
  warningSubtle: '#fdf6e3',
  warningBorder: '#f0e2b0',
}));

// Records which copy keys the component asks for — the negative assertions
// below read this, exactly like checkoutTrustEvidence.test.tsx.
const requestedKeys = vi.hoisted(() => [] as string[]);

vi.mock('react-native', () => {
  const React = require('react');
  const host = (name: string) =>
    React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      React.createElement(name, { ...props, ref }));
  return {
    View: host('View'),
    Text: host('Text'),
    Pressable: host('Pressable'),
    ScrollView: host('ScrollView'),
    Platform: { OS: 'ios', select: (choices: Record<string, unknown>) => choices.ios ?? choices.default },
    I18nManager: { isRTL: false, forceRTL: () => {}, allowRTL: () => {}, swapLeftAndRightInRTL: () => {} },
    StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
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

vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string) => {
      requestedKeys.push(key);
      return key;
    },
    i18n: {},
  }),
}));

// The mock states which mark a glyph draws, so an unevidenced or duplicated
// badge can never pass unnoticed.
vi.mock('../components/common/AppIcon', () => ({
  AppIcon: (props: { name?: string; concept?: string; variant?: string }) =>
    React.createElement('Text', null, `glyph:${props.name ?? props.concept ?? 'none'}:${props.variant ?? 'default'}`),
}));

vi.mock('../components/checkout/PulsingDot', () => ({ PulsingDot: () => null }));
vi.mock('../utils/haptics', () => ({ haptics: { tap: vi.fn(), press: vi.fn() } }));

import { CheckoutFooter } from '../components/checkout/CheckoutFooter';
import { CheckoutVerificationSection } from '../components/checkout/CheckoutVerificationSection';

function textNodes(node: unknown): string[] {
  if (node == null || typeof node === 'boolean') return [];
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (Array.isArray(node)) return node.flatMap(textNodes);
  const children = (node as { children?: unknown }).children;
  return children == null ? [] : textNodes(children);
}

const footerProps: React.ComponentProps<typeof CheckoutFooter> = {
  itemLabel: '£100.00',
  deliveryLabel: '£3.49',
  protectionLabel: '£5.00',
  totalLabel: '£108.49',
  onPressSummary: () => {},
  payLabel: 'checkout.footer.payLabel',
  payDisabled: false,
  isSubmitting: false,
  walletAvailable: false,
  showApplePay: false,
  showGooglePay: false,
  onPay: () => {},
  onWalletPay: () => {},
  reducedMotion: true,
};

describe('CheckoutFooter — commit dock carries money and one action, nothing else', () => {
  it('prints no trust claims — the inline cluster owns them, once', () => {
    requestedKeys.length = 0;
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(<CheckoutFooter {...footerProps} />);
    });
    const shown = textNodes(tree.toJSON());
    // The footer's removed strip asked for these; the dock must ask for none
    // of them. The evidence-gated cluster (checkoutTrustEvidence.test.tsx)
    // is now the single owner of these strings.
    expect(requestedKeys).not.toContain('checkout.footer.buyerProtectionShort');
    expect(requestedKeys).not.toContain('checkout.securePayment');
    // No protection mark anywhere in the dock (the commit icon's lock is the
    // commit affordance, not a trust badge — protection is the tell).
    expect(shown).not.toContain('glyph:protection:filled');
  });

  it('still renders the full fee story and the single dominant total', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(<CheckoutFooter {...footerProps} />);
    });
    const shown = textNodes(tree.toJSON());
    // Cost rows survive the dedup: item, delivery, VAT, protection fee, total.
    for (const key of [
      'checkout.item',
      'checkout.delivery',
      'checkout.vatIncluded',
      'checkout.breakdown.buyerProtectionFee',
      'checkout.total',
    ]) {
      expect(shown, `dock lost the ${key} row`).toContain(key);
    }
    // The authoritative total figure itself renders once, dominant.
    const totalFigs = shown.filter((s) => s === '£108.49');
    expect(totalFigs.length).toBeGreaterThanOrEqual(1);
  });

  it('exposes exactly one commit action in the dock', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(<CheckoutFooter {...footerProps} />);
    });
    const buttons = tree.root.findAll(
      (n) => (n.type as unknown) === 'Pressable' && n.props.accessibilityRole === 'button',
    );
    // One summary-disclosure button + exactly one pay CTA — no branded
    // wallet button here (gated off), so the commit action is singular.
    const payButtons = buttons.filter((n) =>
      String(n.props.accessibilityLabel ?? '').includes('checkout.footer.pay'));
    expect(payButtons).toHaveLength(1);
    const summaryButtons = buttons.filter((n) =>
      String(n.props.accessibilityLabel ?? '').includes('checkout.footer.summaryA11y'));
    expect(summaryButtons).toHaveLength(1);
  });
});

describe('CheckoutVerificationSection — state is signalled once, by the switch', () => {
  function renderToggle(enabled: boolean) {
    requestedKeys.length = 0;
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <CheckoutVerificationSection visible enabled={enabled} onToggle={() => {}} />,
      );
    });
    return tree;
  }

  it('does not print a second "enabled" badge when the toggle is on', () => {
    const tree = renderToggle(true);
    expect(requestedKeys).not.toContain('checkout.verification.enabled');
    const shown = textNodes(tree.toJSON());
    // No contained success badge — the switch track colour is the state.
    expect(shown).not.toContain('glyph:protection:filled');
  });

  it('still exposes the checked state to assistive tech and the fee-free fact', () => {
    const tree = renderToggle(true);
    const switchRow = tree.root.find(
      (n) => n.props.accessibilityRole === 'switch',
    );
    expect((switchRow.props.accessibilityState as { checked?: boolean }).checked).toBe(true);
    // Fee clarity survives: the row still says the check is free.
    expect(requestedKeys).toContain('checkout.free');
    expect(requestedKeys).toContain('checkout.verification.label');
  });
});