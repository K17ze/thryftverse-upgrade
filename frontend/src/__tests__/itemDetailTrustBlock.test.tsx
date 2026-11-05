import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { useNavigation } from '@react-navigation/native';
import { ItemDetailTrustBlock } from '../components/itemdetail/ItemDetailTrustBlock';
import { IconSize } from '../theme/iconTokens';
import { Control } from '../theme/designTokens';
import type { ListingCommerceContext, SellerTrustSummary } from '../platform/product/listingDetailContract';

// i18n initialises on import (expo-localization is mocked in setup.ts);
// the real 'listing' namespace resource drives the rendered copy.
import '../i18n/i18n';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      textPrimary: '#111111',
      textSecondary: '#666666',
      textMuted: '#999999',
      borderSubtle: '#E5E5E5',
    },
    isDark: false,
  }),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn() }),
}));

const PROTECTION: ListingCommerceContext['protectionPolicy'] = {
  available: true,
  label: 'Buyer Protection',
  summary:
    'Items covered by Thryftverse Buyer Protection. If your item doesn’t arrive or doesn’t match the description, you may be eligible for a refund.',
};

const commerceWith = (
  protectionPolicy: ListingCommerceContext['protectionPolicy'],
): ListingCommerceContext => ({ itemPrice: 25, currency: 'GBP', protectionPolicy });

const sellerWith = (patch: Partial<SellerTrustSummary>): SellerTrustSummary => ({
  id: 'seller_1',
  username: 'sellerone',
  ...patch,
});

function renderBlock(props: Partial<React.ComponentProps<typeof ItemDetailTrustBlock>> = {}) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <ItemDetailTrustBlock
        seller={null}
        commerce={null}
        {...props}
      />,
    );
  });
  return renderer;
}

function findRows(renderer: TestRenderer.ReactTestRenderer, key: string) {
  const id = `item-trust-row-${key}`;
  // RN-web forwards testID to the host element, so both the composite and
  // the host child carry it — keep only the outermost match.
  return renderer.root.findAll(
    (node) =>
      node.props.testID === id &&
      !(node.parent && node.parent.props?.testID === id),
  );
}

function flattenStyle(input: unknown): Record<string, unknown> {
  if (Array.isArray(input)) {
    return input.reduce(
      (acc, s) => ({ ...acc, ...flattenStyle(s) }),
      {} as Record<string, unknown>,
    );
  }
  return input && typeof input === 'object'
    ? (input as Record<string, unknown>)
    : {};
}

function allText(renderer: TestRenderer.ReactTestRenderer): string[] {
  return renderer.root
    .findAll((node) => String(node.type) === 'Text')
    .map((n) => n.props.children)
    .filter((c): c is string => typeof c === 'string');
}

