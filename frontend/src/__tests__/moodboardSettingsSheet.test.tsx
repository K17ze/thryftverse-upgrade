/**
 * MoodboardSettingsSheet + handleBoardSettingsSave — the board-metadata
 * contract (wave 82, item 2).
 *
 * Before this surface existed, every board was created 'Untitled' and stayed
 * private forever on native: the backend supports title/description/visibility
 * (the board.update op), but the editor had no settings surface.
 *
 * What is locked here:
 *   - the draft seeds from the board's SERVER truth each time the sheet opens
 *     — the visibility control reflects the board's real value, never a
 *     local default (a private board opens on Private);
 *   - an unchanged board offers no Save, and an empty name offers no Save —
 *     the server rejects both, so a control that can only fail is not
 *     offered (§13 truthful disabled states);
 *   - Save hands the draft to the editor's canonical op path, which submits
 *     ONE atomic `board.update` op carrying ONLY the changed fields — the
 *     subset grammar the backend endpoint applies (moodboards.ts
 *     board.update handler: title/description/theme/visibility, empty
 *     payload is a 400);
 *   - the sheet dismisses only on a persisted or durably-queued outcome;
 *     a conflict/forbidden/failed outcome keeps the draft and states the
 *     failure — no fabricated success (§11, §37.7);
 *   - the editor's permission gate owns the entry (locked in
 *     moodboardEditorHeaderActions.test.tsx — the title press); this file
 *     covers the sheet itself and the op payload.
 *
 * FormSheet is stubbed as a prop-capturing shell: the sheet's contract is
 * draft state, Save gating and the op payload — not the sheet chrome (its
 * own family covers that).
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  hapticError: vi.fn(),
  formSheetProps: [] as Array<Record<string, any>>,
  submitBoardOps: vi.fn(),
  setMoodboard: vi.fn(),
  confirmSheetProps: [] as Array<Record<string, any>>,
}));

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222' }) }),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(), selection: vi.fn(), medium: vi.fn(), success: vi.fn(),
    warning: vi.fn(), error: mocks.hapticError,
  }),
}));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../components/sheets/FormSheet', () => ({
  FormSheet: (props: Record<string, any>) => {
    mocks.formSheetProps.push(props);
    return <>{props.visible ? props.children : null}</>;
  },
}));
// The delete confirmation is a prop-capturing shell: the contract is the
// gating and the onDelete hand-off — not the confirm chrome (its own family
// covers that).
vi.mock('../components/ConfirmationSheet', () => ({
  ConfirmationSheet: (props: Record<string, any>) => {
    mocks.confirmSheetProps.push(props);
    return <>{props.visible ? props.children : null}</>;
  },
}));
vi.mock('../i18n/useAppTranslation', async () => {
  const { appTranslationWithEnglish } = await import('./helpers/englishCopy');
  return appTranslationWithEnglish();
});
// The mutation module imports the storage layer at module scope; the native
// op-sqlite binding cannot load in the unit harness. This file asserts the op
// PAYLOAD through the injected submitBoardOps spy, so the outbox internals are
// out of scope here (moodboardAtomicBatch covers them against a fake DB).
vi.mock('../storage/db', () => ({
  isDbAvailable: () => false,
  getDb: async () => null,
}));

import { MoodboardSettingsSheet } from '../components/MoodboardSettingsSheet';
import { useMoodboardMutations, type BoardSettingsDraft } from '../components/moodboard/useMoodboardMutations';
import type { SubmitBoardOpsOutcome } from '../components/moodboard/useMoodboardBoard';
import type { Moodboard } from '../services/moodboardApi';

const OWNER = 'owner-1';

function boardFixture(overrides: Partial<Moodboard> = {}): Moodboard {
  return {
    id: 'board-1',
    title: 'Summer capsule',
    description: 'Linen, denim and one red shoe.',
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
    updatedAt: '2026-01-02T00:00:00.000Z',
    creatorId: OWNER,
    viewerRole: 'owner',
    isDemo: false,
    revision: 3,
    deletedAt: null,
    ...overrides,
  };
}

// ── Sheet chrome readers ───────────────────────────────────────────────

const latestFormSheet = () => mocks.formSheetProps[mocks.formSheetProps.length - 1];

function pressA11y(tree: TestRenderer.ReactTestRenderer, label: string) {
  const control = tree.root
    .findAll((node) => node.props?.accessibilityLabel === label)
    .find((node) => typeof node.props?.onPress === 'function');
  if (!control) {
    throw new Error(`no control labelled "${label}"`);
  }
  act(() => { control.props.onPress(); });
}

const isSelected = (tree: TestRenderer.ReactTestRenderer, label: string) => {
  const node = tree.root.findAll((n) => n.props?.accessibilityLabel === label)[0];
  return Boolean(node?.props?.accessibilityState?.selected);
};

const isTextHost = (node: TestRenderer.ReactTestInstance) =>
  (node.type as unknown as string) === 'Text';

/** Every string the rendered tree would show a reader, in order. */
function textOf(tree: TestRenderer.ReactTestRenderer): string[] {
  const out: string[] = [];
  const collect = (value: unknown) => {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) value.forEach(collect);
  };
  for (const node of tree.root.findAll(isTextHost)) {
    collect(node.props.children);
  }
  return out;
}

