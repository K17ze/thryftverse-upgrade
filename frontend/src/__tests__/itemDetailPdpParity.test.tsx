import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

/**
 * Parity-v3 PDP gap closure — the ranked findings from RP-report.md that
 * were still live against the current code:
 *
 *  - Seller trust embedded in the primary detail payload must reach the
 *    trust summary (mapper passthrough + contract fields).
 *  - Structured shipping_options / resolved return_policy must reach
 *    ShippingReturnsInfo and render real values only.
 *  - Quantity must map from the detail emit into the view model.
 *  - Social proof must read the REAL engagement payload — including the
 *    collectionSaveCount segment — never fabricated counters.
 *  - Inline Q&A mounts the public composer (flat/maxItems/onViewAll) and
 *    the seller can never see a self-ask composer (backend 403s it).
 *  - The dead `railItems={[]}` seller rail is gone; remaining computed
 *    recommendation sections mount via RecommendationRail.
 *  - Recently-viewed rail mounts from the shared visit-history store.
 */

// ── Theme + hook mocks (deterministic palette) ──────────────────────────────

const mockColors = {
  background: '#ffffff',
  surface: '#f5f5f5',
  surfaceAlt: '#f0f0f0',
  textPrimary: '#111111',
  textSecondary: '#666666',
  textMuted: '#767676',
  textInverse: '#ffffff',
  scrimTextPrimary: '#ffffff',
  border: '#e0e0e0',
  borderSubtle: '#eeeeee',
  brand: '#0066cc',
  brandSubtle: '#e6f0ff',
  success: '#00aa44',
  successSubtle: '#e6f4ea',
  successText: '#0a7a33',
  dangerText: '#cc0000',
  overlay: 'rgba(0,0,0,0.5)',
};

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: mockColors, isDark: false }),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), medium: vi.fn(), heavy: vi.fn(), selection: vi.fn() }),
}));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    currencyCode: 'GBP',
    formatFromFiat: (v: number) => `£${v.toFixed(2)}`,
  }),
}));
// i18n initialises on import (expo-localization is mocked in setup.ts);
// the real 'listing' namespace resource drives the rendered copy.
import '../i18n/i18n';
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/AnimatedPressable', () => {
  const React = require('react');
  return {
    AnimatedPressable: React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      React.createElement('Pressable', { ref, ...props })),
  };
});
vi.mock('../components/HorizontalRail', () => {
  const React = require('react');
  return {
    HorizontalRail: (props: { children?: React.ReactNode }) =>
      React.createElement('View', null, props.children),
  };
});
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../components/flagship', () => ({
  SkeletonBlock: () => null,
}));

// ── ListingQA boundary mocks ────────────────────────────────────────────────

const fetchQuestionsMock = vi.fn();
const askQuestionMock = vi.fn();
vi.mock('../services/listingsApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/listingsApi')>();
  return {
    ...actual,
    fetchListingQuestions: (...args: unknown[]) => fetchQuestionsMock(...args),
    askListingQuestion: (...args: unknown[]) => askQuestionMock(...args),
    answerListingQuestion: vi.fn(),
  };
});
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: vi.fn(), goBack: vi.fn() }),
  useRoute: () => ({ params: {} }),
}));
vi.mock('../store/useStore', () => ({
  useStore: (selector: (s: unknown) => unknown) =>
    selector({ currentUser: { id: 'viewer-1', username: 'viewer' } }),
}));
vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: vi.fn() }),
}));
vi.mock('../hooks/useSignupWall', () => ({
  useSignupWall: () => ({ requireAuth: () => true }),
}));

// ── Imports under test (after mocks) ────────────────────────────────────────
import { mapBackendListingToListing } from '../services/listingMapper';
import type { BackendListingRow } from '../services/listingMapper';
import {
  buildSellerTrustSummary,
  buildDirectViewModel,
  buildEngagementSummary,
} from '../platform/product';
import { buildItemDetailDerived, type ItemDetailDerivedInput } from '../hooks/itemDetail/itemDetailDerived';
import { ShippingReturnsInfo } from '../components/commerce/detail/ShippingReturnsInfo';
import { ListingQA } from '../components/product/ListingQA';
import { ItemDetailRecentlyViewed } from '../components/itemdetail/ItemDetailRecentlyViewed';
import type { ListingCommerceContext } from '../platform/product/listingDetailContract';
import type { Listing } from '../services/listingsApi';
import type { RecentListingEntry } from '../hooks/useRecentlyViewed';
import { LIGHT_COLORS } from '../constants/colors';
import { DEFAULT_FX_RATES } from '../utils/currency';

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

