/**
 * MoodboardEditorScreen — the read-only board header (looks-backlog item 4).
 *
 * A viewer of someone else's board gets two restrained header actions:
 * follow the curator (the canonical optimistic follow mutation over the
 * shared profile cache — the same machinery LookDetail's follow row runs)
 * and share the board (the canonical ShareSheet over the board's canonical
 * public URL, offered on public boards only — a private board's link would
 * 403 for the recipient).
 *
 * What is locked here:
 *   - the follow toggle reflects server truth and toggles through the
 *     canonical mutation; an anonymous viewer is sent to sign in;
 *   - the owner never sees a follow control (they are the curator);
 *   - share opens the sheet with the canonical moodboard URL, and a private
 *     board offers no share;
 *   - both controls are absent for editors (edit mode owns its own header).
 *
 * The screen is mounted with the board hook and the sheet chrome stubbed —
 * the header's gating and wiring are the contract under test.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Text, Pressable } from 'react-native';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  board: null as Record<string, unknown> | null,
  profileAggregate: null as Record<string, unknown> | null,
  followMutate: vi.fn(),
  followPending: false,
  navigate: vi.fn(),
  toastShow: vi.fn(),
  shareSheetProps: [] as Array<Record<string, unknown>>,
  settingsSheetProps: [] as Array<Record<string, unknown>>,
}));

vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mocks.navigate,
    canGoBack: () => true,
    goBack: mocks.navigate,
  }),
}));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222' }) }),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), selection: vi.fn(), error: vi.fn(), warning: vi.fn(), medium: vi.fn(), success: vi.fn() }),
}));
vi.mock('../hooks/useConnectivity', () => ({ useConnectivity: () => ({ isOffline: false }) }));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: mocks.toastShow }) }));
vi.mock('../platform/server/usePublicProfileQuery', () => ({
  usePublicProfileQuery: () => ({ aggregate: mocks.profileAggregate }),
}));
vi.mock('../platform/server/useProfileSocialQueries', () => ({
  useFollowMutation: () => ({
    isPending: mocks.followPending,
    mutateAsync: mocks.followMutate,
  }),
}));
vi.mock('../components/ShareSheet', () => ({
  ShareSheet: (props: Record<string, unknown>) => {
    mocks.shareSheetProps.push(props);
    return null;
  },
}));
vi.mock('../components/flagship', () => ({
  FlagshipScreen: ({ children, header }: React.PropsWithChildren<{ header?: React.ReactNode }>) => (
    <>{header}{children}</>
  ),
  // The header renders its rightAction slot — the follow/share controls
  // live there, so a stub that drops it would test nothing. The title's
  // press affordance is rendered when wired (the board-settings entry),
  // so a stub that dropped onTitlePress would test nothing there either.
  FlagshipHeader: ({
    title,
    rightAction,
    onTitlePress,
    titleAccessibilityLabel,
  }: {
    title?: string;
    rightAction?: React.ReactNode;
    onTitlePress?: () => void;
    titleAccessibilityLabel?: string;
  }) => (
    <>
      {onTitlePress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={titleAccessibilityLabel}
          onPress={onTitlePress}
        >
          <Text>{title}</Text>
        </Pressable>
      ) : (
        <Text>{title}</Text>
      )}
      {rightAction}
    </>
  ),
  FlagshipState: () => null,
}));
vi.mock('../components/OfflineBanner', () => ({ OfflineBanner: () => null }));
vi.mock('../components/MoodboardCollaboratorSheet', () => ({ MoodboardCollaboratorSheet: () => null }));
vi.mock('../components/MoodboardCommentsSheet', () => ({ MoodboardCommentsSheet: () => null }));
vi.mock('../components/MoodboardVersionHistorySheet', () => ({ MoodboardVersionHistorySheet: () => null }));
vi.mock('../components/MoodboardConflictCompareSheet', () => ({ MoodboardConflictCompareSheet: () => null }));
vi.mock('../components/MoodboardSettingsSheet', () => ({
  MoodboardSettingsSheet: (props: Record<string, unknown>) => {
    mocks.settingsSheetProps.push(props);
    return null;
  },
}));
// The canvas, picker and board-state hooks are stubbed: this file tests the
// header's gating and wiring, not the canvas grammar (its own family locks
// that) or the picker's lanes.
vi.mock('../components/moodboard', () => ({
  CanvasItem: () => null,
  ThemeChip: () => null,
  SelectionControls: () => null,
  MultiSelectBadge: () => null,
  MoodboardSyncOverlay: () => null,
  MoodboardSourcePicker: () => null,
  MoodboardImportTray: () => null,
  useMoodboardBoard: () => mocks.board,
  useMoodboardSelection: () => ({
    selectedItemId: null,
    multiSelectMode: false,
    selectedItemIds: new Set<string>(),
    handleSelect: vi.fn(),
    handleLongPress: vi.fn(),
    handleCancelMultiSelect: vi.fn(),
    handleCanvasBackgroundPress: vi.fn(),
  }),
  useMoodboardMutations: () => ({
    publishing: false,
    handlePublishAsPoster: vi.fn(),
    handleBoardSettingsSave: vi.fn(),
  }),
  useMoodboardHistory: () => ({
    canUndo: false,
    canRedo: false,
    undo: vi.fn(),
    redo: vi.fn(),
    recordAddedItem: vi.fn(),
    handlePositionCommit: vi.fn(),
    handleAddItem: vi.fn(),
    handleDeleteItem: vi.fn(),
    handleReorder: vi.fn(),
    handleDeleteSelected: vi.fn(),
    handleBringAllToFront: vi.fn(),
    handleThemeChange: vi.fn(),
  }),
  useMoodboardImport: () => ({ jobs: [], retry: vi.fn(), dismiss: vi.fn(), enqueue: vi.fn() }),
  PICKER_TILE_SIZE: 72,
  PICKER_TILE_GAP: 6,
  PICKER_TILE_RADIUS: 12,
}));
vi.mock('../i18n/useAppTranslation', async () => {
  const { appTranslationWithEnglish } = await import('./helpers/englishCopy');
  return appTranslationWithEnglish();
});
// The skeleton shimmer's gradient reaches RN's processColor, which the
// react-native-web harness does not export.
vi.mock('expo-linear-gradient', () => {
  const React = require('react');
  return { LinearGradient: (props: unknown) => React.createElement('LinearGradient', props) };
});

import MoodboardEditorScreen from '../screens/MoodboardEditorScreen';
import { buildMoodboardShareUrl } from '../components/share/shareLinks';

const CURATOR = 'curator-x';
const VIEWER = 'viewer-1';

function boardFixture(overrides: Record<string, unknown> = {}) {
  return {
    moodboard: {
      id: 'board-1',
      title: 'Summer capsule',
      description: '',
      curator: 'Curator',
      curatorAvatar: '',
      items: [],
      coverImage: 'https://example.test/cover.jpg',
      coverBlurhash: null,
      coverLqip: null,
      coverFocalPoint: null,
      isPublic: true,
      theme: 'theme-linen',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      creatorId: CURATOR,
      viewerRole: null,
      isDemo: false,
      revision: 1,
      deletedAt: null,
      ...(overrides.moodboard as object),
    },
    themes: [],
    pickerItems: [],
    loading: false,
    currentUserId: VIEWER,
    permissionsReady: true,
    error: null,
    saving: false,
    syncStatus: 'idle',
    conflictDetail: null,
    activeThemeId: 'theme-linen',
    activeTheme: {
      id: 'theme-linen', label: 'Linen', backgroundColor: '#F7F4EE',
      accentColor: '#8A6A3F', fontColor: '#2A2A2A', isDemo: false,
    },
    collaboratorsOnline: false,
    isOwner: false,
    canEdit: false,
    canComment: false,
    isMember: false,
    conflictLocalSnapshot: null,
    loadAll: vi.fn(),
    setSyncStatus: vi.fn(),
    setConflictDetail: vi.fn(),
    reconcileBoard: vi.fn().mockResolvedValue(true),
    retrySync: vi.fn(),
    ...(overrides.board as object),
  };
}

function renderScreen() {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <MoodboardEditorScreen route={{ params: { moodboardId: 'board-1' } } as never} />,
    );
  });
  return tree;
}

const isTextHost = (node: TestRenderer.ReactTestInstance) =>
  (node.type as unknown as string) === 'Text';

/** Press the header control that carries this accessibility label. */
function pressA11y(tree: TestRenderer.ReactTestRenderer, label: string) {
  const control = tree.root
    .findAll((node) => node.props?.accessibilityLabel === label)
    .find((node) => typeof node.props?.onPress === 'function');
  if (!control) {
    const shown = tree.root.findAll(isTextHost).map((n) => String(n.props.children));
    throw new Error(`no control labelled "${label}" (text: ${shown.join(', ')})`);
  }
  act(() => { control.props.onPress(); });
}

