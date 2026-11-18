import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => {
  const drafts = [
    { id: 'autumn-folder', type: 'look', title: 'Autumn layers', updatedAt: '2026-10-03T00:00:00Z', folderId: 'seasonal' },
    { id: 'autumn-other', type: 'poster', title: 'Autumn campaign', updatedAt: '2026-10-02T00:00:00Z', folderId: 'archive' },
    { id: 'spring-folder', type: 'look', title: 'Spring layers', updatedAt: '2026-10-01T00:00:00Z', folderId: 'seasonal' },
  ];
  return {
    library: {
      drafts,
      setDrafts: vi.fn(),
      draftDocs: {},
      folders: [
        { id: 'seasonal', name: 'Seasonal', createdAt: '2026-01-01T00:00:00Z' },
        { id: 'archive', name: 'Archive', createdAt: '2026-01-02T00:00:00Z' },
      ],
      loading: false,
      refreshing: false,
      error: null,
      loadDrafts: vi.fn(),
    },
  };
});

vi.mock('react-native', async () => ({
  ...await import('../../../__tests__/reactNativeTestSurface'),
  useWindowDimensions: () => ({ width: 390, height: 844, scale: 1, fontScale: 1 }),
}));
vi.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: vi.fn(), goBack: vi.fn() }) }));
vi.mock('react-native-reanimated', () => {
  const identity = (value: number) => value;
  const factory = () => identity;
  return {
  Easing: { bezierFn: factory, bezier: () => factory, inOut: factory, in: factory, out: factory, ease: identity, quad: identity, cubic: identity },
  useSharedValue: (value: number) => ({ value }),
  withTiming: (value: number) => value,
  withSpring: (value: number) => value,
  };
});
vi.mock('../../../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('AnimatedPressable', props),
}));
vi.mock('../../../components/AppRefreshControl', () => ({ AppRefreshControl: () => null }));
vi.mock('@shopify/flash-list', () => ({
  FlashList: (props: Record<string, any>) => React.createElement(
    'FlashList',
    props,
    props.data.length > 0
      ? props.data.map((item: { id: string }, index: number) => React.cloneElement(props.renderItem({ item, index }), { key: item.id }))
      : props.ListEmptyComponent,
  ),
}));
vi.mock('../../../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../../../components/flagship/FlagshipState', () => ({ FlagshipState: () => null }));
vi.mock('../../../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: {
  background: '#fff', border: '#ddd', brand: '#800020', textPrimary: '#111', textSecondary: '#555',
  textMuted: '#888', surface: '#fff', surfaceAlt: '#eee', dangerText: '#a00',
} }) }));
vi.mock('../../../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({
  t: (key: string, values?: Record<string, unknown>) => {
    if (key === 'draftList.noMatchTitle') return `No drafts match ${String(values?.query ?? '')}`;
    if (key === 'draftList.folderFilterA11y') return `Filter ${String(values?.name ?? '')}`;
    if (key === 'draftList.allProjects') return `All projects (${String(values?.count ?? '')})`;
    if (key === 'draftList.unfiled') return `Unfiled (${String(values?.count ?? '')})`;
    return key;
  },
}) }));
vi.mock('../../../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn(), selection: vi.fn(), success: vi.fn() }) }));
vi.mock('../../../hooks/useMotionConfig', () => ({ useMotionConfig: () => ({ spring: { entrance: {}, press: {} }, duration: {} }) }));
vi.mock('../../../hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));
vi.mock('./useDraftLibrary', () => ({ useDraftLibrary: () => harness.library }));
vi.mock('./useDuplicateDraft', () => ({ useDuplicateDraft: () => ({ duplicating: false, duplicateDraft: vi.fn() }) }));
vi.mock('./FilterTab', () => ({
  FilterTab: (props: Record<string, unknown>) => React.createElement('FilterTab', props),
}));
vi.mock('./DraftCard', () => ({
  DraftCard: ({ item }: { item: { id: string; title: string } }) => React.createElement('DraftCard', { testID: item.id, title: item.title }),
}));
vi.mock('./EmptyDraftsState', () => ({ EmptyDraftsState: () => null }));
vi.mock('./DraftListSkeleton', () => ({ DraftListSkeleton: () => null }));
vi.mock('./DraftListOverlays', () => ({
  UndoToast: () => null,
  DeleteConfirmSheet: () => null,
  DraftActionSheet: () => null,
  FolderPickSheet: () => null,
}));
vi.mock('../CreatorFolderOrganizeSheet', () => ({ CreatorFolderOrganizeSheet: () => null }));

import { CreatorDraftListScreen } from '../CreatorDraftListScreen';

function renderScreen() {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(<CreatorDraftListScreen />); });
  return tree;
}

function visibleDraftIds(tree: TestRenderer.ReactTestRenderer): string[] {
  return tree.root.findAllByType('DraftCard' as never).map((node) => String(node.props.testID));
}

it('filters live by title within the selected folder and recovers from the empty-search action', () => {
  const tree = renderScreen();

  const searchToggle = tree.root.find((node) => String(node.type) === 'AnimatedPressable' && node.props.accessibilityLabel === 'draftList.searchToggleA11y');
  act(() => searchToggle.props.onPress());
  const input = tree.root.findByType('TextInput' as never);
  expect(input.props.accessibilityLabel).toBe('draftList.searchA11y');
  act(() => input.props.onChangeText(' autumn '));
  expect(visibleDraftIds(tree)).toEqual(['autumn-folder', 'autumn-other']);

  const seasonalFolder = tree.root.find((node) => String(node.type) === 'FilterTab' && node.props.accessibilityLabel === 'Filter Seasonal');
  act(() => seasonalFolder.props.onPress());
  expect(visibleDraftIds(tree)).toEqual(['autumn-folder']);

  act(() => tree.root.findByType('TextInput' as never).props.onChangeText('no matching title'));
  expect(visibleDraftIds(tree)).toEqual([]);
  expect(tree.root.findAllByType('Text' as never).some((node) => node.props.children === 'No drafts match no matching title')).toBe(true);

  const clearRecovery = tree.root.findAll((node) => String(node.type) === 'AnimatedPressable' && node.props.accessibilityLabel === 'draftList.clearSearchA11y')
    .find((node) => node.props.children?.props?.children === 'draftList.clearSearch');
  expect(clearRecovery).toBeDefined();
  act(() => clearRecovery!.props.onPress());
  expect(visibleDraftIds(tree)).toEqual(['autumn-folder', 'spring-folder']);
});
