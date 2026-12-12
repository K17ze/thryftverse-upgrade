"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Dispatch, PointerEvent as ReactPointerEvent, SetStateAction } from "react";
import type { CreatorDocument } from "@/lib/api/services/creator";
import {
  MAX_FRAME_DURATION_MS,
  MIN_FRAME_DURATION_MS,
  MIN_LAYER_DURATION_MS,
  clampTimelineValue,
  computeTimelinePageStarts,
  normalizeFrameDuration,
  resolveAbsoluteTimelineRange,
  resolveAudioPreviewVolume,
  resolveAudioSourceTimeMs,
  resolveVideoTimelineDuration,
} from "@/lib/creator/canonicalTimelineModel";
import { CanonicalTextAnimationPreview } from "./CanonicalTextAnimationPreview";
import { PosterCompositionCanvas } from "@/components/poster/composition/PosterCompositionCanvas";
import {
  projectCompositionDocumentForPreview,
  resolveTimelineVideoSourcePosition,
} from "@/lib/creator/compositionPreviewModel";
import { IconButton } from "@/components/ui/IconButton";
import { quantizeCreatorTimelineDeltaMs, resolveCreatorCanvasFps, resolveCreatorFrameDurationMs } from "../../../../packages/domain/creatorTimelineTimebase";

type CreatorPage = CreatorDocument["pages"][number];
type CreatorLayer = CreatorPage["layers"][number];
type Range = { startMs: number; endMs: number };
type TrimDrag = { pageId: string; edge: "start" | "end"; originX: number; originMs: number; initialDurationMs: number; pixelsPerMs: number };

const PIXELS_PER_SECOND = 36;

function durationOf(page: CreatorPage): number {
  const video = page.layers.find((layer) => layer.type === "media" && layer.hidden !== true && layer.payload?.mediaType === "video");
  if (video) return resolveVideoTimelineDuration({ pageDurationMs: page.durationMs, ...video.payload });
  return normalizeFrameDuration(page.durationMs);
}

function pageStartsFor(pages: CreatorPage[]): number[] {
  return computeTimelinePageStarts(pages.map((page) => ({ ...page, durationMs: durationOf(page) })));
}

function reflowPageRanges(previousPages: CreatorPage[], nextPages: CreatorPage[]): CreatorPage[] {
  const previousStarts = pageStartsFor(previousPages);
  const nextStarts = pageStartsFor(nextPages);
  const previousById = new Map(previousPages.map((page, index) => [page.id, { page, index }]));
  return nextPages.map((page, nextIndex) => {
    const previous = previousById.get(page.id);
    if (!previous) return page;
    const oldIndex = previous.index;
    const oldStart = previousStarts[oldIndex] ?? 0;
    const oldDuration = durationOf(previous.page);
    const newStart = nextStarts[nextIndex] ?? 0;
    const newDuration = durationOf(page);
    if (oldStart === newStart && oldDuration === newDuration) return page;
    const newEnd = newStart + newDuration;
    const layers = page.layers.map((layer) => {
      if (layer.type === "media" || !layer.timeRange || typeof layer.timeRange !== "object") return layer;
      const range = layer.timeRange as Record<string, unknown>;
      if (typeof range.startMs !== "number" || typeof range.endMs !== "number") return layer;
      let startMs = range.startMs + (newStart - oldStart);
      let endMs = range.endMs + (newStart - oldStart);
      if (oldDuration !== newDuration) {
        const length = Math.min(Math.max(MIN_LAYER_DURATION_MS, endMs - startMs), newDuration);
        if (endMs > newEnd) {
          endMs = newEnd;
          startMs = endMs - length;
        }
        if (startMs < newStart) {
          startMs = newStart;
          endMs = startMs + length;
        }
      }
      return { ...layer, timeRange: { startMs, endMs } };
    });
    return { ...page, layers };
  });
}

function clamp(value: number, min: number, max: number): number {
  return clampTimelineValue(value, min, max);
}

function sourceRange(layer: CreatorLayer, pageStartMs: number, pageDurationMs: number, totalDurationMs: number): Range {
  return resolveAbsoluteTimelineRange(layer.timeRange, pageStartMs, pageDurationMs, totalDurationMs);
}

function transitionLabel(value: unknown): string {
  const labels: Record<string, string> = {
    cut: "Cut", fade: "Fade", dissolve: "Dissolve", slide: "Slide", wipe: "Wipe",
  };
  return typeof value === "string" ? labels[value] ?? "Custom transition" : "Cut";
}