const isTextInputHost = (node: TestRenderer.ReactTestInstance) =>
  (node.type as unknown as string) === 'TextInput';

const textInputs = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll(isTextInputHost);

function renderSheet(
  moodboard: Moodboard,
  overrides: Partial<React.ComponentProps<typeof MoodboardSettingsSheet>> = {},
) {
  let tree!: TestRenderer.ReactTestRenderer;
  const props: React.ComponentProps<typeof MoodboardSettingsSheet> = {
    visible: true,
    onDismiss: vi.fn(),
    moodboard,
    onSave: vi.fn().mockResolvedValue('applied'),
    ...overrides,
  };
  act(() => {
    tree = TestRenderer.create(<MoodboardSettingsSheet {...props} />);
  });
  return { tree, props };
}

function setTextInput(tree: TestRenderer.ReactTestRenderer, index: number, value: string) {
  const input = textInputs(tree)[index];
  act(() => { input.props.onChangeText(value); });
}

// ── Sheet contract ─────────────────────────────────────────────────────

describe('MoodboardSettingsSheet — server truth, honest Save', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.formSheetProps = [];
    mocks.confirmSheetProps = [];
  });

  it('seeds the draft from the board\'s real state — a private board opens on Private, name and description pre-filled', () => {
    const { tree } = renderSheet(boardFixture());
    // The visibility control reflects the board's REAL value — not a default.
    expect(isSelected(tree, 'Private')).toBe(true);
    expect(isSelected(tree, 'Public')).toBe(false);
    const inputs = textInputs(tree);
    expect(inputs[0].props.value).toBe('Summer capsule');
    expect(inputs[1].props.value).toBe('Linen, denim and one red shoe.');
    // Unchanged board → nothing to persist → no Save.
    expect(latestFormSheet().rightAction.disabled).toBe(true);
  });

  it('a public board opens on Public — the seed follows the row, never a constant', () => {
    const { tree } = renderSheet(boardFixture({ isPublic: true }));
    expect(isSelected(tree, 'Public')).toBe(true);
    expect(latestFormSheet().rightAction.disabled).toBe(true);
  });

  it('an unchanged board offers no Save — an op with an empty payload is a guaranteed 400', () => {
    const { tree, props } = renderSheet(boardFixture());
    act(() => { latestFormSheet().rightAction.onPress(); });
    expect(props.onSave).not.toHaveBeenCalled();
  });

  it('an empty name offers no Save — the server rejects one', () => {
    const { tree, props } = renderSheet(boardFixture());
    setTextInput(tree, 0, '   ');
    expect(latestFormSheet().rightAction.disabled).toBe(true);
    act(() => { latestFormSheet().rightAction.onPress(); });
    expect(props.onSave).not.toHaveBeenCalled();
  });

  it('toggling visibility enables Save and hands the draft to onSave; a persisted outcome dismisses', async () => {
    const { tree, props } = renderSheet(boardFixture());
    pressA11y(tree, 'Public');
    expect(isSelected(tree, 'Public')).toBe(true);
    expect(latestFormSheet().rightAction.disabled).toBe(false);
    await act(async () => { await latestFormSheet().rightAction.onPress(); });
    expect(props.onSave).toHaveBeenCalledWith({
      title: 'Summer capsule',
      description: 'Linen, denim and one red shoe.',
      isPublic: true,
    });
    expect(props.onDismiss).toHaveBeenCalled();
  });

  it('a conflict keeps the sheet open with the failure stated — no success claim', async () => {
    const onSave = vi.fn().mockResolvedValue('conflict');
    const { tree, props } = renderSheet(boardFixture(), { onSave });
    pressA11y(tree, 'Public');
    await act(async () => { await latestFormSheet().rightAction.onPress(); });
    expect(props.onDismiss).not.toHaveBeenCalled();
    expect(mocks.hapticError).toHaveBeenCalled();
    expect(textOf(tree).join(' ')).toContain('Changes weren’t saved. Try again.');
  });

  it('a forbidden outcome also keeps the sheet open — nothing is claimed', async () => {
    const { tree, props } = renderSheet(boardFixture(), {
      onSave: vi.fn().mockResolvedValue('forbidden'),
    });
    pressA11y(tree, 'Public');
    await act(async () => { await latestFormSheet().rightAction.onPress(); });
    expect(props.onDismiss).not.toHaveBeenCalled();
    expect(textOf(tree).join(' ')).toContain('Changes weren’t saved. Try again.');
  });

  it('reopening re-seeds from the board — a stale draft never survives the close', () => {
    const moodboard = boardFixture();
    let tree!: TestRenderer.ReactTestRenderer;
    const props: React.ComponentProps<typeof MoodboardSettingsSheet> = {
      visible: false,
      onDismiss: vi.fn(),
      moodboard,
      onSave: vi.fn().mockResolvedValue('applied'),
    };
    act(() => { tree = TestRenderer.create(<MoodboardSettingsSheet {...props} />); });
    // Type into the draft, then reopen against a board whose title moved.
    act(() => { tree.update(<MoodboardSettingsSheet {...props} visible={true} />); });
    setTextInput(tree, 0, 'Half-typed');
    act(() => { tree.update(<MoodboardSettingsSheet {...props} visible={false} />); });
    act(() => {
      tree.update(
        <MoodboardSettingsSheet
          {...props}
          visible={true}
          moodboard={boardFixture({ title: 'Renamed remotely' })}
        />,
      );
    });
    expect(textInputs(tree)[0].props.value).toBe('Renamed remotely');
  });
});

