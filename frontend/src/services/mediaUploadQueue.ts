import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { MediaUploadAsset } from '../utils/mediaUploadAsset';
import {
  finalizeUpload,
  presignUpload,
  uploadToPresignedUrl,
  waitForPublishableMedia,
  publishedMediaUrl,
  MediaProcessingError,
  type MediaAssetReceipt,
  type PresignResponse,
  type UploadFinalization,
} from './mediaUpload';
import {
  MULTIPART_THRESHOLD_BYTES,
  uploadMultipart,
} from './mediaUploadMultipart';
import { resizeForUpload } from '../platform/media/mediaTransforms';
import { createAbortError, isAbortError } from '../platform/media/xhrUploadTransport';

export type UploadQueueItemState =
  | 'pending'
  | 'preparing'
  | 'uploading'
  /**
   * Bytes are on the origin and the upload is finalized, but the media
   * pipeline is still scanning/processing the asset — the server owns this
   * stage (the Depop `MediaStatus` PROGRESSING poll). Never fabricated: the
   * item only enters `processing` when the backend hands back a media-asset
   * receipt whose publication is still pending.
   */
  | 'processing'
  | 'uploaded'
  | 'failed'
  | 'cancelled';

export interface UploadQueueItem {
  id: string;
  asset: MediaUploadAsset;
  order: number;
  state: UploadQueueItemState;
  /** Real byte progress (0-1) for the current upload attempt. */
  progress: number;
  attemptCount: number;
  publicUrl: string | null;
  finalizationId: string | null;
  error: string | null;
  retryable: boolean;
  /** Processor-computed BlurHash from the finalized media asset, when the
   *  pipeline has already produced one at finalize time. Null is normal —
   *  the attach endpoint backfills it from `media_assets` once processing
   *  completes. */
  blurhash?: string | null;
  /** Processor-measured post-orientation geometry. */
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  /** Internal flag: cancellation requested while in-flight. */
  _cancelRequested?: boolean;
  /** Internal flag: bytes already on the origin, only finalize remains on retry. */
  _needsFinalizationOnly?: boolean;
  /** Internal: cached presign for finalization-only retry. */
  _presign?: PresignResponse;
  /** Typed terminal status from the media pipeline when processing failed
   *  server-side (MediaProcessingError.status). Null for transport/API
   *  failures — lets consumers tell "the file was rejected" from "the
   *  network dropped" without parsing `error` copy. */
  failureStatus?: MediaAssetReceipt['status'] | null;
  /** Internal flag: the in-flight attempt was aborted by a connectivity
   *  drop (not a user cancel). The catch path requeues as 'pending'
   *  instead of 'cancelled'/'failed'. */
  _offlineAborted?: boolean;
}

export interface UploadQueueState {
  items: UploadQueueItem[];
  inProgress: boolean;
  completedCount: number;
  failedCount: number;
  totalCount: number;
}

export interface UploadQueueResult {
  state: UploadQueueItemState;
  publicUrl: string | null;
  finalizationId: string | null;
  error: string | null;
  /** Processor-computed BlurHash, when available at finalize time. */
  blurhash?: string | null;
  /** Processor-measured post-orientation geometry. */
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  /** Typed media-pipeline status when the failure came from server-side
   *  processing (e.g. 'quarantined'). Null otherwise. */
  failureStatus?: MediaAssetReceipt['status'] | null;
}

export type UploadQueueListener = (state: UploadQueueState) => void;

const MAX_CONCURRENCY = 2;
const MAX_RETRIES = 3;
const STORAGE_KEY_PREFIX = 'thryftverse.mediaUploadQueue.v1';
/** Per-instance snapshot isolation — parallel queues must not clobber each other. */
let queueInstanceCounter = 0;
/** Progress emits are throttled to ~10/s per item to avoid render storms. */
const PROGRESS_EMIT_INTERVAL_MS = 100;
/** Snapshot writes are debounced so byte-tick emits never storm AsyncStorage. */
const PERSIST_DEBOUNCE_MS = 250;

export interface MediaUploadQueueConfig {
  /** Durable snapshot key. Omit for an isolated per-instance key. */
  storageKey?: string;
}

/** Minimal durable metadata — never the media payload or byte offsets. */
type UploadQueueSnapshot = Pick<
  UploadQueueItem,
  'id' | 'asset' | 'order' | 'state' | 'attemptCount' | 'publicUrl' | 'finalizationId' | 'error' | 'retryable' | 'blurhash' | 'mediaWidth' | 'mediaHeight' | 'failureStatus'
> & {
  /** Finalize-only checkpoint — the same contract the creator
   *  UploadManager persists as `uploadedObject`: the presign receipt
   *  recorded once the PUT's bytes have landed on the origin, so a
   *  revived item retries only finalize instead of re-uploading the
   *  whole file (and orphaning a second object). Absent when the PUT
   *  never completed — the revive then re-uploads from byte zero,
   *  honestly. */
  presign?: PresignResponse | null;
};

const ITEM_STATES: readonly UploadQueueItemState[] = [
  'pending',
  'preparing',
  'uploading',
  'processing',
  'uploaded',
  'failed',
  'cancelled',
];

/**
 * Pipeline position for a queue item — the same phase grammar the durable
 * `UploadManager` exposes (`UploadPhase`), for mediapublisher parity:
 * IDLE → TRANSCODING → UPLOADING → (SharePhase) POLLING → DONE. Item
 * state is the session lifecycle; this projection is where in the
 * prepare → transfer → finalize pipeline the bytes are.
 */
