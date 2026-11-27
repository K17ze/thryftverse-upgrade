/**
 * creatorTranscriptionTiming — pure source-time → document-timeline mapping
 * for creator transcription cues.
 *
 * Whisper returns segment times in the extracted audio's own clock. The
 * audio we extract is the clip's authored TRIM WINDOW (`atrim` on the
 * source), so provider times arrive window-relative: 0 = `trimStartMs` of
 * the source asset. This module maps those window-relative source times
 * onto the clip's OUTPUT timeline (the same ms space
 * `computeSourceTime`/the export segment graph produce), and the caller
 * adds the page's absolute timeline start to land on document-timeline ms.
 *
 * ── Fidelity contract ──────────────────────────────────────────────────
 * The segment model below MIRRORS `buildVideoSegments` +
 * `segmentsOutputDurationMs` in `compositionRenderer.ts` and the reversed
 * concat ordering used by both the video (`vseg*`) and audio (`aseg*`)
 * chains — that is the backend export's own authority for where a source
 * moment lands in the rendered output:
 *
 *   - constant speed: one play segment, exact linear inverse.
 *   - speedCurve: the curve is subdivided into SPEED_CURVE_SEGMENTS (24)
 *     constant-speed pieces at midpoint-sampled speeds clamped to
 *     [0.25, 4] — identical to the export graph, so cues are
 *     piecewise-exact against the RENDERED video. The editor preview
 *     approximates curves via `averageSpeed` (computeSourceTime), so
 *     preview-vs-export cue drift on curve clips is a pre-existing product
 *     gap shared with beat auto-cut — documented, not hidden.
 *   - freezeFrame: skip-under semantics identical to the export — the
 *     skipped source span and the freeze hold produce SILENCE in the
 *     output audio (anullsrc), so cue intervals intersecting only those
 *     regions map to nothing and are dropped; an interval spanning them
 *     splits into multiple output intervals (one cue row per interval).
 *   - reversed: segment order is reversed AND each play segment's content
 *     is mirrored — identical to the export's `order.reverse()` +
 *     per-segment `reverse`/`areverse`.
 *
 * ── Page timeline starts ───────────────────────────────────────────────
 * `transcriptionPageTimelineStarts` mirrors `compositionPageTimelineStarts`
 * + `declaredPageSpanMs` in `compositionVideoSequence.ts` (itself the
 * export's page-placement authority, shared with the native projector).
 * It is duplicated here — rather than imported — so this module stays pure
 * (the sequence module pulls sharp/ffmpeg) and unit-testable. If the export
 * math ever changes, change both; the mirror is intentional.
 *
 * This module is intentionally PURE TypeScript: no I/O, no config, no
 * imports beyond the vendored speed-curve and transition-graph contracts.
 */

import { FREEZE_SPEED, SPEED_MAX, SPEED_MIN } from './speedCurve.js';
import { resolveTransitionDurationMs, resolveTransitionSpec } from './transitionGraph.js';

// ── Defensive record helpers (mirror compositionRenderer's `num`/`str`/…) ──

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function bool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

// ── Speed curve (mirrors compositionRenderer.parseSpeedCurve/sampleSpeedCurve) ──

interface ParsedSpeedCurvePoint {
  position: number;
  speed: number;
}

interface ParsedSpeedCurve {
  points: ParsedSpeedCurvePoint[];
  easing: 'linear' | 'smooth' | 'hold';
}

/**
 * Parse a defensive speedCurve payload. Mirrors the export's parser:
 * needs ≥2 valid points, positions clamp to [0,1], speeds clamp to the
 * curve-point floor (FREEZE_SPEED) — NOT the scalar floor — sorted by
 * position, easing restricted to linear|smooth|hold (anything else →
 * 'linear'). Returns null for absent/malformed curves so the caller falls
 * back to constant-speed semantics, exactly like the export.
 */
function parseSpeedCurve(raw: unknown): ParsedSpeedCurve | null {
  if (!isRecord(raw)) return null;
  const pointsRaw = raw['points'];
  if (!Array.isArray(pointsRaw) || pointsRaw.length < 2) return null;
  const points: ParsedSpeedCurvePoint[] = [];
  for (const p of pointsRaw) {
    if (!isRecord(p)) continue;
    const position = num(p['position'], NaN);
    const speed = num(p['speed'], NaN);
    if (!Number.isFinite(position) || !Number.isFinite(speed)) continue;
    points.push({
      position: clamp(position, 0, 1),
      speed: clamp(speed, FREEZE_SPEED, SPEED_MAX),
    });
  }
  if (points.length < 2) return null;
  points.sort((a, b) => a.position - b.position);
  const easingRaw = str(raw['easing'], 'linear');
  const easing: ParsedSpeedCurve['easing'] =
    easingRaw === 'smooth' || easingRaw === 'hold' ? easingRaw : 'linear';
  return { points, easing };
}