// ── Owner trash move (wave 87, item 3) ─────────────────────────────────

describe('MoodboardSettingsSheet — the owner trash move', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.formSheetProps = [];
    mocks.confirmSheetProps = [];
  });

  const latestConfirmSheet = () => mocks.confirmSheetProps[mocks.confirmSheetProps.length - 1];

  it('the owner sees the delete row — a member does not (the server delete is owner-only)', () => {
    const { tree: ownerTree } = renderSheet(boardFixture(), { isOwner: true, onDelete: vi.fn().mockResolvedValue(true) });
    expect(pressableLabelExists(ownerTree, 'Delete board')).toBe(true);

    const { tree: memberTree } = renderSheet(boardFixture(), { isOwner: false, onDelete: undefined });
    expect(pressableLabelExists(memberTree, 'Delete board')).toBe(false);
  });

  it('the delete confirms before anything is deleted — the copy states the truth', async () => {
    const onDelete = vi.fn().mockResolvedValue(true);
    const { tree } = renderSheet(boardFixture(), { isOwner: true, onDelete });
    pressA11y(tree, 'Delete board');
    // Nothing was deleted by the press alone.
    expect(onDelete).not.toHaveBeenCalled();
    const confirm = latestConfirmSheet();
    expect(confirm.visible).toBe(true);
    expect(confirm.variant).toBe('danger');
    expect(String(confirm.message)).toContain('Trash');
    // Confirming hands the trash move to the caller.
    act(() => { confirm.onConfirm(); });
    await act(async () => { await Promise.resolve(); });
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('a delete that did not land keeps the sheet open — no fabricated exit', async () => {
    const onDelete = vi.fn().mockResolvedValue(false);
    const { tree, props } = renderSheet(boardFixture(), { isOwner: true, onDelete });
    pressA11y(tree, 'Delete board');
    act(() => { latestConfirmSheet().onConfirm(); });
    await act(async () => { await Promise.resolve(); });
    expect(onDelete).toHaveBeenCalled();
    expect(props.onDismiss).not.toHaveBeenCalled();
  });
});

function pressableLabelExists(tree: TestRenderer.ReactTestRenderer, label: string): boolean {
  return tree.root
    .findAll((node) => node.props?.accessibilityLabel === label)
    .some((node) => typeof node.props?.onPress === 'function');
}

// ── Op payload contract ────────────────────────────────────────────────

