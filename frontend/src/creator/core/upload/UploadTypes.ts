/**
 * Genuine Resumable Upload System — type definitions.
 *
 * These types describe durable, resumable upload jobs for the creator
 * department. A job represents a single local media file that must be
 * delivered to a remote object store before a project can be published.
 *
 * Jobs persist across app restarts (via AsyncStorage) so that interrupted
 * uploads can be resumed at the last completed part instead of restarting
 * from byte zero.
 *
 * ## Transport
 *
 * Two transports are supported:
 *
 * 1. **Single-PUT with real byte progress** (active today). Uses
 *    `XMLHttpRequest.upload.onprogress` to report actual transmitted bytes
 *    against the existing `/uploads/presign` backend endpoint. This is
 *    truthfully **retryable** (the whole file is re-uploaded on failure)
 *    but not **resumable** (no part-level checkpoint).
 *
 * 2. **S3 multipart upload** (active). Splits the file into 5 MB+ parts,
 *    uploads each part to its own presigned URL, and completes by sending
 *    the ETag list to the backend which assembles the final S3 object and
 *    creates an `upload_finalizations` record. This is truthfully
 *    **resumable** — on failure, only the failed part is retried; on app
 *    restart, completed parts are skipped.
 *
 * The active transport is chosen by `UploadManager` based on file size
 * and backend capability. See `MultipartUploader` for the backend
 * endpoint contract that must be implemented to activate multipart.
 */

// ── Multipart session types ─────────────────────────────────────────

/**
 * A single part within an S3 multipart upload session.
 *
 * `partNumber` is 1-based per the S3 multipart protocol. `startByte` and
 * `endByte` are inclusive byte offsets within the local file. `etag` is
 * set by S3 after a successful part upload and is required to complete
 * the multipart upload.
 */
export type UploadPart = {
  partNumber: number; // 1-based
  startByte: number;
  endByte: number;
  sizeBytes: number;
  etag?: string; // from S3
  status: 'pending' | 'uploading' | 'completed' | 'failed';
  retries: number;
  presignedUrlExpiresAt?: number;
};

/**
 * A durable S3 multipart upload session. Persisted as part of `UploadJob`
 * so that completed parts survive app kills and can be skipped on resume.
 */
export type UploadSession = {
  uploadId: string; // S3 multipart upload ID
  key: string; // S3 object key
  /** Backend session ID — used in the /uploads/multipart/:id/* path. */
  sessionId?: string;
  /** Cached presigned part URLs from the initiate response. Stored as a
   *  plain object (not Map) so it survives JSON serialisation in AsyncStorage. */
  presignedUrls?: Record<number, string>;
  parts: UploadPart[];
  totalBytes: number;
  uploadedBytes: number;
  initiatedAt: number;
  expiresAt: number; // signed URL expiration (epoch ms)
  mimeType: string;
  assetId: string;
  /** Set by `complete()` — the backend's finalization record ID. */
  finalizationId?: string;
};

// ── Job types ───────────────────────────────────────────────────────

/**
 * Lifecycle states for a single upload job — the per-item `StateTag`
 * grammar (media_processor parity):
 *
 *   queued → initiating → uploading → confirming → completed
 *     └─ stalled (recoverable) · paused (user intent)
 *     └─ failed (typed `errorCode`) · cancelled (explicit terminal)
 *
 * `cancelled` is a real terminal state, not a silent deletion: the
 * manager persists the tag before removing the record so a failed
 * removal write can never resurrect a user-cancelled upload as
 * `queued` on the next launch.
 */
export type UploadJobStatus =
  | 'queued'
  | 'initiating'
  | 'uploading'
  | 'confirming'
  | 'stalled'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled';

// ── Pipeline phase model (IG mediapublisher parity) ────────────────────

/**
 * Pipeline position of a job's current or most recent attempt — the
 * client-side analog of mediapublisher's serializable `UploadPhase`
 * (IDLE → TRANSCODING → UPLOADING) extended with its post-transfer share
 * phase (`SharePhase` POLLING/AWAITING_DISTRIBUTION → 'finalizing',
 * DONE → 'done').
 *
 * Orthogonal to `status`: `status` is the session lifecycle
 * (`SessionStatus` parity — running/paused/failed/cancelled), `phase` is
 * where in the prepare → transfer → finalize pipeline the bytes are. A
 * 'failed' job keeps the phase it died in so the UI can say *where* it
 * failed; a re-queued job resets to 'idle'. Jobs persisted before the
 * phase model lack the field — derive a fallback with
 * `phaseForStatus(job.status)`.
 */
