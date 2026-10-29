import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { ApiRequestError } from '../../../../lib/apiClient';
import {
  presignUpload,
  uploadToPresignedUrl,
  finalizePresignedMedia,
} from '../../../../services/mediaUpload';
import { UploadManager, classifyUploadError } from '../UploadManager';
import { uploadAllLocalMedia } from '../mediaUploadPipeline';
import { createEmptyDocument, type CreatorDocument } from '../../projectStore/composition';
import type { UploadEvent, UploadJob, UploadJobStatus } from '../UploadTypes';

// UploadManager imports expo-media-library for library-URI size resolution;
// keep the expo winter runtime out of the test environment.
vi.mock('expo-media-library/legacy', () => ({
  getAssetInfoAsync: vi.fn(async () => { throw new Error('not a library asset'); }),
}));
vi.mock('expo-file-system/legacy', () => ({
  getInfoAsync: vi.fn(async () => ({ exists: true, size: 1024 })),
  readAsStringAsync: vi.fn(async () => 'AA=='),
  EncodingType: { Base64: 'base64' },
}));
vi.mock('expo-image-manipulator', () => ({
  manipulateAsync: vi.fn(),
  SaveFormat: { JPEG: 'jpeg' },
}));
// mediaUploadAsset imports expo-image-picker for picker conversions; the
// pipeline only uses its pure validators.
vi.mock('expo-image-picker', () => ({}));
vi.mock('../../../../lib/apiClient', () => ({
  fetchJson: vi.fn(),
  ApiRequestError: class extends Error {
    constructor(message: string, public status?: number) { super(message); }
  },
}));
vi.mock('../../../../services/mediaUpload', () => ({
  presignUpload: vi.fn(),
  uploadToPresignedUrl: vi.fn(),
  finalizePresignedMedia: vi.fn(),
  waitForPublishableMedia: vi.fn(),
  publishedMediaUrl: vi.fn((asset: { canonicalUrl?: string | null }) => asset.canonicalUrl ?? ''),
  MediaProcessingError: class extends Error {
    constructor(public status: string, message: string) {
      super(message);
      this.name = 'MediaProcessingError';
    }
  },
  MediaPollTimeoutError: class extends Error {
    constructor(message: string) {
      super(message);
      this.name = 'MediaPollTimeoutError';
    }
  },
}));
vi.mock('../../../../platform/media/nativeUploadTransport', () => ({
  putFile: vi.fn(),
  isAbortError: (error: Error) => error.name === 'AbortError',
  createAbortError: () => Object.assign(new Error('Aborted'), { name: 'AbortError' }),
}));

type JobRecord = { job: UploadJob; updates: Partial<UploadJob>[] };

function createMockStore(initialJobs: UploadJob[]) {
  const jobs = new Map<string, JobRecord>();
  for (const job of initialJobs) {
    jobs.set(job.id, { job: { ...job }, updates: [] });
  }
  return {
    loadJobs: vi.fn(async () => Array.from(jobs.values()).map((r) => ({ ...r.job }))),
    updateJob: vi.fn(async (jobId: string, updates: Partial<UploadJob>) => {
      const record = jobs.get(jobId);
      if (!record) return;
      record.job = { ...record.job, ...updates, updatedAt: Date.now() };
      record.updates.push(updates);
    }),
    addJob: vi.fn(async (job: UploadJob) => {
      jobs.set(job.id, { job: { ...job }, updates: [] });
    }),
    removeJob: vi.fn(async (jobId: string) => { jobs.delete(jobId); }),
    saveJobs: vi.fn(async () => {}),
    getJobsByProject: vi.fn(async () => []),
    getPendingJobs: vi.fn(async () => []),
    records: jobs,
  };
}

function makeJob(id: string, status: UploadJobStatus, over: Partial<UploadJob> = {}): UploadJob {
  const now = Date.now();
  return {
    id,
    projectId: 'proj_1',
    assetId: `asset_${id}`,
    localPath: `file:///tmp/${id}.jpg`,
    fileName: `${id}.jpg`,
    mimeType: 'image/jpeg',
    sizeBytes: 1024,
    status,
    progress: 0,
    retries: 0,
    maxRetries: 5,
    folder: 'looks',
    createdAt: now,
    updatedAt: now,
    ...over,
  };
}

