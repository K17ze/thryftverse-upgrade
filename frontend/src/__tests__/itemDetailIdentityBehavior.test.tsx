const { openGuideURL } = vi.hoisted(() => ({ openGuideURL: vi.fn() }));
vi.mock('../hooks/useSafeOpenURL', () => ({ useSafeOpenURL: () => openGuideURL }));
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import type { SharedValue } from 'react-native-reanimated';
import { ItemDetailHeader } from '../components/itemdetail/ItemDetailHeader';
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
  it('keeps the same toolbar actions available after scrolling and exposes the save state', async () => {
    const onBack = vi.fn();
    const onShare = vi.fn();
    const onSave = vi.fn();
    const onSaveLongPress = vi.fn();
    const onOverflow = vi.fn();
    const scene = (offset: number, savePending = false, isSaved = false, isCurrent = true) => (
      <ItemDetailHeader
        chromeStyle={undefined} scrollY={{ value: offset } as SharedValue<number>}
        title='Mechanical watch' titleAfter={420} onBack={onBack} onShare={onShare}
        onSave={onSave} onSaveLongPress={onSaveLongPress} onOverflow={onOverflow}
        savePending={savePending} isSaved={isSaved} isCurrent={isCurrent}
      />
    );
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(scene(0)); });
    const controls = () => tree.root.findAll((node) =>
      typeof node.type === 'string' && node.props.accessibilityRole === 'button');
    const control = (label: string) => controls().find((node) => node.props.accessibilityLabel === label)!;
    expect(controls()).toHaveLength(4);
    await act(async () => { control('Save').props.onPress(); control('Save').props.onLongPress(); });
    expect(onSave).toHaveBeenCalledOnce();
    expect(onSaveLongPress).toHaveBeenCalledOnce();
    await act(async () => tree.update(scene(620, true)));
    expect(controls()).toHaveLength(4);
    expect(control('Updating Saved').props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    await act(async () => tree.update(scene(620, false, true)));
    expect(control('Saved').props.accessibilityState).toMatchObject({ selected: true, disabled: false });
    await act(async () => {
      control('Share listing').props.onPress();
      controls().find((node) => /more/i.test(node.props.accessibilityLabel))!.props.onPress();
      control('Back').props.onPress();
    });
    expect(onShare).toHaveBeenCalledOnce();
    expect(onOverflow).toHaveBeenCalledOnce();
    expect(onBack).toHaveBeenCalledOnce();
    await act(async () => tree.update(scene(620, false, true, false)));
    expect(control('Share listing').props.accessibilityState.disabled).toBe(true);
    expect(control('Saved').props.accessibilityState.disabled).toBe(true);
    expect(controls().some((node) => /more/i.test(node.props.accessibilityLabel))).toBe(false);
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

  it('gives the gallery a caption card only for long-form description copy (wave 92 item 2)', () => {
    // The gallery's editorial story page carries the seller's own copy, and
    // only when the body collapses it: above the long-form threshold the
    // card carries the trimmed description; at or below it — or absent,
    // blank, whitespace-only — the card fails closed and never renders.
    const long = 'a'.repeat(121);
    expect(derive({ ...listing, description: long }).captionCard).toEqual({ text: long });
    expect(derive({ ...listing, description: `  ${long}  ` }).captionCard).toEqual({ text: long });
    expect(derive({ ...listing, description: 'a'.repeat(120) }).captionCard).toBeNull();
    expect(derive({ ...listing, description: '' }).captionCard).toBeNull();
    expect(derive({ ...listing, description: null }).captionCard).toBeNull();
    expect(derive({ ...listing, description: '   \n  ' }).captionCard).toBeNull();
  });

  it('renders measured response time as a complete fact and keeps inferred speed hidden', async () => {
    const seller = { id: 'seller', username: 'seller', rating: 5, reviewCount: 1, responseTimeLabel: 'in 1h', avgResponseHours: 1 };
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<CommerceTrustDossier seller={seller} />); });
    // The dossier owns operational facts only — the reputation phrase is the
    // seller strip's fact and must not be repeated here.
    expect(renderer.root.findAllByProps({ children: '5.0 · 1 review' })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ children: 'Usually responds in 1h' }).length).toBeGreaterThan(0);
    await act(async () => renderer.update(<CommerceTrustDossier seller={{ ...seller, avgResponseHours: null }} />));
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

  it('opens the condition details and exposes sizing only for categories with guide content', async () => {
    const sizeGuide = vi.fn();
    const condition = vi.fn();
    const render = (item: Listing) => <CommerceIdentityBlock
      item={item} displayTitle={item.title!} formattedPrice="£3,800.00" formattedOriginal={null}
      hasDiscount={false} discountPercent={null}
      priceIzeText={null} attributeLine={item.size!} socialProofLine={undefined}
      isCompactScreen={false} onConditionPress={condition} onSizeGuidePress={sizeGuide}
    />;
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(render(listing)); });
    expect(renderer.root.findAllByProps({ accessibilityLabel: 'View size guide' })).toHaveLength(0);
    const conditionControl = renderer.root.find((node) =>
      typeof node.type === 'string' && node.props.accessibilityLabel?.startsWith('Condition: Very good'));
    await act(async () => conditionControl.props.onPress());
    expect(condition).toHaveBeenCalledOnce();
    await act(async () => renderer.update(render({ ...listing, category: 'Sneakers', size: 'UK 9' })));
    const guideControl = renderer.root.find((node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'View size guide');
    await act(async () => guideControl.props.onPress());
    expect(sizeGuide).toHaveBeenCalledOnce();
    await act(async () => renderer.unmount());
  });
});
