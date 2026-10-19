export type MediaAssetStatus =
  | 'created'
  | 'upload_authorised'
  | 'object_received'
  | 'integrity_verified'
  | 'scan_pending'
  | 'processing'
  | 'moderation_pending'
  | 'publishable'
  | 'published'
  | 'upload_expired'
  | 'integrity_failed'
  | 'quarantined'
  | 'rejected'
  | 'processing_failed'
  | 'revoked'
  | 'deleted';

export type MediaScanStatus = 'pending' | 'clean' | 'infected' | 'failed';
export type MediaModerationStatus =
  | 'pending'
  | 'approved'
  | 'review'
  | 'rejected'
  | 'failed';

/**
 * Typed failure taxonomy for the media pipeline — the server-owned answer to
 * "why did this upload fail", mirroring the Snapchat `*_ERROR_*` /
 * `TRANSCODER_THROTTLED` / `FAILED_DUE_TO_OUT_OF_MEMORY` / `ABORT_JOB`
 * constant set (docs/research/uiux-parity-2026-10/121 §B.2). Persisted in
 * `media_assets.failure_code` (migration 367) and surfaced verbatim on the
 * readiness projection — never a free-text guess.
 *
 * `retryable` semantics: `true` means the backend pipeline can recover
 * without the client re-uploading (transient worker failure, throttling,
 * scan/moderation unavailability). `false` means terminal-for-these-bytes —
 * the client must re-upload, re-export, or accept the takedown.
 */
export const MEDIA_FAILURE_CODES = [
  // Upload lifecycle — object never arrived, or the session was cancelled
  // before finalization produced an asset.
  'upload_expired',
  'upload_aborted',
  // Server-computed verification failures.
  'integrity_mismatch',
  'scan_infected',
  'scan_unavailable',
  'moderation_rejected',
  'moderation_unavailable',
  // Processor-reported typed errors (accepted on the processing-results
  // contract — see MEDIA_PROCESSOR_FAILURE_CODES below).
  'transcode_failed',
  'transcode_throttled',
  'transcode_out_of_memory',
  'source_missing',
  'source_unreadable',
  'delivery_url_missing',
  'job_aborted',
  'backend_error',
  'db_write_failed',
  // Owner/platform lifecycle endpoints of an otherwise healthy asset.
  'revoked',
  'deleted',
  // Generic processor failure + the fail-closed value for states or stored
  // codes this build does not recognise.
  'processing_failed',
  'unknown',
] as const;

export type MediaFailureCode = (typeof MEDIA_FAILURE_CODES)[number];

/** The subset a processing worker may report on `/internal/…/processing-results`. */
export const MEDIA_PROCESSOR_FAILURE_CODES = [
  'transcode_failed',
  'transcode_throttled',
  'transcode_out_of_memory',
  'source_missing',
  'source_unreadable',
  'delivery_url_missing',
  'scan_unavailable',
  'moderation_unavailable',
  'job_aborted',
  'backend_error',
  'db_write_failed',
] as const;

export type MediaProcessorFailureCode = (typeof MEDIA_PROCESSOR_FAILURE_CODES)[number];

export const MEDIA_FAILURE_RETRYABLE: Record<MediaFailureCode, boolean> = {
  upload_expired: false,
  upload_aborted: false,
  integrity_mismatch: false,
  scan_infected: false,
  scan_unavailable: true,
  moderation_rejected: false,
  moderation_unavailable: true,
  transcode_failed: true,
  transcode_throttled: true,
  // Re-running the same bytes through the same transcode is the same OOM —
  // the honest answer is re-export smaller, not blind retry.
  transcode_out_of_memory: false,
  source_missing: false,
  source_unreadable: false,
  delivery_url_missing: true,
  // An aborted job was deliberately cancelled (Snap `ABORT_JOB`) — surfacing
  // it as retryable would resurrect cancelled work.
  job_aborted: false,
  backend_error: true,
  db_write_failed: true,
  revoked: false,
  deleted: false,
  processing_failed: true,
  unknown: false,
};