export type UploadQueuePhase =
  | 'idle'
  | 'preparing'
  | 'transferring'
  | 'finalizing'
  | 'done';

/** Map an item's lifecycle state onto its pipeline phase. */
export function uploadQueuePhaseForState(state: UploadQueueItemState): UploadQueuePhase {
  switch (state) {
    case 'preparing':
      return 'preparing';
    case 'uploading':
      return 'transferring';
    case 'processing':
      return 'finalizing';
    case 'uploaded':
      return 'done';
    // pending / failed / cancelled: no live pipeline position.
    default:
      return 'idle';
  }
}

/** Extract an HTTP status from an upload/API error, or undefined for a
 *  network-level failure that never reached the server. */
function getErrorStatus(err: unknown): number | undefined {
  if (typeof err === 'object' && err !== null) {
    const status = (err as { status?: number }).status;
    if (typeof status === 'number') return status;
  }
  return undefined;
}

/** Classify whether an upload error is worth retrying. 4xx client errors
 *  (except 408/429) are deterministic and must not burn the retry budget. */
function isRetryableUploadError(err: unknown): boolean {
  const status = getErrorStatus(err);
  if (status === undefined) return true; // network/transport error
  if (status === 0 || status === 408 || status === 429) return true;
  if (status >= 500 && status < 600) return true;
  return false;
}

/**
 * Media-pipeline statuses where another attempt can change the outcome.
 * `processing_failed`/`upload_expired` recover through the finalize-only
 * retry path (or a full re-upload once the presign checkpoint is dropped).
 * Rejection statuses (`quarantined`, `integrity_failed`, `rejected`,
 * `revoked`, `deleted`) are deterministic verdicts on these bytes — retrying
 * them would fabricate hope the server has already ruled out.
 */
const RETRYABLE_PROCESSING_STATUSES = new Set<MediaAssetReceipt['status']>([
  'processing_failed',
  'upload_expired',
]);

function isRetryableFailure(err: unknown, attemptCount: number): boolean {
  if (attemptCount >= MAX_RETRIES) return false;
  if (err instanceof MediaProcessingError) {
    return RETRYABLE_PROCESSING_STATUSES.has(err.status);
  }
  return isRetryableUploadError(err);
}

/**
 * Validate a persisted finalize checkpoint field-by-field. The receipt is
 * only usable when every value the finalize call needs survives — a
 * corrupt checkpoint downgrades the revive to a full re-upload, never a
 * fabricated finalize request. `bucket` is mandatory because the finalize
 * endpoint rejects a bucket that disagrees with the stored intent.
 */
function revivePresignCheckpoint(raw: unknown): PresignResponse | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.key !== 'string' || p.key.length === 0) return null;
  if (typeof p.bucket !== 'string' || p.bucket.length === 0) return null;
  if (typeof p.publicUrl !== 'string' || p.publicUrl.length === 0) return null;
  if (typeof p.contentType !== 'string' || p.contentType.length === 0) return null;
  if (typeof p.sizeBytes !== 'number' || !(p.sizeBytes > 0)) return null;
  return {
    uploadIntentId: typeof p.uploadIntentId === 'string' ? p.uploadIntentId : '',
    bucket: p.bucket,
    key: p.key,
    // The presigned PUT URL is never replayed — the bytes already landed
    // before the checkpoint was written.
    url: '',
    publicUrl: p.publicUrl,
    contentType: p.contentType,
    sizeBytes: p.sizeBytes,
    maxSizeBytes: typeof p.maxSizeBytes === 'number' ? p.maxSizeBytes : p.sizeBytes,
    expiresInSeconds: 0,
    expiresAt: typeof p.expiresAt === 'string' ? p.expiresAt : '',
  };
}

function reviveSnapshotEntry(entry: unknown): UploadQueueItem | null {
  if (typeof entry !== 'object' || entry === null) return null;
  const raw = entry as Record<string, unknown>;
  const asset = raw.asset as MediaUploadAsset | null;
  if (
    typeof raw.id !== 'string' ||
    !asset ||
    typeof asset.uri !== 'string' ||
    typeof asset.fileName !== 'string' ||
    typeof asset.mimeType !== 'string' ||
    (asset.kind !== 'image' && asset.kind !== 'video')
  ) {
    return null;
  }
  const state = raw.state as UploadQueueItemState;
  if (!ITEM_STATES.includes(state)) return null;
  // A process kill cannot leave the JS XHR/poller attached — transient work
  // re-enters as pending (re-upload is safe; presign creates a fresh object
  // key). The interrupted attempt already consumed its retry budget, so give
  // it back.
  const wasInFlight = state === 'preparing' || state === 'uploading' || state === 'processing';
  const restoredState = wasInFlight ? 'pending' : state;
  const rawAttemptCount = typeof raw.attemptCount === 'number' ? raw.attemptCount : 0;
  // The finalize-only checkpoint is useful for every non-terminal state:
  // an interrupted in-flight item, an offline-parked 'pending' item (the
  // `_offlineAborted` path leaves the checkpoint beside the refunded
  // attempt), and a 'failed' item whose next retry only owes the finalize
  // call. An 'uploaded' item never touches the checkpoint again — and a
  // successful run deletes `_presign` before it is ever persisted.
  const presign = state !== 'uploaded' ? revivePresignCheckpoint(raw.presign) : null;
  return {
    id: raw.id,
    asset,
    order: typeof raw.order === 'number' ? raw.order : 0,
    state: restoredState,
    progress: restoredState === 'uploaded' ? 1 : 0,
    attemptCount: wasInFlight ? Math.max(0, rawAttemptCount - 1) : rawAttemptCount,
    publicUrl: typeof raw.publicUrl === 'string' ? raw.publicUrl : null,
    finalizationId: typeof raw.finalizationId === 'string' ? raw.finalizationId : null,
    error: typeof raw.error === 'string' ? raw.error : null,
    retryable: raw.retryable === true,
    blurhash: typeof raw.blurhash === 'string' ? raw.blurhash : null,
    mediaWidth: typeof raw.mediaWidth === 'number' ? raw.mediaWidth : null,
    mediaHeight: typeof raw.mediaHeight === 'number' ? raw.mediaHeight : null,
    failureStatus: typeof raw.failureStatus === 'string'
      ? (raw.failureStatus as MediaAssetReceipt['status'])
      : null,
    // A surviving presign receipt means the bytes already landed on the
    // origin before the process died — the revived attempt finalizes only.
    // A dead intent answers 404/410, drops the checkpoint, and the next
    // retry re-uploads honestly.
    _needsFinalizationOnly: presign !== null,
    _presign: presign ?? undefined,
  };
}

