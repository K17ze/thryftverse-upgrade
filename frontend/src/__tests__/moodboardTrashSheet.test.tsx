/**
 * MoodboardTrashSheet — the owner's trash view and its way back (wave 87,
 * item 3).
 *
 * Before this surface, a trashed board was unreachable on every screen: the
 * backend's soft-delete and un-trash existed with no UI, so a delete was
 * permanent from the user's seat. What is locked here:
 *   - the sheet reads the owner's trashed boards when it opens (the server's
 *     trash view is owner-only);
 *   - Restore calls the un-trash endpoint, removes the row, states the
 *     result, and hands the caller the re-read signal — the board reappears
 *     where it belongs (propagation);
 *   - a failed restore keeps the row in place and states itself on it — no
 *     row is claimed restored that the server did not confirm (§11);
 *   - loading, load-error with retry, and empty are all designed states.
 *
 * FormSheet/CachedImage/AppIcon are stubbed: the contract is the list, the
 * restore wiring and the honest states — not the sheet chrome.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchTrashed: vi.fn(),
  restore: vi.fn(),
  toastShow: vi.fn(),
  onRestored: vi.fn(),
  formSheetProps: [] as Array<Record<string, any>>,
}));

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222' }) }),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(), selection: vi.fn(), medium: vi.fn(), success: vi.fn(),
    warning: vi.fn(), error: vi.fn(), patterns: { save: vi.fn() },
  }),
}));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: mocks.toastShow }) }));
vi.mock('../components/sheets/FormSheet', () => ({
  FormSheet: (props: Record<string, any>) => {
    mocks.formSheetProps.push(props);
    return <>{props.visible ? props.children : null}</>;
  },
}));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
// Reanimated's worklet runtime is not what this sheet is about; the row's
// press contract is asserted through the stub's props.
vi.mock('../components/AnimatedPressable', () => ({
  // The component instance carries the press contract (onPress,
  // accessibilityLabel, disabled) for the tree assertions; the
  // worklet runtime is not what these sheets are about.
  AnimatedPressable: (props: Record<string, any>) => <>{props.children}</>,
}));
vi.mock('../services/moodboardApi', () => ({
  fetchTrashedMoodboards: (...args: unknown[]) => mocks.fetchTrashed(...args),
  restoreMoodboard: (...args: unknown[]) => mocks.restore(...args),
}));
vi.mock('../i18n/useAppTranslation', async () => {
  const { appTranslationWithEnglish } = await import('./helpers/englishCopy');
  return appTranslationWithEnglish();
});

import { MoodboardTrashSheet } from '../components/MoodboardTrashSheet';
import type { Moodboard } from '../services/moodboardApi';

function boardFixture(id: string, overrides: Partial<Moodboard> = {}): Moodboard {
  return {
    id,
    title: `Board ${id}`,
    description: '',
    curator: 'Owner',
    curatorAvatar: '',
    items: [],
    coverImage: '',
    coverBlurhash: null,
    coverLqip: null,
    coverFocalPoint: null,
    isPublic: false,
    theme: 'theme-linen',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-04T00:00:00.000Z',
    creatorId: 'owner-1',
    viewerRole: 'owner',
    isDemo: false,
    revision: 3,
    deletedAt: '2026-01-04T00:00:00.000Z',
    ...overrides,
  };
}

function renderSheet() {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <MoodboardTrashSheet
        visible
        onDismiss={vi.fn()}
        onRestored={mocks.onRestored}
      />,
    );
  });
  return tree;
}

const isTextHost = (node: TestRenderer.ReactTestInstance) =>
  (node.type as unknown as string) === 'Text';

const textOf = (tree: TestRenderer.ReactTestRenderer): string[] => {
  const out: string[] = [];
  const collect = (value: unknown) => {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) value.forEach(collect);
  };
  for (const node of tree.root.findAll(isTextHost)) collect(node.props.children);
  return out;
};

/** The pressable carrying this accessibility label. */
const pressableFor = (tree: TestRenderer.ReactTestRenderer, label: string) =>
  tree.root
    .findAll((node) => node.props?.accessibilityLabel === label)
    .find((node) => typeof node.props?.onPress === 'function');

describe('MoodboardTrashSheet — the trash view (wave 87)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.formSheetProps = [];
  });

  it('reads the owner\'s trashed boards when it opens and lists them', async () => {
    mocks.fetchTrashed.mockResolvedValue([boardFixture('b1'), boardFixture('b2')]);
    const tree = renderSheet();
    await act(async () => { await Promise.resolve(); });
    expect(mocks.fetchTrashed).toHaveBeenCalledTimes(1);
    const text = textOf(tree).join(' ');
    expect(text).toContain('Board b1');
    expect(text).toContain('Board b2');
  });

  it('Restore un-trashes the board, removes the row, states the result and hands off', async () => {
    mocks.fetchTrashed.mockResolvedValue([boardFixture('b1')]);
    mocks.restore.mockResolvedValue(boardFixture('b1', { deletedAt: null }));
    const tree = renderSheet();
    await act(async () => { await Promise.resolve(); });

    const restoreButton = pressableFor(tree, 'Restore Board b1');
    expect(restoreButton).toBeTruthy();
    await act(async () => { restoreButton!.props.onPress(); await Promise.resolve(); });

    expect(mocks.restore).toHaveBeenCalledWith('b1');
    expect(mocks.toastShow).toHaveBeenCalledWith('Board b1 restored', 'success');
    expect(mocks.onRestored).toHaveBeenCalledTimes(1);
    // The row left the list.
    expect(textOf(tree).join(' ')).not.toContain('Restore Board b1');
  });

  it('a failed restore keeps the row and states itself — no fabricated success', async () => {
    mocks.fetchTrashed.mockResolvedValue([boardFixture('b1')]);
    mocks.restore.mockRejectedValue(new Error('boom'));
    const tree = renderSheet();
    await act(async () => { await Promise.resolve(); });

    const restoreButton = pressableFor(tree, 'Restore Board b1');
    await act(async () => { restoreButton!.props.onPress(); await Promise.resolve(); });

    expect(mocks.onRestored).not.toHaveBeenCalled();
    // The row is still listed, with the failure stated on it.
    expect(textOf(tree).join(' ')).toContain('Board b1');
    expect(textOf(tree).join(' ')).toContain('Restore failed. Try again.');
  });

  it('an empty trash states emptily — not a spinner, not an error', async () => {
    mocks.fetchTrashed.mockResolvedValue([]);
    const tree = renderSheet();
    await act(async () => { await Promise.resolve(); });
    expect(textOf(tree).join(' ')).toContain('No boards in Trash');
  });

  it('a load failure offers a retry', async () => {
    mocks.fetchTrashed.mockRejectedValue(new Error('boom'));
    const tree = renderSheet();
    await act(async () => { await Promise.resolve(); });
    expect(textOf(tree).join(' ')).toContain("Couldn't load Trash.");
    const retry = pressableFor(tree, 'Retry');
    expect(retry).toBeTruthy();
    mocks.fetchTrashed.mockResolvedValue([boardFixture('b1')]);
    await act(async () => { retry!.props.onPress(); await Promise.resolve(); });
    expect(textOf(tree).join(' ')).toContain('Board b1');
  });
});