/**
 * The upload decision must follow the queue's own record, not the sell draft's
 * restored `status` flag.
 *
 * `listingPublication.executePublication` used to select what to upload with
 *
 *   m.source === 'local' && m.status !== 'uploaded' && !ctx.uploadedMediaByAssetId[m.id]
 *
 * `status` is a UI hint restored verbatim from the persisted sell draft
 * (`useSellDraftPersistence.ts:161-165`), while the only durable record of an
 * uploaded asset is the queue's own snapshot - and every call site constructs
 * `new MediaUploadQueue()` with no `storageKey`, so the snapshot key is derived
 * from an in-process instance counter (`mediaUploadQueue.ts:240`). A restored
 * draft can therefore hold `status: 'uploaded'` for an asset the queue has no
 * record of, and the old predicate skipped it: the asset was never re-added,
 * `uploadedMediaByAssetId` stayed empty, the run failed with
 * "N upload(s) failed. Try again to finish saving." and retrying could not help,
 * because `addAssets` had never been given the id.
 *
 * These two cases pin the decision to the queue in both directions: a restored
 * `uploaded` flag with no queue record is re-uploaded, and a queue record that
 * is already uploaded is not uploaded again whatever the draft says.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const listingApiMock = vi.hoisted(() => ({
  createListingOnApi: vi.fn(async () => ({ status: 'active' })),
  createListingImageOnApi: vi.fn(async () => ({})),
}));

// The publication path stats every not-yet-uploaded local URI before
// queueing it (a restored draft's file can be gone after a process death).
// The native bridge is unavailable under node, so the check is mocked:
// default 'readable' keeps the existing cases on the upload path, and the
// dead-URI case flips it per test.
const fileSystemMock = vi.hoisted(() => ({
  getInfoAsync: vi.fn(),
}));
vi.mock('expo-file-system/legacy', () => ({
  getInfoAsync: fileSystemMock.getInfoAsync,
}));

vi.mock('../lib/apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/apiClient')>();
  return {
    ...actual,
    fetchJson: vi.fn(),
  };
});

vi.mock('../services/listingsApi', () => listingApiMock);

import { ApiRequestError } from '../lib/apiClient';
import { executePublication } from '../services/listingPublication';
import type { MediaUploadQueue, UploadQueueResult } from '../services/mediaUploadQueue';
import type { ListingMediaDraftItem } from '../utils/mediaUploadAsset';

const UPLOADED_URL = 'https://cdn.thryftverse.test/media/asset-1.jpg';
const FINALIZATION_ID = 'fin-asset-1';

type FakeQueue = {
  addAssets: ReturnType<typeof vi.fn>;
  run: ReturnType<typeof vi.fn>;
  getResultMap: () => Map<string, UploadQueueResult>;
};

/**
 * A queue that reports whatever records it is seeded with and, on `run()`,
 * finalises every asset it was handed - the same contract the real queue has,
 * minus the transport. `runOutcome` models the transport's verdict, so a failed
 * upload is reachable without stubbing the network.
 */
function makeQueue(
  seed: Record<string, Partial<UploadQueueResult>> = {},
  runOutcome: 'uploaded' | 'failed' = 'uploaded',
): FakeQueue {
  const results = new Map<string, UploadQueueResult>();
  for (const [id, partial] of Object.entries(seed)) {
    results.set(id, {
      state: 'uploaded',
      publicUrl: UPLOADED_URL,
      finalizationId: FINALIZATION_ID,
      error: null,
      blurhash: null,
      mediaWidth: null,
      mediaHeight: null,
      failureStatus: null,
      ...partial,
    });
  }

  const pending: string[] = [];

  return {
    getResultMap: () => new Map(results),
    addAssets: vi.fn(async (assets: { id: string }[]) => {
      // The real queue skips an id it already holds as uploaded (:252-254) and
      // queues the rest; mirror that so a duplicate would show up as a missing
      // record rather than a silent second upload.
      for (const asset of assets) {
        if (results.get(asset.id)?.state === 'uploaded') continue;
        pending.push(asset.id);
      }
      return [];
    }),
    // Finalisation happens during the run, not in addAssets - as it does in the
    // real queue - so seeding a record and finalising one stay distinguishable.
    run: vi.fn(async () => {
      for (const id of pending) {
        results.set(id, {
          state: runOutcome === 'uploaded' ? 'uploaded' : 'failed',
          publicUrl: runOutcome === 'uploaded' ? UPLOADED_URL : null,
          finalizationId: runOutcome === 'uploaded' ? FINALIZATION_ID : null,
          error: runOutcome === 'uploaded' ? null : 'upload failed',
          blurhash: null,
          mediaWidth: null,
          mediaHeight: null,
          failureStatus: null,
        });
      }
      return {};
    }),
  };
}

const draftItem = (over: Partial<ListingMediaDraftItem> = {}): ListingMediaDraftItem => ({
  id: 'asset-1',
  uri: 'file:///dcim/pic.jpg',
  kind: 'image',
  source: 'local',
  fileName: 'pic.jpg',
  mimeType: 'image/jpeg',
  status: 'draft',
  ...over,
});

const input = (mediaDraftItems: ListingMediaDraftItem[]) => ({
  mode: 'sell_now' as const,
  mediaDraftItems,
  title: 'Wool coat',
  description: 'Barely worn',
  priceGbp: 45,
  sellerId: 'seller-1',
});

