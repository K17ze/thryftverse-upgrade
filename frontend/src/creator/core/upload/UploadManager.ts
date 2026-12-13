import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/legacy';
import { ApiRequestError, fetchJson } from '../../../lib/apiClient';
import { finalizePresignedMedia, MediaPollTimeoutError, MediaProcessingError, publishedMediaUrl, waitForPublishableMedia } from '../../../services/mediaUpload';
import { putFile } from '../../../platform/media/nativeUploadTransport';
import { createStableId } from '../../../utils/createStableId';
import { detectMimeType, deriveFileName } from './MimeDetector';
import { abortableSleep, computeBackoff } from './UploadBackoff';
import { namespaceT } from '../../../i18n/i18n';
import { MultipartUploader, UploadContractError } from './MultipartUploader';
import type { MultipartCompleteResult } from './MultipartUploader';
import type { UploadJobStore } from './UploadJobStore';
import { isRetryablePhaseFailure, phaseForStatus } from './UploadPhase';
import { normalizeUploadSource, preparedSourceUsable } from './mediaNormalization';
import type {
  UploadErrorCode,
  UploadEvent,
  UploadEventListener,
  UploadJob,
  UploadPhase,
  UploadProgress,
  UploadSession,
  PreparedUploadSource,
  QueueUploadParams,
  ProjectProgress,
  UploadWaitOptions,
} from './UploadTypes';
import { MULTIPART_THRESHOLD_BYTES, STALL_THRESHOLD_MS } from './UploadTypes';

/** Terminal jobs (completed/failed) are purged from the store once their
 *  last update is this old — they carry no recovery value beyond it. */
const TERMINAL_JOB_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/** Deadline for one prepare-phase operation. Normalization produces no
 *  byte progress to judge a stall by (the stall checker skips
 *  'preparing'), so a hung native decode/stat would otherwise pin the job
 *  in 'uploading' forever — the deadline turns it into a 'timeout'
 *  failure the phase retry policy can re-attempt. Generous enough that a
 *  legitimately slow decode on a large HEIC never false-fires. */
const PREPARE_TIMEOUT_MS = 120_000;

/** Default maximum concurrent uploads. */
const DEFAULT_MAX_CONCURRENT = 2;
/** Default maximum retry attempts per job. */
const DEFAULT_MAX_RETRIES = 5;

/** Response shape from `POST /uploads/presign`. */
interface PresignResponse {
  uploadIntentId: string;
  bucket: string;
  key: string;
  url: string;
  publicUrl: string;
  contentType: string;
  sizeBytes: number;
  maxSizeBytes: number;
  expiresInSeconds: number;
  expiresAt: string;
}

/**
 * Result of a single upload attempt. The manager uses this to decide
 * whether to retry, pause, or mark the job complete.
 */
interface UploadAttemptResult {
  ok: boolean;
  remoteUrl?: string;
  finalizationId?: string;
  mediaAssetId?: string;
  uploadedBytes?: number;
  error?: string;
  /** Typed cause paired with `error` — see {@link UploadErrorCode}. */
  errorCode?: UploadErrorCode;
}

/**
 * Map an upload failure to its typed {@link UploadErrorCode} —
 * the client-side mirror of `media_processor`'s recovered error
 * constants. Typed checks (instanceof / HTTP status) win over message
 * inspection; a message sniff is only the last resort for plain `Error`s
 * thrown by the XHR transport, and anything unrecognised fails closed as
 * `unknown` rather than guessing.
 */
export function classifyUploadError(err: unknown): UploadErrorCode {
  if (err instanceof MediaProcessingError) return 'processing';
  if (err instanceof MediaPollTimeoutError) return 'timeout';
  if (err instanceof UploadContractError) return 'contract';
  if (err instanceof ApiRequestError) {
    const status = err.status;
    if (status === undefined) {
      return /offline/i.test(err.message) ? 'offline' : 'network';
    }
    if (status === 408) return 'timeout';
    if (status === 429 || status >= 500) return 'server';
    if (status >= 400 && status < 500) return 'client';
    return 'unknown';
  }
  if (typeof err === 'object' && err !== null
    && (err as { name?: string }).name === 'AbortError') {
    return 'aborted';
  }
  if (err instanceof Error) {
    if (err.message === 'Aborted') return 'aborted';
    if (/timed?\s?out/i.test(err.message)) return 'timeout';
    if (/could not determine file size|inaccessible/i.test(err.message)) {
      return 'missing_file';
    }
    if (/network/i.test(err.message)) return 'network';
  }
  return 'unknown';
}

/**
 * Genuine resumable upload manager.
 *
 * Replaces the previous whole-Blob PUT with:
 *
 * - **Correct MIME** — `MimeDetector` derives the real type from the
 *   file extension. Never `image/*` for video.
 * - **Real file size** — `expo-file-system.getInfoAsync` resolves the
 *   actual byte count. Never 0.
 * - **Real byte progress** — `XMLHttpRequest.upload.onprogress` reports
 *   actual transmitted bytes / total bytes. No fake interpolation.
 * - **Multipart (resumable)** — when the backend supports it and the
 *   file exceeds the threshold, `MultipartUploader` splits the file
 *   into 5 MB parts. On failure, only the failed part is retried. On
 *   app restart, completed parts (with ETags) are skipped.
 * - **Single-PUT (retryable)** — when multipart is unavailable or the
 *   file is small, a single XHR PUT with real progress is used. On
 *   failure, the whole file is re-uploaded. This is honestly labeled
 *   "Retryable", not "Resumable".
 *
 * ## Idempotency
 *
 * Duplicate `queueUpload` calls for the same `(projectId, assetId,
 * localPath)` are de-duplicated — the existing job ID is returned
 * instead of creating a duplicate upload.
 *
 * ## Background behaviour
 *
 * When the app is backgrounded, the JS thread may be suspended. XHR
 * uploads in-flight will be paused by the OS and may fail on resume.
 * The manager retries automatically. True background upload (surviving
 * process kill) requires a native module (e.g. `react-native-s3-bg-uploader`
 * or `expo-file-system` upload tasks with background session) — see the
 * "Future work" section in the module report.
 */
export class UploadManager {
  private jobStore: UploadJobStore;
  private maxConcurrent: number;
  private listeners: Set<UploadEventListener> = new Set();
  private activeUploads: Map<string, AbortController> = new Map();
  /** In-memory mirror of persisted jobs for synchronous access. */
  private jobsCache: Map<string, UploadJob> = new Map();
  private processing = false;
  private readonly isScopeCurrent: () => boolean;
  private disposed = false;
  private readonly disposalController = new AbortController();
  /** Per-job timestamp (ms) of the last progress persist to the job store.
   *  Progress events fire very frequently; throttling the AsyncStorage
   *  write to at most once every 500ms avoids a storm of read-modify-write
   *  cycles that can starve the JS thread on large multipart uploads. The
   *  throttle is keyed per job — a shared timestamp lets one chatty job
   *  starve a concurrent job's checkpointing indefinitely. The in-memory
   *  cache is still updated on every event so the UI stays responsive. */
  private readonly lastProgressPersistMs = new Map<string, number>();
  /** Multipart uploader (lazy-initialised). */
  private multipartUploader: MultipartUploader;
  /** Whether multipart transport is enabled. Defaults to true — the backend
   *  exposes /uploads/multipart/* endpoints for resumable large-file uploads. */
  private multipartEnabled: boolean;
  /** Interval handle for the periodic stall-detection checker. Stored so it
   *  could be cleared if the manager is ever torn down. */
  private stallCheckInterval: ReturnType<typeof setInterval> | undefined;
  private hydrationPromise: Promise<void> | null = null;
  /** Connectivity gate — while false no new jobs start and in-flight
   *  uploads are aborted back to 'queued' so they resume on reconnect.
   *  Defaults true; the host wires real NetInfo state via `setOnline`. */
  private isOnline = true;
  /** Job ids whose in-flight attempts were aborted by a connectivity drop
   *  (as opposed to a user pause or cancel). `processJob` consults this so
   *  the unwinding attempt leaves the job 'queued' instead of 'failed'. */
  private readonly offlineAborted = new Set<string>();
  /** Job ids currently inside a bounded retry-backoff sleep. A scheduled
   *  wait between attempts is not a stall — `checkStalledJobs` skips these
   *  so a healthy retry is never misreported as a frozen upload. */
  private readonly retryBackoff = new Set<string>();
  /** In-flight `queueUpload` calls keyed by the dedup tuple — closes the
   *  async gap between the existing-job check and job insertion. */
  private readonly pendingEnqueues = new Map<string, Promise<string>>();
  /** Rolling throughput samples per job: (timestamp, cumulative bytes)
   *  pairs kept for ~4s so ETA is a real rate, not a point estimate.
   *  Entries are dropped when a job reaches a terminal state. */
  private readonly throughputSamples = new Map<string, { t: number; bytes: number }[]>();
  /** Last emitted progress snapshot per job — lets consumers aggregate
   *  throughput/ETA without subscribing to every tick. */
  private readonly progressSnapshots = new Map<string, UploadProgress>();