/**
 * Depop `MediaStatus` parity (`AWAITING | PROGRESSING | COMPLETED | ERROR`,
 * doc §C.1): the coarse, client-pollable state the server owns. The internal
 * `MediaAssetStatus` state machine stays the truth underneath — this is a
 * projection, not a second state machine.
 */
export type MediaReadinessStatus = 'awaiting' | 'progressing' | 'completed' | 'error';

export type MediaReadinessStage =
  | 'upload'
  | 'verification'
  | 'processing'
  | 'moderation'
  | 'delivery'
  | 'failed';

export type MediaReadinessProjection = {
  /** Depop-style coarse status — what the client polls until terminal. */
  mediaStatus: MediaReadinessStatus;
  /** Which pipeline stage the asset last occupied — for progress UI. */
  stage: MediaReadinessStage;
  /** Poll can stop: the asset reached a completed or terminal state.
   * `processing_failed` is deliberately non-terminal — the job row may
   * already have a retry scheduled; `retryable` tells the client so. */
  terminal: boolean;
  /** A failure may recover without a re-upload (retry scheduled or manual
   * retry possible). Always false when there is no failure. */
  retryable: boolean;
  /** Typed failure, null while the asset is healthy or still in flight. */
  failure: { code: MediaFailureCode; message: string | null } | null;
};

function asMediaFailureCode(candidate: unknown): MediaFailureCode | null {
  return typeof candidate === 'string'
    && (MEDIA_FAILURE_CODES as readonly string[]).includes(candidate)
      ? (candidate as MediaFailureCode)
      : null;
}

function failureProjection(
  code: MediaFailureCode,
  message: unknown,
): MediaReadinessProjection['failure'] {
  return { code, message: typeof message === 'string' ? message : null };
}

/**
 * Project the internal lifecycle into the pollable readiness contract.
 * Unknown or forward-version states fail closed: `error`/`terminal` with
 * the raw state surfaced as the failure message rather than guessed at.
 */
export function projectMediaReadiness(asset: {
  status: unknown;
  failureCode?: unknown;
  failureReason?: unknown;
  quarantineReason?: unknown;
  revocationReason?: unknown;
}): MediaReadinessProjection {
  const storedCode = asMediaFailureCode(asset.failureCode);
  const inFlight = (
    mediaStatus: 'awaiting' | 'progressing',
    stage: MediaReadinessStage,
  ): MediaReadinessProjection => ({
    mediaStatus, stage, terminal: false, retryable: false, failure: null,
  });
  const terminalFailure = (
    code: MediaFailureCode,
    message: unknown,
  ): MediaReadinessProjection => ({
    mediaStatus: 'error',
    stage: 'failed',
    terminal: true,
    retryable: false,
    failure: failureProjection(code, message),
  });

  switch (asset.status) {
    case 'created':
    case 'upload_authorised':
      return inFlight('awaiting', 'upload');
    case 'object_received':
    case 'integrity_verified':
      return inFlight('progressing', 'verification');
    case 'scan_pending':
    case 'processing':
      return inFlight('progressing', 'processing');
    case 'moderation_pending':
      return inFlight('progressing', 'moderation');
    case 'publishable':
    case 'published':
      return { mediaStatus: 'completed', stage: 'delivery', terminal: true, retryable: false, failure: null };
    case 'upload_expired':
      return terminalFailure('upload_expired', asset.failureReason);
    case 'integrity_failed':
      return terminalFailure(storedCode ?? 'integrity_mismatch', asset.failureReason);
    case 'quarantined':
      return terminalFailure(
        storedCode ?? 'scan_infected',
        asset.quarantineReason ?? asset.failureReason,
      );
    case 'rejected':
      return terminalFailure(storedCode ?? 'moderation_rejected', asset.failureReason);
    case 'processing_failed': {
      const code = storedCode ?? 'processing_failed';
      return {
        mediaStatus: 'error',
        stage: 'failed',
        // Not terminal — media_processing_jobs may hold a retry for it.
        terminal: false,
        retryable: MEDIA_FAILURE_RETRYABLE[code],
        failure: failureProjection(code, asset.failureReason),
      };
    }
    case 'revoked':
      return terminalFailure('revoked', asset.revocationReason);
    case 'deleted':
      return terminalFailure('deleted', asset.failureReason);
    default:
      // Fail closed: an unrecognised state is never "ready" and never
      // silently mapped to a near-miss. The raw state is the message so the
      // client (and logs) see server truth, not a fabrication.
      return terminalFailure(
        'unknown',
        `Unrecognized media asset state: ${String(asset.status)}`,
      );
  }
}

