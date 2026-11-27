import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { Pressable, StyleSheet } from 'react-native';
const colors = vi.hoisted(() => ({ textPrimary: '#171717', textSecondary: '#555555', textMuted: '#777777', borderSubtle: '#dddddd' }));

// No local `vi.mock('react-native')`: this file needs `Platform` (the shared
// press control reaches for it) and the shared surface in
// src/__tests__/reactNativeTestSurface.ts is the one React Native the app is
// tested against. A private subset here is a second RN that disagrees with the
// first, and it failed the moment a component used an API the subset omitted.
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors }) }));
vi.mock('../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => ({
  'sellerPolicies.title': 'Seller’s shop policies', 'sellerPolicies.shipping': 'Shipping',
  'sellerPolicies.returns': 'Returns', 'sellerPolicies.additional': 'Additional',
  'sellerPolicies.show': 'Show policies', 'sellerPolicies.hide': 'Hide policies',
}[key] ?? key) }) }));
import { SellerPolicyDisclosure } from '../components/commerce/detail/SellerPolicyDisclosure';

function render(policies: { shipping: string | null; returns: string | null; additional: string | null } | null | undefined,
  initiallyExpanded = false) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(<SellerPolicyDisclosure policies={policies} initiallyExpanded={initiallyExpanded} />); });
  return tree;
}

function allText(node: TestRenderer.ReactTestInstance | string): string[] {
  if (typeof node === 'string') return [node];
  return node.children.flatMap(child => typeof child === 'string' ? [child] : allText(child));
}

describe('SellerPolicyDisclosure', () => {
  it('omits missing or whitespace-only policy text', () => {
    expect(render(null).toJSON()).toBeNull();
    expect(render({ shipping: '  ', returns: null, additional: '\n\t' }).toJSON()).toBeNull();
  });

  it('previews the first supplied policy and expands only the supplied full text', () => {
    const tree = render({ shipping: null, returns: 'Seller-authored returns terms', additional: 'Other shop terms' });
    const button = () => tree.root.findByType(Pressable);
    expect(button().props.accessibilityState.expanded).toBe(false);
    expect(allText(tree.root).join(' ')).toContain('Returns: Seller-authored returns terms');
    expect(allText(tree.root).join(' ')).not.toContain('Other shop terms');

    act(() => button().props.onPress());
    expect(button().props.accessibilityState.expanded).toBe(true);
    expect(allText(tree.root).join(' ')).toContain('Seller-authored returns terms');
    expect(allText(tree.root).join(' ')).toContain('Other shop terms');
    expect(allText(tree.root).join(' ')).not.toMatch(/returns accepted|day returns|no returns/i);
    expect(tree.root.findAll(node => node.props.numberOfLines === 2)).toHaveLength(0);

    act(() => button().props.onPress());
    expect(button().props.accessibilityState.expanded).toBe(false);
  });

  it('shows a two-line preview when collapsed and respects initiallyExpanded', () => {
    const policies = { shipping: 'Long seller-authored shipping details', returns: null, additional: null };
    const collapsed = render(policies);
    expect(collapsed.root.findByProps({ numberOfLines: 2 }).props.children)
      .toBe('Shipping: Long seller-authored shipping details');
    // The row is an AnimatedPressable now, so the touch target reaches the
    // press control as a composed style array, not a function-style prop.
    // Flattened is what the control actually renders — the 44pt minimum is the
    // contract being asserted here, not the shape of the prop.
    const pressStyle = StyleSheet.flatten(
      collapsed.root.findByType(Pressable).props.style,
    ) as { minHeight?: number };
    expect(pressStyle.minHeight).toBeGreaterThanOrEqual(44);

    const expanded = render(policies, true);
    expect(expanded.root.findByType(Pressable).props.accessibilityState.expanded).toBe(true);
    expect(expanded.root.findAll(node => node.props.numberOfLines === 2)).toHaveLength(0);
  });
});
