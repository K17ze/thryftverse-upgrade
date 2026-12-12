import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { StyleSheet } from 'react-native';
import { describe, expect, it, vi } from 'vitest';

// Deterministic theme — only the tokens the touched components read.
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      background: '#ffffff',
      surface: '#f5f5f5',
      surfaceAlt: '#f0f0f0',
      textPrimary: '#111111',
      textSecondary: '#666666',
      textMuted: '#767676',
      border: '#e0e0e0',
      borderSubtle: '#eeeeee',
      brand: '#0066cc',
      successSubtle: '#e6f4ea',
      successText: '#0a7a33',
    },
  }),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), medium: vi.fn(), heavy: vi.fn() }),
}));
// Commerce detail primitives now press through AnimatedPressable, which
// reads the reduced-motion preference — pin it so the suite does not need
// an AccessibilityPreferencesProvider.
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ currencyCode: 'GBP', formatFromFiat: (value: number) => `£${value.toFixed(2)}` }),
}));
import '../i18n/i18n';
// The commerce/detail barrel transitively loads heavier modules (media
// rails, offer sheets) that are not exercisable in the node test
// environment. The components under test stay real.
vi.mock('../components/commerce/detail', async () => {
  const surface = await vi.importActual<typeof import('../components/commerce/detail/CommerceDetailTransactionSurface')>(
    '../components/commerce/detail/CommerceDetailTransactionSurface',
  );
  return { CommerceDetailTransactionSurface: surface.CommerceDetailTransactionSurface };
});
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
import { CommerceSpecRow, CommerceSpecTable } from '../components/commerce/detail/CommerceSpecTable';
import { ShippingReturnsInfo } from '../components/commerce/detail/ShippingReturnsInfo';
import { CommerceTrustDossier } from '../components/commerce/detail/CommerceTrustDossier';
import { AuctionDetailInfoSections } from '../components/auctiondetail/AuctionDetailInfoSections';
import { AuctionBidPanel } from '../components/auctiondetail/AuctionBidPanel';
import type { ListingCommerceContext } from '../platform/product/listingDetailContract';

function renderTree(el: React.ReactElement): TestRenderer.ReactTestRenderer {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    renderer = TestRenderer.create(el);
  });
  return renderer!;
}

function findTextInstances(node: TestRenderer.ReactTestInstance | string | null): string[] {
  if (typeof node === 'string') return [node];
  if (!node) return [];
  const instances: string[] = [];
  const children = node.children;
  if (Array.isArray(children)) {
    for (const child of children) {
      if (typeof child === 'string') instances.push(child);
      else instances.push(...findTextInstances(child as TestRenderer.ReactTestInstance));
    }
  }
  return instances;
}

const allText = (renderer: TestRenderer.ReactTestRenderer) => findTextInstances(renderer.root);
const hasText = (renderer: TestRenderer.ReactTestRenderer, needle: string) =>
  allText(renderer).some((t) => t.includes(needle));

// Spec rows render as host Views carrying label/value Text children —
// react-test-renderer keeps function components in the tree, so
// findAllByType(CommerceSpecRow) resolves the rows directly.
const specRows = (renderer: TestRenderer.ReactTestRenderer) =>
  renderer.root.findAllByType(CommerceSpecRow);

describe('eBay item-specifics grammar — CommerceSpecTable', () => {
  it('renders one label/value row per fact with hairlines between rows', () => {
    const renderer = renderTree(
      <CommerceSpecTable
        items={[
          { key: 'brand', label: 'Brand', value: 'Nike' },
          { key: 'size', label: 'Size', value: 'UK 9' },
          { key: 'colour', label: 'Colour', value: 'Black' },
        ]}
      />,
    );
    const rows = specRows(renderer);
    expect(rows).toHaveLength(3);
    // First row carries no separator; every following row is hairline-
    // separated (eBay vi_pages_labels_values_table + divider rows).
    expect(rows[0].props.separated).toBe(false);
    expect(rows[1].props.separated).toBe(true);
    expect(rows[2].props.separated).toBe(true);
    expect(hasText(renderer, 'Brand')).toBe(true);
    expect(hasText(renderer, 'UK 9')).toBe(true);
    act(() => renderer.unmount());
  });

  it('gives the label column the wider ~65% track and the value ~35%', () => {
    const renderer = renderTree(
      <CommerceSpecTable items={[{ key: 'k', label: 'Country/Region of Manufacture', value: 'China' }]} />,
    );
    const row = specRows(renderer)[0];
    const texts = row.findAllByType('Text' as never);
    const labelStyle = StyleSheet.flatten(texts[0].props.style);
    const valueStyle = StyleSheet.flatten(texts[1].props.style);
    // eBay layout_constraintWidth_percent 0.65 / 0.35 → flex 13 / 7.
    expect(labelStyle.flex).toBe(13);
    expect(valueStyle.flex).toBe(7);
    expect(valueStyle.textAlign).toBe('right');
    act(() => renderer.unmount());
  });

  it('renders nothing when there are no facts — absence is never a fabricated row', () => {
    const renderer = renderTree(<CommerceSpecTable items={[]} />);
    expect(specRows(renderer)).toHaveLength(0);
    expect(allText(renderer)).toHaveLength(0);
    act(() => renderer.unmount());
  });
});