/** The codes a worker may legitimately supply on a processing result. */
export function isMediaProcessorFailureCode(
  candidate: unknown,
): candidate is MediaProcessorFailureCode {
  return typeof candidate === 'string'
    && (MEDIA_PROCESSOR_FAILURE_CODES as readonly string[]).includes(candidate);
}

const terminalStatuses = new Set<MediaAssetStatus>([
  'upload_expired',
  'integrity_failed',
  'quarantined',
  'rejected',
  'revoked',
  'deleted',
]);

const transitions: Record<MediaAssetStatus, ReadonlySet<MediaAssetStatus>> = {
  created: new Set(['upload_authorised', 'upload_expired', 'deleted']),
  upload_authorised: new Set(['object_received', 'upload_expired', 'integrity_failed']),
  object_received: new Set(['integrity_verified', 'integrity_failed', 'quarantined']),
  integrity_verified: new Set(['scan_pending', 'processing', 'integrity_failed', 'quarantined', 'revoked']),
  scan_pending: new Set(['processing', 'quarantined', 'processing_failed', 'revoked']),
  processing: new Set([
    'moderation_pending',
    'publishable',
    'integrity_failed',
    'quarantined',
    'rejected',
    'processing_failed',
    'revoked',
  ]),
  moderation_pending: new Set(['publishable', 'rejected', 'processing_failed', 'revoked']),
  publishable: new Set(['published', 'rejected', 'revoked']),
  published: new Set(['revoked']),
  upload_expired: new Set(['deleted']),
  integrity_failed: new Set(['deleted']),
  quarantined: new Set(['deleted']),
  rejected: new Set(['deleted']),
  processing_failed: new Set(['integrity_verified', 'processing', 'revoked', 'deleted']),
  revoked: new Set(['deleted']),
  deleted: new Set(),
};

export function canTransitionMediaAsset(
  from: MediaAssetStatus,
  to: MediaAssetStatus,
): boolean {
  return from === to || transitions[from].has(to);
}

export function assertMediaAssetTransition(
  from: MediaAssetStatus,
  to: MediaAssetStatus,
): void {
  if (!canTransitionMediaAsset(from, to)) {
    throw new Error(`MEDIA_INVALID_TRANSITION:${from}:${to}`);
  }
}

export function isMediaAssetTerminal(status: MediaAssetStatus): boolean {
  return terminalStatuses.has(status);
}

/** URL exposure and publication share one readiness policy. Missing or
 * forward-version states never imply that an asset is safe to publish. */
type MediaReadiness = {
  status: unknown; scanStatus: unknown; moderationStatus: unknown; processingStatus: unknown;
};

export function isMediaAssetPublishable(asset: MediaReadiness): boolean {
  return (asset.status === 'publishable' || asset.status === 'published')
    && asset.scanStatus === 'clean' && asset.moderationStatus === 'approved'
    && asset.processingStatus === 'completed';
}

export function mediaAssetDelivery(asset: MediaReadiness & { canonicalUrl: unknown }) {
  const canonicalUrl = typeof asset.canonicalUrl === 'string' && asset.canonicalUrl.trim()
    && isMediaAssetPublishable(asset) ? asset.canonicalUrl : null;
  return { publishable: canonicalUrl !== null, canonicalUrl };
}

export type MediaProcessingOutcome = {
  status: MediaAssetStatus;
  scanStatus: MediaScanStatus;
  moderationStatus: MediaModerationStatus;
  processingStatus: 'completed' | 'failed';
  failureCode: MediaFailureCode | null;
  failureReason: string | null;
  quarantineReason: string | null;
};

