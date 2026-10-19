/**
 * RecoveryExitGuard — the exit-guard half of the editor recovery model.
 *
 * Snapchat's `snap_editor_recovery` ships a `RecoveryExitGuard` plugin
 * whose `onGetExitGuard` interposes when the user leaves the editor: a
 * session carrying unsaved user work is never silently dropped. This
 * module models the same contract for the Thryftverse composer:
 *
 *  - Guards are registered plugins. Each returns a verdict or `null`
 *    (no opinion). Tool plugins can veto exit for their own reasons —
 *    e.g. a mid-edit tool that cannot be persisted — the same way
 *    Snap's `SnapEditorSendGuardPlugin` vetoes send.
 *  - `onGetExitGuard` evaluates every registered guard and returns the
 *    strongest verdict: `block` > `persist-then-exit` > `confirm` >
 *    `allow`. The composer maps the verdict to UI (confirm sheet,
 *    save-then-close, or a hard veto).
 *  - The built-in recovery guard applies `hasUserEdit` gating: a
 *    pristine session exits silently — there is no user work to lose —
 *    and a session with a save still in flight exits through
 *    `persist-then-exit` rather than racing the write.
 *
 * The module is pure: callers supply the session facts, so the guard is
 * testable without navigation or a device.
 */

import { documentHasUserEdits } from '../projectStore/composition';
import type { CreatorDocument } from '../projectStore/composition';

/** Stable id of the built-in recovery guard (Snap: RecoveryExitGuard). */
export const RECOVERY_EXIT_GUARD_ID = 'snap_editor_recovery.unsaved_edits';

/**
 * Interposing verdicts, weakest to strongest:
 *  - `confirm`           — unsaved user edits exist; exit only after the
 *                          user explicitly saves or discards.
 *  - `persist-then-exit` — a save is in flight; let it settle (or retry
 *                          once) before leaving so the recovery model
 *                          and the durable draft agree.
 *  - `block`             — a tool-level veto; exit is not offered while
 *                          the guard holds (mid-edit tool state).
 */
export type ExitGuardAction = 'confirm' | 'persist-then-exit' | 'block';

export interface ExitGuardVerdict {
  action: ExitGuardAction;
  guardId: string;
  reason: string;
}

/** `allow` when no guard interposes; otherwise the strongest verdict. */
export type ExitGuardDecision = { action: 'allow' } | ExitGuardVerdict;

/** The session facts a guard evaluates. */
export interface EditorExitContext {
  /**
   * Whether the session carries user-authored edits — the same
   * `hasUserEdit` gating the recovery-model write uses, so a pristine
   * session is neither journaled nor guarded.
   */
  hasUserEdit: boolean;
  /** Whether edits exist that are not yet persisted (the dirty flag). */
  hasUnsavedChanges: boolean;
  /** Whether a save/autosave is currently in flight. */
  persistInFlight: boolean;
}

/** A registered guard: verdict to interpose, `null` for no opinion. */
export type EditorExitGuard = (
  context: EditorExitContext,
) => ExitGuardVerdict | null;

/**
 * The built-in recovery guard. Pristine sessions and fully persisted
 * sessions pass silently; unsaved edits require confirmation; a save in
 * flight must settle before exit.
 */
export function unsavedEditsExitGuard(
  context: EditorExitContext,
): ExitGuardVerdict | null {
  if (!context.hasUserEdit) return null;
  if (context.persistInFlight) {
    return {
      action: 'persist-then-exit',
      guardId: RECOVERY_EXIT_GUARD_ID,
      reason: 'save-in-flight',
    };
  }
  if (context.hasUnsavedChanges) {
    return {
      action: 'confirm',
      guardId: RECOVERY_EXIT_GUARD_ID,
      reason: 'unsaved-edits',
    };
  }
  return null;
}

const STRENGTH: Record<ExitGuardAction, number> = {
  confirm: 1,
  'persist-then-exit': 2,
  block: 3,
};

/**
 * The exit-guard registry. Pre-registers the recovery guard; tool
 * plugins add their own via `registerExitGuard` (re-registering an id
 * replaces the guard — a plugin can supersede the default policy).
 */
export class RecoveryExitGuard {
  private readonly guards = new Map<string, EditorExitGuard>();
  private readonly order: string[] = [];

  constructor() {
    this.registerExitGuard(RECOVERY_EXIT_GUARD_ID, unsavedEditsExitGuard);
  }

  /**
   * Register a guard plugin. Returns an unregister function — tools
   * detach their veto when they close.
   */
  registerExitGuard(id: string, guard: EditorExitGuard): () => void {
    if (!this.guards.has(id)) this.order.push(id);
    this.guards.set(id, guard);
    return () => {
      if (this.guards.get(id) !== guard) return;
      this.guards.delete(id);
      const index = this.order.indexOf(id);
      if (index >= 0) this.order.splice(index, 1);
    };
  }

  /**
   * `onGetExitGuard` — evaluate every registered guard against the
   * session and return the strongest verdict, or `allow` when nothing
   * interposes.
   */
  onGetExitGuard(context: EditorExitContext): ExitGuardDecision {
    let strongest: ExitGuardVerdict | null = null;
    for (const id of this.order) {
      const verdict = this.guards.get(id)?.(context) ?? null;
      if (
        verdict &&
        (strongest === null || STRENGTH[verdict.action] > STRENGTH[strongest.action])
      ) {
        strongest = verdict;
      }
    }
    return strongest ?? { action: 'allow' };
  }
}

/**
 * Build the exit context for a session document. `hasUserEdit` is
 * derived with the same `documentHasUserEdits` predicate the
 * recovery-model write uses, so the exit guard and the journal can
 * never disagree about whether a session carried user work.
 */
export function editorExitContext(
  document: CreatorDocument | null | undefined,
  options: { hasUnsavedChanges: boolean; persistInFlight?: boolean },
): EditorExitContext {
  return {
    hasUserEdit: document ? documentHasUserEdits(document) : false,
    hasUnsavedChanges: options.hasUnsavedChanges,
    persistInFlight: options.persistInFlight ?? false,
  };
}
