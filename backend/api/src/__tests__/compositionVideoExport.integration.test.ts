import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import ffmpegStatic from 'ffmpeg-static';
import { probeMedia } from '../lib/media/ffprobe.js';
import { renderCompositionVideoSequence } from '../lib/media/compositionVideoSequence.js';
import { parseKeyframes, samplePropertyTrack } from '../lib/media/keyframeEvaluator.js';

const dns = vi.hoisted(() => ({ lookup: vi.fn() }));
vi.mock('node:dns/promises', () => ({ lookup: dns.lookup }));

const workDirs: string[] = [];
const originalFetch = globalThis.fetch;
const tempEnv = { TEMP: process.env['TEMP'], TMP: process.env['TMP'], TMPDIR: process.env['TMPDIR'] };
const remoteMedia = new Map<string, Buffer>();

async function run(args: string[]) {
  const ffmpegPath = ffmpegStatic;
  if (!ffmpegPath) throw new Error('The bundled FFmpeg binary is unavailable');
  await new Promise<void>((resolve, reject) => {
    const child = spawn(ffmpegPath, args, { windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
    child.once('error', reject);
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(`ffmpeg fixture failed (${code}): ${stderr.slice(-3000)}`)));
  });
}

async function fixture(name: string, args: string[]) {
  const file = path.join(workDirs[0]!, name);
  await run([...args, file]);
  remoteMedia.set(`https://cdn.example/${name}`, await readFile(file));
  return `https://cdn.example/${name}`;
}

function toneAmplitude(samples: Float32Array, sampleRate: number, frequency: number, fromSec: number, forSec = 0.4) {
  const start = Math.floor(fromSec * sampleRate);
  const count = Math.min(Math.floor(forSec * sampleRate), samples.length - start);
  let real = 0; let imag = 0;
  for (let i = 0; i < count; i++) {
    const angle = (2 * Math.PI * frequency * i) / sampleRate;
    real += samples[start + i]! * Math.cos(angle);
    imag -= samples[start + i]! * Math.sin(angle);
  }
  return count ? (2 * Math.hypot(real, imag)) / count : 0;
}