const managers: UploadManager[] = [];
function createManager(store: ReturnType<typeof createMockStore>): UploadManager {
  const manager = new UploadManager(store as unknown as never, { multipartEnabled: false });
  managers.push(manager);
  return manager;
}

function abortError(): Error {
  return Object.assign(new Error('Aborted'), { name: 'AbortError' });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
});

afterEach(() => {
  managers.splice(0).forEach((m) => m.dispose());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ── Terminal-state guards ───────────────────────────────────────────
// A terminal job is settled. Pausing it must not resurrect a finished or
// failed job into a lie about pending work (Snapchat: Cancelled/FAILURE are
// terminal; transitions out of them are only legal via explicit re-queue).

describe('pauseJob terminal guards', () => {
  it.each(['completed', 'failed'] as const)('is a no-op on a %s job', async (status) => {
    const store = createMockStore([makeJob('job_1', status)]);
    const manager = createManager(store);
    await manager.getJobs('proj_1'); // hydrate

    manager.pauseJob('job_1');
    await vi.advanceTimersByTimeAsync(0);

    expect(store.records.get('job_1')?.job.status).toBe(status);
    expect(
      store.records.get('job_1')?.updates.some((u) => u.status === 'paused'),
    ).toBe(false);
  });
});

// ── Connectivity/dispose must not clobber user intent ───────────────
// A job paused mid-unwind still holds an activeUploads entry until the
// aborted attempt's finally runs. A connectivity drop in that window must
// not rewrite 'paused' (user intent) back to 'queued', or the job would
// auto-resume on reconnect against the user's explicit pause.

describe('paused in-flight jobs survive connectivity drops', () => {
  it('setOnline(false) does not requeue a paused job whose attempt is unwinding', async () => {
    const store = createMockStore([makeJob('job_1', 'uploading')]);
    const manager = createManager(store);
    await manager.getJobs('proj_1');

    // Fabricate an in-flight attempt, then pause — the controller stays in
    // activeUploads until the owning processJob unwinds.
    const controller = new AbortController();
    (manager as unknown as { activeUploads: Map<string, AbortController> })
      .activeUploads.set('job_1', controller);
    manager.pauseJob('job_1');
    await vi.advanceTimersByTimeAsync(0);
    expect(store.records.get('job_1')?.job.status).toBe('paused');

    manager.setOnline(false);
    await vi.advanceTimersByTimeAsync(0);

    expect(controller.signal.aborted).toBe(true);
    expect(store.records.get('job_1')?.job.status).toBe('paused');
    expect(
      store.records.get('job_1')?.updates.some((u) => u.status === 'queued'),
    ).toBe(false);
  });

  it('dispose() does not requeue a paused job whose attempt is unwinding', async () => {
    const store = createMockStore([makeJob('job_1', 'uploading')]);
    const manager = createManager(store);
    await manager.getJobs('proj_1');
    const controller = new AbortController();
    (manager as unknown as { activeUploads: Map<string, AbortController> })
      .activeUploads.set('job_1', controller);
    manager.pauseJob('job_1');
    await vi.advanceTimersByTimeAsync(0);

    manager.dispose();
    await vi.advanceTimersByTimeAsync(0);

    expect(controller.signal.aborted).toBe(true);
    expect(store.records.get('job_1')?.job.status).toBe('paused');
  });
});

// ── Explicit cancellation ───────────────────────────────────────────
// Snapchat's grammar has a terminal Cancelled StateTag. cancelJob removes
// the durable record, but subscribers must still observe the explicit
// transition — a job silently vanishing is indistinguishable from a bug.

describe('cancelJob', () => {
  it('emits jobCancelled with the removed job and deletes it from the store', async () => {
    const store = createMockStore([makeJob('job_1', 'queued')]);
    const manager = createManager(store);
    await manager.getJobs('proj_1');

    const events: UploadEvent[] = [];
    manager.subscribe((e) => events.push(e));

    await manager.cancelJob('job_1');

    const cancelled = events.filter((e) => e.type === 'jobCancelled');
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0]).toMatchObject({ type: 'jobCancelled' });
    if (cancelled[0]?.type === 'jobCancelled') {
      expect(cancelled[0].job.id).toBe('job_1');
    }
    expect(store.records.has('job_1')).toBe(false);
    expect(await manager.getJobs('proj_1')).toEqual([]);
  });
});