export function resolveMediaProcessingOutcome(input: {
  declaredContentType: string;
  declaredSizeBytes: number;
  detectedContentType: string;
  detectedSizeBytes: number;
  scanStatus: Exclude<MediaScanStatus, 'pending'>;
  moderationStatus: Exclude<MediaModerationStatus, 'pending'>;
  processingSucceeded: boolean;
  processorError?: string | null;
  /** Typed worker-reported error. Validated against the processor subset —
   *  unrecognised codes degrade to the server-chosen default for the branch. */
  processorFailureCode?: string | null;
}): MediaProcessingOutcome {
  const workerCode = isMediaProcessorFailureCode(input.processorFailureCode)
    ? input.processorFailureCode
    : null;
  const declaredType = input.declaredContentType.split(';')[0]?.trim().toLowerCase();
  const detectedType = input.detectedContentType.split(';')[0]?.trim().toLowerCase();

  if (
    !declaredType
    || declaredType !== detectedType
    || input.detectedSizeBytes !== input.declaredSizeBytes
  ) {
    return {
      status: 'integrity_failed',
      scanStatus: input.scanStatus,
      moderationStatus: input.moderationStatus,
      processingStatus: 'failed',
      // Server-determined — the worker's code cannot downgrade an
      // integrity failure into a retryable error.
      failureCode: 'integrity_mismatch',
      failureReason: 'Detected media metadata does not match the authorised upload',
      quarantineReason: null,
    };
  }

  if (input.scanStatus === 'infected') {
    return {
      status: 'quarantined',
      scanStatus: input.scanStatus,
      moderationStatus: input.moderationStatus,
      processingStatus: 'failed',
      failureCode: 'scan_infected',
      failureReason: null,
      quarantineReason: 'Malware scan rejected the uploaded object',
    };
  }

  if (input.scanStatus === 'failed') {
    return {
      status: 'processing_failed',
      scanStatus: input.scanStatus,
      moderationStatus: input.moderationStatus,
      processingStatus: 'failed',
      failureCode: workerCode ?? 'scan_unavailable',
      failureReason: input.processorError ?? 'Media security scan failed',
      quarantineReason: null,
    };
  }

  if (input.moderationStatus === 'rejected') {
    return {
      status: 'rejected',
      scanStatus: input.scanStatus,
      moderationStatus: input.moderationStatus,
      processingStatus: input.processingSucceeded ? 'completed' : 'failed',
      // The moderation verdict is the terminal truth; the code stays on it
      // even when the processor also reported an error.
      failureCode: 'moderation_rejected',
      failureReason: input.processingSucceeded
        ? null
        : input.processorError ?? 'Media processing failed',
      quarantineReason: null,
    };
  }

  if (
    input.moderationStatus === 'failed'
    || input.moderationStatus === 'review'
    || !input.processingSucceeded
  ) {
    return {
      status: input.moderationStatus === 'review'
        ? 'moderation_pending'
        : 'processing_failed',
      scanStatus: input.scanStatus,
      moderationStatus: input.moderationStatus,
      processingStatus: input.processingSucceeded ? 'completed' : 'failed',
      failureCode: input.moderationStatus === 'review'
        ? null
        : input.moderationStatus === 'failed'
          ? workerCode ?? 'moderation_unavailable'
          : workerCode ?? 'processing_failed',
      failureReason: input.moderationStatus === 'review'
        ? null
        : input.processorError ?? 'Media processing or moderation failed',
      quarantineReason: null,
    };
  }

  return {
    status: 'publishable',
    scanStatus: 'clean',
    moderationStatus: 'approved',
    processingStatus: 'completed',
    failureCode: null,
    failureReason: null,
    quarantineReason: null,
  };
}

export function mediaKindForContentType(
  contentType: string,
): 'image' | 'video' | 'audio' | 'document' {
  const normalized = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (normalized.startsWith('image/')) {
    return 'image';
  }
  if (normalized.startsWith('video/')) {
    return 'video';
  }
  if (normalized.startsWith('audio/')) {
    return 'audio';
  }
  return 'document';
}