/**
 * Instantaneous speed at a normalized position on the curve — mirrors the
 * export's `sampleSpeedCurve` (and the vendored `sampleSpeedAtPosition`
 * contract it mirrors): linear / smoothstep / hold-step between sorted
 * control points.
 */
function sampleSpeedCurve(curve: ParsedSpeedCurve, position: number): number {
  const pos = clamp(position, 0, 1);
  const points = curve.points;
  if (points.length === 0) return 1;
  if (points.length === 1) return points[0]!.speed;

  let before = points[0]!;
  let after = points[points.length - 1]!;
  for (let i = 0; i < points.length - 1; i++) {
    if (pos >= points[i]!.position && pos <= points[i + 1]!.position) {
      before = points[i]!;
      after = points[i + 1]!;
      break;
    }
  }
  if (curve.easing === 'hold') return before.speed;

  const t = (pos - before.position) / Math.max(0.001, after.position - before.position);
  const k = curve.easing === 'smooth' ? t * t * (3 - 2 * t) : t;
  return before.speed + (after.speed - before.speed) * k;
}

// ── Clip spec ─────────────────────────────────────────────────────────

/**
 * Everything the timing math needs about one video clip, normalized from
 * the layer payload with the same defensive reads the export renderer
 * uses. Source times inside the spec are WINDOW-RELATIVE: 0 is the clip's
 * `trimStartMs` on the source asset, `windowMs` is the trim length.
 */
export interface CreatorTranscriptionClipSpec {
  /** Trim window length in source ms (trimEnd − trimStart, post-fallback). */
  windowMs: number;
  /** Source-absolute trim bounds — needed for the ffmpeg atrim args. */
  trimStartMs: number;
  trimEndMs: number;
  /** Scalar playback speed, clamped to [SPEED_MIN, SPEED_MAX]. */
  speed: number;
  /** Parsed speed curve, or null — mirrors the export's ≥2-point rule. */
  speedCurve: ParsedSpeedCurve | null;
  /** Authored reverse playback. */
  reversed: boolean;
  /**
   * Freeze hold point, WINDOW-relative ms (0 = trimStart), NaN when unset —
   * identical base to buildVideoSegments' segment times.
   */
  freezeFrameMs: number;
  /** Freeze hold output duration (ms). */
  freezeDurationMs: number;
}

/** One transcribable video clip discovered in a document. */
export interface TranscribableClip {
  /** Page id the clip lives on. */
  pageId: string;
  /** Index into document.pages — used for page timeline starts. */
  pageIndex: number;
  /** Media layer id — provenance stored on each cue row. */
  layerId: string;
  spec: CreatorTranscriptionClipSpec;
}

/**
 * Parse a media-layer payload into a clip spec, or null when the layer is
 * not a usable video clip. Mirrors the export's field reads:
 *   trimStartMs/trimEndMs/videoDurationMs/speed/reversed/freezeFrameMs/
 *   freezeDurationMs/speedCurve/volume — with the same clamps and the same
 *   effectiveEndMs fallback (trimEnd ≤ trimStart → source duration).
 *
 * A clip is rejected (null) when:
 *   - it is muted (`volume === 0` — the render plays no audio for it, so
 *     there is no audible speech to caption), or
 *   - no positive trim window can be resolved (windowMs ≤ 0).
 */
export function parseVideoClipSpec(payload: Record<string, unknown>): CreatorTranscriptionClipSpec | null {
  if (payload['mediaType'] !== 'video') return null;
  // Mute is authored as volume === 0 (the composition schema has no
  // dedicated mute flag; the timeline audio panel writes volume 0). A muted
  // clip renders silent — transcribing it would caption speech nobody hears.
  if (num(payload['volume'], 1) === 0) return null;

  const trimStartMs = num(payload['trimStartMs'], 0);
  const trimEndMs = num(payload['trimEndMs'], 0);
  const sourceDurationMs = num(payload['videoDurationMs'], 0);
  // Mirrors compositionRenderer: effectiveEndMs falls back to the source
  // duration when trimEnd does not extend past trimStart.
  const effectiveEndMs = trimEndMs > trimStartMs ? trimEndMs : sourceDurationMs;
  const windowMs = effectiveEndMs > trimStartMs ? effectiveEndMs - trimStartMs : 0;
  if (!Number.isFinite(windowMs) || windowMs <= 0) return null;

  return {
    windowMs,
    trimStartMs,
    trimEndMs: effectiveEndMs,
    speed: clamp(num(payload['speed'], 1), SPEED_MIN, SPEED_MAX),
    speedCurve: parseSpeedCurve(payload['speedCurve']),
    reversed: bool(payload['reversed'], false),
    freezeFrameMs: num(payload['freezeFrameMs'], NaN),
    freezeDurationMs: num(payload['freezeDurationMs'], 0),
  };
}

