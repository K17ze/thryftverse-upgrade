import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { buildXfadeChain, parsePageTransition, renderComposition, type RenderedComposition } from './compositionRenderer.js';
import { runFfmpeg } from './ffmpeg.js';
import { probeMedia } from './ffprobe.js';
import { fetchReceiptMediaSource } from '../receiptMediaSource.js';
import { logger } from '../logger.js';
import { resolveTransitionDurationMs, resolveTransitionSpec } from './transitionGraph.js';

const MAX_PAGES = 12;
const MAX_TOTAL_DURATION_MS = 180_000;
const MAX_SOURCE_AUDIO_BYTES = 100 * 1024 * 1024;
const MAX_EXPORT_BYTES = 200 * 1024 * 1024;
const OUTPUT_FPS = 30;
const OUTPUT_SAMPLE_RATE = 48_000;
const RENDER_TIMEOUT_MS = 120_000;

export interface CompositionVideoSequenceOptions {
  /** Receipt-verified URL by layer id. Values are still checked against the allowlist. */
  mediaUrlsByLayerId: ReadonlyMap<string, string>;
  /** Exact finalized-receipt URLs authorized by the route/service. */
  allowedSourceUrls: ReadonlySet<string>;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
  /** Test-only render size override; production exports remain 1080px wide. */
  renderWidth?: 320 | 640 | 1080;
  /** Test-only codec override; production exports remain H.264. */
  renderCodec?: 'libx264' | 'mpeg4';
}

interface PageInput {
  id: string;
  durationMs?: number;
  transitionId?: string;
  transitionDurationMs?: number;
  layers: Array<Record<string, unknown>>;
}

interface RenderedPage {
  path: string;
  durationMs: number;
  hasAudio: boolean;
  isStill: boolean;
  sourceIndex: number;
  tracks: Array<{ layerId: string; path: string; sourceIndex: number; layer: Record<string, unknown> }>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function numberInRange(value: unknown, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error('The video document contains an invalid audio or duration value');
  }
  return value;
}

function safeFfmpegNumber(value: number): string {
  if (!Number.isFinite(value) || value < 0) throw new Error('Invalid media timing');
  return value.toFixed(3);
}

function declaredPageSpanMs(page: PageInput): number {
  const mediaLayer = page.layers.find((layer) => layer['type'] === 'media' && isRecord(layer['payload']));
  const payload = isRecord(mediaLayer?.['payload']) ? mediaLayer['payload'] : null;
  if (payload?.['mediaType'] !== 'video') return numberInRange(page.durationMs, 5000, 500, 60_000);
  const sourceDurationMs = numberInRange(payload['videoDurationMs'], numberInRange(page.durationMs, 5000, 500, 60_000), 1, 24 * 60 * 60 * 1000);
  const trimStartMs = numberInRange(payload['trimStartMs'], 0, 0, sourceDurationMs);
  const requestedEndMs = numberInRange(payload['trimEndMs'], sourceDurationMs, 0, sourceDurationMs);
  const trimEndMs = requestedEndMs > trimStartMs ? requestedEndMs : sourceDurationMs;
  const speed = numberInRange(payload['speed'], 1, 0.25, 4);
  return Math.max(0, (trimEndMs - trimStartMs) / speed);
}

/** Absolute start of each rendered page, matching the stitched export's
 * transition overlap math and native TimelineProjector coordinates. */
export function compositionPageTimelineStarts(pages: PageInput[]): number[] {
  let accumulatedMs = 0;
  return pages.map((page, index) => {
    const spanMs = declaredPageSpanMs(page);
    if (index === 0) {
      accumulatedMs = spanMs;
      return 0;
    }
    const outgoing = pages[index - 1]!;
    const transition = resolveTransitionSpec(outgoing.transitionId);
    const requestedMs = transition?.xfade || transition?.previewOnly
      ? resolveTransitionDurationMs(outgoing.transitionId, outgoing.transitionDurationMs)
      : 0;
    const overlaps = requestedMs > 0 && requestedMs < accumulatedMs && requestedMs < spanMs;
    const startMs = overlaps ? accumulatedMs - requestedMs : accumulatedMs;
    accumulatedMs = startMs + spanMs;
    return startMs;
  });
}

/** Convert absolute sequence ranges to page-local time before rendering an
 * individual page. The saved document keeps its canonical absolute values. */
