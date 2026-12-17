/**
 * MoodboardSourcePicker — the Looks tab's two lanes (looks-backlog item 4).
 *
 * The Looks tab curates from two pools behind one quiet sub-switcher:
 * "Yours" (the author's own published catalogue — the wave-45 sort=recent
 * lane) and "Saved" (GET /looks?saved=true — the looks the user saved from
 * other creators). What is locked here:
 *   - each lane fetches lazily, on first visit to its rail — opening the
 *     Looks tab never pays for the other lane;
 *   - the Yours lane asks for the author's own published looks, newest
 *     first; the Saved lane asks for the saved lane and nothing else;
 *   - a saved look tile adds through the same verified add path as an own
 *     look (addItemToMoodboard({ source: 'look', lookId })) — the board's
 *     backend gate decides visibility, the picker never pre-judges;
 *   - each lane keeps its own honest empty and error states.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchLooks: vi.fn(),
  addItem: vi.fn(),
}));

vi.mock('../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222' }) }),
}));
vi.mock('../../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), selection: vi.fn(), error: vi.fn(), warning: vi.fn(), medium: vi.fn() }),
}));
vi.mock('../../hooks/useConnectivity', () => ({ useConnectivity: () => ({ isOffline: false }) }));
vi.mock('../../store/useStore', () => ({
  useStore: (selector: (state: { currentUser: { id: string } | null }) => unknown) =>
    selector({ currentUser: { id: 'user-1' } }),
}));
vi.mock('../../services/looksApi', () => ({
  fetchLooksFromApi: (...args: unknown[]) => mocks.fetchLooks(...args),
}));
vi.mock('../../services/moodboardApi', () => ({
  addItemToMoodboard: (...args: unknown[]) => mocks.addItem(...args),
}));
vi.mock('../CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../../creator/tools/MediaBrowser', () => ({ MediaBrowserSheet: () => null }));
vi.mock('./MoodboardImportTray', () => ({ MoodboardImportTray: () => null }));
// The skeleton shimmer's gradient reaches RN's processColor, which the
// react-native-web harness does not export — the same stand-in the
// discovery media-states family uses.
vi.mock('expo-linear-gradient', () => {
  const React = require('react');
  return { LinearGradient: (props: unknown) => React.createElement('LinearGradient', props) };
});
// The gesture-handler ScrollView the real rail wraps has no gesture system in
// Node (the shared harness models detectors, not scroll views), so the rail
// is stubbed as a children-passing host — the look tiles inside remain
// reachable, which is what these tests press.
vi.mock('../HorizontalRail', async () => {
  const React = await import('react');
  return {
    HorizontalRail: React.forwardRef((props: Record<string, unknown>, _ref: unknown) =>
      React.createElement('HorizontalRail', null, props.children as React.ReactNode)),
  };
});
// This file asserts on the words a person reads, so it reads them out of the
// English bundle the app loads — not out of the component source.
vi.mock('../../i18n/useAppTranslation', async () => {
  const { appTranslationWithEnglish } = await import('../../__tests__/helpers/englishCopy');
  return appTranslationWithEnglish();
});

import { MoodboardSourcePicker } from './MoodboardSourcePicker';
import type { MoodboardItem } from '../../services/moodboardApi';
import type { MoodboardImportController } from './useMoodboardImport';

const BOARD = 'board-7';

function lookFixture(id: string, title: string) {
  return {
    id,
    creatorId: id === 'look-own' ? 'user-1' : 'user-2',
    creator: { id: id === 'look-own' ? 'user-1' : 'user-2', username: null, avatar: null },
    title,
    caption: '',
    mediaUrl: `https://example.test/${id}.jpg`,
    posterUrl: null,
    mediaType: 'image' as const,
    visibility: 'public' as const,
    status: 'published' as const,
    createdAt: '2026-01-01T00:00:00.000Z',
    tags: [],
    likeCount: 0,
    commentCount: 0,
    saveCount: 0,
    likedByViewer: false,
    savedByViewer: false,
  };
}

const importHook: MoodboardImportController = {
  jobs: [],
  retry: vi.fn(),
  dismiss: vi.fn(),
  enqueue: vi.fn(),
};

function renderPicker(overrides: Partial<React.ComponentProps<typeof MoodboardSourcePicker>> = {}) {
  const onItemAdded = vi.fn().mockResolvedValue(true);
  const pickerItems: MoodboardItem[] = [];
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <MoodboardSourcePicker
        moodboardId={BOARD}
        pickerItems={pickerItems}
        onAddListing={vi.fn()}
        importHook={importHook}
        onItemAdded={onItemAdded}
        {...overrides}
      />,
    );
  });
  return { tree, onItemAdded };
}

const isTextHost = (node: TestRenderer.ReactTestInstance) =>
  (node.type as unknown as string) === 'Text';

function labels(tree: TestRenderer.ReactTestRenderer): string[] {
  return tree.root.findAll(isTextHost).map((node) => String(node.props.children));
}

/** Press the control that renders this label, the way a person would. */
function pressLabel(tree: TestRenderer.ReactTestRenderer, label: string) {
  const labelNode = tree.root.findAll(isTextHost).find((node) => String(node.props.children) === label);
  if (!labelNode) throw new Error(`no control labelled "${label}" (labels: ${labels(tree).join(', ')})`);
  let node: TestRenderer.ReactTestInstance | null = labelNode;
  while (node && typeof node.props?.onPress !== 'function') node = node.parent;
  if (!node) throw new Error(`control "${label}" has no press handler`);
  act(() => { node!.props.onPress(); });
}

/** The look tile whose a11y label names this look — a tile renders the
 *  cover only, so its identity is the label it announces. */
