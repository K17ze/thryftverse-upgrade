import React from 'react';
import { Pressable } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

const colors = vi.hoisted(() => ({ textPrimary: '#171717', textSecondary: '#555555', textMuted: '#777777', borderSubtle: '#dddddd' }));
// No local `vi.mock('react-native')` — the shared surface in
// src/__tests__/reactNativeTestSurface.ts is the only React Native the app is
// tested against. This subset omitted `Platform`, which the disclosure row's
// shared press control reaches for, so the file failed to load rather than
// testing anything.
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors }) }));
const translations = vi.hoisted((): Record<string, string> => ({
  'listing:sellerPolicies.title': 'Seller’s shop policies', 'listing:sellerPolicies.shipping': 'Shipping',
  'listing:sellerPolicies.returns': 'Returns', 'listing:sellerPolicies.additional': 'Additional',
  'listing:sellerPolicies.show': 'Show policies', 'listing:sellerPolicies.hide': 'Hide policies',
  'commerce:sellerPolicies.quoteSource': 'Shop policies saved with this quote',
  'commerce:sellerPolicies.orderSource': 'Shop policies saved with this order',
}));
vi.mock('../i18n/useAppTranslation', () => ({ useAppTranslation: (namespace: string) => ({
  t: (key: string) => translations[`${namespace}:${key}`] ?? key,
}) }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
import { CheckoutSellerPolicies, type CheckoutSellerPoliciesProps } from '../components/checkout/CheckoutSellerPolicies';

const snapshot = {
  storefrontId: 'internal-storefront-42', revision: 17, capturedAt: '2026-10-19T12:00:00Z',
  policies: { shipping: 'Ships in protective packaging.', returns: 'Ask the seller before a return.', additional: null },
};

function render(snapshotOverride: CheckoutSellerPoliciesProps['snapshot'], reviewing?: boolean) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(<CheckoutSellerPolicies snapshot={snapshotOverride} reviewing={reviewing} />); });
  return tree;
}

function allText(node: TestRenderer.ReactTestInstance | string): string[] {
  if (typeof node === 'string') return [node];
  return node.children.flatMap(child => typeof child === 'string' ? [child] : allText(child));
}

describe('CheckoutSellerPolicies', () => {
  it('renders no policy surface without a snapshot or with no meaningful policy text', () => {
    expect(render(undefined).toJSON()).toBeNull();
    expect(render(null).toJSON()).toBeNull();
    expect(render({ ...snapshot, policies: { shipping: ' ', returns: null, additional: '\n' } }).toJSON()).toBeNull();
  });

  it('uses the real disclosure and labels the saved quote source without inventing platform terms', () => {
    const tree = render(snapshot);
    const toggle = tree.root.findByType(Pressable);
    // Policies are evidence the buyer reads BEFORE commitment: expanded at rest,
    // with a real collapse control that does not remove the provenance text.
    expect(toggle.props.accessibilityState.expanded).toBe(true);
    expect(allText(tree.root)).toContain('Shop policies saved with this quote');
    const visible = allText(tree.root).join(' ');
    expect(visible).toContain('Ships in protective packaging.');
    expect(visible).toContain('Ask the seller before a return.');
    expect(visible).not.toMatch(/eligible|accepted|day return/i);
    expect(visible).not.toContain('internal-storefront-42');
    expect(visible).not.toContain('2026-10-19T12:00:00Z');
    act(() => tree.root.findByType(Pressable).props.onPress());
    expect(tree.root.findByType(Pressable).props.accessibilityState.expanded).toBe(false);
    act(() => tree.root.findByType(Pressable).props.onPress());
    expect(tree.root.findByType(Pressable).props.accessibilityState.expanded).toBe(true);
  });

  it('opens receipt policies and identifies the order snapshot source', () => {
    const tree = render(snapshot, false);
    expect(tree.root.findByType(Pressable).props.accessibilityState.expanded).toBe(true);
    expect(allText(tree.root)).toContain('Shop policies saved with this order');
    expect(allText(tree.root)).toContain('Ships in protective packaging.');
  });
});
