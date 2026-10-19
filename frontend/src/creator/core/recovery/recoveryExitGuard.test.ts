import { describe, expect, it } from 'vitest';

import { createEmptyDocument } from '../projectStore/composition';
import {
  RECOVERY_EXIT_GUARD_ID,
  RecoveryExitGuard,
  editorExitContext,
  unsavedEditsExitGuard,
} from './recoveryExitGuard';
import type { EditorExitContext } from './recoveryExitGuard';

// RecoveryExitGuard (snap_editor_recovery `onGetExitGuard`): leaving the
// editor runs registered guard plugins; the strongest interposing
// verdict wins and unsaved user work is never silently dropped.

const ctx = (overrides: Partial<EditorExitContext> = {}): EditorExitContext => ({
  hasUserEdit: true,
  hasUnsavedChanges: false,
  persistInFlight: false,
  ...overrides,
});

describe('unsavedEditsExitGuard', () => {
  it('lets a pristine session exit silently — no user work to lose', () => {
    expect(
      unsavedEditsExitGuard(ctx({ hasUserEdit: false, hasUnsavedChanges: true })),
    ).toBeNull();
  });

  it('confirms exit while user edits are unsaved', () => {
    expect(unsavedEditsExitGuard(ctx({ hasUnsavedChanges: true }))).toEqual({
      action: 'confirm',
      guardId: RECOVERY_EXIT_GUARD_ID,
      reason: 'unsaved-edits',
    });
  });

  it('persists before exit while a save is still in flight', () => {
    expect(
      unsavedEditsExitGuard(ctx({ hasUnsavedChanges: true, persistInFlight: true })),
    ).toMatchObject({ action: 'persist-then-exit', reason: 'save-in-flight' });
  });

  it('allows exit once every edit is persisted', () => {
    expect(unsavedEditsExitGuard(ctx())).toBeNull();
  });
});

describe('RecoveryExitGuard', () => {
  it('allows a clean exit when no guard interposes', () => {
    const guard = new RecoveryExitGuard();
    expect(guard.onGetExitGuard(ctx())).toEqual({ action: 'allow' });
  });

  it('confirms unsaved edits through the built-in recovery guard', () => {
    const guard = new RecoveryExitGuard();
    expect(guard.onGetExitGuard(ctx({ hasUnsavedChanges: true }))).toEqual({
      action: 'confirm',
      guardId: RECOVERY_EXIT_GUARD_ID,
      reason: 'unsaved-edits',
    });
  });

  it('lets a tool plugin veto exit over the recovery confirmation', () => {
    const guard = new RecoveryExitGuard();
    guard.registerExitGuard('scribble_tool', () => ({
      action: 'block',
      guardId: 'scribble_tool',
      reason: 'stroke-commit-in-progress',
    }));
    expect(guard.onGetExitGuard(ctx({ hasUnsavedChanges: true }))).toEqual({
      action: 'block',
      guardId: 'scribble_tool',
      reason: 'stroke-commit-in-progress',
    });
  });

  it('returns the weakest interposing verdict when that is all that applies', () => {
    const guard = new RecoveryExitGuard();
    guard.registerExitGuard('tool_hint', () => ({
      action: 'confirm',
      guardId: 'tool_hint',
      reason: 'tool-hint-visible',
    }));
    // Clean session — built-in passes, the tool still asks to confirm.
    expect(guard.onGetExitGuard(ctx())).toEqual({
      action: 'confirm',
      guardId: 'tool_hint',
      reason: 'tool-hint-visible',
    });
  });

  it('drops a veto when the tool unregisters its guard', () => {
    const guard = new RecoveryExitGuard();
    const detach = guard.registerExitGuard('mid_edit_tool', () => ({
      action: 'block',
      guardId: 'mid_edit_tool',
      reason: 'busy',
    }));
    detach();
    expect(guard.onGetExitGuard(ctx())).toEqual({ action: 'allow' });
  });

  it('lets a re-registered guard id supersede the default policy', () => {
    const guard = new RecoveryExitGuard();
    guard.registerExitGuard(RECOVERY_EXIT_GUARD_ID, () => null);
    expect(
      guard.onGetExitGuard(ctx({ hasUnsavedChanges: true })),
    ).toEqual({ action: 'allow' });
  });
});

describe('editorExitContext', () => {
  it('derives hasUserEdit from the document so journal and guard agree', () => {
    const pristine = createEmptyDocument('look');
    expect(
      editorExitContext(pristine, { hasUnsavedChanges: true }).hasUserEdit,
    ).toBe(false);

    const edited = createEmptyDocument('poster');
    edited.metadata.caption = 'draft caption';
    expect(
      editorExitContext(edited, { hasUnsavedChanges: false }).hasUserEdit,
    ).toBe(true);

    expect(
      editorExitContext(null, { hasUnsavedChanges: true }).hasUserEdit,
    ).toBe(false);
  });
});
