/**
 * Barrel export for the persisted editor recovery model
 * (`snap_editor_recovery` parity — delta D5) and the drafts
 * autosave/resume semantics (com.snap.modules.spotlight_drafts parity).
 *
 * The durable model itself lives in the projectStore crash journal
 * (attempt count, last-edit timestamp, `hasUserEdit` gating) and in
 * `mediaReferenceWalker` (media-identity validation). This directory
 * adds the remaining semantics: the deferred-write retry queue, the
 * exit-guard plugin model, the autosave cadence scheduler, and the
 * pure resume-eligibility verdicts.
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

export { AutosaveScheduler } from './autosaveScheduler';
export type { AutosaveSchedulerOptions } from './autosaveScheduler';

export {
  PENDING_DELETION_ELIGIBILITY,
  resolveDraftResumeEligibility,
} from './draftEligibility';
export type {
  DraftPayloadState,
  DraftResumeEligibility,
  DraftResumeReason,
  DraftResumeStatus,
} from './draftEligibility';
