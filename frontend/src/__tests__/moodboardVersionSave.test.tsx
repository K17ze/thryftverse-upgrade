/**
 * MoodboardVersionHistorySheet — the Save-version affordance and the
 * localised source vocabulary (wave 87, item 2).
 *
 * Before this wave the history table could never fill: createMoodboardVersion
 * had zero production callers, so the sheet only ever listed restore-generated
 * rows (which require a version to exist — chicken and egg). What is locked
 * here:
 *   - the Save-version action is the sheet's one manual checkpoint entry,
 *     offered to owner/editor (the server's create is owner/editor-gated) and
 *     not to viewers — a control that can only fail is not offered (§13);
 *   - saving snapshots through the real endpoint and refreshes the list —
 *     the new row appearing IS the feedback (S1);
 *   - a failed save states itself inline; nothing claims a version that was
 *     not written (§11);
 *   - the server's source vocabulary ('manual' / 'auto' / 'restore') renders
 *     through the catalogue — auto-checkpoints (first publish, pre-restore)
 *     are new at scale and must not ship as raw server strings.
 *
 * FormSheet/AnimatedPressable/AppIcon/ConfirmationSheet are stubbed: the
 * contract is the action wiring and the list — not the sheet chrome.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchVersions: vi.fn(),
  createVersion: vi.fn(),
  restoreVersion: vi.fn(),
  pinVersion: vi.fn(),
  formSheetProps: [] as Array<Record<string, any>>,
  onRestored: vi.fn(),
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
vi.mock('../components/sheets/FormSheet', () => ({
  FormSheet: (props: Record<string, any>) => {
    mocks.formSheetProps.push(props);
    return <>{props.visible ? props.children : null}</>;
  },
}));
vi.mock('../components/ConfirmationSheet', () => ({
  ConfirmationSheet: () => null,
}));
vi.mock('../components/AnimatedPressable', () => ({
  // The component instance carries the press contract (onPress,
  // accessibilityLabel, disabled) for the tree assertions; the
  // worklet runtime is not what these sheets are about.
  AnimatedPressable: (props: Record<string, any>) => <>{props.children}</>,
}));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../services/moodboardApi', () => ({
  fetchMoodboardVersions: (...args: unknown[]) => mocks.fetchVersions(...args),
  createMoodboardVersion: (...args: unknown[]) => mocks.createVersion(...args),
  restoreMoodboardVersion: (...args: unknown[]) => mocks.restoreVersion(...args),
  pinMoodboardVersion: (...args: unknown[]) => mocks.pinVersion(...args),
}));
vi.mock('../i18n/useAppTranslation', async () => {
  const { appTranslationWithEnglish } = await import('./helpers/englishCopy');
  return appTranslationWithEnglish();
});

import { MoodboardVersionHistorySheet } from '../components/MoodboardVersionHistorySheet';
import type { MoodboardVersion } from '../services/moodboardApi';

function versionFixture(overrides: Partial<MoodboardVersion> = {}): MoodboardVersion {
  return {
    id: 'v1',
    boardId: 'board-1',
    revision: 3,
    label: null,
    source: 'manual',
    isPinned: false,
    createdAt: '2026-01-02T00:00:00.000Z',
    createdBy: 'owner-1',
    ...overrides,
  } as MoodboardVersion;
}

function renderSheet(canSaveVersion?: boolean) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <MoodboardVersionHistorySheet
        visible
        onDismiss={vi.fn()}
        moodboardId="board-1"
        isOwner
        canSaveVersion={canSaveVersion}
        onRestored={mocks.onRestored}
      />,
    );
  });
  return tree;
}

const latestFormSheet = () => mocks.formSheetProps[mocks.formSheetProps.length - 1];

const isTextHost = (node: TestRenderer.ReactTestInstance) =>
  (node.type as unknown as string) === 'Text';

const textOf = (tree: TestRenderer.ReactTestRenderer): string[] => {
  const out: string[] = [];
  const collect = (value: unknown) => {
    if (typeof value === 'string' || typeof value === 'number') out.push(String(value));
    else if (Array.isArray(value)) value.forEach(collect);
  };
  for (const node of tree.root.findAll(isTextHost)) collect(node.props.children);
  return out;
};

describe('MoodboardVersionHistorySheet — Save version (wave 87)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.formSheetProps = [];
    mocks.fetchVersions.mockResolvedValue([versionFixture()]);
  });

  it('the action is offered to owner/editor and not to viewers', () => {
    renderSheet(true);
    expect(latestFormSheet().rightAction).toBeTruthy();
    expect(latestFormSheet().rightAction.label).toBe('Save version');

    renderSheet(false);
    expect(latestFormSheet().rightAction).toBeUndefined();

    renderSheet(undefined);
    expect(latestFormSheet().rightAction).toBeUndefined();
  });

  it('saving snapshots through the endpoint and refreshes the list — the new row is the feedback', async () => {
    mocks.createVersion.mockResolvedValue(versionFixture({ id: 'v2', revision: 4 }));
    mocks.fetchVersions.mockResolvedValue([
      versionFixture({ id: 'v1', revision: 3 }),
      versionFixture({ id: 'v2', revision: 4 }),
    ]);
    const tree = renderSheet(true);
    await act(async () => { await Promise.resolve(); });

    act(() => { latestFormSheet().rightAction.onPress(); });
    await act(async () => { await Promise.resolve(); });

    expect(mocks.createVersion).toHaveBeenCalledWith('board-1');
    // The list re-read — the new version renders. (The revision glyph and
    // number are separate JSX children; joined tight they read "r4".)
    expect(mocks.fetchVersions).toHaveBeenCalledTimes(2);
    expect(textOf(tree).join('')).toContain('r4');
  });

  it('a failed save states itself inline — no fabricated version', async () => {
    mocks.createVersion.mockRejectedValue(new Error('boom'));
    const tree = renderSheet(true);
    await act(async () => { await Promise.resolve(); });

    act(() => { latestFormSheet().rightAction.onPress(); });
    await act(async () => { await Promise.resolve(); });

    expect(textOf(tree).join(' ')).toContain("Couldn't save the version.");
    // The list still shows only the original version.
    expect(textOf(tree).join('')).toContain('r3');
  });

  it('the server\'s source vocabulary renders through the catalogue', async () => {
    mocks.fetchVersions.mockResolvedValue([
      versionFixture({ id: 'v-auto', revision: 5, source: 'auto' }),
      versionFixture({ id: 'v-restore', revision: 6, source: 'restore' }),
    ]);
    const tree = renderSheet(false);
    await act(async () => { await Promise.resolve(); });
    const text = textOf(tree).join(' ');
    expect(text).toContain('Automatic');
    expect(text).toContain('Restored');
    expect(text).not.toContain('>auto<');
  });
});