/**
 * Find every transcribable video clip in a composition document.
 *
 * Clip selection mirrors the renderers' "page primary media" rule: the
 * FIRST visible media layer (`type === 'media'`, not hidden, opacity > 0)
 * whose payload declares `mediaType: 'video'` and carries a fetchable
 * source reference (`mediaUri` or `mediaFinalizationId`). Pages whose
 * primary media is an image — or which have no visible media layer —
 * contribute no clip. `pageId` restricts the walk to one page; an unknown
 * pageId simply yields an empty list (the caller distinguishes
 * page-not-found from no-video itself).
 */
export function findTranscribableClips(document: unknown, pageId?: string): TranscribableClip[] {
  if (!isRecord(document) || !Array.isArray(document['pages'])) return [];
  const clips: TranscribableClip[] = [];

  document['pages'].forEach((rawPage, pageIndex) => {
    if (!isRecord(rawPage)) return;
    const page = rawPage;
    const id = str(page['id'], `page-${pageIndex}`);
    if (pageId !== undefined && id !== pageId) return;
    const layers = Array.isArray(page['layers']) ? page['layers'] : [];

    for (const rawLayer of layers) {
      if (!isRecord(rawLayer)) continue;
      const layer = rawLayer;
      if (layer['type'] !== 'media' || layer['hidden'] === true) continue;
      if (!(Number(layer['opacity'] ?? 1) > 0)) continue;
      const payload = isRecord(layer['payload']) ? layer['payload'] : null;
      if (!payload) continue;
      // Only the page's primary (first visible) media layer can carry the
      // clip's audio — later media layers are overlays the export rejects
      // anyway, so they are never transcription sources.
      const spec = parseVideoClipSpec(payload);
      if (!spec) {
        // First visible media layer decided the page's kind: an image (or
        // muted/non-video media) primary means this page has no clip.
        return;
      }
      const hasSource =
        (typeof payload['mediaUri'] === 'string' && payload['mediaUri'].length > 0)
        || (typeof payload['mediaFinalizationId'] === 'string' && payload['mediaFinalizationId'].length > 0);
      if (!hasSource) return;
      clips.push({
        pageId: id,
        pageIndex,
        layerId: str(layer['id'], ''),
        spec,
      });
      return; // first visible media layer only — one clip per page
    }
  });

  return clips;
}

// ── Segment model (mirrors buildVideoSegments/segmentsOutputDurationMs) ──

type ClipSegment =
  | { kind: 'play'; srcStartMs: number; srcEndMs: number; speed: number }
  | { kind: 'freeze'; atSourceMs: number; outDurMs: number };

/** How many sub-segments a speed curve is subdivided into — identical to
 *  the export's SPEED_CURVE_SEGMENTS (24). */
const SPEED_CURVE_SEGMENTS = 24;

/**
 * Build the FORWARD (pre-reversal) output-ordered segment list for a clip —
 * a line-for-line mirror of `buildVideoSegments` in compositionRenderer.ts:
 * curve → 24 midpoint-sampled subdivisions clamped to [0.25, 4]; freeze →
 * skip-under split of the containing play segment. Segment source times
 * are window-relative (0 = trimStartMs), matching the provider's clock.
 */