// ── Cancelled durability ────────────────────────────────────────────
// `cancelled` is a persisted terminal tag, not just a deletion: the
// marker write lands before removal so a swallowed AsyncStorage failure
// can never resurrect a user-cancelled upload as 'queued' on relaunch.

describe('cancelled durability', () => {
  it('persists the cancelled tag before removing the record', async () => {
    const store = createMockStore([makeJob('job_1', 'uploading')]);
    const manager = createManager(store);
    await manager.getJobs('proj_1');

    const updates: Partial<UploadJob>[] = [];
    store.updateJob.mockImplementation(async (jobId: string, u: Partial<UploadJob>) => {
      updates.push(u);
    });

    await manager.cancelJob('job_1');

    expect(updates.some((u) => u.status === 'cancelled')).toBe(true);
    expect(store.removeJob).toHaveBeenCalledWith('job_1');
    expect(store.records.has('job_1')).toBe(false);
  });

  it('a cancelled leftover row is terminal — reconcile never resurrects it', async () => {
    // Simulates the removal write having failed: the cancelled marker
    // is all that survives into the next launch.
    const store = createMockStore([makeJob('job_1', 'cancelled')]);
    const manager = createManager(store);
    manager.setOnline(false);
    const processQueueSpy = vi.spyOn(manager, 'processQueue');

    const { resumedCount } = await manager.reconcileOnStartup();

    expect(resumedCount).toBe(0);
    expect(store.records.get('job_1')?.job.status).toBe('cancelled');
    // processQueue is kicked for consistency but cannot pick the row —
    // pickNextJob only accepts 'queued'.
    expect(processQueueSpy).toHaveBeenCalledTimes(1);
  });

  it('queueUpload for the same asset supersedes a cancelled leftover', async () => {
    const store = createMockStore([makeJob('job_1', 'cancelled')]);
    const manager = createManager(store);
    manager.setOnline(false); // keep the re-queued job parked
    await manager.getJobs('proj_1');

    const id = await manager.queueUpload({
      projectId: 'proj_1',
      assetId: 'asset_job_1',
      localPath: 'file:///tmp/job_1.jpg',
      folder: 'looks',
    });

    expect(id).toBe('job_1');
    expect(store.records.get('job_1')?.job).toMatchObject({
      status: 'queued',
      retries: 0,
    });
  });

  it.each(['pauseJob', 'retryJob', 'resumeJob'] as const)(
    '%s is a no-op on a cancelled leftover',
    async (method) => {
      const store = createMockStore([makeJob('job_1', 'cancelled')]);
      const manager = createManager(store);
      manager.setOnline(false);
      await manager.getJobs('proj_1');

      const calls: Partial<UploadJob>[] = [];
      store.updateJob.mockImplementation(async (_id: string, u: Partial<UploadJob>) => {
        calls.push(u);
      });

      await manager[method]('job_1');
      await vi.advanceTimersByTimeAsync(0);

      expect(store.records.get('job_1')?.job.status).toBe('cancelled');
      expect(calls.some((u) => 'status' in u)).toBe(false);
    },
  );
});

// ── Typed failure taxonomy ──────────────────────────────────────────
// Snapchat persists typed failure reasons (SNAP_DOC_ERROR_*). A failed job
// must carry a typed code alongside the human message so the UI can branch
// on cause, not substring-match a string.