  constructor(
    jobStore: UploadJobStore,
    options?: {
      maxConcurrent?: number;
      multipartEnabled?: boolean;
      partSize?: number;
    },
    isScopeCurrent: () => boolean = () => true,
  ) {
    this.jobStore = jobStore;
    this.isScopeCurrent = isScopeCurrent;
    this.maxConcurrent = options?.maxConcurrent ?? DEFAULT_MAX_CONCURRENT;
    this.multipartEnabled = options?.multipartEnabled ?? true;
    this.multipartUploader = new MultipartUploader({
      partSize: options?.partSize,
    });
    // Stall detection: poll every 5 seconds for uploads that haven't
    // received a progress event within STALL_THRESHOLD_MS. Transition
    // them to 'stalled' so the UI can surface feedback instead of a
    // frozen progress bar.
    this.stallCheckInterval = setInterval(() => this.checkStalledJobs(), 5_000);
  }

  /**
   * Queue a new upload job. Generates an id, resolves MIME type and real
   * file size, initialises state and timestamps. Returns the job id.
   *
   * **Idempotent**: if a job already exists for the same `(projectId,
   * assetId, localPath)`, the existing job id is returned — no duplicate
   * upload is created. This prevents duplicate Publish taps from
   * creating duplicate remote objects.
   *
   * Does not start processing — call `processQueue()` (or rely on
   * auto-processing) to begin.
   */
  async queueUpload(params: QueueUploadParams): Promise<string> {
    if (!this.isActive()) throw new Error('Upload account changed. Please try again.');
    // In-flight dedup: the existing-job check below happens before the
    // async `resolveFileSize` call, so two concurrent calls for the same
    // asset would both pass it and create duplicate jobs. Join on a
    // shared promise keyed by the same (projectId, assetId, localPath)
    // tuple `findExistingJob` uses, so the second caller waits for the
    // first and then sees its job in the cache.
    const dedupeKey = `${params.projectId}:${params.assetId}:${params.localPath}`;
    const pending = this.pendingEnqueues.get(dedupeKey);
    if (pending) return pending;

    const task = this.queueUploadInner(params).finally(() => {
      this.pendingEnqueues.delete(dedupeKey);
    });
    this.pendingEnqueues.set(dedupeKey, task);
    return task;
  }

  private async queueUploadInner(params: QueueUploadParams): Promise<string> {
    await this.hydrate();
    if (!this.isActive()) throw new Error('Upload account changed. Please try again.');

    // Idempotency: check for an existing job with the same key.
    const existingJob = this.findExistingJob(params);
    if (existingJob) {
      // Jobs completed by the former manager contain only the raw presign
      // URL. They are not trusted publication receipts and must pass through
      // the verified upload flow before they can be reused.
      if (existingJob.status === 'completed' && (!existingJob.finalizationId || !existingJob.remoteUrl)) {
        await this.persistState(existingJob.id, {
          status: 'queued',
          progress: 0,
          remoteUrl: undefined,
          error: undefined,
          errorCode: undefined,
          retries: 0,
        });
        void this.processQueue();
        return existingJob.id;
      }
      // If the existing job is in a terminal state, re-queue it. A
      // `cancelled` row survives only when the removal write failed —
      // a fresh queueUpload for the same asset is new intent and
      // supersedes the old cancellation.
      if (existingJob.status === 'failed' || existingJob.status === 'paused'
        || existingJob.status === 'cancelled') {
        await this.persistState(existingJob.id, {
          status: 'queued',
          error: undefined,
          errorCode: undefined,
          retries: 0,
        });
        void this.processQueue();
        return existingJob.id;
      }
      // Otherwise return the existing job without creating a duplicate.
      return existingJob.id;
    }

    const id = createStableId('upload');
    const fileName = params.fileName ?? deriveFileName(params.localPath);
    const mimeType = params.mimeType ?? detectMimeType(fileName, params.assetType);

    // Resolve real file size. Never 0.
    const sizeBytes = await this.resolveFileSize(params.localPath);
    if (!this.isActive()) throw new Error('Upload account changed. Please try again.');

    // Pre-validate against the maximum allowed file size. Failing early
    // here avoids wasting a presign round-trip (and potentially starting a
    // multipart session) for a file that can never be accepted.
    const MAX_FILE_SIZE = 500 * 1024 * 1024; // 500MB
    if (sizeBytes > MAX_FILE_SIZE) {
      throw new Error('File too large. Maximum size is 500MB.');
    }

    const now = Date.now();
    const job: UploadJob = {
      id,
      projectId: params.projectId,
      assetId: params.assetId,
      localPath: params.localPath,
      fileName,
      mimeType,
      sizeBytes,
      status: 'queued',
      progress: 0,
      retries: 0,
      maxRetries: params.maxRetries ?? DEFAULT_MAX_RETRIES,
      folder: params.folder,
      createdAt: now,
      updatedAt: now,
    };
    await this.jobStore.addJob(job);
    if (!this.isActive()) throw new Error('Upload account changed. Please try again.');
    this.jobsCache.set(id, job);
    this.emit({ type: 'jobAdded', job });
    // Kick off processing so callers don't need to call processQueue manually.
    void this.processQueue();
    return id;
  }

  /**
   * Current connectivity gate state. Updated by the host's NetInfo wiring
   * via {@link setOnline}; while `false` the queue is parked.
   */
  get online(): boolean {
    return this.isOnline;
  }

  /**
   * Update the connectivity gate.
   *
   * - **Going offline** — every in-flight upload's AbortController fires;
   *   its owning `processJob` unwinds and leaves the job `queued` (waiting
   *   for connectivity — not `paused`, which is user intent, and not
   *   `failed`, which is a real error). The `activeUploads` entries are
   *   removed by each `processJob`'s `finally` block, so a reconnect that
   *   lands mid-unwind can never start a duplicate attempt: `pickNextJob`
   *   still skips the job until the old attempt releases its slot.
   * - **Coming online** — the queue is kicked so parked jobs resume from
   *   their last checkpoint (multipart parts with ETags are skipped by the
   *   uploader; single-PUT jobs restart the byte stream honestly).
   */
  setOnline(online: boolean): void {
    if (!this.isActive()) return;
    if (online === this.isOnline) return;
    this.isOnline = online;
    this.emit({ type: 'connectivityChanged', online });
    if (!online) {
      for (const [jobId, controller] of this.activeUploads) {
        this.offlineAborted.add(jobId);
        controller.abort();
        const job = this.jobsCache.get(jobId);
        // Terminal jobs stay settled and 'paused' is user intent — a
        // connectivity drop must never rewrite either into 'queued',
        // which would silently resurrect them on reconnect.
        if (job && job.status !== 'completed' && job.status !== 'failed'
          && job.status !== 'paused' && job.status !== 'cancelled') {
          void this.persistState(jobId, {
            status: 'queued',
            error: undefined,
            errorCode: undefined,
          });
        }
      }
      return;
    }
    void this.processQueue();
  }

  /**
   * Start processing queued jobs up to `maxConcurrent`. Safe to call
   * repeatedly; concurrent calls are coalesced via the `processing` flag.
   * No-ops while offline — jobs stay `queued` until connectivity returns.
   */
  async processQueue(): Promise<void> {
    if (!this.isActive()) return;
    if (this.processing || !this.isOnline) return;
    this.processing = true;
    try {
      await this.hydrate();
      if (!this.isActive()) return;

      while (this.activeUploads.size < this.maxConcurrent) {
        if (!this.isActive()) break;
        const next = this.pickNextJob();
        if (!next) break;
        // Fire-and-forget; the loop continues as slots free up.
        void this.processJob(next);
      }
    } catch {
      // A later queue or recovery request can retry a transient storage read.
    } finally {
      this.processing = false;
    }
  }