export function buildClipSegments(spec: CreatorTranscriptionClipSpec): ClipSegment[] {
  let segs: ClipSegment[];
  if (spec.speedCurve) {
    segs = [];
    const n = SPEED_CURVE_SEGMENTS;
    for (let i = 0; i < n; i++) {
      const p0 = i / n;
      const p1 = (i + 1) / n;
      const s = clamp(sampleSpeedCurve(spec.speedCurve, (p0 + p1) / 2), SPEED_MIN, SPEED_MAX);
      segs.push({
        kind: 'play',
        srcStartMs: p0 * spec.windowMs,
        srcEndMs: p1 * spec.windowMs,
        speed: s,
      });
    }
  } else {
    segs = [{
      kind: 'play',
      srcStartMs: 0,
      srcEndMs: spec.windowMs,
      speed: spec.speed,
    }];
  }

  // Freeze hold with skip-under semantics — verbatim mirror of the export:
  // the containing play segment splits into pre / freeze / post where post
  // resumes freezeDurationMs * segmentSpeed later in SOURCE time (the
  // frozen window's source content is skipped).
  const { freezeFrameMs, freezeDurationMs } = spec;
  if (Number.isFinite(freezeFrameMs) && freezeDurationMs > 0
    && freezeFrameMs >= 0 && freezeFrameMs < spec.windowMs) {
    const out: ClipSegment[] = [];
    for (const seg of segs) {
      if (seg.kind !== 'play' || freezeFrameMs < seg.srcStartMs || freezeFrameMs >= seg.srcEndMs) {
        out.push(seg);
        continue;
      }
      const skipMs = freezeDurationMs * seg.speed;
      if (freezeFrameMs > seg.srcStartMs) {
        out.push({ kind: 'play', srcStartMs: seg.srcStartMs, srcEndMs: freezeFrameMs, speed: seg.speed });
      }
      out.push({ kind: 'freeze', atSourceMs: freezeFrameMs, outDurMs: freezeDurationMs });
      const postStart = freezeFrameMs + skipMs;
      if (postStart < seg.srcEndMs) {
        out.push({ kind: 'play', srcStartMs: postStart, srcEndMs: seg.srcEndMs, speed: seg.speed });
      }
    }
    segs = out;
  }
  return segs;
}

// Intersection distributes over the ClipSegment union so `kind`
// discrimination still narrows to the play/freeze member shapes.
type PositionedSegment = ClipSegment & {
  /** Absolute output offset (clip-relative ms) where this segment begins. */
  outStartMs: number;
};

/**
 * Segments in OUTPUT order with cumulative output offsets — the reversal
 * mirror of the export's `order.reverse()` concat. For `reversed` clips the
 * segment list is reversed AND each play segment's content is mirrored
 * (handled inside the interval mapper, which needs the direction flag).
 */
function outputOrderedSegments(spec: CreatorTranscriptionClipSpec): PositionedSegment[] {
  const forward = buildClipSegments(spec);
  const ordered = spec.reversed ? [...forward].reverse() : forward;
  let acc = 0;
  return ordered.map((seg) => {
    const positioned: PositionedSegment = { ...seg, outStartMs: acc };
    acc += seg.kind === 'play'
      ? (seg.srcEndMs - seg.srcStartMs) / seg.speed
      : seg.outDurMs;
    return positioned;
  });
}

/** Total clip output duration in ms (identical forward or reversed). */
export function clipOutputDurationMs(spec: CreatorTranscriptionClipSpec): number {
  return outputOrderedSegments(spec).reduce(
    (total, seg) => total + (seg.kind === 'play'
      ? (seg.srcEndMs - seg.srcStartMs) / seg.speed
      : seg.outDurMs),
    0,
  );
}

export interface ClipOutputInterval {
  /** Clip-relative output ms, half-open [startMs, endMs). */
  startMs: number;
  endMs: number;
}

/**
 * Map a provider (window-relative source) interval onto the clip's output
 * timeline. Returns zero or more disjoint output intervals in output order:
 *
 *   - constant speed / curve / trim: exactly one interval per audible
 *     play-segment intersection — piecewise-exact vs the export graph.
 *   - freeze: source inside the skipped span or the hold maps to silence —
 *     an interval fully inside produces NO output interval (dropped); one
 *     spanning audible + skipped regions splits into one interval per
 *     audible piece.
 *   - reversed: output positions mirror — the same source interval lands
 *     at the symmetric output position, matching the export's reversed
 *     concat.
 *
 * Inputs/outputs are clip-relative ms; the caller adds the page's absolute
 * timeline start. Non-finite or empty inputs yield [].
 */
