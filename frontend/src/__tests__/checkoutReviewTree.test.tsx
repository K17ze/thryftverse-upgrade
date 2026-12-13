/**
 * Checkout review-section server-driven tree (campaign D2 v1) — the client
 * half of the mechanism, pinned the way the checkout suites pin copy:
 *
 *  1. Golden parity — with the tree on, the review section renders
 *     IDENTICAL content to today's client render. The tree fixture below is
 *     built from the same facts as the section props (the same shape
 *     backend/api/src/lib/checkoutReviewTree.ts emits from POST
 *     /shipping/quote), so the assertion is about the render path, not the
 *     data: server-composed slots must not drift one character from the
 *     flag-off path.
 *  2. Registry path — the tree's facts actually render through the registry
 *     (a divergent tree title appears; the client fallback does not), and a
 *     null tree sellerUsername falls back to the client's seller record.
 *  3. Unknown componentId — skipped, not crashed, warned (console.warn),
 *     with the rest of the tree still rendering.
 *  4. Incomplete tree context — a tree without a formatter fails closed to
 *     today's render rather than rendering an unformatted figure.
 *  5. Order-frozen postage precedence (D2 review R1/R3) — the shared pure
 *     helper (resolveReviewDeliveryPresentation) pins both branches, and
 *     the section-level tree renders state the same covered fact the
 *     flag-off screen states: a bound order's frozen 'seller_covered' model
 *     beats the live quote's payer (the re-flagged-listing-after-order-
 *     creation scenario), a tree without the frozen fact degrades to the
 *     quote alone, and a live-quote-only checkout states the quote's own
 *     price and ETA.
 *  6. Empty tree (R4) — the route emits an honest empty tree under the
 *     flag; the section renders today's path against it (no slot matches).
 *
 * The trust cluster (returns / protection / card rows) is deliberately NOT
 * tree-composed: its evidence is order-vs-quote precedence the quote route
 * does not project, so it renders from client-resolved props in both paths.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi, afterEach } from 'vitest';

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

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors, isDark: false }),
}));

// Shipped copy for the keys the section touches, with {{param}}
// interpolation — the same contract the components ask i18n for. Unknown
// keys return the key itself (the harness fallback), which keeps a11y-only
// keys harmless: they never become text nodes.
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => {
      const shipped: Record<string, string> = {
        'checkout.itemSummary.fromSeller': 'from {{seller}}',
        'checkout.estimated': 'Estimated',
        'checkout.tracking': 'Tracking',
        'checkout.buyerProtection': 'Buyer protection',
        'checkout.securePayment': 'Secure payment · card details encrypted',
        'orders:list.quantity': 'Quantity: {{count}}',
      };
      let out = shipped[key] ?? key;
      for (const [name, value] of Object.entries(params ?? {})) {
        out = out.replaceAll(`{{${name}}}`, String(value));
      }
      return out;
    },
    i18n: {},
  }),
}));

vi.mock('../components/common/AppIcon', () => ({
  AppIcon: () => null,
}));

// The item card's media slot — mocked out so this test renders the review
// section's content contract, not the image pipeline.
vi.mock('../components/CachedImage', () => ({
  CachedImage: () => null,
}));

import { CheckoutSelectionSection } from '../components/checkout/CheckoutSelectionSection';
import { groupCheckoutReviewNodes } from '../components/checkout/checkoutReviewRegistry';
import { resolveReviewDeliveryPresentation, toPostageOptionFromQuote } from '../utils/checkoutFlow';
import type { ShippingQuoteItem } from '../services/commerceApi';
import type {
  CheckoutReviewDeliveryProps,
  CheckoutReviewTree,
} from '../../../packages/contracts/checkoutReview';

// The quote the section props AND the tree are both composed from — the
// parity fixture's single source of facts.
const quote: ShippingQuoteItem = {
  quoteId: 'quote-parity-1',
  quoteHash: 'hash-parity-1',
  expiresAt: null,
  carrierId: 'carrier-rm48',
  label: 'Royal Mail Tracked 48',
  priceFromGbp: 3.75,
  buyerPostageGbp: 3.75,
  shippingPayer: 'buyer',
  etaMinDays: 2,
  etaMaxDays: 4,
  tracking: true,
  live: true,
  source: 'live',
  metadata: {},
};

const postageOption = toPostageOptionFromQuote(quote);

// Today's client-composed section props — exactly what CheckoutScreen builds
// from this quote (formatting folded in: £X.XX via the test formatter).
const sectionProps: React.ComponentProps<typeof CheckoutSelectionSection> = {
  title: 'Vintage Barbour Bedale',
  imageUrl: 'https://media.example/item/bedale.jpg',
  seller: { id: 'seller-1', username: 'ava_h', avatar: null, rating: null, reviewCount: null },
  priceLabel: '£45.00',
  quantity: 2,
  onPressSeller: () => {},
  onPressMessage: () => {},
  addressRow: {
    label: 'Delivery address',
    title: 'Ava Harper',
    subtitle: '22 Wardrobe Lane\nManchester · M1 2AB\nUnited Kingdom',
    actionLabel: 'Change',
    icon: 'location-outline',
    isFilled: true,
  },
  deliveryRow: {
    label: 'Delivery',
    title: postageOption.label,
    subtitle: `${postageOption.etaLabel}${postageOption.liveQuote ? '' : ' (Estimated)'}${postageOption.tracking ? ' · Tracking' : ''}`,
    actionLabel: '£3.75',
    icon: 'box',
    isFilled: true,
  },
  paymentRow: {
    label: 'Payment method',
    title: 'Visa •••• 4242',
    actionLabel: 'Change',
    icon: 'card-outline',
    isFilled: true,
  },
  returnsLabel: '30-day returns · free return postage',
  protection: { source: 'order' },
  cardBackedTender: true,
};

// The tree the backend emits from the same facts (backend/api/src/lib/
// checkoutReviewTree.ts — node order mirrors the section's stacking).
const reviewTree: CheckoutReviewTree = {
  version: 1,
  nodes: [
    {
      componentId: 'checkout_review_item_summary',
      categoryKey: 'summary',
      props: { title: 'Vintage Barbour Bedale', sellerUsername: 'ava_h' },
    },
    {
      componentId: 'checkout_review_delivery',
      categoryKey: 'delivery',
      props: {
        carrierLabel: 'Royal Mail Tracked 48',
        etaMinDays: 2,
        etaMaxDays: 4,
        buyerPostageGbp: 3.75,
        shippingPayer: 'buyer',
        tracking: true,
        live: true,
      },
    },
  ],
};

const formatPrice = (gbp: number) => `£${gbp.toFixed(2)}`;

function textNodes(node: unknown): string[] {
  if (node == null || typeof node === 'boolean') return [];
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (Array.isArray(node)) return node.flatMap(textNodes);
  const children = (node as { children?: unknown }).children;
  return children == null ? [] : textNodes(children);
}

function renderSection(props: React.ComponentProps<typeof CheckoutSelectionSection>): string[] | null {
  let tree: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    tree = TestRenderer.create(React.createElement(CheckoutSelectionSection, props));
  });
  const json = tree!.toJSON();
  if (json == null) return null;
  return textNodes(json);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('checkout review tree — golden parity', () => {
  it('renders identical content with the tree on as with today’s client render', () => {
    const today = renderSection(sectionProps);
    const serverComposed = renderSection({ ...sectionProps, reviewTree, reviewFormatPrice: formatPrice });
    expect(serverComposed).toEqual(today);
    // The parity fixture is not vacuous: the section really renders content.
    expect(today).toContain('Vintage Barbour Bedale');
    expect(today).toContain('Royal Mail Tracked 48');
    expect(today).toContain('2-4 working days · Tracking');
    expect(today).toContain('£3.75');
    expect(today).toContain('from ava_h');
    expect(today).toContain('Quantity: 2');
    expect(today).toContain('Buyer protection');
    expect(today).toContain('30-day returns · free return postage');
  });

  it('renders the tree’s facts through the registry, not the client fallback', () => {
    // A tree whose title and seller differ from the section props proves the
    // registry path rendered — the fallback would have printed the client's.
    const divergentTree: CheckoutReviewTree = {
      version: 1,
      nodes: [
        {
          componentId: 'checkout_review_item_summary',
          categoryKey: 'summary',
          props: { title: 'Server-composed title', sellerUsername: 'server_seller' },
        },
        {
          componentId: 'checkout_review_delivery',
          categoryKey: 'delivery',
          props: {
            carrierLabel: 'Evri Tracked 24',
            etaMinDays: 1,
            etaMaxDays: 1,
            buyerPostageGbp: 4.99,
            shippingPayer: 'seller',
            tracking: true,
            live: false,
          },
        },
      ],
    };
    const shown = renderSection({ ...sectionProps, reviewTree: divergentTree, reviewFormatPrice: formatPrice })!;
    expect(shown).toContain('Server-composed title');
    expect(shown).not.toContain('Vintage Barbour Bedale');
    expect(shown).toContain('from server_seller');
    expect(shown).toContain('Evri Tracked 24');
    // Seller-covered postage states the covered fact, never a price.
    expect(shown).toContain('Free delivery — covered by seller');
    expect(shown).not.toContain('£4.99');
    // A non-live quote carries the estimated marker (inside the subtitle).
    expect(shown.some((text) => text.includes('(Estimated)'))).toBe(true);
  });

  it('falls back to the client’s seller record when the tree carries no username', () => {
    const treeWithoutSeller: CheckoutReviewTree = {
      version: 1,
      nodes: [
        {
          componentId: 'checkout_review_item_summary',
          categoryKey: 'summary',
          props: { title: 'Vintage Barbour Bedale', sellerUsername: null },
        },
      ],
    };
    const shown = renderSection({ ...sectionProps, reviewTree: treeWithoutSeller, reviewFormatPrice: formatPrice })!;
    expect(shown).toContain('from ava_h');
  });
});

describe('checkout review tree — fail-closed unknown componentId', () => {
  it('skips an unknown componentId, warns, and still renders the rest', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const treeWithUnknown: CheckoutReviewTree = {
      version: 1,
      nodes: [
        ...reviewTree.nodes,
        {
          // A future backend shipping an id this client does not know.
          componentId: 'checkout_review_mystery_grid',
          categoryKey: 'trust',
          props: { title: 'SHOULD NEVER RENDER' },
        } as unknown as CheckoutReviewTree['nodes'][number],
      ],
    };
    const shown = renderSection({ ...sectionProps, reviewTree: treeWithUnknown, reviewFormatPrice: formatPrice })!;
    // No crash, the unknown node contributes nothing…
    expect(shown).not.toContain('SHOULD NEVER RENDER');
    // …the known nodes still render…
    expect(shown).toContain('Vintage Barbour Bedale');
    expect(shown).toContain('Royal Mail Tracked 48');
    // …and the skip was logged, naming the id.
    expect(warn).toHaveBeenCalledWith(
      '[checkout-review] unknown review componentId skipped:',
      'checkout_review_mystery_grid',
    );
  });

  it('grouping leaves unknown ids out of the slots entirely', () => {
    const slots = groupCheckoutReviewNodes({
      version: 1,
      nodes: [
        {
          componentId: 'checkout_review_ghost',
          categoryKey: 'summary',
          props: {},
        } as unknown as CheckoutReviewTree['nodes'][number],
        ...reviewTree.nodes,
      ],
    });
    expect(Object.keys(slots).sort()).toEqual(['delivery', 'itemSummary']);
    expect(slots.itemSummary?.props.title).toBe('Vintage Barbour Bedale');
  });
});

describe('checkout review tree — flag-off and incomplete context', () => {
  it('renders today’s path untouched when no tree is present', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const shown = renderSection(sectionProps)!;
    expect(shown).toContain('Vintage Barbour Bedale');
    expect(warn).not.toHaveBeenCalled();
  });

  it('fails closed to today’s render when the tree lacks a formatter', () => {
    // An unformatted money figure is worse than no tree: the slot falls back.
    const shown = renderSection({ ...sectionProps, reviewTree })!;
    expect(shown).toContain('£3.75');
    expect(shown).toContain('Vintage Barbour Bedale');
  });

  it('renders today’s path against the honest empty tree the route may emit (R4)', () => {
    // R4 decision: with the flag ON the route always attaches the field —
    // an empty tree when no recommended quote exists to evidence a node.
    // The client treats it exactly like no tree: no slot matches, today's
    // render runs — identical behaviour to the field being absent.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const shown = renderSection({
      ...sectionProps,
      reviewTree: { version: 1, nodes: [] },
      reviewFormatPrice: formatPrice,
    })!;
    expect(shown).toContain('Vintage Barbour Bedale');
    expect(shown).toContain('£3.75');
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('resolveReviewDeliveryPresentation — the ONE postage precedence (R1/R3)', () => {
  // The helper both render paths consume: the flag-off screen's
  // postageDisplayLabel and the tree delivery node's actionLabel. These
  // unit tests pin its branches; the section-level tests below pin that
  // the tree path actually renders the pinned outcome.

  it('bound-order covered → the covered fact wins, never a price', () => {
    // The bound order froze 'seller_covered'; the row states the covered
    // fact whatever the live quote now says.
    expect(
      resolveReviewDeliveryPresentation({ sellerCovered: false }, { postageModel: 'seller_covered' }),
    ).toEqual({ covered: true, coveredSource: 'order' });
  });

  it('live-quote-only checkout → the quote decides; no bound order, no override', () => {
    // Buyer-paid quote: the row states the quote's price.
    expect(resolveReviewDeliveryPresentation({ sellerCovered: false }, null))
      .toEqual({ covered: false, coveredSource: null });
    expect(resolveReviewDeliveryPresentation({ sellerCovered: false }, undefined))
      .toEqual({ covered: false, coveredSource: null });
    // Seller-covered quote with no bound order: covered via the quote.
    expect(resolveReviewDeliveryPresentation({ sellerCovered: true }, null))
      .toEqual({ covered: true, coveredSource: 'quote' });
  });

  it('listing re-flagged after order creation → the order-frozen fact wins', () => {
    // The seller re-flagged the listing to buyer-paid AFTER the order was
    // created; the frozen order still says the seller covers. Today's
    // screen states covered — the tree path must state the same.
    expect(
      resolveReviewDeliveryPresentation({ sellerCovered: false }, { postageModel: 'seller_covered' }),
    ).toEqual({ covered: true, coveredSource: 'order' });
    // The converse is today's formula, pinned so the helper cannot
    // "fix" it: a non-covered frozen model does not veto a covered quote.
    expect(
      resolveReviewDeliveryPresentation({ sellerCovered: true }, { postageModel: 'per_item' }),
    ).toEqual({ covered: true, coveredSource: 'quote' });
  });

  it('an unknown or missing postage model defers to the quote', () => {
    // Only 'seller_covered' establishes coverage — a combined model or a
    // null column is not one, and the quote's classification stands.
    expect(resolveReviewDeliveryPresentation({ sellerCovered: false }, { postageModel: 'combined_payer' }))
      .toEqual({ covered: false, coveredSource: null });
    expect(resolveReviewDeliveryPresentation({ sellerCovered: false }, { postageModel: null }))
      .toEqual({ covered: false, coveredSource: null });
    expect(resolveReviewDeliveryPresentation({ sellerCovered: null }, { postageModel: 'seller_covered' }))
      .toEqual({ covered: true, coveredSource: 'order' });
  });
});

describe('checkout review tree — order-frozen postage precedence on the wire (R1)', () => {
  const deliveryNode = (
    props: Partial<CheckoutReviewDeliveryProps> & { carrierLabel: string },
  ): CheckoutReviewTree => ({
    version: 1,
    nodes: [
      {
        componentId: 'checkout_review_delivery',
        categoryKey: 'delivery',
        props: {
          etaMinDays: 2,
          etaMaxDays: 4,
          buyerPostageGbp: 3.75,
          shippingPayer: 'buyer',
          tracking: true,
          live: true,
          ...props,
        },
      },
    ],
  });

  it('states the covered fact when the tree carries a seller_covered bound order, never the price', () => {
    // The divergence the review caught: a live buyer-paid quote beside a
    // bound order frozen seller-covered. The flag-off screen says covered;
    // the tree path must say the same — never a price the order does not bill.
    const shown = renderSection({
      ...sectionProps,
      reviewTree: deliveryNode({
        carrierLabel: 'Royal Mail Tracked 48',
        buyerPostageGbp: 4.99,
        shippingPayer: 'buyer',
        boundOrderPostageModel: 'seller_covered',
      }),
      reviewFormatPrice: formatPrice,
    })!;
    expect(shown).toContain('Free delivery — covered by seller');
    expect(shown).not.toContain('£4.99');
  });

  it('a covered quote still decides when the frozen model is not seller_covered', () => {
    // Today's formula: the quote's payer classification stands unless the
    // frozen order says otherwise — pinned so the tree path cannot drift.
    const shown = renderSection({
      ...sectionProps,
      reviewTree: deliveryNode({
        carrierLabel: 'Evri Tracked 24',
        buyerPostageGbp: 0,
        shippingPayer: 'seller',
        boundOrderPostageModel: 'per_item',
      }),
      reviewFormatPrice: formatPrice,
    })!;
    expect(shown).toContain('Free delivery — covered by seller');
    expect(shown).not.toContain('£0.00');
  });

  it('a tree without the frozen fact degrades to the quote alone', () => {
    // Trees emitted before boundOrderPostageModel existed (and
    // listing-bound checkouts) carry no bound order: the quote's payer
    // decides, exactly as the flag-off formula does with no boundOrder.
    const shown = renderSection({
      ...sectionProps,
      reviewTree: deliveryNode({ carrierLabel: 'Royal Mail Tracked 48' }),
      reviewFormatPrice: formatPrice,
    })!;
    expect(shown).toContain('£3.75');
  });

  it('a live-quote-only checkout states the quote’s own price and ETA', () => {
    // The quote branch end to end: price AND ETA come from the tree's
    // quote facts — a range the section props do not carry, proving the
    // row renders the quote's numbers rather than the client's.
    const shown = renderSection({
      ...sectionProps,
      reviewTree: deliveryNode({
        carrierLabel: 'Royal Mail Tracked 48',
        etaMinDays: 5,
        etaMaxDays: 7,
        buyerPostageGbp: 4.1,
        shippingPayer: 'buyer',
      }),
      reviewFormatPrice: formatPrice,
    })!;
    expect(shown).toContain('5-7 working days · Tracking');
    expect(shown.some((text) => text.includes('2-4 working days'))).toBe(false);
    expect(shown).toContain('£4.10');
  });
});