  /**
   * Pause a specific job. Aborts an in-flight upload if present.
   * Terminal jobs (`completed`/`failed`) cannot be paused — flipping a
   * settled job back to 'paused' fabricates pending work that does not
   * exist. Re-queueing is the only legal transition out of a terminal
   * state (see `retryJob` / `resumeJob`).
   */
  pauseJob(jobId: string): void {
    if (!this.isActive()) return;
    const controller = this.activeUploads.get(jobId);
    const current = this.jobsCache.get(jobId);
    if (current && (current.status === 'completed' || current.status === 'failed'
      || current.status === 'cancelled')) {
      return;
    }
    // Abort but do NOT delete the entry — the owning processJob removes it
    // in its `finally`. Deleting here opens a window where resumeJob's
    // `activeUploads.has` guard passes while the first attempt is still
    // unwinding, spawning a second processJob for the same job.
    if (controller) controller.abort();
    void this.persistState(jobId, { status: 'paused' });
  }

  /**
   * Resume a paused or failed job by re-queueing it for processing.
   * No-ops for jobs with a live attempt — flipping an in-flight job back
   * to 'queued' would both corrupt its status mid-attempt and queue a
   * duplicate drive the moment the running attempt frees its slot.
   */
  async resumeJob(jobId: string): Promise<void> {
    if (!this.isActive()) return;
    const current = this.jobsCache.get(jobId);
    if (!current || this.activeUploads.has(jobId)) return;
    if (current.status !== 'paused' && current.status !== 'failed') return;
    if (current.session) {
      const session = { ...current.session, presignedUrls: {} };
      this.jobsCache.set(jobId, { ...current, session });
      await this.jobStore.updateJob(jobId, { session });
      if (!this.isActive()) return;
    }
    await this.persistState(jobId, {
      status: 'queued',
      error: undefined,
      errorCode: undefined,
    });
    void this.processQueue();
  }