describe('creator stitched video export with real FFmpeg fixtures', () => {
  afterEach(async () => {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(tempEnv)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    remoteMedia.clear();
    await Promise.all(workDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
    vi.restoreAllMocks();
  });

  it('accepts and samples native split positionX/positionY keyframe tracks', () => {
    const keyframes = parseKeyframes([
      { id: 'x0', layerId: 'title', property: 'positionX', timeMs: 0, value: 0.2, easing: 'linear' },
      { id: 'x1', layerId: 'title', property: 'positionX', timeMs: 1000, value: 0.8, easing: 'linear' },
      { id: 'y0', layerId: 'title', property: 'positionY', timeMs: 0, value: 0.3, easing: 'linear' },
      { id: 'y1', layerId: 'title', property: 'positionY', timeMs: 1000, value: 0.7, easing: 'linear' },
    ]);
    expect(keyframes?.length).toBe(4);
    expect(samplePropertyTrack(keyframes!, 'positionX', 2, 1000)).toEqual([0.2, 0.5]);
    expect(samplePropertyTrack(keyframes!, 'positionY', 2, 1000)).toEqual([0.3, 0.5]);
  });

  it('stitches video pages and mixes receipt-bound music with original clip audio', async () => {
    if (!ffmpegStatic) throw new Error('The bundled FFmpeg binary is unavailable');
    workDirs.push(await mkdtemp(path.join(process.cwd(), '.creator-video-export-')));
    process.env['TEMP'] = workDirs[0]!;
    process.env['TMP'] = workDirs[0]!;
    process.env['TMPDIR'] = workDirs[0]!;
    dns.lookup.mockImplementation(async () => [{ address: '93.184.216.34', family: 4 }]);
    globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      const bytes = remoteMedia.get(url);
      return bytes
        ? new Response(new Uint8Array(bytes), { status: 200, headers: { 'content-type': 'application/octet-stream', 'content-length': String(bytes.length) } })
        : new Response('missing fixture', { status: 404 });
    }) as typeof fetch;

    const clipOneUrl = await fixture('clip-one.mp4', ['-f', 'lavfi', '-i', 'color=c=red:s=320x240:r=24:d=1.5', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1.5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest']);
    const clipTwoUrl = await fixture('clip-two.mp4', ['-f', 'lavfi', '-i', 'color=c=blue:s=320x240:r=24:d=1.2', '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000:duration=1.2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest']);
    const musicUrl = await fixture('music.wav', ['-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000:duration=1.0', '-c:a', 'pcm_s16le']);
    const musicTwoUrl = await fixture('music-two.wav', ['-f', 'lavfi', '-i', 'sine=frequency=990:sample_rate=48000:duration=1.0', '-c:a', 'pcm_s16le']);
    const document = {
      type: 'poster',
      canvas: { aspectRatio: 4 / 3, background: { type: 'color', value: '#000000' } },
      audioMix: { masterVolume: 1, originalVolume: 0.8, trackVolumes: { 'music-one': 0.5, 'music-two': 0.25 } },
      pages: [
        { id: 'page-one', durationMs: 1500, layers: [
          { id: 'clip-one', type: 'media', x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0, zIndex: 0, opacity: 1, hidden: false, payload: { mediaUri: clipOneUrl, mediaType: 'video', videoDurationMs: 1500, speed: 2, reversed: true } },
          { id: 'music-one', type: 'music', x: 0.5, y: 0.8, width: 0.3, height: 0.1, scale: 1, rotation: 0, zIndex: 1, opacity: 1, hidden: false, payload: { previewUrl: musicUrl, mediaType: 'audio', volume: 0.5, originalVolume: 0.2, trimStartMs: 0, trimEndMs: 1000, fadeInMs: 0, fadeOutMs: 0 } },
          { id: 'music-two', type: 'music', x: 0.5, y: 0.9, width: 0.3, height: 0.1, scale: 1, rotation: 0, zIndex: 2, opacity: 1, hidden: false, payload: { previewUrl: musicTwoUrl, mediaType: 'audio', volume: 0.5, originalVolume: 0.1 } },
        ] },
        { id: 'page-two', durationMs: 1200, layers: [
          { id: 'clip-two', type: 'media', x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0, zIndex: 0, opacity: 1, hidden: false, payload: { mediaUri: clipTwoUrl, mediaType: 'video', videoDurationMs: 1200 } },
        ] },
      ],
    };
    const rendered = await renderCompositionVideoSequence(document, {
      mediaUrlsByLayerId: new Map([['clip-one', clipOneUrl], ['clip-two', clipTwoUrl], ['music-one', musicUrl], ['music-two', musicTwoUrl]]),
      allowedSourceUrls: new Set([clipOneUrl, clipTwoUrl, musicUrl, musicTwoUrl]),
      renderWidth: 320,
      renderCodec: 'mpeg4',
    });
    expect(rendered).not.toBeNull();
    expect(rendered?.contentType).toBe('video/mp4');
    const outputPath = path.join(workDirs[0]!, 'stitched.mp4');
    await writeFile(outputPath, rendered!.buffer!);
    const probe = await probeMedia(outputPath);
    expect(probe.mediaKind).toBe('video');
    expect(probe.audioCodec).toBeTruthy();
    expect(probe.durationMs).toBeGreaterThanOrEqual(1800);
    expect(probe.durationMs).toBeLessThanOrEqual(2200);
    const rawAudioPath = path.join(workDirs[0]!, 'out.f32le');
    await run(['-y', '-i', outputPath, '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 'f32le', rawAudioPath]);
    const raw = await readFile(rawAudioPath);
    const audio = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
    expect(toneAmplitude(audio, 48000, 440, 0.15)).toBeGreaterThan(0.05);
    expect(toneAmplitude(audio, 48000, 880, 0.15)).toBeGreaterThan(0.01);
    expect(toneAmplitude(audio, 48000, 990, 0.15)).toBeGreaterThan(0.005);
    expect(toneAmplitude(audio, 48000, 660, 1.2)).toBeGreaterThan(0.05);
  }, 120_000);

  it('keeps a still page before video, exports source audio without music, and respects muted music/master volume', async () => {
    if (!ffmpegStatic) throw new Error('The bundled FFmpeg binary is unavailable');
    workDirs.push(await mkdtemp(path.join(process.cwd(), '.creator-video-export-')));
    process.env['TEMP'] = workDirs[0]!;
    process.env['TMP'] = workDirs[0]!;
    process.env['TMPDIR'] = workDirs[0]!;
    dns.lookup.mockImplementation(async () => [{ address: '93.184.216.34', family: 4 }]);
    globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
      const bytes = remoteMedia.get(String(input));
      return bytes ? new Response(new Uint8Array(bytes), { status: 200 }) : new Response('missing', { status: 404 });
    }) as typeof fetch;

    const stillUrl = await fixture('cover.png', ['-f', 'lavfi', '-i', 'color=c=yellow:s=320x240:d=1', '-frames:v', '1']);
    const silentClipUrl = await fixture('silent-clip.mp4', ['-f', 'lavfi', '-i', 'color=c=green:s=320x240:r=24:d=1.2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an']);
    const musicUrl = await fixture('muted-music.wav', ['-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000:duration=1', '-c:a', 'pcm_s16le']);
    const document = {
      canvas: { aspectRatio: 4 / 3, background: { type: 'color', value: '#000000' } },
      audioMix: { masterVolume: 0.5 },
      pages: [
        { id: 'still', durationMs: 800, layers: [
          { id: 'cover', type: 'media', x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0, zIndex: 0, opacity: 1, hidden: false, payload: { mediaUri: stillUrl, mediaType: 'image' } },
        ] },
        { id: 'silent-video', durationMs: 1200, layers: [
          { id: 'silent-clip', type: 'media', x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0, zIndex: 0, opacity: 1, hidden: false, payload: { mediaUri: silentClipUrl, mediaType: 'video', videoDurationMs: 1200 } },
          { id: 'muted-music', type: 'music', x: 0.5, y: 0.8, width: 0.3, height: 0.1, scale: 1, rotation: 0, zIndex: 1, opacity: 1, hidden: false, payload: { previewUrl: musicUrl, mediaType: 'audio', volume: 0 } },
        ] },
      ],
    };
    const allowed = new Set([stillUrl, silentClipUrl, musicUrl]);
    const rendered = await renderCompositionVideoSequence(document, {
      mediaUrlsByLayerId: new Map([['cover', stillUrl], ['silent-clip', silentClipUrl], ['muted-music', musicUrl]]),
      allowedSourceUrls: allowed,
      renderWidth: 320,
      renderCodec: 'mpeg4',
    });
    expect(rendered).not.toBeNull();
    expect(rendered?.durationMs).toBeGreaterThanOrEqual(1900);
    const outputPath = path.join(workDirs[0]!, 'still-plus-silent.mp4');
    await writeFile(outputPath, rendered!.buffer!);
    const probe = await probeMedia(outputPath);
    expect(probe.audioCodec).toBeTruthy();
    const rawPath = path.join(workDirs[0]!, 'silent.f32le');
    await run(['-y', '-i', outputPath, '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 'f32le', rawPath]);
    const raw = await readFile(rawPath);
    const audio = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
    expect(toneAmplitude(audio, 48000, 880, 1.2)).toBeLessThan(0.01);

    const rejected = await renderCompositionVideoSequence({
      ...document,
      pages: [{ id: 'too-long', durationMs: 60_001, layers: [
        { id: 'still', type: 'media', x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0, zIndex: 0, opacity: 1, hidden: false, payload: { mediaUri: stillUrl, mediaType: 'image' } },
      ] }, { id: 'another-too-long', durationMs: 60_001, layers: [] }, { id: 'third', durationMs: 60_001, layers: [] }, { id: 'fourth', durationMs: 1, layers: [] }],
    }, { mediaUrlsByLayerId: new Map(), allowedSourceUrls: allowed });
    expect(rejected).toBeNull();
    const deniedUnreceipted = await renderCompositionVideoSequence({
      canvas: document.canvas,
      pages: [{ id: 'foreign', layers: [{ id: 'foreign-video', type: 'media', opacity: 1, payload: { mediaUri: 'https://attacker.example/a.mp4', mediaType: 'video', videoDurationMs: 1000 } }] }],
    }, { mediaUrlsByLayerId: new Map([['foreign-video', 'https://attacker.example/a.mp4']]), allowedSourceUrls: allowed });
    expect(deniedUnreceipted).toBeNull();
  }, 120_000);

  it('cancels an active export and removes temporary artifacts', async () => {
    if (!ffmpegStatic) throw new Error('The bundled FFmpeg binary is unavailable');
    workDirs.push(await mkdtemp(path.join(process.cwd(), '.creator-video-export-')));
    process.env['TEMP'] = workDirs[0]!;
    process.env['TMP'] = workDirs[0]!;
    process.env['TMPDIR'] = workDirs[0]!;
    dns.lookup.mockImplementation(async () => [{ address: '93.184.216.34', family: 4 }]);
    globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
      const bytes = remoteMedia.get(String(input));
      return bytes ? new Response(new Uint8Array(bytes), { status: 200 }) : new Response('missing', { status: 404 });
    }) as typeof fetch;
    const clipUrl = await fixture('cancel-clip.mp4', ['-f', 'lavfi', '-i', 'color=c=red:s=320x240:r=24:d=2', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest']);
    const controller = new AbortController();
    const rendered = await renderCompositionVideoSequence({
      canvas: { aspectRatio: 4 / 3, background: { type: 'color', value: '#000000' } },
      pages: [{ id: 'cancel', layers: [{ id: 'clip', type: 'media', x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0, zIndex: 0, opacity: 1, hidden: false, payload: { mediaUri: clipUrl, mediaType: 'video', videoDurationMs: 2000 } }] }],
    }, {
      mediaUrlsByLayerId: new Map([['clip', clipUrl]]),
      allowedSourceUrls: new Set([clipUrl]),
      renderWidth: 320,
      renderCodec: 'mpeg4',
      signal: controller.signal,
      onProgress: (fraction) => { if (fraction > 0) controller.abort(); },
    });
    expect(rendered).toBeNull();
    const files = await readdir(workDirs[0]!);
    expect(files.some((name) => name.startsWith('creator-video-sequence-'))).toBe(false);
  }, 120_000);
});