const asQueue = (queue: FakeQueue) => queue as unknown as MediaUploadQueue;

describe('publication media resume', () => {
  beforeEach(() => {
    listingApiMock.createListingOnApi.mockClear();
    listingApiMock.createListingImageOnApi.mockClear();
    // Default: every local URI is readable — the pre-check behaviour.
    fileSystemMock.getInfoAsync.mockReset();
    fileSystemMock.getInfoAsync.mockResolvedValue({ exists: true });
  });

  it('re-uploads an asset the restored draft calls uploaded but the queue has no record of', async () => {
    // Exactly what a restart produces: the draft was persisted after the upload
    // finalised, so the flag survived, but this session's queue holds nothing.
    const queue = makeQueue();

    const result = await executePublication(
      input([draftItem({ status: 'uploaded' })]),
      asQueue(queue),
    );

    // The old predicate skipped this asset, so addAssets was never called and
    // the run failed with "1 upload(s) failed. Try again to finish saving."
    expect(queue.addAssets).toHaveBeenCalledTimes(1);
    expect(queue.addAssets).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'asset-1', uri: 'file:///dcim/pic.jpg' }),
    ]);
    expect(result.ok).toBe(true);
    expect(result.context.uploadedMediaByAssetId['asset-1']).toBe(UPLOADED_URL);
  });

  it('does not upload again an asset the queue already holds as uploaded', async () => {
    // The healthy in-session path, and the restore path that does work: the
    // queue is the authority, so the draft's own status is irrelevant.
    const queue = makeQueue({ 'asset-1': { state: 'uploaded' } });

    const result = await executePublication(
      input([draftItem({ status: 'draft' })]),
      asQueue(queue),
    );

    expect(queue.addAssets).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
    expect(result.context.uploadedMediaByAssetId['asset-1']).toBe(UPLOADED_URL);
  });

  it('still refuses to publish when the queue finalises the asset without a URL', async () => {
    // The failure the check exists for must survive the change: a record that is
    // not `uploaded`, or that carries no URL, is not evidence of an upload.
    const queue = makeQueue({}, 'failed');

    const result = await executePublication(
      input([draftItem({ status: 'uploaded' })]),
      asQueue(queue),
    );

    expect(queue.addAssets).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(false);
    // The failure copy names the per-photo recovery the queue grammar
    // supports — retry the photo itself (per-photo retry, no full restart)
    // or remove it — instead of a blind "try again" that loops a
    // deterministically-rejected photo forever.
    expect(result.error).toBe(
      "1 photo(s) didn't upload. Retry or remove them in the photos section to finish saving.",
    );
  });

  it('says the photos are still processing when the server rejects with MEDIA_NOT_PUBLISHED', async () => {
    // The media gate answers 409 with operator copy ("Cover media is still
    // being processed or moderated"). The seller needs the recovery, and
    // must never see the transport line that names the request URL.
    const queue = makeQueue({ 'asset-1': { state: 'uploaded' } });
    listingApiMock.createListingOnApi.mockRejectedValueOnce(
      new ApiRequestError('Request failed (409) for https://api.thryftverse.test/listings', 409, {
        ok: false,
        error: 'Cover media is still being processed or moderated',
        code: 'MEDIA_NOT_PUBLISHED',
        mediaStatus: 'processing',
      }),
    );

    const result = await executePublication(
      input([draftItem({ status: 'uploaded' })]),
      asQueue(queue),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBe('Your photos are still being processed. Try again in a moment.');
    expect(result.error).not.toContain('http');
  });

  it('keeps a server rejection the app has no mapping for, without the request URL', async () => {
    const queue = makeQueue({ 'asset-1': { state: 'uploaded' } });
    listingApiMock.createListingOnApi.mockRejectedValueOnce(
      new ApiRequestError('Request failed (422) for https://api.thryftverse.test/listings', 422, {
        ok: false,
        error: 'Price must be at least £1',
        code: 'PRICE_BELOW_MINIMUM',
      }),
    );

    const result = await executePublication(
      input([draftItem({ status: 'uploaded' })]),
      asQueue(queue),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBe('Price must be at least £1');
  });

  it('names the re-pick action when a restored draft\'s local file is gone', async () => {
    // A picked URI can die between pick and publish (Android content://
    // grants expire with the process; cache files get evicted). Re-adding
    // the dead URI would fail the same way forever with generic "N upload(s)
    // failed" copy — the honest failure states the media is gone and sends
    // the seller to re-pick, and the dead URI is never queued at all.
    fileSystemMock.getInfoAsync.mockResolvedValue({ exists: false });
    const queue = makeQueue();

    const result = await executePublication(
      input([draftItem({ status: 'draft' })]),
      asQueue(queue),
    );

    // No upload attempt is burned on a source the filesystem cannot read.
    expect(queue.addAssets).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    expect(result.error).toContain('could not be recovered');
    expect(result.error).toContain('pick fresh copies');
    expect(result.error).not.toContain("didn't upload");
  });

  it('keeps uploading when the readability check itself fails (fail-open)', async () => {
    // A stat-call hiccup must never tell a seller their live photos are
    // gone — an unreadable check degrades to the pre-check behaviour.
    fileSystemMock.getInfoAsync.mockRejectedValue(new Error('stat failed'));
    const queue = makeQueue();

    const result = await executePublication(
      input([draftItem({ status: 'draft' })]),
      asQueue(queue),
    );

    expect(queue.addAssets).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
  });
});
