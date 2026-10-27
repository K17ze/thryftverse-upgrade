import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { manipulateAsync } from 'expo-image-manipulator';
import { ApiRequestError, fetchJson } from '../../../../lib/apiClient';
import {
  presignUpload,
  uploadToPresignedUrl,
  finalizePresignedMedia,
} from '../../../../services/mediaUpload';
import { putFile } from '../../../../platform/media/nativeUploadTransport';
import { UploadManager } from '../UploadManager';
import { phaseForStatus, isRetryablePhaseFailure } from '../UploadPhase';
import { uploadAllLocalMedia } from '../mediaUploadPipeline';
import { createEmptyDocument, type CreatorDocument } from '../../projectStore/composition';
import type { UploadEvent, UploadJob, UploadJobStatus, UploadPhase } from '../UploadTypes';

// UploadManager imports expo-media-library for library-URI size resolution;
// keep the expo winter runtime out of the test environment.
vi.mock('expo-media-library/legacy', () => ({
  getAssetInfoAsync: vi.fn(async () => { throw new Error('not a library asset'); }),
}));

/** Per-URI file stat map so tests control which files exist + their size.
 *  '__default__' is the catch-all stat for unregistered URIs. */
const fileStats = new Map<string, { exists: boolean; size: number }>();
vi.mock('expo-file-system/legacy', () => ({
  getInfoAsync: vi.fn(async (uri: string) =>
    fileStats.get(uri) ?? fileStats.get('__default__') ?? { exists: false }),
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

const presignResponse = {
  uploadIntentId: 'intent-1',
  bucket: 'media',
  key: 'looks/photo.jpg',
  url: 'https://storage.example.test/put',
  publicUrl: 'https://cdn.example.test/photo.jpg',
  contentType: 'image/jpeg',
  sizeBytes: 1024,
  maxSizeBytes: 20 * 1024 * 1024,
  expiresInSeconds: 600,
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
};

const finalizeResponse = {
  publicUrl: 'https://cdn.example.test/photo.jpg',
  objectKey: 'looks/photo.jpg',
  finalizationId: 'fin-1',
  sizeBytes: 1024,
  contentType: 'image/jpeg',
};

const managers: UploadManager[] = [];
function createManager(store: ReturnType<typeof createMockStore>): UploadManager {
  const manager = new UploadManager(store as unknown as never, { multipartEnabled: false });
  managers.push(manager);
  return manager;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  fileStats.clear();
  // Default: every file exists at 1024 bytes; tests override per URI.
  fileStats.set('__default__', { exists: true, size: 1024 });
  vi.mocked(fetchJson).mockResolvedValue(presignResponse);
  vi.mocked(putFile).mockResolvedValue(null);
  vi.mocked(finalizePresignedMedia).mockResolvedValue(finalizeResponse);
});

afterEach(() => {
  managers.splice(0).forEach((m) => m.dispose());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function runToCompletion(manager: UploadManager): Promise<void> {
  await manager.processQueue();
  await vi.advanceTimersByTimeAsync(120_000);
}

// ── Pure phase helpers ──────────────────────────────────────────────

describe('phaseForStatus', () => {
  it.each([
    ['queued', 'idle'],
    ['paused', 'idle'],
    ['failed', 'idle'],
    ['cancelled', 'idle'],
    ['initiating', 'transferring'],
    ['uploading', 'transferring'],
    ['stalled', 'transferring'],
    ['confirming', 'finalizing'],
    ['completed', 'done'],
  ] as const)('maps %s → %s', (status, phase) => {
    expect(phaseForStatus(status as UploadJobStatus)).toBe(phase as UploadPhase);
  });
});

describe('isRetryablePhaseFailure', () => {
  it.each(['aborted', 'client', 'contract', 'processing', 'missing_file', 'exhausted'] as const)(
    'never retries deterministic code %s in any phase',
    (code) => {
      for (const phase of ['idle', 'preparing', 'transferring', 'finalizing', 'done'] as const) {
        expect(isRetryablePhaseFailure(phase, code)).toBe(false);
      }
    },
  );

  it.each(['offline', 'network', 'timeout', 'server', 'unknown'] as const)(
    'retries transient code %s during transfer and finalize',
    (code) => {
      expect(isRetryablePhaseFailure('transferring', code)).toBe(true);
      expect(isRetryablePhaseFailure('finalizing', code)).toBe(true);
    },
  );

  it('only connectivity-adjacent codes retry in preparing', () => {
    expect(isRetryablePhaseFailure('preparing', 'offline')).toBe(true);
    expect(isRetryablePhaseFailure('preparing', 'network')).toBe(true);
    expect(isRetryablePhaseFailure('preparing', 'timeout')).toBe(true);
    // Local decode/stat work has no server or unknown retry channel.
    expect(isRetryablePhaseFailure('preparing', 'server')).toBe(false);
    expect(isRetryablePhaseFailure('preparing', 'unknown')).toBe(false);
  });
});

// ── Phase transitions on the durable job ────────────────────────────

describe('job phase model', () => {
  it('walks idle → preparing → transferring → finalizing → done on a clean upload', async () => {
    vi.mocked(manipulateAsync).mockRejectedValue(new Error('no decoder'));
    const store = createMockStore([makeJob('job_1', 'queued')]);
    const manager = createManager(store);
    const phases: UploadPhase[] = [];
    manager.subscribe((e: UploadEvent) => {
      if (e.type === 'jobPhaseChanged') phases.push(e.phase);
    });

    await runToCompletion(manager);

    expect(phases).toEqual(['preparing', 'transferring', 'finalizing', 'done']);
    expect(store.records.get('job_1')?.job).toMatchObject({ status: 'completed', phase: 'done' });
  });

  it('keeps the failed phase recorded — a finalize failure dies in finalizing', async () => {
    vi.mocked(manipulateAsync).mockRejectedValue(new Error('no decoder'));
    vi.mocked(finalizePresignedMedia).mockRejectedValue(new ApiRequestError('Rejected', 400));
    const store = createMockStore([makeJob('job_1', 'queued')]);
    const manager = createManager(store);

    await runToCompletion(manager);

    expect(store.records.get('job_1')?.job).toMatchObject({
      status: 'failed',
      phase: 'finalizing',
      errorCode: 'client',
    });
  });

  it('re-queueing a failed job resets its phase to idle', async () => {
    vi.mocked(manipulateAsync).mockRejectedValue(new Error('no decoder'));
    vi.mocked(finalizePresignedMedia).mockRejectedValue(new ApiRequestError('Rejected', 400));
    const store = createMockStore([makeJob('job_1', 'queued')]);
    const manager = createManager(store);
    await runToCompletion(manager);
    expect(store.records.get('job_1')?.job.status).toBe('failed');

    // Park the queue so the re-queued job is observable before it re-runs.
    manager.setOnline(false);
    await manager.retryJob('job_1');

    expect(store.records.get('job_1')?.job).toMatchObject({ status: 'queued', phase: 'idle' });
  });

  it('derives an honest phase for jobs persisted before the phase model', async () => {
    const store = createMockStore([makeJob('job_1', 'failed')]);
    const manager = createManager(store);
    manager.setOnline(false);
    const jobs = await manager.getJobs('proj_1');
    expect(jobs[0].phase).toBe('idle');
  });
});

// ── Per-phase retry policy in the manager loop ──────────────────────

describe('per-phase retry policy', () => {
  it('does not burn retries on a missing source file', async () => {
    vi.mocked(manipulateAsync).mockRejectedValue(new Error('no decoder'));
    vi.mocked(putFile).mockRejectedValue(
      new Error('Could not determine file size. The file may be inaccessible.'),
    );
    const store = createMockStore([makeJob('job_1', 'queued')]);
    const manager = createManager(store);

    await runToCompletion(manager);

    expect(store.records.get('job_1')?.job).toMatchObject({
      status: 'failed',
      errorCode: 'missing_file',
      phase: 'transferring',
    });
    expect(vi.mocked(putFile)).toHaveBeenCalledTimes(1);
    expect(fetchJson).toHaveBeenCalledTimes(1); // presign only
  });

  it('retries a transient finalize failure from the persisted checkpoint — no re-PUT', async () => {
    vi.mocked(manipulateAsync).mockRejectedValue(new Error('no decoder'));
    vi.mocked(finalizePresignedMedia)
      .mockRejectedValueOnce(new ApiRequestError('Server error', 503))
      .mockResolvedValue(finalizeResponse);
    const store = createMockStore([makeJob('job_1', 'queued')]);
    const manager = createManager(store);
    const phases: UploadPhase[] = [];
    manager.subscribe((e) => {
      if (e.type === 'jobPhaseChanged') phases.push(e.phase);
    });

    await runToCompletion(manager);

    const job = store.records.get('job_1')?.job;
    expect(job).toMatchObject({ status: 'completed', phase: 'done' });
    // The retry re-enters preparing but reuses the uploadedObject
    // checkpoint — presign + PUT happen exactly once.
    expect(fetchJson).toHaveBeenCalledTimes(1);
    expect(putFile).toHaveBeenCalledTimes(1);
    expect(finalizePresignedMedia).toHaveBeenCalledTimes(2);
    expect(phases).toEqual([
      'preparing', 'transferring', 'finalizing',
      'preparing', 'transferring', 'finalizing', 'done',
    ]);
  });
});

// ── Prepare-phase normalization ─────────────────────────────────────

describe('prepare-phase normalization', () => {
  it('bakes EXIF orientation for HEIC/JPEG images and uploads the normalized bytes', async () => {
    fileStats.set('file:///cache/normalized.jpg', { exists: true, size: 2048 });
    vi.mocked(manipulateAsync).mockResolvedValue({
      uri: 'file:///cache/normalized.jpg',
      width: 3000,
      height: 4000,
    } as never);
    const store = createMockStore([
      makeJob('job_1', 'queued', {
        localPath: 'file:///tmp/photo.heic',
        fileName: 'photo.heic',
        mimeType: 'image/heic',
      }),
    ]);
    const manager = createManager(store);

    await runToCompletion(manager);

    const job = store.records.get('job_1')?.job;
    expect(job?.normalization).toMatchObject({
      kind: 'orientation',
      outcome: 'applied',
      fromMimeType: 'image/heic',
      toMimeType: 'image/jpeg',
      width: 3000,
      height: 4000,
    });
    expect(job?.preparedSource).toMatchObject({
      uri: 'file:///cache/normalized.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 2048,
      fileName: 'photo.jpg',
    });
    // Presign describes the normalized bytes — JPEG content type and the
    // re-encoded size, never the raw HEIC declaration.
    expect(fetchJson).toHaveBeenCalledWith('/uploads/presign', expect.objectContaining({
      body: expect.stringContaining('"contentType":"image/jpeg"'),
    }));
    expect(fetchJson).toHaveBeenCalledWith('/uploads/presign', expect.objectContaining({
      body: expect.stringContaining('"sizeBytes":2048'),
    }));
    expect(fetchJson).toHaveBeenCalledWith('/uploads/presign', expect.objectContaining({
      body: expect.stringContaining('"fileName":"photo.jpg"'),
    }));
    expect(putFile).toHaveBeenCalledWith(
      presignResponse.url,
      'file:///cache/normalized.jpg',
      'image/jpeg',
      expect.anything(),
    );
  });

  it('honestly records skipped normalization for video — no fake transcode', async () => {
    const store = createMockStore([
      makeJob('job_1', 'queued', {
        localPath: 'file:///tmp/clip.mp4',
        fileName: 'clip.mp4',
        mimeType: 'video/mp4',
      }),
    ]);
    const manager = createManager(store);

    await runToCompletion(manager);

    const job = store.records.get('job_1')?.job;
    expect(job?.normalization).toMatchObject({ outcome: 'skipped', reason: 'not_image' });
    expect(job?.preparedSource).toBeUndefined();
    expect(manipulateAsync).not.toHaveBeenCalled();
  });

  it('falls back to the original bytes when normalization fails', async () => {
    vi.mocked(manipulateAsync).mockRejectedValue(new Error('corrupt image'));
    const store = createMockStore([makeJob('job_1', 'queued')]);
    const manager = createManager(store);

    await runToCompletion(manager);

    const job = store.records.get('job_1')?.job;
    expect(job?.normalization).toMatchObject({ outcome: 'failed', reason: 'decode_failed' });
    expect(job?.preparedSource).toBeUndefined();
    expect(job?.status).toBe('completed');
    expect(putFile).toHaveBeenCalledWith(
      presignResponse.url,
      'file:///tmp/job_1.jpg',
      'image/jpeg',
      expect.anything(),
    );
  });

  it('reuses a persisted preparedSource while the temp file survives', async () => {
    const prepared = {
      uri: 'file:///cache/prepared.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 2048,
      fileName: 'job_1.jpg',
    };
    fileStats.set(prepared.uri, { exists: true, size: 2048 });
    const store = createMockStore([
      makeJob('job_1', 'queued', {
        preparedSource: prepared,
        normalization: { kind: 'orientation', outcome: 'applied', fromMimeType: 'image/heic', toMimeType: 'image/jpeg' },
      }),
    ]);
    const manager = createManager(store);

    await runToCompletion(manager);

    // A live prepared file is trusted — the decoder never re-runs.
    expect(manipulateAsync).not.toHaveBeenCalled();
    expect(putFile).toHaveBeenCalledWith(
      presignResponse.url,
      prepared.uri,
      'image/jpeg',
      expect.anything(),
    );
    expect(store.records.get('job_1')?.job.status).toBe('completed');
  });

  it('re-normalizes when the persisted preparedSource temp file was reclaimed', async () => {
    const stale = {
      uri: 'file:///cache/reclaimed.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 2048,
      fileName: 'job_1.jpg',
    };
    fileStats.set(stale.uri, { exists: false, size: 0 });
    fileStats.set('file:///cache/fresh.jpg', { exists: true, size: 3000 });
    vi.mocked(manipulateAsync).mockResolvedValue({
      uri: 'file:///cache/fresh.jpg',
      width: 100,
      height: 200,
    } as never);
    const store = createMockStore([
      makeJob('job_1', 'queued', {
        preparedSource: stale,
        normalization: { kind: 'orientation', outcome: 'applied', fromMimeType: 'image/jpeg', toMimeType: 'image/jpeg' },
      }),
    ]);
    const manager = createManager(store);

    await runToCompletion(manager);

    expect(manipulateAsync).toHaveBeenCalledTimes(1);
    expect(putFile).toHaveBeenCalledWith(
      presignResponse.url,
      'file:///cache/fresh.jpg',
      'image/jpeg',
      expect.anything(),
    );
    expect(store.records.get('job_1')?.job.preparedSource?.uri).toBe('file:///cache/fresh.jpg');
  });
});

// ── Pipeline phase reporting ────────────────────────────────────────

function docWithLocalImage(uri = 'file:///photo.png'): CreatorDocument {
  const document = createEmptyDocument('look');
  document.pages[0].layers = [{
    id: 'photo', type: 'media', x: 0.5, y: 0.5, width: 1, height: 1,
    rotation: 0, scale: 1, zIndex: 0, hidden: false, locked: false, opacity: 1,
    payload: { mediaUri: uri, mediaType: 'image', contentFit: 'cover', opacity: 1 },
  } as never];
  return document;
}

describe('uploadAllLocalMedia phase reporting', () => {
  it('reports real preparing → uploading → finalizing phases per reference', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      blob: async () => new Blob([new Uint8Array(4)], { type: 'image/png' }),
    })));
    vi.mocked(manipulateAsync).mockResolvedValue({
      uri: 'file:///cache/norm.jpg', width: 10, height: 10,
    } as never);
    vi.mocked(presignUpload).mockResolvedValue(presignResponse);
    vi.mocked(uploadToPresignedUrl).mockResolvedValue(undefined);
    vi.mocked(finalizePresignedMedia).mockResolvedValue(finalizeResponse);

    const phases: string[] = [];
    await uploadAllLocalMedia(
      docWithLocalImage(),
      (p) => { if (p.phase) phases.push(p.phase); },
      undefined,
      { signal: new AbortController().signal },
    );

    expect(phases).toEqual(['preparing', 'uploading', 'finalizing']);
  });
});
