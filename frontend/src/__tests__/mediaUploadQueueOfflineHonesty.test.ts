/**
 * Ambiguous-upload honesty in the sell upload queue (§37.7).
 *
 * With selection-time upload start, an upload can be in flight while the
 * network drops. The outcome of that attempt is AMBIGUOUS — the bytes may or
 * may not have landed. The queue's discipline (parked as 'pending', attempt
 * refunded, finalize-only checkpoint preserved) must hold, and publication —
 * which awaits `run()` — must never observe a success for an ambiguous item:
 *
 *   drop mid-'uploading'  → item parks 'pending', attempt refunded,
 *                           run() stays unresolved (publication blocked)
 *   recovery (reconnect)  → the item re-uploads and only THEN reaches
 *                           'uploaded' — never fabricated during the drop
 *
 * This is the same contract the creator UploadManager keeps; these tests pin
 * it for the sell queue's transport path.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  finalizeUpload,
  presignUpload,
  uploadToPresignedUrl,
} from '../services/mediaUpload';
import { MediaUploadQueue } from '../services/mediaUploadQueue';

/** Captured NetInfo listeners — the test drives connectivity transitions. */
const netInfoMock = vi.hoisted(() => ({
  listeners: [] as Array<(state: { isInternetReachable: boolean | null }) => void>,
}));

vi.mock('@react-native-community/netinfo', () => ({
  default: {
    addEventListener: vi.fn((cb: (state: { isInternetReachable: boolean | null }) => void) => {
      netInfoMock.listeners.push(cb);
      return () => {
        netInfoMock.listeners = netInfoMock.listeners.filter((l) => l !== cb);
      };
    }),
  },
}));

vi.mock('../lib/apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/apiClient')>();
  return {
    ...actual,
    fetchJson: vi.fn(),
  };
});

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

const KEY = 'test.mediaUploadQueue.offlineHonesty';

const asset = {
  id: 'asset-1',
  uri: 'file:///dcim/pic.jpg',
  fileName: 'pic.jpg',
  mimeType: 'image/jpeg',
  fileSize: 1024,
  kind: 'image' as const,
};

/** Seed the snapshot with a plain pending item — a selection that was
 *  interrupted (process kill / unmount) before any byte landed. */
function seedPending() {
  return JSON.stringify([{
    id: 'asset-1',
    asset,
    order: 0,
    state: 'pending',
    attemptCount: 0,
    publicUrl: null,
    finalizationId: null,
    error: null,
    retryable: true,
    blurhash: null,
    mediaWidth: null,
    mediaHeight: null,
    failureStatus: null,
    presign: null,
  }]);
}

let storage: Map<string, string>;