export class MediaUploadQueue {
  private items: UploadQueueItem[] = [];
  private listeners: UploadQueueListener[] = [];
  private running = false;
  private activeCount = 0;
  private completionResolver: ((state: UploadQueueState) => void) | null = null;
  private runPromise: Promise<UploadQueueState> | null = null;
  private abortControllers = new Map<string, AbortController>();
  private lastProgressEmitMs = new Map<string, number>();
  /** Resolves when an in-flight item reaches a terminal state after cancelItem. */
  private cancelResolvers = new Map<string, () => void>();
  private slotResolvers: Array<() => void> = [];
  /** null = unknown (treat as reachable); only `false` gates the queue. */
  private internetReachable: boolean | null = null;
  private unsubscribeNetInfo: (() => void) | null = null;
  /** Bumped on every teardown so in-flight NetInfo setup is discarded. */
  private connectivityGeneration = 0;
  /** Hydration gate: snapshot restored + connectivity attached. start()/run()
   *  await it so work never begins against an un-hydrated queue. */
  private ready: Promise<void>;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private storageKey: string;

  constructor(config?: MediaUploadQueueConfig) {
    this.storageKey = config?.storageKey ?? `${STORAGE_KEY_PREFIX}.${++queueInstanceCounter}`;
    this.ready = this.initialize();
  }

  /* ── public API ── */

  async addAssets(assets: MediaUploadAsset[]): Promise<UploadQueueItem[]> {
    await this.ready;
    const added: UploadQueueItem[] = [];
    for (const asset of assets) {
      const existing = this.items.find((i) => i.id === asset.id);
      if (existing) {
        if (existing.state === 'uploaded') {
          // already uploaded: do not re-add
          continue;
        }
        if (
          existing.state === 'pending'
          || existing.state === 'uploading'
          || existing.state === 'preparing'
          || existing.state === 'processing'
        ) {
          // already in progress: do not duplicate
          continue;
        }
        if (existing.state === 'failed') {
          // retryable: reset existing item to pending
          if (existing.retryable && existing.attemptCount < MAX_RETRIES) {
            existing.state = 'pending';
            existing.error = null;
            existing.failureStatus = null;
          }
          continue;
        }
        if (existing.state === 'cancelled') {
          // cancelled items require explicit restore; do not re-add
          continue;
        }
        if (existing.asset.uri !== asset.uri) {
          // conflicting same ID with different URI: reject
          throw new Error(`Conflicting asset ID ${asset.id}: existing URI ${existing.asset.uri} vs new URI ${asset.uri}`);
        }
        continue;
      }
      const item: UploadQueueItem = {
        id: asset.id,
        asset,
        order: this.items.length,
        state: 'pending',
        progress: 0,
        attemptCount: 0,
        publicUrl: null,
        finalizationId: null,
        error: null,
        retryable: true,
      };
      this.items.push(item);
      added.push(item);
    }
    this.renumber();
    this.emit();
    return added;
  }

  retryFailed(): void {
    for (const item of this.items) {
      if (item.state === 'failed' && item.retryable && item.attemptCount < MAX_RETRIES) {
        item.state = 'pending';
        item.error = null;
        item.failureStatus = null;
        item.progress = 0;
      }
    }
    this.emit();
    this.start();
  }

  retryItem(itemId: string): boolean {
    const item = this.items.find((i) => i.id === itemId);
    if (!item) return false;
    if (item.state === 'uploaded') return false;
    // Cancelled is terminal for addAssets (re-adding is ambiguous), but an
    // explicit user retry restores it with a fresh attempt budget.
    if (item.state === 'cancelled') {
      item.state = 'pending';
      item.attemptCount = 0;
      item.error = null;
      item.failureStatus = null;
      item.progress = 0;
      item.retryable = true;
      delete item._cancelRequested;
      this.emit();
      this.start();
      return true;
    }
    if (item.attemptCount >= MAX_RETRIES) return false;
    item.state = 'pending';
    item.error = null;
    item.failureStatus = null;
    item.progress = 0;
    item.retryable = true;
    this.emit();
    this.start();
    return true;
  }