export type UploadPhase =
  /** Waiting to run (queued) or parked (paused). IG `IDLE`. */
  | 'idle'
  /** Client-side probe + normalization before any bytes move. IG `TRANSCODING`. */
  | 'preparing'
  /** Presign/session-init + byte transfer in flight. IG `UPLOADING`. */
  | 'transferring'
  /** Bytes landed; backend verify + publishable poll. IG `SharePhase.POLLING`. */
  | 'finalizing'
  /** Completed with a confirmed remote URL. IG `SharePhase.DONE`. */
  | 'done';

/**
 * Record of what the prepare phase did to the local media before
 * transfer — mediapublisher `TranscodeSettings` parity, honestly scoped:
 * the only client-side normalization performed is EXIF-orientation
 * bake-in for still images (decode + re-encode through the image
 * manipulator). Videos are never transcoded client-side — they report
 * `outcome: 'skipped'` rather than claiming a transcode we cannot do.
 */
export type UploadNormalization = {
  /** The normalization family. Only 'orientation' exists today. */
  kind: 'orientation';
  outcome: 'applied' | 'skipped' | 'failed';
  fromMimeType: string;
  /** MIME the prepared bytes carry — 'image/jpeg' when applied. */
  toMimeType?: string;
  /** Post-normalization geometry when the decoder reported it. */
  width?: number;
  height?: number;
  /** Machine-readable reason for 'skipped'/'failed' outcomes
   *  ('not_image', 'mime_not_subject', 'data_uri', 'decode_failed',
   *  'size_unresolved'). */
  reason?: string;
};

/**
 * The normalized local file the transports must read instead of
 * `localPath`/`mimeType`/`sizeBytes`. Set only when the prepare phase
 * produced new bytes — a temp file in the platform cache directory whose
 * existence is re-validated on every attempt (a dead temp file is
 * re-normalized, never trusted).
 */
export type PreparedUploadSource = {
  uri: string;
  mimeType: string;
  sizeBytes: number;
  /** Extension-corrected file name for the presign contract. */
  fileName: string;
  width?: number;
  height?: number;
};

/**
 * Typed failure taxonomy for upload jobs — mirrors the recovered
 * `media_processor` error constants (`ABORT_JOB`, `NO_NETWORK_UPLOAD`,
 * `TIMEOUT_UPLOAD`, `BACKEND_SERVICE_ERROR`, `MAX_ATTEMPTS_EXCEEDED`,
 * `FAILED_DUE_TO_MISSING_FILE_ERROR`, `INVALID_DETAILED_STATE`).
 *
 * `error` carries human-readable copy; `errorCode` carries the
 * machine-readable cause so UI and telemetry can branch on it without
 * substring-matching a message string.
 *
 * - `aborted` — the job's AbortSignal fired (pause, cancel, dispose,
 *   connectivity drop). Never surfaced as a failure to the user.
 * - `offline` — the request could not leave the device.
 * - `network` — transport failure with no HTTP response.
 * - `timeout` — the request or transfer exceeded its deadline.
 * - `server` — retryable server-side rejection (5xx, 429).
 * - `client` — deterministic server rejection (4xx). Retrying the same
 *   request cannot succeed.
 * - `contract` — the server answered 2xx but the receipt violated the
 *   contract (missing finalization/media reference).
 * - `processing` — the media pipeline rejected the asset (quarantined,
 *   integrity_failed, etc.).
 * - `missing_file` — the local media could not be read or measured.
 * - `exhausted` — the bounded retry budget ran out without a more
 *   specific cause.
 * - `unknown` — anything else; fails closed rather than guessing.
 */
export type UploadErrorCode =
  | 'aborted'
  | 'offline'
  | 'network'
  | 'timeout'
  | 'server'
  | 'client'
  | 'contract'
  | 'processing'
  | 'missing_file'
  | 'exhausted'
  | 'unknown';

/**
 * A durable upload job record. Only metadata + session state is persisted
 * — never the media payload itself, which remains on disk at `localPath`.
 */