function layerLabel(layer: CreatorLayer, index: number): string {
  if (layer.type === "media") return layer.payload?.mediaType === "video" ? `Video ${index + 1}` : `Photo ${index + 1}`;
  if (layer.type === "text") {
    const text = typeof layer.payload?.text === "string" ? layer.payload.text.trim() : "";
    return text ? `Text: ${text.slice(0, 24)}` : `Text ${index + 1}`;
  }
  if (layer.type === "music") return `Music: ${String(layer.payload?.trackName ?? "Audio")}`;
  const names: Record<string, string> = {
    vote: "Poll", quiz: "Quiz", question: "Question", emojiSlider: "Emoji slider",
    countdown: "Countdown", time: "Time", weather: "Weather", mention: "Mention",
    location: "Location", hashtag: "Hashtag", link: "Link", look: "Look tag",
    product: "Item tag", draw: "Drawing", decorative: "Sticker",
  };
  return `${names[layer.type] ?? "Layer"} ${index + 1}`;
}

function keyframePositions(layer: CreatorLayer): number[] {
  if (!Array.isArray(layer.keyframes)) return [];
  return layer.keyframes.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const timeMs = Number((entry as Record<string, unknown>).timeMs);
    return Number.isFinite(timeMs) && timeMs >= 0 ? [timeMs] : [];
  });
}

