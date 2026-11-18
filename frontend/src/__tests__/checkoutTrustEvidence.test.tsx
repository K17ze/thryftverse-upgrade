/**
 * Checkout trust evidence — the claims under the selection block.
 *
 * The cluster used to print "Buyer protection included" and "Secure payment · encrypted"
 * to every buyer from literals. On this platform buyer protection is bought by the
 * platform-charge fee the order pays (backend/api/src/lib/orderPricing.ts → orders.
 * buyer_protection_fee_gbp, projected back out as `buyerProtectionFeeGbp` /
 * `platformChargeGbp` — backend/api/src/index.ts:34865-34869), and a 1ZE-wallet tender
 * presents no card at all (frontend/src/hooks/checkout/useCheckoutPaymentFlow.ts:587-604).
 * These tests lock the evidence rule for both rows, and lock that the copy comes from
 * i18n rather than an English literal.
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
    // checkoutViewModels → utils/checkoutFlow → i18n initialisation touches the platform
    // surface at import time; a non-web OS keeps the RTL branch off.
    Platform: { OS: 'ios' },
    I18nManager: { isRTL: false, allowRTL: () => {}, forceRTL: () => {}, swapLeftAndRightInRTL: () => {} },
    StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  };
});

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors, isDark: false }),
}));

// Records which copy keys the component asks for. The component must ask; a literal it
// prints itself never appears here, which is what the i18n assertions below read.
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string) => {
      requestedKeys.push(key);
      const shipped: Record<string, string> = {
        'checkout.buyerProtection': 'Buyer protection',
        'checkout.securePayment': 'Secure payment · card details encrypted',
      };
      return shipped[key] ?? key;
    },
    i18n: {},
  }),
}));

// The mock states which mark a row draws, so the glyph is asserted as part of the row.
vi.mock('../components/common/AppIcon', () => ({
  AppIcon: (props: { name?: string; concept?: string; variant?: string }) =>
    React.createElement('Text', null, `glyph:${props.name ?? props.concept ?? 'none'}:${props.variant ?? 'default'}`),
}));

import {
  resolveCheckoutProtectionTrust,
  isCheckoutCardBackedTender,
} from '../components/checkout/checkoutViewModels';
import { CheckoutTrustCluster } from '../components/checkout/CheckoutTrustCluster';

function textNodes(node: unknown): string[] {
  if (node == null || typeof node === 'boolean') return [];
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (Array.isArray(node)) return node.flatMap(textNodes);
  const children = (node as { children?: unknown }).children;
  return children == null ? [] : textNodes(children);
}

function renderCluster(props: React.ComponentProps<typeof CheckoutTrustCluster>): string[] | null {
  // Assertions about requested copy are scoped to one render.
  requestedKeys.length = 0;
  let tree: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    tree = TestRenderer.create(React.createElement(CheckoutTrustCluster, props));
  });
  const json = tree!.toJSON();
  if (json == null) return null;
  return textNodes(json);
}

describe('resolveCheckoutProtectionTrust', () => {
  it('says nothing when nothing evidences the claim', () => {
    expect(resolveCheckoutProtectionTrust({})).toBeNull();
    expect(resolveCheckoutProtectionTrust({ boundOrder: null })).toBeNull();
  });

  it('reads an order that pays for protection, under either name the projection emits', () => {
    expect(resolveCheckoutProtectionTrust({ boundOrder: { buyerProtectionFeeGbp: 3.2 } }))
      .toEqual({ source: 'order' });
    expect(resolveCheckoutProtectionTrust({ boundOrder: { platformChargeGbp: 3.2 } }))
      .toEqual({ source: 'order' });
  });

  it('reads the numeric-string shape the driver returns for a numeric column', () => {
    expect(resolveCheckoutProtectionTrust({ boundOrder: { buyerProtectionFeeGbp: '4.50' } }))
      .toEqual({ source: 'order' });
  });

  it('accepts matching aliases when the database returns numeric strings', () => {
    expect(resolveCheckoutProtectionTrust({
      boundOrder: { buyerProtectionFeeGbp: '4.50', platformChargeGbp: 4.5 },
    })).toEqual({ source: 'order' });
  });

  it('fails closed when both finite aliases disagree, including zero versus positive', () => {
    expect(resolveCheckoutProtectionTrust({
      boundOrder: { buyerProtectionFeeGbp: 3.2, platformChargeGbp: '5.70' },
    })).toBeNull();
    expect(resolveCheckoutProtectionTrust({
      boundOrder: { buyerProtectionFeeGbp: 0, platformChargeGbp: 3.2 },
    })).toBeNull();
    expect(resolveCheckoutProtectionTrust({
      boundOrder: { buyerProtectionFeeGbp: '4.50', platformChargeGbp: 0 },
    })).toBeNull();
  });

  it('fails closed when a present secondary alias is malformed', () => {
    expect(resolveCheckoutProtectionTrust({
      boundOrder: { buyerProtectionFeeGbp: 3.2, platformChargeGbp: 'unknown' },
    })).toBeNull();
    expect(resolveCheckoutProtectionTrust({
      boundOrder: { buyerProtectionFeeGbp: 3.2, platformChargeGbp: NaN },
    })).toBeNull();
    expect(resolveCheckoutProtectionTrust({
      boundOrder: { buyerProtectionFeeGbp: 3.2, platformChargeGbp: null },
    })).toEqual({ source: 'order' });
  });

  it('treats a stored zero as the answer, not as a gap to fill from the estimate', () => {
    // buyer_protection_fee_gbp = 0 is a state the backend produces deliberately; an order
    // carrying it is not protected by this checkout even though the client would happily
    // compute a positive charge for the same cart.
    expect(resolveCheckoutProtectionTrust({
      boundOrder: { buyerProtectionFeeGbp: 0 },
    })).toBeNull();
    expect(resolveCheckoutProtectionTrust({
      boundOrder: { platformChargeGbp: '0.00' },
    })).toBeNull();
  });

  it('does not claim protection from a client-side estimate before an order exists', () => {
    expect(resolveCheckoutProtectionTrust({ boundOrder: null })).toBeNull();
    expect(resolveCheckoutProtectionTrust({})).toBeNull();
  });

  it('does not invent a charge from unreadable values', () => {
    expect(resolveCheckoutProtectionTrust({ boundOrder: { buyerProtectionFeeGbp: 'free' } })).toBeNull();
    expect(resolveCheckoutProtectionTrust({ boundOrder: { buyerProtectionFeeGbp: '0x10' } })).toBeNull();
    expect(resolveCheckoutProtectionTrust({ boundOrder: { platformChargeGbp: '0b10' } })).toBeNull();
    expect(resolveCheckoutProtectionTrust({ boundOrder: { buyerProtectionFeeGbp: NaN } })).toBeNull();
    expect(resolveCheckoutProtectionTrust({
      boundOrder: { buyerProtectionFeeGbp: 'invalid', platformChargeGbp: 3.2 },
    })).toBeNull();
    expect(resolveCheckoutProtectionTrust({
      boundOrder: { buyerProtectionFeeGbp: null, platformChargeGbp: '3.20' },
    })).toEqual({ source: 'order' });
  });
});

describe('isCheckoutCardBackedTender', () => {
  it('is true only for payment methods whose settlement carries card credentials', () => {
    expect(isCheckoutCardBackedTender({ type: 'card', label: 'Visa •••• 1' })).toBe(true);
    expect(isCheckoutCardBackedTender({ type: 'apple_pay', label: 'Apple Pay' })).toBe(true);
    expect(isCheckoutCardBackedTender({ type: 'google_pay', label: 'Google Pay' })).toBe(true);
  });

  it('is false for a bank account and for no method selected', () => {
    expect(isCheckoutCardBackedTender({ type: 'bank_account', label: 'Current account' })).toBe(false);
    expect(isCheckoutCardBackedTender(null)).toBe(false);
    expect(isCheckoutCardBackedTender(undefined)).toBe(false);
  });

  it('is false when the buyer pays from the 1ZE wallet, card method present or not', () => {
    expect(isCheckoutCardBackedTender({ type: 'card', label: 'Visa •••• 1' }, { walletTender: true }))
      .toBe(false);
  });
});

describe('CheckoutTrustCluster', () => {
  it('renders nothing at all when no row has evidence', () => {
    expect(renderCluster({})).toBeNull();
    expect(renderCluster({ protection: null, returnsLabel: null, cardBackedTender: false })).toBeNull();
  });

  it('draws the protection row with the house protection mark and translated copy', () => {
    const shown = renderCluster({ protection: { source: 'order' } })!;
    expect(shown).toContain('Buyer protection');
    expect(shown).toContain('glyph:protection:filled');
    expect(requestedKeys).toContain('checkout.buyerProtection');
    // No payment row without a card-backed tender, and no returns row without a policy.
    expect(shown).not.toContain('glyph:lock:filled');
    expect(requestedKeys).not.toContain('checkout.securePayment');
  });

  it('states card encryption only when the selected tender carries card credentials', () => {
    const shown = renderCluster({ cardBackedTender: true })!;
    expect(shown).toContain('Secure payment · card details encrypted');
    expect(shown).toContain('glyph:lock:filled');
    expect(requestedKeys).toContain('checkout.securePayment');
    // The protection claim is still not printed without the fee that buys it.
    expect(shown).not.toContain('Buyer protection');
  });

  it('carries a real returns label beside real evidence, and nothing else', () => {
    const shown = renderCluster({
      protection: { source: 'order' },
      returnsLabel: '30-day returns · free return postage',
      cardBackedTender: false,
    })!;
    expect(shown).toContain('30-day returns · free return postage');
    expect(shown).toContain('Buyer protection');
    expect(shown).not.toContain('Secure payment · card details encrypted');
  });

  it('no longer prints the two literals this cluster used to assert unconditionally', () => {
    const shown = renderCluster({
      protection: { source: 'order' },
      returnsLabel: '14-day returns',
      cardBackedTender: true,
    })!;
    expect(shown).not.toContain('Buyer protection included');
    expect(shown).not.toContain('Secure payment · encrypted');
  });
});
