import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FilterSheet } from '../components/auction/FilterSheet';
import { useAuctionHomeFilters, type UseAuctionHomeFiltersResult } from '../hooks/auctionhome/useAuctionHomeFilters';

vi.mock('react-native', async () => import('./reactNativeTestSurface'));
vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS }) };
});
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../hooks/useFormattedPrice', () => ({ useFormattedPrice: () => ({ formatFromFiat: (value: number) => `£${value}` }) }));
// Hoisted so the haptic grammar below can observe what fired: draft filter
// toggles are S0 (silent), the Apply commit is S2 (one medium haptic).
const hapticsMock = vi.hoisted(() => ({
  haptics: { tap: vi.fn(), press: vi.fn(), selection: vi.fn() },
}));
vi.mock('../utils/haptics', () => hapticsMock);
vi.mock('../components/BottomSheet', () => ({ BottomSheet: ({ header, footer, children }: { header: React.ReactNode; footer: React.ReactNode; children: React.ReactNode }) => <>{header}{children}{footer}</> }));

let filters: UseAuctionHomeFiltersResult;
let tree: TestRenderer.ReactTestRenderer;
afterEach(() => { act(() => tree?.unmount()); });
beforeEach(() => {
  hapticsMock.haptics.tap.mockClear();
  hapticsMock.haptics.press.mockClear();
  hapticsMock.haptics.selection.mockClear();
});
function Harness({ loading = false }: { loading?: boolean }) {
  filters = useAuctionHomeFilters();
  return <FilterSheet visible onDismiss={() => filters.setFilterSheetVisible(false)}
    categoryOptions={['shoes']} categoryLabels={{ shoes: 'Shoes' }} draftBrowse={filters.draftBrowse}
    setDraftBrowse={filters.setDraftBrowse} onReset={filters.resetDraftFilters} onApply={filters.applyDraftFilters}
    resultCount={12} facetsLoading={loading} />;
}
function control(label: string) {
  return tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityLabel === label)[0];
}
function press(label: string) { act(() => control(label).props.onPress()); }

describe('Auction filter draft interactions', () => {
  it('applies selected price and category together, with checked radio semantics', () => {
    act(() => { tree = TestRenderer.create(<Harness />); });
    const price = tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === 'radio'
      && String(node.props.accessibilityLabel).startsWith('Under'))[0];
    act(() => price.props.onPress());
    press('Category Shoes');
    expect(filters.browseState.categories).toEqual([]);
    expect(price.props.accessibilityState.checked).toBe(true);
    press('Show 12 results');
    expect(filters.browseState.categories).toEqual(['shoes']);
    expect(filters.browseState.priceMax).toBeGreaterThan(0);
    press('Any price');
    expect(filters.draftBrowse.priceMax).toBeUndefined();
  });
  it('discards uncommitted changes on reopening and resets only the draft', () => {
    act(() => { tree = TestRenderer.create(<Harness />); });
    press('Category Shoes');
    press('Close filters');
    act(() => filters.openFilterSheet());
    expect(filters.draftBrowse.categories).toEqual([]);
    press('Category Shoes');
    press('Show 12 results');
    press('Reset filters');
    expect(filters.draftBrowse.categories).toEqual([]);
    expect(filters.browseState.categories).toEqual(['shoes']);
  });
  it('keeps Apply actionable without advertising a stale count while updating', () => {
    act(() => { tree = TestRenderer.create(<Harness loading />); });
    expect(control('Show 12 results')).toBeUndefined();
    press('Category Shoes');
    press('Show results; count updating');
    expect(filters.browseState.categories).toEqual(['shoes']);
  });
  it('keeps draft toggles silent and commits the filter set with one haptic', () => {
    // AGENTS §27.9: "filter chip toggle, sort order" are S0 — silent. The
    // commit haptic lives on Apply (S2), not on every draft toggle on the
    // way there. A tap haptic returning to a toggle, or a missing commit
    // haptic on Apply, fails here.
    act(() => { tree = TestRenderer.create(<Harness />); });
    press('Category Shoes');
    expect(hapticsMock.haptics.tap).not.toHaveBeenCalled();
    press('Show 12 results');
    expect(hapticsMock.haptics.press).toHaveBeenCalledTimes(1);
  });
});
