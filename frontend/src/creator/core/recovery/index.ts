/**
 * Barrel export for the persisted editor recovery model
 * (`snap_editor_recovery` parity — delta D5) and the drafts
 * autosave/resume semantics (com.snap.modules.spotlight_drafts parity).
 *
 * The durable model itself lives in the projectStore crash journal
 * (attempt count, last-edit timestamp, `hasUserEdit` gating) and in
 * `mediaReferenceWalker` (media-identity validation). This directory
 * adds the remaining semantics: the deferred-write retry queue, the
 * autosave cadence scheduler, and the pure resume-eligibility verdicts.
 *
 * There is deliberately no exit-guard module here. The unsaved-work
 * window it would guard is already closed by shipped code: both
 * composers' back handling (usePosterTopBarActions.handleBack /
 * useLookBackGuard) interposes a Save Draft / Discard / Keep Editing
 * sheet when dirty, useAutosave adds a 5s trailing-debounce autosave
 * with retries, an app-background flush, and an unmount flush, and
 * drafts persist through RecoveryWriteQueue. A second, unconsumed
 * guard registry duplicating that policy was removed 2026-12-14.
 */

export { RecoveryWriteQueue } from './recoveryWriteQueue';
export type {
  RecoveryWriteTarget,
  RecoveryWriteQueueOptions,
  RecoveryWriteResult,
} from './recoveryWriteQueue';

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