describe('typed failure codes', () => {
  it('records a typed errorCode on the job and jobFailed event for a permanent 4xx', async () => {
    const { fetchJson } = await import('../../../../lib/apiClient');
    vi.mocked(fetchJson).mockRejectedValue(new ApiRequestError('Rejected', 400));
    const store = createMockStore([makeJob('job_1', 'queued')]);
    const manager = createManager(store);

    const events: UploadEvent[] = [];
    manager.subscribe((e) => events.push(e));

    await manager.processQueue();
    await vi.advanceTimersByTimeAsync(5_000);

    const job = store.records.get('job_1')?.job;
    expect(job?.status).toBe('failed');
    expect(job?.errorCode).toBe('client');
    const failed = events.find((e) => e.type === 'jobFailed');
    expect(failed && failed.type === 'jobFailed' ? failed.code : undefined).toBe('client');
    // Permanent rejections burn no retry budget.
    expect(fetchJson).toHaveBeenCalledTimes(1);
  });

  it('retries transient 5xx within the bounded budget and records the server code', async () => {
    const { fetchJson } = await import('../../../../lib/apiClient');
    vi.mocked(fetchJson).mockRejectedValue(new ApiRequestError('Server error', 500));
    const store = createMockStore([makeJob('job_1', 'queued', { maxRetries: 2 })]);
    const manager = createManager(store);

    await manager.processQueue();
    await vi.advanceTimersByTimeAsync(120_000);

    const job = store.records.get('job_1')?.job;
    expect(job?.status).toBe('failed');
    expect(job?.errorCode).toBe('server');
    // maxRetries=2 bounds the loop to exactly 2 attempts.
    expect(fetchJson).toHaveBeenCalledTimes(2);
  });

  it('classifyUploadError maps the error taxonomy', async () => {
    const { MediaProcessingError } = await import('../../../../services/mediaUpload');
    const { UploadContractError } = await import('../MultipartUploader');
    expect(classifyUploadError(abortError())).toBe('aborted');
    expect(classifyUploadError(new ApiRequestError('Denied', 403))).toBe('client');
    expect(classifyUploadError(new ApiRequestError('Oops', 503))).toBe('server');
    expect(classifyUploadError(new ApiRequestError('Timed out', 408))).toBe('timeout');
    expect(classifyUploadError(new ApiRequestError('Network request failed'))).toBe('network');
    expect(classifyUploadError(new MediaProcessingError('quarantined', 'bad media'))).toBe('processing');
    expect(classifyUploadError(new UploadContractError('bad receipt'))).toBe('contract');
    expect(classifyUploadError(new Error('Upload timed out'))).toBe('timeout');
    expect(classifyUploadError(new Error('Network error during part upload'))).toBe('network');
    expect(classifyUploadError(new Error('Could not determine file size'))).toBe('missing_file');
    expect(classifyUploadError('stray string')).toBe('unknown');
  });
});

// ── Stall detection vs scheduled retry ──────────────────────────────
// A job sitting in a bounded backoff sleep is not stalled — flagging it as
// stalled is a false alarm. Only a job that should be moving bytes and is
// not counts as stalled.

describe('stall detection honesty', () => {
  it('does not flag a job that is inside a scheduled retry backoff', async () => {
    const { fetchJson } = await import('../../../../lib/apiClient');
    // Five transient failures push the backoff past STALL_THRESHOLD_MS
    // (attempt 5 sleeps ~16–20s), then the next presign hangs forever.
    // A stall emitted while no call is in-flight (calls < 6) is a false
    // alarm — the job is sleeping off a bounded retry, not stuck.
    let calls = 0;
    vi.mocked(fetchJson).mockImplementation(async () => {
      calls += 1;
      if (calls <= 5) throw new ApiRequestError('Transient', 503);
      return new Promise(() => {});
    });
    const store = createMockStore([makeJob('job_1', 'queued', { maxRetries: 8 })]);
    const manager = createManager(store);

    const callsAtStall: number[] = [];
    manager.subscribe((e) => {
      if (e.type === 'jobStalled') callsAtStall.push(calls);
    });

    await manager.processQueue();
    await vi.advanceTimersByTimeAsync(90_000);

    expect(calls).toBeGreaterThanOrEqual(6);
    expect(callsAtStall.every((c) => c === 6)).toBe(true);
  });
});

// ── mediaUploadPipeline: cancellation + non-retryable errors ────────
// The foreground pipeline had no cancellation at all: an abort mid-upload
// was retried like a network failure, and only a stringly prefix match
// spared deterministic failures from the retry loop.

function docWithLocalImage(uri = 'file:///photo.png'): CreatorDocument {
  const document = createEmptyDocument('look');
  document.pages[0].layers = [{
    id: 'photo', type: 'media', x: 0.5, y: 0.5, width: 1, height: 1,
    rotation: 0, scale: 1, zIndex: 0, hidden: false, locked: false, opacity: 1,
    payload: { mediaUri: uri, mediaType: 'image', contentFit: 'cover', opacity: 1 },
  } as never];
  return document;
}

function stubBlobFetch(): void {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    blob: async () => new Blob([new Uint8Array(4)], { type: 'image/png' }),
  })));
}