  /**
   * Cancel a pending item immediately.
   * For in-flight items, mark as 'finishing' (processItem will transition to cancelled
   * after the network request completes, without mutating uploaded state).
   */
  async cancelItem(itemId: string): Promise<boolean> {
    const item = this.items.find((i) => i.id === itemId);
    if (!item) return false;
    if (item.state === 'uploaded') return false;
    if (item.state === 'pending') {
      item.state = 'cancelled';
      item.error = null;
      item.retryable = false;
      this.emit();
      await this.flushSnapshot();
      return true;
    }
    // In-flight (preparing/uploading/processing): request cancellation and
    // abort the transport/poller so the in-flight work rejects immediately.
    const wasInFlight = item.state === 'preparing' || item.state === 'uploading' || item.state === 'processing';
    item._cancelRequested = true;
    this.abortControllers.get(item.id)?.abort();
    this.emit();
    // Wait for the worker to reach a terminal state so callers observe the
    // final `cancelled` (or `uploaded`/`failed`) state synchronously.
    if (wasInFlight) {
      await new Promise<void>((resolve) => {
        this.cancelResolvers.set(item.id, resolve);
      });
    }
    return true;
  }

  removeItem(itemId: string): boolean {
    const idx = this.items.findIndex((i) => i.id === itemId);
    if (idx === -1) return false;
    // Kill any in-flight work; the settle path no-ops safely on a removed item.
    this.abortControllers.get(itemId)?.abort();
    this.items.splice(idx, 1);
    this.renumber();
    this.emit();
    return true;
  }

  reorder(fromIndex: number, toIndex: number): void {
    if (fromIndex < 0 || fromIndex >= this.items.length) return;
    if (toIndex < 0 || toIndex >= this.items.length) return;
    const [moved] = this.items.splice(fromIndex, 1);
    this.items.splice(toIndex, 0, moved);
    this.renumber();
    this.emit();
  }

  getState(): UploadQueueState {
    return {
      items: this.items,
      inProgress: this.running,
      completedCount: this.items.filter((i) => i.state === 'uploaded').length,
      failedCount: this.items.filter((i) => i.state === 'failed').length,
      totalCount: this.items.length,
    };
  }

  getItems(): UploadQueueItem[] {
    return this.items;
  }

  getUploadedUrls(): string[] {
    return this.items
      .filter((i) => i.state === 'uploaded' && i.publicUrl)
      .sort((a, b) => a.order - b.order)
      .map((i) => i.publicUrl!);
  }

  hasPendingOrUploading(): boolean {
    return this.items.some(
      (i) =>
        i.state === 'pending'
        || i.state === 'uploading'
        || i.state === 'preparing'
        || i.state === 'processing'
    );
  }

  hasFailed(): boolean {
    return this.items.some((i) => i.state === 'failed');
  }

  allCompleted(): boolean {
    return this.items.length > 0 && this.items.every((i) => i.state === 'uploaded');
  }

  async reset(): Promise<void> {
    this.connectivityGeneration++;
    if (this.unsubscribeNetInfo) {
      this.unsubscribeNetInfo();
      this.unsubscribeNetInfo = null;
    }
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    for (const resolve of this.slotResolvers) resolve();
    this.slotResolvers = [];
    // Abort all in-flight controllers so background uploads don't continue
    // after the queue is reset (e.g. on screen unmount).
    for (const controller of this.abortControllers.values()) {
      controller.abort();
    }
    this.abortControllers.clear();
    this.lastProgressEmitMs.clear();
    for (const resolve of this.cancelResolvers.values()) resolve();
    this.cancelResolvers.clear();
    this.items = [];
    this.running = false;
    this.activeCount = 0;
    this.completionResolver = null;
    this.runPromise = null;
    // Unknown until the next NetInfo event — a stale `false` would block a
    // reset queue with no listener attached to observe the recovery.
    this.internetReachable = null;
    // Re-arm the hydration gate (connectivity re-watch only — the snapshot
    // was just cleared, re-restoring it would resurrect stale items).
    this.ready = this.watchConnectivity();
    this.emit();
    await this.flushSnapshot();
  }

  /**
   * Stop the queue without clearing items. Aborts all in-flight uploads,
   * resolves pending cancellation promises, and tears down connectivity
   * listeners. The persisted AsyncStorage snapshot is preserved so a new
   * queue instance can restore and resume on the next screen mount.
   *
   * Use this on screen unmount to prevent orphaned workers from uploading
   * in the background after the UI that owns them is gone.
   */
  destroy(): void {
    this.connectivityGeneration++;
    if (this.unsubscribeNetInfo) {
      this.unsubscribeNetInfo();
      this.unsubscribeNetInfo = null;
    }
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    // Abort all in-flight controllers — the fetch/XmlHttpRequest will throw
    // an AbortError, which processItem's catch block handles as cancellation.
    for (const controller of this.abortControllers.values()) {
      controller.abort();
    }
    this.abortControllers.clear();
    this.lastProgressEmitMs.clear();
    for (const resolve of this.cancelResolvers.values()) resolve();
    this.cancelResolvers.clear();
    for (const resolve of this.slotResolvers) resolve();
    this.slotResolvers = [];
    this.running = false;
    this.activeCount = 0;
    this.completionResolver = null;
    this.runPromise = null;
  }