  /**
   * Cancel a job: abort any in-flight upload, abort multipart session, and
   * remove from the store. Emits `jobCancelled` so subscribers observe an
   * explicit `Cancelled` transition (media_processor StateTag parity)
   * rather than a silent disappearance.
   *
   * The `cancelled` tag is persisted BEFORE the removal write: the store
   * swallows AsyncStorage failures, so a failed remove would otherwise
   * leave the last live status (e.g. 'uploading') on disk — which the
   * next launch's rehydration would revive as 'queued'. A terminal
   * `cancelled` row can never resurrect; if it survives, retention
   * purges it like any other settled job.
   */
  async cancelJob(jobId: string, pendingOnly = false): Promise<void> {
    if (!this.isActive()) return;
    await this.hydrate();
    if (!this.isActive()) return;
    const job = this.jobsCache.get(jobId);
    if (pendingOnly && (!job || job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled')) return;
    const controller = this.activeUploads.get(jobId);
    // Same contract as pauseJob — abort in place; processJob's finally
    // owns the removal so a concurrent resume can never double-drive.
    if (controller) controller.abort();
    const snapshot = job
      ? { ...job, status: 'cancelled' as const, updatedAt: Date.now() }
      : undefined;
    if (snapshot) this.jobsCache.set(jobId, snapshot);
    // Persist the terminal marker before releasing the job's resources.
    await this.jobStore.updateJob(jobId, { status: 'cancelled' });
    if (!this.isActive()) return;
    // Abort the multipart session if one exists.
    if (snapshot?.session) {
      await this.multipartUploader.abort(snapshot.session, snapshot.localPath);
      if (!this.isActive()) return;
    }
    this.jobsCache.delete(jobId);
    this.clearThroughput(jobId);
    await this.jobStore.removeJob(jobId);
    if (snapshot) this.emit({ type: 'jobCancelled', job: snapshot });
  }

  /** Retry a failed job: reset retry counter and re-queue. */
  async retryJob(jobId: string): Promise<void> {
    if (!this.isActive()) return;
    const current = this.jobsCache.get(jobId);
    if (!current || this.activeUploads.has(jobId)) return;
    if (current.status !== 'failed') return;
    await this.persistState(jobId, {
      status: 'queued',
      retries: 0,
      error: undefined,
      errorCode: undefined,
    });
    void this.processQueue();
  }

  /** Get all jobs for a project (from the in-memory cache, hydrated lazily). */
  async getJobs(projectId: string): Promise<UploadJob[]> {
    if (!this.isActive()) return [];
    await this.hydrate();
    if (!this.isActive()) return [];
    const result: UploadJob[] = [];
    for (const job of this.jobsCache.values()) {
      if (job.projectId === projectId) result.push(job);
    }
    return result;
  }

  /** Snapshot the live hydrated queue without crash-recovery normalization. */
  async getAllJobs(): Promise<UploadJob[]> {
    await this.hydrate();
    if (!this.isActive()) return [];
    return [...this.jobsCache.values()];
  }

  /** Restore persisted jobs after process start and resume recoverable work. */
  async resumePendingJobs(): Promise<void> {
    if (!this.isActive()) return;
    await this.hydrate();
    if (!this.isActive()) return;
    for (const job of this.jobsCache.values()) {
      if (!this.activeUploads.has(job.id) && (
        job.status === 'uploading' || job.status === 'initiating'
        || job.status === 'stalled' || job.status === 'confirming'
      )) {
        await this.persistState(job.id, {
          status: 'queued',
          error: undefined,
          errorCode: undefined,
        });
      }
    }
    await this.processQueue();
  }

  /**
   * Reconcile persisted upload state on app relaunch.
   *
   * The OS may kill the JS runtime while uploads are in-flight. On the next
   * launch, persisted jobs can be left in transient states (`uploading`,
   * `initiating`, `stalled`) that no longer have a live network request
   * behind them. This method:
   *
   * 1. Hydrates the in-memory cache from AsyncStorage.
   * 2. Counts every recoverable job (`queued`, `uploading`, `initiating`,
   *    `stalled`) so the UI can surface "N uploads resumed" truthfully.
   * 3. Rewrites non-`queued` recoverable jobs to `queued` and clears their
   *    error. Already-`queued` jobs are counted but NOT mutated — they are
   *    already in the correct state and a redundant write would pollute
   *    the mutation history tests rely on.
   * 4. Leaves terminal jobs (`completed`, `failed`, `paused`) untouched.
   * 5. Kicks `processQueue()` so re-queued jobs actually start.
   *
   * This is JS-only reconciliation. It does NOT claim native background
   * upload survival — a job interrupted by process death loses its
   * in-flight bytes and restarts from the last persisted checkpoint
   * (multipart parts with ETags are skipped by the uploader).
   *
   * Idempotent: a second call counts the same queued jobs and applies no
   * further status transitions.
   */
  async reconcileOnStartup(): Promise<{ resumedCount: number }> {
    if (!this.isActive()) return { resumedCount: 0 };
    await this.hydrate();
    if (!this.isActive()) return { resumedCount: 0 };
    let resumedCount = 0;
    const recoverable: UploadJob['status'][] = ['queued', 'uploading', 'initiating', 'stalled', 'confirming'];
    for (const job of this.jobsCache.values()) {
      if (this.activeUploads.has(job.id) || !recoverable.includes(job.status)) continue;
      resumedCount += 1;
      if (job.status !== 'queued') {
        await this.persistState(job.id, {
          status: 'queued',
          error: undefined,
          errorCode: undefined,
        });
        if (!this.isActive()) return { resumedCount: 0 };
      }
    }
    await this.processQueue();
    return { resumedCount };
  }

  /** Stop timers and abort active work when the JS runtime is torn down. */
  dispose(): void {
    this.disposed = true;
    this.disposalController.abort();
    this.listeners.clear();
    if (this.stallCheckInterval) clearInterval(this.stallCheckInterval);
    this.stallCheckInterval = undefined;
    // Mark each in-flight job offline-aborted AND requeue it — an
    // unwinding attempt must not write 'failed' over a job whose only
    // sin is the runtime going away. On the next launch the row hydrates
    // as 'queued' and auto-resumes. The activeUploads entries stay until
    // each processJob's finally removes them — clearing the map here
    // would let processQueue double-drive a job mid-unwind.
    for (const [jobId, controller] of this.activeUploads) {
      this.offlineAborted.add(jobId);
      controller.abort();
      // Same guard as setOnline: teardown must not resurrect terminal or
      // user-paused jobs into 'queued'.
      const job = this.jobsCache.get(jobId);
      if (job && job.status !== 'completed' && job.status !== 'failed'
        && job.status !== 'paused' && job.status !== 'cancelled') {
        void this.persistState(jobId, {
          status: 'queued',
          error: undefined,
          errorCode: undefined,
        });
      }
    }
  }

  private async hydrate(): Promise<void> {
    if (!this.isActive()) return;
    if (this.jobsCache.size > 0) return;
    if (!this.hydrationPromise) {
      this.hydrationPromise = this.jobStore.loadJobs()
        .then((jobs) => {
          if (!this.isActive()) return;
          // Terminal-job retention: completed/failed jobs serve no
          // recovery purpose after the retention window and would
          // otherwise grow AsyncStorage unboundedly across sessions.
          // Paused/queued jobs are user intent or pending work — kept.
          const cutoff = Date.now() - TERMINAL_JOB_RETENTION_MS;
          for (const job of jobs) {
            if (
              (job.status === 'completed' || job.status === 'failed'
                || job.status === 'cancelled')
              && job.updatedAt < cutoff
            ) {
              void this.jobStore.removeJob(job.id);
              continue;
            }
            // Rows persisted before the phase model have no `phase` —
            // derive the honest fallback from their lifecycle status.
            this.jobsCache.set(
              job.id,
              job.phase ? job : { ...job, phase: phaseForStatus(job.status) },
            );
          }
        })
        .finally(() => {
          this.hydrationPromise = null;
        });
    }
    await this.hydrationPromise;
  }

  private isActive(): boolean {
    return !this.disposed && this.isScopeCurrent();
  }

  private waitForPoll(intervalMs: number, callerSignal?: AbortSignal): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const disposalSignal = this.disposalController.signal;
      if (disposalSignal.aborted || callerSignal?.aborted) {
        reject(new Error('Upload wait aborted.'));
        return;
      }
      const cleanup = () => {
        clearTimeout(timer);
        disposalSignal.removeEventListener('abort', abort);
        callerSignal?.removeEventListener('abort', abort);
      };
      const abort = () => {
        cleanup();
        reject(new Error('Upload wait aborted.'));
      };
      const timer = setTimeout(() => {
        cleanup();
        resolve();
      }, intervalMs);
      disposalSignal.addEventListener('abort', abort, { once: true });
      callerSignal?.addEventListener('abort', abort, { once: true });
    });
  }

  /**
   * True when every job for a project is in the `completed` state.
   * `cancelled` rows (survivors of a failed removal write) are excluded —
   * dropped work is not pending work and must not pin "complete" false.
   */
  async isProjectComplete(projectId: string): Promise<boolean> {
    const jobs = (await this.getJobs(projectId))
      .filter((j) => j.status !== 'cancelled');
    if (jobs.length === 0) return true;
    return jobs.every((j) => j.status === 'completed');
  }

  /**
   * Wait until all jobs for a project reach a terminal state (`completed`
   * or `failed`). Resolves with the final job list so the caller can
   * inspect `remoteUrl` on each completed job and detect failures.
   *
   * `paused` jobs count as settled — pausing is user intent, and a paused
   * upload must not pin the caller's wait forever; the returned list still
   * carries `status: 'paused'` so the caller can report it honestly.
   * `opts.signal` aborts the wait and `opts.timeoutMs` bounds it; both
   * resolve with the latest job list rather than throwing so the caller
   * inspects statuses the same way on every exit path.
   *
   * Polls at `intervalMs` (default 250 ms) to avoid tight loops.
   */
  async waitForProjectCompletion(
    projectId: string,
    intervalMs = 250,
    opts?: UploadWaitOptions,
  ): Promise<UploadJob[]> {
    if (!this.isActive()) throw new Error('Upload account changed while waiting for completion.');
    // First, make sure the queue is processing.
    void this.processQueue();

    const deadline = opts?.timeoutMs !== undefined ? Date.now() + opts.timeoutMs : undefined;

    const selectedIds = opts?.jobIds && new Set(opts.jobIds);
    const readJobs = async () => {
      const jobs = await this.getJobs(projectId);
      return selectedIds ? jobs.filter((job) => selectedIds.has(job.id)) : jobs;
    };

    // Poll until all jobs are settled.
    // eslint-disable-next-line no-constant-condition
    while (true) {
      if (!this.isActive()) throw new Error('Upload account changed while waiting for completion.');
      const jobs = await readJobs();
      if (!this.isActive()) throw new Error('Upload account changed while waiting for completion.');
      if (jobs.length === 0) return jobs;
      const allSettled = jobs.every(
        (j) => j.status === 'completed' || j.status === 'failed'
          || j.status === 'paused' || j.status === 'cancelled',
      );
      if (allSettled || opts?.signal?.aborted
        || (deadline !== undefined && Date.now() >= deadline)) {
        return jobs;
      }
      try {
        await this.waitForPoll(intervalMs, opts?.signal);
      } catch {
        if (!this.isActive()) throw new Error('Upload account changed while waiting for completion.');
        // Aborted mid-poll — return the latest list per the contract.
        return readJobs();
      }
    }
  }

  /** Subscribe to upload events. Returns an unsubscribe function. */
  subscribe(listener: UploadEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Aggregate progress for a project, based on real bytes. */
  async getProjectProgress(projectId: string): Promise<ProjectProgress> {
    const jobs = await this.getJobs(projectId);
    let complete = 0;
    let uploadedBytes = 0;
    let totalBytes = 0;
    for (const j of jobs) {
      // Cancelled leftovers carry no pending bytes — excluding them keeps
      // the aggregate fraction honest instead of pinning it below 1.
      if (j.status === 'cancelled') continue;
      // Aggregates count the bytes actually transferred — the prepared
      // (post-normalization) size when the prepare phase produced one.
      const bytes = j.preparedSource?.sizeBytes ?? j.sizeBytes;
      totalBytes += bytes;
      uploadedBytes += j.progress * bytes;
      if (j.status === 'completed') complete += 1;
    }
    return {
      complete,
      total: jobs.length,
      uploadedBytes,
      totalBytes,
      progress: totalBytes > 0 ? Math.min(1, uploadedBytes / totalBytes) : 0,
    };
  }

  // ── Internals ─────────────────────────────────────────────────────

  /**
   * Remove all completed/failed jobs for a project from the job store.
   * Called by the publish sheet after a successful publish so that stale
   * terminal jobs don't accumulate in AsyncStorage across sessions.
   * In-progress jobs are left untouched.
   */
  async clearProjectJobs(projectId: string): Promise<void> {
    const jobs = await this.getJobs(projectId);
    for (const job of jobs) {
      if (job.status === 'completed' || job.status === 'failed'
        || job.status === 'cancelled') {
        this.jobsCache.delete(job.id);
        await this.jobStore.removeJob(job.id);
        await this.releasePreparedSource(job);
      }
    }
  }

  /**
   * Delete the prepare-phase temp file once its job is gone.
   *
   * Normalization re-encodes an image into a cache-dir temp so a resumed or
   * retried upload can pick up the exact bytes it already prepared
   * (`preparedSourceUsable` gates reuse on that file existing). While the job
   * record lives, that file is load-bearing and must not be touched. Once the
   * job is terminal and removed, nothing can reference it again — so it is
   * deleted here rather than left for the OS to evict whenever it likes. On a
   * content-creation app that re-encodes every photo it publishes, the
   * difference between "evicted eventually" and "freed now" is real disk.
   *
   * Only the prepared copy is removed, never the source the user picked:
   * `preparedSource.uri` is always a manipulator output, and the original
   * lives on `localPath`. A non-file URI (remote, data:, a Photos reference)
   * is not ours to delete, so it is left alone.
   */
  private async releasePreparedSource(job: UploadJob): Promise<void> {
    const uri = job.preparedSource?.uri;
    if (!uri || !uri.startsWith('file://')) return;
    try {
      await FileSystem.deleteAsync(uri, { idempotent: true });
    } catch {
      // Best-effort. The OS reclaims cache-dir files regardless; failing to
      // pre-empt that must never surface as a job or publish error.
    }
  }

  /**
   * Process a single job: emit `jobStarted`, run the upload with retry,
   * and transition to `completed` or `failed`.
   */
  private async processJob(job: UploadJob): Promise<void> {
    const controller = new AbortController();
    this.activeUploads.set(job.id, controller);

    await this.persistState(job.id, { status: 'uploading' });
    if (!this.isActive()) {
      this.activeUploads.delete(job.id);
      return;
    }
    const started = this.jobsCache.get(job.id);
    if (started) this.emit({ type: 'jobStarted', job: started });

    try {
      const result = await this.runWithRetry(job, controller.signal);
      if (!this.isActive() || controller.signal.aborted) return;
      if (result.ok) {
        await this.persistState(job.id, {
          status: 'completed',
          phase: 'done',
          progress: 1,
          remoteUrl: result.remoteUrl,
          finalizationId: result.finalizationId,
          mediaAssetId: result.mediaAssetId,
          error: undefined,
          errorCode: undefined,
        });
        const done = this.jobsCache.get(job.id);
        if (done) {
          this.emit({ type: 'jobPhaseChanged', job: done, phase: 'done' });
          this.emit({ type: 'jobComplete', job: done });
        }
        await this.maybeEmitAllComplete(job.projectId);
      } else {
        // If the job was paused while the upload was in flight (pauseJob
        // aborted the controller), don't overwrite it with 'failed' here —
        // the user intentionally paused, not the network failing. Likewise a
        // connectivity drop aborts the attempt but leaves the job 'queued'
        // so it resumes on reconnect — never a failure. The controller's
        // own signal is the source of truth: a deliberate abort is never a
        // failure regardless of what status a concurrent pause/resume
        // interleave left on the job.
        const current = this.jobsCache.get(job.id);
        if (
          controller.signal.aborted ||
          current?.status === 'paused' ||
          current?.status === 'cancelled' ||
          this.offlineAborted.has(job.id)
        ) {
          return;
        }
        const code = result.errorCode ?? 'unknown';
        await this.persistState(job.id, {
          status: 'failed',
          error: result.error ?? 'Unknown upload error',
          errorCode: code,
        });
        const failed = this.jobsCache.get(job.id);
        if (failed) {
          this.emit({
            type: 'jobFailed',
            job: failed,
            error: failed.error ?? 'Unknown upload error',
            code: failed.errorCode ?? code,
          });
        }
      }
    } catch (err: unknown) {
      // pauseJob calls controller.abort() and sets status to 'paused'.
      // The AbortError surfaces here — check the current job status before
      // marking it failed. If the user paused, leave the paused status
      // intact and exit quietly. A connectivity abort (setOnline(false))
      // is the same shape — the job stays 'queued' for auto-resume.
      const current = this.jobsCache.get(job.id);
      if (
        !this.isActive() ||
        controller.signal.aborted ||
        current?.status === 'paused' ||
        current?.status === 'cancelled' ||
        this.offlineAborted.has(job.id)
      ) {
        return;
      }
      const message = err instanceof Error ? err.message : namespaceT('creator')('upload.unknownError');
      const code = classifyUploadError(err);
      await this.persistState(job.id, {
        status: 'failed',
        error: message,
        errorCode: code,
      });
      const failed = this.jobsCache.get(job.id);
      if (failed) {
        this.emit({ type: 'jobFailed', job: failed, error: message, code });
      }
    } finally {
      // Only release the slot if the map still points at THIS attempt's
      // controller — a late unwind must never evict a successor attempt's
      // AbortController (it would become an uncancellable zombie).
      if (this.activeUploads.get(job.id) === controller) {
        this.activeUploads.delete(job.id);
      }
      // A stale offline-abort marker must not survive into a future attempt
      // or it would swallow one real failure.
      this.offlineAborted.delete(job.id);
      this.clearThroughput(job.id);
      // Fill any freed slot.
      void this.processQueue();
    }
  }

  /**
   * Run the upload for a job, retrying up to `maxRetries` with
   * exponential backoff + jitter. Honours an AbortSignal for
   * cancellation/pause.
   */
  private async runWithRetry(
    job: UploadJob,
    signal: AbortSignal,
  ): Promise<UploadAttemptResult> {
    let lastError: string | undefined;
    let lastErrorCode: UploadErrorCode | undefined;
    // Always loop from 0 to maxRetries. Using job.retries as the start
    // meant resumed jobs got fewer retries than fresh ones — a job that
    // had already used 3 of 5 retries would only get 2 more on resume.
    // The retry counter is persisted below purely for telemetry/resume
    // visibility, not for controlling the loop bound.
    for (let attempt = 0; attempt < job.maxRetries; attempt++) {
      if (signal.aborted || !this.isActive()) {
        return { ok: false, error: 'Aborted', errorCode: 'aborted' };
      }
      // Persist retry counter for telemetry / resume visibility.
      await this.persistState(job.id, { retries: attempt });
      if (!this.isActive()) return { ok: false, error: 'Aborted', errorCode: 'aborted' };

      const current = this.jobsCache.get(job.id) ?? job;

      // ── preparing — IG UploadPhase.TRANSCODING parity ──────────────
      // Every attempt re-enters 'preparing': client-side normalization
      // runs before any bytes move, idempotently (a live preparedSource
      // is reused, a reclaimed temp file re-normalizes).
      await this.setPhase(job.id, 'preparing');
      let uploadSource: PreparedUploadSource;
      try {
        uploadSource = await this.prepareUploadSource(current, signal);
        if (!this.isActive() || signal.aborted) return { ok: false, error: 'Aborted', errorCode: 'aborted' };
      } catch (err: unknown) {
        if (signal.aborted) {
          return { ok: false, error: 'Aborted', errorCode: 'aborted' };
        }
        const code = classifyUploadError(err);
        lastError = err instanceof Error ? err.message : String(err);
        lastErrorCode = code;
        // 'preparing' retries only connectivity-adjacent codes — a local
        // decode/stat failure replays deterministically to the same end.
        if (!isRetryablePhaseFailure('preparing', code)
          || attempt >= job.maxRetries - 1) {
          return { ok: false, error: lastError, errorCode: code };
        }
        const delay = computeBackoff(attempt);
        this.retryBackoff.add(job.id);
        try {
          await abortableSleep(delay, signal);
        } finally {
          this.retryBackoff.delete(job.id);
        }
        if (signal.aborted) {
          return { ok: false, error: 'Aborted', errorCode: 'aborted' };
        }
        continue;
      }

      // A retry re-entering after a finalizing failure was left in
      // 'confirming' — restore 'uploading' so the status does not claim
      // post-transfer verification while the attempt is still preparing
      // or re-transferring bytes.
      const afterPrepare = this.jobsCache.get(job.id);
      if (afterPrepare && afterPrepare.status === 'confirming') {
        await this.persistState(job.id, { status: 'uploading' });
      }

      // ── transferring / finalizing — IG UploadPhase.UPLOADING +
      // SharePhase parity. Transitions below fire inside the transports.
      await this.setPhase(job.id, 'transferring');
      if (!this.isActive() || signal.aborted) return { ok: false, error: 'Aborted', errorCode: 'aborted' };

      try {
        // Choose transport on the bytes actually transferred: a
        // normalized image can shrink below the multipart threshold.
        if (this.multipartEnabled && uploadSource.sizeBytes > MULTIPART_THRESHOLD_BYTES) {
          return await this.performMultipartUpload(
            this.jobsCache.get(job.id) ?? current,
            uploadSource,
            signal,
          );
        }
        return await this.performSinglePutUpload(
          this.jobsCache.get(job.id) ?? current,
          uploadSource,
          signal,
        );
      } catch (err: unknown) {
        if (signal.aborted) {
          return { ok: false, error: 'Aborted', errorCode: 'aborted' };
        }
        lastError = err instanceof Error ? err.message : String(err);
        lastErrorCode = classifyUploadError(err);
        // Per-phase retry policy (isRetryablePhaseFailure): deterministic
        // codes never retry in any phase — client/contract/processing as
        // before, plus missing_file/exhausted which previously burned the
        // whole budget replaying a dead path or a spent counter.
        const failurePhase = this.jobsCache.get(job.id)?.phase ?? 'transferring';
        if (!isRetryablePhaseFailure(failurePhase, lastErrorCode)) {
          return { ok: false, error: lastError, errorCode: lastErrorCode };
        }
        // If more attempts remain, back off and continue. The job is
        // marked as inside a scheduled wait while sleeping so the stall
        // detector does not misreport a healthy retry as a frozen upload.
        if (attempt < job.maxRetries - 1) {
          const delay = computeBackoff(attempt);
          this.retryBackoff.add(job.id);
          try {
            await abortableSleep(delay, signal);
          } finally {
            this.retryBackoff.delete(job.id);
          }
          if (signal.aborted) {
            return { ok: false, error: 'Aborted', errorCode: 'aborted' };
          }
        }
      }
    }
    return {
      ok: false,
      error: lastError ?? 'Exhausted retries',
      errorCode: lastErrorCode ?? 'exhausted',
    };
  }

  /**
   * Persist a pipeline-phase transition and emit `jobPhaseChanged` with
   * the post-transition snapshot — IG mediapublisher parity: `phase` is
   * the serializable pipeline position (UploadPhase/SharePhase analog),
   * orthogonal to `status` (the SessionStatus analog).
   */
  private async setPhase(jobId: string, phase: UploadPhase): Promise<void> {
    await this.persistState(jobId, { phase });
    const job = this.jobsCache.get(jobId);
    if (job) this.emit({ type: 'jobPhaseChanged', job, phase });
  }

  /**
   * Prepare phase — the real client-side normalization (EXIF-orientation
   * bake-in) runs once per attempt, idempotently: a persisted
   * `preparedSource` is reused only while its temp file still exists —
   * the OS can reclaim cache files between attempts, so a dead reference
   * is re-normalized rather than trusted. A failed decode degrades to
   * the original bytes with `outcome: 'failed'` persisted — never fatal,
   * never fake. Returns the source the transports must send.
   */
  private async prepareUploadSource(
    job: UploadJob,
    signal: AbortSignal,
  ): Promise<PreparedUploadSource> {
    const persisted = job.preparedSource;
    if (persisted
      && (await this.withPrepareDeadline(preparedSourceUsable(persisted.uri), signal))) {
      return persisted;
    }
    const { prepared, normalization } = await this.withPrepareDeadline(
      normalizeUploadSource({
        localPath: job.localPath,
        fileName: job.fileName,
        mimeType: job.mimeType,
      }),
      signal,
    );
    await this.persistState(job.id, { preparedSource: prepared, normalization });
    return prepared ?? {
      uri: job.localPath,
      mimeType: job.mimeType,
      sizeBytes: job.sizeBytes,
      fileName: job.fileName,
    };
  }

  /**
   * Bound one prepare-phase operation against {@link PREPARE_TIMEOUT_MS}.
   * A hung native decode leaves no progress ticks for the stall checker
   * to see ('preparing' is deliberately skipped there), so the deadline
   * is the only truthful failure signal — it rejects with a 'timeout'-
   * classified error the phase retry policy re-attempts inside the
   * bounded budget, and a signal abort surfaces the AbortError
   * immediately so pause/cancel unwinds promptly. The losing branch of
   * the race still settles later; its outcome is detached so a late
   * rejection is never reported unhandled.
   */
  private async withPrepareDeadline<T>(
    work: Promise<T>,
    signal: AbortSignal,
  ): Promise<T> {
    const timeout = abortableSleep(PREPARE_TIMEOUT_MS, signal).then<T>(() => {
      throw new Error('Media preparation timed out before any bytes moved');
    });
    timeout.catch(() => {});
    return Promise.race([work, timeout]);
  }

  // ── Single-PUT transport (retryable, real byte progress) ──────────

  /**
   * Perform a single-PUT upload with real byte progress via
   * `XMLHttpRequest.upload.onprogress`.
   *
   * Flow:
   *   1. POST /uploads/presign → obtain presigned PUT URL
   *   2. XHR PUT the file to S3 with `upload.onprogress` for real bytes
   *   3. POST /uploads/finalize and wait for the canonical publishable asset
   *
   * This transport is **retryable** (the whole file is re-uploaded on
   * failure) but not **resumable** (no part-level checkpoint).
   */
  private async performSinglePutUpload(
    job: UploadJob,
    uploadSource: PreparedUploadSource,
    signal: AbortSignal,
  ): Promise<UploadAttemptResult> {
    // Whether this attempt entered with a persisted post-PUT checkpoint.
    // Only a checkpoint that predates the attempt can be stale — a fresh
    // PUT→finalize rejection is a live verdict, not dead evidence.
    const hadCheckpoint = Boolean(job.uploadedObject);
    let presign: PresignResponse;
    if (job.uploadedObject) {
      // A prior PUT completed but finalization was interrupted. Reconcile the
      // same object; do not create an orphaned duplicate on every retry.
      presign = {
        ...job.uploadedObject,
        url: '',
        maxSizeBytes: job.uploadedObject.sizeBytes,
        expiresInSeconds: Math.max(
          0,
          Math.floor((Date.parse(job.uploadedObject.expiresAt) - Date.now()) / 1000),
        ),
      };
    } else {
      presign = await this.presignAndPut(job, uploadSource, signal);
    }

    // The bytes have landed, but the job is not complete until the backend
    // verifies and publishes a canonical asset. Transition to 'confirming'
    // (status) + 'finalizing' (phase) so the UI can distinguish "bytes
    // transferring" from "server confirming" — IG SharePhase.POLLING parity.
    this.emitProgress(job.id, uploadSource.sizeBytes, uploadSource.sizeBytes);
    await this.persistState(job.id, { status: 'confirming', phase: 'finalizing' });
    const confirming = this.jobsCache.get(job.id);
    if (confirming) {
      this.emit({ type: 'jobConfirming', job: confirming });
      this.emit({ type: 'jobPhaseChanged', job: confirming, phase: 'finalizing' });
    }
    const finalize = (receipt: PresignResponse) => finalizePresignedMedia({
      presign: receipt,
      fileName: uploadSource.fileName,
      folder: job.folder,
      scopeRefId: job.projectId,
      metadata: { clientAssetId: job.assetId },
      signal,
    });
    let uploaded: Awaited<ReturnType<typeof finalizePresignedMedia>>;
    try {
      uploaded = await finalize(presign);
    } catch (err) {
      // A persisted `uploadedObject` checkpoint is only useful while the
      // server's upload intent survives and the stored object verifies.
      // 404/410 — the intent is gone; 422 — the object fails the server's
      // own HEAD verification. Replaying the checkpoint fails forever, so
      // drop it: the next attempt re-presigns instead of re-finalizing a
      // dead intent on every retry.
      const status = err instanceof ApiRequestError ? err.status : undefined;
      const deadCheckpoint = status === 404 || status === 410 || status === 422;
      if (!deadCheckpoint) throw err;
      await this.persistState(job.id, { uploadedObject: undefined });
      // Dead-checkpoint repair — the same one-shot policy the multipart
      // path applies to a dead session (re-initiate once, then let the
      // failure stand). Without it, a job killed between PUT and finalize
      // and resumed past the intent TTL fails 'client' even though a
      // re-upload recovers — divergent honesty from the segmented path.
      if (!hadCheckpoint || signal.aborted) throw err;
      await this.persistState(job.id, { status: 'uploading', phase: 'transferring' });
      const retransferring = this.jobsCache.get(job.id);
      if (retransferring) {
        this.emit({ type: 'jobPhaseChanged', job: retransferring, phase: 'transferring' });
      }
      presign = await this.presignAndPut(job, uploadSource, signal);
      this.emitProgress(job.id, uploadSource.sizeBytes, uploadSource.sizeBytes);
      await this.persistState(job.id, { status: 'confirming', phase: 'finalizing' });
      const reconfirming = this.jobsCache.get(job.id);
      if (reconfirming) {
        this.emit({ type: 'jobConfirming', job: reconfirming });
        this.emit({ type: 'jobPhaseChanged', job: reconfirming, phase: 'finalizing' });
      }
      uploaded = await finalize(presign);
    }

    return {
      ok: true,
      remoteUrl: uploaded.publicUrl,
      finalizationId: uploaded.finalizationId,
      mediaAssetId: uploaded.mediaAssetId,
      uploadedBytes: uploadSource.sizeBytes,
    };
  }

  /**
   * Presign a fresh object, PUT the prepared bytes to it, and persist the
   * post-PUT checkpoint so an interrupted finalize reconciles the same
   * idempotent object key instead of creating an orphan on retry.
   */
  private async presignAndPut(
    job: UploadJob,
    uploadSource: PreparedUploadSource,
    signal: AbortSignal,
  ): Promise<PresignResponse> {
    // Step 1 — presign via the backend (with auth + base URL).
    const presign = await fetchJson<PresignResponse>('/uploads/presign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: uploadSource.fileName,
        contentType: uploadSource.mimeType,
        folder: job.folder,
        sizeBytes: uploadSource.sizeBytes,
      }),
      signal,
    });

    // Step 2 — PUT the prepared file to S3 via the shared XHR transport
    // for real byte progress. RN's send({ uri }) can report event.total
    // as 0, so the prepared size is the progress denominator.
    await putFile(presign.url, uploadSource.uri, uploadSource.mimeType, {
      signal,
      onProgress: (loadedBytes, _totalBytes) => this.emitProgress(job.id, loadedBytes, uploadSource.sizeBytes),
    });

    // Persist the post-PUT checkpoint before finalization. If the response
    // to finalize is lost, retrying uses the same idempotent object key.
    await this.persistState(job.id, {
      uploadedObject: {
        uploadIntentId: presign.uploadIntentId,
        bucket: presign.bucket,
        key: presign.key,
        publicUrl: presign.publicUrl,
        contentType: presign.contentType,
        sizeBytes: presign.sizeBytes,
        expiresAt: presign.expiresAt,
      },
    });
    return presign;
  }

  // ── Multipart transport (resumable, per-part progress) ────────────

  /**
   * Perform a multipart upload. If the job already has a session (from a
   * previous interrupted attempt), resume from the last completed part.
   * Otherwise, initiate a new session.
   *
   * This transport is **resumable** — on failure, only the failed part
   * is retried. On app restart, completed parts (with ETags) are skipped.
   *
   * After the backend assembles the final object and creates the
   * media_asset row, this method polls until the asset reaches a
   * publishable state and returns the canonical URL — identical to the
   * single-PUT path's `finalizePresignedMedia` contract. The job is not
   * marked complete until the asset is processed and ready.
   */
  private async performMultipartUpload(
    job: UploadJob,
    uploadSource: PreparedUploadSource,
    signal: AbortSignal,
  ): Promise<UploadAttemptResult> {
    let session = job.session;

    // A persisted session is only valid for the bytes it was initiated
    // against. When the prepare phase produced a different source
    // (normalized size/mime), the old session's part map cannot describe
    // the new bytes — discard it (abort is best-effort: the server-side
    // session may already be dead) and initiate fresh.
    if (session
      && (session.totalBytes !== uploadSource.sizeBytes
        || session.mimeType !== uploadSource.mimeType)) {
      await this.multipartUploader.abort(session, uploadSource.uri).catch(() => {});
      await this.persistState(job.id, { session: undefined, progress: 0 });
      session = undefined;
    }

    if (!session) {
      // Initiate a new multipart session.
      await this.persistState(job.id, { status: 'initiating' });
      session = await this.multipartUploader.initiate(
        uploadSource.uri,
        uploadSource.mimeType,
        uploadSource.sizeBytes,
        job.assetId,
        job.folder,
        signal,
      );
      // Persist the session so it survives app kills.
      await this.persistState(job.id, { session, status: 'uploading' });
    }

    // Resume / upload remaining parts. A persisted session may be dead
    // server-side (TTL expired, aborted by the session sweep, or lost to a
    // failed initiate) — the parts/complete endpoints then return
    // 404/409/410, which retry classification treats as permanent. Without
    // a reset the dead session is replayed on every retry forever, so
    // clear it and re-initiate exactly once — mirroring the single-PUT
    // re-presign policy — before letting the failure stand.
    let result: Awaited<ReturnType<MultipartUploader['resume']>>;
    try {
      result = await this.resumeMultipartSession(job, session, uploadSource, signal);
    } catch (err: unknown) {
      const status = err instanceof ApiRequestError ? err.status : undefined;
      if (status !== 404 && status !== 409 && status !== 410) throw err;
      await this.persistState(job.id, {
        session: undefined,
        progress: 0,
        status: 'initiating',
      });
      session = await this.multipartUploader.initiate(
        uploadSource.uri,
        uploadSource.mimeType,
        uploadSource.sizeBytes,
        job.assetId,
        job.folder,
        signal,
      );
      await this.persistState(job.id, { session, status: 'uploading' });
      result = await this.resumeMultipartSession(job, session, uploadSource, signal);
    }

    this.emitProgress(job.id, uploadSource.sizeBytes, uploadSource.sizeBytes);

    // All parts uploaded — transition to 'confirming' (status) +
    // 'finalizing' (phase) while the backend assembles the final object
    // and the asset reaches a publishable state.
    await this.persistState(job.id, { status: 'confirming', phase: 'finalizing' });
    const confirming = this.jobsCache.get(job.id);
    if (confirming) {
      this.emit({ type: 'jobConfirming', job: confirming });
      this.emit({ type: 'jobPhaseChanged', job: confirming, phase: 'finalizing' });
    }

    const finalizationId = result.finalizationId;
    let remoteUrl = result.publicUrl;
    const mediaAssetId = result.mediaAssetId;

    // Wait for the media asset to reach a publishable state — same
    // guarantee as the single-PUT path. The backend's /complete endpoint
    // creates the media_asset + processing job, but the asset may still
    // be in 'integrity_verified' / 'processing' / 'moderation_pending'.
    // Poll until it is 'publishable' or 'published', then use the
    // canonical URL. If no media asset was created (e.g. the backend
    // does not gate publication for this scope), fall back to the
    // assembled object's public URL.
    if (mediaAssetId) {
      const publishedAsset = await waitForPublishableMedia(mediaAssetId, signal);
      remoteUrl = publishedMediaUrl(publishedAsset);
    }

    await this.persistState(job.id, {
      status: 'completed',
      progress: 1,
      remoteUrl,
      finalizationId,
      mediaAssetId,
      session,
    });

    return { ok: true, remoteUrl, finalizationId, mediaAssetId };
  }

  /**
   * Drive one multipart session to completion: upload remaining parts,
   * keep the job's progress/session snapshot current, and return the
   * complete() receipt. Progress persists are throttled to avoid a storm
   * of read-modify-write cycles on every byte tick; part-ETag checkpoints
   * persist unthrottled via `onPartComplete`.
   */
  private async resumeMultipartSession(
    job: UploadJob,
    session: UploadSession,
    uploadSource: PreparedUploadSource,
    signal: AbortSignal,
  ): Promise<MultipartCompleteResult> {
    return this.multipartUploader.resume(
      session,
      uploadSource.uri,
      (uploadedBytes) => {
        const progress = session.totalBytes > 0
          ? Math.min(1, uploadedBytes / session.totalBytes)
          : 0;
        this.emitProgress(job.id, uploadedBytes, session.totalBytes);
        const current = this.jobsCache.get(job.id);
        if (current) {
          this.jobsCache.set(job.id, {
            ...current,
            progress,
            session: { ...session, uploadedBytes },
            updatedAt: Date.now(),
          });
        }
        const now = Date.now();
        const lastPersist = this.lastProgressPersistMs.get(job.id) ?? 0;
        if (now - lastPersist >= 500) {
          this.lastProgressPersistMs.set(job.id, now);
          void this.persistState(job.id, {
            progress,
            session: { ...session, uploadedBytes },
          });
        }
      },
      signal,
      () => {
        void this.persistState(job.id, { session: { ...session } });
      },
    );
  }

  // ── Helpers ──────────────────────────────────────────────────────

  /** Find an existing job matching the same (projectId, assetId, localPath). */
  private findExistingJob(params: QueueUploadParams): UploadJob | undefined {
    for (const job of this.jobsCache.values()) {
      if (
        job.projectId === params.projectId &&
        job.assetId === params.assetId &&
        job.localPath === params.localPath
      ) {
        return job;
      }
    }
    return undefined;
  }

  /**
   * Resolve the real file size in bytes via expo-file-system.
   * Falls back to reading the Blob size when `getInfoAsync` is not
   * supported (e.g. `ph://` or `content://` URIs). Never returns 0
   * for an existing file — if the size cannot be determined, returns 1
   * so the presign call doesn't fail on `sizeBytes > 0` validation.
   */
  private async resolveFileSize(localPath: string): Promise<number> {
    try {
      const info = await FileSystem.getInfoAsync(localPath);
      if (info.exists && typeof info.size === 'number' && info.size > 0) {
        return info.size;
      }
    } catch {
      // getInfoAsync may not support ph:// or content:// URIs.
    }

    // Media-library URIs (ph:// / content://) resolve to a file path via
    // metadata alone — no byte read, so a multi-GB video never allocates a
    // whole-file Blob just to learn its size.
    if (localPath.startsWith('ph://') || localPath.startsWith('content://')) {
      try {
        const assetInfo = await MediaLibrary.getAssetInfoAsync(localPath);
        if (assetInfo.localUri) {
          const info = await FileSystem.getInfoAsync(assetInfo.localUri);
          if (info.exists && typeof info.size === 'number' && info.size > 0) {
            return info.size;
          }
        }
      } catch {
        // Not a library asset (e.g. a SAF document URI) — fall through.
      }
    }

    // Last resort: read as Blob and use blob.size.
    try {
      const blob = await fetch(localPath).then((r) => r.blob());
      if (blob.size > 0) return blob.size;
    } catch {
      // If even Blob reading fails, we cannot determine the size.
    }

    // The file size could not be determined. Returning a sentinel value
    // (e.g. 1) would produce fake progress bars and cause the wrong
    // transport to be selected (single-PUT instead of multipart for large
    // files). Fail loudly so the caller can surface a real error.
    throw new Error('Could not determine file size. The file may be inaccessible.');
  }

  /** Pick the next queued job to run, preferring oldest by createdAt. */
  private pickNextJob(): UploadJob | undefined {
    let candidate: UploadJob | undefined;
    for (const job of this.jobsCache.values()) {
      if (job.status !== 'queued') continue;
      if (this.activeUploads.has(job.id)) continue;
      if (!candidate || job.createdAt < candidate.createdAt) {
        candidate = job;
      }
    }
    return candidate;
  }

  /** Emit a progress event and update progress in cache + store. */
  private emitProgress(jobId: string, uploadedBytes: number, totalBytes: number): void {
    const total = totalBytes > 0 ? totalBytes : 1;
    const progress = Math.min(1, uploadedBytes / total);
    const snapshot: UploadProgress = {
      jobId,
      uploadedBytes,
      totalBytes,
      progress,
      ...this.computeThroughput(jobId, uploadedBytes),
    };
    this.progressSnapshots.set(jobId, snapshot);
    this.emit({ type: 'progress', progress: snapshot });
    // Always update the in-memory cache so the UI sees the latest value
    // synchronously. Throttle the AsyncStorage write to at most once every
    // 500ms — progress events fire on every XHR byte tick and a full
    // read-modify-write of the job store on each tick starves the JS thread.
    const current = this.jobsCache.get(jobId);
    if (current) {
      // If the job had stalled, real progress has resumed — transition
      // back to 'uploading' so the UI reflects the recovery.
      const nextStatus = current.status === 'stalled' ? 'uploading' : current.status;
      this.jobsCache.set(jobId, {
        ...current,
        progress,
        status: nextStatus,
        lastProgressAt: Date.now(),
        updatedAt: Date.now(),
      });
    }
    const now = Date.now();
    if (now - (this.lastProgressPersistMs.get(jobId) ?? 0) >= 500) {
      this.lastProgressPersistMs.set(jobId, now);
      // Persist progress (best-effort — don't block the upload loop).
      void this.jobStore.updateJob(jobId, { progress });
    }
  }

  /**
   * Rolling throughput over the last ~4s of progress ticks for a job.
   * Returns an empty object until at least two samples spanning ≥500ms
   * exist — never fabricates a rate from a single tick. A rate of zero
   * (stalled tick) yields no ETA rather than Infinity.
   */
  private computeThroughput(
    jobId: string,
    uploadedBytes: number,
  ): Pick<UploadProgress, 'bytesPerSecond' | 'etaSeconds'> {
    const WINDOW_MS = 4_000;
    const MIN_SPAN_MS = 500;
    const now = Date.now();
    let samples = this.throughputSamples.get(jobId);
    if (!samples) {
      samples = [];
      this.throughputSamples.set(jobId, samples);
    }
    // Negative deltas (retry un-reporting) reset the window — the rate
    // before the retry says nothing about the rate after it.
    const last = samples[samples.length - 1];
    if (last && uploadedBytes < last.bytes) samples.length = 0;
    samples.push({ t: now, bytes: uploadedBytes });
    while (samples.length > 0 && now - samples[0].t > WINDOW_MS) samples.shift();
    if (samples.length < 2 || now - samples[0].t < MIN_SPAN_MS) return {};
    const elapsed = (now - samples[0].t) / 1000;
    const rate = (uploadedBytes - samples[0].bytes) / elapsed;
    if (!(rate > 0)) return { bytesPerSecond: 0 };
    const job = this.jobsCache.get(jobId);
    const total = job?.preparedSource?.sizeBytes ?? job?.sizeBytes ?? 0;
    const remaining = Math.max(0, total - uploadedBytes);
    return {
      bytesPerSecond: rate,
      etaSeconds: remaining > 0 ? Math.ceil(remaining / rate) : 0,
    };
  }

  /** Drop throughput samples once a job leaves the in-flight set. */
  private clearThroughput(jobId: string): void {
    this.throughputSamples.delete(jobId);
    this.progressSnapshots.delete(jobId);
    this.lastProgressPersistMs.delete(jobId);
  }

  /**
   * Aggregate transfer stats for a project's in-flight jobs: summed
   * rolling throughput and an ETA derived from real remaining bytes.
   * Returns undefineds when no rate is known — never a fabricated value.
   */
  getTransferStats(projectId: string, jobIds?: ReadonlySet<string>): { bytesPerSecond?: number; etaSeconds?: number } {
    let rate = 0;
    let remaining = 0;
    let hasRate = false;
    for (const job of this.jobsCache.values()) {
      if (job.projectId !== projectId || (jobIds && !jobIds.has(job.id))) continue;
      if (jobIds && (job.status === 'queued' || job.status === 'initiating' || job.status === 'stalled')) return {};
      if (job.status !== 'uploading') continue;
      const snap = this.progressSnapshots.get(job.id);
      if (snap?.bytesPerSecond !== undefined) {
        rate += snap.bytesPerSecond;
        hasRate = true;
      }
      const total = job.preparedSource?.sizeBytes ?? job.sizeBytes;
      remaining += Math.max(0, total - job.progress * total);
    }
    if (!hasRate) return {};
    return {
      bytesPerSecond: rate,
      etaSeconds: rate > 0 && remaining > 0 ? Math.ceil(remaining / rate) : undefined,
    };
  }

  /** Emit `allComplete` when every job for a project is completed. */
  private async maybeEmitAllComplete(projectId: string): Promise<void> {
    if (await this.isProjectComplete(projectId)) {
      this.emit({ type: 'allComplete', projectId });
    }
  }

  /**
   * Periodic stall checker. Scans all jobs currently in the 'uploading'
   * state and transitions any that haven't received a progress event for
   * longer than `STALL_THRESHOLD_MS` to 'stalled', emitting a `jobStalled`
   * event with a descriptive message so the UI can surface feedback. The
   * job is not marked terminal — it may be inside a `runWithRetry` backoff
   * sleep — so the event is `jobStalled`, not `jobFailed`; consumers must
   * not treat it as terminal. When progress resumes, `emitProgress`
   * transitions it back to 'uploading'.
   */
  private checkStalledJobs(): void {
    // While offline there are no in-flight uploads to stall — jobs aborted
    // by the connectivity drop are already requeued as 'queued'.
    if (!this.isOnline) return;
    const now = Date.now();
    for (const job of this.jobsCache.values()) {
      if (job.status !== 'uploading') continue;
      // A job inside a bounded retry backoff is not stalled — it is
      // sleeping off a scheduled wait. Flagging it would emit a false
      // 'stalled' state the UI cannot distinguish from a dead transfer.
      if (this.retryBackoff.has(job.id)) continue;
      // The preparing phase moves no bytes — normalization can take a
      // while on large media and produces no progress ticks to judge by.
      if ((job.phase ?? phaseForStatus(job.status)) === 'preparing') continue;
      const lastProgress = job.lastProgressAt ?? job.updatedAt;
      if (now - lastProgress > STALL_THRESHOLD_MS) {
        void this.persistState(job.id, { status: 'stalled' });
        const stalled = this.jobsCache.get(job.id);
        if (stalled) {
          this.emit({
            type: 'jobStalled',
            job: stalled,
            error: 'Upload stalled — no progress for an extended period.',
          });
        }
      }
    }
  }

  /**
   * Update a job in the cache and persist to storage. Centralised so
   * every state change is durable.
   */
  private async persistState(jobId: string, updates: Partial<UploadJob>): Promise<void> {
    if (!this.isActive()) return;
    const current = this.jobsCache.get(jobId);
    if (!current) return;
    // `cancelled` is terminal: the only legal transition out is an
    // explicit re-queue (queueUpload superseding a leftover row). An
    // unwinding attempt's late persist must never overwrite the marker.
    if (current.status === 'cancelled' && updates.status !== 'queued') return;
    // A re-queued job has no live pipeline position — the next attempt
    // re-enters 'preparing' from scratch. Centralized here so every
    // re-queue path (retryJob, setOnline, reconcile, queueUpload
    // supersede) resets the phase identically, in cache AND on disk.
    const phaseReset = updates.status === 'queued'
      ? { phase: 'idle' as UploadPhase }
      : null;
    const next: UploadJob = {
      ...current,
      ...updates,
      ...phaseReset,
      updatedAt: Date.now(),
    };
    this.jobsCache.set(jobId, next);
    await this.jobStore.updateJob(jobId, { ...updates, ...phaseReset });
  }

  /** Broadcast an event to all subscribers. */
  private emit(event: UploadEvent): void {
    if (!this.isActive()) return;
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Listener errors must not break the upload pipeline.
      }
    }
  }
}