describe('uploadAllLocalMedia truthful states', () => {
  it('rejects with a typed AbortError without starting work when the signal is already aborted', async () => {
    stubBlobFetch();
    const controller = new AbortController();
    controller.abort();
    await expect(
      uploadAllLocalMedia(docWithLocalImage(), undefined, undefined, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetch).not.toHaveBeenCalled();
    expect(presignUpload).not.toHaveBeenCalled();
  });

  it('propagates an in-flight abort immediately — never retried, never re-labeled', async () => {
    stubBlobFetch();
    vi.mocked(presignUpload).mockRejectedValue(abortError());
    await expect(
      uploadAllLocalMedia(docWithLocalImage(), undefined, undefined, {
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(presignUpload).toHaveBeenCalledTimes(1);
    expect(uploadToPresignedUrl).not.toHaveBeenCalled();
  });

  it('does not burn retries on deterministic 4xx rejections', async () => {
    stubBlobFetch();
    vi.mocked(presignUpload).mockRejectedValue(new ApiRequestError('Rejected', 422));
    await expect(
      uploadAllLocalMedia(docWithLocalImage(), undefined, undefined, {
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow('Failed to upload media for layer photo');
    expect(presignUpload).toHaveBeenCalledTimes(1);
  });

  it('still retries transient failures and replaces the URI on success', async () => {
    stubBlobFetch();
    vi.mocked(presignUpload)
      .mockRejectedValueOnce(new ApiRequestError('Server error', 503))
      .mockResolvedValue({
        uploadIntentId: 'intent-1', bucket: 'media', key: 'looks/photo.png',
        url: 'https://storage.example.test/put', publicUrl: 'https://cdn.example.test/photo.png',
        contentType: 'image/png', sizeBytes: 4, maxSizeBytes: 1000,
        expiresInSeconds: 600, expiresAt: new Date(Date.now() + 600_000).toISOString(),
      });
    vi.mocked(uploadToPresignedUrl).mockResolvedValue(undefined);
    vi.mocked(finalizePresignedMedia).mockResolvedValue({
      publicUrl: 'https://cdn.example.test/photo.png', objectKey: 'looks/photo.png',
      finalizationId: 'fin-1', sizeBytes: 4, contentType: 'image/png',
    });

    const pending = uploadAllLocalMedia(docWithLocalImage(), undefined, undefined, {
      signal: new AbortController().signal,
    });
    await vi.advanceTimersByTimeAsync(2_000);
    const result = await pending;

    expect(presignUpload).toHaveBeenCalledTimes(2);
    expect(result.pages[0].layers[0]).toMatchObject({
      payload: expect.objectContaining({ mediaUri: 'https://cdn.example.test/photo.png' }),
    });
  });
});

// ── Dead-checkpoint repair (single-PUT) ─────────────────────────────
// The multipart path re-initiates once when a persisted session is dead
// server-side; the single-PUT path must do the same for a persisted
// `uploadedObject` checkpoint — a job killed between PUT and finalize
// and resumed past the intent TTL would otherwise fail 'client' even
// though a re-upload recovers.

const checkpoint = () => ({
  uploadIntentId: 'intent-dead',
  bucket: 'media',
  key: 'looks/user/job_1.jpg',
  publicUrl: 'https://cdn.example.test/job_1.jpg',
  contentType: 'image/jpeg',
  sizeBytes: 1024,
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
});

const presignResponse = () => ({
  uploadIntentId: 'intent-fresh',
  bucket: 'media',
  key: 'looks/user/job_1_new.jpg',
  url: 'https://storage.example.test/put',
  publicUrl: 'https://cdn.example.test/job_1_new.jpg',
  contentType: 'image/jpeg',
  sizeBytes: 1024,
  maxSizeBytes: 1024,
  expiresInSeconds: 600,
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
});

describe('single-PUT dead-checkpoint repair', () => {
  it.each([404, 410, 422])(
    're-presigns and re-PUTs once when a persisted checkpoint finalize rejects %i',
    async (status) => {
      const { fetchJson } = await import('../../../../lib/apiClient');
      const { putFile } = await import('../../../../platform/media/nativeUploadTransport');
      vi.mocked(fetchJson).mockResolvedValue(presignResponse());
      vi.mocked(putFile).mockResolvedValue(null);
      vi.mocked(finalizePresignedMedia)
        .mockRejectedValueOnce(new ApiRequestError('Intent gone', status))
        .mockResolvedValue({
          publicUrl: 'https://cdn.example.test/published.jpg',
          objectKey: 'looks/user/job_1_new.jpg',
          finalizationId: 'fin-repaired',
          mediaAssetId: 'media-1',
          sizeBytes: 1024,
          contentType: 'image/jpeg',
        });

      const seeded = makeJob('job_1', 'queued', { uploadedObject: checkpoint() });
      const store = createMockStore([seeded]);
      const manager = createManager(store);

      await manager.processQueue();
      await vi.advanceTimersByTimeAsync(10_000);

      const job = store.records.get('job_1')?.job;
      expect(job?.status).toBe('completed');
      expect(job?.finalizationId).toBe('fin-repaired');
      // Exactly one repair: one fresh presign, one fresh PUT, two finalize calls.
      expect(fetchJson).toHaveBeenCalledTimes(1);
      expect(putFile).toHaveBeenCalledTimes(1);
      expect(finalizePresignedMedia).toHaveBeenCalledTimes(2);
    },
  );

  it('does not repair a fresh PUT→finalize rejection (no checkpoint existed)', async () => {
    const { fetchJson } = await import('../../../../lib/apiClient');
    const { putFile } = await import('../../../../platform/media/nativeUploadTransport');
    vi.mocked(fetchJson).mockResolvedValue(presignResponse());
    vi.mocked(putFile).mockResolvedValue(null);
    vi.mocked(finalizePresignedMedia)
      .mockRejectedValue(new ApiRequestError('Verification failed', 422));

    const store = createMockStore([makeJob('job_1', 'queued')]);
    const manager = createManager(store);

    await manager.processQueue();
    await vi.advanceTimersByTimeAsync(10_000);

    const job = store.records.get('job_1')?.job;
    expect(job?.status).toBe('failed');
    expect(job?.errorCode).toBe('client');
    // One presign + one PUT, no replay.
    expect(fetchJson).toHaveBeenCalledTimes(1);
    expect(putFile).toHaveBeenCalledTimes(1);
    expect(finalizePresignedMedia).toHaveBeenCalledTimes(1);
  });

  it('does not loop the repair — a second dead finalize lets the failure stand', async () => {
    const { fetchJson } = await import('../../../../lib/apiClient');
    const { putFile } = await import('../../../../platform/media/nativeUploadTransport');
    vi.mocked(fetchJson).mockResolvedValue(presignResponse());
    vi.mocked(putFile).mockResolvedValue(null);
    vi.mocked(finalizePresignedMedia)
      .mockRejectedValue(new ApiRequestError('Gone', 410));

    const seeded = makeJob('job_1', 'queued', { uploadedObject: checkpoint() });
    const store = createMockStore([seeded]);
    const manager = createManager(store);

    await manager.processQueue();
    await vi.advanceTimersByTimeAsync(10_000);

    const job = store.records.get('job_1')?.job;
    expect(job?.status).toBe('failed');
    expect(job?.errorCode).toBe('client');
    expect(putFile).toHaveBeenCalledTimes(1);
    expect(finalizePresignedMedia).toHaveBeenCalledTimes(2);
  });
});

// ── Prepare-phase deadline ──────────────────────────────────────────
// Normalization produces no byte progress, so the stall checker skips
// 'preparing'. A hung native decode must still fail honestly — bounded
// by the prepare deadline, retried inside the phase budget, then a
// typed 'timeout' failure, never a silent pin in 'uploading'.

describe('prepare-phase deadline', () => {
  it('fails a job whose normalization hangs instead of pinning it forever', async () => {
    const { manipulateAsync } = await import('expo-image-manipulator');
    vi.mocked(manipulateAsync).mockReturnValue(new Promise(() => {}) as never);

    const store = createMockStore([makeJob('job_1', 'queued', { maxRetries: 2 })]);
    const manager = createManager(store);

    const events: UploadEvent[] = [];
    manager.subscribe((e) => events.push(e));

    await manager.processQueue();
    // Two prepare attempts at the 120s deadline each, plus backoff.
    await vi.advanceTimersByTimeAsync(300_000);

    const job = store.records.get('job_1')?.job;
    expect(job?.status).toBe('failed');
    expect(job?.errorCode).toBe('timeout');
    // Never misreported as a byte stall — 'preparing' is not a stall state.
    expect(events.some((e) => e.type === 'jobStalled')).toBe(false);
    expect(events.some((e) => e.type === 'jobFailed')).toBe(true);
  });
});