export function localizePageTimelineRanges(
  compositionDocument: unknown,
  pageIndex: number,
  pageStartMs: number,
): unknown {
  if (!isRecord(compositionDocument) || !Array.isArray(compositionDocument['pages'])) return compositionDocument;
  const pages = compositionDocument['pages'];
  if (!isRecord(pages[pageIndex]) || !Array.isArray(pages[pageIndex]['layers'])) return compositionDocument;
  return {
    ...compositionDocument,
    pages: pages.map((page, index) => {
      if (index !== pageIndex || !isRecord(page) || !Array.isArray(page['layers'])) return page;
      return {
        ...page,
        layers: page['layers'].map((layer) => {
          if (!isRecord(layer) || !isRecord(layer['timeRange'])) return layer;
          const range = layer['timeRange'];
          const startMs = range['startMs'];
          const endMs = range['endMs'];
          if (typeof startMs !== 'number' || !Number.isFinite(startMs) || typeof endMs !== 'number' || !Number.isFinite(endMs)) return layer;
          return { ...layer, timeRange: { startMs: startMs - pageStartMs, endMs: endMs - pageStartMs } };
        }),
      };
    }),
  };
}

async function fetchReceiptSource(url: string, allowlist: ReadonlySet<string>): Promise<Buffer> {
  return fetchReceiptMediaSource(url, allowlist, MAX_SOURCE_AUDIO_BYTES, 30_000);
}

