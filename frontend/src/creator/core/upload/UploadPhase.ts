/**
 * Pure helpers for the upload phase model — IG mediapublisher parity.
 *
 * Decompiled evidence (`com.instagram.mediapublisher.model`):
 *
 *   UploadPhase    : IDLE → TRANSCODING → UPLOADING
 *   SharePhase     : CONFIGURING → POLLING → AWAITING_DISTRIBUTION → DONE
 *   SessionStatus  : IDLE → RUNNING → SUCCEEDED / FAILED / CANCELLED
 *
 * Our `UploadJobStatus` is the SessionStatus analog (lifecycle), while
 * {@link UploadPhase} is the UploadPhase/SharePhase analog (pipeline
 * position). This module holds the derivations and the per-phase retry
 * policy so `UploadManager` stays focused on lifecycle.
 */

import type { UploadErrorCode, UploadJobStatus, UploadPhase } from './UploadTypes';

/**
 * Fallback phase projection for jobs persisted before the phase model
 * existed (or callers holding a bare status). Only used when the job has
 * no recorded `phase` — a mid-attempt status cannot distinguish
 * 'preparing' from 'transferring', so 'transferring' is the honest
 * fallback: byte transfer is the dominant activity under those statuses.
 */
export function phaseForStatus(status: UploadJobStatus): UploadPhase {
  switch (status) {
    case 'initiating':
    case 'uploading':
    case 'stalled':
      return 'transferring';
    case 'confirming':
      return 'finalizing';
    case 'completed':
      return 'done';
    // queued / paused / failed / cancelled: no live pipeline position.
    default:
      return 'idle';
  }
}

/**
 * Failure codes that can never change on replay of the same bytes and
 * the same requests — deterministic verdicts that must not burn the
 * retry budget, regardless of phase.
 */
const NEVER_RETRYABLE: ReadonlySet<UploadErrorCode> = new Set([
  'aborted',      // deliberate cancel/pause — not a failure at all
  'client',       // deterministic 4xx rejection (except retryable 408/429,
                  //   which classify as 'timeout'/'server' upstream)
  'contract',     // malformed receipt — the same call returns the same body
  'processing',   // the media pipeline rejected these exact bytes
  'missing_file', // unreadable source — replay reads the same dead path
  'exhausted',    // the retry budget is already spent
]);

/**
 * Per-phase retry policy.
 *
 * A failure's phase matters as much as its code: work done in
 * 'preparing' is local decode/stat — only connectivity-adjacent errors
 * can plausibly succeed on replay (e.g. a remote-content `content://`
 * read behind a dead pipe). 'transferring'/'finalizing' failures retry
 * on every transient transport or server verdict, resuming from their
 * persisted checkpoint (`preparedSource`, `uploadedObject`, multipart
 * session) rather than starting over.
 */
export function isRetryablePhaseFailure(
  phase: UploadPhase,
  code: UploadErrorCode,
): boolean {
  if (NEVER_RETRYABLE.has(code)) return false;
  if (phase === 'preparing' || phase === 'idle') {
    return code === 'offline' || code === 'network' || code === 'timeout';
  }
  // 'transferring' / 'finalizing' / 'done': transient codes retry —
  // 'offline', 'network', 'timeout', 'server', 'unknown'. Unknown fails
  // open inside the bounded budget, matching the pre-policy behaviour.
  return true;
}
