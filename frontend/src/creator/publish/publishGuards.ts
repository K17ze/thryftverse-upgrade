// ── Publish send-veto seam ──────────────────────────────────────────
// Snap's `ISnapEditorActionGuard` analog (research §B.3 —
// `MusicSendGuardPlugin`): a mid-edit tool can **veto send** while its
// state is unresolved. Tools register a veto check here; the publish
// workflow evaluates the registry — together with the built-in upload
// readiness guard — before `PublishGuard.begin()`, so a send can never
// start while a producer reports pending work the pipeline would trip
// over.
//
// The upload guard reads the existing UploadManager readiness API
// (`jobs` / `status`) — read-only. It does not duplicate it.
import type { UploadJob } from '../core/upload/UploadTypes';
import type { LocalMediaRef } from './publishWorkflowShared';

export type PublishVetoReason =
  /** An upload this send did not queue is still transferring — the
   *  send's wait would be pinned on work it does not own. */
  | 'uploads_in_flight'
  /** A paused or failed job this send cannot re-queue would surface as
   *  the send's own failure at the end of the upload wait. */
  | 'uploads_unresolved'
  /** A registered tool reported unresolved state (recording, render,
   *  mid-edit tool — Snap's guard contract). */
  | 'tool_busy'
  /** A producer's document state is outside the sendable contract —
   *  e.g. a timeline clip beyond the persisted duration window. The
   *  guard carries the concrete reason in `message`. */
  | 'invalid_duration';

export interface PublishVeto {
  /** Who vetoed — a tool id, or 'upload-manager' for the built-in guard. */
  sourceId: string;
  reason: PublishVetoReason;
  /** Optional machine-readable detail (job id, tool state). Never shown
   *  to the user directly — the sheet maps `reason` to i18n copy. */
  detail?: string;
  /** User-facing copy authored by the vetoing tool — shown verbatim when
   *  present (the tool knows the concrete bound or state it blocked on).
   *  When absent, the sheet falls back to its i18n copy for `reason`. */
  message?: string;
}

/** Returns a veto while the tool's state is unresolved, else null. */
export type PublishVetoCheck = () => PublishVeto | null | undefined;

const registry = new Map<string, PublishVetoCheck>();

/**
 * Register a send-veto check for a mid-edit tool. Returns the
 * unregister function — call it when the tool unmounts or resolves.
 * Re-registering the same sourceId replaces the previous check.
 */
export function registerPublishVeto(
  sourceId: string,
  check: PublishVetoCheck,
): () => void {
  registry.set(sourceId, check);
  return () => {
    registry.delete(sourceId);
  };
}

/** Evaluate every registered veto check. An empty array means send may proceed. */
export function evaluatePublishVetos(): PublishVeto[] {
  const vetos: PublishVeto[] = [];
  for (const check of registry.values()) {
    try {
      const veto = check();
      if (veto) vetos.push(veto);
    } catch {
      // A throwing check is a broken guard, not a veto — never let it
      // block send on its own.
    }
  }
  return vetos;
}

/** Test hook — clears all registered vetoes. */
export function clearPublishVetos(): void {
  registry.clear();
}

// ── Built-in upload readiness guard ────────────────────────────────

const IN_FLIGHT_STATUSES: ReadonlySet<UploadJob['status']> = new Set([
  'queued',
  'initiating',
  'uploading',
  'confirming',
  'stalled',
]);

/**
 * The upload tool's send-veto, built on the UploadManager's existing
 * readiness surface.
 *
 * Jobs the send will re-queue or attach to — same (assetId, localPath)
 * the document still references — are resolved *by* the send: the
 * UploadManager dedups on that tuple (paused/failed jobs are re-queued)
 * and `waitForCompletion` awaits them. Only jobs the send does NOT own
 * are veto-worthy:
 *   - paused/failed → the send's terminal checks would surface them as
 *     its own failure at the end of the upload wait;
 *   - in-flight     → the send's wait would be pinned on work it did
 *     not queue (a 'stalled' job can sit there indefinitely).
 */
export function uploadReadinessVeto(
  jobs: UploadJob[],
  localRefs: LocalMediaRef[],
): PublishVeto | null {
  // The send queues each local ref as `${layerId}::${field}` with
  // localPath = currentUri — the manager's dedup tuple.
  const covered = new Set(
    localRefs.map((ref) => `${ref.layerId}::${ref.field}::${ref.currentUri}`),
  );
  const foreign = jobs.filter(
    (job) => !covered.has(`${job.assetId}::${job.localPath}`),
  );
  if (foreign.some((j) => j.status === 'paused' || j.status === 'failed')) {
    return { sourceId: 'upload-manager', reason: 'uploads_unresolved' };
  }
  if (foreign.some((j) => IN_FLIGHT_STATUSES.has(j.status))) {
    return { sourceId: 'upload-manager', reason: 'uploads_in_flight' };
  }
  return null;
}