const hasA11y = (tree: TestRenderer.ReactTestRenderer, label: string) =>
  tree.root.findAll((node) => node.props?.accessibilityLabel === label).length > 0;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.board = boardFixture();
  mocks.profileAggregate = { viewer: { isFollowing: false } };
  mocks.followPending = false;
  mocks.shareSheetProps = [];
  mocks.settingsSheetProps = [];
});

describe('MoodboardEditorScreen — read-only header actions', () => {
  it('a viewer of someone else\'s public board follows the curator through the canonical mutation', () => {
    const tree = renderScreen();
    expect(hasA11y(tree, 'Follow curator')).toBe(true);
    pressA11y(tree, 'Follow curator');
    expect(mocks.followMutate).toHaveBeenCalledWith(true);
    act(() => tree.unmount());
  });

  it('the toggle reflects server truth — a following viewer is offered unfollow', () => {
    mocks.profileAggregate = { viewer: { isFollowing: true } };
    const tree = renderScreen();
    expect(hasA11y(tree, 'Unfollow curator')).toBe(true);
    pressA11y(tree, 'Unfollow curator');
    expect(mocks.followMutate).toHaveBeenCalledWith(false);
    act(() => tree.unmount());
  });

  it('an anonymous viewer is sent to sign in instead of mutating', () => {
    mocks.board = boardFixture({ board: { currentUserId: '' } });
    const tree = renderScreen();
    pressA11y(tree, 'Follow curator');
    expect(mocks.followMutate).not.toHaveBeenCalled();
    expect(mocks.navigate).toHaveBeenCalledWith('Login');
    act(() => tree.unmount());
  });

  it('the owner never sees a follow control — they are the curator', () => {
    mocks.board = boardFixture({ board: { isOwner: true, canEdit: true } });
    const tree = renderScreen();
    expect(hasA11y(tree, 'Follow curator')).toBe(false);
    expect(hasA11y(tree, 'Unfollow curator')).toBe(false);
    act(() => tree.unmount());
  });

  it('share opens the sheet with the board\'s canonical public URL', () => {
    const tree = renderScreen();
    pressA11y(tree, 'Share board');
    const sheet = mocks.shareSheetProps.find((props) => props.visible === true);
    expect(sheet).toBeDefined();
    expect(sheet!.url).toBe(buildMoodboardShareUrl('board-1'));
    expect(sheet!.title).toBe('Summer capsule');
    act(() => tree.unmount());
  });

  it('a private board offers no share — its link would 403 for the recipient', () => {
    mocks.board = boardFixture({ moodboard: { isPublic: false } });
    const tree = renderScreen();
    expect(hasA11y(tree, 'Share board')).toBe(false);
    act(() => tree.unmount());
  });

  it('editors do not get the read-only follow/share controls', () => {
    mocks.board = boardFixture({ board: { isOwner: false, canEdit: true, viewerRole: 'editor' } });
    const tree = renderScreen();
    expect(hasA11y(tree, 'Follow curator')).toBe(false);
    expect(hasA11y(tree, 'Share board')).toBe(false);
    act(() => tree.unmount());
  });
});

describe('MoodboardEditorScreen — board settings entry', () => {
  it('the board title opens the settings sheet for editors, carrying the live board', () => {
    mocks.board = boardFixture({ board: { isOwner: true, canEdit: true, viewerRole: 'owner' } });
    const tree = renderScreen();
    // The entry is the title itself — no seventh icon joins the header row.
    pressA11y(tree, 'Edit board');
    const sheet = mocks.settingsSheetProps.find((props) => props.visible === true);
    expect(sheet).toBeDefined();
    const board = sheet!.moodboard as { id: string; title: string };
    expect(board.id).toBe('board-1');
    expect(board.title).toBe('Summer capsule');
    expect(typeof sheet!.onSave).toBe('function');
    act(() => tree.unmount());
  });

  it('a read-only viewer gets no title press — there is nothing for them to edit', () => {
    const tree = renderScreen();
    expect(hasA11y(tree, 'Edit board')).toBe(false);
    act(() => tree.unmount());
  });
});