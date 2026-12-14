import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Buffer } from 'node:buffer';
import sharp from 'sharp';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------
//
// `runFfmpeg` is mocked so tests never spawn the real ffmpeg binary. The mock
// captures the argument vector so assertions can verify the filter chain
// (setpts/atempo) and trim flags (-ss/-t) were emitted correctly.
//
// `probeMedia` is mocked to return controlled dimensions/audio/duration so
// the renderer does not need a real media file on disk.
//
// `node:fs/promises` is mocked so no real temp files are created: writeFile
// is a no-op, readFile returns a synthetic MP4 buffer, and rm is a no-op.
//
// `node:dns/promises` is mocked because source fetches now run through the
// pinned SSRF transport (fetchPinnedRemoteMedia), which resolves and
// blocklist-checks the hostname before connecting. The mock resolves every
// test host to a public, non-blocked IP.
//
// `globalThis.fetch` is spied per-test to supply the source video buffer.

const dnsMock = vi.hoisted(() => ({
  lookup: vi.fn(),
}));

vi.mock('node:dns/promises', () => ({
  lookup: dnsMock.lookup,
}));

const ffmpegMock = vi.hoisted(() => ({
  runFfmpeg: vi.fn(),
  runFfmpegStreaming: vi.fn(),
}));

const ffprobeMock = vi.hoisted(() => ({
  probeMedia: vi.fn(),
}));

const s3Mock = vi.hoisted(() => ({
  createMultipartUpload: vi.fn(),
  uploadPartObject: vi.fn(),
  completeMultipartUpload: vi.fn(),
  abortMultipartUpload: vi.fn(),
  putBinaryObject: vi.fn(),
}));

vi.mock('../lib/media/ffmpeg.js', () => ({
  runFfmpeg: ffmpegMock.runFfmpeg,
  runFfmpegStreaming: ffmpegMock.runFfmpegStreaming,
}));

// compositionRenderer transitively imports lib/s3 via streamingUpload —
// mock it so no AWS config/credentials are needed under test.
vi.mock('../lib/s3.js', () => s3Mock);

vi.mock('../lib/media/ffprobe.js', () => ({
  probeMedia: ffprobeMock.probeMedia,
}));

const fsMock = vi.hoisted(() => ({
  writeFile: vi.fn(),
  readFile: vi.fn(),
  rm: vi.fn(),
}));

vi.mock('node:fs/promises', () => ({
  writeFile: fsMock.writeFile,
  readFile: fsMock.readFile,
  rm: fsMock.rm,
}));

import { isCompositionNonTrivial, getVideoRenderPath, renderComposition, buildStickerLayerSvg, applyPixelEffects, buildVideoEffectFilters, parsePageTransition, buildXfadeChain } from '../lib/media/compositionRenderer.js';
import {
  compileEffectStack,
  NAMED_FILTER_RECIPES,
  applyColor,
  LUT_SIZE,
} from '../lib/media/colorPipeline.js';
import { fitStickerText, stickerTextWidth } from '../lib/media/stickerTextMetrics.js';
import { compositeStickerText, type StickerTextRun } from '../lib/media/stickerTextRaster.js';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------------------
// Pixel helpers
// ---------------------------------------------------------------------------
//
// sharp is deliberately NOT mocked. An overlay the video path burns in is
// rasterised for real and written through the mocked `writeFile`, so the
// buffers below are the pixels a real export would carry. Colour assertions
// here therefore check what the viewer sees, not what an ffmpeg argument says.

const writtenPngs = () => fsMock.writeFile.mock.calls
  .map(([, bytes]) => bytes)
  .filter((bytes): bytes is Buffer => Buffer.isBuffer(bytes) && bytes[0] === 0x89);

async function pixelCount(
  png: Buffer,
  match: (r: number, g: number, b: number, a: number) => boolean,
) {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  let count = 0;
  for (let i = 0; i + info.channels <= data.length; i += info.channels) {
    if (match(data[i]!, data[i + 1]!, data[i + 2]!, info.channels > 3 ? data[i + 3]! : 255)) count++;
  }
  return count;
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const FAKE_MP4 = Buffer.from([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70]);

/**
 * Build a minimal composition document whose single media layer is a video
 * with the supplied payload overrides (trim/speed/duration).
 */
function videoDoc(payload: Record<string, unknown> = {}): unknown {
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
            x: 0.5,
            y: 0.5,
            width: 1,
            height: 1,
            scale: 1,
            rotation: 0,
            zIndex: 0,
            hidden: false,
            opacity: 1,
            payload: { mediaType: 'video', ...payload },
          },
        ],
      },
    ],
  };
}

/**
 * Build a composition document whose single media layer is a video with the
 * supplied payload overrides, plus additional non-media overlay layers
 * (text/stickers) burned into the video render.
 */
function videoDocWithLayers(
  layers: Array<Record<string, unknown>>,
  mediaPayload: Record<string, unknown> = {},
): unknown {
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
            x: 0.5,
            y: 0.5,
            width: 1,
            height: 1,
            scale: 1,
            rotation: 0,
            zIndex: 0,
            hidden: false,
            opacity: 1,
            payload: { mediaType: 'video', ...mediaPayload },
          },
          ...layers,
        ],
      },
    ],
  };
}

