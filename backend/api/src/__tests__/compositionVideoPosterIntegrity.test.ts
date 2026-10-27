/**
 * compositionVideoPosterIntegrity — still-path rendering of secondary
 * video layers.
 *
 * A multi-media composition whose page carries an image primary plus a
 * secondary video layer must render a still: sharp cannot decode the
 * clip, so the renderer draws the poster frame the editor shows for that
 * layer (payload.thumbnailUri). Before the fallback, every visible
 * secondary video layer threw inside the still path and the publication
 * aborted. A video layer without a poster stays a legitimate refusal.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';

const fetchMedia = vi.hoisted(() => vi.fn());
vi.mock('../lib/safeRemoteMediaFetch.js', () => ({ fetchPinnedRemoteMedia: fetchMedia }));
vi.mock('../lib/s3.js', () => ({ createMultipartUpload: vi.fn(), uploadPartObject: vi.fn(),
  completeMultipartUpload: vi.fn(), abortMultipartUpload: vi.fn(), putBinaryObject: vi.fn() }));

import { renderComposition } from '../lib/media/compositionRenderer.js';

const photo = 'https://cdn.example.com/photo.png';
const clip = 'https://cdn.example.com/clip.mp4';
const poster = 'https://cdn.example.com/poster.png';
const options = { allowedSourceUrls: new Set([photo, clip, poster]) };

const imageLayer = () => ({ id: 'photo', type: 'media', hidden: false, opacity: 1,
  x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0, zIndex: 0,
  payload: { mediaUri: photo, mediaType: 'image', contentFit: 'cover' } });
const videoLayer = (withPoster = true) => ({ id: 'clip', type: 'media', hidden: false, opacity: 1,
  x: 0.5, y: 0.5, width: 0.5, height: 1, scale: 1, rotation: 0, zIndex: 1,
  payload: { mediaUri: clip, mediaType: 'video', contentFit: 'cover',
    ...(withPoster ? { thumbnailUri: poster } : {}) } });
const document = (withPoster = true) => ({ type: 'look',
  canvas: { aspectRatio: 1, background: { type: 'color', value: '#0000ff' } },
  pages: [{ id: 'page', layers: [imageLayer(), videoLayer(withPoster)] }] });

const fixtures = new Map<string, Buffer>();

describe('still render of a secondary video layer', () => {
  beforeEach(async () => {
    vi.clearAllMocks(); fixtures.clear();
    fixtures.set(photo, await sharp({ create: { width: 100, height: 100, channels: 4, background: '#ff0000' } }).png().toBuffer());
    fixtures.set(poster, await sharp({ create: { width: 100, height: 100, channels: 4, background: '#00ff00' } }).png().toBuffer());
    // The mp4 deliberately has no fixture — fetching it must fail.
    fetchMedia.mockImplementation(async ({ url }: { url: string }) => {
      const buffer = fixtures.get(url);
      return buffer ? { ok: true, buffer } : { ok: false, code: 'FETCH_FAILED', message: 'Missing fixture' };
    });
  });

  it('draws the poster frame instead of refusing the composition', async () => {
    const result = await renderComposition(document(), photo, options);
    expect(result).not.toBeNull();
    const fetched = fetchMedia.mock.calls.map(([request]) => (request as { url: string }).url);
    expect(fetched).toContain(poster);
    expect(fetched).not.toContain(clip);
    const { data, info } = await sharp(result!.buffer).raw().toBuffer({ resolveWithObject: true });
    const channel = (x: number, c: number) => data[(540 * info.width + x) * info.channels + c]!;
    // The poster covers the middle band the layer occupies; the photo shows beside it.
    expect(channel(540, 1)).toBeGreaterThan(240);
    expect(channel(540, 0)).toBeLessThan(15);
    expect(channel(100, 0)).toBeGreaterThan(240);
  });

  it('still refuses a video layer that carries no poster frame', async () => {
    expect(await renderComposition(document(false), photo, options)).toBeNull();
  });
});
