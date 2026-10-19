/**
 * listingMediaSpecContract.test.ts
 *
 * D14 (docs 121 §C.2): the sell/edit-listing photo lane must be driven by a
 * server-driven ImageSpec/MediaFormat contract — accepted formats and caps
 * arrive as data, never a hardcoded client set — and crop info must ride
 * the picker/editor result as a typed MediaEditResult (the CroppingInfo
 * analog), not a side-channel URI.
 *
 * Two parts:
 *  1. Behavioural contract of the spec module itself (parse, cache,
 *     projections, validator hand-off).
 *  2. Source-level guards proving the two listing pickers and the media
 *     studio actually consume the contract — a spec nobody reads is not a
 *     spec.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiClientMock = vi.hoisted(() => ({
  fetchJson: vi.fn(),
}));

vi.mock('../lib/apiClient', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../lib/apiClient')>();
  return { ...mod, fetchJson: apiClientMock.fetchJson };
});

import {
  getListingMediaSpec,
  LISTING_MEDIA_SPEC_FALLBACK,
  parseListingMediaSpec,
  pickerMediaKindFilter,
  specValidationOptions,
  __resetListingMediaSpecCache,
  type ListingMediaSpec,
} from '../services/listingMediaSpec';
import {
  validateMediaAssets,
  type MediaUploadAsset,
} from '../utils/mediaUploadAsset';

const asset = (over: Partial<MediaUploadAsset> = {}): MediaUploadAsset => ({
  id: over.id ?? 'a1',
  uri: over.uri ?? 'file:///img.jpg',
  fileName: over.fileName ?? 'img.jpg',
  mimeType: over.mimeType ?? 'image/jpeg',
  kind: over.kind ?? 'image',
  ...over,
});

describe('parseListingMediaSpec — server payload tolerance', () => {
  it('accepts a policy-wrapped payload, a spec-wrapped payload and a bare DTO', () => {
    const dto = { maxCount: 8, formats: ['image/jpeg', 'video/mp4'] };
    for (const payload of [{ policy: dto }, { spec: dto }, dto]) {
      const spec = parseListingMediaSpec(payload);
      expect(spec).not.toBeNull();
      expect(spec!.source).toBe('server');
      expect(spec!.maxCount).toBe(8);
      expect(spec!.formats).toEqual([
        { mimeType: 'image/jpeg', kind: 'image' },
        { mimeType: 'video/mp4', kind: 'video' },
      ]);
    }
  });

  it('parses object format entries and infers kind from the mime prefix', () => {
    const spec = parseListingMediaSpec({
      formats: [
        { mimeType: 'image/heic' },
        { mimeType: 'video/quicktime', kind: 'video' },
        { mimeType: 'image/png', kind: 'video' }, // explicit kind wins
      ],
    });
    expect(spec!.formats).toEqual([
      { mimeType: 'image/heic', kind: 'image' },
      { mimeType: 'video/quicktime', kind: 'video' },
      { mimeType: 'image/png', kind: 'video' },
    ]);
  });

  it('returns null on malformed payloads and empty format lists — never a spec that rejects everything', () => {
    expect(parseListingMediaSpec(null)).toBeNull();
    expect(parseListingMediaSpec('nope')).toBeNull();
    expect(parseListingMediaSpec({ policy: { formats: [] } })).toBeNull();
    expect(parseListingMediaSpec({ formats: [{ mimeType: 'notamime' }] })).toBeNull();
  });

  it('clamps a server-issued maxCount to the attachment-manifest ceiling (40)', () => {
    const spec = parseListingMediaSpec({ maxCount: 500, formats: ['image/jpeg'] });
    expect(spec!.maxCount).toBe(40);
  });

  it('backfills missing numeric caps from the pinned fallback', () => {
    const spec = parseListingMediaSpec({ formats: ['image/jpeg'] });
    expect(spec!.maxCount).toBe(LISTING_MEDIA_SPEC_FALLBACK.maxCount);
    expect(spec!.maxImageSizeBytes).toBe(LISTING_MEDIA_SPEC_FALLBACK.maxImageSizeBytes);
    expect(spec!.minImageWidth).toBe(LISTING_MEDIA_SPEC_FALLBACK.minImageWidth);
  });

  it('ignores non-positive and non-finite numeric fields', () => {
    const spec = parseListingMediaSpec({
      formats: ['image/jpeg'],
      maxCount: -3,
      maxImageSizeBytes: 'big',
      minImageWidth: 0,
    });
    expect(spec!.maxCount).toBe(LISTING_MEDIA_SPEC_FALLBACK.maxCount);
    expect(spec!.maxImageSizeBytes).toBe(LISTING_MEDIA_SPEC_FALLBACK.maxImageSizeBytes);
    expect(spec!.minImageWidth).toBe(LISTING_MEDIA_SPEC_FALLBACK.minImageWidth);
  });
});

describe('getListingMediaSpec — fetch, cache, honest fallback', () => {
  beforeEach(() => {
    __resetListingMediaSpecCache();
    apiClientMock.fetchJson.mockReset();
  });

  it('returns the parsed server spec and caches it for the TTL window', async () => {
    apiClientMock.fetchJson.mockResolvedValue({
      policy: { maxCount: 6, formats: ['image/jpeg', 'image/png'] },
    });
    const first = await getListingMediaSpec();
    const second = await getListingMediaSpec();
    expect(first.source).toBe('server');
    expect(first.maxCount).toBe(6);
    expect(apiClientMock.fetchJson).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
  });

  it('dedupes in-flight fetches into one request', async () => {
    let resolveFetch: (v: unknown) => void = () => {};
    apiClientMock.fetchJson.mockReturnValue(
      new Promise((res) => { resolveFetch = res; }),
    );
    const p1 = getListingMediaSpec();
    const p2 = getListingMediaSpec();
    resolveFetch({ policy: { maxCount: 4, formats: ['image/jpeg'] } });
    const [s1, s2] = await Promise.all([p1, p2]);
    expect(apiClientMock.fetchJson).toHaveBeenCalledTimes(1);
    expect(s1.maxCount).toBe(4);
    expect(s2.maxCount).toBe(4);
  });

  it('falls back to the pinned spec on transport failure — never a fabricated server claim', async () => {
    apiClientMock.fetchJson.mockRejectedValue(new Error('network down'));
    const spec = await getListingMediaSpec();
    expect(spec.source).toBe('fallback');
    expect(spec).toEqual(LISTING_MEDIA_SPEC_FALLBACK);
  });

  it('falls back when the payload is an unparseable contract', async () => {
    apiClientMock.fetchJson.mockResolvedValue({ unexpected: true });
    const spec = await getListingMediaSpec();
    expect(spec.source).toBe('fallback');
    expect(spec.formats.length).toBeGreaterThan(0);
  });
});

describe('spec projections — the picker and validator consume the spec', () => {
  const imageOnly: ListingMediaSpec = {
    ...LISTING_MEDIA_SPEC_FALLBACK,
    formats: [{ mimeType: 'image/jpeg', kind: 'image' }],
  };
  const videoOnly: ListingMediaSpec = {
    ...LISTING_MEDIA_SPEC_FALLBACK,
    formats: [{ mimeType: 'video/mp4', kind: 'video' }],
  };

  it('pickerMediaKindFilter narrows the picker to what the policy accepts', () => {
    expect(pickerMediaKindFilter(imageOnly)).toBe('images');
    expect(pickerMediaKindFilter(videoOnly)).toBe('videos');
    expect(pickerMediaKindFilter(LISTING_MEDIA_SPEC_FALLBACK)).toBe('all');
  });

  it('specValidationOptions projects every cap onto the shared validator', () => {
    const opts = specValidationOptions(LISTING_MEDIA_SPEC_FALLBACK);
    expect(opts.maxTotalCount).toBe(LISTING_MEDIA_SPEC_FALLBACK.maxCount);
    expect(opts.maxImageSizeBytes).toBe(LISTING_MEDIA_SPEC_FALLBACK.maxImageSizeBytes);
    expect(opts.maxVideoSizeBytes).toBe(LISTING_MEDIA_SPEC_FALLBACK.maxVideoSizeBytes);
    expect(opts.acceptedTypes?.has('image/jpeg')).toBe(true);
  });

  it('the spec MIME set replaces the built-in list — the image/jpg alias the server rejects fails validation', () => {
    const jpg = asset({ id: 'a', mimeType: 'image/jpg', uri: 'file:///a.jpg' });
    // Built-in default still tolerates the alias…
    expect(validateMediaAssets([jpg]).valid).toBe(true);
    // …but under the spec contract it is honestly rejected, exactly as the
    // presign endpoint would reject it.
    const res = validateMediaAssets([jpg], [], specValidationOptions(LISTING_MEDIA_SPEC_FALLBACK));
    expect(res.valid).toBe(false);
    expect(res.errors[0].field).toBe('mimeType');
  });

  it('enforces the spec size cap and count cap, not the hardcoded 10', () => {
    const spec: ListingMediaSpec = {
      ...LISTING_MEDIA_SPEC_FALLBACK,
      maxCount: 2,
      maxImageSizeBytes: 1024,
    };
    const opts = specValidationOptions(spec);
    const res = validateMediaAssets(
      [
        asset({ id: 'c', fileSize: 512 }),
        asset({ id: 'b', uri: 'file:///b.jpg', fileSize: 4096 }), // over the spec size cap — rejected, no slot consumed
        asset({ id: 'e', uri: 'file:///e.jpg', fileSize: 512 }),
        asset({ id: 'd', uri: 'file:///d.jpg', fileSize: 512 }), // third valid — over maxCount 2
      ],
      [],
      opts,
    );
    expect(res.assets.map((a) => a.id)).toEqual(['c', 'e']);
    expect(res.errors.some((e) => e.field === 'size' && e.assetId === 'b')).toBe(true);
    expect(res.errors.some((e) => e.field === 'count' && e.assetId === 'd')).toBe(true);
  });
});

const readSrc = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

describe('D14 wiring guards — the pickers and studio consume the contract', () => {
  it('sell picker validates and filters through the spec, not hardcoded caps', () => {
    const src = readSrc('../hooks/sell/useSellScreenActions.ts');
    expect(src).toContain('getListingMediaSpec');
    expect(src).toContain('specValidationOptions');
    expect(src).toContain('pickerMediaKindFilter');
    expect(src).toContain('mediaSpec.maxCount');
    // The old hardcoded ceiling must not reappear as the validation input.
    expect(src).not.toContain('maxTotalCount: 10');
  });

  it('edit-listing picker validates and filters through the spec', () => {
    const src = readSrc('../hooks/listing/useEditListingMedia.ts');
    expect(src).toContain('getListingMediaSpec');
    expect(src).toContain('specValidationOptions');
    expect(src).toContain('pickerMediaKindFilter');
    expect(src).not.toContain('maxTotalCount: MAX_MEDIA_COUNT');
  });

  it('crop info rides the result as a typed MediaEditResult — not a bare URI', () => {
    const studio = readSrc('../components/listing/ListingMediaStudio.tsx');
    expect(studio).toContain('MediaEditResult');
    // The completion result must carry the measured output dims the sheet
    // emits — dropping them was the old side-channel behaviour.
    expect(studio).toMatch(/onTransformItem\(cropTarget\.id,\s*\{\s*uri: result\.uri,\s*width: result\.width,\s*height: result\.height,\s*focalPoint: result\.focalPoint/);
    for (const hook of [
      '../hooks/sell/useSellScreenActions.ts',
      '../hooks/listing/useEditListingMedia.ts',
    ]) {
      const src = readSrc(hook);
      expect(src).toContain('editResult: edit');
      expect(src).toContain('edit: MediaEditResult');
    }
  });
});
