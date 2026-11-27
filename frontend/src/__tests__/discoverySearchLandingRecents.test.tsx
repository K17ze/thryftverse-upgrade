import React from 'react';
import { ScrollView, Text } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ keyboardDismiss: vi.fn() }));
vi.mock('react-native', async () => ({
  ...await import('./reactNativeTestSurface'),
  Keyboard: { dismiss: native.keyboardDismiss },
}));

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: {
    background: '#fff', border: '#ddd', textPrimary: '#111', textSecondary: '#666',
    textMuted: '#888', discovery: '#7b0e1e', surfaceAlt: '#eee',
  } }),
}));

vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string, values?: Record<string, string>) =>
    key === 'autocomplete.recentA11y' ? `Recent search ${values?.term}` : key }),
}));

vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('AnimatedPressable', props),
}));

vi.mock('../components/common/AppIcon', () => ({
  AppIcon: (props: Record<string, unknown>) => React.createElement('AppIcon', props),
}));

import { DiscoverySearchLanding } from '../components/discovery/DiscoverySearchLanding';

beforeEach(() => native.keyboardDismiss.mockClear());

const renderLanding = (props: Partial<React.ComponentProps<typeof DiscoverySearchLanding>> = {}) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <DiscoverySearchLanding
        query=""
        recentSearches={[]}
        trendingSearches={[]}
        suggestions={[]}
        onPickTerm={vi.fn()}
        onClearRecent={vi.fn()}
        {...props}
      />,
    );
  });
  return renderer;
};

describe('discovery recent searches', () => {
  it('dismisses the keyboard before committing recent, trending, and exact-query picks', () => {
    const onPickTerm = vi.fn();
    const recent = renderLanding({ query: '', recentSearches: ['leather tote'], onPickTerm });
    act(() => recent.root.find((node) => node.type === ('AnimatedPressable' as never) && node.props.accessibilityLabel === 'Recent search leather tote').props.onPress());
    expect(native.keyboardDismiss).toHaveBeenCalledOnce();
    expect(onPickTerm).toHaveBeenCalledWith('leather tote');

    native.keyboardDismiss.mockClear();
    const trending = renderLanding({ query: '', trendingSearches: ['Vintage'], onPickTerm });
    act(() => trending.root.find((node) => node.type === ('AnimatedPressable' as never) && node.props.accessibilityLabel === 'autocomplete.trendingA11y').props.onPress());
    expect(native.keyboardDismiss).toHaveBeenCalledOnce();
    expect(onPickTerm).toHaveBeenCalledWith('Vintage');

    native.keyboardDismiss.mockClear();
    const exact = renderLanding({ query: 'linen', onPickTerm });
    act(() => exact.root.findAllByType('AnimatedPressable' as never)[0].props.onPress());
    expect(native.keyboardDismiss).toHaveBeenCalledOnce();
    expect(onPickTerm).toHaveBeenCalledWith('linen');
  });

  it('uses structural category navigation only when autocomplete carries a category id', () => {
    const onPickTerm = vi.fn();
    const onPickCategory = vi.fn();
    const category = { query: 'Bags', type: 'category' as const, confidence: 0.9, source: 'curated' as const };
    const textFallback = renderLanding({ query: 'ba', suggestions: [category], onPickTerm, onPickCategory });
    const fallbackRow = textFallback.root.findAllByType('AnimatedPressable' as never)[1];
    act(() => fallbackRow.props.onPress());
    expect(onPickCategory).not.toHaveBeenCalled();
    expect(onPickTerm).toHaveBeenCalledWith('Bags');
    expect(native.keyboardDismiss).toHaveBeenCalledOnce();

    native.keyboardDismiss.mockClear();
    const routed = renderLanding({ query: 'ba', suggestions: [
      { ...category, query: 'Shoes', categoryId: 'women-shoes' },
      { ...category, query: 'Shoes', categoryId: 'men-shoes' },
    ], onPickTerm, onPickCategory });
    const row = routed.root.findAllByType('AnimatedPressable' as never)[1];
    expect(row.props.accessibilityLabel).toBe('autocomplete.categoryA11y');
    expect(routed.root.findAllByType('AnimatedPressable' as never)).toHaveLength(3);
    act(() => row.props.onPress());
    expect(onPickCategory).toHaveBeenCalledWith('women-shoes');
    expect(onPickTerm).toHaveBeenCalledOnce();
    expect(native.keyboardDismiss).toHaveBeenCalledOnce();
  });

  it('uses flat, labelled 44pt history rows and runs the selected query', () => {
    const onPickTerm = vi.fn();
    const renderer = renderLanding({
      recentSearches: ['leather tote', 'linen jacket'],
      onPickTerm,
    });

    const recentRows = renderer.root.findAll(
      (node) => node.type === ('AnimatedPressable' as never) && String(node.props.accessibilityLabel).startsWith('Recent search '),
    );
    expect(recentRows).toHaveLength(2);
    expect(recentRows[0].props.style[0].minHeight).toBeGreaterThanOrEqual(44);
    expect(recentRows[1].props.style[0].minHeight).toBeGreaterThanOrEqual(44);
    // A history row carries the app's own clock noun, not a vendor glyph name.
    // `iconConceptVocabulary.test.ts` asserts that `clock` renders `time-outline`.
    expect(recentRows[0].findByType('AppIcon' as never).props.concept).toBe('clock');
    expect(recentRows[1].findByType('AppIcon' as never).props.concept).toBe('clock');

    act(() => recentRows[1].props.onPress());
    expect(onPickTerm).toHaveBeenCalledWith('linen jacket');
  });

  it('shows the exact-query action only at the two-character search threshold', () => {
    const oneCharacter = renderLanding({ query: 'n' });
    expect(oneCharacter.root.findAllByType('AnimatedPressable' as never)).toHaveLength(0);

    const onPickTerm = vi.fn();
    const committable = renderLanding({ query: '  nike  ', onPickTerm });
    const exactQueryRow = committable.root.findAll(
      (node) => node.type === ('AnimatedPressable' as never),
    )[0];

    expect(exactQueryRow.props.accessibilityLabel).toBe('typeahead.searchFor');
    expect(committable.root.findAllByType(Text as never).some(
      (node) => node.props.children === 'typeahead.searchFor',
    )).toBe(true);
    act(() => exactQueryRow.props.onPress());
    expect(onPickTerm).toHaveBeenCalledWith('nike');
    expect(committable.root.findByType(ScrollView as never).props.keyboardShouldPersistTaps).toBe('always');
  });

  it('announces pending, no-close-match, and local fallback states without replacing the exact action', () => {
    const pending = renderLanding({ query: 'coat', suggestionsLoading: true });
    expect(pending.root.findAllByType(Text as never).some(
      (node) => node.props.children === 'autocomplete.loading',
    )).toBe(true);

    const empty = renderLanding({ query: 'coat' });
    expect(empty.root.findAllByType(Text as never).some(
      (node) => node.props.children === 'typeahead.noCloseSuggestions',
    )).toBe(true);

    const local = renderLanding({
      query: 'coat',
      suggestions: [{ query: 'Coats', type: 'category', confidence: 0.9, source: 'fuzzy' }],
      suggestionsAreLocal: true,
    });
    expect(local.root.findAllByType(Text as never).some(
      (node) => node.props.children === 'autocomplete.demo',
    )).toBe(true);
    expect(local.root.findAllByType('AnimatedPressable' as never)).toHaveLength(2);
  });
});
