import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  listDocuments: vi.fn(),
  listInvitations: vi.fn(),
  fetchDocument: vi.fn(),
  acceptInvitation: vi.fn(),
  setDocument: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  ScrollView: 'ScrollView',
  Pressable: 'Pressable',
  Appearance: { getColorScheme: () => 'light' },
  // i18n.ts reads these at module init (applyRTLSupport) — the entry screen
  // pulls the creator namespace through useAppTranslation/namespaceT.
  Platform: { OS: 'ios' },
  I18nManager: { isRTL: false, forceRTL: () => {}, allowRTL: () => {} },
  StyleSheet: {
    create: (styles: unknown) => styles,
    hairlineWidth: 0.5,
    absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  },
  useWindowDimensions: () => ({ width: 390, height: 844 }),
  Image: { getSize: vi.fn() },
}));
vi.mock('expo-image', () => ({ Image: 'Image' }));
vi.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: vi.fn(),
  MediaTypeOptions: { All: 'all' },
}));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mocks.navigate }),
}));
vi.mock('../../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../../components/AnimatedPressable', () => ({ AnimatedPressable: 'Pressable' }));
vi.mock('../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: (_target, key) => String(key) }) }),
}));
vi.mock('../../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), selection: vi.fn(), success: vi.fn(), medium: vi.fn() }),
}));
vi.mock('../capture/CreatorCamera', () => ({
  default: (props: Record<string, unknown>) => React.createElement(
    'CreatorCamera',
    props,
    typeof props.renderBottomOverlay === 'function'
      ? (props.renderBottomOverlay as () => React.ReactNode)()
      : null,
  ),
}));
vi.mock('../shared/CreatorAnimations', () => ({
  SheetContainer: ({ visible, children }: { visible: boolean; children: React.ReactNode }) =>
    visible ? children : null,
}));
vi.mock('../tools/MediaBrowser', () => ({ MediaBrowserSheet: () => null }));
vi.mock('./CreatorModeSwitch', () => ({
  CreatorModeSwitch: (props: Record<string, unknown>) => React.createElement('CreatorModeSwitch', props),
}));
vi.mock('../core/session/entryMediaLocalize', () => ({ localizeEntryMedia: vi.fn() }));
vi.mock('../shared/creatorBands', () => ({ bandFor: () => ({ offset: 20 }) }));
vi.mock('../core/session/CreatorContext', () => ({
  useCreatorSelector: (selector: (value: { setDocument: unknown }) => unknown) =>
    selector({ setDocument: mocks.setDocument }),
}));
vi.mock('../core/projectStore/composition', () => ({ CreatorDocumentSchema: { parse: vi.fn((value) => value) } }));
vi.mock('../../services/creatorDocumentsApi', () => ({
  fetchCreatorDocument: mocks.fetchDocument,
  listCreatorDocuments: mocks.listDocuments,
  listCreatorInvitations: mocks.listInvitations,
}));
vi.mock('../../services/creatorPublicationsApi', () => ({ acceptInvitation: mocks.acceptInvitation }));
vi.mock('../../store/useStore', () => ({ useStore: (selector: (state: unknown) => unknown) => selector({ currentUser: { id: 'user-1' } }) }));

import { CreatorEntryScreen } from './CreatorEntryScreen';

