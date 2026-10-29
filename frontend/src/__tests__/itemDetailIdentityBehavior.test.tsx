const { openGuideURL } = vi.hoisted(() => ({ openGuideURL: vi.fn() }));
vi.mock('../hooks/useSafeOpenURL', () => ({ useSafeOpenURL: () => openGuideURL }));
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { DEFAULT_FX_RATES } from '../utils/currency';
import { buildItemDetailDerived, type ItemDetailDerivedInput } from '../hooks/itemDetail/itemDetailDerived';
import { CommerceIdentityBlock } from '../components/commerce/detail/CommerceIdentityBlock';
import { CommerceDetailIdentity } from '../components/commerce/detail/CommerceDetailIdentity';
import { CommerceTrustDossier } from '../components/commerce/detail/CommerceTrustDossier';
import { SizeGuideSheet } from '../components/product/SizeGuideSheet';
import { AccessibilityPreferencesProvider } from '../context/AccessibilityPreferencesContext';
import type { Listing } from '../services/listingsApi';

vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../components/AnimatedPressable', async () => {
  const React = await import('react');
  return { AnimatedPressable: (props: Record<string, unknown>) => React.createElement('AnimatedPressable', props) };
});

const listing: Listing = {
  id: 'identity-listing', sellerId: 'identity-seller', title: 'Mechanical watch', brand: 'Watchmaker', size: '42mm', condition: 'Very good',
  price: 3800, images: [], likes: 0, views: 0, category: 'Watches', description: '', status: 'active',
  seller: { id: 'identity-seller', username: 'seller', avatar: null },
};
function derive(item: Listing = listing, overrides: Partial<ItemDetailDerivedInput> = {}) {
  return buildItemDetailDerived({
    item, seller: null, listingEngagement: null, serverCommerce: null, currentUserId: 'buyer', isFav: false,
    isItemSavedAnywhere: () => false, recommendationSections: [], soldComps: null, priceHistory: [],
    insetsBottom: 0, colors: LIGHT_COLORS, formatFromFiat: (value) => `£${value.toFixed(2)}`,
    fxRates: DEFAULT_FX_RATES, displayMode: 'both', ...overrides,
  });
}