function defaultProbeResult() {
  return {
    mediaKind: 'video' as const,
    width: 1920,
    height: 1080,
    durationMs: 10000,
    codec: 'h264',
    container: 'mp4',
    frameRate: 30,
    bitRate: 2000000,
    audioCodec: 'aac' as string | null,
    audioChannels: 2,
    audioSampleRate: 48000,
    hdrMetadata: null,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('isCompositionNonTrivial — video trim/speed', () => {
  it('returns true for a video with trimStartMs > 0', () => {
    expect(isCompositionNonTrivial(videoDoc({ trimStartMs: 1000, videoDurationMs: 10000 }))).toBe(true);
  });

  it('returns true for a video with trimEndMs < duration', () => {
    expect(isCompositionNonTrivial(videoDoc({ trimEndMs: 5000, videoDurationMs: 10000 }))).toBe(true);
  });

  it('returns true for a video with speed != 1.0', () => {
    expect(isCompositionNonTrivial(videoDoc({ speed: 2, videoDurationMs: 10000 }))).toBe(true);
  });

  it('returns false for a plain video with no edits', () => {
    expect(isCompositionNonTrivial(videoDoc({ videoDurationMs: 10000 }))).toBe(false);
  });

  it('returns false for a video whose trimEndMs equals the duration (no trim)', () => {
    expect(isCompositionNonTrivial(videoDoc({ trimEndMs: 10000, videoDurationMs: 10000 }))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// getVideoRenderPath — cheapest-path classification
// ---------------------------------------------------------------------------

describe('getVideoRenderPath', () => {
  it('classifies a plain video with no edits as trivial', () => {
    expect(getVideoRenderPath(videoDoc({ videoDurationMs: 10000 }))).toBe('trivial');
  });

  it('classifies a video with trimStartMs only as remux', () => {
    expect(getVideoRenderPath(videoDoc({ trimStartMs: 1000, videoDurationMs: 10000 }))).toBe('remux');
  });

  it('classifies a video with trimEndMs < duration as remux', () => {
    expect(getVideoRenderPath(videoDoc({ trimEndMs: 5000, videoDurationMs: 10000 }))).toBe('remux');
  });

  it('classifies a video with both trim ends as remux', () => {
    expect(getVideoRenderPath(videoDoc({ trimStartMs: 1000, trimEndMs: 5000, videoDurationMs: 10000 }))).toBe('remux');
  });

  it('classifies a muted video (volume 0) with no other edits as remux', () => {
    expect(getVideoRenderPath(videoDoc({ volume: 0, videoDurationMs: 10000 }))).toBe('remux');
  });

  it('classifies a trimmed + muted video as remux', () => {
    expect(getVideoRenderPath(videoDoc({ trimStartMs: 1000, trimEndMs: 5000, volume: 0, videoDurationMs: 10000 }))).toBe('remux');
  });

  it('classifies a video with speed != 1 as transcode', () => {
    expect(getVideoRenderPath(videoDoc({ speed: 2, videoDurationMs: 10000 }))).toBe('transcode');
  });

  it('classifies a video with reversed=true as transcode', () => {
    expect(getVideoRenderPath(videoDoc({ reversed: true, videoDurationMs: 10000 }))).toBe('transcode');
  });

  it('classifies a video with a freeze frame as transcode', () => {
    expect(getVideoRenderPath(videoDoc({ freezeFrameMs: 1000, freezeDurationMs: 500, videoDurationMs: 10000 }))).toBe('transcode');
  });

  it('classifies a video with a variable speed curve as transcode', () => {
    expect(getVideoRenderPath(videoDoc({
      speedCurve: { points: [{ id: 'p1', position: 0, speed: 1 }, { id: 'p2', position: 1, speed: 2 }], easing: 'linear' },
      videoDurationMs: 10000,
    }))).toBe('transcode');
  });

  it('classifies a video with audio fades as transcode', () => {
    expect(getVideoRenderPath(videoDoc({ fadeInMs: 500, videoDurationMs: 10000 }))).toBe('transcode');
  });

  it('classifies a video with partial volume (0 < v < 1) as transcode', () => {
    expect(getVideoRenderPath(videoDoc({ volume: 0.5, videoDurationMs: 10000 }))).toBe('transcode');
  });

  it('classifies a video with a text overlay as transcode', () => {
    const doc = videoDocWithLayers(
      [{
        id: 'text_1', type: 'text', x: 0.5, y: 0.2, width: 0.8, height: 0.12,
        scale: 1, rotation: 0, zIndex: 1, hidden: false, opacity: 1,
        payload: { text: 'Hello', textColor: '#ffffff', fontSize: 48 },
      }],
      { videoDurationMs: 10000 },
    );
    expect(getVideoRenderPath(doc)).toBe('transcode');
  });

  it('classifies a video with a sticker overlay as transcode', () => {
    const doc = videoDocWithLayers(
      [{
        id: 'sticker_1', type: 'mention', x: 0.5, y: 0.85, width: 0.3, height: 0.08,
        scale: 1, rotation: 0, zIndex: 1, hidden: false, opacity: 1,
        payload: { username: 'creator' },
      }],
      { videoDurationMs: 10000 },
    );
    expect(getVideoRenderPath(doc)).toBe('transcode');
  });

  it('classifies a video with a motion effect as transcode', () => {
    expect(getVideoRenderPath(videoDoc({
      motionEffect: { id: 'handheld', intensity: 1 },
      videoDurationMs: 10000,
    }))).toBe('transcode');
  });

  it('classifies a video with an unknown motion id as not-motion (passthrough survives)', () => {
    // Forward-compat: an id this build does not know normalizes away —
    // the video can still take the trivial path (no visible edit authored).
    expect(getVideoRenderPath(videoDoc({
      motionEffect: { id: 'vortex-2099', intensity: 1 },
      videoDurationMs: 10000,
    }))).toBe('trivial');
  });

  it('marks a motion-effected video non-trivial', () => {
    expect(isCompositionNonTrivial(videoDoc({
      motionEffect: { id: 'ken-burns', intensity: 0.8 },
      videoDurationMs: 10000,
    }))).toBe(true);
  });

  it('classifies a video with a grid collage as transcode', () => {
    expect(getVideoRenderPath(videoDoc({
      gridLayout: { size: 3, introMs: 0 },
      videoDurationMs: 10000,
    }))).toBe('transcode');
  });

  it('classifies a video with a malformed grid as not-a-grid (forward-compat)', () => {
    expect(getVideoRenderPath(videoDoc({
      gridLayout: { size: 'nine' },
      videoDurationMs: 10000,
    }))).toBe('trivial');
  });

  it('marks a grid-collage video non-trivial', () => {
    expect(isCompositionNonTrivial(videoDoc({
      gridLayout: { size: 2, introMs: 1000 },
      videoDurationMs: 10000,
    }))).toBe(true);
  });

  it('classifies a video with filter effects as transcode', () => {
    expect(getVideoRenderPath(videoDoc({
      effects: [{ type: 'filter', id: 'warm', amount: 0.5 }],
      videoDurationMs: 10000,
    }))).toBe('transcode');
  });

  it('classifies a multi-clip composition as transcode', () => {
    const doc = videoDocWithLayers(
      [{
        id: 'media_2', type: 'media', x: 0.5, y: 0.5, width: 1, height: 1,
        scale: 1, rotation: 0, zIndex: 1, hidden: false, opacity: 1,
        payload: { mediaType: 'video', mediaUri: 'https://cdn.example.com/clip2.mp4' },
      }],
      { videoDurationMs: 10000 },
    );
    expect(getVideoRenderPath(doc)).toBe('transcode');
  });

  it('fails safe to transcode for a malformed document', () => {
    expect(getVideoRenderPath(null)).toBe('transcode');
    expect(getVideoRenderPath({})).toBe('transcode');
    expect(getVideoRenderPath({ type: 'look' })).toBe('transcode');
  });

  it('classifies a plain image composition as transcode (not a video)', () => {
    const doc = {
      type: 'look',
      canvas: { aspectRatio: 0.8, background: { type: 'color', value: '#1a1a1a' } },
      pages: [{
        id: 'page',
        layers: [{
          id: 'media_1', type: 'media', x: 0.5, y: 0.5, width: 1, height: 1,
          scale: 1, rotation: 0, zIndex: 0, hidden: false, opacity: 1,
          payload: { mediaType: 'image' },
        }],
      }],
    };
    expect(getVideoRenderPath(doc)).toBe('transcode');
  });
});

describe('renderComposition — video path', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // Pinned transport: every test hostname resolves to a public IP so the
    // blocklist check passes and the fetch spy supplies the body.
    dnsMock.lookup.mockReset();
    dnsMock.lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    fetchSpy = vi.spyOn(globalThis, 'fetch');
    ffmpegMock.runFfmpeg.mockReset();
    ffprobeMock.probeMedia.mockReset();
    fsMock.writeFile.mockReset();
    fsMock.readFile.mockReset();
    fsMock.rm.mockReset();

    // Defaults: ffmpeg resolves, probe returns a 1080p clip with audio,
    // fs writes are no-ops, readFile returns a synthetic MP4 buffer, rm is
    // a no-op (temp cleanup is exercised but does not touch disk).
    ffmpegMock.runFfmpeg.mockResolvedValue(undefined);
    ffprobeMock.probeMedia.mockResolvedValue(defaultProbeResult());
    fsMock.writeFile.mockResolvedValue(undefined);
    fsMock.readFile.mockResolvedValue(FAKE_MP4);
    fsMock.rm.mockResolvedValue(undefined);
    fetchSpy.mockResolvedValue(new Response(FAKE_MP4, { status: 200 }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders a video composition and returns an MP4 buffer', async () => {
    const result = await renderComposition(
      videoDoc({ trimStartMs: 1000, trimEndMs: 5000, speed: 2, videoDurationMs: 10000 }),
      'https://cdn.example.com/clip.mp4',
    );

    expect(result).not.toBeNull();
    expect(result!.contentType).toBe('video/mp4');
    expect(result!.buffer).toStrictEqual(FAKE_MP4);
    expect(result!.width).toBe(1920);
    expect(result!.height).toBe(1080);
  });

  it('invokes runFfmpeg with trim and speed filters', async () => {
    await renderComposition(
      videoDoc({ trimStartMs: 1000, trimEndMs: 5000, speed: 2, videoDurationMs: 10000 }),
      'https://cdn.example.com/clip.mp4',
    );

    expect(ffmpegMock.runFfmpeg).toHaveBeenCalledTimes(1);
    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    expect(args).toContain('-y');
    // Input seek trim.
    expect(args).toContain('-ss');
    expect(args[args.indexOf('-ss') + 1]).toBe('1.000');
    expect(args).toContain('-t');
    // Speed video filter.
    expect(args).toContain('-vf');
    expect(args[args.indexOf('-vf') + 1]).toBe('setpts=PTS/2');
    // Audio tempo filter (atempo) for the 2x speed.
    expect(args).toContain('-af');
    expect(args[args.indexOf('-af') + 1]).toContain('atempo=2');
    // H.264 + AAC encoding for web playback.
    expect(args).toContain('libx264');
    expect(args).toContain('aac');
    expect(args).toContain('+faststart');
  });

  it('chains atempo factors for speeds outside the 0.5–2.0 range', async () => {
    await renderComposition(
      videoDoc({ speed: 4, videoDurationMs: 10000 }),
      'https://cdn.example.com/clip.mp4',
    );

    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    const af = args[args.indexOf('-af') + 1];
    // 4x → atempo=2,atempo=2 (two chained factors).
    expect(af).toBe('atempo=2.000000,atempo=2.000000');
  });

  it('skips the audio filter when the source has no audio stream', async () => {
    ffprobeMock.probeMedia.mockResolvedValue({ ...defaultProbeResult(), audioCodec: null });

    await renderComposition(
      videoDoc({ speed: 2, videoDurationMs: 10000 }),
      'https://cdn.example.com/clip.mp4',
    );

    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    expect(args).toContain('-vf');
    expect(args).not.toContain('-af');
    expect(args).toContain('-an');
  });

  it('returns null when ffmpeg fails (falls back to source)', async () => {
    ffmpegMock.runFfmpeg.mockRejectedValue(new Error('transcode failed'));

    const result = await renderComposition(
      videoDoc({ speed: 2, videoDurationMs: 10000 }),
      'https://cdn.example.com/clip.mp4',
    );

    expect(result).toBeNull();
  });

  it('returns null when the source fetch fails', async () => {
    fetchSpy.mockResolvedValue(new Response(null, { status: 404 }));

    const result = await renderComposition(
      videoDoc({ speed: 2, videoDurationMs: 10000 }),
      'https://cdn.example.com/missing.mp4',
    );

    expect(result).toBeNull();
    expect(ffmpegMock.runFfmpeg).not.toHaveBeenCalled();
  });

  it('cleans up temp files even on failure', async () => {
    ffmpegMock.runFfmpeg.mockRejectedValue(new Error('transcode failed'));

    await renderComposition(
      videoDoc({ speed: 2, videoDurationMs: 10000 }),
      'https://cdn.example.com/clip.mp4',
    );

    // rm is called for both the input and output temp files.
    expect(fsMock.rm).toHaveBeenCalledTimes(2);
  });

  it('emits per-frame staircase expressions for a motion-effected video', async () => {
    const result = await renderComposition(
      videoDoc({
        motionEffect: { id: 'handheld', intensity: 1 },
        videoDurationMs: 10000,
      }),
      'https://cdn.example.com/clip.mp4',
    );
    expect(result).not.toBeNull();
    expect(ffmpegMock.runFfmpeg).toHaveBeenCalledTimes(1);
    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    expect(args).toContain('-filter_complex');
    const fc = args[args.indexOf('-filter_complex') + 1] as string;
    // The motion overlay folds into the animated media path: per-frame
    // scale (eval=frame) and frame-indexed staircase expressions sampled
    // from the shared evaluator — not a static transform. The emitter walks
    // a frame clock (t*fps+ε), not a seconds-based between() (see
    // keyframeEvaluator.samplesToStaircaseExpr).
    expect(fc).toContain('eval=frame');
    expect(fc).toContain('lt(t*');
    expect(fc).toContain('overlay=');
  });

  it('tiles a grid-collage video through split→scale→xstack (+ intro crop)', async () => {
    const result = await renderComposition(
      videoDoc({
        gridLayout: { size: 3, introMs: 2000 },
        videoDurationMs: 10000,
      }),
      'https://cdn.example.com/clip.mp4',
    );
    expect(result).not.toBeNull();
    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    expect(args).toContain('-filter_complex');
    const fc = args[args.indexOf('-filter_complex') + 1] as string;
    // Nine branches scaled to the cell size and re-stacked — every cell
    // carries the whole frame (fract(uv·3) semantics).
    expect(fc).toContain('split=9');
    expect(fc).toContain('xstack=inputs=9');
    expect(fc).toContain('0_0|w0_0|2w0_0');
    // The authored intro emits the animated centre-crop zoom stage.
    expect(fc).toContain('crop=w=');
    expect(fc).toContain('min(1,t/2.0000)');
  });

  it('omits the intro crop for a static grid collage', async () => {
    await renderComposition(
      videoDoc({
        gridLayout: { size: 2, introMs: 0 },
        videoDurationMs: 10000,
      }),
      'https://cdn.example.com/clip.mp4',
    );
    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    const fc = args[args.indexOf('-filter_complex') + 1] as string;
    expect(fc).toContain('split=4');
    expect(fc).toContain('xstack=inputs=4');
    expect(fc).not.toContain('crop=w=');
  });

  it('renders grid-zoom as a full-res tiled raster + reversed crop zoom + concat handoff', async () => {
    const result = await renderComposition(
      videoDoc({
        motionEffect: { id: 'grid-zoom', intensity: 1 },
        videoDurationMs: 10000,
      }),
      'https://cdn.example.com/clip.mp4',
    );
    expect(result).not.toBeNull();
    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    const fc = args[args.indexOf('-filter_complex') + 1] as string;
    // Nine full-resolution branches re-stacked into the 3× raster — the
    // centre-cell crop never upscales a shrunken cell.
    expect(fc).toContain('split=9');
    expect(fc).toContain('xstack=inputs=9');
    expect(fc).toContain('0_0|w0_0|2w0_0');
    // The reversed container zoom (grid → centre cell) with the
    // fixedIntro's exponentialInOut curve over 750 ms.
    expect(fc).toContain('crop=w=');
    expect(fc).toContain('min(1,t/0.7500)');
    expect(fc).toContain('3/(3-2*if(lt(');
    // Intro-only window: frame-indexed trim split + concat handoff to
    // the plain stream after the fixedIntro.
    expect(fc).toContain('trim=end_frame=');
    expect(fc).toContain('trim=start_frame=');
    expect(fc).toContain('concat=n=2:v=1:a=0');
  });

  it('an authored gridLayout wins over the grid-zoom motion preset', async () => {
    await renderComposition(
      videoDoc({
        motionEffect: { id: 'grid-zoom', intensity: 1 },
        gridLayout: { size: 2, introMs: 0 },
        videoDurationMs: 10000,
      }),
      'https://cdn.example.com/clip.mp4',
    );
    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    const fc = args[args.indexOf('-filter_complex') + 1] as string;
    expect(fc).toContain('xstack=inputs=4');
    expect(fc).not.toContain('xstack=inputs=9');
  });

  it('burns a legacy text layer in as a raster of the published face, not a host font', async () => {
    const doc = videoDocWithLayers(
      [
        {
          id: 'text_1',
          type: 'text',
          x: 0.5,
          y: 0.2,
          width: 0.8,
          height: 0.12,
          scale: 1,
          rotation: 0,
          zIndex: 1,
          hidden: false,
          opacity: 1,
          // No fontReferenceWidth and no style id: the pre-authoring shape
          // this renderer used to hand to FFmpeg drawtext with a host font.
          payload: { text: 'Hello world', textColor: '#00ff00', fontSize: 48, alignment: 'center' },
        },
      ],
      { speed: 2, videoDurationMs: 10000 },
    );

    expect(await renderComposition(doc, 'https://cdn.example.com/clip.mp4')).not.toBeNull();
    expect(ffmpegMock.runFfmpeg).toHaveBeenCalledTimes(1);
    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    const allArgs = args.join(' ');
    expect(args).toContain('-filter_complex');
    const fc = args[args.indexOf('-filter_complex') + 1] as string;
    // Speed still leads the video stage; the text rides in as an overlay
    // input like every other authored layer. No drawtext, and the colour is
    // no longer expressible as a filter argument.
    expect(fc).toContain('[0:v]setpts=PTS/2');
    expect(fc).toContain('[v0][1:v]overlay=0:0');
    expect(allArgs).not.toContain('drawtext');
    expect(allArgs).not.toContain('fontcolor');

    const green = await pixelCount(writtenPngs()[0]!, (r, g, b, a) => a > 200 && g > 200 && r < 40 && b < 40);
    expect(green).toBeGreaterThan(500);
  });

  it.each(['#ffffff:fontsize=200', '#ffffff,negate', 'url(#paint)'])('refuses legacy text color %s before encoding', async textColor => {
    const doc = videoDocWithLayers([{ id: 'caption', type: 'text',
      x: 0.5, y: 0.5, width: 0.8, height: 0.12, scale: 1, rotation: 0,
      zIndex: 1, hidden: false, opacity: 1,
      payload: { text: 'Caption', textColor, fontSize: 48 },
    }], { videoDurationMs: 10000 });
    expect(await renderComposition(doc, 'https://cdn.example.com/clip.mp4')).toBeNull();
    expect(ffmpegMock.runFfmpeg).not.toHaveBeenCalled();
  });

  it.each(['#0f0', '#0f08', '#00ff0080', '#00ff00'])(
    'burns the authored %s colour into the video as pixels of the raster', async (textColor) => {
      const doc = videoDocWithLayers([{ id: 'caption', type: 'text',
        x: 0.5, y: 0.5, width: 0.8, height: 0.12, scale: 1, rotation: 0,
        zIndex: 1, hidden: false, opacity: 1,
        payload: { text: 'Caption', textColor },
      }], { videoDurationMs: 10000 });
      expect(await renderComposition(doc, 'https://cdn.example.com/clip.mp4')).not.toBeNull();
      const allArgs = (ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[]).join(' ');
      // The colour grammar (#rgb / #rgba / #rrggbb / #rrggbbaa) is resolved
      // by the text renderer now, so it cannot appear in an ffmpeg argument.
      expect(allArgs).not.toContain('drawtext');
      expect(allArgs).not.toContain('fontcolor');
      const green = await pixelCount(writtenPngs()[0]!, (r, g, b, a) => a > 40 && g > 200 && r < 40 && b < 40);
      expect(green).toBeGreaterThan(500);
    },
  );

  it('burns sticker overlays into the video via the overlay filter', async () => {
    const doc = videoDocWithLayers(
      [
        {
          id: 'sticker_1',
          type: 'mention',
          x: 0.5,
          y: 0.85,
          width: 0.3,
          height: 0.08,
          scale: 1,
          rotation: 0,
          zIndex: 1,
          hidden: false,
          opacity: 1,
          payload: { username: 'creator' },
        },
      ],
      { speed: 2, videoDurationMs: 10000 },
    );

    await renderComposition(doc, 'https://cdn.example.com/clip.mp4');

    expect(ffmpegMock.runFfmpeg).toHaveBeenCalledTimes(1);
    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    // Sticker overlays need a second input, so the graph uses -filter_complex.
    expect(args).toContain('-filter_complex');
    const fc = args[args.indexOf('-filter_complex') + 1] as string;
    expect(fc).toContain('overlay=0:0');
    // The composited sticker PNG is supplied as a second input.
    const inputCount = args.filter((a) => a === '-i').length;
    expect(inputCount).toBe(2);
  });

  it('refuses a partial video when the overlay burn-in fails', async () => {
    const doc = videoDocWithLayers(
      [
        {
          id: 'text_1',
          type: 'text',
          x: 0.5,
          y: 0.2,
          width: 0.8,
          height: 0.12,
          scale: 1,
          rotation: 0,
          zIndex: 1,
          hidden: false,
          opacity: 1,
          payload: { text: 'Overlay', textColor: '#ffffff', fontSize: 48 },
        },
      ],
      { speed: 2, videoDurationMs: 10000 },
    );

    // Rendering fails; a media-only retry would incorrectly discard authored text.
    ffmpegMock.runFfmpeg.mockRejectedValueOnce(new Error('drawtext font not found'));

    const result = await renderComposition(doc, 'https://cdn.example.com/clip.mp4');

    expect(result).toBeNull();
    expect(ffmpegMock.runFfmpeg).toHaveBeenCalledTimes(1);
    expect(fsMock.readFile).not.toHaveBeenCalled();
  });

  it.each([false, true])('refuses a required drawing overlay with no renderable document (animated=%s)', async animated => {
    const doc = videoDocWithLayers([{ id: 'draw', type: 'draw', x: 0.5, y: 0.5, width: 1, height: 1,
      scale: 1, rotation: 0, zIndex: 1, hidden: false, opacity: 1, payload: {},
      keyframes: animated ? [{ property: 'scale', timeMs: 0, value: 1 }, { property: 'scale', timeMs: 1000, value: 2 }] : [],
    }], { videoDurationMs: 10000 });
    expect(await renderComposition(doc, 'https://cdn.example.com/clip.mp4')).toBeNull();
    expect(ffmpegMock.runFfmpeg).not.toHaveBeenCalled();
    expect(fsMock.readFile).not.toHaveBeenCalled();
    expect(fsMock.rm).toHaveBeenCalledTimes(2);
  });

  it.each([false, true])('uses the drawing rasterizer for required video ink (animated=%s)', async animated => {
    const doc = videoDocWithLayers([{ id: 'draw', type: 'draw', x: 0.5, y: 0.5, width: 0.3, height: 0.3,
      scale: 1, rotation: 0, zIndex: 1, hidden: false, opacity: 1,
      payload: { strokes: [{ tool: 'pen', color: '#ffffff', width: 4, sourceWidth: 320,
        points: [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }] }] },
      keyframes: animated ? [{ property: 'scale', timeMs: 0, value: 1 }, { property: 'scale', timeMs: 1000, value: 2 }] : [],
    }], { videoDurationMs: 10000 });
    expect(await renderComposition(doc, 'https://cdn.example.com/clip.mp4')).not.toBeNull();
    expect(ffmpegMock.runFfmpeg).toHaveBeenCalledOnce();
    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    expect(args).toContain('-filter_complex'); expect(args.join(' ')).toContain('overlay=');
    const pngWrites = fsMock.writeFile.mock.calls.filter(([, bytes]) => Buffer.isBuffer(bytes) && bytes[0] === 0x89);
    expect(pngWrites).toHaveLength(1);
  });

  it('rejects a failed sticker group and cleans an earlier prepared overlay instead of dropping it', async () => {
    const base = { x: 0.5, y: 0.5, width: 0.4, height: 0.1, scale: 1, rotation: 0, hidden: false, opacity: 1 };
    const doc = videoDocWithLayers([
      { ...base, id: 'valid', type: 'mention', zIndex: 1, payload: { username: 'creator' }, timeRange: { startMs: 0, endMs: 10000 } },
      { ...base, id: 'invalid', type: 'decorative', zIndex: 2, payload: { shape: 'circle', color: '"' },
        timeRange: { startMs: 1000, endMs: 2000 } },
    ], { videoDurationMs: 10000 });
    expect(await renderComposition(doc, 'https://cdn.example.com/clip.mp4')).toBeNull();
    expect(ffmpegMock.runFfmpeg).not.toHaveBeenCalled(); expect(fsMock.readFile).not.toHaveBeenCalled();
    const overlayPaths = fsMock.writeFile.mock.calls.map(([file]) => file).filter(file => String(file).includes('comp-overlay-'));
    expect(overlayPaths).toHaveLength(1);
    expect(fsMock.rm).toHaveBeenCalledWith(overlayPaths[0], { force: true });
  });

  it('rejects authored overlays when source dimensions could not be measured', async () => {
    ffprobeMock.probeMedia.mockRejectedValue(new Error('Probe unavailable'));
    const doc = videoDocWithLayers([{ id: 'text', type: 'text', x: 0.5, y: 0.5, width: 1, height: 0.1,
      scale: 1, rotation: 0, zIndex: 1, hidden: false, opacity: 1, payload: { text: 'Keep this text' } }]);
    expect(await renderComposition(doc, 'https://cdn.example.com/clip.mp4')).toBeNull();
    expect(ffmpegMock.runFfmpeg).not.toHaveBeenCalled();
  });

  it.each([{ hidden: true }, { opacity: 0 }, { payload: { opacity: 0 } }])(
    'keeps intentionally invisible overlays out of required rendering %j', async state => {
      const doc = videoDocWithLayers([{ id: 'draw', type: 'draw', x: 0.5, y: 0.5, width: 1, height: 1,
        scale: 1, rotation: 0, zIndex: 1, hidden: false, opacity: 1, payload: {}, ...state }],
      { speed: 2, videoDurationMs: 10000 });
      expect(await renderComposition(doc, 'https://cdn.example.com/clip.mp4')).not.toBeNull();
      expect(ffmpegMock.runFfmpeg).toHaveBeenCalledOnce();
    },
  );

  it('rasterizes authored text with the bundled face instead of a generic drawtext font', async () => {
    const doc = videoDocWithLayers([{ id: 'authored', type: 'text', x: 0.5, y: 0.2, width: 0.8, height: 0.2,
      scale: 1, rotation: 0, zIndex: 1, hidden: false, opacity: 1,
      payload: { text: 'Your words', textStyle: 'clean', fontReferenceWidth: 360, fontFamilyId: 'Inter_400Regular',
        fontSize: 20, lineHeight: 1.3, letterSpacing: 0, textColor: '#ffffff' } }], { videoDurationMs: 10000 });
    expect(await renderComposition(doc, 'https://cdn.example.com/clip.mp4')).not.toBeNull();
    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    expect(args).toContain('-filter_complex');
    expect(args[args.indexOf('-filter_complex') + 1]).toContain('overlay=');
    expect(args.join(' ')).not.toContain('drawtext');
    // An unkeyframed layer needs no per-frame input: one full-frame raster
    // per authored time window is enough, so no -loop input is added.
    expect(args).not.toContain('-loop');
    const rasters = writtenPngs();
    expect(rasters.length).toBeGreaterThan(0);
    const white = await pixelCount(rasters[0]!, (r, g, b, a) => a > 200 && r > 240 && g > 240 && b > 240);
    expect(white).toBeGreaterThan(500);
  });

  it('burns a treated text layer into the video as silhouette copies under the fill', async () => {
    // `textTreatment` is a silhouette stack, not a new layer kind — the
    // video overlay path rasterises it through the same
    // `renderAuthoredText` the still path uses, so the copies land in the
    // burned-in PNG beneath the fill rather than refusing or dropping.
    const doc = videoDocWithLayers([
      {
        id: 'text_1', type: 'text',
        x: 0.5, y: 0.5, width: 0.8, height: 0.15,
        scale: 1, rotation: 0, zIndex: 1, hidden: false, opacity: 1,
        payload: { text: 'Treated', textColor: '#ffffff', fontSize: 48, textTreatment: 'extrude' },
      },
    ], { videoDurationMs: 10000 });

    // Classification: a treated text layer is a normal authored overlay —
    // burn-in required, never the trivial/remux path.
    expect(getVideoRenderPath(doc)).toBe('transcode');
    expect(isCompositionNonTrivial(doc)).toBe(true);

    expect(await renderComposition(doc, 'https://cdn.example.com/clip.mp4')).not.toBeNull();
    expect(ffmpegMock.runFfmpeg).toHaveBeenCalledTimes(1);
    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    expect(args.join(' ')).not.toContain('drawtext');
    const fc = args[args.indexOf('-filter_complex') + 1] as string;
    expect(fc).toContain('overlay=0:0');

    const raster = writtenPngs()[0]!;
    // The fill paints white; the extrude gradient shades its deepest
    // copies toward 0.3·fill, so dark silhouette ink must exist beside it.
    const white = await pixelCount(raster, (r, g, b, a) => a > 200 && r > 240 && g > 240 && b > 240);
    const dark = await pixelCount(raster, (r, g, b, a) => a > 200 && r < 120 && g < 120 && b < 120);
    expect(white).toBeGreaterThan(500);
    expect(dark).toBeGreaterThan(50);
  });

  it('renders an animated text overlay at its rest state on the video path', async () => {
    // `textAnimation` is a playback-time effect: the exported video draws
    // the rest state — the same contract the still export and the
    // on-device overlay already follow.
    const doc = videoDocWithLayers([
      {
        id: 'text_1', type: 'text',
        x: 0.5, y: 0.5, width: 0.8, height: 0.15,
        scale: 1, rotation: 0, zIndex: 1, hidden: false, opacity: 1,
        payload: { text: 'Moving', textColor: '#ff0000', fontSize: 48, textAnimation: 'wave' },
      },
    ], { videoDurationMs: 10000 });

    expect(getVideoRenderPath(doc)).toBe('transcode');
    expect(await renderComposition(doc, 'https://cdn.example.com/clip.mp4')).not.toBeNull();
    const fc = (ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[]);
    expect(fc.join(' ')).toContain('overlay=0:0');
    const red = await pixelCount(writtenPngs()[0]!, (r, g, b, a) => a > 200 && r > 200 && g < 60 && b < 60);
    expect(red).toBeGreaterThan(500);
  });

  it('remuxes a trim-only video with -c copy (no re-encode)', async () => {
    await renderComposition(
      videoDoc({ trimStartMs: 1000, trimEndMs: 5000, videoDurationMs: 10000 }),
      'https://cdn.example.com/clip.mp4',
    );

    expect(ffmpegMock.runFfmpeg).toHaveBeenCalledTimes(1);
    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    // Stream copy: no re-encode.
    expect(args).toContain('-c');
    expect(args[args.indexOf('-c') + 1]).toBe('copy');
    // Input-seek trim is still applied.
    expect(args).toContain('-ss');
    expect(args[args.indexOf('-ss') + 1]).toBe('1.000');
    expect(args).toContain('-t');
    // No video filter chain / speed filter on the remux path.
    expect(args).not.toContain('-vf');
    expect(args).not.toContain('-af');
    expect(args.some((a) => a.includes('setpts'))).toBe(false);
    expect(args.some((a) => a.includes('atempo'))).toBe(false);
    expect(args.some((a) => a.includes('drawtext'))).toBe(false);
    expect(args.some((a) => a.includes('overlay'))).toBe(false);
    // No re-encode codecs.
    expect(args).not.toContain('libx264');
    expect(args).not.toContain('aac');
  });

  it('remuxes a muted video (volume 0) with -an', async () => {
    await renderComposition(
      videoDoc({ volume: 0, videoDurationMs: 10000 }),
      'https://cdn.example.com/clip.mp4',
    );

    expect(ffmpegMock.runFfmpeg).toHaveBeenCalledTimes(1);
    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    expect(args[args.indexOf('-c') + 1]).toBe('copy');
    // Mute drops the audio stream.
    expect(args).toContain('-an');
    // No re-encode.
    expect(args).not.toContain('-vf');
    expect(args).not.toContain('libx264');
  });

  it('remuxes a trimmed + muted video with -ss/-t and -an', async () => {
    await renderComposition(
      videoDoc({ trimStartMs: 2000, trimEndMs: 8000, volume: 0, videoDurationMs: 10000 }),
      'https://cdn.example.com/clip.mp4',
    );

    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    expect(args[args.indexOf('-c') + 1]).toBe('copy');
    expect(args[args.indexOf('-ss') + 1]).toBe('2.000');
    expect(args).toContain('-an');
    expect(args).not.toContain('-vf');
  });

  it('still transcodes (re-encodes) when speed is set', async () => {
    await renderComposition(
      videoDoc({ trimStartMs: 1000, trimEndMs: 5000, speed: 2, videoDurationMs: 10000 }),
      'https://cdn.example.com/clip.mp4',
    );

    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    // Speed requires a re-encode: -c copy must NOT be the codec.
    expect(args[args.indexOf('-c:v') + 1]).toBe('libx264');
    expect(args).toContain('-vf');
    expect(args.some((a) => a.includes('setpts'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Wave 12 — authored edit parity (volume, fades, freeze, reverse, curves)
// ---------------------------------------------------------------------------

describe('renderComposition — audio edits', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // Pinned transport: every test hostname resolves to a public IP so the
    // blocklist check passes and the fetch spy supplies the body.
    dnsMock.lookup.mockReset();
    dnsMock.lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    fetchSpy = vi.spyOn(globalThis, 'fetch');
    ffmpegMock.runFfmpeg.mockReset();
    ffprobeMock.probeMedia.mockReset();
    fsMock.writeFile.mockReset();
    fsMock.readFile.mockReset();
    fsMock.rm.mockReset();

    ffmpegMock.runFfmpeg.mockResolvedValue(undefined);
    ffprobeMock.probeMedia.mockResolvedValue(defaultProbeResult());
    fsMock.writeFile.mockResolvedValue(undefined);
    fsMock.readFile.mockResolvedValue(FAKE_MP4);
    fsMock.rm.mockResolvedValue(undefined);
    fetchSpy.mockResolvedValue(new Response(FAKE_MP4, { status: 200 }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('applies a volume filter for partial volume (0 < v < 1)', async () => {
    await renderComposition(
      videoDoc({ volume: 0.5, videoDurationMs: 10000 }),
      'https://cdn.example.com/clip.mp4',
    );

    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    const af = args[args.indexOf('-af') + 1] as string;
    expect(af).toContain('volume=0.5');
  });

  it('emits afade filters for authored audio fades', async () => {
    await renderComposition(
      videoDoc({ fadeInMs: 500, fadeOutMs: 1000, videoDurationMs: 10000 }),
      'https://cdn.example.com/clip.mp4',
    );

    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    const af = args[args.indexOf('-af') + 1] as string;
    expect(af).toContain('afade=t=in:st=0:d=0.500');
    // fadeOut starts at outputDuration - fadeOut = 10s - 1s = 9s.
    expect(af).toContain('afade=t=out:st=9.000:d=1.000');
  });

  it('drops the audio stream when muted on the transcode path', async () => {
    // volume 0 + speed 2 → transcode (not remux); audio must still be muted.
    await renderComposition(
      videoDoc({ volume: 0, speed: 2, videoDurationMs: 10000 }),
      'https://cdn.example.com/clip.mp4',
    );

    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    expect(args).toContain('-an');
    // No audio stream should be mapped or encoded.
    expect(args).not.toContain('-af');
    expect(args).not.toContain('-c:a');
    const mapIdx = args.indexOf('-map');
    if (mapIdx >= 0) {
      expect(args[mapIdx + 1]).not.toContain('a');
    }
  });
});

describe('renderComposition — advanced video edits', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // Pinned transport: every test hostname resolves to a public IP so the
    // blocklist check passes and the fetch spy supplies the body.
    dnsMock.lookup.mockReset();
    dnsMock.lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    fetchSpy = vi.spyOn(globalThis, 'fetch');
    ffmpegMock.runFfmpeg.mockReset();
    ffprobeMock.probeMedia.mockReset();
    fsMock.writeFile.mockReset();
    fsMock.readFile.mockReset();
    fsMock.rm.mockReset();

    ffmpegMock.runFfmpeg.mockResolvedValue(undefined);
    ffprobeMock.probeMedia.mockResolvedValue(defaultProbeResult());
    fsMock.writeFile.mockResolvedValue(undefined);
    fsMock.readFile.mockResolvedValue(FAKE_MP4);
    fsMock.rm.mockResolvedValue(undefined);
    fetchSpy.mockResolvedValue(new Response(FAKE_MP4, { status: 200 }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const fcOf = (args: string[]) => args[args.indexOf('-filter_complex') + 1] as string;

  it('renders a freeze frame via tpad clone-hold inside a concat graph', async () => {
    await renderComposition(
      videoDoc({ freezeFrameMs: 3000, freezeDurationMs: 2000, videoDurationMs: 10000 }),
      'https://cdn.example.com/clip.mp4',
    );

    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    expect(args).toContain('-filter_complex');
    const fc = fcOf(args);
    // Freeze segment: isolate a frame at 3s then clone-hold for ~2s.
    expect(fc).toContain('tpad=stop_mode=clone');
    // Three segments concatenated (pre, freeze, post).
    expect(fc).toContain('concat=n=3:v=1:a=0');
    // The frozen window's audio is silence, not dup'd audio.
    expect(fc).toContain('anullsrc');
    expect(fc).toContain('concat=n=3:v=0:a=1');
    // -t limits input read to the trimmed window.
    expect(args).toContain('-t');
    expect(args[args.indexOf('-t') + 1]).toBe('10.000');
  });

  it('reverses video and audio per-segment with reversed concat order', async () => {
    await renderComposition(
      videoDoc({ reversed: true, videoDurationMs: 10000 }),
      'https://cdn.example.com/clip.mp4',
    );

    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    const fc = fcOf(args);
    // Single-segment reverse: the play segment carries `reverse`, the
    // audio segment carries `areverse`.
    expect(fc).toContain(',reverse');
    expect(fc).toContain('areverse');
    expect(fc).toContain('concat=n=1:v=1:a=0');
  });

  it('subdivides a speed curve into per-segment trims + setpts', async () => {
    await renderComposition(
      videoDoc({
        speedCurve: {
          points: [
            { id: 'p0', position: 0, speed: 0.5 },
            { id: 'p1', position: 1, speed: 2 },
          ],
          easing: 'linear',
        },
        videoDurationMs: 10000,
      }),
      'https://cdn.example.com/clip.mp4',
    );

    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    const fc = fcOf(args);
    // The curve is subdivided into fixed-count segments, each trimmed and
    // speed-scaled, then concatenated.
    expect(fc).toContain('concat=n=24:v=1:a=0');
    expect(fc).toContain('concat=n=24:v=0:a=1');
    // First segment (~position 0.02) ≈ speed 0.52; mid segment faster.
    expect(fc).toMatch(/setpts=\(PTS-STARTPTS\)\/0\.\d+/);
    expect(fc).toMatch(/setpts=\(PTS-STARTPTS\)\/1\.\d+/);
    // Audio uses per-segment atempo factors.
    expect(fc).toContain('atempo=');
  });

  it('keeps total output duration when a freeze window skips source content', async () => {
    await renderComposition(
      videoDoc({ freezeFrameMs: 2000, freezeDurationMs: 1000, videoDurationMs: 10000 }),
      'https://cdn.example.com/clip.mp4',
    );

    const options = ffmpegMock.runFfmpeg.mock.calls[0]![2] as { totalDurationMs: number };
    // Output duration = trimDur/speed (freeze replaces, not inserts).
    expect(options.totalDurationMs).toBe(10000);
  });
});

describe('renderComposition — timed overlays', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // Pinned transport: every test hostname resolves to a public IP so the
    // blocklist check passes and the fetch spy supplies the body.
    dnsMock.lookup.mockReset();
    dnsMock.lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    fetchSpy = vi.spyOn(globalThis, 'fetch');
    ffmpegMock.runFfmpeg.mockReset();
    ffprobeMock.probeMedia.mockReset();
    fsMock.writeFile.mockReset();
    fsMock.readFile.mockReset();
    fsMock.rm.mockReset();

    ffmpegMock.runFfmpeg.mockResolvedValue(undefined);
    ffprobeMock.probeMedia.mockResolvedValue(defaultProbeResult());
    fsMock.writeFile.mockResolvedValue(undefined);
    fsMock.readFile.mockResolvedValue(FAKE_MP4);
    fsMock.rm.mockResolvedValue(undefined);
    fetchSpy.mockResolvedValue(new Response(FAKE_MP4, { status: 200 }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gates a timed text raster on the half-open authored timeRange', async () => {
    const doc = videoDocWithLayers(
      [{
        id: 'text_1', type: 'text', x: 0.5, y: 0.2, width: 0.8, height: 0.12,
        scale: 1, rotation: 0, zIndex: 1, hidden: false, opacity: 1,
        timeRange: { startMs: 1500, endMs: 4500 },
        payload: { text: 'Timed', textColor: '#ffffff', fontSize: 48 },
      }],
      { videoDurationMs: 10000 },
    );

    expect(await renderComposition(doc, 'https://cdn.example.com/clip.mp4')).not.toBeNull();
    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    const fc = args[args.indexOf('-filter_complex') + 1] as string;
    // The window belongs to the overlay input, so the text raster appears
    // for exactly [1.5s, 4.5s) of the output and nowhere else.
    expect(fc).toContain("overlay=0:0:enable='gte(t,1.500)*lt(t,4.500)'");
  });

  it('gates sticker overlays on the authored timeRange via overlay enable', async () => {
    const doc = videoDocWithLayers(
      [{
        id: 'sticker_1', type: 'mention', x: 0.5, y: 0.85, width: 0.3, height: 0.08,
        scale: 1, rotation: 0, zIndex: 1, hidden: false, opacity: 1,
        timeRange: { startMs: 2000, endMs: 6000 },
        payload: { username: 'creator' },
      }],
      { videoDurationMs: 10000 },
    );

    await renderComposition(doc, 'https://cdn.example.com/clip.mp4');

    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    const fc = args[args.indexOf('-filter_complex') + 1] as string;
    expect(fc).toContain("overlay=0:0:enable='gte(t,2.000)*lt(t,6.000)'");
  });
});

// ---------------------------------------------------------------------------
// Named filter recipes — the single preset table every renderer resolves
// `filter` nodes against (backend vendors the frontend file verbatim).
// ---------------------------------------------------------------------------

describe('NAMED_FILTER_RECIPES', () => {
  it('contains every shipped filter preset id', () => {
    const expected = [
      'normal', 'original', 'warm', 'cool', 'vintage', 'bw', 'cinematic',
      'fade', 'vivid', 'noir', 'golden', 'mono', 'dramatic', 'soft',
      'forest', 'crimson', 'azure',
      'matte', 'ember', 'glacier', 'chrome', 'dusk', 'haze',
      // IG catalog ports
      'clarendon', 'gingham', 'moon', 'lark', 'reyes', 'juno', 'slumber',
      'crema', 'ludwig', 'aden', 'perpetua', 'amaro', 'hefe', 'hudson',
      'inkwell', 'nashville', 'sierra', 'valencia', 'willow', 'xpro2',
      'lo_fi', 'mayfair', 'rise', 'tritone', 'grainy', 'color_leak',
      'cinema_blue', 'cinema_red', 'boost', 'boost_cool', 'boost_warm',
      'anti_lux', 'ayra_starr',
      // binary-derived magic 32³ + color_wide_lut description-derived set
      'magic', 'negative', 'greyscale', 'overexposed',
    ];
    for (const name of expected) {
      expect(NAMED_FILTER_RECIPES[name], `missing recipe "${name}"`).toBeDefined();
    }
  });

  it('every recipe compiles and is non-identity (except normal/original)', () => {
    for (const [id, recipe] of Object.entries(NAMED_FILTER_RECIPES)) {
      const compiled = compileEffectStack([{ type: 'filter', id, amount: 1, recipe }]);
      if (id === 'normal' || id === 'original') {
        expect(compiled.isColorIdentity, `"${id}" should be identity`).toBe(true);
      } else {
        expect(
          compiled.isColorIdentity && compiled.vignette === 0 && compiled.grain === 0
            && compiled.sharpness === 0 && compiled.blurRadius === 0,
          `"${id}" compiled to a no-op`,
        ).toBe(false);
      }
    }
  });

  it('an unknown filter id fails closed to identity', () => {
    const compiled = compileEffectStack([{ type: 'filter', id: '__no_such_filter__', amount: 1 }]);
    expect(compiled.isColorIdentity).toBe(true);
    expect(compiled.vignette).toBe(0);
    expect(compiled.grain).toBe(0);
  });
});

describe('canonical adjust semantics', () => {
  it('highlights -1 darkens a bright pixel, leaves a dark pixel', () => {
    const compiled = compileEffectStack([{ type: 'adjust', highlights: -1 }]);
    const dark = applyColor(compiled.colorOps, 0.2, 0.2, 0.2);
    const bright = applyColor(compiled.colorOps, 0.9, 0.9, 0.9);
    expect(dark[0]).toBeCloseTo(0.2, 2);
    expect(bright[0]).toBeLessThan(0.85);
  });

  it('filter amount 0 is identity; amount 1 is the full recipe', () => {
    const none = compileEffectStack([{ type: 'filter', id: 'warm', amount: 0 }]);
    expect(none.isColorIdentity).toBe(true);
    const full = compileEffectStack([{ type: 'filter', id: 'warm', amount: 1 }]);
    expect(full.isColorIdentity).toBe(false);
  });
});
// ---------------------------------------------------------------------------
// Canonical pipeline parity — the backend pixel pass and the video filter
// chain both run the same compiled ops as every other renderer.
// ---------------------------------------------------------------------------

describe('applyPixelEffects — canonical pixel pass', () => {
  it('adjust highlights:-1 darkens the bright pixel, leaves the dark pixel', async () => {
    // A 2×1 RGBA image: dark pixel at luma≈0.2, bright pixel at luma≈0.9.
    const input = await sharp({
      create: {
        width: 2, height: 1, channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 1 },
      },
    }).png().toBuffer();
    const seeded = sharp(
      Buffer.from([51, 51, 51, 255, 230, 230, 230, 255]),
      { raw: { width: 2, height: 1, channels: 4 } },
    );
    void input;
    const out = await applyPixelEffects(seeded, [{ type: 'adjust', highlights: -1 }], 2, 1, 'media_1');
    const { data } = await out.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const dark = data[0]!;
    const bright = data[4]!;
    expect(Math.abs(dark - 51)).toBeLessThanOrEqual(2);
    expect(bright).toBeLessThan(230 - 20);
  });

  it('a layer with no effects returns the pipeline untouched', async () => {
    const seeded = sharp(
      Buffer.from([10, 20, 30, 255, 40, 50, 60, 255]),
      { raw: { width: 2, height: 1, channels: 4 } },
    );
    const out = await applyPixelEffects(seeded, [], 2, 1, 'media_1');
    const { data } = await out.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect([...data.slice(0, 6)]).toEqual([10, 20, 30, 255, 40, 50]);
  });
});

describe('buildVideoEffectFilters — canonical video chain', () => {
  it('a named filter produces exactly one lut3d and no legacy colour filters', async () => {
    const tempPaths: string[] = [];
    const chain = await buildVideoEffectFilters(
      [{ type: 'filter', id: 'warm', amount: 1 }], tempPaths,
    );
    expect(chain.filter((f) => f.startsWith('lut3d=')).length).toBe(1);
    for (const f of chain) {
      expect(f).not.toMatch(/^eq=/);
      expect(f).not.toMatch(/^colortemperature=/);
      expect(f).not.toMatch(/^colorlevels=/);
    }
    expect(tempPaths.length).toBe(1);
    expect(tempPaths[0]).toContain('.cube');
  });

  it('adjust colour ops also bake into the single lut3d; spatial stays approximate', async () => {
    const tempPaths: string[] = [];
    const chain = await buildVideoEffectFilters(
      [{ type: 'adjust', exposure: 0.2, sharpness: 0.5, vignette: 0.4, grain: 0.3 }],
      tempPaths,
    );
    expect(chain.filter((f) => f.startsWith('lut3d=')).length).toBe(1);
    expect(chain.some((f) => f.startsWith('unsharp='))).toBe(true);
    expect(chain.some((f) => f.startsWith('vignette='))).toBe(true);
    expect(chain.some((f) => f.startsWith('noise='))).toBe(true);
    for (const f of chain) {
      expect(f).not.toMatch(/^eq=/);
      expect(f).not.toMatch(/^colortemperature=/);
      expect(f).not.toMatch(/^colorlevels=/);
    }
  });

  it('an identity stack produces no filters at all', async () => {
    const chain = await buildVideoEffectFilters(
      [{ type: 'filter', id: 'normal', amount: 1 }], [],
    );
    expect(chain).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// isCompositionNonTrivial — filter effects
// ---------------------------------------------------------------------------

describe('isCompositionNonTrivial — filter effects', () => {
  /**
   * Build a minimal composition document whose single media layer has
   * the supplied effect nodes.
   */
  function imageDocWithEffects(effects: unknown[]): unknown {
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
              x: 0.5,
              y: 0.5,
              width: 1,
              height: 1,
              scale: 1,
              rotation: 0,
              zIndex: 0,
              hidden: false,
              opacity: 1,
              payload: { mediaType: 'image', effects },
            },
          ],
        },
      ],
    };
  }

  it('returns true when a filter effect is present', () => {
    expect(isCompositionNonTrivial(imageDocWithEffects([
      { type: 'filter', id: 'warm', amount: 0.5 },
    ]))).toBe(true);
  });

  it('returns true when a filter effect has amount 0 (still non-trivial)', () => {
    expect(isCompositionNonTrivial(imageDocWithEffects([
      { type: 'filter', id: 'normal', amount: 0 },
    ]))).toBe(true);
  });

  it('returns false for a plain image with no effects', () => {
    expect(isCompositionNonTrivial(imageDocWithEffects([]))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Keyframe export realization — authored layer animation must reach the
// rendered artifact (preview/export parity). The backend ports the frontend
// evaluator and samples it once per output frame.
// ---------------------------------------------------------------------------

const KF_POSITION = [
  { id: 'k1', layerId: 'text_1', property: 'position', timeMs: 0, value: 0.2, easing: 'linear' },
  { id: 'k2', layerId: 'text_1', property: 'position', timeMs: 1000, value: 0.8, easing: 'linear' },
];

const KF_SCALE = [
  { id: 'k1', layerId: 's', property: 'scale', timeMs: 0, value: 1, easing: 'ease-in-out' },
  { id: 'k2', layerId: 's', property: 'scale', timeMs: 500, value: 1.5, easing: 'ease-in-out' },
];

describe('keyframe render-path classification', () => {
  it('isCompositionNonTrivial is true when a media layer carries keyframes', () => {
    const doc = videoDoc({ videoDurationMs: 10000 }) as {
      pages: Array<{ layers: Array<Record<string, unknown>> }>;
    };
    doc.pages[0]!.layers[0]!['keyframes'] = KF_SCALE;
    expect(isCompositionNonTrivial(doc)).toBe(true);
  });

  it('isCompositionNonTrivial is true when an overlay layer carries keyframes', () => {
    const doc = videoDocWithLayers(
      [{
        id: 'text_1', type: 'text', x: 0.5, y: 0.2, width: 0.8, height: 0.12,
        scale: 1, rotation: 0, zIndex: 1, hidden: false, opacity: 1,
        keyframes: KF_POSITION,
        payload: { text: 'Hi', textColor: '#ffffff', fontSize: 48 },
      }],
      { videoDurationMs: 10000 },
    );
    expect(isCompositionNonTrivial(doc)).toBe(true);
  });

  it('classifies a keyframed media layer as transcode (never trivial/remux)', () => {
    const doc = videoDoc({ videoDurationMs: 10000 }) as {
      pages: Array<{ layers: Array<Record<string, unknown>> }>;
    };
    doc.pages[0]!.layers[0]!['keyframes'] = KF_SCALE;
    expect(getVideoRenderPath(doc)).toBe('transcode');
  });

  it('classifies a keyframed overlay layer as transcode', () => {
    const doc = videoDocWithLayers(
      [{
        id: 'sticker_1', type: 'mention', x: 0.5, y: 0.85, width: 0.3, height: 0.08,
        scale: 1, rotation: 0, zIndex: 1, hidden: false, opacity: 1,
        keyframes: KF_SCALE,
        payload: { username: 'creator' },
      }],
      { videoDurationMs: 10000 },
    );
    expect(getVideoRenderPath(doc)).toBe('transcode');
  });
});

describe('renderComposition — keyframed layers', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // Pinned transport: every test hostname resolves to a public IP so the
    // blocklist check passes and the fetch spy supplies the body.
    dnsMock.lookup.mockReset();
    dnsMock.lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    fetchSpy = vi.spyOn(globalThis, 'fetch');
    ffmpegMock.runFfmpeg.mockReset();
    ffprobeMock.probeMedia.mockReset();
    fsMock.writeFile.mockReset();
    fsMock.readFile.mockReset();
    fsMock.rm.mockReset();

    ffmpegMock.runFfmpeg.mockResolvedValue(undefined);
    ffprobeMock.probeMedia.mockResolvedValue(defaultProbeResult());
    fsMock.writeFile.mockResolvedValue(undefined);
    fsMock.readFile.mockResolvedValue(FAKE_MP4);
    fsMock.rm.mockResolvedValue(undefined);
    fetchSpy.mockResolvedValue(new Response(FAKE_MP4, { status: 200 }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('animates keyframed text per frame on its own raster, not through a font filter', async () => {
    const doc = videoDocWithLayers(
      [{
        id: 'text_1', type: 'text', x: 0.5, y: 0.2, width: 0.8, height: 0.12,
        scale: 1, rotation: 0, zIndex: 1, hidden: false, opacity: 1,
        keyframes: [
          ...KF_POSITION,
          { id: 'k3', layerId: 'text_1', property: 'opacity', timeMs: 0, value: 0.4, easing: 'linear' },
        ],
        payload: { text: 'Moving', textColor: '#ffffff', fontSize: 48 },
      }],
      { videoDurationMs: 10000 },
    );

    expect(await renderComposition(doc, 'https://cdn.example.com/clip.mp4')).not.toBeNull();
    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    const allArgs = args.join(' ');
    expect(allArgs).not.toContain('drawtext');
    // A keyframed layer is its own looped input, one frame per output frame.
    expect(args).toContain('-loop');
    // Position is the same frame-indexed sampled staircase the preview
    // evaluates (frame clock t*fps+ε, not a seconds-based between()), now
    // applied to the centre of the text raster instead of to drawn glyphs.
    expect(allArgs).toMatch(/overlay=x='\(\(?if\(lt\(t\*/);
    // Opacity keyframes fold the static layer opacity into the alpha stage.
    expect(allArgs).toMatch(/a='alpha\(X,Y\)\*\(0\.4000\)\*1\.000'/);
    // The raster itself carries the authored face and colour.
    const white = await pixelCount(writtenPngs()[0]!, (r, g, b, a) => a > 200 && r > 240 && g > 240 && b > 240);
    expect(white).toBeGreaterThan(500);
  });

  it('routes scale/rotation-keyframed text through the animated PNG path', async () => {
    const doc = videoDocWithLayers(
      [{
        id: 'text_1', type: 'text', x: 0.5, y: 0.5, width: 0.6, height: 0.1,
        scale: 1, rotation: 0, zIndex: 1, hidden: false, opacity: 1,
        keyframes: KF_SCALE,
        payload: { text: 'Scaling', textColor: '#ffffff', fontSize: 48 },
      }],
      { videoDurationMs: 10000 },
    );

    await renderComposition(doc, 'https://cdn.example.com/clip.mp4');

    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    // A looped PNG input is added for the animated layer.
    expect(args).toContain('-loop');
    const fc = args[args.indexOf('-filter_complex') + 1] as string;
    // Per-frame scale is realized via eval=frame on the PNG input.
    expect(fc).toContain('scale=eval=frame');
    expect(fc).toContain('overlay');
  });

  it('emits an animated input chain for keyframed sticker layers', async () => {
    const doc = videoDocWithLayers(
      [{
        id: 'sticker_1', type: 'mention', x: 0.5, y: 0.85, width: 0.3, height: 0.08,
        scale: 1, rotation: 15, zIndex: 1, hidden: false, opacity: 1,
        keyframes: KF_SCALE,
        payload: { username: 'creator' },
      }],
      { videoDurationMs: 10000 },
    );

    await renderComposition(doc, 'https://cdn.example.com/clip.mp4');

    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    const fc = args[args.indexOf('-filter_complex') + 1] as string;
    // Static rotation (15°) folds into the rotate filter — previously the
    // static composite path dropped rotation entirely.
    expect(fc).toContain('rotate');
    expect(fc).toContain('15.0000');
    // Centre-anchored overlay with per-frame size.
    expect(fc).toMatch(/overlay=x='\([^']*\)\*main_w-overlay_w\/2'/);
  });

  it('wraps keyframed media onto a canvas background before compositing', async () => {
    const doc = videoDoc({ videoDurationMs: 10000 }) as {
      pages: Array<{ layers: Array<Record<string, unknown>> }>;
    };
    doc.pages[0]!.layers[0]!['keyframes'] = [
      { id: 'k1', layerId: 'media_1', property: 'position', timeMs: 0, value: 0.5, easing: 'linear' },
      { id: 'k2', layerId: 'media_1', property: 'position', timeMs: 1000, value: 0.5, easing: 'linear' },
    ];

    await renderComposition(doc, 'https://cdn.example.com/clip.mp4');

    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    const fc = args[args.indexOf('-filter_complex') + 1] as string;
    // The media stream is animated and composited over a canvas-colour bg.
    expect(fc).toContain('color=c=');
    expect(fc).toContain('[vmed]');
    expect(fc).toMatch(/\[bgv\]\[vmed\]overlay/);
  });

  it('paints text over a sticker it was authored above, in the same order the image path uses', async () => {
    // A text layer authored earlier in the array but with a higher zIndex,
    // over a mention sticker whose panel covers the middle of that text.
    const doc = (textZIndex: number) => videoDocWithLayers(
      [
        { id: 'text_1', type: 'text', x: 0.5, y: 0.5, width: 0.6, height: 0.12,
          scale: 1, rotation: 0, zIndex: textZIndex, hidden: false, opacity: 1,
          payload: { text: 'Above', textColor: '#ff0000' } },
        { id: 'sticker_1', type: 'mention', x: 0.5, y: 0.5, width: 0.4, height: 0.08,
          scale: 1, rotation: 0, zIndex: 1, hidden: false, opacity: 1,
          payload: { username: 'creator' } },
      ],
      { videoDurationMs: 10000 },
    );

    const redInsideTheStickerPanel = async (textZIndex: number) => {
      fsMock.writeFile.mockReset();
      fsMock.writeFile.mockResolvedValue(undefined);
      ffmpegMock.runFfmpeg.mockReset();
      ffmpegMock.runFfmpeg.mockResolvedValue(undefined);
      // A Response body is single-read, so each variant needs its own copy.
      fetchSpy.mockResolvedValue(new Response(FAKE_MP4, { status: 200 }));
      expect(await renderComposition(doc(textZIndex), 'https://cdn.example.com/clip.mp4')).not.toBeNull();
      // Both layers of this window share one overlay input: the burn-in order
      // is decided inside that raster, so it must be the authored order.
      const groupPaths = fsMock.writeFile.mock.calls
        .map(([file]) => String(file)).filter((file) => file.includes('comp-overlay-'));
      expect(groupPaths).toHaveLength(1);
      const fc = (ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[])[
        (ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[]).indexOf('-filter_complex') + 1] as string;
      expect(fc.match(/overlay=0:0/g)).toHaveLength(1);
      // The panel's flat middle band, away from its rounded ends.
      const panel = await sharp(writtenPngs()[0]!).extract({ left: 760, top: 512, width: 400, height: 56 }).toBuffer();
      return pixelCount(panel, (r, g, b, a) => a > 200 && r > 200 && g < 60 && b < 60);
    };

    expect(await redInsideTheStickerPanel(5)).toBeGreaterThan(100);
    expect(await redInsideTheStickerPanel(-1)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Transcode-upload overlap — when the caller supplies a streamOutput target,
// the transcode writes fragmented MP4 to a pipe whose byte ranges upload as
// S3 multipart parts while FFmpeg is still encoding.
// ---------------------------------------------------------------------------

describe('renderComposition — streamed transcode upload', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  const speedDoc = () => videoDoc({ speed: 2, videoDurationMs: 10000 });
  const streamTarget = {
    objectKey: 'renders/doc-1/composition_test.mp4',
    contentType: 'video/mp4',
    cacheControl: 'public, max-age=31536000, immutable',
  };

  beforeEach(() => {
    // Pinned transport: every test hostname resolves to a public IP so the
    // blocklist check passes and the fetch spy supplies the body.
    dnsMock.lookup.mockReset();
    dnsMock.lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    fetchSpy = vi.spyOn(globalThis, 'fetch');
    ffmpegMock.runFfmpeg.mockReset();
    ffmpegMock.runFfmpegStreaming.mockReset();
    ffprobeMock.probeMedia.mockReset();
    fsMock.writeFile.mockReset();
    fsMock.readFile.mockReset();
    fsMock.rm.mockReset();
    s3Mock.createMultipartUpload.mockReset();
    s3Mock.uploadPartObject.mockReset();
    s3Mock.completeMultipartUpload.mockReset();
    s3Mock.abortMultipartUpload.mockReset();
    s3Mock.putBinaryObject.mockReset();

    ffmpegMock.runFfmpeg.mockResolvedValue(undefined);
    ffprobeMock.probeMedia.mockResolvedValue(defaultProbeResult());
    fsMock.writeFile.mockResolvedValue(undefined);
    fsMock.readFile.mockResolvedValue(FAKE_MP4);
    fsMock.rm.mockResolvedValue(undefined);
    fetchSpy.mockResolvedValue(new Response(FAKE_MP4, { status: 200 }));

    s3Mock.createMultipartUpload.mockResolvedValue({
      uploadId: 'upl-1', key: streamTarget.objectKey, bucket: 'b',
    });
    s3Mock.uploadPartObject.mockImplementation(
      (_k: string, _u: string, partNumber: number) =>
        Promise.resolve({ etag: `etag-${partNumber}` }),
    );
    s3Mock.completeMultipartUpload.mockResolvedValue({
      location: `https://cdn.example.com/media/${streamTarget.objectKey}`,
      key: streamTarget.objectKey,
      bucket: 'b',
    });
    s3Mock.abortMultipartUpload.mockResolvedValue(undefined);
    s3Mock.putBinaryObject.mockResolvedValue(
      `https://cdn.example.com/media/${streamTarget.objectKey}`,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('emits a fragmented-MP4 pipe output instead of a faststart file', async () => {
    ffmpegMock.runFfmpegStreaming.mockImplementation(
      async (_args: string[], onChunk?: (c: Buffer) => Promise<void>) => {
        await onChunk?.(FAKE_MP4);
      },
    );

    const rendered = await renderComposition(speedDoc(), 'https://cdn.example.com/clip.mp4', {
      streamOutput: streamTarget,
    });

    expect(ffmpegMock.runFfmpegStreaming).toHaveBeenCalledTimes(1);
    expect(ffmpegMock.runFfmpeg).not.toHaveBeenCalled();
    const args = ffmpegMock.runFfmpegStreaming.mock.calls[0]![0] as string[];
    expect(args[args.length - 1]).toBe('pipe:1');
    const movflags = args[args.indexOf('-movflags') + 1];
    expect(movflags).toContain('frag_keyframe');
    expect(movflags).toContain('empty_moov');
    expect(movflags).not.toContain('faststart');

    // Small stream (< one 8MB part) completes via plain PutObject.
    expect(s3Mock.createMultipartUpload).not.toHaveBeenCalled();
    expect(s3Mock.putBinaryObject).toHaveBeenCalledWith(
      streamTarget.objectKey, FAKE_MP4, 'video/mp4',
      { cacheControl: streamTarget.cacheControl },
    );
    expect(rendered?.url).toBe(`https://cdn.example.com/media/${streamTarget.objectKey}`);
    expect(rendered?.buffer).toBeUndefined();
  });

  it('uploads >=8MB ranges as multipart parts while encoding', async () => {
    const partSize = 8 * 1024 * 1024;
    ffmpegMock.runFfmpegStreaming.mockImplementation(
      async (_args: string[], onChunk?: (c: Buffer) => Promise<void>) => {
        // One full part + a trailing partial part.
        await onChunk?.(Buffer.alloc(partSize, 1));
        await onChunk?.(Buffer.alloc(1024, 2));
      },
    );

    const rendered = await renderComposition(speedDoc(), 'https://cdn.example.com/clip.mp4', {
      streamOutput: streamTarget,
    });

    expect(s3Mock.createMultipartUpload).toHaveBeenCalledWith(
      streamTarget.objectKey, 'video/mp4', { cacheControl: streamTarget.cacheControl },
    );
    expect(s3Mock.uploadPartObject).toHaveBeenCalledTimes(2);
    expect(s3Mock.completeMultipartUpload).toHaveBeenCalledWith(
      streamTarget.objectKey, 'upl-1',
      [{ partNumber: 1, etag: 'etag-1' }, { partNumber: 2, etag: 'etag-2' }],
    );
    expect(s3Mock.putBinaryObject).not.toHaveBeenCalled();
    expect(rendered?.url).toBe(`https://cdn.example.com/media/${streamTarget.objectKey}`);
    expect(rendered?.sizeBytes).toBe(partSize + 1024);
  });

  it('aborts the multipart session when the transcode fails mid-stream', async () => {
    const partSize = 8 * 1024 * 1024;
    ffmpegMock.runFfmpegStreaming.mockImplementation(
      async (_args: string[], onChunk?: (c: Buffer) => Promise<void>) => {
        await onChunk?.(Buffer.alloc(partSize, 1));
        throw new Error('ffmpeg exploded');
      },
    );

    const rendered = await renderComposition(speedDoc(), 'https://cdn.example.com/clip.mp4', {
      streamOutput: streamTarget,
    });

    // Non-trivial render failure → null (caller aborts publication).
    expect(rendered).toBeNull();
    expect(s3Mock.abortMultipartUpload).toHaveBeenCalledWith(streamTarget.objectKey, 'upl-1');
    expect(s3Mock.completeMultipartUpload).not.toHaveBeenCalled();
  });

  it('keeps the buffered path when streamOutput is not supplied', async () => {
    const rendered = await renderComposition(speedDoc(), 'https://cdn.example.com/clip.mp4');

    expect(ffmpegMock.runFfmpegStreaming).not.toHaveBeenCalled();
    expect(ffmpegMock.runFfmpeg).toHaveBeenCalledTimes(1);
    const args = ffmpegMock.runFfmpeg.mock.calls[0]![0] as string[];
    expect(args[args.indexOf('-movflags') + 1]).toBe('+faststart');
    expect(rendered?.buffer).toBeDefined();
  });
});

describe('static media-layer transforms', () => {
  it('classifies static media rotation as transcode', () => {
    const doc = videoDoc({ videoDurationMs: 10000 }) as {
      pages: Array<{ layers: Array<Record<string, unknown>> }>;
    };
    doc.pages[0]!.layers[0]!['rotation'] = 15;
    expect(getVideoRenderPath(doc)).toBe('transcode');
    expect(isCompositionNonTrivial(doc)).toBe(true);
  });

  it('classifies static media scale as transcode', () => {
    const doc = videoDoc({ videoDurationMs: 10000 }) as {
      pages: Array<{ layers: Array<Record<string, unknown>> }>;
    };
    doc.pages[0]!.layers[0]!['scale'] = 0.7;
    expect(getVideoRenderPath(doc)).toBe('transcode');
  });

  it('classifies off-centre or partial-size media as transcode', () => {
    const doc = videoDoc({ videoDurationMs: 10000 }) as {
      pages: Array<{ layers: Array<Record<string, unknown>> }>;
    };
    doc.pages[0]!.layers[0]!['x'] = 0.3;
    expect(getVideoRenderPath(doc)).toBe('transcode');
    doc.pages[0]!.layers[0]!['x'] = 0.5;
    doc.pages[0]!.layers[0]!['width'] = 0.8;
    expect(getVideoRenderPath(doc)).toBe('transcode');
  });
});

// ---------------------------------------------------------------------------
// Sticker layer SVG raster — canvas/export parity
// ---------------------------------------------------------------------------
//
// `buildStickerLayerSvg` produces the SVG the image renderer rasterises and
// the video path burns in. These tests assert on the SVG structure itself:
// option pills, result bars, shape paths, chrome colours and combined
// opacity — the same structures the React Native canvas draws.

type StickerLayer = Parameters<typeof buildStickerLayerSvg>[0];

function stickerLayer(
  type: string,
  payload: Record<string, unknown>,
  over: Record<string, unknown> = {},
): StickerLayer {
  return {
    id: `${type}_1`,
    type,
    x: 0.5,
    y: 0.5,
    width: 0.5,
    height: 0.3,
    scale: 1,
    rotation: 0,
    zIndex: 1,
    hidden: false,
    opacity: 1,
    payload,
    ...over,
  } as StickerLayer;
}

/** Render the layer's sticker SVG to markup at a 1080×1350 canvas. */
function stickerSvg(type: string, payload: Record<string, unknown>, over: Record<string, unknown> = {}): string {
  const buffer = buildStickerLayerSvg(stickerLayer(type, payload, over), 1080, 1350);
  expect(buffer).not.toBeNull();
  return buffer!.toString('utf8');
}

describe('buildStickerLayerSvg — sticker chrome parity', () => {
  it('paints the mention pill with the canvas surface+border chrome, not a bare scrim', () => {
    const svg = stickerSvg('mention', { username: 'creator' });
    expect(svg).toContain('fill="#141414"');
    expect(svg).toContain('stroke="#262626"');
    expect(svg).toContain('@creator');
    // The handle is the body role at the semibold weight, tracking and all: at 1080 wide one design unit
    // is three pixels, so the −0.2 the role publishes reaches the element as −0.60.
    expect(svg).toMatch(/<text[^>]*font-weight="600"[^>]*letter-spacing="-0\.60">@creator<\/text>/);
  });

  it('paints the location pill on the 0.6 media scrim with a pin glyph', () => {
    const svg = stickerSvg('location', { placeName: 'Soho' });
    expect(svg).toContain('fill="rgba(0,0,0,0.6)"');
    expect(svg).toContain('Soho');
    expect(svg).toContain('<path'); // pin glyph, not a bare rect
  });

  it('multiplies layer.opacity by payload.opacity instead of picking one', () => {
    const svg = stickerSvg('mention', { username: 'creator', opacity: 0.5 }, { opacity: 0.5 });
    expect(svg).toContain('opacity="0.25"');
  });
});

describe('buildStickerLayerSvg — vote sticker', () => {
    it('renders the question plus one pill per authored option', () => {
    const svg = stickerSvg('vote', {
      question: 'Tea or coffee?',
      options: [{ id: 'a', label: 'Tea' }, { id: 'b', label: 'Coffee' }],
    });
    expect(svg).toContain('Tea or coffee?');
    expect(svg).toContain('Tea');
    expect(svg).toContain('Coffee');
    // Outer pill + two option pills → at least three filled rects.
    expect((svg.match(/<rect /g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(svg).toContain('fill="#1C1C1C"'); // option pill surfaceAlt chrome
  });

  it('renders the timer badge when timerMs is authored', () => {
    const svg = stickerSvg('vote', {
      question: 'Best drop?',
      timerMs: 3600000,
      options: [{ id: 'a', label: 'Yes' }, { id: 'b', label: 'No' }],
    });
    expect(svg).toContain('1h');
  });

  it('renders result percentages and bars when the payload carries votes', () => {
    const svg = stickerSvg('vote', {
      question: 'Tea or coffee?',
      options: [{ id: 'a', label: 'Tea' }, { id: 'b', label: 'Coffee' }],
      votes: [3, 1],
    });
    expect(svg).toContain('75%');
    expect(svg).toContain('25%');
    // Result bars paint in the brand fill.
    expect(svg).toContain('fill="#F4F0E8"');
  });
});

describe('buildStickerLayerSvg — quiz sticker', () => {
    it('renders option rows with the authored correct answer highlighted', () => {
    const svg = stickerSvg('quiz', {
      question: 'Capital of France?',
      emoji: '🎯',
      options: [{ id: 'a', label: 'Paris' }, { id: 'b', label: 'Rome' }],
      correctOptionId: 'a',
    });
    expect(svg).toContain('Paris');
    expect(svg).toContain('Rome');
    // Correct answer gets the canvas's success treatment + check badge.
    expect(svg).toContain('rgba(33,86,52,0.10)');
    expect(svg).toContain('rgba(33,86,52,0.20)');
    expect(svg).toContain('#4BB377');
    expect(svg).toContain('<polyline'); // the check mark inside the badge
    expect(svg).toContain('<circle'); // the success badge disc
    // The emoji is composed as the licensed artwork the composer paints and the
    // device composites, at the card's own 16-unit size (u = 3 at 540 wide):
    // positioned, scaled from its 36-unit view box, and carrying its own fills -
    // never a character this server's font may or may not hold.
    expect(svg).toContain('<svg x="24.00" y="');
    expect(svg).toContain('viewBox="0 0 36 36"');
    expect(svg).toContain('fill="#DD2E44"');
    expect(svg).not.toContain('🎯');
  });

  it('paints a glyph the catalog does not hold with the typed fallback instead', () => {
    // A payload can carry an emoji no sheet offers any more - an imported
    // document, an older client. The frame still publishes, and it says which
    // way the emoji was drawn: a text node, exactly as the composer draws it.
    const svg = stickerSvg('quiz', {
      question: 'Capital of France?', emoji: '🐦',
      options: [{ id: 'a', label: 'Paris' }], correctOptionId: 'a',
    });
    expect(svg).toContain('🐦');
    expect(svg).not.toContain('viewBox="0 0 36 36"');
  });
});

describe('buildStickerLayerSvg — question sticker', () => {
    it('renders the prompt and the response affordance', () => {
      /* The markup path is what a document without a typesetter gets, and it has to carry the same
       * decisions the typeset path makes: the prompt centred on the card's axis in the semibold face with
       * the body role's tracking, the affordance row across the card's content width, the two-bubble mark
       * `QuestionLayerContent.tsx:19` asks for, the send ring at its end, and the hint clamped to the
       * room those two leave it. At a 540 x 405 layer box one design unit is three pixels. */
      const svg = stickerSvg('question', {
        prompt: 'Ask me anything',
        placeholder: 'Type something...',
        backgroundColor: '#9b0202',
      });
      expect(svg).toContain('#9b0202');
      expect(svg).toContain('Ask me anything');
      expect(svg).toContain('text-anchor="middle"');                     // centred on the card's own axis
      expect(svg).toContain('font-weight="600"');                        // the semibold role the prompt is set in
      expect(svg).toContain('letter-spacing="-0.60"');                   // body: -0.2 at three pixels per unit
      expect(svg).toContain('fill="#1C1C1C"'); // input affordance surfaceAlt
      expect((svg.match(/stroke="#A3A3A3"/g) ?? []).length).toBe(2);    // the mark is two bubbles, not one
      expect(svg).toMatch(/<path d="M [^"]+" fill="#1C1C1C" stroke="#A3A3A3"/);   // the nearer one occludes
      expect(svg).toContain('<circle cx="459.00" cy="246.00" r="27.00"');   // 18 units, at the row's right inset
      // The hint is one line, cut at the room between the glyph and the ring, and it states that it
      // carries no tracking rather than inheriting whatever the renderer defaults to.
      expect(svg).toMatch(/<text x="120\.00"[^>]*letter-spacing="0\.00">Type…<\/text>/);
      expect(svg).not.toContain('Type something...');
    });
});

describe('buildStickerLayerSvg — decorative shapes', () => {
  it.each(['star', 'heart', 'triangle', 'hexagon'])(
    'renders a real %s path instead of a rectangle', (shape) => {
      const svg = stickerSvg('decorative', { shape, color: '#E06666' });
      expect(svg).toContain('<path');
      expect(svg).toContain('fill="#E06666"');
    },
  );

  it('renders a star as a 10-vertex polygon, not a rect', () => {
    const svg = stickerSvg('decorative', { shape: 'star', color: '#E06666' });
    const d = svg.match(/<path d="([^"]+)"/)?.[1] ?? '';
    expect((d.match(/L /g) ?? []).length).toBe(9); // M + 9 L + Z = 10 vertices
    expect(svg).not.toContain('fill="#E06666" stroke');
  });

  it('defaults the fill to the canvas brand colour instead of transparent', () => {
    const svg = stickerSvg('decorative', { shape: 'star' });
    expect(svg).toContain('fill="#F4F0E8"');
    expect(svg).not.toContain('fill="none"');
  });

  it('prefers an authored fillColor over the picked color and the brand default', () => {
    const svg = stickerSvg('decorative', { shape: 'circle', color: '#ffffff', fillColor: '#215634' });
    expect(svg).toContain('fill="#215634"');
  });

  it('renders the picked icon glyph — an arrow-down sticker points down', () => {
    const svg = stickerSvg('decorative', { shape: 'arrow', icon: 'arrow-down', color: '#ffffff' });
    expect(svg).toContain('rotate(180)');
  });

  it('renders outline shape icons as stroked glyphs', () => {
    const svg = stickerSvg('decorative', { shape: 'star', icon: 'star-outline', color: '#ffffff' });
    expect(svg).toContain('stroke="#ffffff"');
    expect(svg).toContain('stroke-linecap="round"');
  });

  it('still refuses a malformed authored colour', () => {
    expect(() => stickerSvg('decorative', { shape: 'circle', color: '"' })).toThrow();
  });
});

describe('buildStickerLayerSvg — remaining sticker chrome', () => {
  it('renders the emoji slider row at the sizes the component declares', () => {
    /* The markup form, which is what a document without a typesetter gets. The row is the component's
     * (`EmojiSliderLayerContent.tsx:18-26`): the emoji at the display role's size, a 6 point track rounded
     * across its whole height, the fill at the rest position the preview authors it at, and a 14 point thumb
     * ringed 2 points in the payload's own colour. On a 1080-wide canvas one design unit is three pixels, so
     * the track is 18 tall with 9 corners and the thumb is 21 wide with a 6 point ring. */
    const svg = stickerSvg('emojiSlider', { question: 'Rate it', emoji: '😍', endLabel: 'Love it', sliderColor: '#C9A46A' });
    expect(svg).toContain('Rate it');
    expect(svg).not.toContain('😍');                                   // the artwork's glyphs, not a font glyph
    expect(svg).toContain('fill="#FFCC4D"');                           // the artwork's own fill
    expect(svg).toMatch(/<text[^>]*font-weight="600"[^>]*letter-spacing="-0\.60">Rate it<\/text>/);
    expect(svg).toMatch(/<text[^>]*font-weight="700"[^>]*>Love it<\/text>/);
    /* The relationships, not the numbers: the track is the box the style declares and it is centred in the
     * row; the thumb sits at the fill's end, which is the track's midpoint; the artwork is the row's tallest
     * child and shares its centre. A picture that satisfies all three is the row the component composes. */
    const track = svg.match(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="18\.00" rx="9\.00"/);
    expect(track).toBeTruthy();
    const rowCentre = Number(track![2]) + 9;
    expect(Number(track![3])).toBeGreaterThanOrEqual(20 * 3);                  // the minimum track the export allows
    const thumb = svg.match(/<circle cx="([\d.]+)" cy="([\d.]+)" r="21\.00" fill="[^"]+" stroke="#C9A46A" stroke-width="6\.00"\/>/);
    expect(thumb).toBeTruthy();
    // The frame writes two decimal places, so these relationships are checked at that resolution.
    expect(Number(thumb![1])).toBeCloseTo(Number(track![1]) + Number(track![3]) / 2, 1);   // the rest position is 50%
    expect(Number(thumb![2])).toBeCloseTo(rowCentre, 1);
    const artwork = svg.match(/<svg x="([\d.]+)" y="([\d.]+)" width="96\.00" height="96\.00"/);
    expect(artwork).toBeTruthy();
    expect(Number(artwork![2])).toBeCloseTo(rowCentre - 48, 1);                // 96 tall, centred on the row
    expect(svg).toContain('fill="#C9A46A"');                                   // the fill and the ring, from the payload
  });

  it('renders the countdown label and remaining time', () => {
    /* The markup form, which is what a document without a typesetter gets. It now carries the same
     * decisions the component and the exported file make: the label upper-cased because the style sheet
     * says so, in the semibold face at 12 on a 16 line box tracked 0.3, and the interval on the card's
     * own axis in the declared weight, with the tabular setting named on the element. A 1080-wide canvas
     * makes one design unit three pixels. */
    const svg = stickerSvg('countdown', {
      label: 'Drop ends',
      endDateTime: new Date(Date.now() + 90000000).toISOString(),
      color: '#C9A46A',
      textColor: '#ffffff',
    });
    expect(svg).toMatch(/<text[^>]*font-weight="600"[^>]*letter-spacing="0\.90">DROP ENDS<\/text>/);
    const labelElement = svg.match(/<text[^>]*>DROP ENDS/)?.[0] ?? '';
    expect(labelElement).not.toContain('font-feature-settings');    // a label is not a number
    // Day-count format `Nd Nh Nm`, centred on the card's axis with the feature the component asks for.
    expect(svg).toMatch(/<text x="270\.00"[^>]*text-anchor="middle"[^>]*font-weight="500"[^>]*letter-spacing="1\.50" font-feature-settings="'tnum' 1">\d+d \d+h \d+m<\/text>/);
    expect(svg).toContain('fill="#C9A46A"');
  });

  it('renders a time sticker instead of dropping the layer', () => {
    const svg = stickerSvg('time', { displayTime: new Date().toISOString(), format: 'time' });
    expect(svg).toContain('<circle'); // clock glyph
    expect(svg).toContain('fill="rgba(0,0,0,0.6)"');
  });

  it('renders a weather sticker instead of dropping the layer', () => {
    const svg = stickerSvg('weather', { temperature: 21, condition: 'Sunny', locationName: 'London', emoji: '☀️' });
    expect(svg).toContain('21° Sunny');
    expect(svg).toContain('London');
    // The condition glyph is the catalogued artwork the composer paints and the
    // device composites, centred on the row at the card's own 20-unit size and
    // inset by the card's own 16-unit padding (`Space.md`, the same value
    // `WEATHER_CARD.paddingX` carries and the same one `WeatherLayerContent`'s
    // `paddingHorizontal` asks for). The frame was insetting it by 12, which made a
    // published weather sticker tighter than the sticker it came from.
    expect(svg).toContain('<svg x="48.00" y="');
    expect(svg).toContain('viewBox="0 0 36 36"');
    expect(svg).not.toContain('☀');
  });

  it('renders a music sticker instead of dropping the layer', () => {
    const svg = stickerSvg('music', { trackName: 'Midnight Run', artistName: 'The Sets' });
    expect(svg).toContain('Midnight Run');
    expect(svg).toContain('The Sets');
    expect(svg).toContain('fill="rgba(0,0,0,0.6)"');
  });

  it('measures the ink a sticker gets when its payload carries none', () => {
    // The hashtag, link and countdown sheets default their ground to `#C9A46A`,
    // and a payload can reach this renderer without ever passing through a sheet.
    // White on that ground is 2.33:1 - visible, but under the 4.5:1 a 12pt label
    // needs - so the default ink is the one measured against the ground, which is
    // the same choice `creator/surfaces/pickers/stickerInk.ts` makes on the
    // device. A published frame and the composer must not disagree about it.
    const hashtag = stickerSvg('hashtag', { tag: 'thryft' });
    expect(hashtag).toContain('fill="#C9A46A"');
    expect(hashtag).toMatch(/<text[^>]*fill="#000000"/);

    const countdown = stickerSvg('countdown', {
      label: 'Drop',
      endDateTime: new Date(Date.now() + 90000000).toISOString(),
    });
    expect(countdown).toContain('fill="#C9A46A"');
    expect(countdown).toMatch(/<text[^>]*fill="#000000"/);

    // An ink the person authored is still drawn as authored.
    const authored = stickerSvg('hashtag', { tag: 'thryft', backgroundColor: '#C9A46A', textColor: '#ffffff' });
    expect(authored).toMatch(/<text[^>]*fill="#ffffff"/);

    // A chip on the media scrim has no measurable ground - a 60% black scrim over
    // a photograph - so it keeps the scrim's own ink, exactly as the canvas pairs
    // `mediaOverlayScrim` with `scrimTextPrimary`.
    const time = stickerSvg('time', { displayTime: new Date().toISOString(), format: 'time' });
    expect(time).toContain('fill="rgba(0,0,0,0.6)"');
    expect(time).toMatch(/<text[^>]*fill="#FFFFFF"/);
  });
});

describe('buildStickerLayerSvg — a sticker with nothing written on it', () => {
  /* The rule the document renderers share: chrome stays, the missing text is
   * nothing - no placeholder words, no formatter failure text, no 'undefined'.
   * The burn-in export declines the same payload by layer kind. */

  it('an empty hashtag draws the mark alone, not the word tag', () => {
    const svg = stickerSvg('hashtag', { tag: '' });
    expect(svg).toMatch(/<text[^>]*>#<\/text>/);
    expect(svg).not.toContain('>tag<');
    expect(svg).not.toContain('undefined');
  });

  it('an empty location draws the pin alone, not the word Location', () => {
    const svg = stickerSvg('location', { placeName: '' });
    expect(svg).toContain('<path');           // pin glyph
    expect(svg).not.toContain('>Location<');
    expect(svg).not.toContain('undefined');
  });

  it('an empty link call to action draws the chain alone', () => {
    const svg = stickerSvg('link', { url: 'https://example.com', ctaText: '' });
    expect(svg).toContain('stroke-linecap="round"');   // the chain glyph's strokes
    expect(svg).not.toContain('>Link<');
    expect(svg).not.toContain('undefined');
  });

  it('an unparseable time draws the clock alone, never the words Invalid Date', () => {
    const svg = stickerSvg('time', { displayTime: 'not-a-time', format: 'time' });
    expect(svg).toContain('<circle');         // clock glyph
    expect(svg).not.toContain('Invalid');
  });

  it('a stored label is drawn verbatim, whatever the host locale', () => {
    const svg = stickerSvg('time', { displayTime: '2026-10-24T09:41:00.000Z', format: 'time', label: '9:41 AM' });
    expect(svg).toContain('>9:41 AM<');
  });

  it('a vote sticker with no question draws no invented title', () => {
    const svg = stickerSvg('vote', {
      question: '',
      options: [{ id: 'a', label: 'Tea' }, { id: 'b', label: 'Coffee' }],
    });
    expect(svg).toContain('Tea');
    expect(svg).not.toMatch(/>(Vote|Poll)</);
    expect(svg).not.toContain('undefined');
  });

  it('a quiz, a question card, a countdown, a music tile, a product card and a mention draw no invented words', () => {
    expect(stickerSvg('quiz', { question: '', options: [{ id: 'a', label: 'Paris' }, { id: 'b', label: 'Rome' }] }))
      .not.toContain('>Quiz<');
    expect(stickerSvg('question', { prompt: '', placeholder: 'Type something...' })).not.toContain('Ask me');
    expect(stickerSvg('countdown', { label: '', endDateTime: new Date(Date.now() + 60000).toISOString() }))
      .not.toContain('>Countdown<');
    expect(stickerSvg('music', { trackName: '', artistName: 'The Sets' })).not.toContain('>Track<');
    const product = stickerSvg('product', { listingId: 'l_1', snapshotTitle: '', snapshotPriceGbp: 85 });
    expect(product).toContain('£85');
    expect(product).not.toContain('>Listing<');
    expect(stickerSvg('mention', { username: '' })).toMatch(/<text[^>]*>@<\/text>/);
  });

  it('a weather sticker with no temperature draws the condition alone, never "° " or "NaN°"', () => {
    const svg = stickerSvg('weather', { condition: 'Rainy', locationName: '' });
    expect(svg).toContain('>Rainy<');
    expect(svg).not.toContain('NaN');
    expect(svg).not.toMatch(/°[^0-9]*Rainy/);
  });
});

// ---------------------------------------------------------------------------
//
// The listing sticker. `ProductLayerContent.tsx` paints one of three shapes
// depending on what the payload carries, and the device export now draws all
// three; this is the third renderer, so it is the one place the three can still
// disagree. These cases hold the shape decisions, the availability inks and the
// photo the author can put in the payload — including that the embedded photo
// survives the rasteriser, which is checked by reading the pixels back.

describe('buildStickerLayerSvg — the listing sticker', () => {
  const LISTING = { listingId: 'l_1', snapshotTitle: 'Wool overshirt', snapshotPriceGbp: 85 };

  function listingSvg(payload: Record<string, unknown>, photo: Buffer | null): string {
    const buffer = buildStickerLayerSvg(stickerLayer('product', payload), 1080, 1350, photo);
    expect(buffer).not.toBeNull();
    return buffer!.toString('utf8');
  }

  /** A real PNG, made the way every other image in these tests is made. */
  async function flatPhoto(width = 40, height = 40): Promise<Buffer> {
    return sharp(Buffer.from(
      `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">` +
      `<rect width="${width}" height="${height}" fill="#ff0000"/></svg>`,
    )).png().toBuffer();
  }

  it('stacks the price under the title instead of setting it beside the title', () => {
    const svg = listingSvg({ ...LISTING, availability: 'active' }, null);
    expect(svg).toContain('fill="#141414"');
    // The attribute list on a label is not pinned: the frame sets it with the tracking the
    // document's style carries (`letter-spacing`), and what these assertions hold is the size, the
    // ink, the word and the order of the blocks.
    const title = /<text x="([\d.]+)" y="([\d.]+)"[^>]*font-size="36" fill="#FFFFFF"[^>]*>Wool overshirt<\/text>/.exec(svg);
    const price = /<text x="([\d+.-]+)" y="([\d+.-]+)"[^>]*font-size="45" fill="(#[0-9A-Fa-f]{6})"[^>]*>£85<\/text>/.exec(svg);
    expect(title).not.toBeNull();
    expect(price).not.toBeNull();
    // `ProductLayerContent.tsx:85-93` is a column: the glyph-and-title row, then
    // the price at `overlayPrice`'s own 15/20 — 45 canvas pt at this scale, not
    // the label's 36. A single row carrying all three priced the listing in the
    // wrong type and put the amount where the author sees it below the title.
    expect(price![3]).toBe('#F4F0E8');
    expect(Number(price![2])).toBeGreaterThan(Number(title![2]));
  });

  it('prices a sold listing in danger text and a deleted one in muted ink', () => {
    // Both words are drawn, by both renderers, in the ink the component pairs
    // with each state (`:43,70,90`) rather than in brand.
    const sold = listingSvg({ ...LISTING, availability: 'sold' }, null);
    expect(sold).toMatch(/font-size="45" fill="#EF6461"[^>]*>SOLD<\/text>/);
    const deleted = listingSvg({ ...LISTING, availability: 'deleted' }, null);
    expect(deleted).toMatch(/font-size="45" fill="#8C8C8C"[^>]*>UNAVAILABLE<\/text>/);
    const active = listingSvg({ ...LISTING, availability: 'active' }, null);
    expect(active).toMatch(/font-size="45" fill="#F4F0E8"[^>]*>£85<\/text>/);
  });

  it('prices a listing in the currency the amount is stored in, pence included', () => {
    /* `snapshotPriceGbp` is GBP - `layers.ts:262` names it, `lib/moneyFormat.ts:4` stores the column
     * as NUMERIC(18,4) - and the amounts really do have pence (`routes/verificationRecords.test.ts:1490`
     * holds 3.49). Until this the frame printed `amount.toFixed(0)`, so a £3.49 listing was published
     * as £3: a price nobody recognises, on an image the author cannot go back and edit. The frame now
     * uses the same rule the composer and the exported file use (`stickerListingPriceText` here,
     * `listingPriceText` in `stickerCardGeometry.ts`): the currency the amount is denominated in,
     * pence only when the amount has them, the whole part grouped as that currency groups it. */
    const pence = listingSvg({ listingId: 'l_3', snapshotTitle: 'Ceramic mug', snapshotPriceGbp: 3.49, availability: 'active' }, null);
    expect(pence).toContain('>£3.49</text>');
    expect(pence).not.toContain('>£3</text>');
    const grouped = listingSvg({ listingId: 'l_4', snapshotTitle: 'Tailored coat', snapshotPriceGbp: 1234.75, availability: 'active' }, null);
    expect(grouped).toContain('>£1,234.75</text>');
    const whole = listingSvg({ ...LISTING, availability: 'active' }, null);
    expect(whole).toContain('>£85</text>');
    expect(whole).not.toContain('£85.00');
    // A listing with no amount, and one whose amount cannot be money, both draw nothing.
    const none = listingSvg({ listingId: 'l_5', snapshotTitle: 'No price', availability: 'active' }, null);
    expect(none).not.toContain('£');
    const negative = listingSvg({ listingId: 'l_6', snapshotTitle: 'Negative', snapshotPriceGbp: -4, availability: 'active' }, null);
    expect(negative).not.toContain('£-');
    expect(negative).not.toContain('>£4<');
  });

  it('sets its money in tabular figures and its words in ordinary ones', () => {
    /* Tabular figures are a property of money in this design system, not a flourish: `typography.v2.ts:279-283`
     * names `priceHero`, `priceList` and `numericMeta` as the roles that must carry
     * `fontVariant: ['tabular-nums']`, and `layerContentShared.ts:83-88` carries that into the price the
     * composer draws (`ProductLayerContent.tsx:58`). A frame that measures an amount with proportional
     * advances and draws it on a digit column reserves a room the line does not need - and centring a
     * price inside a pill is centring on the wrong width. Here the measurement and the drawing take the
     * same setting, and a title, being a sentence rather than a quantity, keeps the ordinary figures.
     * The countdown's readout is pinned the same way further down this file. */
    const moneyPayload = {
      listingId: 'l_7', snapshotTitle: 'Wool overshirt', snapshotPriceGbp: 1234.75, availability: 'active',
    };

    // The markup form carries the feature on the line itself, and only on the amount.
    const markup = listingSvg({ ...moneyPayload }, null);
    const price = markup.match(/<text [^>]*>£1,234\.75<\/text>/)?.[0] ?? '';
    const titleLine = markup.match(/<text [^>]*>Wool overshirt<\/text>/)?.[0] ?? '';
    expect(price).toContain('font-feature-settings="\'tnum\' 1"');
    expect(titleLine).not.toContain('font-feature-settings');

    // The room the price is centred in comes from the tabular measurement - every digit at the widest
    // digit the face publishes - not from the advances these particular glyphs happen to have.
    const tracked = 0.15 * 3;
    const tabular = stickerTextWidth('£1,234.75', 'Inter_400Regular', 45, tracked, { tabularFigures: true });
    const proportional = stickerTextWidth('£1,234.75', 'Inter_400Regular', 45, tracked);
    expect(tabular).not.toBeNull();
    expect(proportional).not.toBeNull();
    expect(tabular!).toBeGreaterThan(proportional!);
    // The frame centres the amount on the pill it drew, in that pill's own coordinates: the surface
    // rect carries the width the price block decided, and the amount sits in the middle of it.
    const surface = Number(/<rect width="([\d.]+)"[^>]*fill="#141414"/.exec(markup)?.[1] ?? '0');
    const drawnX = Number(/<text x="([\d.]+)"[^>]*>£1,234\.75<\/text>/.exec(markup)![1]);
    expect(surface).toBeGreaterThan(0);
    expect(drawnX).toBeCloseTo((surface - (tabular! + 0.5)) / 2, 2);
    // Had the room come from the proportional advances, the same centring would land elsewhere.
    expect(drawnX).not.toBeCloseTo((surface - (proportional! + 0.5)) / 2, 2);

    // The typeset form carries it on the run, which is the path that reaches a real OpenType feature.
    const runs: StickerTextRun[] = [];
    const typed = buildStickerLayerSvg(stickerLayer('product', { ...moneyPayload }), 1080, 1350, null, runs);
    expect(typed).not.toBeNull();
    const money = runs.filter((r) => r.text === '£1,234.75');
    expect(money).toHaveLength(1);
    expect(money[0].tabularFigures).toBe(true);
    expect(runs.every((r) => r.text !== 'Wool overshirt' || !r.tabularFigures)).toBe(true);

    // A sold listing paints the word that stands in for an amount, and a word is not money.
    const soldRuns: StickerTextRun[] = [];
    const sold = buildStickerLayerSvg(stickerLayer('product', { ...moneyPayload, availability: 'sold' }), 1080, 1350, null, soldRuns);
    expect(sold).not.toBeNull();
    expect(soldRuns.some((r) => r.text === 'SOLD')).toBe(true);
    expect(soldRuns.some((r) => r.tabularFigures === true)).toBe(false);
  });

  it('shows no price on a sold hotspot, where the other two shapes show SOLD', () => {
    const hotspot = { listingId: 'l_2', hotspotLabel: 'the collar', snapshotPriceGbp: 85 };
    const open = listingSvg({ ...hotspot, availability: 'active' }, null);
    expect(open).toContain('<circle');
    expect(open).toContain('the collar');
    expect(open).toContain('>£85</text>');
    const sold = listingSvg({ ...hotspot, availability: 'sold' }, null);
    // `:69` gates this shape's price on `!isSold`. The strip at `:43` and the
    // block at `:89` both replace the amount with SOLD; a hotspot has nothing to
    // put in its place, because the label is the hotspot and not the listing.
    expect(sold).toContain('the collar');
    expect(sold).not.toContain('SOLD');
    expect(sold).not.toContain('£85');
  });

  it('draws the listing photo as the sticker, with the strip over its bottom edge', async () => {
    const photo = await flatPhoto();
    const svg = listingSvg({ ...LISTING, availability: 'sold', snapshotImageUrl: 'https://cdn.example.com/listing.jpg' }, photo);
    expect(svg).toContain('xlink:href="data:image/png;base64,');
    // `contentFit="cover"` on the same bytes is `slice`, not `meet`: the photo
    // fills the box and the overflow is cropped, exactly as `coverSrcRect`
    // crops it for the device export.
    expect(svg).toContain('preserveAspectRatio="xMidYMid slice"');
    // The rounded ground the component clips with (`:99-101`), applied to the
    // image, the strip and the badge alike — so the strip's lower corners are
    // cut by it and its upper corners are not, which is what `overflow: hidden`
    // does to a block anchored at the bottom edge.
    expect(svg).toContain('<clipPath id="photo"><rect width="540" height="405" rx="24.00"/></clipPath>');
    expect(svg).toContain('<g clip-path="url(#photo)">');
    expect(svg).toContain('fill="rgba(0,0,0,0.55)"');
    // The label on a fixed dark ground is the scrim's own ink, the same pairing
    // the badge below it and the music chip above it use - not the theme's text
    // colour, which is near-black in the light theme.
    expect(svg).toMatch(/font-size="36" fill="#FFFFFF"[^>]*>Wool overshirt<\/text>/);
    // The badge in the corner, filled with the one marketplace colour both
    // published themes publish identically, and its word in the scrim's own ink.
    expect(svg).toContain('fill="#9b0202"');
    // The badge's word is the meta weight at the label's 12 in the scrim's own
    // ink - the same pairing `:48-52` uses for a badge sitting on a photo.
    expect(svg).toMatch(/font-size="36" fill="#FFFFFF" font-weight="500"[^>]*>SOLD<\/text>/);
    // No surface and no edge: the photo is the frame.
    expect(svg).not.toContain('fill="#141414"');
  });

  it('rasterises the embedded photo and the strip over it to real pixels', async () => {
    const photo = await flatPhoto();
    // A 360-wide canvas makes one design unit one pixel, so the coordinates
    // below are the same numbers the layout computes.
    const buffer = buildStickerLayerSvg(
      stickerLayer('product', { ...LISTING, availability: 'active', snapshotImageUrl: 'https://cdn.example.com/listing.jpg' }),
      360, 450, photo,
    );
    expect(buffer).not.toBeNull();
    const raster = sharp(buffer!);
    const meta = await raster.metadata();
    expect(meta.width).toBe(180);
    expect(meta.height).toBe(135);
    const { data, info } = await sharp(buffer!).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const pixelAt = (x: number, y: number): [number, number, number] => {
      const i = (y * info.width + x) * info.channels;
      return [data[i], data[i + 1], data[i + 2]];
    };
    const [photoR, photoG, photoB] = pixelAt(90, 40);
    expect(photoR).toBeGreaterThan(200);
    expect(photoG).toBeLessThan(40);
    expect(photoB).toBeLessThan(40);
    // Over the strip the same red is dimmed by 55% of black and nothing else
    // changes: the strip is drawn over the photo, not instead of it.
    const [stripR, stripG, stripB] = pixelAt(90, 120);
    expect(stripR).toBeGreaterThan(70);
    expect(stripR).toBeLessThan(170);
    expect(stripG).toBeLessThan(40);
    expect(stripB).toBeLessThan(40);
  });

  describe('a listing sticker sets its words in the face the document carries', () => {
    /* An SVG `<text>` element reaches a font only through the deployment's font configuration, and
     * none of the faces this API bundles are in it - a bundled `@font-face` and a family name that
     * resolves to nothing rasterise identically. A listing's title, its price and its SOLD badge are
     * the words a shopper reads as product information, drawn until now in whatever the host has
     * installed. These cases are the drawn form of that claim: the chrome is asked for without its
     * text, the runs come back typed with the regions the card reserved, and the composited pixels
     * have to put their ink where those regions are. */
    const photoLayer = () => stickerLayer('product', {
      ...LISTING,
      availability: 'active',
      snapshotImageUrl: 'https://cdn.example.com/listing.jpg',
    });

    it('hands its words over as runs instead of drawing them into the chrome', async () => {
      const photo = await flatPhoto();
      const runs: StickerTextRun[] = [];
      const chrome = buildStickerLayerSvg(photoLayer(), 360, 450, photo, runs);
      expect(chrome).not.toBeNull();
      expect(chrome!.toString('utf8')).not.toContain('<text');
      // The photo and the strip are still there; only the words moved.
      expect(chrome!.toString('utf8')).toContain('xlink:href="data:image/png;base64,');
      expect(chrome!.toString('utf8')).toContain('fill="rgba(0,0,0,0.55)"');
      expect(runs.length).toBeGreaterThanOrEqual(2);
      for (const run of runs) {
        expect(run.maxWidth).toBeGreaterThan(0);
        expect(run.lineBoxHeight).toBeGreaterThan(run.sizePx);
        // A region the card allocated cannot extend past the sticker it is drawn on.
        expect(run.x + run.maxWidth).toBeLessThanOrEqual(180);
      }
    });

    it('draws those words inside the regions the card reserved for them', async () => {
      const photo = await flatPhoto();
      const runs: StickerTextRun[] = [];
      const chrome = buildStickerLayerSvg(photoLayer(), 360, 450, photo, runs);
      expect(chrome).not.toBeNull();
      const composed = await compositeStickerText(chrome!, runs);
      const meta = await sharp(composed).metadata();
      // Setting words onto a sticker cannot make the sticker bigger.
      expect(meta.width).toBe(180);
      expect(meta.height).toBe(135);

      const { data, info } = await sharp(composed).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const luminanceAt = (x: number, y: number): number => {
        const i = (y * info.width + x) * info.channels;
        return (data[i] + data[i + 1] + data[i + 2]) / 3;
      };
      /* This fixture is a flat red photo under a 55% black strip, so every light pixel in the
       * result is an inked glyph. The boxes are the runs' own regions - the x the card gave the
       * line, the width it left it, and the line box it was centred on - widened by a pixel for
       * antialiasing. Nothing here is a coordinate this test invented. */
      const regions = runs.map((run) => ({
        left: Math.floor(run.align === 'center' ? run.x - run.maxWidth / 2 : run.x) - 1,
        right: Math.ceil(run.align === 'center' ? run.x + run.maxWidth / 2 : run.x + run.maxWidth) + 1,
        top: Math.floor(run.lineBoxCentreY - run.lineBoxHeight / 2) - 1,
        bottom: Math.ceil(run.lineBoxCentreY + run.lineBoxHeight / 2) + 1,
      }));
      let inked = 0;
      const stray: { x: number; y: number }[] = [];
      for (let y = 0; y < info.height; y += 1) {
        for (let x = 0; x < info.width; x += 1) {
          if (luminanceAt(x, y) < 150) continue;
          inked += 1;
          if (!regions.some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)) {
            stray.push({ x, y });
          }
        }
      }
      expect(inked).toBeGreaterThan(40);
      expect(stray).toEqual([]);
    });
  });
});

describe('the frame measures its words against the face the API ships', () => {
  /* The parser in `stickerTextMetrics.ts` reads the advances out of the same TTF the API
   * bundles and the same renderer typesets published text with. Pango is the judge: set the
   * words through `sharp`'s text operator with that fontfile and the width it lays out is
   * the width the frame must believe. If the parser were reading the wrong table, or the
   * wrong cmap subtable, this is where it would show. */
  const fontfile = fileURLToPath(new URL('../../assets/creator-fonts/Inter_400Regular.ttf', import.meta.url));

  it('agrees with the rasteriser about how wide a line of words is', async () => {
    const words = 'Midnight Run';
    const size = 36;
    const { info } = await sharp({ text: { text: words, font: 'Inter 36', fontfile, rgba: true } })
      .png().toBuffer({ resolveWithObject: true });
    const measured = stickerTextWidth(words, 'Inter_400Regular', size);
    expect(measured).not.toBeNull();
    /* The published width is the *shaped* line: the shaper applies the face's own kerning on top
     * of the advances it publishes, and Inter kerns this string tighter than its raw advances.
     * So the measurement reserves a little more room than the face needs - it cuts a word early
     * rather than letting a line overflow the region the card gave it - and it is within the
     * shaping slack of what the renderer actually lays out. The constant it replaces is not: it is
     * 14% wider than the same line, with no measurement behind it. */
    expect(measured!).toBeGreaterThan(info.width);
    expect(measured! - info.width).toBeLessThanOrEqual(info.width * 0.03);
    expect(Math.abs(words.length * size * 0.58 - info.width)).toBeGreaterThan(info.width * 0.1);
  });

  it('prices the words it draws by the face they are set in, not by their length', () => {
    // Two strings of the same length, drawn at the same size: capitals are wider than
    // lowercase, which no per-character constant can express.
    const upper = stickerTextWidth('SOLD', 'Inter_400Regular', 36)!;
    const lower = stickerTextWidth('sold', 'Inter_400Regular', 36)!;
    expect(upper).toBeGreaterThan(lower * 1.2);
  });

  it('cuts a long line to the room a card reserves, at a word boundary, with one ellipsis', () => {
    const text = 'Bournemouth Beachfront Promenade By The Pier';
    const cut = fitStickerText(text, 'Inter_400Regular', 36, 360);
    expect(cut).not.toBe(text);
    expect(cut.endsWith('…')).toBe(true);
    expect(cut.startsWith('Bournemouth')).toBe(true);
    expect(cut).not.toMatch(/\s…$/); // the ellipsis is not hung on a trailing space
    expect(stickerTextWidth(cut, 'Inter_400Regular', 36)!).toBeLessThanOrEqual(360);
    expect(fitStickerText('Sunny', 'Inter_400Regular', 36, 360)).toBe('Sunny');
  });
});

describe('buildStickerLayerSvg — a card keeps its words inside itself', () => {
  /* The weather card gives its two lines the space between the condition glyph's
   * advance and the padding that closes the pill; the music card gives its two lines
   * the space up to the play control's own edge. Both are now measured against the
   * face the document is authored in, so a line that does not fit is cut the way the
   * canvas and the device export cut it - at a word, with the same ellipsis - and the
   * clip stays as the bound for whatever face the deployment resolves its text in.
   */
  function regionRight(svg: string, id: string): number {
    const m = new RegExp(`<clipPath id="${id}"><rect x="([\\d.]+)" y="0\\.00" width="([\\d.]+)"`).exec(svg);
    expect(m).not.toBeNull();
    return Number(m![1]) + Number(m![2]);
  }

  it('cuts a long place name to the weather card and says so with an ellipsis', () => {
    const locationName = 'Bournemouth Beachfront Promenade By The Pier';
    const svg = stickerSvg('weather', { temperature: 21, condition: 'Sunny', emoji: '☀️', locationName });
    expect(svg).toContain('<g clip-path="url(#weather-text)">');
    // 16 units of the card's own padding close the pill on a 540-unit card at
    // 3 units per point.
    expect(regionRight(svg, 'weather-text')).toBeLessThanOrEqual(540 - 16 * 3);
    // The line the author typed is longer than the card can hold, and the frame says so
    // the way the composer does rather than sawing through a letter: the whole string is
    // gone, the words that fit are kept, and one ellipsis closes the line.
    expect(svg).not.toContain(locationName);
    expect(svg).toContain('Bournemouth');
    expect(svg).toContain('…</text>');
    // The temperature and the condition still read in full: the short line is untouched.
    expect(svg).toContain('21° Sunny</text>');
  });

  it('stops a long track name short of the play control, at a word', () => {
    const trackName = 'An Impossibly Long Track Name To Fit On One Line';
    const svg = stickerSvg('music', { trackName, artistName: 'The Long Way Around' });
    expect(svg).toContain('<g clip-path="url(#music-text)">');
    const control = /<circle cx="([\d.]+)" cy="[\d.]+" r="([\d.]+)"/.exec(svg);
    expect(control).not.toBeNull();
    expect(regionRight(svg, 'music-text')).toBeLessThanOrEqual(Number(control![1]) - Number(control![2]));
    expect(svg).not.toContain(trackName);
    expect(svg).not.toContain('The Long Way Around');
    // Both lines are cut, so both close with the ellipsis; neither is dropped. 'Impossibly'
    // alone is wider than the room left beside the play control, so the card keeps the first
    // word and says the rest is longer - which is what the composer does with the same words.
    expect(svg.split('…</text>').length - 1).toBe(2);
    expect(svg).toContain('>An…</text>');
    expect(svg).toContain('>The Long…</text>');
  });

  describe('a card or chip sets its words in the face the document carries', () => {
    /* The same contract as the listing card, on the cards and chips whose words are whatever an
     * author typed - a place, a track, a caption, a tag, a call to action. The chrome is asked for
     * without its words, the runs carry the
     * regions the card reserved for them, and the composited frame may only differ from its chrome
     * reserved for them, and the composited frame may only differ from its chrome *inside* those
     * regions: everywhere else the two images are the same pixels, which is what keeps a condition
     * glyph or a play control exactly where the card put it. A 360-wide canvas makes one design
     * unit one pixel, so the regions below are the numbers the layout computes. */
    interface Frame { data: Buffer; width: number; height: number; channels: number }

    function rawFrame(buffer: Buffer): Promise<Frame> {
      return sharp(buffer).removeAlpha().raw().toBuffer({ resolveWithObject: true })
        .then(({ data, info }) => ({ data, width: info.width, height: info.height, channels: info.channels }));
    }

    /**
     * The ink a composited image carries in one band of rows: the span between the first and last column
     * that differs from a column the card leaves empty. The chrome these cases composite is flat inside
     * its own edges, so what differs inside a band is the ink the run put there - measured, not inferred.
     */
    function inkSpan(frame: Frame, top: number, bottom: number, threshold = 40): { first: number; last: number } | null {
      const step = frame.channels;
      const differs = (a: number, b: number): boolean => Math.max(
        Math.abs(frame.data[a] - frame.data[b]),
        Math.abs(frame.data[a + 1] - frame.data[b + 1]),
        Math.abs(frame.data[a + 2] - frame.data[b + 2]),
      ) > threshold;
      let first = -1;
      let last = -1;
      for (let x = 6; x < frame.width - 6; x += 1) {
        for (let y = Math.max(0, top); y < Math.min(frame.height, bottom); y += 1) {
          if (differs((y * frame.width + x) * step, (y * frame.width + 3) * step)) {
            if (first < 0) first = x;
            last = x;
            break;
          }
        }
      }
      return first < 0 ? null : { first, last };
    }

    async function compositeCard(
      type: 'weather' | 'music' | 'look' | 'location' | 'hashtag' | 'vote' | 'quiz' | 'question' | 'countdown' | 'mention' | 'emojiSlider',
      payload: Record<string, unknown>,
      over: Record<string, unknown> = {},
    ) {
      const runs: StickerTextRun[] = [];
      const chrome = buildStickerLayerSvg(stickerLayer(type, payload, over), 360, 450, null, runs);
      expect(chrome).not.toBeNull();
      const composed = await compositeStickerText(chrome!, runs);
      const before = await rawFrame(chrome!);
      const after = await rawFrame(composed);
      return { runs, before, after };
    }

    function regionsOf(runs: readonly StickerTextRun[]) {
      return runs.map((run) => ({
        left: Math.floor(run.align === 'center' ? run.x - run.maxWidth / 2 : run.x) - 1,
        right: Math.ceil(run.align === 'center' ? run.x + run.maxWidth / 2 : run.x + run.maxWidth) + 1,
        top: Math.floor(run.lineBoxCentreY - run.lineBoxHeight / 2) - 1,
        bottom: Math.ceil(run.lineBoxCentreY + run.lineBoxHeight / 2) + 1,
      }));
    }

    function paintChanges(before: Frame, after: Frame, regions: ReturnType<typeof regionsOf>) {
      expect(after.width).toBe(before.width);
      expect(after.height).toBe(before.height);
      let painted = 0;
      const outside: { x: number; y: number }[] = [];
      for (let y = 0; y < after.height; y += 1) {
        for (let x = 0; x < after.width; x += 1) {
          const i = (y * after.width + x) * after.channels;
          const delta = Math.max(
            Math.abs(after.data[i] - before.data[i]),
            Math.abs(after.data[i + 1] - before.data[i + 1]),
            Math.abs(after.data[i + 2] - before.data[i + 2]),
          );
          if (delta <= 1) continue;
          painted += 1;
          if (!regions.some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)) {
            outside.push({ x, y });
          }
        }
      }
      return { painted, outside };
    }

    it('draws a weather card’s words only in the room its row leaves them', async () => {
      const locationName = 'Bournemouth Beachfront Promenade By The Pier';
      const { runs, before, after } = await compositeCard('weather', {
        temperature: 21, condition: 'Sunny', emoji: '☀️', locationName,
      });
      expect(runs.length).toBe(2);
      const words = runs.map((run) => run.text);
      // The line that fits is kept whole; the line the author typed too long is cut at a word.
      expect(words).toContain('21° Sunny');
      expect(words.some((text) => text.startsWith('Bournemouth') && text.endsWith('…'))).toBe(true);
      for (const run of runs) {
        expect(run.lineBoxHeight).toBe(16);
        /* The room and the drawing are the same measurement, and the measurement is the one the
         * component asks for: `WeatherLayerContent.tsx:25,29` writes a family and a size on a plain
         * style object and no letter spacing, so these words carry none, and the region they are given
         * ends at the card's own inset on one side and at the condition glyph's own room on the other.
         * Before this the frame tracked them at the meta role's 0.15 and reserved 0.15 per glyph for
         * words no style had asked to be tracked - a wider cut than the one the composer makes. */
        expect(run.letterSpacingPx).toBe(0);
        expect(run.maxWidth).toBeCloseTo(before.width - 16 - (16 + 20 + 8), 6);   // insets, glyph, gap
      }
      const { painted, outside } = paintChanges(before, after, regionsOf(runs));
      expect(painted).toBeGreaterThan(40);
      expect(outside).toEqual([]);
    });

    it('paints a track and its artist up to the play control, and nowhere else', async () => {
      const { runs, before, after } = await compositeCard('music', {
        trackName: 'An Impossibly Long Track Name To Fit On One Line',
        artistName: 'The Long Way Around',
      });
      expect(runs.length).toBe(2);
      // Both lines are longer than the room between the artwork tile and the control's own edge,
      // so both are cut - and the control stays out of the regions the words were given.
      for (const run of runs) {
        expect(run.text.endsWith('…')).toBe(true);
        expect(run.lineBoxHeight).toBe(16);
        // `MusicLayerContent.tsx:56,60` names a family and a size and no letter spacing, so the cut is
        // made in untracked metrics - the same cut the composer and the exported file make.
        expect(run.letterSpacingPx).toBe(0);
      }
      const { painted, outside } = paintChanges(before, after, regionsOf(runs));
      expect(painted).toBeGreaterThan(40);
      expect(outside).toEqual([]);
    });

    it('keeps a look caption inside the pill that carries it', async () => {
      const caption = 'A whole rack of winter coats and the boots that go with them';
      const { runs, before, after } = await compositeCard('look', { snapshotCaption: caption });
      expect(runs.length).toBe(1);
      const [run] = runs;
      // The caption is author text longer than the pill can hold, so it is cut at a word - which
      // is what the composer and the exported file do and the frame, centring a row on an
      // estimated width, did not.
      expect(run.text).not.toBe(caption);
      expect(run.text.endsWith('…')).toBe(true);
      // This label *is* the meta role - `LookLayerContent.tsx:17` applies `overlayLabel` and overrides
      // only the family - so it keeps the tracking that role carries, and the room it is cut to is a
      // tracked room. That is the other half of the rule the two cases above check.
      expect(run.letterSpacingPx).toBeCloseTo(0.15, 6);
      // The region runs from where the row places the caption to the card's own inset: the glyph
      // sits inside the insets and the caption may not cross the far one.
      expect(run.x).toBeGreaterThanOrEqual(8);
      expect(run.x + run.maxWidth).toBeLessThanOrEqual(before.width - 8);
      const { painted, outside } = paintChanges(before, after, regionsOf(runs));
      expect(painted).toBeGreaterThan(40);
      expect(outside).toEqual([]);
    });

    it('keeps a long place name inside the location chip that names it', async () => {
      const placeName = 'Kamakura Beachside Vintage Market Annex Two';
      const { runs, before, after } = await compositeCard('location', { placeName });
      expect(runs.length).toBe(1);
      const [run] = runs;
      expect(run.text).not.toBe(placeName);
      expect(run.text.endsWith('…')).toBe(true);
      // The chip's own insets bound the row: the pin sits inside them and the name may not cross
      // the far one. `LocationLayerContent.tsx:24` names a family and a size and no letter spacing,
      // so the room the chip reserves for the name is measured with none - and the name it drew fills
      // that room glyph for glyph, which is what the two measurements either side of it show. A
      // tracked reservation leaves 5.6px of the room empty and cuts a shorter place name than the
      // composer draws.
      expect(run.x).toBeGreaterThanOrEqual(12);
      expect(run.x + run.maxWidth).toBeLessThanOrEqual(before.width - 12);
      expect(run.letterSpacingPx).toBe(0);
      const measured = stickerTextWidth(run.text, 'Inter_400Regular', 12, 0)!;
      expect(measured).toBeLessThanOrEqual(run.maxWidth);
      expect(run.maxWidth - measured).toBeLessThan(2);
      const { painted, outside } = paintChanges(before, after, regionsOf(runs));
      expect(painted).toBeGreaterThan(40);
      expect(outside).toEqual([]);
    });

    /* A label a component names and a role a component applies are two different things, and this
     * frame has to tell them apart. `HashtagLayerContent.tsx:20` writes `fontFamily` and `fontSize`
     * onto a plain object and nothing else, so the tag carries no tracking and the room reserved for
     * it is measured with none. `LookLayerContent.tsx:17` applies `overlayLabel` and overrides only
     * the family, so the caption keeps the meta role's own 0.15. eBay draws the same distinction in
     * its navigation rail: it copies the design system's `TextStyle` for a label and names the fields
     * it wants - `caption.spanStyle.fontSize`, `signal1.spanStyle.letterSpacing` - leaving every other
     * argument of the copy at its default (`NavigationRailKt`, read out of eBay's `base.apk`). */
    it('draws a label the component named at the tracking it named, and a role at the one it carries', async () => {
      const { runs: tagRuns } = await compositeCard('hashtag', { tag: 'workweardenimandotherthings' });
      expect(tagRuns.length).toBe(1);
      expect(tagRuns[0].letterSpacingPx).toBe(0);

      const { runs: captionRuns } = await compositeCard('look', { snapshotCaption: 'A rack of winter coats' });
      expect(captionRuns.length).toBe(1);
      expect(captionRuns[0].letterSpacingPx).toBeCloseTo(0.15, 6);   // the role is applied whole
    });

    it('draws a long tag inside a hashtag chip that has no glyph to make room for', async () => {
      const tag = 'secondhanddenimandworkwearfromthe1990s';
      const { runs, before, after } = await compositeCard('hashtag', { tag });
      expect(runs.length).toBe(1);
      const [run] = runs;
      // One word longer than the chip is cut through the word, not left to run past the pill: the
      // same cut the composer's Text makes and the exported chip draws.
      expect(run.text).not.toBe(`#${tag}`);
      expect(run.text.startsWith('#')).toBe(true);
      expect(run.text.endsWith('…')).toBe(true);
      expect(run.letterSpacingPx).toBe(0);              // `HashtagLayerContent.tsx:20` names no tracking
      expect(run.x).toBeGreaterThanOrEqual(12);
      expect(run.x + run.maxWidth).toBeLessThanOrEqual(before.width - 12);
      const { painted, outside } = paintChanges(before, after, regionsOf(runs));
      expect(painted).toBeGreaterThan(40);
      expect(outside).toEqual([]);
    });

    it('draws a chip no smaller than the insets and the line box it carries', async () => {
      /* `HASHTAG_CHIP.minWidth: 80` is `HashtagLayerContent.tsx:19`, and the pill's height is
       * `CHIP_GEOMETRY.paddingY` twice around the meta line box. `stickerChipRenderer.ts:89-90` applies
       * both floors to the box the document names; the frame has to apply the same pair, or it
       * publishes a chip smaller than the one the person placed, with the tag running past its edge.
       * A 360-wide canvas makes one design unit one pixel. */
      const authored = { width: 0.15, height: 0.02 };   // 54 x 9 canvas px: below both floors
      const { runs, before, after } = await compositeCard('hashtag', { tag: 'denim' }, authored);
      expect(before.width).toBe(80);
      expect(before.height).toBe(32);
      const ground = (x: number, y: number): number[] => {
        const offset = (y * before.width + x) * before.channels;
        return [before.data[offset], before.data[offset + 1], before.data[offset + 2]];
      };
      // A point past the box the document names carries the chip's own ground: the pill really is the
      // width the frame was drawn at, which is the only way the words can be centred in it.
      const [red, green, blue] = ground(70, 16);
      expect(red).toBeGreaterThan(190);
      expect(green).toBeGreaterThan(140);
      expect(blue).toBeGreaterThan(80);
      expect(after.width).toBe(before.width);
      expect(after.height).toBe(before.height);
      expect(runs.length).toBe(1);
      const [run] = runs;
      // The tag fits the wider chip, so it is drawn whole, inside the chip's own insets.
      expect(run.text).toBe('#denim');
      expect(run.x).toBeGreaterThanOrEqual(12);
      expect(run.x + run.maxWidth).toBeLessThanOrEqual(before.width - 12);
      const { outside } = paintChanges(before, after, regionsOf(runs));
      expect(outside).toEqual([]);
    });

    it('draws a card at least as tall as the two lines it sets, on the leading the card declares', async () => {
      /* `WEATHER_CARD` declares every part this card draws - a 20-unit condition glyph, two meta lines
       * in 16-unit boxes, the 2-unit gap between them, its own 12-unit vertical insets and a minimum
       * width of 120 - and `stickerCardRenderer.ts:905-906` gives the exported card the larger of the
       * authored box and that content. The frame took the authored box as it came, so a card shrunk in
       * the composer was published shorter than the two lines it was already drawing, on a leading of
       * 14.6 where the document says 18. A 360-wide canvas makes one design unit one pixel. */
      const authored = { width: 0.1, height: 0.02 };   // 36 x 9 canvas px: below both floors
      const { runs, before, after } = await compositeCard('weather', {
        temperature: 21, condition: 'Sunny', locationName: 'Lisbon',
      }, authored);
      expect(before.width).toBe(120);                    // WEATHER_CARD.minWidth
      expect(before.height).toBe(58);                    // 2 * paddingY + max(20, 16 + textGap 2 + 16)
      expect(after.width).toBe(before.width);
      expect(after.height).toBe(before.height);
      expect(runs.length).toBe(2);
      const [mainLine, location] = runs;
      for (const run of runs) {
        // The room each line is given starts after the condition glyph and ends at the card's inset.
        expect(run.x).toBeGreaterThanOrEqual(44);
        expect(run.x + run.maxWidth).toBeLessThanOrEqual(before.width - 16);
        expect(run.lineBoxHeight).toBe(16);
      }
      /* The line boxes are 18 apart because the card's blocks are 16 with a 2-unit gap between them,
       * and both of them sit inside the card's own chrome - which is exactly what the floor is for. */
      expect(location.lineBoxCentreY - mainLine.lineBoxCentreY).toBeCloseTo(18, 6);
      expect(mainLine.lineBoxCentreY - 8).toBeGreaterThanOrEqual(0);
      expect(location.lineBoxCentreY + 8).toBeLessThanOrEqual(before.height);
      const { painted, outside } = paintChanges(before, after, regionsOf(runs));
      expect(painted).toBeGreaterThan(40);
      expect(outside).toEqual([]);
    });

    it('lays a poll out as the poll is composed, with each role set in its own style', async () => {
      /* `VOTE_CARD` records `VoteLayerContent.tsx:22-45`: an `overlayPill` with a 160 minimum, a
       * question in the body role at the semibold weight, and option chips that are `flex: 1` capped at
       * 48% with `Space.sm` between them and a centred last row when the options do not fill one.
       * The frame sized the card by the authored box, gave the chips the whole width between the
       * insets, left-aligned a row of one, and drew every word in markup nothing had measured. A
       * 360-wide canvas makes one design unit one pixel. */
      const authored = { width: 0.15, height: 0.04 };        // 54 x 9 canvas px: below the floor
      const options = [
        { id: 'a', label: 'Tea' },
        { id: 'b', label: 'Coffee' },
        { id: 'c', label: 'Irish breakfast with toast and a pot' },
      ];
      const { runs, before, after } = await compositeCard('vote', { question: 'Best drop?', options }, authored);
      expect(before.width).toBe(160);                        // VOTE_CARD.minWidth
      expect(before.height).toBe(116);                       // insets + title row + two chip rows and their gap
      expect(after.width).toBe(before.width);
      const [title, ...chips] = runs;
      expect(chips.length).toBe(3);
      // The question is short, so it is drawn whole - in the face and the tracking its role carries.
      expect(title.text).toBe('Best drop?');
      expect(title.face).toBe('Inter_600SemiBold');         // VOTE_CARD.titleFace
      expect(title.letterSpacingPx).toBeCloseTo(-0.2, 6);   // body
      for (const chip of chips) {
        expect(chip.letterSpacingPx).toBeCloseTo(0.15, 6);  // meta: the options are `overlayLabel`, family and size overridden
        // No Medium 500 face is bundled, so the labels are measured and drawn in the regular face.
        expect(chip.face).toBe('Inter_400Regular');
        // Each chip's words are given the chip's own width less the insets the chip pads them with.
        expect(chip.maxWidth).toBeCloseTo(36, 6);
        expect(chip.x).toBeGreaterThanOrEqual(24);
      }
      // A row that is not full is centred inside the card's insets, not left-aligned with the row above.
      const lone = chips[2];
      expect(lone.x).toBeGreaterThan(chips[0].x);
      // The room the lone chip's words are given sits centred in the card, within the slack of the
      // measurement that centres the words inside that room. Left-aligned it is 37 units off centre.
      expect(Math.abs((lone.x + lone.maxWidth / 2) - before.width / 2)).toBeLessThan(1);
      // One option longer than its chip leaves room is cut, the way the component's Text cuts it.
      expect(lone.text).not.toBe(options[2].label);
      expect(lone.text.endsWith('…')).toBe(true);
      expect(lone.x + lone.maxWidth).toBeLessThanOrEqual(before.width - 24);
      const { painted, outside } = paintChanges(before, after, regionsOf(runs));
      expect(painted).toBeGreaterThan(40);
      expect(outside).toEqual([]);
    });

    it('grows a quiz to the height the question and its own rows need', async () => {
      /* `QUIZ_CARD` records `QuizLayerContent.tsx:15-40`: a 180 minimum, an emoji at the section-title
       * size beside a question in the body role at the section-title face, `Space.smMd` below that row,
       * and option rows that span the card. Both texts wrap - `:20` and `:31` set no line limit - and
       * `stickerCardRenderer.ts:569,582` sizes the head row and each row from the height the words came
       * out at. The frame had a fixed 20-unit head row and one line of question, so its rows were laid
       * out through the question. At 360 wide one design unit is one pixel. */
      const authored = { width: 0.2, height: 0.06 };        // 72 x 27 canvas px: below the floor
      const longLabel = 'The one with the shipping paid by the seller';
      const options = [
        { id: 'a', label: 'Cheaper one' },
        { id: 'b', label: 'Paris' },
        { id: 'c', label: longLabel },
      ];
      const { runs, before, after } = await compositeCard('quiz', {
        question: 'Which of these listings is the cheapest once shipping is counted?',
        emoji: '🎯',
        options,
        correctOptionId: 'b',
      }, authored);
      expect(before.width).toBe(180);                       // QUIZ_CARD.minWidth
      const asked = runs.filter((run) => run.face === 'Inter_600SemiBold');
      const answered = runs.filter((run) => run.face !== 'Inter_600SemiBold');
      // A question longer than the row leaves it is set on several lines, on the leading its role names.
      expect(asked.length).toBeGreaterThan(1);
      for (const line of asked) {
        expect(line.letterSpacingPx).toBeCloseTo(-0.2, 6);  // body: the role the question is set in
        expect(line.maxWidth).toBeCloseTo(140, 6);          // the card less its insets, the glyph and its gap
        expect(line.lineBoxHeight).toBe(20);                // body.lineHeight
      }
      const [firstAsked, secondAsked] = asked;
      expect(secondAsked.lineBoxCentreY - firstAsked.lineBoxCentreY).toBeCloseTo(20, 6);
      // The lines together are the question: a wrapping block drops nothing and puts no ellipsis on it.
      expect(asked.map((line) => line.text).join(' '))
        .toBe('Which of these listings is the cheapest once shipping is counted?');
      // Options span the card with their own insets, in the caption role their text is set in; the row
      // carrying the authored correct answer gives its label the room the badge the row draws takes.
      const plain = answered.filter((run) => run.text === 'Cheaper one');
      const withBadge = answered.filter((run) => run.text === 'Paris');
      const wrapped = answered.filter((run) => run.text !== 'Paris' && run.text !== 'Cheaper one');
      expect(plain.length).toBe(1);
      expect(withBadge.length).toBe(1);
      expect(plain[0].maxWidth).toBeCloseTo(132, 6);        // 164 less the row's 16-unit insets
      expect(withBadge[0].maxWidth).toBeCloseTo(114, 6);    // and the 18-unit badge `overlayCorrectBadge` draws
      for (const run of answered) {
        expect(run.letterSpacingPx).toBeCloseTo(0.1, 6);    // caption
        expect(run.lineBoxHeight).toBe(16);                 // caption.lineHeight
      }
      // An option label longer than its room wraps inside the room, the way the component's Text wraps
      // it, rather than being cut short the way a single-line label is.
      expect(wrapped.length).toBeGreaterThan(1);
      for (const line of wrapped) expect(line.maxWidth).toBeCloseTo(132, 6);
      expect(wrapped.map((line) => line.text).join(' ')).toBe(longLabel);
      expect(wrapped.some((line) => line.text.endsWith('…'))).toBe(false);
      // The rows start below the block the question needed, not through it: the head gap is the clearance.
      const questionBottom = Math.max(...asked.map((line) => line.lineBoxCentreY + 10));
      const firstRowTop = Math.min(...answered.map((line) => line.lineBoxCentreY - 8));
      expect(firstRowTop).toBeGreaterThanOrEqual(questionBottom + 12);
      // And the card is exactly as tall as the blocks it carries: its insets, the head row the question
      // grew, the gap it declares, and every row's own insets around the line boxes its label needed.
      const headDesign = Math.max(20, 16, asked.length * 20);
      const rowsDesign = 3 * (8 * 2 + 16) + (wrapped.length - 1) * 16;
      expect(before.height).toBe(8 * 2 + headDesign + 12 + rowsDesign + 2 * 8);
      expect(before.height).toBeGreaterThan(8 * 2 + 20 + 12 + 3 * (8 * 2 + 16) + 2 * 8);   // taller than one-line text
      const { painted, outside } = paintChanges(before, after, regionsOf(runs));
      expect(painted).toBeGreaterThan(60);
      expect(outside).toEqual([]);
    });

    it('sets a prompt on the lines it needs, on the axis the card centres it on', async () => {
      /* `QUESTION_CARD` records `QuestionLayerContent.tsx:15-24`: a 180 minimum, the prompt in the
       * semibold body role at `bodyStrong` 15/21 inside the card's own insets, and one
       * `overlayInputAffordance` row - a 16-unit `chatbubbles-outline`, the answer hint at `meta` size,
       * and an 18-unit send ring at the far end. The prompt carries no line limit in the component and
       * so wraps; the hint sits in a row one meta line box tall and is clamped. At a 360-wide canvas
       * one design unit is one pixel. */
      const prompt = 'What should I list next - a jacket, a lamp, or something for the kitchen table?';
      const hint = 'Type your answer in a few words and it will show up on the card';
      const { runs, before, after } = await compositeCard('question', { prompt, placeholder: hint },
        { width: 0.2, height: 0.06 });                     // 72 x 27: under the floor the card declares
      expect(before.width).toBe(180);                       // QUESTION_CARD.minWidth
      const asked = runs.filter((run) => run.lineBoxHeight === 21);
      const answered = runs.filter((run) => run.lineBoxHeight !== 21);
      expect(asked.length).toBeGreaterThan(1);
      expect(answered.length).toBe(1);
      for (const line of asked) {
        expect(line.face).toBe('Inter_600SemiBold');       // `overlayBodySemibold`, the role `:23` applies
        expect(line.letterSpacingPx).toBeCloseTo(-0.2, 6); // body: the role carries its own tracking
        expect(line.maxWidth).toBeCloseTo(164, 6);         // 180 less the card's 8-unit insets
        expect(line.align).toBe('center');                 // the card centres what it draws
        expect(line.x).toBeCloseTo(before.width / 2, 6);   // on the card's own axis, not at an edge
      }
      const [firstAsked, secondAsked] = asked;
      expect(secondAsked.lineBoxCentreY - firstAsked.lineBoxCentreY).toBeCloseTo(21, 6);   // bodyStrong.lineHeight
      expect(asked.map((line) => line.text).join(' ')).toBe(prompt);   // grown to fit, never cut short
      // The hint is a different kind of text and gets the treatment its row allows: the family `:26` names
      // at `meta` size, no tracking because no role is applied there, and the room between the glyph the
      // row draws and the ring it ends with.
      const [hintRun] = answered;
      expect(hintRun.face).toBe('Inter_600SemiBold');
      expect(hintRun.letterSpacingPx).toBe(0);
      expect(hintRun.align).toBe('left');
      expect(hintRun.maxWidth).toBeCloseTo(98, 6);        // from x=40, after the glyph and its gap, to the ring's inset at 138
      expect(hintRun.text.endsWith('…')).toBe(true);
      expect(hint.startsWith(hintRun.text.slice(0, -1))).toBe(true);   // clamped to a prefix, not re-wrapped
      // The row is one meta line box tall, `Space.sm` below the block the prompt needed, and the card is
      // exactly as tall as its insets, the lines it grew and the one row it carries.
      const promptBottom = Math.max(...asked.map((line) => line.lineBoxCentreY + 10.5));
      expect(hintRun.lineBoxCentreY - 16).toBeCloseTo(promptBottom + 8, 6);   // `Space.sm` below the block
      expect(before.height).toBe(8 * 2 + asked.length * 21 + 8 + 8 * 2 + 16);
      expect(before.height).toBeGreaterThan(8 * 2 + 21 + 8 + 8 * 2 + 16);   // taller than one line of prompt
      const { painted, outside } = paintChanges(before, after, regionsOf(runs));
      expect(painted).toBeGreaterThan(60);
      expect(outside).toEqual([]);
    });

    it('sets a countdown to the interval it measured, in the figures the component asks for', async () => {
      /* A 360-wide canvas makes one design unit one pixel, so the numbers below are the ones the
       * layout computes and the ones `CountdownLayerContent.tsx:44-66` declares: a 150-unit floor, 10-unit
       * insets, a 12/16 label tracked 0.3, a 2-unit gap, and a 24/32 readout tracked 0.5 in tabular
       * figures. One hour from now the interval is `HH:MM:SS`, which is the mode the card is designed for. */
      const { runs, before, after } = await compositeCard('countdown', {
        label: 'Drop',
        endDateTime: new Date(Date.now() + 3_600_000).toISOString(),
        color: '#C9A46A',
        textColor: '#1C1C1C',
      }, { width: 0.2, height: 0.06 });                     // 72 x 27: under both floors the card declares
      expect(before.width).toBe(150);                      // :49 `minWidth: 150`, which the frame used not to have
      expect(before.height).toBe(10 * 2 + 16 + 2 + 32);   // insets, one label row, Space.xxs, one title line

      const label = runs.find((run) => run.text === 'DROP');
      const readout = runs.find((run) => /^\d{2}:\d{2}:\d{2}$/.test(run.text));
      expect(label).toBeTruthy();
      expect(readout).toBeTruthy();

      expect(label!.sizePx).toBe(12);
      expect(label!.lineBoxHeight).toBe(16);
      expect(label!.letterSpacingPx).toBeCloseTo(0.3, 6);            // :60 the value the style publishes
      expect(label!.face).toBe('Inter_600SemiBold');                // :58 Typography.family.semibold
      expect(label!.tabularFigures).toBeUndefined();                // a label is not a number

      expect(readout!.sizePx).toBe(24);
      expect(readout!.lineBoxHeight).toBe(32);
      expect(readout!.letterSpacingPx).toBeCloseTo(0.5, 6);         // :65
      expect(readout!.align).toBe('center');
      expect(readout!.x).toBe(75);                                  // the axis the card's `alignItems: 'center'` puts it on
      expect(readout!.tabularFigures).toBe(true);                   // :64 `fontVariant: ['tabular-nums']`

      const ink = inkSpan(after, readout!.lineBoxCentreY - 16, readout!.lineBoxCentreY + 16);
      expect(ink).not.toBeNull();
      /* What the frame reserved for the interval is at least what the interval actually measures - the
       * room is computed with every digit at the widest advance the face publishes, which is exactly what
       * `tnum` guarantees. */
      const reserved = stickerTextWidth(readout!.text, 'Inter_400Regular', 24, 0.5, { tabularFigures: true })!;
      expect(ink!.last - ink!.first + 1).toBeLessThanOrEqual(Math.ceil(reserved) + 2);
      expect(readout!.maxWidth).toBeGreaterThanOrEqual(Math.ceil(reserved));

      const { painted, outside } = paintChanges(before, after, regionsOf(runs));
      expect(painted).toBeGreaterThan(60);
      expect(outside).toEqual([]);
    });

    it('sets a mention handle in the face and tracking the role it is set in carries', async () => {
      /* `MentionLayerContent.tsx:13-15` is `createOverlayStyles`'s `overlayPill` — insets `Space.smMd`
       * across, `Space.xs` down — holding `overlayBodySemibold`, which is the body role at the semibold
       * weight and publishes its letter spacing with it (`layerContentShared.ts:67-72`,
       * `typography.v2.ts:158-163`). The frame used to draw this handle in the regular face with no
       * tracking, on a baseline it invented, at a width nothing measured: the string was wrong and so was
       * the pill sized from it. A 360-wide canvas makes one design unit one pixel. */
      const { runs, before, after } = await compositeCard('mention', { username: 'ada' }, { width: 0.5, height: 0.06 });
      const handle = runs.find((run) => run.text === '@ada');
      expect(handle).toBeTruthy();
      expect(runs).toHaveLength(1);                          // it fits the room the insets leave it
      expect(handle!.face).toBe('Inter_600SemiBold');        // overlayBodySemibold's family
      expect(handle!.sizePx).toBe(14);                       // TypographyV2.body.size
      expect(handle!.lineBoxHeight).toBe(20);                // TypographyV2.body.lineHeight, not a factor of the size
      expect(handle!.letterSpacingPx).toBeCloseTo(-0.2, 6);  // the body role's own tracking, sign included
      expect(handle!.align).toBe('left');                    // the row centres the block; the lines are not justified
      expect(handle!.tabularFigures).toBeUndefined();
      // The box is the one the author placed, never smaller, grown only in the axis its content needs:
      // the component names no minimum width, so neither does the frame.
      expect(before.width).toBe(180);
      expect(before.height).toBe(4 * 2 + 20);
      expect(handle!.lineBoxCentreY).toBeCloseTo((before.height - 20) / 2 + 10, 6);
      const widest = stickerTextWidth('@ada', 'Inter_600SemiBold', 14, -0.2)!;
      // Centred as a block, which is what `overlayPill`'s `alignItems: 'center'` puts on the axis. The room
      // the frame reserves for a line is the measured width plus a half-unit pad, so the ink is never on
      // the tight side of the room it was given.
      expect(handle!.x).toBeGreaterThanOrEqual(12);          // never closer to the edge than the insets
      expect(handle!.x).toBeCloseTo((before.width - (widest + 0.5)) / 2, 6);
      const { painted, outside } = paintChanges(before, after, regionsOf(runs));
      expect(painted).toBeGreaterThan(30);
      expect(outside).toEqual([]);
    });

    it('breaks a handle wider than the pill where the pill ends, and grows the card for the lines', async () => {
      /* A handle is a single word and it is the longest thing a mention carries. `MentionLayerContent.tsx:15`
       * sets no `numberOfLines`, so the component breaks the word where its row ends and continues it; the
       * exported paragraph does the same through Skia's word-character wrapping. A frame that reserves one
       * line for it paints the second line through whatever is under the card. The room here is 84 units
       * and the handle measures wider than that, so this is the case the choice shows up in. */
      const { runs, before, after } = await compositeCard('mention', { username: 'atelier.nine' }, { width: 0.3, height: 0.04 });
      expect(runs.length).toBeGreaterThan(1);
      expect(runs.map((run) => run.text).join('')).toBe('@atelier.nine');   // broken, not ellipsised or dropped
      expect(before.width).toBe(108);                                        // the authored box: no width floor exists for this card
      expect(before.height).toBe(4 * 2 + runs.length * 20);                 // grown to the rows it drew
      const widest = Math.max(...runs.map((run) => {
        expect(run.face).toBe('Inter_600SemiBold');
        expect(run.letterSpacingPx).toBeCloseTo(-0.2, 6);
        expect(run.lineBoxHeight).toBe(20);
        expect(run.sizePx).toBe(14);
        return stickerTextWidth(run.text, 'Inter_600SemiBold', 14, -0.2)!;
      }));
      const left = runs[0].x;
      expect(runs.every((run) => run.x === left)).toBe(true);               // the lines stay one block, not three columns
      expect(left).toBeGreaterThanOrEqual(12);
      expect(left).toBeCloseTo((before.width - (widest + 0.5)) / 2, 6);     // the block's room is centred on the card's axis
      const { painted, outside } = paintChanges(before, after, regionsOf(runs));
      expect(painted).toBeGreaterThan(120);
      // The drawn rows are the reserved rows: an unreserved third line would paint outside them.
      expect(outside).toEqual([]);
    });

    it('sets a slider question in the role it is asked in, and grows the card for the lines it needs', async () => {
      /* EmojiSliderLayerContent.tsx:17 puts the question in `overlayBodySemibold` — the body role at the
       * semibold family, 14 on a 20 line box with the role's own -0.2 — and sets no line limit, and :15
       * says the card is never narrower than 200. The authored box here is 108 x 18, so every number below
       * is the card's own: 200 wide because the component declares a floor, and as tall as the rows the
       * question took. The frame this replaces asked for none of it: one line, an invented 1.45 line box,
       * no tracking, no floor, and no row for the second line to arrive in. */
      const question = 'How much do you want this pair of boots?';
      const { runs, before, after } = await compositeCard('emojiSlider',
        { question, emoji: '😍' }, { width: 0.3, height: 0.04 });
      expect(before.width).toBe(200);                                        // EMOJISLIDER_CARD.minWidth
      expect(before.height).toBe(8 * 2 + 12 + 32 + runs.length * 20);      // insets, Space.smMd, the row, the rows
      expect(runs.length).toBeGreaterThan(1);                               // wrapped, not truncated or dropped
      expect(runs.map((run) => run.text).join(' ')).toBe(question);
      for (const run of runs) {
        expect(run.face).toBe('Inter_600SemiBold');                         // FontFamily.semibold at :17
        expect(run.sizePx).toBe(14);
        expect(run.lineBoxHeight).toBe(20);
        expect(run.letterSpacingPx).toBeCloseTo(-0.2, 6);                   // the role's tracking, not none
        expect(run.align).toBe('center');                                   // textAlign: 'center' at :17
        expect(run.x).toBe(8 + (before.width - 16) / 2);                    // the card's axis, inside its insets
      }
      const { painted, outside } = paintChanges(before, after, regionsOf(runs));
      expect(painted).toBeGreaterThan(150);
      expect(outside).toEqual([]);                                          // every line the wrap produced is reserved
    });

    it('measures an end label before the track takes the rest of the row', async () => {
      /* The row is a fixed emoji, a track, and an optional label, and the track is what is left over
       * (`EmojiSliderLayerContent.tsx:18-26` with `o.overlayTrack` flexing). So the label has to be measured
       * before the track is sized, which is the order `stickerCardRenderer.ts:785` runs in. This frame
       * reserved `approxTextWidth` — 0.55 em a character, an estimate — and gave the track the rest anyway,
       * so a real label in a real face landed past the edge of the card it was drawn on. Nothing here
       * asserts the estimate is wrong; the assertion is that the drawn ink is inside the card. */
      const { runs, before, after } = await compositeCard('emojiSlider',
        { question: 'Rate it', emoji: '😍', endLabel: 'Obsessed with these boots' }, { width: 0.3, height: 0.04 });
      const label = runs.find((run) => run.text === 'Obsessed with these boots');
      expect(label).toBeTruthy();
      expect(label!.face).toBe('Inter_700Bold');         // :25 asks for the display family at the meta size
      expect(label!.sizePx).toBe(12);
      expect(label!.lineBoxHeight).toBe(16);
      expect(label!.letterSpacingPx).toBe(0);            // the style declares a family and a size, and nothing else
      expect(label!.x).toBeGreaterThanOrEqual(8 + 32 + 12);   // never nearer the emoji than the row gap allows
      expect(label!.x + label!.maxWidth).toBeLessThanOrEqual(before.width - 8);   // the track gave the room back
      const { painted, outside } = paintChanges(before, after, regionsOf(runs));
      expect(painted).toBeGreaterThan(120);
      expect(outside).toEqual([]);                       // the tail of a label that was never measured is what this catches
    });

    it('the tabular figures a role asks for change the digits the typesetter sets', async () => {
      /* The measurement that says the setting is not decoration. `font_features` is Pango's own OpenType
       * switch and this renderer has no other way to reach one, so the proof is the width of the ink in
       * the image the typesetter produced. Inter sets its figures proportionally - a `1` is markedly
       * narrower than the other digits - so the same string with `tnum` on is wider by a measurable margin. */
      const chrome = buildStickerLayerSvg(stickerLayer('hashtag', { tag: 'z' }, { width: 1, height: 1 }), 360, 450, null, []);
      expect(chrome).not.toBeNull();
      const digitsAt = async (tabularFigures: boolean): Promise<number> => {
        const run: StickerTextRun = {
          text: '11:11:11',
          face: 'Inter_400Regular',
          color: '#101010',
          sizePx: 40,
          x: 10,
          align: 'left',
          maxWidth: 320,
          lineBoxCentreY: 44,
          lineBoxHeight: 56,
          tabularFigures,
        };
        const frame = await rawFrame(await compositeStickerText(chrome!, [run]));
        const ink = inkSpan(frame, 16, 72);
        expect(ink).not.toBeNull();
        return ink!.last - ink!.first + 1;
      };
      const proportional = await digitsAt(false);
      const tabular = await digitsAt(true);
      expect(tabular).toBeGreaterThan(proportional + 20);
      // And the width the frame reserves for a tabular line follows the same rule it draws with.
      const reserved = stickerTextWidth('11:11:11', 'Inter_400Regular', 40, 0, { tabularFigures: true })!;
      const unmeasured = stickerTextWidth('11:11:11', 'Inter_400Regular', 40)!;
      expect(reserved).toBeGreaterThan(unmeasured + 20);
      expect(tabular).toBeLessThanOrEqual(Math.ceil(reserved) + 2);
    });

    it('gives the typesetter the tracking a role names, with its sign', async () => {
      /* A run declares `letterSpacingPx` and Pango is what sets the line. Until this frame passed the
       * value through whenever it was non-zero, a negative one - the −0.2 px the body role carries, which
       * is every card that sets a prompt, a poll question or a quiz question - was dropped at that
       * boundary: the card measured room for tighter text and then set looser text in it. The three cases
       * have to come out in the order the numbers say, and ink is what settles that. */
      /* A real chrome from the same call the compositor reads, so the canvas this measures is a canvas
       * the renderer actually produces. The words are placed above the chip that chrome draws, in a strip
       * of it nothing else paints. */
      const chrome = buildStickerLayerSvg(stickerLayer('hashtag', { tag: 'z' }, { width: 1, height: 1 }), 360, 450, null, []);
      expect(chrome).not.toBeNull();
      const inkWidth = async (spacing: number): Promise<number> => {
        const run: StickerTextRun = {
          text: 'weighted tracking',
          face: 'Inter_400Regular',
          color: '#101010',
          sizePx: 20,
          x: 10,
          align: 'left',
          maxWidth: 320,
          lineBoxCentreY: 44,
          lineBoxHeight: 28,
          letterSpacingPx: spacing,
        };
        const composed = await compositeStickerText(chrome!, [run]);
        const frame = await rawFrame(composed);
        const top = Math.floor(run.lineBoxCentreY - run.lineBoxHeight / 2);
        const bottom = Math.ceil(run.lineBoxCentreY + run.lineBoxHeight / 2);
        const ink = inkSpan(frame, top, bottom);
        expect(ink).not.toBeNull();                        // something was set
        return ink!.last - ink!.first + 1;
      };
      const tight = await inkWidth(-4);
      const plain = await inkWidth(0);
      const loose = await inkWidth(4);
      expect(plain).toBeGreaterThan(80);                   // the words were really set
      expect(tight).toBeLessThan(plain - 30);             // 15 glyph gaps, 4 px tighter each
      expect(loose).toBeGreaterThan(plain + 30);          // and 4 px looser each
    });
  });
});
 

// ---------------------------------------------------------------------------
// Page transitions — vendored contract normalization + xfade boundary graph
// ---------------------------------------------------------------------------

describe('parsePageTransition — vendored contract normalization', () => {
  it('keeps a known preset id with its default duration', () => {
    expect(parsePageTransition({ transitionId: 'fade' })).toEqual({
      transitionId: 'fade',
      transitionDurationMs: 300,
    });
  });

  it('honors an authored duration inside preset bounds', () => {
    expect(parsePageTransition({ transitionId: 'wipe', transitionDurationMs: 800 })).toEqual({
      transitionId: 'wipe',
      transitionDurationMs: 800,
    });
  });

  it('clamps the authored duration into preset bounds', () => {
    expect(parsePageTransition({ transitionId: 'fade', transitionDurationMs: 99999 }))
      .toEqual({ transitionId: 'fade', transitionDurationMs: 1500 });
    expect(parsePageTransition({ transitionId: 'fade', transitionDurationMs: 5 }))
      .toEqual({ transitionId: 'fade', transitionDurationMs: 120 });
  });

  it('drops ids that do not resolve to a known preset (fail-safe)', () => {
    expect(parsePageTransition({ transitionId: 'bogus' })).toEqual({});
    expect(parsePageTransition({})).toEqual({});
    expect(parsePageTransition({ transitionId: 42 })).toEqual({});
  });

  it('keeps an explicit cut (id resolves, duration 0)', () => {
    expect(parsePageTransition({ transitionId: 'cut' })).toEqual({
      transitionId: 'cut',
      transitionDurationMs: 0,
    });
  });
});

describe('buildXfadeChain — boundary filter graph', () => {
  it('returns no graph for a single clip', () => {
    const plan = buildXfadeChain({ clipDurationsMs: [4000] });
    expect(plan.filters).toEqual([]);
    expect(plan.outputLabel).toBe('v0');
    expect(plan.totalDurationSec).toBeCloseTo(4);
  });

  it('emits a plain concat for unset and cut boundaries', () => {
    const plan = buildXfadeChain({
      clipDurationsMs: [4000, 3000],
      transitionIds: [null],
    });
    expect(plan.filters).toEqual(['[v0][v1]concat=n=2:v=1:a=0[vout]']);
    expect(plan.totalDurationSec).toBeCloseTo(7);

    const cut = buildXfadeChain({ clipDurationsMs: [4000, 3000], transitionIds: ['cut'] });
    expect(cut.filters[0]).toContain('concat');
    expect(cut.filters[0]).not.toContain('xfade');
  });

  it('emits xfade with offset at the outgoing clip tail', () => {
    const plan = buildXfadeChain({
      clipDurationsMs: [4000, 3000],
      transitionIds: ['fade'], // 300ms default
    });
    // offset = 4.0 − 0.3 = 3.7; output = 4 + 3 − 0.3 = 6.7
    expect(plan.filters).toEqual([
      '[v0][v1]xfade=transition=fade:duration=0.300:offset=3.700[vout]',
    ]);
    expect(plan.outputLabel).toBe('vout');
    expect(plan.totalDurationSec).toBeCloseTo(6.7);
  });

  it('chains pairwise boundaries against the running accumulated length', () => {
    const plan = buildXfadeChain({
      clipDurationsMs: [4000, 3000, 2000],
      transitionIds: ['fade', 'wipe'], // 300ms fade, 400ms wipe
    });
    // boundary 1: offset = 4.0 − 0.3 = 3.7, acc = 3.7 + 3.0 = 6.7
    // boundary 2: offset = 6.7 − 0.4 = 6.3, total = 6.3 + 2.0 = 8.3
    expect(plan.filters).toEqual([
      '[v0][v1]xfade=transition=fade:duration=0.300:offset=3.700[vout1]',
      '[vout1][v2]xfade=transition=wipeleft:duration=0.400:offset=6.300[vout]',
    ]);
    expect(plan.outputLabel).toBe('vout');
    expect(plan.totalDurationSec).toBeCloseTo(8.3);
  });

  it('mixes xfade and concat across one sequence', () => {
    const plan = buildXfadeChain({
      clipDurationsMs: [4000, 3000, 2000],
      transitionIds: ['cut', 'slide-up'],
    });
    // cut: acc = 4 + 3 = 7 → concat node; slide-up 350ms: offset = 7 − 0.35 = 6.65
    expect(plan.filters[0]).toBe('[v0][v1]concat=n=2:v=1:a=0[vout1]');
    expect(plan.filters[1]).toBe(
      '[vout1][v2]xfade=transition=slideup:duration=0.350:offset=6.650[vout]',
    );
    expect(plan.totalDurationSec).toBeCloseTo(8.65);
  });

  it('falls back to concat when the window exceeds a side', () => {
    const plan = buildXfadeChain({
      clipDurationsMs: [200, 3000],
      transitionIds: ['fade'], // 300ms window > 200ms outgoing clip
    });
    expect(plan.filters[0]).toContain('concat');
    expect(plan.filters[0]).not.toContain('xfade');
    expect(plan.totalDurationSec).toBeCloseTo(3.2);
  });

  it('degrades unknown ids to a concat cut', () => {
    const plan = buildXfadeChain({
      clipDurationsMs: [4000, 3000],
      transitionIds: ['not-a-preset'],
    });
    expect(plan.filters[0]).toContain('concat');
    expect(plan.filters[0]).not.toContain('xfade');
  });

  it('maps the IG multiclip presets to their xfade grammar', () => {
    const cases: Array<[string, string]> = [
      ['blinds-horizontal', 'hlslice'],
      ['blinds-vertical', 'vdslice'],
      ['unfold', 'vertopen'],
      ['scroll', 'slideup'],
      ['center-wipe', 'vertopen'],
      ['shape-wipe', 'rectcrop'],
      ['diagonal-wipe', 'diagbr'],
    ];
    for (const [presetId, xfadeName] of cases) {
      const plan = buildXfadeChain({
        clipDurationsMs: [4000, 3000],
        transitionIds: [presetId],
      });
      expect(plan.filters[0], presetId).toContain(`xfade=transition=${xfadeName}:`);
    }
  });

  it('falls back to a fade xfade for preview-only presets', () => {
    for (const presetId of ['jump-cut', 'fall', 'rock']) {
      const plan = buildXfadeChain({
        clipDurationsMs: [4000, 3000],
        transitionIds: [presetId],
      });
      expect(plan.filters[0], presetId).toContain('xfade=transition=fade:');
      expect(plan.filters[0], presetId).not.toContain('concat');
    }
  });
});