export function CanonicalTimeline({
  document,
  setDocument,
  onPageChange,
}: {
  document: CreatorDocument;
  setDocument: Dispatch<SetStateAction<CreatorDocument>>;
  onPageChange?: (pageIndex: number) => void;
}) {
  const [playheadMs, setPlayheadMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [seekRevision, setSeekRevision] = useState(0);
  const compositionPreview = useMemo(() => projectCompositionDocumentForPreview(document), [document]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const dragRef = useRef<TrimDrag | null>(null);
  const playheadRef = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasFps = resolveCreatorCanvasFps(document.canvas);

  const durations = useMemo(() => document.pages.map(durationOf), [document.pages]);
  const starts = useMemo(() => pageStartsFor(document.pages), [document.pages]);
  const lastPageIndex = Math.max(0, durations.length - 1);
  const totalMs = Math.max(MIN_FRAME_DURATION_MS, (starts[lastPageIndex] ?? 0) + (durations[lastPageIndex] ?? 0));
  const pageIndexAt = (timeMs: number) => {
    const time = clamp(timeMs, 0, Math.max(0, totalMs - 1));
    for (let index = durations.length - 1; index >= 0; index -= 1) {
      if (time >= starts[index]) return index;
    }
    return 0;
  };
  const activePageIndex = pageIndexAt(playheadMs);
  const activePage = document.pages[activePageIndex];
  const previewPage = compositionPreview.success ? compositionPreview.document.pages[activePageIndex] : undefined;
  const localTimeMs = clamp(playheadMs - (starts[activePageIndex] ?? 0), 0, durations[activePageIndex] ?? 0);
  const videoLayer = activePage?.layers.find((layer) => layer.type === "media" && layer.hidden !== true && layer.payload?.mediaType === "video");
  const videoPlaybackRate = clamp(Number(videoLayer?.payload?.speed ?? 1), 0.25, 4);
  const videoSourcePosition = useMemo(() => videoLayer ? resolveTimelineVideoSourcePosition({
    playheadMs,
    pageStartMs: starts[activePageIndex] ?? 0,
    pageDurationMs: durations[activePageIndex] ?? 5000,
    totalDurationMs: totalMs,
    videoDurationMs: videoLayer.payload?.videoDurationMs,
    trimStartMs: videoLayer.payload?.trimStartMs,
    trimEndMs: videoLayer.payload?.trimEndMs,
    speed: videoLayer.payload?.speed,
  }) : undefined, [videoLayer, playheadMs, starts, durations, activePageIndex, totalMs]);
  const musicLayer = activePage?.layers.find((layer) => layer.type === "music" && typeof layer.payload?.previewUrl === "string");
  const musicUri = typeof musicLayer?.payload?.previewUrl === "string" ? musicLayer.payload.previewUrl : "";
  const audioMix = document.audioMix && typeof document.audioMix === "object"
    ? document.audioMix as Record<string, unknown>
    : {};
  const masterVolume = clamp(Number(audioMix.masterVolume ?? 1), 0, 1);
  const legacyOriginalVolume = document.pages.flatMap((page) => page.layers)
    .filter((layer) => layer.type === "music")
    .map((layer) => layer.payload?.originalVolume)
    .filter((value): value is number => typeof value === "number")
    .at(-1);
  const originalVolume = clamp(Number(audioMix.originalVolume ?? legacyOriginalVolume ?? 1), 0, 1);
  const musicRange = useMemo(
    () => musicLayer ? sourceRange(musicLayer, starts[activePageIndex] ?? 0, durations[activePageIndex] ?? 5000, totalMs) : null,
    [musicLayer, starts, durations, activePageIndex, totalMs],
  );
  const pageWidth = (index: number) => Math.max(110, (durations[index] ?? 5000) / 1000 * PIXELS_PER_SECOND);
  const pageWidths = durations.map((_, index) => pageWidth(index));
  const pageXOffsets = useMemo(() => {
    const offsets: number[] = [];
    for (let index = 0; index < pageWidths.length; index += 1) {
      if (index === 0) offsets.push(0);
      else {
        const previousEndMs = (starts[index - 1] ?? 0) + durations[index - 1]!;
        const overlapMs = Math.max(0, previousEndMs - (starts[index] ?? 0));
        const overlapPx = overlapMs / (durations[index] || 1) * pageWidths[index]!;
        offsets.push(offsets[index - 1]! + pageWidths[index - 1]! + 4 - overlapPx);
      }
    }
    return offsets;
  }, [starts, durations, pageWidths]);
  const totalWidth = pageWidths.length ? pageXOffsets[lastPageIndex]! + pageWidths[lastPageIndex]! : 0;
  const pageOffsetPx = (pageIndex: number) => pageXOffsets[pageIndex] ?? 0;
  const timelineXForTime = (timeMs: number) => {
    if (!durations.length || timeMs >= totalMs) return totalWidth;
    const pageIndex = pageIndexAt(timeMs);
    const local = clamp(timeMs - (starts[pageIndex] ?? 0), 0, durations[pageIndex] ?? 0);
    return pageOffsetPx(pageIndex) + local / (durations[pageIndex] || 1) * pageWidths[pageIndex];
  };
  const timelineTimeAtX = (x: number) => {
    if (!durations.length || x >= totalWidth) return totalMs;
    const position = clamp(x, 0, totalWidth);
    for (let index = 0; index < durations.length; index += 1) {
      const left = pageOffsetPx(index);
      const right = left + pageWidths[index];
      if (position <= right || index === durations.length - 1) {
        return (starts[index] ?? 0) + clamp((position - left) / pageWidths[index], 0, 1) * durations[index];
      }
    }
    return totalMs;
  };
  const playheadX = pageOffsetPx(activePageIndex) + localTimeMs / (durations[activePageIndex] || 1) * pageWidths[activePageIndex];
  const setTimelineVideoElement = useCallback((element: HTMLVideoElement | null) => {
    videoRef.current = element;
  }, []);

  useEffect(() => {
    playheadRef.current = playheadMs;
  }, [playheadMs]);

  useEffect(() => {
    onPageChange?.(activePageIndex);
  }, [activePageIndex, onPageChange]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = performance.now();
    let lastPublished = last;
    let accumulated = 0;
    const tick = (now: number) => {
      const delta = now - last;
      last = now;
      accumulated += delta;
      if (now - lastPublished >= 50) {
        lastPublished = now;
        const next = playheadRef.current + accumulated;
        accumulated = 0;
        if (next >= totalMs) {
          playheadRef.current = 0;
          setPlayheadMs(0);
          setPlaying(false);
        } else {
          playheadRef.current = next;
          setPlayheadMs(next);
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, totalMs]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = masterVolume * originalVolume;
    video.playbackRate = videoPlaybackRate;
    video.volume = masterVolume * originalVolume;
    if (!playing) video.pause();
    else void video.play().catch(() => setVideoFailed(true));
  }, [playing, videoLayer?.id, activePageIndex, videoPlaybackRate, masterVolume, originalVolume]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const currentLocalMs = playheadRef.current;
    const sourceTimeMs = musicLayer && musicRange
      ? resolveAudioSourceTimeMs({
          localTimeMs: currentLocalMs,
          range: musicRange,
          trimStartMs: musicLayer.payload?.trimStartMs,
          startOffsetMs: musicLayer.payload?.startOffsetMs,
        })
      : 0;
    const trimEndMs = Number(musicLayer?.payload?.trimEndMs ?? 0);
    const sourceEnded = trimEndMs > 0 && sourceTimeMs >= trimEndMs;
    if (audio.readyState >= 1 && musicLayer) {
      try {
        audio.currentTime = resolveAudioSourceTimeMs({
          localTimeMs: currentLocalMs,
          range: musicRange ?? { startMs: starts[activePageIndex] ?? 0, endMs: (starts[activePageIndex] ?? 0) + (durations[activePageIndex] ?? 5000) },
          trimStartMs: musicLayer.payload?.trimStartMs,
          startOffsetMs: musicLayer.payload?.startOffsetMs,
        }) / 1000;
      } catch { /* media metadata may still be settling */ }
    }
    if (!playing || !musicRange || currentLocalMs < musicRange.startMs || currentLocalMs >= musicRange.endMs || sourceEnded) audio.pause();
    else void audio.play().catch(() => {});
  }, [playing, musicUri, activePageIndex, musicLayer, musicRange, starts, durations]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !musicLayer || !musicRange) return;
    audio.volume = resolveAudioPreviewVolume({
      localTimeMs: playheadMs,
      range: musicRange,
      trackVolume: musicLayer.payload?.volume,
      masterVolume,
      fadeInMs: musicLayer.payload?.fadeInMs,
      fadeOutMs: musicLayer.payload?.fadeOutMs,
    });
    const sourceTimeMs = resolveAudioSourceTimeMs({
      localTimeMs: playheadMs,
      range: musicRange,
      trimStartMs: musicLayer.payload?.trimStartMs,
      startOffsetMs: musicLayer.payload?.startOffsetMs,
    });
    const trimEndMs = Number(musicLayer.payload?.trimEndMs ?? 0);
    if (!playing || playheadMs < musicRange.startMs || playheadMs >= musicRange.endMs || (trimEndMs > 0 && sourceTimeMs >= trimEndMs)) {
      audio.pause();
    } else if (audio.paused) {
      audio.currentTime = sourceTimeMs / 1000;
      void audio.play().catch(() => {});
    }
  }, [playheadMs, playing, musicLayer, musicRange, masterVolume]);

  const seek = (timeMs: number) => {
    const next = clamp(timeMs, 0, Math.max(0, totalMs - 1));
    playheadRef.current = next;
    setPlayheadMs(next);
    setSeekRevision((revision) => revision + 1);
    const pageIndex = pageIndexAt(next);
    const video = videoRef.current;
    if (video && pageIndex === activePageIndex && videoSourcePosition) {
      try { video.currentTime = videoSourcePosition.sourceTimeMs / 1000; } catch { /* media metadata may still be settling */ }
    }
    const audio = audioRef.current;
    if (audio && pageIndex === activePageIndex) {
      const range = musicLayer
        ? sourceRange(musicLayer, starts[pageIndex] ?? 0, durations[pageIndex] ?? 5000, totalMs)
        : { startMs: 0, endMs: 0 };
      try {
        audio.currentTime = resolveAudioSourceTimeMs({
          localTimeMs: next,
          range,
          trimStartMs: musicLayer?.payload?.trimStartMs,
          startOffsetMs: musicLayer?.payload?.startOffsetMs,
        }) / 1000;
      } catch { /* media metadata may still be settling */ }
    }
  };

  const updatePageDuration = (pageId: string, nextDuration: number) => {
    setDocument((doc) => ({
      ...doc,
      pages: reflowPageRanges(doc.pages, doc.pages.map((page) => {
        if (page.id !== pageId) return page;
        const requestedDuration = clamp(nextDuration, MIN_FRAME_DURATION_MS, MAX_FRAME_DURATION_MS);
        const durationMs = clamp(
          quantizeCreatorTimelineDeltaMs(requestedDuration, canvasFps),
          MIN_FRAME_DURATION_MS,
          MAX_FRAME_DURATION_MS,
        );
        const video = page.layers.find((layer) => layer.type === "media" && layer.hidden !== true && layer.payload?.mediaType === "video");
        if (!video) return { ...page, durationMs };
        const payload = video.payload ?? {};
        const sourceStartMs = Math.max(0, Number(payload.trimStartMs ?? 0) || 0);
        const sourceDurationMs = Math.max(sourceStartMs + MIN_FRAME_DURATION_MS, Number(payload.videoDurationMs ?? page.durationMs ?? 5000) || 5000);
        const speed = clamp(Number(payload.speed ?? 1), 0.25, 4);
        const sourceEndMs = clamp(sourceStartMs + durationMs * speed, sourceStartMs + MIN_FRAME_DURATION_MS * speed, sourceDurationMs);
        return {
          ...page,
          durationMs,
          layers: page.layers.map((layer) => layer.id === video.id
            ? { ...layer, payload: { ...(layer.payload ?? {}), trimEndMs: sourceEndMs } }
            : layer),
        };
      })),
    }));
  };

  const movePage = (from: number, to: number) => {
    if (to < 0 || to >= document.pages.length || to === from) return;
    setDocument((doc) => {
      const pages = [...doc.pages];
      const [page] = pages.splice(from, 1);
      pages.splice(to, 0, page);
      return { ...doc, pages: reflowPageRanges(doc.pages, pages) };
    });
  };

  const startFrameTrim = (event: ReactPointerEvent<HTMLButtonElement>, page: CreatorPage, edge: "start" | "end", width: number) => {
    event.preventDefault();
    event.stopPropagation();
    const duration = durationOf(page);
    dragRef.current = {
      pageId: page.id,
      edge,
      originX: event.clientX,
      originMs: edge === "end" ? duration : 0,
      initialDurationMs: duration,
      pixelsPerMs: width / duration,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveFrameTrim = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const value = drag.originMs + (event.clientX - drag.originX) / drag.pixelsPerMs;
    if (drag.edge === "end") updatePageDuration(drag.pageId, value);
    else updatePageDuration(drag.pageId, drag.initialDurationMs - value);
  };

  const endFrameTrim = () => { dragRef.current = null; };

  const updateLayerRange = (pageId: string, layerId: string, range: Range) => {
    const startMs = clamp(
      quantizeCreatorTimelineDeltaMs(range.startMs, canvasFps),
      0,
      Math.max(0, totalMs - MIN_LAYER_DURATION_MS),
    );
    const endMs = clamp(
      quantizeCreatorTimelineDeltaMs(range.endMs, canvasFps),
      startMs + MIN_LAYER_DURATION_MS,
      totalMs,
    );
    setDocument((doc) => ({
      ...doc,
      pages: doc.pages.map((page) => page.id !== pageId ? page : {
        ...page,
        layers: page.layers.map((layer) => layer.id === layerId ? { ...layer, timeRange: { startMs, endMs } } : layer),
      }),
    }));
  };

  const formatTime = (value: number) => `${Math.floor(value / 60000)}:${String(Math.floor(value / 1000) % 60).padStart(2, "0")}.${String(Math.floor(value % 1000 / 100)).padStart(1, "0")}`;

  return (
    <section className="mt-8 border-t border-border-subtle pt-5" aria-label="Composition timeline">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-body font-semibold">Timeline</h2>
          <p className="mt-1 text-meta text-text-muted">Play or scrub the local frame preview. Reorder frames, trim duration, and drag overlay edges; keyboard controls are available on every handle.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="min-h-10 rounded border border-border px-3 text-caption" onClick={() => seek(0)}>Start</button>
          <button type="button" className="min-h-10 rounded bg-brand px-4 text-caption font-semibold text-white" aria-pressed={playing} onClick={() => setPlaying((value) => !value)}>
            {playing ? "Pause" : "Play"}
          </button>
          <span className="min-w-24 text-caption tabular-nums" aria-live="off">{formatTime(playheadMs)} / {formatTime(totalMs)}</span>
        </div>
      </div>

      <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(220px,0.6fr)]">
        <div className="overflow-hidden rounded-lg border border-border-subtle bg-surface-alt">
          <div className="relative mx-auto w-full max-w-[320px] overflow-hidden bg-black" style={{ aspectRatio: String(compositionPreview.success ? compositionPreview.document.canvas.aspectRatio : 0.8) }}>
            {activePage && compositionPreview.success && previewPage ? (
              <PosterCompositionCanvas
                key={`${activePage.id}:${videoLayer?.payload?.mediaUri ?? "still"}`}
                document={compositionPreview.document}
                page={previewPage}
                muted={false}
                paused={!playing}
                timelinePreview={{
                  playheadMs,
                  pageStartMs: starts[activePageIndex] ?? 0,
                  pageDurationMs: durations[activePageIndex] ?? 5000,
                  totalDurationMs: totalMs,
                  seekRevision,
                  videoSourcePosition,
                  videoVolume: masterVolume * originalVolume,
                }}
                onTimelineVideoElement={setTimelineVideoElement}
                onMediaError={() => setVideoFailed(true)}
                renderTextLayer={(layer) => <CanonicalTextAnimationPreview payload={layer.payload ?? {}} variant="overlay" />}
              />
            ) : compositionPreview.success ? (
              <div className="absolute inset-0 flex items-center justify-center text-caption text-white/70">Empty composition</div>
            ) : (
              <div role="status" className="absolute inset-0 flex items-center justify-center p-5 text-center text-caption text-white/80">
                Composition preview unavailable because this draft does not match the supported render format. Your edits are preserved.
              </div>
            )}
          </div>
          {videoFailed ? <p role="status" className="px-3 py-2 text-meta text-warning-text">This video cannot play in the browser. Scrubbing and saved export remain available.</p> : null}
          <p className="px-3 py-2 text-meta text-text-muted">Unpinned layer position, scale, rotation and opacity keyframes follow the playhead. Media effects, pinned motion, advanced drawing and transitions need the rendered preview.</p>
          {musicUri ? (
            <audio
              ref={audioRef}
              src={musicUri}
              preload="metadata"
              className="sr-only"
              onLoadedMetadata={(event) => {
                if (!musicLayer) return;
                const range = musicRange ?? { startMs: starts[activePageIndex] ?? 0, endMs: (starts[activePageIndex] ?? 0) + (durations[activePageIndex] ?? 5000) };
                event.currentTarget.currentTime = resolveAudioSourceTimeMs({
                  localTimeMs: playheadMs,
                  range,
                  trimStartMs: musicLayer.payload?.trimStartMs,
                  startOffsetMs: musicLayer.payload?.startOffsetMs,
                }) / 1000;
                event.currentTarget.volume = resolveAudioPreviewVolume({
                  localTimeMs: playheadMs,
                  range,
                  trackVolume: musicLayer.payload?.volume,
                  masterVolume,
                  fadeInMs: musicLayer.payload?.fadeInMs,
                  fadeOutMs: musicLayer.payload?.fadeOutMs,
                });
                if (playing && playheadMs >= range.startMs && playheadMs < range.endMs) void event.currentTarget.play().catch(() => {});
              }}
              onTimeUpdate={(event) => {
                if (!musicLayer || !musicRange) return;
                const trimEndMs = Number(musicLayer.payload?.trimEndMs ?? 0);
                const sourceTimeMs = event.currentTarget.currentTime * 1000;
                const expectedSourceTimeMs = resolveAudioSourceTimeMs({
                  localTimeMs: playheadMs,
                  range: musicRange,
                  trimStartMs: musicLayer.payload?.trimStartMs,
                  startOffsetMs: musicLayer.payload?.startOffsetMs,
                });
                if ((trimEndMs > 0 && sourceTimeMs >= trimEndMs) || playheadMs >= musicRange.endMs) {
                  event.currentTarget.pause();
                } else if (playing && playheadMs >= musicRange.startMs && event.currentTarget.paused) {
                  event.currentTarget.currentTime = expectedSourceTimeMs / 1000;
                  void event.currentTarget.play().catch(() => {});
                }
              }}
            />
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col justify-center gap-3">
          <label className="block text-meta">
            Playhead
            <input
              aria-label="Timeline playhead"
              type="range"
              min={0}
              max={Math.max(0, totalMs - 1)}
              step={100}
              value={Math.min(playheadMs, Math.max(0, totalMs - 1))}
              onChange={(event) => seek(Number(event.target.value))}
              className="mt-2 w-full"
            />
          </label>
          <p className="text-meta text-text-secondary">Frame {activePageIndex + 1} · {formatTime(localTimeMs)} of {formatTime(durations[activePageIndex] ?? 0)}</p>
          {activePage?.transitionId && activePage.transitionId !== "cut" ? <p className="rounded border border-border-subtle px-3 py-2 text-meta">Next transition: {transitionLabel(activePage.transitionId)} · {Number(activePage.transitionDurationMs ?? 300)} ms</p> : null}
        </div>
      </div>

      <div className="mt-4 overflow-x-auto rounded-lg border border-border-subtle bg-surface p-3" ref={scrollRef}>
        <div className="relative" style={{ width: `${totalWidth}px`, minWidth: "100%" }}>
          <div className="relative flex h-16 items-stretch gap-1" role="group" aria-label="Frame tracks">
            {document.pages.map((page, index) => {
              const width = pageWidths[index];
              const active = index === activePageIndex;
              return (
                <div
                  key={page.id}
                  className={`relative shrink-0 rounded border ${active ? "border-brand bg-brand-subtle" : "border-border-subtle bg-surface-alt"}`}
                  style={{
                    width: `${width}px`,
                    marginLeft: index > 0
                      ? `${pageOffsetPx(index) - pageOffsetPx(index - 1) - pageWidths[index - 1]! - 4}px`
                      : undefined,
                  }}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    const from = Number(event.dataTransfer.getData("text/plain"));
                    if (Number.isInteger(from)) movePage(from, index);
                  }}
                >
                  <button
                    type="button"
                    draggable
                    aria-label={`Seek to frame ${index + 1}${page.transitionId && page.transitionId !== "cut" ? `, transition ${transitionLabel(page.transitionId)}` : ""}`}
                    onDragStart={(event) => event.dataTransfer.setData("text/plain", String(index))}
                    onClick={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      const local = clamp((event.clientX - rect.left) / rect.width, 0, 1) * durations[index];
                      seek((starts[index] ?? 0) + local);
                    }}
                    className="flex h-full w-full flex-col justify-center px-3 pr-6 text-left"
                  >
                    <span className="text-caption font-semibold">Frame {index + 1}</span>
                    <span className="truncate text-meta text-text-secondary">{Math.round(durations[index] / 100) / 10}s · {transitionLabel(page.transitionId)}</span>
                  </button>
                  <button
                    type="button"
                    role="slider"
                    aria-label={`Trim end of frame ${index + 1}`}
                    aria-valuemin={MIN_FRAME_DURATION_MS}
                    aria-valuemax={MAX_FRAME_DURATION_MS}
                    aria-valuenow={durations[index]}
                    aria-valuetext={`${(durations[index] / 1000).toFixed(3)} seconds`}
                    className="absolute inset-y-1 right-0 z-10 w-5 cursor-ew-resize rounded-r bg-brand/80 touch-none"
                    onKeyDown={(event) => {
                      const frameMs = resolveCreatorFrameDurationMs(canvasFps);
                      const delta = frameMs * (event.shiftKey ? 10 : 1) * (event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0);
                      if (delta) { event.preventDefault(); updatePageDuration(page.id, durations[index] + delta); }
                    }}
                    onPointerDown={(event) => startFrameTrim(event, page, "end", width)}
                    onPointerMove={moveFrameTrim}
                    onPointerUp={endFrameTrim}
                    onPointerCancel={endFrameTrim}
                  />
                </div>
              );
            })}
            <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-20 w-0.5 bg-danger-text" style={{ left: `${playheadX}px` }} />
          </div>

          <div className="mt-3 space-y-2" role="group" aria-label="Media, overlay, and audio tracks">
            {document.pages.flatMap((page, pageIndex) => page.layers.map((layer, layerIndex) => ({ page, pageIndex, layer, layerIndex })))
              .map(({ page, pageIndex, layer, layerIndex }) => {
                const width = pageWidths[pageIndex];
                const pageDuration = durations[pageIndex];
                const pageStartPx = pageOffsetPx(pageIndex);
                const pageStartMs = starts[pageIndex] ?? 0;
                const range = sourceRange(layer, pageStartMs, pageDuration, totalMs);
                const left = timelineXForTime(range.startMs);
                const right = timelineXForTime(range.endMs);
                const barWidth = Math.max(12, right - left);
                const keyframes = keyframePositions(layer).filter((time) => time <= pageDuration);
                const label = layerLabel(layer, layerIndex);
                return (
                  <div key={`${page.id}:${layer.id}`} className="relative h-9 rounded bg-surface-alt" style={{ width: `${totalWidth}px` }}>
                    <button
                      type="button"
                      className={`absolute inset-y-1 overflow-hidden rounded px-2 text-left text-meta text-white ${layer.type === "music" ? "bg-emerald-700" : layer.type === "media" ? "bg-teal-700" : layer.type === "text" ? "bg-indigo-700" : "bg-slate-700"}`}
                      style={{ left: `${left}px`, width: `${barWidth}px` }}
                      aria-label={`Seek to ${label} on frame ${pageIndex + 1}`}
                      onClick={() => seek(range.startMs)}
                    >
                      <span className="truncate">{label}</span>
                    </button>
                    {keyframes.map((time, keyIndex) => (
                      <button
                        key={`${layer.id}:keyframe:${keyIndex}`}
                        type="button"
                        className="absolute top-1/2 z-10 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-amber-300"
                        style={{ left: `${pageStartPx + time / pageDuration * width}px` }}
                        aria-label={`Seek to keyframe ${keyIndex + 1} on ${label}`}
                        onClick={() => seek((starts[pageIndex] ?? 0) + time)}
                      />
                    ))}
                    {layer.type !== "media" ? <LayerTrimHandle edge="start" layer={layer} page={page} fps={canvasFps} range={range} totalDurationMs={totalMs} timelineXForTime={timelineXForTime} timelineTimeAtX={timelineTimeAtX} onUpdate={updateLayerRange} /> : null}
                    {layer.type !== "media" ? <LayerTrimHandle edge="end" layer={layer} page={page} fps={canvasFps} range={range} totalDurationMs={totalMs} timelineXForTime={timelineXForTime} timelineTimeAtX={timelineTimeAtX} onUpdate={updateLayerRange} /> : null}
                  </div>
                );
              })}
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2" aria-label="Frame reordering controls">
        {document.pages.map((page, index) => (
          <span key={page.id} className="inline-flex items-center gap-1 rounded border border-border-subtle px-2 py-1 text-meta">
            Frame {index + 1}
            <IconButton name="chevronUp" size={14} aria-label={`Move frame ${index + 1} earlier`} disabled={index === 0} onClick={() => movePage(index, index - 1)} />
            <IconButton name="chevronDown" size={14} aria-label={`Move frame ${index + 1} later`} disabled={index === document.pages.length - 1} onClick={() => movePage(index, index + 1)} />
          </span>
        ))}
      </div>
    </section>
  );
}