describe('truthful product identity', () => {
  it('keeps full product titles readable while media captions stay bounded', async () => {
    const title = 'A long collectible title with reference, edition and provenance details';
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<CommerceDetailIdentity title={title} primaryValue="£1,250" inset="none" />); });
    const heading = () => tree.root.findAllByProps({ accessibilityRole: 'header' }).find(node => typeof node.type === 'string')!;
    expect(heading().props.numberOfLines).toBeUndefined();
    await act(async () => tree.update(<CommerceDetailIdentity title={title} tone="media" />));
    expect(heading().props.numberOfLines).toBe(2);
    await act(async () => tree.unmount());
  });
  it('omits unproven scarcity when there are no engagement counters', () => {
    expect(derive().socialProofLine).toBeUndefined();
  });

  it('uses real engagement once and suppresses it on unavailable listings', () => {
    const item = { ...listing, views: 50, likes: 12 };
    expect(derive(item).socialProofLine).toBe('50 views · 12 people like this');
    expect(derive({ ...item, status: 'paused' }).socialProofLine).toBeUndefined();
    expect(derive({ ...listing, views: Infinity, likes: -2 }).socialProofLine).toBeUndefined();
  });

  it.each([null, 0, -1, NaN, Infinity])('does not display an invalid asking price: %s', (price) => {
    const result = derive({ ...listing, price });
    expect(result.formattedPrice).toBe('Price unavailable');
    expect(result.priceIzeText).toBeNull();
    expect(result.hasDiscount).toBe(false);
  });

  it('labels the rounded equivalent as an estimate and respects fiat-only preference', () => {
    expect(derive().priceIzeText).toMatch(/^≈ [\d,]+\.\d{2} 1ze$/);
    expect(derive(listing, { displayMode: 'fiat' }).priceIzeText).toBeNull();
    expect(derive({ ...listing, originalPrice: Infinity }).hasDiscount).toBe(false);
  });

  it('renders measured response time as a complete fact and keeps inferred speed hidden', async () => {
    const seller = { id: 'seller', username: 'seller', rating: 5, reviewCount: 1, responseTimeLabel: 'in 1h', avgResponseHours: 1 };
    const commerce = { itemPrice: 3800, currency: 'GBP' };
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<CommerceTrustDossier seller={seller} commerce={commerce} />); });
    expect(renderer.root.findAllByProps({ children: '5.0 · 1 review' }).length).toBeGreaterThan(0);
    expect(renderer.root.findAllByProps({ children: 'Usually responds in 1h' }).length).toBeGreaterThan(0);
    await act(async () => renderer.update(<CommerceTrustDossier seller={{ ...seller, avgResponseHours: null }} commerce={commerce} />));
    expect(renderer.root.findAllByProps({ children: 'Usually responds in 1h' })).toHaveLength(0);
    await act(async () => renderer.unmount());
  });

  it('does not guess a shoe sizing system or label the listing size as the buyer’s size', async () => {
    // The size guide renders through the shared sheet host now, so it is mounted
    // the way a screen mounts it: inside the preferences provider the host reads.
    const withSheet = (props: { category: string; brand?: string; currentSize: string }) => (
      <AccessibilityPreferencesProvider>
        <SizeGuideSheet visible onClose={vi.fn()} {...props} />
      </AccessibilityPreferencesProvider>
    );
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(withSheet({ category: 'Sneakers', currentSize: '10' })); });
    expect(renderer.root.findAllByProps({ children: '10 · Listed' })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ children: '10 · You' })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ children: 'Measure both feet from heel to longest toe. Use the longer measurement with the brand’s own size chart.' }).length).toBeGreaterThan(0);
    await act(async () => renderer.update(withSheet({ category: 'Sneakers', brand: 'Nike', currentSize: 'UK 10' })));
    expect(renderer.root.findAllByProps({ children: '10 · Listed' })).toHaveLength(0);
    const chartControl = renderer.root.findAll((node) => typeof node.type === 'string' && typeof node.props.onPress === 'function' && node.findAllByProps({ children: 'Men’s chart' }).length > 0).at(-1)!;
    await act(async () => chartControl.props.onPress());
    expect(renderer.root.findAllByProps({ children: '10 · Listed' }).length).toBeGreaterThan(0);
    const sourceControl = renderer.root.findAllByProps({ accessibilityRole: 'link' }).find(node => typeof node.type === 'string')!;
    await act(async () => sourceControl.props.onPress());
    expect(openGuideURL).toHaveBeenCalledWith('https://www.nike.com/size-fit/mens-footwear', 'Nike’s full men’s size chart');
    await act(async () => renderer.update(withSheet({ category: 'Sneakers', currentSize: 'US 10' })));
    expect(renderer.root.findAllByProps({ children: '10 · Listed' })).toHaveLength(0);
    await act(async () => renderer.unmount());
  });

  it('opens actual price details and exposes sizing only for categories with guide content', async () => {
    const priceDetails = vi.fn();
    const sizeGuide = vi.fn();
    const condition = vi.fn();
    const render = (item: Listing) => <CommerceIdentityBlock
      item={item} displayTitle={item.title!} formattedPrice="£3,800.00" formattedOriginal={null}
      hasDiscount={false} discountPercent={null} secondaryLine="£3,990.70 with Buyer Protection"
      priceIzeText={null} attributeLine={item.size!} socialProofLine={undefined} conditionMeta={null}
      isCompactScreen={false} onConditionPress={condition} onSizeGuidePress={sizeGuide} onPriceDetailsPress={priceDetails}
    />;
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(render(listing)); });
    expect(renderer.root.findAllByProps({ accessibilityLabel: 'View size guide' })).toHaveLength(0);
    const priceControl = renderer.root.find((node) => typeof node.type === 'string' && node.props.accessibilityLabel?.startsWith('Price breakdown,'));
    await act(async () => priceControl.props.onPress());
    expect(priceDetails).toHaveBeenCalledOnce();
    await act(async () => renderer.update(render({ ...listing, category: 'Sneakers', size: 'UK 9' })));
    const guideControl = renderer.root.find((node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'View size guide');
    await act(async () => guideControl.props.onPress());
    expect(sizeGuide).toHaveBeenCalledOnce();
    await act(async () => renderer.unmount());
  });
});