// ── Fixtures ────────────────────────────────────────────────────────────────

const baseRow: BackendListingRow = {
  id: 'lst_1',
  sellerId: 'seller_1',
  title: 'Vintage denim jacket',
  priceGbp: 68,
  images: ['https://img.example/1.jpg'],
  status: 'active',
};

const listing: Listing = {
  id: 'lst_1',
  sellerId: 'seller_1',
  title: 'Vintage denim jacket',
  brand: null,
  size: null,
  condition: 'Very good',
  price: 68,
  images: [],
  likes: 0,
  views: 0,
  category: 'Outerwear',
  description: '',
  status: 'active',
  seller: { id: 'seller_1', username: 'seller', avatar: null },
};

function derive(item: Listing = listing, overrides: Partial<ItemDetailDerivedInput> = {}) {
  return buildItemDetailDerived({
    item,
    seller: null,
    listingEngagement: null,
    serverCommerce: null,
    currentUserId: 'buyer',
    isFav: false,
    isItemSavedAnywhere: () => false,
    recommendationSections: [],
    soldComps: null,
    priceHistory: [],
    insetsBottom: 0,
    colors: LIGHT_COLORS,
    formatFromFiat: (value: number) => `£${value.toFixed(2)}`,
    fxRates: DEFAULT_FX_RATES,
    displayMode: 'both',
    ...overrides,
  });
}

beforeEach(() => {
  fetchQuestionsMock.mockReset().mockResolvedValue([]);
  askQuestionMock.mockReset();
});

// ════════════════════════════════════════════════════════════════════════════
// 1. Primary-payload seller trust — mapper + contract passthrough
// ════════════════════════════════════════════════════════════════════════════