const lookDraft = {
  id: 'look-1',
  type: 'look',
  status: 'draft',
  metadata: { title: 'Look shared draft' },
  serverUpdatedAt: '2026-11-10T12:00:00.000Z',
  collaboratorRole: 'editor',
};
const posterDraft = {
  ...lookDraft,
  id: 'poster-1',
  type: 'poster',
  metadata: { title: 'Poster shared draft' },
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function props(documentType: 'look' | 'poster' = 'look') {
  return {
    documentType,
    onClose: vi.fn(),
    onMediaSelected: vi.fn(),
    onDocumentTypeChange: vi.fn(),
    onBlankStart: vi.fn(),
  };
}

function button(tree: TestRenderer.ReactTestRenderer, label: string) {
  return tree.root.findByProps({ accessibilityLabel: label });
}

describe('CreatorEntryScreen shared draft recovery', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.listInvitations.mockResolvedValue([]);
  });
  afterEach(() => vi.resetAllMocks());

  it('shows a retry after shared draft loading fails and recovers the list on retry', async () => {
    mocks.listDocuments.mockRejectedValueOnce(new Error('offline'));
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<CreatorEntryScreen {...props()} />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(button(tree, 'Open drafts')).toBeDefined();
    act(() => button(tree, 'Open drafts').props.onPress());
    expect(tree.root.findAllByProps({ accessibilityRole: 'alert' })).toHaveLength(1);

    mocks.listDocuments.mockResolvedValueOnce([lookDraft]);
    await act(async () => {
      button(tree, 'Retry loading shared drafts').props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(button(tree, 'Resume Look shared draft draft')).toBeDefined();
    act(() => tree.unmount());
  });

  it('opens the full draft library from the capture drafts sheet', async () => {
    mocks.listDocuments.mockResolvedValue([lookDraft]);
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<CreatorEntryScreen {...props()} />);
      await Promise.resolve();
      await Promise.resolve();
    });

    act(() => button(tree, 'Open drafts').props.onPress());
    act(() => button(tree, 'See all drafts').props.onPress());

    expect(mocks.navigate).toHaveBeenCalledWith('CreatorDraftList');
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Close drafts' })).toHaveLength(0);
    act(() => tree.unmount());
  });

  it('ignores a delayed list response from the previous document type', async () => {
    const oldResponse = deferred<typeof lookDraft[]>();
    mocks.listDocuments.mockReturnValueOnce(oldResponse.promise).mockResolvedValue([posterDraft]);
    let tree!: TestRenderer.ReactTestRenderer;
    const initialProps = props('look');
    await act(async () => {
      tree = TestRenderer.create(<CreatorEntryScreen {...initialProps} />);
      await Promise.resolve();
    });
    await act(async () => {
      tree.update(<CreatorEntryScreen {...props('poster')} />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    act(() => button(tree, 'Open drafts').props.onPress());
    expect(button(tree, 'Resume Poster shared draft draft')).toBeDefined();
    await act(async () => {
      oldResponse.resolve([lookDraft]);
      await oldResponse.promise;
    });

    expect(button(tree, 'Resume Poster shared draft draft')).toBeDefined();
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Resume Look shared draft draft' })).toHaveLength(0);
    act(() => tree.unmount());
  });

  it('does not open a delayed shared draft after the composer type changes', async () => {
    mocks.listDocuments.mockResolvedValue([lookDraft]);
    const fetchResponse = deferred<{ documentJson: object; lockVersion: number; documentHash: string; headRevision: number; collaboratorRole: string }>();
    mocks.fetchDocument.mockReturnValue(fetchResponse.promise);
    let tree!: TestRenderer.ReactTestRenderer;
    const initialProps = props('look');
    await act(async () => {
      tree = TestRenderer.create(<CreatorEntryScreen {...initialProps} />);
      await Promise.resolve();
      await Promise.resolve();
    });
    act(() => button(tree, 'Open drafts').props.onPress());
    await act(async () => {
      button(tree, 'Resume Look shared draft draft').props.onPress();
      await Promise.resolve();
    });

    await act(async () => {
      tree.update(<CreatorEntryScreen {...props('poster')} />);
      await Promise.resolve();
    });
    await act(async () => {
      fetchResponse.resolve({
        documentJson: { id: 'look-doc', type: 'look', pages: [], canvas: {}, metadata: {} },
        lockVersion: 1,
        documentHash: 'hash',
        headRevision: 1,
        collaboratorRole: 'editor',
      });
      await fetchResponse.promise;
      await Promise.resolve();
    });

    expect(mocks.setDocument).not.toHaveBeenCalled();
    expect(initialProps.onBlankStart).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });
});

describe('CreatorEntryScreen visual-search fallback', () => {
  it('uses the canonical capture mode in the same render and keeps search transient', async () => {
    const entryProps = props('look');
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<CreatorEntryScreen {...entryProps} />);
      await Promise.resolve();
    });

    const modeSwitch = () => tree.root.findAll((node) => (node.type as unknown) === 'CreatorModeSwitch')[0];
    act(() => modeSwitch().props.onModeChange('poster'));
    expect(entryProps.onDocumentTypeChange).toHaveBeenCalledWith('poster');
    expect(modeSwitch().props.mode).toBe('look');

    // Do not await passive effects: the updated owner prop must drive the
    // camera and selector immediately after this commit.
    act(() => tree.update(<CreatorEntryScreen {...entryProps} documentType="poster" />));

    expect(modeSwitch().props.mode).toBe('poster');
    expect(tree.root.findAll((node) => (node.type as unknown) === 'CreatorCamera')[0].props.mode).toBe('poster');
    act(() => modeSwitch().props.onModeChange('visual-search'));
    expect(modeSwitch().props.mode).toBe('visual-search');

    act(() => tree.update(<CreatorEntryScreen {...entryProps} documentType="poster" />));
    expect(modeSwitch().props.mode).toBe('visual-search');
    act(() => tree.update(<CreatorEntryScreen {...entryProps} documentType="look" />));
    expect(modeSwitch().props.mode).toBe('look');
    act(() => tree.update(<CreatorEntryScreen {...entryProps} documentType="poster" />));
    expect(modeSwitch().props.mode).toBe('poster');
    act(() => tree.unmount());
  });

  it('seeds captured media into the editor when the host has no search handler', async () => {
    const entryProps = props();
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<CreatorEntryScreen {...entryProps} />);
      await Promise.resolve();
    });

    act(() => {
      tree.root.findAll((node) => (node.type as unknown) === 'CreatorModeSwitch')[0]
        .props.onModeChange('visual-search');
    });
    const captured = { id: 'capture-1', uri: 'file:///capture.jpg', kind: 'image' as const };
    act(() => {
      tree.root.findAll((node) => (node.type as unknown) === 'CreatorCamera')[0]
        .props.onCaptureBatch([captured]);
    });

    expect(entryProps.onMediaSelected).toHaveBeenCalledWith([captured], undefined);
    act(() => tree.unmount());
  });
});