function fakeBoard(moodboard: Moodboard | null, canEdit: boolean) {
  return {
    moodboard,
    canEdit,
    isOwner: canEdit,
    setMoodboard: mocks.setMoodboard,
    setSaving: vi.fn(),
    setSyncStatus: vi.fn(),
    setConflictDetail: vi.fn(),
    setActiveThemeId: vi.fn(),
    boardRevisionRef: { current: moodboard?.revision ?? 0 },
    submitBoardOps: mocks.submitBoardOps,
    loadAll: vi.fn(),
    reconcileBoard: vi.fn(),
  };
}

function mountSave(canEdit: boolean, moodboard: Moodboard | null = boardFixture()) {
  const result = {
    current: undefined as unknown as ReturnType<typeof useMoodboardMutations>,
  };
  function Probe() {
    result.current = useMoodboardMutations({
      board: fakeBoard(moodboard, canEdit) as never,
      selection: {} as never,
    });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Probe />); });
  return {
    save: (draft: BoardSettingsDraft) => result.current.handleBoardSettingsSave(draft),
    unmount: () => act(() => renderer.unmount()),
  };
}

/** Runs a save inside act() and returns its outcome — act's async callback
 *  must return void, so the outcome is captured rather than returned. */
async function saveInAct(
  save: (draft: BoardSettingsDraft) => Promise<SubmitBoardOpsOutcome>,
  draft: BoardSettingsDraft,
): Promise<SubmitBoardOpsOutcome | undefined> {
  let outcome: SubmitBoardOpsOutcome | undefined;
  await act(async () => { outcome = await save(draft); });
  return outcome;
}

describe('handleBoardSettingsSave — one atomic board.update, changed fields only', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.submitBoardOps.mockResolvedValue('applied');
  });

  it('carries only the fields the user changed — description untouched here', async () => {
    const { save, unmount } = mountSave(true);
    const outcome = await saveInAct(save, {
      title: 'New name', description: 'Linen, denim and one red shoe.', isPublic: true,
    });
    expect(outcome).toBe('applied');
    expect(mocks.submitBoardOps).toHaveBeenCalledTimes(1);
    const ops = mocks.submitBoardOps.mock.calls[0][0];
    expect(ops).toHaveLength(1);
    expect(ops[0].operation).toBe('board.update');
    // The endpoint applies a subset in one revision bump and 400s an empty
    // payload — the op must carry exactly the edit.
    expect(ops[0].payload).toEqual({ title: 'New name', visibility: 'public' });
    expect(ops[0].operationId).toBeTruthy();
    // The optimistic mirror lands so the header title updates immediately.
    expect(mocks.setMoodboard).toHaveBeenCalled();
    unmount();
  });

  it('a rename alone submits title only', async () => {
    const { save, unmount } = mountSave(true);
    await saveInAct(save, { title: 'Renamed', description: 'Linen, denim and one red shoe.', isPublic: false });
    const ops = mocks.submitBoardOps.mock.calls[0][0];
    expect(ops[0].payload).toEqual({ title: 'Renamed' });
    unmount();
  });

  it('hiding a board submits visibility private only', async () => {
    const { save, unmount } = mountSave(true, boardFixture({ isPublic: true }));
    await saveInAct(save, { title: 'Summer capsule', description: 'Linen, denim and one red shoe.', isPublic: false });
    const ops = mocks.submitBoardOps.mock.calls[0][0];
    expect(ops[0].payload).toEqual({ visibility: 'private' });
    unmount();
  });

  it('an unchanged save submits nothing — no op, no claim', async () => {
    const { save, unmount } = mountSave(true);
    const outcome = await saveInAct(save, {
      title: 'Summer capsule', description: 'Linen, denim and one red shoe.', isPublic: false,
    });
    expect(outcome).toBe('applied');
    expect(mocks.submitBoardOps).not.toHaveBeenCalled();
    unmount();
  });

  it('a viewer without edit rights is refused without touching the op path', async () => {
    const { save, unmount } = mountSave(false);
    const outcome = await saveInAct(save, { title: 'Not mine', description: 'x', isPublic: true });
    expect(outcome).toBe('forbidden');
    expect(mocks.submitBoardOps).not.toHaveBeenCalled();
    unmount();
  });

  it('a missing board fails without touching the op path', async () => {
    const { save, unmount } = mountSave(true, null);
    const outcome = await saveInAct(save, { title: 'x', description: '', isPublic: true });
    expect(outcome).toBe('failed');
    expect(mocks.submitBoardOps).not.toHaveBeenCalled();
    unmount();
  });
});