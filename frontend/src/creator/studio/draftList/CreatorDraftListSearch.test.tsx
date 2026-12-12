import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import type { CreatorDraftStorageOrigin } from '../../core/projectStore/draftStorage';
import type { DraftLibraryItem } from './useDraftLibrary';

const harness = vi.hoisted(() => {
  /* Typed as the real library item shape. Left to inference, every element's
     `origin` widens to `{ kind: string; ownerId: string }` from the first row,
     which is not a shape production accepts — it rejects an account-less
     legacy or guest draft, and that is precisely the case this file tests.
     `storage` stays a stub: this screen only ever calls `assertCurrent()` on it,
     so the handle's other members are asserted away rather than faked. */
  const drafts: DraftLibraryItem[] = [
    { id: 'autumn-folder', type: 'look', title: 'Autumn layers', updatedAt: '2026-10-03T00:00:00Z', folderId: 'seasonal', origin: { kind: 'account', ownerId: 'owner-a' }, originKey: 'account:owner-a', identity: 'account:owner-a:autumn-folder', storage: { assertCurrent() {} } as never },
    { id: 'autumn-other', type: 'poster', title: 'Autumn campaign', updatedAt: '2026-10-02T00:00:00Z', folderId: 'archive', origin: { kind: 'account', ownerId: 'owner-a' }, originKey: 'account:owner-a', identity: 'account:owner-a:autumn-other', storage: { assertCurrent() {} } as never },
    { id: 'spring-folder', type: 'look', title: 'Spring layers', updatedAt: '2026-10-01T00:00:00Z', folderId: 'seasonal', origin: { kind: 'account', ownerId: 'owner-a' }, originKey: 'account:owner-a', identity: 'account:owner-a:spring-folder', storage: { assertCurrent() {} } as never },
  ];
  return {
    library: {
      drafts,
      setDrafts: vi.fn(),
      draftDocs: {},
      folders: [
        { id: 'seasonal', name: 'Seasonal', createdAt: '2026-01-01T00:00:00Z', originKey: 'account:owner-a', identity: 'account:owner-a:seasonal', origin: { kind: 'account', ownerId: 'owner-a' }, storage: {} },
        { id: 'archive', name: 'Archive', createdAt: '2026-01-02T00:00:00Z', originKey: 'account:owner-a', identity: 'account:owner-a:archive', origin: { kind: 'account', ownerId: 'owner-a' }, storage: {} },
      ],
      storages: [],
      loading: false,
      refreshing: false,
      error: null,
      loadDrafts: vi.fn(),
    },
    navigate: vi.fn(),
  };
});

vi.mock('react-native', async () => ({
  ...await import('../../../__tests__/reactNativeTestSurface'),
  useWindowDimensions: () => ({ width: 390, height: 844, scale: 1, fontScale: 1 }),
}));
vi.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: harness.navigate, goBack: vi.fn() }) }));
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
    if (key === 'draftList.folderOriginFilter') return `${String(values?.name ?? '')} · ${String(values?.source ?? '')} (${String(values?.count ?? '')})`;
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
  DraftCard: ({ item, onPress }: { item: { identity: string; title: string }; onPress: () => void }) => React.createElement('DraftCard', { testID: item.identity, title: item.title, onPress }),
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
  expect(visibleDraftIds(tree)).toEqual(['account:owner-a:autumn-folder', 'account:owner-a:autumn-other']);

  const seasonalFolder = tree.root.find((node) => String(node.type) === 'FilterTab' && String(node.props.accessibilityLabel).startsWith('Seasonal'));
  act(() => seasonalFolder.props.onPress());
  expect(visibleDraftIds(tree)).toEqual(['account:owner-a:autumn-folder']);

  act(() => tree.root.findByType('TextInput' as never).props.onChangeText('no matching title'));
  expect(visibleDraftIds(tree)).toEqual([]);
  expect(tree.root.findAllByType('Text' as never).some((node) => node.props.children === 'No drafts match no matching title')).toBe(true);

  const clearRecovery = tree.root.findAll((node) => String(node.type) === 'AnimatedPressable' && node.props.accessibilityLabel === 'draftList.clearSearchA11y')
    .find((node) => node.props.children?.props?.children === 'draftList.clearSearch');
  expect(clearRecovery).toBeDefined();
  act(() => clearRecovery!.props.onPress());
  expect(visibleDraftIds(tree)).toEqual(['account:owner-a:autumn-folder', 'account:owner-a:spring-folder']);
});

it('keeps equal raw IDs distinct and routes a legacy draft with its explicit origin', () => {
  const originalLength = harness.library.drafts.length;
  const legacy = {
    ...harness.library.drafts[0],
    /* A device-local draft has no account owner, which is exactly what the
       discriminated origin union encodes; asserting the type here keeps the
       fixture honest instead of inferring a widened shape. */
    origin: { kind: 'legacy-device' } as CreatorDraftStorageOrigin,
    originKey: 'legacy-device',
    identity: 'legacy-device:autumn-folder',
    storage: { assertCurrent() {} } as never,
  };
  harness.library.drafts.push(legacy);
  harness.navigate.mockClear();
  try {
    const tree = renderScreen();
    const cards = visibleDraftIds(tree);
    expect(cards).toContain('account:owner-a:autumn-folder');
    expect(cards).toContain('legacy-device:autumn-folder');
    const legacyCard = tree.root.findByProps({ testID: 'legacy-device:autumn-folder' });
    act(() => legacyCard.props.onPress());
    expect(harness.navigate).toHaveBeenCalledWith('CreatorStudio', expect.objectContaining({
      draftId: 'autumn-folder',
      draftOrigin: { kind: 'legacy-device' },
    }));
  } finally {
    harness.library.drafts.splice(originalLength);
  }
});
