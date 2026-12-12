/**
 * The postage caption on a listing card.
 *
 * The reference apps state who pays postage on the card itself: eBay's card
 * view model carries `isFreeShippingForBuyer` as a definite fact beside
 * `buyerEstimatedPriceState`, and its shipping row is described in the shipped
 * strings as "icon layout, full service name, 'who pays' label without dollar".
 * The distinction is the whole design: a promise the row vouches for is text,
 * an amount the row does not carry is a fetch — never a card claim.
 *
 * Our row query already projects `listings.shipping_payer` on feed, search,
 * browse, category and promoted listings alike. These tests guard the two halves
 * of the rule: the seller-covered promise is stated, and every other state
 * renders nothing at all rather than implying a charge.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import type { Listing } from '../domain';
import { toHomeDiscoveryItemVM } from '../presentation/homeDiscoveryViewModel';
import { englishCopy } from './helpers/englishCopy';
import '../i18n/i18n';

/* No mock of `../utils/measuredMediaRatio` here: this file asserts on the
   postage caption, and the measurement owner works unmocked in this harness.
   It used to be stubbed defensively, which meant the stub had to be kept in
   step with the owner's API for no test benefit. */
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn(), success: vi.fn(), selection: vi.fn(), patterns: { like: vi.fn() } }) }));
vi.mock('../hooks/useSignupWall', () => ({ useSignupWall: () => ({ requireAuth: () => true }) }));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (price: number) => `£${price}`, currencyCode: 'GBP' }),
}));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../store/useStore', () => ({ useStore: () => vi.fn(() => false) }));
vi.mock('../components/CachedImage', () => ({ CachedImage: (props: Record<string, unknown>) => React.createElement('CardImage', props) }));
vi.mock('../components/ImageEmptyGraphic', () => ({ ImageEmptyGraphic: () => React.createElement('MissingImage') }));
vi.mock('../components/AnimatedPressable', () => ({ AnimatedPressable: (props: Record<string, unknown>) => React.createElement('CardButton', props) }));
vi.mock('../components/AnimatedHeart', () => ({ AnimatedHeart: () => null }));
vi.mock('../components/product/SustainabilityBadge', () => ({ SustainabilityBadge: () => null }));
vi.mock('../components/StaggeredGridEntrance', () => ({ StaggeredItem: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));

import { ProductDiscoveryTile } from '../components/ProductCard';

const FREE_DELIVERY = englishCopy('listing', 'card.freeDelivery');

const listing = (overrides: Partial<Listing> = {}): Listing => ({
  id: 'listing-1', sellerId: 'seller-1', title: 'Wool jumper', brand: null, size: null,
  condition: 'Good', price: 30, images: ['cover.jpg'], likes: 0,
  category: 'clothing', description: 'Wool jumper', ...overrides,
});

function allText(tree: TestRenderer.ReactTestRenderer): string {
  const texts: string[] = [];
  for (const node of tree.root.findAll(() => true)) {
    for (const child of node.children) if (typeof child === 'string') texts.push(child);
  }
  return texts.join(' ');
}

function renderTile(item: Listing) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<ProductDiscoveryTile item={item} downscaleWidth={180} onPress={vi.fn()} />);
  });
  return tree;
}

describe('postage caption on a listing card', () => {
  it('states the seller-covered promise in the catalogue’s words, not a literal', () => {
    const tree = renderTile(listing({ shippingPayer: 'seller' }));
    expect(allText(tree)).toContain(FREE_DELIVERY);
  });

  it('names the promise to a screen reader in the same words a person sees', () => {
    const tree = renderTile(listing({ shippingPayer: 'seller' }));
    const tile = tree.root.findAll((node) => node.props.accessibilityRole === 'button')[0];
    expect(tile.props.accessibilityLabel).toContain(FREE_DELIVERY);
  });

  it.each([
    ['buyer-paid', 'buyer'],
    ['unstated', null],
    ['absent from the projection', undefined],
  ] as const)('renders no postage line for a %s row', (_label, shippingPayer) => {
    const tree = renderTile(listing({ shippingPayer }));
    // Not "no free delivery line" — no postage sentence at all. A card that
    // cannot vouch for an amount says nothing about one.
    expect(allText(tree)).not.toMatch(/delivery|shipping|postage/i);
  });

  it('says nothing about postage on an item that no longer has a promise', () => {
    const tree = renderTile(listing({ shippingPayer: 'seller', isSold: true }));
    expect(allText(tree)).not.toMatch(/delivery|postage/i);
  });

  it('keeps the delivery glyph the item page uses, so one fact has one icon', () => {
    const tree = renderTile(listing({ shippingPayer: 'seller' }));
    const glyph = tree.root.findAll((node) => node.props.name === 'box')[0];
    expect(glyph).toBeTruthy();
    // The reference's row carries no dollar figure; the caption states no
    // amount, no carrier and no date either.
    expect(allText(tree)).not.toMatch(/£\d+ free|free delivery ·/i);
  });
});

describe('the same promise on the Home wall', () => {
  const base = { currency: 'GBP' as const, isSaved: false };

  it('fills the card’s one context slot with the promise when nothing personal outranks it', () => {
    const item = toHomeDiscoveryItemVM(listing({ shippingPayer: 'seller' }), base);
    expect(item.context).toEqual({ kind: 'free_delivery', text: FREE_DELIVERY });
  });

  it.each([
    ['a price drop', { originalPrice: 45 }],
    ['a size match', { size: 'M' }],
  ] as const)('stays behind %s, which says why this item is in this feed', (_label, overrides) => {
    const item = toHomeDiscoveryItemVM(
      listing({ shippingPayer: 'seller', ...overrides }),
      { ...base, userSize: 'M' },
    );
    expect(item.context?.kind).not.toBe('free_delivery');
  });

  it('does not invent a promise for a buyer-paid or unstated row', () => {
    for (const shippingPayer of ['buyer', null, undefined] as const) {
      expect(toHomeDiscoveryItemVM(listing({ shippingPayer }), base).context).toBeUndefined();
    }
  });
});