function buildAudioMixGraph(params: {
  pages: RenderedPage[];
  masterVolume: number;
  sourceVolume?: number;
  videoGraph: string[];
  trackVolumes?: Record<string, unknown>;
  transitions: Array<{ transitionId?: string; transitionDurationMs?: number }>;
}): { graph: string[]; outputLabel: string } {
  const { pages, masterVolume, sourceVolume, videoGraph, trackVolumes, transitions } = params;
  const graph = [...videoGraph];
  const audioLabels: string[] = [];

  pages.forEach((page, pageIndex) => {
    const base = `abase${pageIndex}`;
    const durationSec = page.durationMs / 1000;
    const originalVolumes = page.tracks.flatMap((track) => {
      const payload = isRecord(track.layer['payload']) ? track.layer['payload'] : {};
      return payload['originalVolume'] === undefined ? [] : [numberInRange(payload['originalVolume'], 1, 0, 1)];
    });
    // `originalVolume` is repeated on each authored music track by both editors.
    // Use the last authored value as the page's source-audio level so adding a
    // second track with its own setting does not make the export fail.
    const originalVolume = sourceVolume ?? originalVolumes.at(-1) ?? 1;
    if (page.hasAudio) {
      graph.push(`[${page.sourceIndex}:a]aresample=${OUTPUT_SAMPLE_RATE},aformat=sample_rates=${OUTPUT_SAMPLE_RATE}:channel_layouts=stereo,volume=${originalVolume.toFixed(5)},apad=whole_dur=${safeFfmpegNumber(durationSec)},atrim=duration=${safeFfmpegNumber(durationSec)},asetpts=PTS-STARTPTS[${base}]`);
    } else {
      graph.push(`anullsrc=r=${OUTPUT_SAMPLE_RATE}:cl=stereo:d=${safeFfmpegNumber(durationSec)}[${base}]`);
    }

    const mixInputs = [base];
    page.tracks.forEach((track, trackIndex) => {
      const payload = isRecord(track.layer['payload']) ? track.layer['payload'] : {};
      const configuredVolume = trackVolumes?.[track.layerId];
      const volume = numberInRange(configuredVolume, numberInRange(payload['volume'], 1, 0, 1), 0, 1);
      const trimStartMs = numberInRange(payload['trimStartMs'], 0, 0, 24 * 60 * 60 * 1000);
      const trimEndMs = numberInRange(payload['trimEndMs'], 0, 0, 24 * 60 * 60 * 1000);
      const fadeInMs = numberInRange(payload['fadeInMs'], 0, 0, 60_000);
      const fadeOutMs = numberInRange(payload['fadeOutMs'], 0, 0, 60_000);
      const startOffsetMs = numberInRange(payload['startOffsetMs'], 0, 0, page.durationMs);
      const declaredDurationMs = numberInRange(payload['durationMs'], page.durationMs, 1, 60_000);
      const trackDurationMs = Math.max(0, Math.min(
        page.durationMs - startOffsetMs,
        trimEndMs > trimStartMs ? trimEndMs - trimStartMs : declaredDurationMs,
      ));
      const trackLabel = `amusic${pageIndex}_${trackIndex}`;
      let chain = `aresample=${OUTPUT_SAMPLE_RATE},aformat=sample_rates=${OUTPUT_SAMPLE_RATE}:channel_layouts=stereo,atrim=start=${safeFfmpegNumber(trimStartMs / 1000)}`;
      if (trimEndMs > trimStartMs) chain += `:end=${safeFfmpegNumber(trimEndMs / 1000)}`;
      else chain += `:duration=${safeFfmpegNumber(declaredDurationMs / 1000)}`;
      chain += `,asetpts=PTS-STARTPTS,volume=${volume.toFixed(5)}`;
      if (startOffsetMs > 0) chain += `,adelay=${Math.round(startOffsetMs)}|${Math.round(startOffsetMs)}`;
      if (fadeInMs > 0) chain += `,afade=t=in:st=${safeFfmpegNumber(startOffsetMs / 1000)}:d=${safeFfmpegNumber(Math.min(fadeInMs, trackDurationMs) / 1000)}`;
      if (fadeOutMs > 0) {
        const fadeDuration = Math.min(fadeOutMs, trackDurationMs);
        chain += `,afade=t=out:st=${safeFfmpegNumber(Math.max(startOffsetMs, startOffsetMs + trackDurationMs - fadeDuration) / 1000)}:d=${safeFfmpegNumber(fadeDuration / 1000)}`;
      }
      chain += `,apad=whole_dur=${safeFfmpegNumber(durationSec)},atrim=duration=${safeFfmpegNumber(durationSec)},asetpts=PTS-STARTPTS`;
      graph.push(`[${track.sourceIndex}:a]${chain}[${trackLabel}]`);
      mixInputs.push(trackLabel);
    });

    const pageAudio = `apage${pageIndex}`;
    if (mixInputs.length === 1) {
      graph.push(`[${base}]volume=${masterVolume.toFixed(5)},alimiter=limit=0.98[${pageAudio}]`);
    } else {
      graph.push(`${mixInputs.map((label) => `[${label}]`).join('')}amix=inputs=${mixInputs.length}:duration=first:dropout_transition=0:normalize=0,volume=${masterVolume.toFixed(5)},alimiter=limit=0.98[${pageAudio}]`);
    }
    audioLabels.push(pageAudio);
  });

  let acc = audioLabels[0]!;
  let accDurationMs = pages[0]!.durationMs;
  for (let i = 1; i < audioLabels.length; i++) {
    const next = audioLabels[i]!;
    const transition = transitions[i - 1];
    const spec = resolveTransitionSpec(transition?.transitionId);
    const hasTransition = Boolean(spec?.xfade || spec?.previewOnly);
    const requestedTransitionMs = hasTransition
      ? resolveTransitionDurationMs(transition?.transitionId, transition?.transitionDurationMs)
      : 0;
    const out = i === audioLabels.length - 1 ? 'aout' : `aout${i}`;
    const transitionMs = requestedTransitionMs > 0
      && requestedTransitionMs < accDurationMs
      && requestedTransitionMs < pages[i]!.durationMs
      ? requestedTransitionMs
      : 0;
    if (transitionMs > 0) {
      graph.push(`[${acc}][${next}]acrossfade=d=${safeFfmpegNumber(transitionMs / 1000)}:c1=tri:c2=tri[${out}]`);
      accDurationMs += pages[i]!.durationMs - transitionMs;
    } else {
      graph.push(`[${acc}][${next}]concat=n=2:v=0:a=1[${out}]`);
      accDurationMs += pages[i]!.durationMs;
    }
    acc = out;
  }
  // A one-page sequence has no stitch node to name the final audio stream.
  const outputLabel = pages.length === 1 ? audioLabels[0]! : acc;
  return { graph, outputLabel };
}

/** Render every authored page and stitch it into one bounded MP4 with the
 * same page-boundary transition plan used by the compositor preview model.
 * Media URLs must come from server-verified upload receipts. */
