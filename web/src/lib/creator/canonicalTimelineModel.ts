export type TimelineRange = { startMs: number; endMs: number };

export const MIN_FRAME_DURATION_MS = 500;
export const MAX_FRAME_DURATION_MS = 60_000;
export const MIN_LAYER_DURATION_MS = 200;

const TRANSITION_WINDOWS: Record<string, { durationMs: number; minDurationMs: number; maxDurationMs: number }> = {
  fade: { durationMs: 300, minDurationMs: 120, maxDurationMs: 1500 },
  dissolve: { durationMs: 400, minDurationMs: 120, maxDurationMs: 1500 },
  slide: { durationMs: 350, minDurationMs: 120, maxDurationMs: 1500 },
  wipe: { durationMs: 400, minDurationMs: 120, maxDurationMs: 1500 },
};

export function clampTimelineValue(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function normalizeFrameDuration(value: unknown, fallback = 5000): number {
  const numeric = Number(value ?? fallback);
  return clampTimelineValue(
    Number.isFinite(numeric) ? numeric : fallback,
    MIN_FRAME_DURATION_MS,
    MAX_FRAME_DURATION_MS,
  );
}

export function computeTimelinePageStarts(pages: Array<{
  durationMs?: unknown;
  transitionId?: unknown;
  transitionDurationMs?: unknown;
}>): number[] {
  const starts: number[] = [];
  let accumulatedMs = 0;
  pages.forEach((page, index) => {
    const spanMs = normalizeFrameDuration(page.durationMs);
    if (index === 0) {
      starts.push(0);
      accumulatedMs = spanMs;
      return;
    }
    const outgoing = pages[index - 1]!;
    const transition = typeof outgoing.transitionId === "string" ? TRANSITION_WINDOWS[outgoing.transitionId] : undefined;
    const authoredDuration = outgoing.transitionDurationMs;
    const requested = transition
      ? clampTimelineValue(
          typeof authoredDuration === "number" && Number.isFinite(authoredDuration) ? authoredDuration : transition.durationMs,
          transition.minDurationMs,
          transition.maxDurationMs,
        )
      : 0;
    const overlapMs = requested > 0 && requested < accumulatedMs && requested < spanMs ? requested : 0;
    const startMs = accumulatedMs - overlapMs;
    starts.push(startMs);
    accumulatedMs = startMs + spanMs;
  });
  return starts;
}

export function resolveVideoTimelineDuration({
  pageDurationMs,
  videoDurationMs,
  trimStartMs,
  trimEndMs,
  speed,
}: {
  pageDurationMs: unknown;
  videoDurationMs?: unknown;
  trimStartMs?: unknown;
  trimEndMs?: unknown;
  speed?: unknown;
}): number {
  const fallbackDuration = normalizeFrameDuration(pageDurationMs);
  const requestedSourceDuration = Number(videoDurationMs ?? fallbackDuration);
  const sourceDurationMs = Number.isFinite(requestedSourceDuration) && requestedSourceDuration >= MIN_FRAME_DURATION_MS
    ? requestedSourceDuration
    : fallbackDuration;
  const sourceStartMs = clampTimelineValue(Number(trimStartMs ?? 0), 0, sourceDurationMs - MIN_FRAME_DURATION_MS);
  const requestedSourceEnd = Number(trimEndMs ?? 0);
  const sourceEndMs = Number.isFinite(requestedSourceEnd) && requestedSourceEnd > sourceStartMs
    ? Math.min(requestedSourceEnd, sourceDurationMs)
    : sourceDurationMs;
  const playbackSpeed = clampTimelineValue(Number(speed ?? 1), 0.25, 4);
  return normalizeFrameDuration((sourceEndMs - sourceStartMs) / playbackSpeed);
}

export function resolveAbsoluteTimelineRange(
  value: unknown,
  pageStartMs: number,
  pageDurationMs: number,
  totalDurationMs: number,
): TimelineRange {
  const candidate = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const total = Number.isFinite(totalDurationMs) && totalDurationMs >= MIN_FRAME_DURATION_MS
    ? totalDurationMs
    : MIN_FRAME_DURATION_MS;
  const pageStart = clampTimelineValue(pageStartMs, 0, total - MIN_LAYER_DURATION_MS);
  const pageEnd = clampTimelineValue(pageStart + normalizeFrameDuration(pageDurationMs), pageStart + MIN_LAYER_DURATION_MS, total);
  const startMs = clampTimelineValue(Number(candidate.startMs ?? pageStart), 0, total - MIN_LAYER_DURATION_MS);
  const endMs = clampTimelineValue(Number(candidate.endMs ?? pageEnd), startMs + MIN_LAYER_DURATION_MS, total);
  return { startMs, endMs };
}

export function resolveAudioSourceTimeMs({
  localTimeMs,
  range,
  trimStartMs,
  startOffsetMs,
}: {
  localTimeMs: number;
  range: TimelineRange;
  trimStartMs?: unknown;
  startOffsetMs?: unknown;
}): number {
  const sourceStartMs = Math.max(0, Number(trimStartMs ?? startOffsetMs ?? 0) || 0);
  const offsetMs = clampTimelineValue(localTimeMs - range.startMs, 0, Math.max(0, range.endMs - range.startMs));
  return sourceStartMs + offsetMs;
}

export function resolveAudioPreviewVolume({
  localTimeMs,
  range,
  trackVolume,
  masterVolume,
  fadeInMs,
  fadeOutMs,
}: {
  localTimeMs: number;
  range: TimelineRange;
  trackVolume?: unknown;
  masterVolume?: unknown;
  fadeInMs?: unknown;
  fadeOutMs?: unknown;
}): number {
  const track = clampTimelineValue(Number(trackVolume ?? 1), 0, 1);
  const master = clampTimelineValue(Number(masterVolume ?? 1), 0, 1);
  const fadeIn = Math.max(0, Number(fadeInMs ?? 0) || 0);
  const fadeOut = Math.max(0, Number(fadeOutMs ?? 0) || 0);
  const elapsed = Math.max(0, localTimeMs - range.startMs);
  const remaining = Math.max(0, range.endMs - localTimeMs);
  const fadeInFactor = fadeIn > 0 ? Math.min(1, elapsed / fadeIn) : 1;
  const fadeOutFactor = fadeOut > 0 ? Math.min(1, remaining / fadeOut) : 1;
  return track * master * Math.min(fadeInFactor, fadeOutFactor);
}
