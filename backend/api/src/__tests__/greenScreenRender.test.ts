/**
 * Green-screen (chroma key) render contract — the backend consumes the
 * vendored chromaKey.ts maths for the image raster path and translates it
 * to FFmpeg chromakey/despill for video. These tests pin the payload
 * contract: classification forces a real render, the recipe parse
 * requires a backdrop + key colour, and the FFmpeg filter strings carry
 * the resolved parameters.
 */
import { describe, it, expect, vi } from 'vitest';

// compositionRenderer transitively imports lib/s3 via streamingUpload —
// mock it so the module loads in the test environment.
vi.mock('../lib/s3.js', () => ({
  s3PublicUrl: (key: string) => `https://cdn.example.com/${key}`,
  uploadToS3: vi.fn(),
  getS3ObjectBytes: vi.fn(),
  getS3ObjectStream: vi.fn(),
  presignS3Get: vi.fn(),
}));
vi.mock('../lib/media/streamingUpload.js', () => ({
  StreamingMultipartUpload: class {},
}));
vi.mock('../lib/media/ffmpeg.js', () => ({
  runFfmpeg: vi.fn(),
  runFfmpegStreaming: vi.fn(),
}));
vi.mock('../lib/media/ffprobe.js', () => ({
  probeMedia: vi.fn(),
}));

import {
  getVideoRenderPath,
  isCompositionNonTrivial,
} from '../lib/media/compositionRenderer.js';
import {
  ffmpegChromaKeyFilters,
  keyRgbaBuffer,
  resolveChromaKeyParams,
} from '../lib/media/chromaKey.js';

const GREEN = { keyColor: '#00ff00', tolerance: 0.4, feather: 2 };

function mediaDoc(payload: Record<string, unknown> = {}): unknown {
  return {
    type: 'look',
    canvas: { aspectRatio: 0.8, background: { type: 'color', value: '#1a1a1a' } },
    pages: [
      {
        id: 'page',
        layers: [
          {
            id: 'media_1',
            type: 'media',
            x: 0.5, y: 0.5, width: 1, height: 1,
            scale: 1, rotation: 0, zIndex: 0,
            hidden: false, opacity: 1,
            payload: { mediaType: 'image', mediaUri: 'https://cdn.example.com/m.png', ...payload },
          },
        ],
      },
    ],
  };
}

function videoDoc(payload: Record<string, unknown> = {}): unknown {
  const doc = mediaDoc(payload) as { pages: Array<{ layers: Array<{ payload: Record<string, unknown> }> }> };
  doc.pages[0]!.layers[0]!.payload.mediaType = 'video';
  doc.pages[0]!.layers[0]!.payload['videoDurationMs'] = 10000;
  return doc;
}

const RECIPE = {
  backgroundUri: 'https://cdn.example.com/bg.png',
  keyColor: '#00ff00',
  tolerance: 0.4,
  feather: 2,
  despill: 1,
};

describe('green-screen recipe — classification', () => {
  it('forces a real render for an image media layer', () => {
    expect(isCompositionNonTrivial(mediaDoc({ greenScreen: RECIPE }))).toBe(true);
    // A plain single full-bleed image without the recipe stays trivial.
    expect(isCompositionNonTrivial(mediaDoc())).toBe(false);
  });

  it('forces the transcode path for a video media layer', () => {
    expect(getVideoRenderPath(videoDoc({ greenScreen: RECIPE }))).toBe('transcode');
    expect(getVideoRenderPath(videoDoc())).toBe('trivial');
  });

  it('any greenScreen presence counts — a malformed recipe still renders', () => {
    // Presence without a usable recipe still forces the render path; the
    // renderer keys when it can and never silently serves the raw source.
    expect(isCompositionNonTrivial(mediaDoc({ greenScreen: {} }))).toBe(true);
    expect(getVideoRenderPath(videoDoc({ greenScreen: {} }))).toBe('transcode');
  });
});

describe('green-screen recipe — raster keying (image path maths)', () => {
  it('keys the key colour out of a raw RGBA raster', () => {
    const p = resolveChromaKeyParams(GREEN);
    const buf = Buffer.from([
      0, 255, 0, 255,     // pure green → transparent
      30, 160, 60, 255,   // green-ish → keyed or feathered
      217, 166, 140, 255, // skin-ish → survives
    ]);
    keyRgbaBuffer(buf, p);
    expect(buf[3]).toBe(0);
    expect(buf[7]).toBeLessThanOrEqual(64); // mostly keyed
    expect(buf[11]).toBe(255);
  });

  it('despills the surviving edge — dominant channel clamped', () => {
    const p = resolveChromaKeyParams({ ...GREEN, despill: 1 });
    const buf = Buffer.from([102, 179, 77, 255]); // spill-tinted survivor
    keyRgbaBuffer(buf, p);
    // g clamped back toward max(r, b) by the despill pass.
    expect(buf[1]!).toBeLessThanOrEqual(Math.max(102, 77));
    expect(buf[3]!).toBeGreaterThan(0);
  });

  it('despill 0 leaves colour untouched', () => {
    const p = resolveChromaKeyParams({ ...GREEN, despill: 0 });
    const buf = Buffer.from([102, 179, 77, 255]);
    keyRgbaBuffer(buf, p);
    expect(buf[1]).toBe(179);
  });
});

describe('green-screen recipe — FFmpeg video mapping', () => {
  it('emits chromakey + despill for a green key', () => {
    const filters = ffmpegChromaKeyFilters({ ...RECIPE });
    expect(filters[0]).toMatch(/^chromakey=0x00FF00:similarity=\d+\.\d+:blend=\d+\.\d+$/);
    expect(filters[1]).toBe('despill=type=green');
  });

  it('omits despill for keys FFmpeg cannot name', () => {
    expect(ffmpegChromaKeyFilters({ ...RECIPE, keyColor: '#ff0000' })).toHaveLength(1);
    expect(ffmpegChromaKeyFilters({ ...RECIPE, keyColor: '#000000' })).toHaveLength(1);
    expect(ffmpegChromaKeyFilters({ ...RECIPE, despill: 0 })).toHaveLength(1);
  });

  it('tolerance maps monotonically into similarity', () => {
    const sim = (t: number) =>
      Number(/similarity=(\d+\.\d+)/.exec(ffmpegChromaKeyFilters({ ...RECIPE, tolerance: t })[0]!)![1]);
    expect(sim(0.2)).toBeLessThan(sim(0.4));
    expect(sim(0.4)).toBeLessThan(sim(0.6));
  });
});
