/**
 * Barrel export for the persisted editor recovery model
 * (`snap_editor_recovery` parity — delta D5).
 *
 * The durable model itself lives in the projectStore crash journal
 * (attempt count, last-edit timestamp, `hasUserEdit` gating) and in
 * `mediaReferenceWalker` (media-identity validation). This directory
 * adds the two remaining semantics: the deferred-write retry queue and
 * the exit-guard plugin model.
 */

export { RecoveryWriteQueue } from './recoveryWriteQueue';
export type {
  RecoveryWriteTarget,
  RecoveryWriteQueueOptions,
  RecoveryWriteResult,
} from './recoveryWriteQueue';

export {
  RecoveryExitGuard,
  RECOVERY_EXIT_GUARD_ID,
  unsavedEditsExitGuard,
  editorExitContext,
} from './recoveryExitGuard';
export type {
  EditorExitContext,
  EditorExitGuard,
  ExitGuardAction,
  ExitGuardDecision,
  ExitGuardVerdict,
} from './recoveryExitGuard';