export function mapSourceIntervalToClipOutput(
  spec: CreatorTranscriptionClipSpec,
  srcStartMs: number,
  srcEndMs: number,
): ClipOutputInterval[] {
  if (!Number.isFinite(srcStartMs) || !Number.isFinite(srcEndMs) || srcEndMs <= srcStartMs) {
    return [];
  }

  const intervals: ClipOutputInterval[] = [];
  for (const seg of outputOrderedSegments(spec)) {
    if (seg.kind !== 'play') continue; // freeze holds emit silence — no audio to caption
    const is = Math.max(srcStartMs, seg.srcStartMs);
    const ie = Math.min(srcEndMs, seg.srcEndMs);
    if (ie <= is) continue;

    let o1: number;
    let o2: number;
    if (spec.reversed) {
      // Content mirrored inside the segment: output offset 0 of this
      // segment shows source srcEndMs, offset (srcEnd−srcStart)/speed
      // shows srcStartMs — identical to the export's per-segment reverse.
      o1 = seg.outStartMs + (seg.srcEndMs - ie) / seg.speed;
      o2 = seg.outStartMs + (seg.srcEndMs - is) / seg.speed;
    } else {
      o1 = seg.outStartMs + (is - seg.srcStartMs) / seg.speed;
      o2 = seg.outStartMs + (ie - seg.srcStartMs) / seg.speed;
    }
    if (Number.isFinite(o1) && Number.isFinite(o2) && o2 > o1) {
      intervals.push({ startMs: o1, endMs: o2 });
    }
  }
  return intervals;
}

// ── Page timeline starts (mirrors compositionPageTimelineStarts) ──────

/**
 * Mirror of `numberInRange` in compositionVideoSequence.ts — same throw on
 * a present-but-invalid value so a broken document fails transcription the
 * same way it fails export.
 */
function numberInRange(value: unknown, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error('The video document contains an invalid audio or duration value');
  }
  return value;
}

/**
 * Mirror of `declaredPageSpanMs` — the page's contribution to the stitched
 * timeline. Video pages span their trim window at the SCALAR speed (the
 * export's own page-placement rule; curve/freeze/reverse do not alter the
 * declared span — a known export approximation this mirrors verbatim).
 */
function declaredPageSpanMs(page: Record<string, unknown>): number {
  const layers = Array.isArray(page['layers']) ? page['layers'] : [];
  const mediaLayer = layers.find(
    (layer): layer is Record<string, unknown> =>
      isRecord(layer) && layer['type'] === 'media' && isRecord(layer['payload']),
  );
  const payload = isRecord(mediaLayer?.['payload']) ? mediaLayer['payload'] : null;
  if (payload?.['mediaType'] !== 'video') {
    return numberInRange(page['durationMs'], 5000, 500, 60_000);
  }
  const sourceDurationMs = numberInRange(
    payload['videoDurationMs'],
    numberInRange(page['durationMs'], 5000, 500, 60_000),
    1,
    24 * 60 * 60 * 1000,
  );
  const trimStartMs = numberInRange(payload['trimStartMs'], 0, 0, sourceDurationMs);
  const requestedEndMs = numberInRange(payload['trimEndMs'], sourceDurationMs, 0, sourceDurationMs);
  const trimEndMs = requestedEndMs > trimStartMs ? requestedEndMs : sourceDurationMs;
  const speed = numberInRange(payload['speed'], 1, SPEED_MIN, SPEED_MAX);
  return Math.max(0, (trimEndMs - trimStartMs) / speed);
}

/**
 * Absolute start of each page on the document timeline — a line-for-line
 * mirror of `compositionPageTimelineStarts` in compositionVideoSequence.ts
 * (transition-overlap fold via the vendored transitionGraph). Cues are
 * placed at `starts[pageIndex] + clipOutputOffset`.
 */
export function transcriptionPageTimelineStarts(pages: unknown[]): number[] {
  let accumulatedMs = 0;
  return pages.map((rawPage, index) => {
    const page = isRecord(rawPage) ? rawPage : {};
    const spanMs = declaredPageSpanMs(page);
    if (index === 0) {
      accumulatedMs = spanMs;
      return 0;
    }
    const prev = isRecord(pages[index - 1]) ? pages[index - 1] as Record<string, unknown> : {};
    const transitionId = typeof prev['transitionId'] === 'string' ? prev['transitionId'] : undefined;
    const transition = resolveTransitionSpec(transitionId);
    const requestedMs = transition?.xfade || transition?.previewOnly
      ? resolveTransitionDurationMs(
          transitionId,
          typeof prev['transitionDurationMs'] === 'number' ? prev['transitionDurationMs'] : undefined,
        )
      : 0;
    const overlaps = requestedMs > 0 && requestedMs < accumulatedMs && requestedMs < spanMs;
    const startMs = overlaps ? accumulatedMs - requestedMs : accumulatedMs;
    accumulatedMs = startMs + spanMs;
    return startMs;
  });
}
