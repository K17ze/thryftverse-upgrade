/**
 * The refinement panel's measured chrome, rendered rather than only declared.
 *
 * com.ebay.mobile 6.277.0.3 names three things this filter family had been
 * drawing by eye, each decoded with aapt2 from that package's resource table
 * and refinement-panel layouts:
 *   - the size facet carries an inline search under its header, like brand;
 *   - the primary Apply CTA is capped at 360dp wide
 *     (`search_result_refine_panel_fragment_xp.xml`);
 *   - the header's trailing Reset action occupies a fixed 114dp slot
 *     (`search_result_filter_*_evolved.xml`).
 *
 * A style assertion alone would pass for a constant nobody applied, so each
 * test below renders the chrome and reads the style the device would receive.
 * The numbers themselves live in `FilterChrome` with their citations; these
 * tests fail if a call site drifts back to a local literal.
 */
import React from 'react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', async () => import('./reactNativeTestSurface'));
vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS }) };
});
// AnimatedPressable reaches the reduced-motion preference provider and the
// reanimated worklet runtime; this file is about layout, so it is collapsed to
// the plain pressable the test surface models.
vi.mock('../components/AnimatedPressable', async () => {
  const { Pressable } = await import('./reactNativeTestSurface');
  return { AnimatedPressable: Pressable };
});
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));

const prefs = vi.hoisted(() => ({
  setMySizes: vi.fn(),
  toggleMySize: vi.fn(),
  show: vi.fn(),
}));
vi.mock('../context/SettingsPreferencesContext', () => ({
  useSettingsPreferences: () => ({
    mySizes: [],
    setMySizes: prefs.setMySizes,
    toggleMySize: prefs.toggleMySize,
  }),
}));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: prefs.show }) }));

import { StyleSheet, TextInput } from 'react-native';
import { FilterChrome } from '../components/filters/filterStyles';
import { FilterFooter } from '../components/filters/FilterFooter';
import { FilterSheetHeader } from '../components/filters/FilterSheetHeader';
import { FilterSizeSection } from '../components/filters/FilterSizeSection';

// Twelve sizes so the facet clears the "show the search only on a long list"
// threshold the brand section already uses (more than eight values).
const SIZE_OPTIONS = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', 'UK 6', 'UK 8', 'UK 10', 'UK 12'];

// The stylesheet the rendered chrome reads. The style assertions prove the
// number reaches the device; this source text proves it got there through the
// named constant rather than a second literal that would drift from it.
const FILTER_STYLES_SOURCE = readFileSync(
  fileURLToPath(new URL('../components/filters/filterStyles.ts', import.meta.url)),
  'utf8'
);

let tree: TestRenderer.ReactTestRenderer | undefined;

afterEach(() => {
  if (tree) act(() => tree!.unmount());
  tree = undefined;
  vi.clearAllMocks();
});

const isHost = (node: TestRenderer.ReactTestInstance, name: string) =>
  typeof node.type === 'string' && node.type === name;

const hostPressableWithLabel = (label: string) => {
  const found = tree!.root.findAll(
    (node) => isHost(node, 'Pressable') && node.props.accessibilityLabel === label
  );
  return found[0];
};

const textInput = () => tree!.root.findByType(TextInput);

const sizeRowLabels = () =>
  tree!.root
    .findAll((node) => isHost(node, 'Pressable') && node.props.accessibilityRole === 'checkbox')
    .map((node) => String(node.props.accessibilityLabel));

describe('the size facet carries the refinement panel’s inline search', () => {
  const renderSizeSection = (selectedSizes: string[]) => {
    act(() => {
      tree = TestRenderer.create(
        <FilterSizeSection
          expanded
          onToggle={() => {}}
          sizeOptions={SIZE_OPTIONS}
          selectedSizes={selectedSizes}
          onToggleSize={() => {}}
        />
      );
    });
  };

  it('filters the grid as the reader types and never hides a selected size', () => {
    renderSizeSection(['UK 12']);
    expect(sizeRowLabels()).toHaveLength(SIZE_OPTIONS.length);

    // The field mirrors the brand section's TextInput: one line, search key,
    // and the size-specific copy from the filters catalogue.
    expect(textInput().props.placeholder).toBe('Search sizes');
    expect(textInput().props.returnKeyType).toBe('search');

    act(() => textInput().props.onChangeText('UK 8'));
    expect(sizeRowLabels()).toEqual(['Save size UK 8', 'Save size UK 12']);

    // A query that matches nothing still keeps the selected size on screen, so
    // it can be deselected without clearing the search first.
    act(() => textInput().props.onChangeText('nothing matches this'));
    expect(sizeRowLabels()).toEqual(['Save size UK 12']);
  });

  it('clears the query back to the full grid', () => {
    renderSizeSection([]);
    act(() => textInput().props.onChangeText('UK'));

    const clear = hostPressableWithLabel('Clear size search');
    expect(clear).toBeDefined();
    act(() => clear.props.onPress());

    expect(textInput().props.value).toBe('');
    expect(sizeRowLabels()).toHaveLength(SIZE_OPTIONS.length);
  });
});

describe('the dock CTA is capped at the reference width', () => {
  it('applies FilterChrome.applyCtaMaxWidth and centres the leftover space', () => {
    act(() => {
      tree = TestRenderer.create(
        <FilterFooter applyLabel="Show 12 items" applyDisabled={false} onApply={() => {}} />
      );
    });

    const ctaStyle = StyleSheet.flatten(hostPressableWithLabel('Show 12 items').props.style) as {
      flex?: number;
      maxWidth?: number;
    };
    // 360dp is the value eBay's refinement panel declares; the style reads the
    // named constant rather than repeating it.
    expect(FilterChrome.applyCtaMaxWidth).toBe(360);
    expect(ctaStyle.maxWidth).toBe(FilterChrome.applyCtaMaxWidth);
    expect(ctaStyle.flex).toBe(1);
    expect(FILTER_STYLES_SOURCE).toMatch(/maxWidth:\s*FilterChrome\.applyCtaMaxWidth/);
    expect(FILTER_STYLES_SOURCE).not.toMatch(/\bmaxWidth:\s*360\b/);

    // Below the cap the CTA is full-width; above it the dock must centre the
    // remaining space instead of pinning the button to one edge.
    const footerStyle = StyleSheet.flatten(tree!.root.findAll((node) => isHost(node, 'View'))[0].props.style) as {
      justifyContent?: string;
    };
    expect(footerStyle.justifyContent).toBe('center');
  });
});

describe('the header Reset action declares the reference slot width', () => {
  it('gives Clear all the 114dp trailing slot rather than padding it with hitSlop', () => {
    act(() => {
      tree = TestRenderer.create(
        <FilterSheetHeader
          activeFilterCount={2}
          onClose={() => {}}
          onClearAll={() => {}}
          clearAllDisabled={false}
        />
      );
    });

    const reset = hostPressableWithLabel('Clear all filters');
    const resetStyle = StyleSheet.flatten(reset.props.style) as { width?: number };
    expect(FilterChrome.resetActionSlotWidth).toBe(114);
    expect(resetStyle.width).toBe(FilterChrome.resetActionSlotWidth);
    expect(FILTER_STYLES_SOURCE).toMatch(/\bwidth:\s*FilterChrome\.resetActionSlotWidth/);
    expect(FILTER_STYLES_SOURCE).not.toMatch(/\bwidth:\s*114\b/);
  });
});