function tileFor(tree: TestRenderer.ReactTestRenderer, title: string) {
  return tree.root
    .findAll(
      (node) =>
        node.props?.accessibilityLabel === `Add look ${title} to moodboard`,
    )
    .find((node) => typeof node.props?.onPress === 'function');
}

/** Press the look tile whose a11y label names this look. */
function pressLookTile(tree: TestRenderer.ReactTestRenderer, title: string) {
  const tile = tileFor(tree, title);
  if (!tile) throw new Error(`no look tile labelled "${title}"`);
  act(() => { tile.props.onPress(); });
}

const flush = () => act(async () => { await Promise.resolve(); });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.fetchLooks.mockResolvedValue({ items: [], nextCursor: null });
});

describe('MoodboardSourcePicker — Looks tab lanes', () => {
  it('fetches nothing until the Looks tab is opened, then only the Yours lane', async () => {
    const { tree } = renderPicker();
    expect(mocks.fetchLooks).not.toHaveBeenCalled();

    await act(async () => { pressLabel(tree, 'Looks'); await flush(); });
    expect(mocks.fetchLooks).toHaveBeenCalledTimes(1);
    const call = mocks.fetchLooks.mock.calls[0][0] as Record<string, unknown>;
    // The author's own published catalogue, newest first — the picker's
    // order is the catalogue's order, not the discovery rank.
    expect(call).toMatchObject({ creatorId: 'user-1', status: 'published', sort: 'recent' });
    expect(call.saved).toBeUndefined();
    // The Saved lane is not paid for until it is visited — the sub-switcher
    // offers it, but no saved-lane request has gone out.
    expect(
      mocks.fetchLooks.mock.calls.some((c) => (c[0] as { saved?: boolean }).saved === true),
    ).toBe(false);
  });

  it('the Saved lane fetches the saved lane on first visit and renders its looks', async () => {
    mocks.fetchLooks.mockImplementation(async (options: { saved?: boolean }) =>
      options?.saved
        ? { items: [lookFixture('look-saved', 'Saved by Aya')], nextCursor: null }
        : { items: [lookFixture('look-own', 'My own look')], nextCursor: null },
    );
    const { tree } = renderPicker();

    await act(async () => { pressLabel(tree, 'Looks'); await flush(); });
    expect(tileFor(tree, 'My own look')).toBeDefined();

    await act(async () => { pressLabel(tree, 'Saved'); await flush(); });
    const savedCall = mocks.fetchLooks.mock.calls.find(
      (call) => (call[0] as { saved?: boolean }).saved === true,
    );
    expect(savedCall).toBeDefined();
    expect(savedCall![0]).toMatchObject({ saved: true });
    expect((savedCall![0] as Record<string, unknown>).creatorId).toBeUndefined();
    expect((savedCall![0] as Record<string, unknown>).status).toBeUndefined();
    expect((savedCall![0] as Record<string, unknown>).sort).toBeUndefined();
    expect(tileFor(tree, 'Saved by Aya')).toBeDefined();
  });

  it('a saved look tile adds through the same verified add path as an own look', async () => {
    mocks.fetchLooks.mockResolvedValue({ items: [lookFixture('look-saved', 'Saved by Aya')], nextCursor: null });
    mocks.addItem.mockResolvedValue({ id: 'item-new' });
    const { tree, onItemAdded } = renderPicker();

    await act(async () => { pressLabel(tree, 'Looks'); await flush(); });
    await act(async () => { pressLabel(tree, 'Saved'); await flush(); });
    await act(async () => {
      pressLookTile(tree, 'Saved by Aya');
      await flush();
    });

    expect(mocks.addItem).toHaveBeenCalledWith(BOARD, { source: 'look', lookId: 'look-saved' });
    expect(onItemAdded).toHaveBeenCalled();
  });

  it('the Saved lane renders an honest empty state', async () => {
    const { tree } = renderPicker();
    await act(async () => { pressLabel(tree, 'Looks'); await flush(); });
    await act(async () => { pressLabel(tree, 'Saved'); await flush(); });
    expect(labels(tree)).toContain('No saved looks');
  });

  it('the Saved lane renders its own error state and retries the saved lane', async () => {
    // Only the saved lane fails — the Yours lane stays healthy, so the
    // error shown belongs to the lane that was visited.
    mocks.fetchLooks.mockImplementation(async (options: { saved?: boolean }) => {
      if (options?.saved) throw new Error('offline');
      return { items: [lookFixture('look-own', 'My own look')], nextCursor: null };
    });
    const { tree } = renderPicker();
    await act(async () => { pressLabel(tree, 'Looks'); await flush(); });
    await act(async () => { pressLabel(tree, 'Saved'); await flush(); });
    expect(labels(tree)).toContain('Couldn’t load your saved looks');

    mocks.fetchLooks.mockImplementation(async () => ({
      items: [lookFixture('look-saved', 'Saved by Aya')],
      nextCursor: null,
    }));
    await act(async () => { pressLabel(tree, 'Retry'); await flush(); });
    const retryCall = mocks.fetchLooks.mock.calls.find(
      (call) => (call[0] as { saved?: boolean }).saved === true,
    );
    expect(retryCall).toBeDefined();
    expect(tileFor(tree, 'Saved by Aya')).toBeDefined();
  });

  it('the Yours lane keeps its own error state distinct from the Saved lane', async () => {
    mocks.fetchLooks.mockRejectedValueOnce(new Error('offline'));
    const { tree } = renderPicker();
    await act(async () => { pressLabel(tree, 'Looks'); await flush(); });
    expect(labels(tree)).toContain('Couldn’t load your looks');
    expect(labels(tree)).not.toContain('Couldn’t load your saved looks');
  });
});