import {
  clampTimelineValue,
  resolveAbsoluteTimelineRange,
} from "./canonicalTimelineModel";
import { CreatorDocumentSchema, type CreatorDocument } from "./document";

export type CompositionPreviewProjection =
  | { success: true; document: CreatorDocument }
  | { success: false; error: string };

/** Validate and normalize an editor document for the composition renderer.
 * Parsing creates a preview projection; it never writes schema defaults back
 * into the editor's source document.
 */
export function projectCompositionDocumentForPreview(input: unknown): CompositionPreviewProjection {
  const result = CreatorDocumentSchema.safeParse(input);
  return result.success
    ? { success: true, document: result.data }
    : { success: false, error: result.error.message };
}

export interface CompositionTimelinePosition {
  playheadMs: number;
  pageStartMs: number;
  pageDurationMs: number;
  totalDurationMs: number;
}

/** Layer timeRange values are absolute sequence milliseconds. */
export function isCompositionLayerVisibleAt(
  timeRange: unknown,
  position: CompositionTimelinePosition,
): boolean {
  const range = resolveAbsoluteTimelineRange(
    timeRange,
    position.pageStartMs,
    position.pageDurationMs,
    position.totalDurationMs,
  );
  return position.playheadMs >= range.startMs && position.playheadMs < range.endMs;
}

export interface TimelineVideoSourcePositionInput extends CompositionTimelinePosition {
  videoDurationMs?: unknown;
  trimStartMs?: unknown;
  trimEndMs?: unknown;
  speed?: unknown;
}

export interface TimelineVideoSourcePosition {
  sourceTimeMs: number;
  trimEndMs: number;
  playbackRate: number;
}

/** Convert the global playhead into trimmed source time for the primary video. */
export function resolveTimelineVideoSourcePosition(
  input: TimelineVideoSourcePositionInput,
): TimelineVideoSourcePosition {
  const playbackRate = clampTimelineValue(Number(input.speed ?? 1), 0.25, 4);
  const rawStart = Math.max(0, Number(input.trimStartMs ?? 0) || 0);
  const sourceDuration = Number(input.videoDurationMs ?? 0);
  const fallbackEnd = rawStart + Math.max(0, input.pageDurationMs) * playbackRate;
  const knownEnd = Number.isFinite(sourceDuration) && sourceDuration > 0
    ? sourceDuration
    : fallbackEnd;
  const sourceStartMs = clampTimelineValue(rawStart, 0, knownEnd);
  const requestedEnd = Number(input.trimEndMs ?? 0);
  const trimEndMs = Number.isFinite(requestedEnd) && requestedEnd > sourceStartMs
    ? Math.min(requestedEnd, knownEnd)
    : knownEnd;
  const elapsedMs = clampTimelineValue(
    input.playheadMs - input.pageStartMs,
    0,
    Math.max(0, input.pageDurationMs),
  );
  return {
    sourceTimeMs: clampTimelineValue(sourceStartMs + elapsedMs * playbackRate, sourceStartMs, trimEndMs),
    trimEndMs,
    playbackRate,
  };
}
