import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { useNavigation } from '@react-navigation/native';
import { ItemDetailTrustBlock } from '../components/itemdetail/ItemDetailTrustBlock';
import type { SellerTrustSummary } from '../platform/product/listingDetailContract';

// i18n initialises on import (expo-localization is mocked in setup.ts); the
// real 'listing' namespace resource drives the rendered row copy.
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

/**
 * Seller reviews surface contract.
 *
 * The gap this pins: reviews existed only as a tab on the seller profile, so
 * the item page's "See all reviews" row linked out to the profile instead of a
 * reviews surface of its own. The route and the item-page destination are both
 * cheap to break silently — a new route can be declared but never registered,
 * a registered route can have no inbound entry point (exploreReachabilityContract
 * catches that class), and the trust row can be rewired back to the profile
 * without any render failure. Reading the source, plus one rendered press,
 * keeps each half honest without a navigator in the test.
 */

const SRC = join(__dirname, '..');
const read = (file: string): string => readFileSync(join(SRC, file), 'utf8');

describe('SellerReviews route is registered and addressable', () => {
  const types = read('navigation/types.ts');
  const navigator = read('navigation/AppNavigator.tsx');
  const linking = read('navigation/linking.ts');

  it('declares the route with the seller identity params', () => {
    expect(types).toMatch(
      /SellerReviews: \{ sellerId: string; sellerName\?: string \};/,
    );
  });

  it('registers a headerless Stack.Screen that loads the new screen', () => {
    expect(navigator).toMatch(/<Stack\.Screen name="SellerReviews"/);
    expect(navigator).toContain("require('../screens/SellerReviewsScreen').default");
    // Headerless like its social/profile siblings: the screen renders its own
    // FlagshipHeader, so the native header must stay off (global push options).
    const start = navigator.indexOf('name="SellerReviews"');
    const end = navigator.indexOf('/>', start);
    expect(navigator.slice(start, end)).not.toContain('headerShown: true');
  });

  it('is in ROOT_STACK_ROUTES, so the dev invariant check compares it too', () => {
    expect(types).toContain("'SellerReviews',");
  });

  it('is deep-linkable under the seller reviews path', () => {
    expect(linking).toContain("SellerReviews: 'seller/:sellerId/reviews'");
  });
});

describe('SellerReviews screen reuses the profile review data path', () => {
  const screen = read('screens/SellerReviewsScreen.tsx');

  it('reads reviews through the existing infinite seller-reviews hook', () => {
    expect(screen).toContain('useSellerReviewsInfinite(sellerId)');
    // No second API client for the same endpoint.
    expect(screen).not.toContain('fetchSellerReviews');
    expect(screen).not.toContain('fetchJson');
  });

  it('composes the profile review summary and row components', () => {
    expect(screen).toContain('ReviewSummaryBlock');
    expect(screen).toContain('ProfileReviewRow');
  });

  it('renders skeleton, empty, retryable error and pagination states', () => {
    expect(screen).toContain('SkeletonLoader');
    expect(screen).toContain('<EmptyState');
    expect(screen).toContain('fetchNextPage');
    expect(screen).toContain('onEndReached');
  });
});

describe('the item page trust row opens reviews, not the profile', () => {
  const trust = read('components/itemdetail/ItemDetailTrustBlock.tsx');

  it('navigates to SellerReviews from the reviews row', () => {
    expect(trust).toMatch(/navigate\('SellerReviews'/);
  });

  it('presses through to the reviews screen with the seller identity', () => {
    const nav = useNavigation() as unknown as {
      navigate: ReturnType<typeof vi.fn>;
    };
    nav.navigate.mockClear();

    const seller: SellerTrustSummary = {
      id: 'seller_1',
      username: 'sellerone',
      reviewCount: 3,
    };

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <ItemDetailTrustBlock seller={seller} commerce={null} />,
      );
    });

    const id = 'item-trust-row-reviews';
    const rows = renderer.root.findAll(
      (node) =>
        node.props.testID === id &&
        !(node.parent && node.parent.props?.testID === id),
    );
    expect(rows).toHaveLength(1);

    act(() => rows[0].props.onPress());

    expect(nav.navigate).toHaveBeenCalledWith('SellerReviews', {
      sellerId: 'seller_1',
      sellerName: 'sellerone',
    });
    expect(nav.navigate).not.toHaveBeenCalledWith(
      'UserProfile',
      expect.anything(),
    );

    act(() => renderer.unmount());
  });
});