beforeEach(() => {
  storage = new Map();
  netInfoMock.listeners = [];
  vi.clearAllMocks();
  vi.mocked(AsyncStorage.getItem).mockImplementation(async (k) => storage.get(k) ?? null);
  vi.mocked(AsyncStorage.setItem).mockImplementation(async (k, v) => { storage.set(k, v); });
  vi.mocked(AsyncStorage.removeItem).mockImplementation(async (k) => { storage.delete(k); });
  // Web-side size probe reads a Blob — one is enough for the small-file path.
  vi.stubGlobal('fetch', vi.fn(async () => ({
    blob: async () => new Blob([new Uint8Array(1024)], { type: 'image/jpeg' }),
  })));
  vi.mocked(presignUpload).mockResolvedValue({
    uploadIntentId: 'intent-1',
    bucket: 'media',
    key: 'listings/user/pic.jpg',
    url: 'https://storage.example.test/put',
    publicUrl: 'https://cdn.example.test/pic.jpg',
    contentType: 'image/jpeg',
    sizeBytes: 1024,
    maxSizeBytes: 20 * 1024 * 1024,
    expiresInSeconds: 600,
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  } as never);
  vi.mocked(finalizeUpload).mockResolvedValue({
    id: 'fin-1',
    status: 'finalized',
    publicUrl: 'https://cdn.example.test/pic.jpg',
    publicationGateRequired: false,
    mediaAsset: null,
  } as never);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('queue ambiguous-upload honesty (connection drop mid-upload)', () => {
  it('parks an aborted upload as pending with the attempt refunded — run() stays unresolved, no fabricated success', async () => {
    storage.set(KEY, seedPending());

    // First PUT hangs until its abort signal fires (the drop); a second
    // attempt resolves — the recovery leg of the same test.
    let putCalls = 0;
    vi.mocked(uploadToPresignedUrl).mockImplementation(
      (_url: string, _uri: string, _mime: string, _blob: unknown, opts?: { signal?: AbortSignal }) =>
        new Promise<void>((resolve, reject) => {
          putCalls++;
          if (putCalls === 1) {
            const signal = opts?.signal;
            if (signal?.aborted) {
              reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
              return;
            }
            signal?.addEventListener('abort', () => {
              reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
            });
            return; // hangs until the drop aborts it
          }
          resolve();
        }),
    );

    const queue = new MediaUploadQueue({ storageKey: KEY });
    let runResolved = false;
    const runPromise = queue.run().then((state) => {
      runResolved = true;
      return state;
    });

    // Let the item reach the transport.
    await vi.waitFor(() => {
      expect(queue.getItems()[0].state).toBe('uploading');
    });

    // The network drops mid-upload.
    for (const listener of netInfoMock.listeners) {
      listener({ isInternetReachable: false });
    }

    // The parked item is 'pending' with the attempt refunded — not
    // 'uploaded' (fabricated success) and not a burned failure.
    await vi.waitFor(() => {
      const item = queue.getItems()[0];
      expect(item.state).toBe('pending');
      expect(item.attemptCount).toBe(0);
    });
    expect(queue.getItems()[0].publicUrl).toBeNull();
    expect(queue.getItems()[0].finalizationId).toBeNull();

    // Publication awaits run() — an ambiguous item must never let it
    // resolve while the outcome is unknown.
    await new Promise((r) => setTimeout(r, 20));
    expect(runResolved).toBe(false);

    // Reconnect: the parked item re-uploads and only then reaches 'uploaded'.
    for (const listener of netInfoMock.listeners) {
      listener({ isInternetReachable: true });
    }
    await vi.waitFor(() => {
      expect(queue.getItems()[0].state).toBe('uploaded');
    });
    const finalState = await runPromise;
    expect(runResolved).toBe(true);
    expect(finalState.items[0]).toMatchObject({
      state: 'uploaded',
      publicUrl: 'https://cdn.example.test/pic.jpg',
      finalizationId: 'fin-1',
    });
    // The recovery re-uploaded — a second PUT ran, the first never landed.
    expect(putCalls).toBe(2);
    queue.destroy();
  });

  it('keeps a drop from failing the item deterministically — the item is not marked failed during the offline window', async () => {
    storage.set(KEY, seedPending());
    vi.mocked(uploadToPresignedUrl).mockImplementation(
      (_url: string, _uri: string, _mime: string, _blob: unknown, opts?: { signal?: AbortSignal }) =>
        new Promise<void>((resolve, reject) => {
          const signal = opts?.signal;
          if (signal?.aborted) {
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
            return;
          }
          signal?.addEventListener('abort', () => {
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
          });
        }),
    );

    const queue = new MediaUploadQueue({ storageKey: KEY });
    void queue.run();
    await vi.waitFor(() => {
      expect(queue.getItems()[0].state).toBe('uploading');
    });

    for (const listener of netInfoMock.listeners) {
      listener({ isInternetReachable: false });
    }
    await vi.waitFor(() => {
      expect(queue.getItems()[0].state).toBe('pending');
    });

    const item = queue.getItems()[0];
    expect(item.state).not.toBe('failed');
    expect(item.error).toBeNull();
    queue.destroy();
  });
});