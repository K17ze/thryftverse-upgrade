/**
 * bulkListingApi — batch publish correctness contracts (F4).
 *
 * Three behaviours the batch path used to break:
 *   1. Retry idempotency — a failed mid-publication item carries its
 *      PublicationContext on `item.publication`; the retry hands it back
 *      as `existingRecovery` so the SAME server row resumes (the queue's
 *      reset between items no longer discards the linkage — it lives on
 *      the item, not in the queue).
 *   2. Honest media classification — URIs classify by stored picker
 *      metadata first, else by file extension; a video picked through the
 *      `All` media filter is never rewritten as image/jpeg/kind:'image'.
 *   3. Validation parity — `validateBulkListing` runs the shared
 *      category-policy completeness check (contracts/listingCategoryPolicy,
 *      same as the sell publish gate), so a size-bound subcategory like
 *      Women › Shoes cannot publish without a size.
 *
 * `executePublication` is mocked — the pipeline's own upload/create/attach
 * behaviour is covered by services/listingPublication tests; these tests
 * pin what the batch orchestrator hands it and what it does with the
 * returned context.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const publicationMock = vi.hoisted(() => ({
  executePublication: vi.fn(),
}));

vi.mock('./listingPublication', () => publicationMock);

// The real queue pulls expo-file-system into the module graph; with the
// publication pipeline mocked the queue is only constructed, reset and
// destroyed by the orchestrator, so a stub is enough.
vi.mock('./mediaUploadQueue', () => ({
  MediaUploadQueue: class {
    addAssets = vi.fn(async () => []);
    run = vi.fn(async () => ({}));
    getItems = () => [];
    getResultMap = () => new Map();
    reset = vi.fn(async () => {});
    destroy = vi.fn();
  },
}));

import { submitBulkListings, validateBulkListing, type BulkListingItem } from './bulkListingApi';
import type { PublicationContext, PublicationInput, PublicationResult } from './listingPublication';
import { TAXONOMY_SEED } from '../contracts/taxonomy';

const ctx = (over: Partial<PublicationContext> = {}): PublicationContext => ({
  clientPublicationId: 'cpid-1',
  mode: 'sell_now',
  stage: 'attaching_media',
  listingId: 'lst-server-1',
  listingCreated: true,
  offlineQueued: false,
  uploadedMediaByAssetId: { 'draft-1_photo_0': 'https://cdn.test/a.jpg' },
  uploadedFinalizationByAssetId: { 'draft-1_photo_0': 'fin-1' },
  attachedAssetIds: ['draft-1_photo_0'],
  ...over,
});

const okResult = (over: Partial<PublicationResult> = {}): PublicationResult => ({
  ok: true,
  listingId: 'lst-server-1',
  status: 'active',
  context: ctx({ stage: 'completed' }),
  ...over,
});

const draft = (over: Partial<BulkListingItem> = {}): BulkListingItem => ({
  tempId: 'draft-1',
  title: 'Vintage trainers',
  description: 'Barely worn vintage trainers',
  price: 45,
  category: 'Women',
  condition: 'Very good',
  images: ['file:///dcim/pic1.jpg'],
  status: 'ready',
  ...over,
});

const lastCallInput = (): PublicationInput =>
  publicationMock.executePublication.mock.calls.at(-1)![0] as PublicationInput;

describe('submitBulkListings — retry idempotency', () => {
  beforeEach(() => {
    publicationMock.executePublication.mockReset();
    publicationMock.executePublication.mockResolvedValue(okResult());
  });

  it('starts a fresh item with no recovery context', async () => {
    await submitBulkListings([draft()], 'seller-1');
    expect(lastCallInput().existingRecovery ?? null).toBeNull();
  });

  it('resumes the same server row on retry via the persisted context', async () => {
    // First attempt fails at the attach stage — the listing row already
    // exists (listingCreated: true) and one asset was already attached.
    const failed: PublicationResult = {
      ok: false,
      error: 'attach failed',
      context: ctx({ stage: 'attaching_media', listingId: 'lst-server-1', lastError: 'attach failed' }),
    };
    publicationMock.executePublication.mockResolvedValueOnce(failed);

    const [first] = await submitBulkListings([draft()], 'seller-1');
    expect(first.success).toBe(false);
    // The result carries the context — the caller persists it on the item.
    expect(first.context?.listingId).toBe('lst-server-1');

    // Retry — the caller passes the failed item back with `publication` set
    // from the result, exactly what publishAll does before re-submitting.
    publicationMock.executePublication.mockResolvedValueOnce(okResult({ listingId: 'lst-server-1' }));
    const [second] = await submitBulkListings(
      [draft({ publication: first.context })],
      'seller-1',
    );

    expect(second.success).toBe(true);
    // The retry hands the SAME context back — a minted-fresh pipeline call
    // would create a duplicate listing row (the defect this fixes).
    expect(lastCallInput().existingRecovery).toBe(failed.context);
    expect(lastCallInput().existingRecovery?.listingId).toBe('lst-server-1');
    expect(lastCallInput().existingRecovery?.attachedAssetIds).toEqual(['draft-1_photo_0']);
  });

  it('returns a failure result (not a throw) when the pipeline rejects', async () => {
    publicationMock.executePublication.mockRejectedValueOnce(new Error('network down'));
    const [result] = await submitBulkListings([draft()], 'seller-1');
    expect(result.success).toBe(false);
    expect(result.error).toBe('network down');
  });

  it('surfaces the held status on the result for honest toasts', async () => {
    publicationMock.executePublication.mockResolvedValueOnce(
      okResult({ status: 'risk_pending' }),
    );
    const [result] = await submitBulkListings([draft()], 'seller-1');
    expect(result.success).toBe(true);
    expect(result.status).toBe('risk_pending');
  });
});

describe('submitBulkListings — honest media classification', () => {
  beforeEach(() => {
    publicationMock.executePublication.mockReset();
    publicationMock.executePublication.mockResolvedValue(okResult());
  });

  it('classifies a video URI by extension instead of fabricating image/jpeg', async () => {
    // The `All` picker filter can return a .mp4 — the old code stamped
    // mimeType:'image/jpeg'/kind:'image' on every URI regardless.
    await submitBulkListings([draft({ images: ['file:///dcim/clip.mp4'] })], 'seller-1');
    const media = lastCallInput().mediaDraftItems;
    expect(media[0].mimeType).toBe('video/mp4');
    expect(media[0].kind).toBe('video');
    expect(media[0].fileName).toBe('clip.mp4');
  });

  it('prefers stored picker metadata over extension inference', async () => {
    await submitBulkListings(
      [draft({
        images: ['file:///dcim/noextension'],
        mediaAssets: [{
          id: 'asset-1',
          uri: 'file:///dcim/noextension',
          fileName: 'clip.mov',
          mimeType: 'video/quicktime',
          kind: 'video',
          width: 1920,
          height: 1080,
          durationMs: 4200,
        }],
      })],
      'seller-1',
    );
    const media = lastCallInput().mediaDraftItems;
    expect(media[0].kind).toBe('video');
    expect(media[0].mimeType).toBe('video/quicktime');
    expect(media[0].fileName).toBe('clip.mov');
    expect(media[0].durationMs).toBe(4200);
    expect(media[0].width).toBe(1920);
  });

  it('keeps images honest (heic → image/heic, not a jpeg stamp)', async () => {
    await submitBulkListings([draft({ images: ['file:///dcim/pic1.heic'] })], 'seller-1');
    const media = lastCallInput().mediaDraftItems;
    expect(media[0].mimeType).toBe('image/heic');
    expect(media[0].kind).toBe('image');
  });
});

describe('submitBulkListings — field parity to executePublication', () => {
  beforeEach(() => {
    publicationMock.executePublication.mockReset();
    publicationMock.executePublication.mockResolvedValue(okResult());
  });

  it('passes category + subcategory through to the publication contract', async () => {
    await submitBulkListings(
      [draft({ category: 'Women', subcategory: 'Shoes', size: '7' })],
      'seller-1',
    );
    expect(lastCallInput().category).toBe('Women');
    expect(lastCallInput().subcategory).toBe('Shoes');
    expect(lastCallInput().size).toBe('7');
  });
});

describe('validateBulkListing — category-policy parity', () => {
  const categories = TAXONOMY_SEED.categories;

  it('rejects a size-bound subcategory (Women › Shoes) without a size', () => {
    const result = validateBulkListing(
      draft({ subcategory: 'Shoes', size: '' }),
      { categories },
    );
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Size is required for this category.');
  });

  it('accepts the same draft once a size is set', () => {
    const result = validateBulkListing(
      draft({ subcategory: 'Shoes', size: '7' }),
      { categories },
    );
    expect(result.valid).toBe(true);
  });

  it('allows a sizeless subcategory under the apparel policy', () => {
    const result = validateBulkListing(
      draft({ subcategory: 'Clothing', size: '' }),
      { categories },
    );
    expect(result.valid).toBe(true);
  });

  it('flags the universal fields too (no photo, short title)', () => {
    const result = validateBulkListing(
      draft({ title: 'ab', images: [] }),
      { categories },
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('Title'))).toBe(true);
    expect(result.errors).toContain('At least one photo is required.');
  });
});