describe('shipping & returns at-a-glance — eBay icon-led fact rows', () => {
  const commerce: ListingCommerceContext = {
    itemPrice: 45,
    currency: 'GBP',
    shippingPayer: 'buyer',
    shippingPrice: 3.49,
    shippingMethod: 'Royal Mail',
    returnPolicy: { accepted: true, windowDays: 30 },
  };

  it('exposes delivery and returns as separate facts before expansion', () => {
    const renderer = renderTree(<ShippingReturnsInfo commerce={commerce} />);
    // eBay reads "£3.49 Royal Mail" and "30-day returns" as two icon-led
    // rows — visible before the buyer expands the disclosure.
    expect(hasText(renderer, 'Listed shipping £3.49 · Royal Mail')).toBe(true);
    expect(hasText(renderer, '30-day returns')).toBe(true);
    act(() => renderer.unmount());
  });

  it('keeps an unknown policy explicitly unknown rather than fabricating', () => {
    const renderer = renderTree(
      <ShippingReturnsInfo
        commerce={{ itemPrice: 45, currency: 'GBP', shippingPayer: null, returnPolicy: null }}
      />,
    );
    expect(hasText(renderer, 'Shipping calculated at checkout')).toBe(true);
    expect(hasText(renderer, 'Return policy confirmed at checkout')).toBe(true);
    act(() => renderer.unmount());
  });
});

describe('seller dossier — measured seller facts', () => {
  const baseSeller = { id: 's1', username: 'seller' };

  it('shows measured feedback, handling and response', () => {
    const renderer = renderTree(
      <CommerceTrustDossier
        seller={{
          ...baseSeller, rating: 4.8, reviewCount: 21, dispatchTimeLabel: 'Ships in 2 days',
          avgResponseHours: 2, responseTimeLabel: 'in 2h',
        }}
      />,
    );
    // Reputation is owned by the seller strip above the purchase terms —
    // the dossier must not repeat the same rating phrase a second time.
    expect(hasText(renderer, '4.8 · 21 reviews')).toBe(false);
    expect(hasText(renderer, 'Ships in 2 days')).toBe(true);
    expect(hasText(renderer, 'Usually responds in 2h')).toBe(true);
    act(() => renderer.unmount());
  });

  it('omits the dossier when there are no measured seller facts', () => {
    const renderer = renderTree(<CommerceTrustDossier seller={baseSeller} />);
    expect(renderer.toJSON()).toBeNull();
    act(() => renderer.unmount());
  });
});

