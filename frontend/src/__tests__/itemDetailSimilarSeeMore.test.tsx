/**
 * PDP "More like this" — the "See all" affordance gate.
 *
 * The grid is intentionally a bounded preview (>=3 items, capped at 6) because
 * the PDP is a single ScrollView; references pair such a preview with a deep
 * link into a full, filtered browse. This locks the two truthfulness rules that
 * decide whether the affordance may appear:
 *
 *   - it appears only when the caller supplied a navigation handler AND a real
 *     same-scope destination exists (the item's category, or its brand);
 *   - it never appears on the bounded preview's own guards (no handler, no
 *     scope, or a section too small to render at all).
 *
 * Translation and native media primitives are stubbed so the assertion targets
 * the affordance decision, not copy or image decoding.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, it, expect, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';

const t = (key: string) => key;
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t }) }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../components/ImageEmptyGraphic', () => ({ ImageEmptyGraphic: () => null }));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('AnimatedPressable', props),
}));

import { ItemDetailSimilarGrid } from '../components/itemdetail/ItemDetailSimilarGrid';
import type { Listing } from '../services/listingsApi';
import type { RecommendationItem, RecommendationSection, RecommendationSectionKey } from '../platform/product';

const listing = (id: string): RecommendationItem =>
  ({ id, title: `Item ${id}`, price: 1000, images: [], status: 'active' } as unknown as RecommendationItem);

const section = (key: RecommendationSectionKey, count: number): RecommendationSection => ({
  key,
  title: key === 'similar_style' ? 'Similar in style' : 'More from brand',
  personalised: false,
  items: Array.from({ length: count }, (_, i) => listing(`${key}-${i}`)),
});

const cta = (renderer: TestRenderer.ReactTestRenderer) =>
  renderer.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === 'detail.similar.seeMoreA11y');

type GridCase = Omit<Parameters<typeof ItemDetailSimilarGrid>[0], 'formatFromFiat' | 'onPressItem'>;
const render = (props: GridCase) => {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<ItemDetailSimilarGrid formatFromFiat={(v) => `£${v}`} onPressItem={() => {}} {...props} />);
  });
  return tree;
};

describe('ItemDetailSimilarGrid — "See all" affordance gate', () => {
  it('offers the deep link when a category scope exists and navigation is wired', () => {
    const tree = render({
      sections: [section('similar_style', 4)],
      itemBrand: 'Reformation',
      itemCategory: 'dresses',
      onSeeMore: () => {},
    });
    expect(cta(tree)).toHaveLength(1);
    act(() => tree.unmount());
  });

  it('offers the same affordance on a brand-only item (the same_brand scope)', () => {
    const tree = render({
      sections: [section('same_brand', 3)],
      itemBrand: 'Nike',
      itemCategory: null,
      onSeeMore: () => {},
    });
    expect(cta(tree)).toHaveLength(1);
    act(() => tree.unmount());
  });

  it('shows no affordance when the caller supplied no navigation handler', () => {
    const tree = render({
      sections: [section('similar_style', 4)],
      itemBrand: null,
      itemCategory: 'dresses',
    });
    expect(cta(tree)).toHaveLength(0);
    act(() => tree.unmount());
  });

  it('shows no affordance when there is no honest scope to browse', () => {
    const tree = render({
      sections: [section('similar_style', 4)],
      itemBrand: null,
      itemCategory: null,
      onSeeMore: () => {},
    });
    expect(cta(tree)).toHaveLength(0);
    act(() => tree.unmount());
  });

  it('renders nothing — and no affordance — below the 3-item preview threshold', () => {
    const tree = render({
      sections: [section('similar_style', 2)],
      itemBrand: 'Reformation',
      itemCategory: 'dresses',
      onSeeMore: () => {},
    });
    expect(cta(tree)).toHaveLength(0);
    // The bounded preview itself is suppressed, not just its deep link.
    expect(tree.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityRole === 'header'))
      .toHaveLength(0);
    act(() => tree.unmount());
  });
});