function LayerTrimHandle({
  edge,
  layer,
  page,
  fps,
  range,
  totalDurationMs,
  timelineXForTime,
  timelineTimeAtX,
  onUpdate,
}: {
  edge: "start" | "end";
  layer: CreatorLayer;
  page: CreatorPage;
  fps?: number;
  range: Range;
  totalDurationMs: number;
  timelineXForTime: (timeMs: number) => number;
  timelineTimeAtX: (x: number) => number;
  onUpdate: (pageId: string, layerId: string, range: Range) => void;
}) {
  const dragRef = useRef<{ trackLeft: number } | null>(null);
  const current = edge === "start" ? range.startMs : range.endMs;
  const begin = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const track = event.currentTarget.parentElement;
    if (!track) return;
    dragRef.current = { trackLeft: track.getBoundingClientRect().left };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const value = clamp(timelineTimeAtX(event.clientX - drag.trackLeft), 0, totalDurationMs);
    const next = edge === "start"
      ? { startMs: Math.min(value, range.endMs - MIN_LAYER_DURATION_MS), endMs: range.endMs }
      : { startMs: range.startMs, endMs: Math.max(value, range.startMs + MIN_LAYER_DURATION_MS) };
    onUpdate(page.id, layer.id, next);
  };
  const keyboard = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const frameMs = resolveCreatorFrameDurationMs(fps);
    const delta = frameMs * (event.shiftKey ? 10 : 1) * (event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 0);
    if (!delta) return;
    event.preventDefault();
    const value = clamp(current + delta, 0, totalDurationMs);
    onUpdate(page.id, layer.id, edge === "start"
      ? { startMs: Math.min(value, range.endMs - MIN_LAYER_DURATION_MS), endMs: range.endMs }
      : { startMs: range.startMs, endMs: Math.max(value, range.startMs + MIN_LAYER_DURATION_MS) });
  };
  const offset = timelineXForTime(current);
  return (
    <button
      type="button"
      role="slider"
      aria-label={`${edge === "start" ? "Trim start" : "Trim end"} of ${layerLabel(layer, 0)}`}
      aria-valuemin={edge === "start" ? 0 : range.startMs + MIN_LAYER_DURATION_MS}
      aria-valuemax={edge === "start" ? range.endMs - MIN_LAYER_DURATION_MS : totalDurationMs}
      aria-valuenow={current}
      aria-valuetext={`${(current / 1000).toFixed(3)} seconds`}
      className="absolute inset-y-0 z-20 w-3 cursor-ew-resize bg-white/70 touch-none"
      style={{ left: `${offset}px` }}
      onKeyDown={keyboard}
      onPointerDown={begin}
      onPointerMove={move}
      onPointerUp={() => { dragRef.current = null; }}
      onPointerCancel={() => { dragRef.current = null; }}
    />
  );
}
