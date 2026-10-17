import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';

const navigate = vi.hoisted(() => vi.fn());
const backAvailable = vi.hoisted(() => ({ value: true }));

vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../i18n/i18n', () => ({}));
// Copy resolves to the key that was asked for. Whether those keys exist in every
// locale is asserted by exploreReachabilityContract against the dictionaries;
// here the point is that the surface asks for exactly those keys.
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: (namespace: string) => ({
    t: (key: string) => `${namespace}.${key}`,
  }),
}));
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate, canGoBack: () => backAvailable.value, goBack: vi.fn() }),
}));
vi.mock('../components/common/AppIconButton', () => ({
  AppIconButton: (props: Record<string, unknown>) => React.createElement('icon-button', props),
}));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('pressable-entry', props),
}));
vi.mock('../components/common/AppIcon', () => ({
  AppIcon: (props: Record<string, unknown>) => React.createElement('app-icon', props),
}));

import { BrowseExploreEntries } from '../components/browse/BrowseExploreEntries';
import { BrowseHeader } from '../components/browse/BrowseHeader';
import { createBrowseStyles } from '../components/browse/browseStyles';

describe('browse feature entry points', () => {
  const styles = createBrowseStyles(LIGHT_COLORS, 160) as Record<string, unknown>;

  const entry = (tree: TestRenderer.ReactTestRenderer, testID: string) =>
    tree.root.findAllByProps({ testID }).find((node) => String(node.type) === 'pressable-entry');

  it('renders both entry points as real controls with labels and a hint', async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<BrowseExploreEntries styles={createBrowseStyles(LIGHT_COLORS, 160)} colors={LIGHT_COLORS} />);
    });

    const categories = entry(tree, 'browse-open-category-tree');
    const saved = entry(tree, 'browse-open-saved-searches');
    expect(categories, 'no entry point for the category tree').toBeTruthy();
    expect(saved, 'no entry point for saved searches').toBeTruthy();

    expect(categories!.props.accessibilityRole).toBe('button');
    expect(categories!.props.accessibilityLabel).toBe('search.sections.browseCategories');
    expect(categories!.props.accessibilityHint).toBe('filters.categoryTreeHint');
    expect(saved!.props.accessibilityLabel).toBe('search.sections.savedSearches');

    // Glyphs come from the semantic concept registry, not raw glyph names.
    const glyphs = tree.root.findAllByType('app-icon' as never).map((node) => node.props.concept);
    expect(glyphs).toContain('explore');
    expect(glyphs).toContain('bookmark');

    // The style keys the row depends on exist in the shared browse style factory.
    for (const key of ['exploreEntries', 'exploreEntry', 'exploreEntryLabel', 'exploreEntryHint']) {
      expect(styles[key], `browse style key missing: ${key}`).toBeTruthy();
    }

    await act(async () => { tree.unmount(); });
  });

  it('each entry point navigates to the surface it names', async () => {
    navigate.mockClear();
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<BrowseExploreEntries styles={createBrowseStyles(LIGHT_COLORS, 160)} colors={LIGHT_COLORS} />);
    });

    act(() => entry(tree, 'browse-open-category-tree')!.props.onPress());
    expect(navigate).toHaveBeenCalledWith('CategoryTree');

    act(() => entry(tree, 'browse-open-saved-searches')!.props.onPress());
    expect(navigate).toHaveBeenCalledWith('SavedSearches');
    expect(navigate).toHaveBeenCalledTimes(2);

    await act(async () => { tree.unmount(); });
  });
});

describe('browse header chrome as a tab root', () => {
  const styles = createBrowseStyles(LIGHT_COLORS, 160);

  const renderHeader = async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(
        <BrowseHeader
          styles={styles}
          title="Browse All"
          displayCount={0}
          backendLoading={false}
          gridDensity="comfortable"
          onToggleGridDensity={() => {}} />,
      );
    });
    return tree;
  };

  const backButton = (tree: TestRenderer.ReactTestRenderer) =>
    tree.root.findAll((node) => String(node.type) === 'icon-button' && node.props.accessibilityLabel === 'Go back');

  it('shows no back control when there is nothing to go back to', async () => {
    backAvailable.value = false;
    const tree = await renderHeader();
    expect(backButton(tree), 'a back button with nothing behind it is inert chrome on the tab root').toHaveLength(0);
    await act(async () => { tree.unmount(); });
    backAvailable.value = true;
  });

  it('shows the back control when the browse surface was pushed from a category', async () => {
    backAvailable.value = true;
    const tree = await renderHeader();
    expect(backButton(tree), 'a pushed browse screen must be able to go back').toHaveLength(1);
    await act(async () => { tree.unmount(); });
  });
});
