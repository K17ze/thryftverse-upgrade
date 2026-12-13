/**
 * clipGestureValue — UI-thread math + formatting for the ClipThumb live
 * trim/slip readout.
 *
 * While a trim or slip gesture drives a clip, a compact chip floating over
 * the thumb shows the boundary the finger is moving toward — the same
 * source-ms value as the released trim, before frame quantization for a
 * free drag. Every function here is a worklet so
 * the readout updates on the UI thread with zero JS hops per frame — the
 * same pattern Playhead's scrub bubble uses for its timecode.
 *
 * The math deliberately mirrors the commit path rather than inventing its
 * own truth:
 *   trim:  handleTrim receives px→wall-ms, converts ×speed to source ms,
 *          then trimClipStart/End adds it to the boundary.
 *   slip:  the gesture converts px→source ms directly and slipClip adds
 *          it to trimStartMs (both bounds move together).
 *
 * `m:ss.t` formatting matches core/playback/timecode.formatTimecode and
 * Playhead's UI-thread copy — worklets cannot import the plain function.
 */

// ── Live-edit kinds ──────────────────────────────────────────────────
// Which gesture currently owns the clip's shared delta values. Written by
// each gesture's onStart, cleared in onFinalize; 0 = no live edit.
export const CLIP_EDIT_IDLE = 0;
export const CLIP_EDIT_TRIM_START = 1;
export const CLIP_EDIT_TRIM_END = 2;
export const CLIP_EDIT_SLIP = 3;

/**
 * Pixel delta → wall-clock (timeline) ms — identical calibration to
 * ClipThumb's pxToMs: the track's pxPerMs scale when measurable, else the
 * clip's own width/durationMs ratio.
 */
export function clipGesturePxToWallMs(
  px: number,
  widthPx: number,
  durationMs: number,
  pxPerMs: number | undefined,
): number {
  'worklet';
  if (pxPerMs !== undefined) {
    return pxPerMs > 0 ? px / pxPerMs : 0;
  }
  if (widthPx <= 0 || durationMs <= 0) return 0;
  return (px / widthPx) * durationMs;
}

/**
 * Source-ms per pixel for a slip drag — mirrors the slip gesture's
 * msPerPx: under a folded strip the drawn segment is the solo runway, so
 * pxPerMs calibrates directly and the source window still slides 1:1
 * with the finger in output time.
 */
export function clipSlipSourceMsPerPx(
  widthPx: number,
  durationMs: number,
  pxPerMs: number | undefined,
  sourceWindowMs: number,
): number {
  'worklet';
  if (sourceWindowMs <= 0 || durationMs <= 0) return 0;
  if (pxPerMs !== undefined) {
    return pxPerMs > 0 ? sourceWindowMs / durationMs / pxPerMs : 0;
  }
  return widthPx > 0 ? sourceWindowMs / widthPx : 0;
}

/** Preview width and position for a signed timeline displacement. */
export function clipTrimPreviewBounds(width: number, kind: number, deltaPx: number) {
  'worklet';
  if (kind === CLIP_EDIT_TRIM_START) {
    const nextWidth = Math.max(24, width - deltaPx);
    return { width: nextWidth, offset: width - nextWidth };
  }
  return {
    width: Math.max(24, width + (kind === CLIP_EDIT_TRIM_END ? deltaPx : 0)),
    offset: 0,
  };
}

/** Everything the live readout needs, read from shared values + props. */
export interface ClipLiveEditSample {
  /** CLIP_EDIT_* — which gesture is live (0 = idle). */
  kind: number;
  /** trimDeltaSV — px, shared by both trim handles (sign = direction). */
  trimDeltaPx: number;
  /** slipDeltaSV — px. */
  slipDeltaPx: number;
  /** Committed source-window bounds (PosterClip.trimStartMs/trimEndMs). */
  trimStartMs: number;
  trimEndMs: number;
  /** Wall-clock clip duration (speed-adjusted). */
  durationMs: number;
  /** Drawn clip width in px (the `width` prop — same value pxToMs uses). */
  widthPx: number;
  /** Track px-per-timeline-ms scale, when measurable. */
  pxPerMs?: number;
  /** Clip speed — wall ms × speed = source ms consumed. */
  speed: number;
  /** Source window span (trimEndMs - trimStartMs). */
  sourceWindowMs: number;
  /** Full source length; 0/undefined = unknown (upper clamp opens). */
  sourceDurationMs: number;
}

/**
 * The source-ms boundary the live gesture is driving toward, or null when
 * idle. Trim shows the dragged edge's in/out point; slip shows the shifted
 * in-point (both bounds move together, so the in-point is the readout).
 * Clamped to the source asset's bounds for display — the commit path
 * re-validates with MIN_TRIM and snap anyway.
 */
export function clipLiveBoundaryMs(sample: ClipLiveEditSample): number | null {
  'worklet';
  let live: number;
  if (sample.kind === CLIP_EDIT_TRIM_START || sample.kind === CLIP_EDIT_TRIM_END) {
    const wallMs = clipGesturePxToWallMs(
      sample.trimDeltaPx,
      sample.widthPx,
      sample.durationMs,
      sample.pxPerMs,
    );
    const speed = sample.speed > 0 ? sample.speed : 1;
    const base = sample.kind === CLIP_EDIT_TRIM_START
      ? sample.trimStartMs
      : sample.trimEndMs;
    live = base + wallMs * speed;
  } else if (sample.kind === CLIP_EDIT_SLIP) {
    const msPerPx = clipSlipSourceMsPerPx(
      sample.widthPx,
      sample.durationMs,
      sample.pxPerMs,
      sample.sourceWindowMs,
    );
    live = sample.trimStartMs + sample.slipDeltaPx * msPerPx;
  } else {
    return null;
  }
  if (!Number.isFinite(live)) return null;
  const maxMs = sample.sourceDurationMs > 0
    ? sample.sourceDurationMs
    : Number.MAX_SAFE_INTEGER;
  return Math.min(maxMs, Math.max(0, live));
}

/**
 * `m:ss.t` — identical output to core formatTimecode / Playhead's worklet
 * copy for every non-negative input. Worklets cannot import the plain
 * formatter, so the implementation lives here beside the gesture math.
 */
export function formatClipLiveTimecode(ms: number): string {
  'worklet';
  const clamped = Math.max(0, Number.isFinite(ms) ? ms : 0);
  const totalSeconds = clamped / 1000;
  const m = Math.floor(totalSeconds / 60);
  const s = Math.floor(totalSeconds % 60);
  const tenths = Math.floor((clamped % 1000) / 100);
  return `${m}:${s.toString().padStart(2, '0')}.${tenths}`;
}