describe('auction detail — eBay demand and protection grammar', () => {
  const basePanel = {
    status: 'live' as const,
    priceLabel: 'Current bid' as const,
    priceText: '£120.00',
    primaryState: null,
    reserveStatus: 'none' as const,
    subordinateStateText: null,
    viewerState: 'not_participating' as const,
    minimumNextBidText: null,
  };

  it('pairs watcher demand with the bid count like eBay "8 bids · 23 watchers"', () => {
    const renderer = renderTree(
      <AuctionBidPanel {...basePanel} bidCount={5} watcherCount={23} />,
    );
    expect(hasText(renderer, '5 bids · 23 watching')).toBe(true);
    act(() => renderer.unmount());
  });

  it('omits the watcher suffix when nobody is watching', () => {
    const renderer = renderTree(
      <AuctionBidPanel {...basePanel} bidCount={5} watcherCount={0} />,
    );
    expect(hasText(renderer, '5 bids')).toBe(true);
    expect(hasText(renderer, 'watching')).toBe(false);
    act(() => renderer.unmount());
  });

  /* A scheduled lot accepts pre-bids and no bids, so its line counts and names a different set of
   * commitments. The row used to build this itself — `${n} ${n === 1 ? 'pre-bid' : 'pre-bids'}` —
   * English plural grammar on the line that states how many people have committed.
   * The tally now names the book on its own: the frame's heading is no longer rendered as an
   * eyebrow above it — "Pre-bids" over "2 pre-bids" restated the tally instead of adding signal. */
  it('names a scheduled lot by the commitments it actually accepts', () => {
    const renderer = renderTree(
      <AuctionBidPanel {...basePanel} status="upcoming" bidCount={0} preBidCount={2} />,
    );
    expect(hasText(renderer, '2 pre-bids')).toBe(true);
    expect(hasText(renderer, 'Pre-bids')).toBe(false);
    expect(hasText(renderer, 'Live bids')).toBe(false);
    expect(hasText(renderer, '0 bids')).toBe(false);
    act(() => renderer.unmount());

    // The singular is the frame's job now, not a ternary's. This is the exact case the hand-built
    // grammar got right and every other language got wrong.
    const single = renderTree(
      <AuctionBidPanel {...basePanel} status="upcoming" bidCount={0} preBidCount={1} />,
    );
    expect(hasText(single, '1 pre-bid')).toBe(true);
    expect(hasText(single, '1 pre-bids')).toBe(false);
    act(() => single.unmount());
  });

  /* A zero in a row whose whole subject is commitments that have not happened yet is a claim the row
   * makes about itself, so it is stated in words rather than as a number that reads as a broken cell. */
  it('says a scheduled lot has no pre-bids rather than counting zero of them', () => {
    const renderer = renderTree(
      <AuctionBidPanel {...basePanel} status="upcoming" bidCount={0} preBidCount={0} />,
    );
    expect(hasText(renderer, 'No pre-bids yet')).toBe(true);
    expect(hasText(renderer, '0 pre-bids')).toBe(false);
    expect(hasText(renderer, 'No bids yet')).toBe(false);
    act(() => renderer.unmount());
  });

  /* Bidding over and a sale still in flight is not the same as a lot that simply ran out: the panel
   * still renders, and it counts the same book a live lot counts, under a heading that makes no claim
   * about the clock still running. */
  it('a lot with its sale in flight counts the same book under a heading that does not claim it is open', () => {
    const renderer = renderTree(
      <AuctionBidPanel {...basePanel} status="awaiting_payment" bidCount={7} />,
    );
    expect(hasText(renderer, 'Bid activity')).toBe(true);
    expect(hasText(renderer, '7 bids')).toBe(true);
    expect(hasText(renderer, 'Live bids')).toBe(false);
    expect(hasText(renderer, 'Pre-bids')).toBe(false);
    act(() => renderer.unmount());
  });

  it('states the escrow mechanism only when the contract flags protection', () => {
    const base = { id: 'a1', description: null, category: null, brand: null, conditionLabel: 'Good', bidCount: 0, currentBidGbp: 0 };
    const props = {
      bidActivity: [] as never[],
      serverNow: null,
      onViewAllBids: vi.fn(),
      onShowRules: vi.fn(),
    };
    const protectedRenderer = renderTree(
      <AuctionDetailInfoSections auction={{ ...base, buyerProtection: true }} {...props} />,
    );
    expect(hasText(protectedRenderer, 'Payment held in escrow until the order completes')).toBe(true);
    act(() => protectedRenderer.unmount());

    const plainRenderer = renderTree(
      <AuctionDetailInfoSections auction={{ ...base, buyerProtection: false }} {...props} />,
    );
    expect(hasText(plainRenderer, 'escrow')).toBe(false);
    act(() => plainRenderer.unmount());
  });

  it('rides the condition fact on the shared spec-row grammar', () => {
    const renderer = renderTree(
      <AuctionDetailInfoSections
        auction={{ id: 'a1', description: null, category: 'Electronics', brand: 'Apple', conditionLabel: 'Good', bidCount: 0, currentBidGbp: 0, buyerProtection: false }}
        bidActivity={[]}
        serverNow={null}
        onViewAllBids={vi.fn()}
        onShowRules={vi.fn()}
      />,
    );
    const condition = specRows(renderer).find((row) => row.props.label === 'Condition');
    expect(condition?.props.value).toBe('Good');
    // Evidence rows exist above it — the hairline ties it into the table.
    expect(condition?.props.separated).toBe(true);
    act(() => renderer.unmount());
  });
});