describe('seller trust in the primary detail payload', () => {
  it('maps the embedded trust aggregates onto the listing seller', () => {
    const out = mapBackendListingToListing({
      ...baseRow,
      seller: {
        id: 'seller_1',
        username: 'seller',
        avatar: null,
        rating: 4.8,
        reviewCount: 132,
        completedSales: 87,
        responseRate: 96,
        memberSince: '2024-03-11T00:00:00.000Z',
        location: 'London',
      },
    } as BackendListingRow);
    expect(out.seller?.completedSales).toBe(87);
    expect(out.seller?.responseRate).toBe(96);
    expect(out.seller?.memberSince).toBe('2024-03-11T00:00:00.000Z');
    expect(out.seller?.rating).toBe(4.8);
    expect(out.seller?.reviewCount).toBe(132);
  });

  it('keeps absent trust fields absent — never fabricated', () => {
    const out = mapBackendListingToListing({
      ...baseRow,
      seller: { id: 'seller_1', username: 'seller', avatar: null },
    } as BackendListingRow);
    expect(out.seller?.completedSales).toBeNull();
    expect(out.seller?.responseRate).toBeNull();
    expect(out.seller?.memberSince).toBeNull();
  });

  it('buildSellerTrustSummary surfaces the embedded aggregates', () => {
    const trust = buildSellerTrustSummary({
      id: 'seller_1',
      username: 'seller',
      avatar: null,
      completedSales: 87,
      responseRate: 96,
      memberSince: '2024-03-11T00:00:00.000Z',
    });
    expect(trust?.completedSales).toBe(87);
    expect(trust?.responseRate).toBe(96);
    expect(trust?.memberSince).toBe('2024-03-11T00:00:00.000Z');
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 2. Structured shipping + resolved returns reach the commerce context
// ════════════════════════════════════════════════════════════════════════════

describe('structured shipping/returns mapping', () => {
  const commercePayload = {
    itemPrice: 68,
    buyerProtectionFee: 0,
    estimatedTotal: 71.49,
    currency: 'GBP' as const,
    shippingMethod: 'standard',
    shippingPayer: 'buyer',
    protectionPolicy: null,
    authenticity: null,
    shippingOptions: {
      mode: 'flat' as const,
      options: [
        { key: 'standard', label: 'Standard delivery', priceGbp: 3.49, estimatedDays: '2-4' },
        { key: 'express', label: 'Express delivery', priceGbp: 6.99, estimatedDays: '1-2' },
      ],
      dispatchDays: 1,
      localPickup: true,
    },
    returnPolicy: {
      accepted: true,
      windowDays: 14,
      refundType: 'money_back_or_replacement' as const,
      returnShippingPayer: 'seller' as const,
      source: 'seller' as const,
    },
  };

  it('carries shippingOptions + return mechanics into the view model commerce', () => {
    const vm = buildDirectViewModel({
      listing,
      commerce: commercePayload,
      currentUserId: 'buyer',
    });
    expect(vm.family).toBe('direct');
    if (vm.family !== 'direct') return;
    expect(vm.commerce.shippingOptions?.mode).toBe('flat');
    expect(vm.commerce.shippingOptions?.options).toHaveLength(2);
    expect(vm.commerce.shippingOptions?.dispatchDays).toBe(1);
    expect(vm.commerce.shippingOptions?.localPickup).toBe(true);
    expect(vm.commerce.returnPolicy?.refundType).toBe('money_back_or_replacement');
    expect(vm.commerce.returnPolicy?.returnShippingPayer).toBe('seller');
  });

  it('maps quantityAvailable into the view model — null stays unknown', () => {
    const withStock = buildDirectViewModel({
      listing: { ...listing, quantityAvailable: 3 },
      currentUserId: 'buyer',
    });
    const noStock = buildDirectViewModel({
      listing: { ...listing, quantityAvailable: null },
      currentUserId: 'buyer',
    });
    const absent = buildDirectViewModel({ listing, currentUserId: 'buyer' });
    if (withStock.family !== 'direct' || noStock.family !== 'direct' || absent.family !== 'direct') {
      throw new Error('expected direct family');
    }
    expect(withStock.quantity).toBe(3);
    expect(noStock.quantity).toBeNull();
    expect(absent.quantity).toBeNull();
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 3. ShippingReturnsInfo renders the structured facts — truthfully
// ════════════════════════════════════════════════════════════════════════════

describe('ShippingReturnsInfo structured shipping', () => {
  const base: ListingCommerceContext = {
    itemPrice: 68,
    currency: 'GBP',
    shippingPayer: 'buyer',
    returnPolicy: { accepted: true, windowDays: 14 },
  };

  it('renders declared flat-rate price, per-service rows, dispatch and pickup', async () => {
    const renderer = renderTree(
      <ShippingReturnsInfo
        commerce={{
          ...base,
          shippingOptions: {
            mode: 'flat',
            options: [
              { key: 'standard', label: 'Standard delivery', priceGbp: 3.49, estimatedDays: '2-4' },
              { key: 'express', label: 'Express delivery', priceGbp: 6.99, estimatedDays: '1-2' },
            ],
            dispatchDays: 1,
            localPickup: true,
          },
          returnPolicy: {
            accepted: true,
            windowDays: 14,
            refundType: 'money_back_or_replacement',
            returnShippingPayer: 'seller',
          },
        }}
      />,
    );
    expect(hasText(renderer, 'Listed shipping from £3.49')).toBe(true);
    // Expand the disclosure.
    const header = renderer.root.findAll(
      (n) => n.props?.accessibilityLabel?.startsWith('Shipping and returns'),
    )[0];
    await act(async () => header.props.onPress());
    expect(renderer.root.findAllByProps({ label: 'Checkout postage', value: 'Calculated at checkout' })).toHaveLength(1);
    expect(renderer.root.findAllByProps({ label: 'Standard delivery', value: '£3.49', subLabel: '2-4 days' })).toHaveLength(1);
    expect(renderer.root.findAllByProps({ label: 'Express delivery', value: '£6.99', subLabel: '1-2 days' })).toHaveLength(1);
    expect(hasText(renderer, 'Within 1 business day')).toBe(true);
    expect(hasText(renderer, 'Seller lists local pickup')).toBe(true);
    expect(hasText(renderer, 'Money back or replacement')).toBe(true);
    expect(hasText(renderer, 'Seller pays')).toBe(true);
    act(() => renderer.unmount());
  });

  it('renders seller-covered checkout postage when the listing payer is the seller', async () => {
    const renderer = renderTree(
      <ShippingReturnsInfo
        commerce={{
          ...base,
          shippingPayer: 'seller',
          shippingOptions: { mode: 'free', options: [], localPickup: false },
        }}
      />,
    );
    expect(hasText(renderer, 'Free delivery — covered by seller')).toBe(true);
    const header = renderer.root.findAll(
      (n) => n.props?.accessibilityLabel?.startsWith('Shipping and returns'),
    )[0];
    await act(async () => header.props.onPress());
    expect(hasText(renderer, 'Covered by seller')).toBe(true);
    act(() => renderer.unmount());
  });

  it('keeps a free listing declaration and the buyer checkout quote separate in the terms sheet', () => {
    const renderer = renderTree(
      <ShippingReturnsInfo
        presentation="sheet"
        commerce={{
          ...base,
          shippingOptions: { mode: 'free', options: [], localPickup: true },
          returnPolicy: { accepted: false },
        }}
      />,
    );
    expect(renderer.root.findAllByProps({ label: 'Checkout postage', value: 'Calculated at checkout' })).toHaveLength(1);
    expect(hasText(renderer, 'Seller lists free shipping')).toBe(true);
    expect(hasText(renderer, 'Seller lists local pickup')).toBe(true);
    expect(hasText(renderer, 'Covered by seller')).toBe(false);
    expect(hasText(renderer, 'Seller does not accept returns')).toBe(true);
    act(() => renderer.unmount());
  });

  it('calculated mode never prints a fabricated price', async () => {
    const renderer = renderTree(
      <ShippingReturnsInfo
        commerce={{
          ...base,
          shippingOptions: {
            mode: 'calculated',
            options: [{ key: 'standard', label: 'Standard delivery', priceGbp: 0, estimatedDays: '3-5' }],
          },
        }}
      />,
    );
    expect(hasText(renderer, 'Shipping calculated at checkout')).toBe(true);
    const header = renderer.root.findAll(
      (n) => n.props?.accessibilityLabel?.startsWith('Shipping and returns'),
    )[0];
    await act(async () => header.props.onPress());
    expect(hasText(renderer, 'Calculated at checkout')).toBe(true);
    expect(hasText(renderer, '£0.00')).toBe(false);
    act(() => renderer.unmount());
  });

  it('labels legacy postage as a listing amount and keeps the checkout quote separate', async () => {
    const renderer = renderTree(
      <ShippingReturnsInfo
        commerce={{ ...base, shippingPrice: 3.49, shippingMethod: 'Royal Mail' }}
      />,
    );
    expect(hasText(renderer, 'Listed shipping £3.49 · Royal Mail')).toBe(true);
    const header = renderer.root.findAll((n) => n.props?.accessibilityLabel?.startsWith('Shipping and returns'))[0];
    await act(async () => header.props.onPress());
    expect(renderer.root.findAllByProps({ label: 'Checkout postage', value: 'Calculated at checkout' })).toHaveLength(1);
    act(() => renderer.unmount());
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 4. Social proof reads the real engagement payload only
// ════════════════════════════════════════════════════════════════════════════

describe('social proof from the real engagement payload', () => {
  it('adds the collectionSaveCount segment from listingEngagement', () => {
    const result = derive(listing, {
      listingEngagement: {
        listingId: 'lst_1',
        likes: 4,
        wishlistCount: 4,
        collectionSaveCount: 7,
        activeOfferCount: 2,
        questionCount: 3,
        answeredQuestionCount: 1,
        generatedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    // offers → views(0, skipped) → likes(0 on item) → collection saves…
    // item.likes is 0 here so only offers + saves can render (cap 3).
    expect(result.socialProofLine).toContain('2 offers active');
    expect(result.socialProofLine).toContain('7 collection saves');
  });

  it('suppresses every segment when engagement is absent', () => {
    expect(derive().socialProofLine).toBeUndefined();
    expect(
      derive(listing, {
        listingEngagement: {
          listingId: 'lst_1',
          likes: 0,
          wishlistCount: 0,
          collectionSaveCount: 0,
          activeOfferCount: 0,
          questionCount: 0,
          answeredQuestionCount: 0,
          generatedAt: '2026-01-01T00:00:00.000Z',
        },
      }).socialProofLine,
    ).toBeUndefined();
  });

  it('mapper folds engagement.likes/views onto the listing counters', () => {
    const out = mapBackendListingToListing({
      ...baseRow,
      engagement: {
        listingId: 'lst_1',
        likes: 12,
        wishlistCount: 12,
        collectionSaveCount: 3,
        activeOfferCount: 1,
        questionCount: 2,
        answeredQuestionCount: 1,
        generatedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    expect(out.likes).toBe(12);
    expect(out.views).toBe(0); // detail emit carries no views counter
    // Top-level counters still win when both spellings exist.
    const both = mapBackendListingToListing({
      ...baseRow,
      likes: 5,
      engagement: {
        listingId: 'lst_1',
        likes: 12,
        wishlistCount: 12,
        collectionSaveCount: 3,
        activeOfferCount: 1,
        questionCount: 2,
        answeredQuestionCount: 1,
        generatedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    expect(both.likes).toBe(5);
  });

  it('buildEngagementSummary keeps the full real payload visible', () => {
    const summary = buildEngagementSummary({
      ...listing,
      engagement: {
        listingId: 'lst_1',
        likes: 9,
        wishlistCount: 9,
        collectionSaveCount: 4,
        activeOfferCount: 2,
        questionCount: 5,
        answeredQuestionCount: 3,
        generatedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    expect(summary.collectionSaveCount).toBe(4);
    expect(summary.activeOfferCount).toBe(2);
    expect(summary.questionCount).toBe(5);
    expect(summary.answeredQuestionCount).toBe(3);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 5. Inline Q&A — flat preview, capped threads, seller composer gate
// ════════════════════════════════════════════════════════════════════════════

describe('ListingQA inline PDP embedding', () => {
  const questions = [
    { id: 'q1', listingId: 'l1', askerId: 'a1', askerName: 'bea', text: 'First question here?', createdAt: '2026-09-20T10:00:00.000Z', answer: null },
    { id: 'q2', listingId: 'l1', askerId: 'a2', askerName: 'cy', text: 'Second question here?', createdAt: '2026-09-19T10:00:00.000Z', answer: { text: 'It is.', responderName: 'seller', createdAt: '2026-09-19T12:00:00.000Z' } },
    { id: 'q3', listingId: 'l1', askerId: 'a3', askerName: 'di', text: 'Third question here?', createdAt: '2026-09-18T10:00:00.000Z', answer: null },
    { id: 'q4', listingId: 'l1', askerId: 'a4', askerName: 'ed', text: 'Fourth question here?', createdAt: '2026-09-17T10:00:00.000Z', answer: null },
  ];

  it('renders the flat capped preview with a view-all escape', async () => {
    fetchQuestionsMock.mockResolvedValue(questions);
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ListingQA
          listingId="l1"
          currentUserName="viewer"
          isSeller={false}
          flat
          maxItems={3}
          onViewAll={vi.fn()}
        />,
      );
    });
    await act(async () => { await Promise.resolve(); });
    // Newest three render; the fourth stays in the sheet archive.
    expect(hasText(renderer, 'First question here?')).toBe(true);
    expect(hasText(renderer, 'Third question here?')).toBe(true);
    expect(hasText(renderer, 'Fourth question here?')).toBe(false);
    // Total count badge still reports the real archive size.
    expect(hasText(renderer, 'View all 4 questions')).toBe(true);
    act(() => renderer.unmount());
  });

  it('hides the ask composer from the seller — the backend 403s self-questions', async () => {
    fetchQuestionsMock.mockResolvedValue(questions);
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ListingQA listingId="l1" currentUserName="seller" isSeller={true} />,
      );
    });
    await act(async () => { await Promise.resolve(); });
    const askInput = renderer.root.findAll(
      (n) => n.props?.accessibilityLabel === 'Ask a question',
    );
    expect(askInput.length).toBe(0);
    // Read access + seller answer affordance preserved.
    expect(hasText(renderer, 'First question here?')).toBe(true);
    expect(hasText(renderer, 'Be the first to ask')).toBe(false);
    act(() => renderer.unmount());
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 6. Dead seller rail removed; recently-viewed rail mounts real entries
// ════════════════════════════════════════════════════════════════════════════

describe('seller section + discovery rails', () => {
  it('ItemDetailSellerSection no longer carries the hardcoded empty rail', () => {
    const src = readFileSync(
      resolve(__dirname, '../components/itemdetail/ItemDetailSellerSection.tsx'),
      'utf-8',
    );
    expect(src).not.toContain('railItems');
    expect(src).not.toContain('HorizontalRail');
    expect(src).not.toContain('ProductCard');
    expect(src).not.toContain('moreFromSellerRail');
  });

  it('ItemDetailRecentlyViewed filters the current listing and self-omits', () => {
    const entries: RecentListingEntry[] = [
      { id: 'lst_1', sellerId: 's1', title: 'Current item', priceGbp: 68, imageUrl: null, createdAt: '2026-01-02T00:00:00.000Z' },
      { id: 'lst_2', sellerId: 's2', title: 'Earlier coat', priceGbp: 45, imageUrl: 'https://img.example/2.jpg', createdAt: '2026-01-01T00:00:00.000Z' },
    ];
    const onPress = vi.fn();
    // Only the current listing in history → nothing renders.
    let renderer = renderTree(
      <ItemDetailRecentlyViewed entries={[entries[0]]} currentListingId="lst_1" onPressItem={onPress} />,
    );
    expect(allText(renderer)).toHaveLength(0);
    act(() => renderer.unmount());
    // Real prior visits render as tiles.
    renderer = renderTree(
      <ItemDetailRecentlyViewed entries={entries} currentListingId="lst_1" onPressItem={onPress} />,
    );
    expect(hasText(renderer, 'Recently viewed')).toBe(true);
    expect(hasText(renderer, 'Earlier coat')).toBe(true);
    expect(hasText(renderer, 'Current item')).toBe(false);
    act(() => renderer.unmount());
  });
});
