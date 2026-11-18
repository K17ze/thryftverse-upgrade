import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../../constants/colors';
import type { Listing } from '../../services/listingsApi';
import { ItemDetailItemDetails } from './ItemDetailItemDetails';
import { projectItemSpecifics } from './itemSpecifics';

vi.mock('react-native', () => ({
  View: 'View', Text: 'Text', Pressable: 'Pressable',
  Appearance: { getColorScheme: () => 'light' },
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  // itemSpecifics.ts resolves copy through the i18n runtime, which reads
  // Platform/I18nManager at init — the surface must publish both or the
  // module import throws before any assertion runs.
  Platform: { OS: 'ios', select: (o: { ios?: unknown; default?: unknown }) => o.ios ?? o.default },
  I18nManager: { isRTL: false, forceRTL: () => {} },
}));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: 'LinearGradient' }));
vi.mock('../../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../../theme/designTokens', () => ({
  // Every rung the component's styles read — the dot takes the named 6pt
  // midpoint (`xsSm`) rather than re-deriving it as `xs + 2`.
  Space: { xs: 4, xsSm: 6, sm: 8, md: 16, lg: 24 },
  Control: { iconCompact: 18, row: 44 },
  // The component's condition-evidence dot uses the circle shape token
  // (`Radius.full`) so its size and shape never drift apart. This mock predates
  // that and must expose the same surface, or the suite fails at import instead
  // of testing anything.
  Radius: { none: 0, xs: 2, sm: 4, md: 8, lg: 12, xl: 16, full: 999 },
  Stroke: { hairline: 1, standard: 2, emphasis: 3 },
  FontFamily: { regular: 'System', medium: 'System', semibold: 'System', bold: 'System' },
}));
vi.mock('../../theme/typography.v2', () => ({
  TypographyV2: {
    body: { size: 14, lineHeight: 20, fontFamily: 'System' },
    bodyStrong: { size: 14, lineHeight: 20, fontFamily: 'System' },
    // `bodyCopy` is the long-form copy role the condition-evidence definition
    // uses; the mock must publish every role the component reads or the suite
    // dies at import rather than asserting anything.
    bodyCopy: { size: 14, lineHeight: 22, fontFamily: 'System' },
    meta: { size: 12, lineHeight: 16, fontFamily: 'System' },
    sectionTitle: { size: 18, lineHeight: 24, fontFamily: 'System' },
  },
  MAX_FONT_SCALE: { content: 1.4, utility: 1.4 },
}));
vi.mock('../AnimatedPressable', () => ({ AnimatedPressable: 'AnimatedPressable' }));
vi.mock('../common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../commerce', () => ({ CategoryEvidence: 'CategoryEvidence' }));
vi.mock('../commerce/detail', () => ({ CommerceDetailSection: 'CommerceDetailSection' }));

const listing: Listing = {
  id: 'specifics-listing', title: 'Field jacket', brand: null, size: null, condition: null,
  price: 42, images: [], likes: 0, sellerId: 'seller', category: 'women',
  subcategory: 'women-shoes', description: null,
};

describe('item-specifics projection', () => {
  it('renders declared specifics with truthful boolean, numeric, and enum values', async () => {
    const item = {
      ...listing,
      attributes: { boxIncluded: false, boxCondition: 'worn', material: 'Leather', unknown: 'ignore' },
    };
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ItemDetailItemDetails item={item} conditionMeta={null} descriptionExpanded={false}
          setDescriptionExpanded={vi.fn()} onOpenViewer={vi.fn()} />,
      );
    });

    expect(renderer.root.findAllByProps({ children: 'Box included' })).toHaveLength(1);
    expect(renderer.root.findAllByProps({ children: 'No' })).toHaveLength(1);
    expect(renderer.root.findAllByProps({ children: 'Box condition' })).toHaveLength(1);
    expect(renderer.root.findAllByProps({ children: 'Worn' })).toHaveLength(1);
    expect(renderer.root.findAllByProps({ children: 'Leather' })).toHaveLength(1);
    expect(renderer.root.findAllByProps({ children: 'Ignore' })).toHaveLength(0);

    await act(async () => {
      renderer.update(
        <ItemDetailItemDetails
          item={{ ...listing, category: 'cars', subcategory: 'cars-luxury', attributes: { year: 2022, mileageKm: 0 } }}
          conditionMeta={null} descriptionExpanded={false}
          setDescriptionExpanded={vi.fn()} onOpenViewer={vi.fn()}
        />,
      );
    });
    expect(renderer.root.findAllByProps({ children: 'Mileage (km)' })).toHaveLength(1);
    expect(renderer.root.findAllByProps({ children: '0' })).toHaveLength(1);
    await act(async () => renderer.unmount());
  });

  it('keeps zero, omits missing, invalid, unknown, and already surfaced values', () => {
    expect(projectItemSpecifics('cars', 'cars-luxury', {
      year: 2020,
      mileageKm: 0,
      fuelType: 'electric',
      gearbox: 'manual',
      unknown: 'hidden',
    }, new Set(['year']))).toEqual([
      { key: 'mileageKm', label: 'Mileage (km)', value: '0' },
      { key: 'fuelType', label: 'Fuel type', value: 'Electric' },
      { key: 'gearbox', label: 'Gearbox', value: 'Manual' },
    ]);
    expect(projectItemSpecifics('electronics', 'elec-phones', {
      functionalCondition: 'broken', model: '', batteryHealthPct: Infinity,
    })).toEqual([]);
  });

  it('does not repeat a legacy evidence row for the same canonical attribute', () => {
    expect(projectItemSpecifics('women', 'women-clothing', {
      material: 'Cotton', colour: 'Navy', fit: 'relaxed',
    }, new Set(['material']))).toEqual([
      { key: 'colour', label: 'Colour', value: 'Navy' },
      { key: 'fit', label: 'Fit', value: 'Relaxed' },
    ]);
  });
});