  subscribe(listener: UploadQueueListener): () => void {
    this.listeners.push(listener);
    listener(this.getState());
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  /** Start processing and return a promise that resolves exactly once when the queue finishes. */
  async run(): Promise<UploadQueueState> {
    await this.ready;
    if (this.runPromise) {
      return this.runPromise;
    }
    this.runPromise = new Promise((resolve) => {
      this.completionResolver = resolve;
      this.start();
    });
    return this.runPromise;
  }

  /** Return a deterministic result map keyed by stable asset ID. */
  getResultMap(): Map<string, UploadQueueResult> {
    const map = new Map<string, UploadQueueResult>();
    for (const item of this.items) {
      map.set(item.id, {
        state: item.state,
        publicUrl: item.publicUrl,
        finalizationId: item.finalizationId,
        error: item.error,
        blurhash: item.blurhash ?? null,
        mediaWidth: item.mediaWidth ?? null,
        mediaHeight: item.mediaHeight ?? null,
        failureStatus: item.failureStatus ?? null,
      });
    }
    return map;
  }

  start(): void {
    void this.startWhenReady();
  }

  private async startWhenReady(): Promise<void> {
    await this.ready;
    if (this.running) return;
    this.running = true;
    this.emit();
    this.processQueue();
  }

  /* ── internal ── */

  private renumber(): void {
    this.items.forEach((item, i) => {
      item.order = i;
    });
  }

  private emit(): void {
    const state = this.getState();
    for (const listener of this.listeners) {
      try {
        listener(state);
      } catch {
        // swallow listener errors
      }
    }
    this.persistSnapshot();
  }

  /** Restore durable metadata and attach connectivity awareness. */
  private async initialize(): Promise<void> {
    await Promise.all([this.restoreSnapshot(), this.watchConnectivity()]);
  }

  /** Subscribe once per queue instance; `false` pauses, recovery resumes. */
  private async watchConnectivity(): Promise<void> {
    if (this.unsubscribeNetInfo) return;
    const generation = this.connectivityGeneration;
    try {
      const NetInfo = (await import('@react-native-community/netinfo')).default;
      // A reset() during the in-flight import must not attach a stale
      // subscription alongside the one the new gate is setting up.
      if (generation !== this.connectivityGeneration || this.unsubscribeNetInfo) return;
      this.unsubscribeNetInfo = NetInfo.addEventListener((state) => {
        if (state.isInternetReachable === false) {
          this.internetReachable = false;
          this.parkForOffline();
          return;
        }
        if (state.isInternetReachable === true && this.internetReachable === false) {
          this.internetReachable = true;
          this.resumeAfterOffline();
        }
      });
    } catch {
      // NetInfo is unavailable on web/test runtimes — the queue runs un-gated.
    }
  }

  /**
   * Connectivity dropped: abort in-flight attempts proactively so they
   * requeue immediately instead of hanging until the transport times out.
   * The `_offlineAborted` flag tells processItem's catch to park the item
   * as 'pending' — a drop is not a user cancel and not a failure, so the
   * attempt budget is refunded. The owning workers unwind themselves and
   * release their slots; `resumeAfterOffline` restarts the loop on
   * reconnect.
   */
  private parkForOffline(): void {
    for (const [itemId, controller] of this.abortControllers) {
      const item = this.items.find((i) => i.id === itemId);
      if (item && !item._cancelRequested) {
        item._offlineAborted = true;
      }
      controller.abort();
    }
  }

  /**
   * retryFailed() semantics on connectivity recovery. start() alone is not
   * enough — a queue paused mid-run is still `running`, so the loop is
   * kicked directly. Gated on hydration so restored items are visible.
   */
  private resumeAfterOffline(): void {
    void this.ready.then(() => {
      for (const item of this.items) {
        if (item.state === 'failed' && item.retryable && item.attemptCount < MAX_RETRIES) {
          item.state = 'pending';
          item.error = null;
          item.failureStatus = null;
          item.progress = 0;
        }
      }
      this.emit();
      this.start();
      void this.processQueue();
    });
  }

  private async restoreSnapshot(): Promise<void> {
    try {
      const raw = await AsyncStorage.getItem(this.storageKey);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      for (const entry of parsed) {
        const item = reviveSnapshotEntry(entry);
        if (!item) continue;
        if (this.items.some((existing) => existing.id === item.id)) continue;
        this.items.push(item);
      }
      this.renumber();
      this.emit();
    } catch {
      // Corrupt snapshot — start fresh rather than blocking the sell flow.
    }
  }

  private persistSnapshot(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.writeSnapshot();
    }, PERSIST_DEBOUNCE_MS);
  }

  /** Terminal states must survive a process kill — bypass the debounce and
   *  await the write. Callers at terminal transitions must await this. */
  private async flushSnapshot(): Promise<void> {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    await this.writeSnapshot();
  }

  private writeSnapshot(): Promise<void> {
    const snapshot: UploadQueueSnapshot[] = this.items.map((item) => ({
      id: item.id,
      asset: item.asset,
      order: item.order,
      state: item.state,
      attemptCount: item.attemptCount,
      publicUrl: item.publicUrl,
      finalizationId: item.finalizationId,
      error: item.error,
      retryable: item.retryable,
      blurhash: item.blurhash ?? null,
      mediaWidth: item.mediaWidth ?? null,
      mediaHeight: item.mediaHeight ?? null,
      failureStatus: item.failureStatus ?? null,
      // Persist the post-PUT checkpoint while it is still useful — a
      // process kill between the landed PUT and the finalize resolves
      // finalize-only on revive instead of re-uploading the whole file.
      presign: item._presign ?? null,
    }));
    return AsyncStorage.setItem(this.storageKey, JSON.stringify(snapshot)).catch(() => {
      // Storage failures must not break the upload flow — metadata is best-effort.
    });
  }

  private updateProgress(item: UploadQueueItem, loadedBytes: number, totalBytes: number): void {
    const total = totalBytes > 0 ? totalBytes : item.asset.fileSize ?? 0;
    item.progress = total > 0 ? Math.min(1, loadedBytes / total) : 0;
    const now = Date.now();
    if (now - (this.lastProgressEmitMs.get(item.id) ?? 0) < PROGRESS_EMIT_INTERVAL_MS) return;
    this.lastProgressEmitMs.set(item.id, now);
    this.emit();
  }

  private checkDone(): void {
    const hasPending = this.items.some(
      (i) => (i.state === 'pending' || i.state === 'preparing') && i.attemptCount < MAX_RETRIES
    );
    if (!hasPending && this.activeCount === 0) {
      this.running = false;
      this.emit();
      if (this.completionResolver) {
        this.completionResolver(this.getState());
        this.completionResolver = null;
      }
      this.runPromise = null;
    }
  }

  private async processQueue(): Promise<void> {
    while (true) {
      const pending = this.items.filter(
        (i) => i.state === 'pending' && i.attemptCount < MAX_RETRIES
      );
      if (pending.length === 0) break;
      // Offline: stop starting new items. In-flight work fails naturally and
      // resumeAfterOffline() restarts the loop when connectivity returns.
      if (this.internetReachable === false) break;
      if (this.activeCount >= MAX_CONCURRENCY) {
        await this.waitForSlot();
        continue;
      }
      const item = pending[0];
      this.activeCount++;
      this.processItem(item).finally(() => {
        this.activeCount--;
        this.notifySlots();
        this.checkDone();
        this.processQueue();
      });
    }
    this.checkDone();
  }

  private waitForSlot(): Promise<void> {
    return new Promise((resolve) => {
      this.slotResolvers.push(resolve);
    });
  }

  private notifySlots(): void {
    while (this.slotResolvers.length > 0 && this.activeCount < MAX_CONCURRENCY) {
      const resolve = this.slotResolvers.shift();
      resolve?.();
    }
  }

  /**
   * A landed PUT — or a successful finalize call — is not a deliverable
   * asset. When the server enables the publication gate, the media pipeline
   * must reach a published state before the URL is usable, so the item
   * parks in 'processing' while `waitForPublishableMedia` polls the
   * server-owned MediaStatus (Depop `pollUploadStatus` parity). Terminal
   * pipeline failures reject as MediaProcessingError and land on
   * `failureStatus`; a poll timeout rejects as MediaPollTimeoutError —
   * neither is ever converted into a fake success.
   */
  private async confirmPublication(
    item: UploadQueueItem,
    finalized: Pick<
      UploadFinalization,
      'publicUrl' | 'publicationGateRequired' | 'mediaAsset'
    >,
    signal: AbortSignal,
  ): Promise<{ publicUrl: string; asset: MediaAssetReceipt | null }> {
    if (!finalized.publicationGateRequired) {
      return { publicUrl: finalized.publicUrl, asset: finalized.mediaAsset ?? null };
    }
    if (!finalized.mediaAsset?.id) {
      throw new Error('The media processor did not return a canonical asset reference');
    }
    item.state = 'processing';
    // Bytes are done — the remaining work is server-side. The progress UI
    // renders 'processing' as its own indeterminate state, not a stalled bar.
    item.progress = 1;
    this.emit();
    await this.flushSnapshot();
    const published = await waitForPublishableMedia(finalized.mediaAsset.id, signal);
    // A cancel requested while the poll was in flight must win over the
    // publish confirmation — same precedence as the transport stages.
    if (item._cancelRequested) throw createAbortError();
    return { publicUrl: publishedMediaUrl(published), asset: published };
  }

  private async processItem(item: UploadQueueItem): Promise<void> {
    if (item.state === 'uploaded' || item.state === 'cancelled') return;

    const controller = new AbortController();
    this.abortControllers.set(item.id, controller);
    const { signal } = controller;

    item.state = 'preparing';
    item.attemptCount++;
    item.error = null;
    item.progress = 0;
    this.emit();

    const { asset } = item;
    const originalAssetUri = asset.uri;
    const originalAssetFileName = asset.fileName;
    const originalAssetMimeType = asset.mimeType;
    // Temp resized file URI to delete once the bytes are on the origin.
    let resizedTempUri: string | null = null;

    try {
      // A previous attempt uploaded the bytes but finalization failed: the
      // object already exists on the origin, so retry only the finalize call
      // instead of re-uploading the entire file.
      if (item._needsFinalizationOnly && item._presign) {
        const presign = item._presign;
        if (item._cancelRequested) {
          item.state = 'cancelled';
          item.error = null;
          item.retryable = false;
          delete item._cancelRequested;
          delete item._needsFinalizationOnly;
          delete item._presign;
          this.emit();
          await this.flushSnapshot();
          return;
        }
        item.state = 'uploading';
        this.emit();
        const finalization = await finalizeUpload({
          objectKey: presign.key,
          bucket: presign.bucket,
          fileName: asset.fileName,
          contentType: presign.contentType,
          sizeBytes: presign.sizeBytes,
          publicUrl: presign.publicUrl,
          folder: 'listings',
          scope: 'listing_media',
          verifyObject: true,
          signal,
        });
        if (finalization.status !== 'finalized') {
          throw new Error(
            `Upload finalization ${finalization.status}: ${finalization.failureReason ?? 'unknown'}`,
          );
        }
        const confirmed = await this.confirmPublication(item, finalization, signal);
        item.state = 'uploaded';
        item.progress = 1;
        item.publicUrl = confirmed.publicUrl;
        item.finalizationId = finalization.id;
        item.blurhash = confirmed.asset?.blurhash ?? null;
        item.mediaWidth = confirmed.asset?.width ?? null;
        item.mediaHeight = confirmed.asset?.height ?? null;
        item.error = null;
        item.retryable = false;
        delete item._needsFinalizationOnly;
        delete item._presign;
        this.emit();
        await this.flushSnapshot();
        return;
      }

      // Resize images before upload to reduce bandwidth. Videos are uploaded as-is.
      // On any resize failure, fall back to the original asset so uploads never block.
      let uploadUri = asset.uri;
      let uploadFileName = asset.fileName;
      let uploadMimeType = asset.mimeType;
      const isImage =
        asset.kind === 'image' || asset.mimeType.toLowerCase().startsWith('image/');

      if (isImage) {
        try {
          const resized = await resizeForUpload(asset.uri, 'listing');
          uploadUri = resized.uri;
          uploadMimeType = resized.mimeType;
          const baseName = asset.fileName.replace(/\.[^.]+$/, '') || 'media';
          uploadFileName = `${baseName}.${resized.fileExtension}`;
          if (uploadUri !== originalAssetUri) resizedTempUri = uploadUri;
          // Reflect the resized asset on the item so downstream consumers see the
          // actual bytes that were uploaded.
          asset.uri = uploadUri;
          asset.fileName = uploadFileName;
          asset.mimeType = uploadMimeType;
          asset.width = resized.width;
          asset.height = resized.height;
        } catch {
          // Resize failed: keep using the original asset verbatim.
          uploadUri = asset.uri;
          uploadFileName = asset.fileName;
          uploadMimeType = asset.mimeType;
        }
      }

      // Resolve the upload size without loading the file into JS memory.
      // Native uploads stream from disk via the XHR transport, so only the
      // byte count is needed for presign; web must read a Blob to send one.
      let sizeProbeBlob: Blob | undefined;
      let sizeBytes = 0;
      if (Platform.OS === 'web') {
        const blob = await fetch(uploadUri, { signal }).then((response) => response.blob());
        sizeProbeBlob = blob;
        sizeBytes = blob.size || asset.fileSize || 0;
      } else {
        try {
          const info = await FileSystem.getInfoAsync(uploadUri);
          if (info.exists && typeof info.size === 'number' && info.size > 0) {
            sizeBytes = info.size;
          }
        } catch {
          // getInfoAsync may not support ph:// or content:// URIs.
        }
        if (!sizeBytes) sizeBytes = asset.fileSize || 0;
        if (!sizeBytes) {
          // Last resort: read the file as a Blob to obtain its size.
          const blob = await fetch(uploadUri, { signal }).then((response) => response.blob());
          sizeProbeBlob = blob;
          sizeBytes = blob.size;
        }
      }
      // Large files use the S3 multipart (resumable) path so a network
      // interruption retries only the affected part instead of restarting
      // from byte 0. The backend's complete endpoint assembles the object
      // and creates the finalization record, so no separate finalize call is
      // needed. Small files keep the single-presign PUT + finalize path.
      const useMultipart = sizeBytes >= MULTIPART_THRESHOLD_BYTES;

      if (useMultipart) {
        // If cancellation was requested before uploading, transition early.
        if (item._cancelRequested) {
          item.state = 'cancelled';
          item.error = null;
          item.retryable = false;
          delete item._cancelRequested;
          this.emit();
          await this.flushSnapshot();
          return;
        }

        item.state = 'uploading';
        this.emit();

        const multipartResult = await uploadMultipart({
          fileUri: uploadUri,
          fileName: uploadFileName,
          contentType: uploadMimeType,
          folder: 'listings',
          sizeBytes,
          wholeBlob: sizeProbeBlob,
          signal,
          onProgress: (loadedBytes, totalBytes) =>
            this.updateProgress(item, loadedBytes, totalBytes || sizeBytes),
        });

        // If cancellation was requested mid-upload, the multipart helper
        // aborted the session and threw an AbortError (handled by the catch
        // block below). Reaching here means the upload completed.
        if (item._cancelRequested) {
          item.state = 'cancelled';
          item.error = null;
          item.retryable = false;
          delete item._cancelRequested;
          this.emit();
          await this.flushSnapshot();
          return;
        }

        const confirmed = await this.confirmPublication(item, {
          publicUrl: multipartResult.publicUrl,
          publicationGateRequired: multipartResult.publicationGateRequired,
          mediaAsset: multipartResult.mediaAsset ?? null,
        }, signal);
        item.state = 'uploaded';
        item.progress = 1;
        item.publicUrl = confirmed.publicUrl;
        item.finalizationId = multipartResult.finalizationId;
        item.blurhash = confirmed.asset?.blurhash ?? null;
        item.mediaWidth = confirmed.asset?.width ?? null;
        item.mediaHeight = confirmed.asset?.height ?? null;
        item.error = null;
        item.retryable = false;
      } else {
        const presign = await presignUpload(
          uploadFileName,
          uploadMimeType,
          'listings',
          sizeBytes,
          signal
        );

        // If cancellation was requested while presigning, transition to cancelled and abort
        if (item._cancelRequested) {
          item.state = 'cancelled';
          item.error = null;
          item.retryable = false;
          delete item._cancelRequested;
          this.emit();
          await this.flushSnapshot();
          return;
        }

        item.state = 'uploading';
        this.emit();

        await uploadToPresignedUrl(presign.url, uploadUri, uploadMimeType, sizeProbeBlob, {
          signal,
          // RN can report a zero event.total for send({ uri }) streams — fall
          // back to the size resolved for presign so progress never freezes.
          onProgress: (loadedBytes, totalBytes) => this.updateProgress(item, loadedBytes, totalBytes || sizeBytes),
        });

        // Bytes are on the origin; cache the presign so a finalization failure
        // can retry only the finalize call instead of re-uploading the file.
        item._presign = presign;

        // If cancellation was requested while uploading, transition to cancelled and ignore result
        if (item._cancelRequested) {
          item.state = 'cancelled';
          item.error = null;
          item.retryable = false;
          delete item._cancelRequested;
          delete item._presign;
          this.emit();
          await this.flushSnapshot();
          return;
        }

        const finalization = await finalizeUpload({
          objectKey: presign.key,
          bucket: presign.bucket,
          fileName: uploadFileName,
          contentType: presign.contentType,
          sizeBytes: presign.sizeBytes,
          publicUrl: presign.publicUrl,
          folder: 'listings',
          scope: 'listing_media',
          verifyObject: true,
          signal,
        });
        if (finalization.status !== 'finalized') {
          throw new Error(
            `Upload finalization ${finalization.status}: ${finalization.failureReason ?? 'unknown'}`,
          );
        }

        const confirmed = await this.confirmPublication(item, finalization, signal);
        item.state = 'uploaded';
        item.progress = 1;
        item.publicUrl = confirmed.publicUrl;
        item.finalizationId = finalization.id;
        item.blurhash = confirmed.asset?.blurhash ?? null;
        item.mediaWidth = confirmed.asset?.width ?? null;
        item.mediaHeight = confirmed.asset?.height ?? null;
        item.error = null;
        item.retryable = false;
        delete item._presign;
      }
    } catch (err: unknown) {
      // A connectivity drop aborts the transport with the same AbortError a
      // user cancel produces — distinguish by _offlineAborted (set in
      // parkForOffline). Offline-parked items requeue as 'pending' with the
      // attempt refunded; an explicit user cancel during the abort still wins.
      if (item._offlineAborted && !item._cancelRequested) {
        delete item._offlineAborted;
        // If the bytes already landed (presign cached post-PUT), the retry
        // only needs the finalize call — same checkpoint as a real failure.
        if (item._presign && !item._needsFinalizationOnly) {
          item._needsFinalizationOnly = true;
        }
        item.state = 'pending';
        item.attemptCount = Math.max(0, item.attemptCount - 1);
        item.error = null;
        this.emit();
        await this.flushSnapshot();
        return;
      }
      // Cancellation (flag or aborted transport) transitions to cancelled, not failed
      if (item._cancelRequested || isAbortError(err)) {
        item.state = 'cancelled';
        item.error = null;
        item.retryable = false;
        delete item._cancelRequested;
        delete item._presign;
        delete item._needsFinalizationOnly;
        this.emit();
        await this.flushSnapshot();
        return;
      }
      // Upload landed but finalization failed: the object already exists on
      // the origin, so the next retry only needs to re-call finalize.
      // However, if THIS was already a finalize-only retry that failed, the
      // cached presign may be stale (object deleted, URL expired) — clear it
      // so the next retry does a full re-upload instead of looping on a
      // broken finalize call.
      if (item._presign && !item._needsFinalizationOnly) {
        item._needsFinalizationOnly = true;
      } else if (item._needsFinalizationOnly) {
        delete item._presign;
        delete item._needsFinalizationOnly;
      }
      const message = err instanceof Error ? err.message : 'Upload failed';
      item.state = 'failed';
      item.error = message;
      // Typed pipeline verdict — lets consumers branch on "the server
      // rejected these bytes" vs "the transport dropped".
      item.failureStatus = err instanceof MediaProcessingError ? err.status : null;
      item.retryable = isRetryableFailure(err, item.attemptCount);
    } finally {
      // Clean up the temporary resized file. On a non-terminal outcome the
      // asset is restored to its original URI so a retry re-resizes from the
      // source rather than reading a deleted temp file.
      if (resizedTempUri) {
        if (item.state !== 'uploaded') {
          asset.uri = originalAssetUri;
          asset.fileName = originalAssetFileName;
          asset.mimeType = originalAssetMimeType;
        }
        FileSystem.deleteAsync(resizedTempUri).catch(() => {
          // Temp cleanup is best-effort.
        });
      }
      this.abortControllers.delete(item.id);
      this.lastProgressEmitMs.delete(item.id);
      const resolveCancel = this.cancelResolvers.get(item.id);
      if (resolveCancel) {
        this.cancelResolvers.delete(item.id);
        resolveCancel();
      }
    }

    this.emit();
    await this.flushSnapshot();
  }
}