export async function renderCompositionVideoSequence(
  compositionDocument: unknown,
  options: CompositionVideoSequenceOptions,
): Promise<RenderedComposition | null> {
  const root = isRecord(compositionDocument) ? compositionDocument : null;
  const rawPages = root?.['pages'];
  const canvas = isRecord(root?.['canvas']) ? root!['canvas'] as Record<string, unknown> : null;
  if (!Array.isArray(rawPages) || rawPages.length === 0 || rawPages.length > MAX_PAGES || !canvas) return null;
  const pages = rawPages.map((raw): PageInput | null => {
    if (!isRecord(raw) || !Array.isArray(raw['layers'])) return null;
    return {
      id: typeof raw['id'] === 'string' ? raw['id'] : 'page',
      durationMs: typeof raw['durationMs'] === 'number' ? raw['durationMs'] : undefined,
      ...parsePageTransition(raw),
      layers: raw['layers'].filter(isRecord),
    };
  });
  if (pages.some((page) => page === null)) return null;
  const validPages = pages as PageInput[];
  let pageTimelineStarts: number[];
  try {
    const declaredDurationMs = validPages.reduce((sum, page) => {
      const videoLayer = page.layers.find((layer) => layer['type'] === 'media'
        && isRecord(layer['payload']) && layer['payload']['mediaType'] === 'video');
      const duration = videoLayer
        ? numberInRange((videoLayer['payload'] as Record<string, unknown>)['videoDurationMs'], 0, 0, 24 * 60 * 60 * 1000)
        : numberInRange(page.durationMs, 5000, 500, 60_000);
      if (videoLayer && duration > 60_000) throw new Error('A video page exceeds the maximum duration');
      return sum + duration;
    }, 0);
    if (declaredDurationMs > MAX_TOTAL_DURATION_MS) return null;
    pageTimelineStarts = compositionPageTimelineStarts(validPages);
  } catch {
    return null;
  }
  let masterVolume: number;
  try {
    const mix = isRecord(root?.['audioMix']) ? root!['audioMix'] as Record<string, unknown> : {};
    masterVolume = numberInRange(mix['masterVolume'], 1, 0, 1);
  } catch {
    return null;
  }

  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'creator-video-sequence-'));
  const cleanup: string[] = [];
  try {
    const renderedPages: RenderedPage[] = [];
    let sourceIndex = 0;
    let sumDurationMs = 0;
    for (let pageIndex = 0; pageIndex < validPages.length; pageIndex++) {
      if (options.signal?.aborted) throw new Error('Video export was cancelled');
      const page = validPages[pageIndex]!;
      const visibleMedia = page.layers.filter((layer) => layer['type'] === 'media' && layer['hidden'] !== true && Number(layer['opacity'] ?? 1) > 0);
      if (visibleMedia.length > 1) return null;
      const primary = visibleMedia[0];
      const primaryId = typeof primary?.['id'] === 'string' ? primary['id'] : null;
      const sourceUrl = primaryId ? options.mediaUrlsByLayerId.get(primaryId) : undefined;
      if (primary && (!sourceUrl || !options.allowedSourceUrls.has(sourceUrl))) return null;
      const fallback = sourceUrl ?? options.allowedSourceUrls.values().next().value ?? 'https://render.invalid/no-source';
      const pageDocument = localizePageTimelineRanges(compositionDocument, pageIndex, pageTimelineStarts[pageIndex] ?? 0);
      const pageRender = await renderComposition(pageDocument, fallback, {
        pageIndex,
        allowedSourceUrls: options.allowedSourceUrls,
        signal: options.signal,
        onProgress: (fraction) => options.onProgress?.((pageIndex + fraction / validPages.length) / validPages.length),
      });
      if (!pageRender?.buffer) return null;
      const outputPath = path.join(tempDir, `page-${pageIndex}-${randomUUID()}.mp4`);
      let isStill = false;
      let durationMs = 0;
      let hasAudio = false;
      if (pageRender.contentType === 'video/mp4') {
        await writeFile(outputPath, pageRender.buffer);
      } else if (pageRender.contentType === 'image/jpeg') {
        isStill = true;
        durationMs = numberInRange(page.durationMs, 5000, 500, 60_000);
        const imagePath = `${outputPath}.png`;
        await writeFile(imagePath, await sharp(pageRender.buffer).png().toBuffer());
        cleanup.push(imagePath);
      } else {
        return null;
      }
      if (!isStill) {
        cleanup.push(outputPath);
        const probe = await probeMedia(outputPath);
        if (probe.mediaKind !== 'video' || !probe.durationMs || probe.durationMs > 60_000) return null;
        durationMs = probe.durationMs;
        hasAudio = probe.audioCodec !== null;
      }
      sumDurationMs += durationMs;
      if (sumDurationMs > MAX_TOTAL_DURATION_MS) return null;

      const tracks: RenderedPage['tracks'] = [];
      for (const layer of page.layers) {
        if (layer['type'] !== 'music' || layer['hidden'] === true || Number(layer['opacity'] ?? 1) <= 0) continue;
        const layerId = typeof layer['id'] === 'string' ? layer['id'] : '';
        const musicUrl = options.mediaUrlsByLayerId.get(layerId);
        if (!musicUrl || !options.allowedSourceUrls.has(musicUrl)) return null;
        const fetched = await fetchReceiptSource(musicUrl, options.allowedSourceUrls);
        const musicPath = path.join(tempDir, `music-${pageIndex}-${randomUUID()}.audio`);
        await writeFile(musicPath, fetched);
        cleanup.push(musicPath);
        const musicProbe = await probeMedia(musicPath);
        if (musicProbe.mediaKind !== 'audio' || !musicProbe.durationMs) return null;
        tracks.push({ layerId, path: musicPath, sourceIndex: 0, layer });
      }
      renderedPages.push({ path: isStill ? `${outputPath}.png` : outputPath, durationMs, hasAudio, isStill, sourceIndex: pageIndex, tracks });
    }

    const videoPlan = buildXfadeChain({
      clipDurationsMs: renderedPages.map((page) => page.durationMs),
      transitionIds: validPages.slice(0, -1).map((page) => page.transitionId),
      transitionDurationsMs: validPages.slice(0, -1).map((page) => page.transitionDurationMs),
    });
    const graph: string[] = [];
    const aspectRatio = numberInRange(canvas['aspectRatio'], 0.8, 0.3, 3);
    const width = options.renderWidth ?? 1080;
    const height = Math.min(4096, Math.max(200, Math.round(width / aspectRatio)));
    renderedPages.forEach((page, i) => {
      const duration = safeFfmpegNumber(page.durationMs / 1000);
      const stillPad = page.isStill ? `tpad=stop_mode=clone:stop_duration=${duration},` : '';
      graph.push(`[${i}:v]${stillPad}trim=duration=${duration},setpts=PTS-STARTPTS,scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,fps=${OUTPUT_FPS},setsar=1,format=yuv420p,settb=AVTB[v${i}]`);
    });
    graph.push(...videoPlan.filters);
    const videoOutput = videoPlan.filters.length ? videoPlan.outputLabel : 'v0';
    graph.push(`[${videoOutput}]fps=${OUTPUT_FPS},format=yuv420p[vfinal]`);

    let inputIndex = renderedPages.length;
    for (const page of renderedPages) {
      for (const track of page.tracks) {
        track.sourceIndex = inputIndex++;
      }
    }
    const mix = isRecord(root?.['audioMix']) ? root!['audioMix'] as Record<string, unknown> : {};
    const audio = buildAudioMixGraph({
      pages: renderedPages,
      masterVolume,
      sourceVolume: mix['originalVolume'] === undefined ? undefined : numberInRange(mix['originalVolume'], 1, 0, 1),
      videoGraph: [],
      trackVolumes: isRecord(mix['trackVolumes']) ? mix['trackVolumes'] : undefined,
      transitions: validPages.slice(0, -1),
    });
    graph.push(...audio.graph);
    const outputPath = path.join(tempDir, `sequence-${randomUUID()}.mp4`);
    const args: string[] = ['-y'];
    for (const page of renderedPages) {
      if (page.isStill) args.push('-framerate', String(OUTPUT_FPS));
      args.push('-i', page.path);
    }
    for (const page of renderedPages) for (const track of page.tracks) args.push('-i', track.path);
    args.push('-filter_complex', graph.join(';'), '-map', '[vfinal]', '-map', `[${audio.outputLabel}]`);
    if (options.renderCodec === 'mpeg4') args.push('-c:v', 'mpeg4', '-q:v', '5', '-threads', '1');
    else args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22');
    args.push('-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-frames:v', String(Math.ceil(videoPlan.totalDurationSec * OUTPUT_FPS)), '-t', videoPlan.totalDurationSec.toFixed(3), '-shortest', '-movflags', '+faststart', outputPath);
    await runFfmpeg(args, options.onProgress, {
      totalDurationMs: Math.round(videoPlan.totalDurationSec * 1000),
      timeoutMs: RENDER_TIMEOUT_MS,
      signal: options.signal,
    });
    const outputStat = await stat(outputPath);
    if (outputStat.size <= 0 || outputStat.size > MAX_EXPORT_BYTES) return null;
    const buffer = await readFile(outputPath);
    const probe = await probeMedia(outputPath);
    if (probe.mediaKind !== 'video' || probe.audioCodec === null || !probe.durationMs) return null;
    return { buffer, contentType: 'video/mp4', width, height, durationMs: probe.durationMs };
  } catch (error) {
    logger.warn({ error: String(error) }, '[compositionVideoSequence] sequence render failed — returning no artifact');
    return null;
  } finally {
    await Promise.all(cleanup.map((file) => rm(file, { force: true }).catch(() => undefined)));
    await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