export type UploadJob = {
  id: string;
  projectId: string;
  assetId: string;
  /** Local file URI (file://, ph://, content://, etc.). */
  localPath: string;
  fileName: string;
  /** Correctly derived MIME type — never `image/*` for video. */
  mimeType: string;
  /** Real file size in bytes, resolved via expo-file-system. Never 0. */
  sizeBytes: number;
  /** Multipart session state. Present only for multipart uploads. */
  session?: UploadSession;
  status: UploadJobStatus;
  /**
   * Current pipeline phase — see {@link UploadPhase}. Absent on jobs
   * persisted before the phase model; fall back with
   * `phaseForStatus(job.status)`.
   */
  phase?: UploadPhase;
  /** Normalized transfer source produced by the prepare phase. When set,
   *  transports read these bytes instead of `localPath`. */
  preparedSource?: PreparedUploadSource;
  /** What the prepare phase did — read alongside `preparedSource`.
   *  'skipped'/'failed' mean the original bytes were uploaded verbatim. */
  normalization?: UploadNormalization;
  /** Completion fraction 0–1 based on actual transmitted bytes. */
  progress: number;
  /** Resolved remote URL once the upload has been finalised. */
  remoteUrl?: string;
  /** Backend evidence that the object-store PUT was verified. Jobs created
   *  by the older manager do not have these fields and must be re-queued. */
  finalizationId?: string;
  mediaAssetId?: string;
  /** A successfully PUT object awaiting idempotent finalization. Persisting
   *  this checkpoint prevents a dropped finalize response from creating a
   *  second object on retry. */
  uploadedObject?: {
    uploadIntentId: string;
    bucket: string;
    key: string;
    publicUrl: string;
    contentType: string;
    sizeBytes: number;
    expiresAt: string;
  };
  error?: string;
  /** Typed failure cause paired with `error`. See {@link UploadErrorCode}. */
  errorCode?: UploadErrorCode;
  retries: number;
  maxRetries: number;
  /** Timestamp (ms) of the last real progress event. Used for stall detection. */
  lastProgressAt?: number;
  /** Folder/scope passed to the upload endpoint (e.g. "looks", "posters"). */
  folder: string;
  createdAt: number;
  updatedAt: number;
};

/** Progress snapshot for a single job. */
export interface UploadProgress {
  jobId: string;
  uploadedBytes: number;
  totalBytes: number;
  /** Completion fraction in the range 0–1 based on real bytes. */
  progress: number;
  /** Rolling-average throughput in bytes/second over the last ~4s of
   *  progress ticks. Undefined until enough samples exist — never a
   *  fabricated instantaneous rate. */
  bytesPerSecond?: number;
  /** Estimated seconds remaining at the current rolling rate. Undefined
   *  when the rate is unknown or zero. */
  etaSeconds?: number;
}

/** Listener invoked when an upload event occurs. */
export type UploadEventListener = (event: UploadEvent) => void;

/** Discriminated union of all events emitted by the upload manager. */
export type UploadEvent =
  | { type: 'jobAdded'; job: UploadJob }
  | { type: 'jobStarted'; job: UploadJob }
  | { type: 'progress'; progress: UploadProgress }
  | { type: 'jobConfirming'; job: UploadJob }
  /** The job moved between pipeline phases (idle → preparing →
   *  transferring → finalizing → done). `job` is the post-transition
   *  snapshot. */
  | { type: 'jobPhaseChanged'; job: UploadJob; phase: UploadPhase }
  | { type: 'jobComplete'; job: UploadJob }
  | { type: 'jobFailed'; job: UploadJob; error: string; code: UploadErrorCode }
  | { type: 'jobStalled'; job: UploadJob; error: string }
  /** The job was deliberately cancelled and removed from the store.
   *  `job` is the pre-removal snapshot — cancellation is an explicit
   *  terminal transition, not a silent disappearance. */
  | { type: 'jobCancelled'; job: UploadJob }
  | { type: 'allComplete'; projectId: string }
  | { type: 'connectivityChanged'; online: boolean };

/**
 * Parameters accepted by `UploadManager.queueUpload`. Fields that the
 * manager owns (`id`, `retries`, `progress`, `status`, timestamps,
 * `sizeBytes`, `mimeType`) are intentionally omitted — the manager
 * resolves `mimeType` and `sizeBytes` from the local file.
 */
export type QueueUploadParams = {
  projectId: string;
  assetId: string;
  /** Local file URI. */
  localPath: string;
  /** Optional file name; derived from `localPath` if omitted. */
  fileName?: string;
  /** Optional MIME hint; detected from extension if omitted. */
  mimeType?: string;
  /** Optional asset-type hint ("image" | "video" | "audio") for MIME fallback. */
  assetType?: string;
  folder: string;
  maxRetries?: number;
};

/** Aggregate progress for a project's upload jobs. */
export interface ProjectProgress {
  complete: number;
  total: number;
  uploadedBytes: number;
  totalBytes: number;
  /** Aggregate completion fraction 0–1 based on real bytes. */
  progress: number;
}

export interface UploadWaitOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Exact queue entries owned by the caller. Omit for a project-wide wait. */
  jobIds?: readonly string[];
}

// ── Constants ───────────────────────────────────────────────────────

/** Minimum part size for S3 multipart upload (5 MB). */
export const DEFAULT_PART_SIZE = 5 * 1024 * 1024; // 5 MB

/** Files below this threshold use single-PUT even when multipart is available. */
export const MULTIPART_THRESHOLD_BYTES = 10 * 1024 * 1024; // 10 MB

/** No progress for this many ms during 'uploading' → transition to 'stalled'. */
export const STALL_THRESHOLD_MS = 15_000; // 15 seconds
