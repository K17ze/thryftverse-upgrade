/**
 * The listing upload queue persists a finalize checkpoint — the same
 * contract the creator UploadManager keeps as `uploadedObject`.
 *
 * `_presign` is recorded the moment the PUT's bytes land on the origin.
 * A process kill between the PUT and the finalize call used to force a
 * full re-upload on the next launch — and a second orphaned object on
 * the origin, since re-upload presigns a fresh key. The checkpoint must
 * survive the snapshot so a revived item retries only the finalize:
 *
 *   killed mid-'uploading' after PUT → revive 'pending' → finalize-only
 *   dead intent (404/410)             → checkpoint dropped → re-upload
 *   corrupt checkpoint               → downgraded to a full re-upload
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiRequestError } from '../lib/apiClient';
import {
  finalizeUpload,
  presignUpload,
  uploadToPresignedUrl,
} from '../services/mediaUpload';
import { MediaUploadQueue } from '../services/mediaUploadQueue';

vi.mock('../lib/apiClient', () => ({
  fetchJson: vi.fn(),
  ApiRequestError: class extends Error {
    constructor(message: string, public status?: number) {
      super(message);
    }
  },
}));

vi.mock('../services/mediaUpload', () => ({
  presignUpload: vi.fn(),
  uploadToPresignedUrl: vi.fn(),
  finalizeUpload: vi.fn(),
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

vi.mock('../services/mediaUploadMultipart', () => ({
  MULTIPART_THRESHOLD_BYTES: 10 * 1024 * 1024,
  uploadMultipart: vi.fn(),
}));

vi.mock('../platform/media/mediaTransforms', () => ({
  resizeForUpload: vi.fn(async (uri: string) => ({
    uri, width: 800, height: 600, format: 'jpeg',
    mimeType: 'image/jpeg', fileExtension: 'jpg',
  })),
}));

vi.mock('expo-file-system/legacy', () => ({
  getInfoAsync: vi.fn(async () => ({ exists: true, size: 1024 })),
  deleteAsync: vi.fn(async () => undefined),
}));

const KEY = 'test.mediaUploadQueue.checkpoint';

const asset = {
  id: 'asset-1',
  uri: 'file:///dcim/pic.jpg',
  fileName: 'pic.jpg',
  mimeType: 'image/jpeg',
  fileSize: 1024,
  kind: 'image' as const,
};

const presignCheckpoint = {
  uploadIntentId: 'intent-1',
  bucket: 'media',
  key: 'listings/user/pic.jpg',
  url: '',
  publicUrl: 'https://cdn.example.test/pic.jpg',
  contentType: 'image/jpeg',
  sizeBytes: 1024,
  maxSizeBytes: 20 * 1024 * 1024,
  expiresInSeconds: 600,
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
};

function snapshotEntry(over: Record<string, unknown> = {}) {
  return {
    id: 'asset-1',
    asset,
    order: 0,
    state: 'uploading',
    attemptCount: 1,
    publicUrl: null,
    finalizationId: null,
    error: null,
    retryable: true,
    blurhash: null,
    mediaWidth: null,
    mediaHeight: null,
    failureStatus: null,
    presign: presignCheckpoint,
    ...over,
  };
}

let storage: Map<string, string>;

beforeEach(() => {
  storage = new Map();
  vi.clearAllMocks();
  vi.mocked(AsyncStorage.getItem).mockImplementation(async (k) => storage.get(k) ?? null);
  vi.mocked(AsyncStorage.setItem).mockImplementation(async (k, v) => { storage.set(k, v); });
  vi.mocked(AsyncStorage.removeItem).mockImplementation(async (k) => { storage.delete(k); });
  // Web-side size probe reads a Blob — one is enough for the small-file path.
  vi.stubGlobal('fetch', vi.fn(async () => ({
    blob: async () => new Blob([new Uint8Array(1024)], { type: 'image/jpeg' }),
  })));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('listing queue finalize checkpoint', () => {
  it('resumes finalize-only after a process kill post-PUT — no re-upload', async () => {
    storage.set(KEY, JSON.stringify([snapshotEntry()]));
    vi.mocked(finalizeUpload).mockResolvedValue({
      id: 'fin-1',
      status: 'finalized',
      publicUrl: 'https://cdn.example.test/pic.jpg',
      publicationGateRequired: false,
      mediaAsset: null,
    } as never);

    const queue = new MediaUploadQueue({ storageKey: KEY });
    const state = await queue.run();

    expect(finalizeUpload).toHaveBeenCalledTimes(1);
    expect(finalizeUpload).toHaveBeenCalledWith(expect.objectContaining({
      objectKey: 'listings/user/pic.jpg',
      bucket: 'media',
      scope: 'listing_media',
    }));
    // The checkpoint revived the item — no second presign, no second PUT.
    expect(presignUpload).not.toHaveBeenCalled();
    expect(uploadToPresignedUrl).not.toHaveBeenCalled();
    expect(state.items[0]).toMatchObject({
      state: 'uploaded',
      publicUrl: 'https://cdn.example.test/pic.jpg',
      finalizationId: 'fin-1',
    });
    queue.destroy();
  });

  it('drops a dead checkpoint and the next retry re-uploads fully', async () => {
    storage.set(KEY, JSON.stringify([snapshotEntry()]));
    vi.mocked(finalizeUpload)
      .mockRejectedValueOnce(new ApiRequestError('Intent gone', 410))
      .mockResolvedValue({
        id: 'fin-2',
        status: 'finalized',
        publicUrl: 'https://cdn.example.test/pic-2.jpg',
        publicationGateRequired: false,
        mediaAsset: null,
      } as never);
    vi.mocked(presignUpload).mockResolvedValue({
      ...presignCheckpoint,
      key: 'listings/user/pic-2.jpg',
      url: 'https://storage.example.test/put',
      publicUrl: 'https://cdn.example.test/pic-2.jpg',
    } as never);
    vi.mocked(uploadToPresignedUrl).mockResolvedValue(undefined);

    const queue = new MediaUploadQueue({ storageKey: KEY });
    const first = await queue.run();
    expect(first.items[0].state).toBe('failed');
    expect(finalizeUpload).toHaveBeenCalledTimes(1);
    expect(presignUpload).not.toHaveBeenCalled();

    // The checkpoint was dropped — the explicit retry runs the full path.
    expect(queue.retryItem('asset-1')).toBe(true);
    await vi.waitFor(() => {
      expect(queue.getItems()[0].state).toBe('uploaded');
    });
    expect(presignUpload).toHaveBeenCalledTimes(1);
    expect(uploadToPresignedUrl).toHaveBeenCalledTimes(1);
    expect(finalizeUpload).toHaveBeenCalledTimes(2);
    queue.destroy();
  });

  it('downgrades a corrupt checkpoint to a full re-upload', async () => {
    storage.set(KEY, JSON.stringify([
      snapshotEntry({ presign: { key: 'listings/user/pic.jpg' } }),
    ]));
    vi.mocked(presignUpload).mockResolvedValue({
      ...presignCheckpoint,
      url: 'https://storage.example.test/put',
    } as never);
    vi.mocked(uploadToPresignedUrl).mockResolvedValue(undefined);
    vi.mocked(finalizeUpload).mockResolvedValue({
      id: 'fin-3',
      status: 'finalized',
      publicUrl: 'https://cdn.example.test/pic.jpg',
      publicationGateRequired: false,
      mediaAsset: null,
    } as never);

    const queue = new MediaUploadQueue({ storageKey: KEY });
    const state = await queue.run();

    // A partial receipt can never drive a finalize call — the item
    // re-uploaded through the full presign → PUT → finalize path.
    expect(presignUpload).toHaveBeenCalledTimes(1);
    expect(uploadToPresignedUrl).toHaveBeenCalledTimes(1);
    expect(state.items[0].state).toBe('uploaded');
    queue.destroy();
  });
});