describe('ItemDetailTrustBlock', () => {
  it('renders nothing when no trust fact exists', () => {
    const renderer = renderBlock({ canTransact: false });
    expect(allText(renderer)).toHaveLength(0);
    act(() => renderer.unmount());
  });

  it('renders the buyer-protection row verbatim from the server payload and opens the terms sheet', () => {
    const onShowPurchaseDetails = vi.fn();
    const renderer = renderBlock({
      commerce: commerceWith(PROTECTION),
      onShowPurchaseDetails,
    });
    const rows = findRows(renderer, 'buyerProtection');
    expect(rows).toHaveLength(1);
    const texts = allText(renderer);
    expect(texts).toContain('Buyer Protection');
    expect(texts).toContain(PROTECTION!.summary);
    const row = rows[0];
    expect(row.props.accessibilityRole).toBe('button');
    // A pressable row declares the row box (48pt), not the 44pt floor; the
    // glyph inside it stays quiet. The Pressable style prop is a state
    // callback — resolve it before flattening.
    const resolved =
      typeof row.props.style === 'function'
        ? row.props.style({ pressed: false })
        : row.props.style;
    const style = flattenStyle(resolved);
    expect(style.minHeight).toBe(Control.row);
    act(() => row.props.onPress());
    expect(onShowPurchaseDetails).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());
  });

  it('omits the buyer-protection row entirely when the policy is not available', () => {
    const renderer = renderBlock({
      commerce: commerceWith({ available: false, label: '', summary: '' }),
      canTransact: true,
    });
    expect(findRows(renderer, 'buyerProtection')).toHaveLength(0);
    act(() => renderer.unmount());
  });

  it('gates the secure-checkout line on real transactability', () => {
    const off = renderBlock({ canTransact: false });
    expect(findRows(off, 'secureCheckout')).toHaveLength(0);
    act(() => off.unmount());

    const on = renderBlock({ canTransact: true });
    expect(findRows(on, 'secureCheckout')).toHaveLength(1);
    expect(allText(on)).toContain('Secure checkout');
    // Fact row, not a fake link — no chevron affordance, no button role.
    const row = findRows(on, 'secureCheckout')[0];
    expect(row.props.accessibilityRole).not.toBe('button');
    act(() => on.unmount());
  });

  it('renders member-since only from a parseable backend timestamp', () => {
    const renderer = renderBlock({
      seller: sellerWith({ memberSince: '2021-10-04T00:00:00Z' }),
    });
    const row = findRows(renderer, 'memberSince');
    expect(row).toHaveLength(1);
    expect(allText(renderer)).toContain('Member since October 2021');
    act(() => renderer.unmount());

    const missing = renderBlock({ seller: sellerWith({}) });
    expect(findRows(missing, 'memberSince')).toHaveLength(0);
    act(() => missing.unmount());

    const invalid = renderBlock({ seller: sellerWith({ memberSince: 'not-a-date' }) });
    expect(findRows(invalid, 'memberSince')).toHaveLength(0);
    act(() => invalid.unmount());
  });

  it('renders the reviews link with the real count and opens the reviews surface', () => {
    // The row owns its destination: it pushes SellerReviews directly instead
    // of routing through the seller profile's Reviews tab.
    const nav = useNavigation() as unknown as { navigate: ReturnType<typeof vi.fn> };
    nav.navigate.mockClear();
    const renderer = renderBlock({
      seller: sellerWith({ reviewCount: 128 }),
    });
    const rows = findRows(renderer, 'reviews');
    expect(rows).toHaveLength(1);
    expect(allText(renderer)).toContain('See all reviews');
    expect(allText(renderer)).toContain('128');
    act(() => rows[0].props.onPress());
    expect(nav.navigate).toHaveBeenCalledWith('SellerReviews', {
      sellerId: 'seller_1',
      sellerName: 'sellerone',
    });
    expect(nav.navigate).not.toHaveBeenCalledWith('UserProfile', expect.anything());
    act(() => renderer.unmount());

    const none = renderBlock({
      seller: sellerWith({ reviewCount: 0 }),
    });
    expect(findRows(none, 'reviews')).toHaveLength(0);
    act(() => none.unmount());
  });

  it('keeps icon grammar: metadata-band outline glyphs, no chevron on static rows', () => {
    const renderer = renderBlock({
      seller: sellerWith({ memberSince: '2021-10-04T00:00:00Z', reviewCount: 3 }),
      commerce: commerceWith(PROTECTION),
      canTransact: true,
      onShowPurchaseDetails: vi.fn(),
      onViewSeller: vi.fn(),
    });
    const icons = renderer.root.findAll((node) => String(node.type) === 'Ionicons');
    const glyphNames = icons.map((i) => i.props.name);
    // Protection-program shield is the permitted context; the rest are
    // quiet outline glyphs. No novelty/banned metaphors.
    expect(glyphNames).toContain('shield-checkmark-outline');
    expect(glyphNames).toContain('lock-closed-outline');
    expect(glyphNames).toContain('calendar-outline');
    expect(glyphNames).toContain('star-outline');
    for (const name of glyphNames) {
      expect(name).not.toMatch(/sparkles|color-wand|rocket/);
    }
    for (const icon of icons) {
      expect(icon.props.size).toBeLessThanOrEqual(IconSize.sm);
      expect(icon.props.size).toBeGreaterThanOrEqual(IconSize.xs);
    }

    // The band is only a grammar if the mark belongs to the row it states. Four
    // correct glyphs in the wrong four places would satisfy the assertions above,
    // and a reader would be told the wrong thing about a fact they are reading.
    const glyphsOn = (key: string) =>
      findRows(renderer, key).flatMap((row) =>
        row.findAll((node) => String(node.type) === 'Ionicons').map((i) => i.props.name),
      );
    // A drillable row carries both: its mark, then the disclosure affordance that
    // opens the terms it points at. A static row carries the mark only.
    expect(glyphsOn('buyerProtection')).toEqual(['shield-checkmark-outline', 'chevron-forward']);
    expect(glyphsOn('secureCheckout')).toEqual(['lock-closed-outline']);
    expect(glyphsOn('memberSince')).toEqual(['calendar-outline']);
    expect(glyphsOn('reviews')).toEqual(['star-outline', 'chevron-forward']);

    // A row that goes nowhere gets no disclosure affordance: the chevron is a
    // promise about what pressing does, and these two rows have no onPress.
    expect(glyphsOn('secureCheckout')).not.toContain('chevron-forward');
    expect(glyphsOn('memberSince')).not.toContain('chevron-forward');

    // Every mark in this band is decorative. Each row states its fact as text, and
    // the pressable rows carry an accessibilityLabel, so a glyph announced inside
    // them is a private-use codepoint read out loud.
    for (const icon of icons) {
      let node: TestRenderer.ReactTestInstance | null = icon.parent;
      let hidden = false;
      while (node) {
        if (node.props.accessibilityElementsHidden === true || node.props.importantForAccessibility === 'no-hide-descendants') {
          hidden = true;
          break;
        }
        node = node.parent;
      }
      expect(hidden, `glyph ${icon.props.name} is not hidden from accessibility`).toBe(true);
    }
    act(() => renderer.unmount());
  });
});
