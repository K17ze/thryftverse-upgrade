import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const sourceFetch = vi.hoisted(() => vi.fn());
const fixtureLocation = vi.hoisted(() => ({ path: '' }));
// Windows' native Temp is not writable by the bundled codec on this host.
// Control only path selection: actual file I/O and codec processes stay real.
vi.mock('node:os', async () => ({ ...(await vi.importActual<typeof import('node:os')>('node:os')),
  tmpdir: () => fixtureLocation.path }));
vi.mock('../lib/safeRemoteMediaFetch.js', () => ({ fetchPinnedRemoteMedia: sourceFetch }));
vi.mock('../lib/s3.js', () => ({ createMultipartUpload: vi.fn(), uploadPartObject: vi.fn(),
  completeMultipartUpload: vi.fn(), abortMultipartUpload: vi.fn(), putBinaryObject: vi.fn() }));

import { renderComposition } from '../lib/media/compositionRenderer.js';
import { runFfmpeg } from '../lib/media/ffmpeg.js';
import { probeMedia } from '../lib/media/ffprobe.js';

/** Real bundled FFmpeg/ffprobe and filesystem; only receipt-bound source
 * transport/storage are controlled. No DB, device or external network. */
describe('encoded composition pixels and timeline', () => {
  let directory: string;
  let sourcePath: string;
  let outputPath: string;
  let decodedPath: string;
  const sourceUrl = 'https://cdn.example.com/owned-clip.mp4';

  beforeAll(async () => {
    const parent = fileURLToPath(new URL('../../../../.flagship/oct13-native/', import.meta.url));
    await mkdir(parent, { recursive: true });
    directory = await mkdtemp(path.join(parent, 'thryft-encoded-composition-'));
    fixtureLocation.path = directory;
    sourcePath = path.join(directory, 'source.mp4');
    outputPath = path.join(directory, 'output.mp4');
    decodedPath = path.join(directory, 'frames.rgba');
    await runFfmpeg(['-y', '-f', 'lavfi', '-i', 'color=c=blue:s=64x64:r=8:d=1',
      '-c:v', 'libx264', '-threads', '1', '-pix_fmt', 'yuv420p', sourcePath], undefined, { timeoutMs: 15_000 });
    sourceFetch.mockResolvedValue({ ok: true, buffer: await readFile(sourcePath) });
  }, 20_000);

  afterAll(async () => {
    for (const file of [sourcePath, outputPath, decodedPath]) if (file) await rm(file, { force: true });
    if (directory) await rmdir(directory); // Only the empty, newly created fixture directory.
  });

  it.each([
    { name: 'static', animated: false, empty: false },
    { name: 'animated', animated: true, empty: false },
    { name: 'empty window', animated: false, empty: true },
  ])('encodes $name emoji with half-open frame visibility', async ({ animated, empty }) => {
    const placement = { x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0, hidden: false, opacity: 1 };
    const document = { type: 'look', canvas: { aspectRatio: 1, background: { type: 'color', value: '#0000ff' } },
      pages: [{ id: 'page', layers: [
        { ...placement, id: 'media', type: 'media', zIndex: 0,
          payload: { mediaUri: sourceUrl, mediaType: 'video', videoDurationMs: 1000 } },
        { ...placement, id: 'ink', type: 'draw', zIndex: 1, timeRange: { startMs: 250, endMs: empty ? 250 : 500 },
          keyframes: animated ? [{ id: 'alpha', layerId: 'ink', property: 'opacity', timeMs: 0, value: 1, easing: 'linear' }] : undefined,
          payload: { opacity: 1, strokes: [{ tool: 'emoji', emoji: '🔥', emojiSize: 32, emojiSpacing: 24,
            emojiRotation: 0, emojiJitter: 0, sourceWidth: 64, width: 8, opacity: 1,
            points: [{ x: 0.5, y: 0.5 }] }] } },
      ] }] };
    const rendered = await renderComposition(document, sourceUrl);
    expect(rendered?.contentType).toBe('video/mp4');
    expect(rendered?.buffer?.length).toBeGreaterThan(1000);
    await writeFile(outputPath, rendered!.buffer!);
    const probe = await probeMedia(outputPath);
    expect(probe).toMatchObject({ width: 64, height: 64, codec: 'h264', frameRate: 8 });
    expect(probe.durationMs).toBeGreaterThanOrEqual(900); expect(probe.durationMs).toBeLessThanOrEqual(1100);
    await runFfmpeg(['-y', '-i', outputPath, '-pix_fmt', 'rgba', '-f', 'rawvideo', decodedPath],
      undefined, { timeoutMs: 15_000 });
    const pixels = await readFile(decodedPath);
    const frameBytes = 64 * 64 * 4;
    expect(pixels.length).toBe(8 * frameBytes);
    const warmPixels = (frame: number) => {
      let count = 0;
      for (let offset = frame * frameBytes; offset < (frame + 1) * frameBytes; offset += 4) {
        if (pixels[offset] > 140 && pixels[offset + 1] > 100 && pixels[offset + 2] < 100) count++;
      }
      return count;
    };
    expect(warmPixels(1)).toBe(0); // 125ms, before start.
    if (empty) {
      expect(warmPixels(2)).toBe(0); expect(warmPixels(3)).toBe(0);
    } else {
      expect(warmPixels(2)).toBeGreaterThan(50); // 250ms, inclusive start.
      expect(warmPixels(3)).toBeGreaterThan(50); // 375ms, inside the window.
    }
    expect(warmPixels(4)).toBe(0); // Exactly representable 500ms, exclusive end.
    expect(warmPixels(6)).toBe(0);
  }, 30_000);
});
