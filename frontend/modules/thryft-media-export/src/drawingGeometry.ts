import { resolveBrushLook, type ResolvedBrush } from './brushGraph';
import {
  DEFAULT_EMOJI_CHARACTER,
  DEFAULT_EMOJI_ROTATION_RANGE,
  DEFAULT_EMOJI_STAMP_JITTER,
  DEFAULT_EMOJI_STAMP_SIZE,
  DEFAULT_EMOJI_STAMP_SPACING,
} from './drawingDefaults';

export interface DrawingStroke {
  points: Array<{ x: number; y: number }>;
  color: string;
  width: number;
  tool: 'pen' | 'marker' | 'highlighter' | 'neon' | 'glow' | 'chalk' | 'eraser' | 'emoji'
    | 'wiggle' | 'electricity' | 'glitter' | 'water' | 'pixelate';
  opacity?: number;
  sourceWidth?: number;
  sourceHeight?: number;
  emoji?: string;
  emojiSize?: number;
  emojiSpacing?: number;
  emojiJitter?: number;
  emojiRotation?: number;
  emojiArtworkId?: string;
}

/** One emoji stroke's fields, resolved to the documented defaults. */
export interface EmojiStrokeFields {
  emoji: string; size: number; spacing: number; jitter: number; rotationRange: number;
}

/**
 * Read an emoji stroke without each surface inventing its own recovery value; the values come from
 * `./drawingDefaults`, which the store schemas and the migration seam read too. An empty character counts
 * as absent: `stroke.emoji ?? ''` reached `requireDrawingEmojiArtwork('')`, which throws, so one record
 * drew on the web preview and failed on the canvas and in export.
 */
export function emojiStrokeFields(stroke: Pick<DrawingStroke,
  'emoji' | 'emojiSize' | 'emojiSpacing' | 'emojiJitter' | 'emojiRotation'>): EmojiStrokeFields {
  const orDefault = <T>(given: T | undefined, fallback: T): T => (given === undefined || given === null ? fallback : given);
  return {
    emoji: typeof stroke.emoji === 'string' && stroke.emoji.length > 0 ? stroke.emoji : DEFAULT_EMOJI_CHARACTER,
    size: orDefault(stroke.emojiSize, DEFAULT_EMOJI_STAMP_SIZE),
    spacing: orDefault(stroke.emojiSpacing, DEFAULT_EMOJI_STAMP_SPACING),
    jitter: orDefault(stroke.emojiJitter, DEFAULT_EMOJI_STAMP_JITTER),
    rotationRange: orDefault(stroke.emojiRotation, DEFAULT_EMOJI_ROTATION_RANGE),
  };
}

interface DrawingPathWriter {
  moveTo(x: number, y: number): unknown;
  lineTo(x: number, y: number): unknown;
  cubicTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): unknown;
}

/** The same Catmull-Rom curve is used while drawing, replaying and exporting. */
export function traceDrawingPath(path: DrawingPathWriter, points: Array<{ x: number; y: number }>, tension = 0.5): void {
  'worklet';
  if (points.length === 0) return;
  path.moveTo(points[0].x, points[0].y);
  if (points.length === 1) {
    // A round-capped, nonzero segment makes a tap visible on every renderer.
    path.lineTo(points[0].x + 0.001, points[0].y + 0.001);
    return;
  }
  if (points.length === 2) { path.lineTo(points[1].x, points[1].y); return; }
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i]; const p2 = points[i + 1]; const p3 = points[i + 2] ?? p2;
    path.cubicTo(p1.x + (p2.x - p0.x) * tension / 6, p1.y + (p2.y - p0.y) * tension / 6,
      p2.x - (p3.x - p1.x) * tension / 6, p2.y - (p3.y - p1.y) * tension / 6, p2.x, p2.y);
  }
}

export function drawingWidthScale(sourceWidth: number | undefined, renderedWidth: number): number {
  return sourceWidth && Number.isFinite(sourceWidth) && sourceWidth > 0 ? renderedWidth / sourceWidth : 1;
}

/**
 * Resolve a stroke's paint passes through the canonical brush graph
 * (`./brushGraph` — the same table the backend vendors). `strokeWidthPx`
 * is the authored width in this renderer's units; `canvasHeightPx` is the
 * drawing layer's rendered height in the same units.
 *
 * Returns the resolved core pass, an optional halo pass (dilated + blurred
 * — drawn UNDER the core), and an optional roughen graph (per-stroke
 * displacement/tooth/erode layer) — no more stacked plus-blend neon.
 */
export function drawingPaintPasses(
  tool: DrawingStroke['tool'],
  strokeWidthPx: number,
  canvasHeightPx: number,
  opacity = 1,
): ResolvedBrush {
  const resolved = resolveBrushLook(tool, strokeWidthPx, canvasHeightPx);
  // Eraser semantics: a dstOut stroke clears at full strength regardless of
  // the author's opacity slider.
  if (resolved.core.blend === 'dstOut') return resolved;
  const alpha = Math.max(0, Math.min(1, opacity));
  return {
    ...resolved,
    core: { ...resolved.core, alpha: resolved.core.alpha * alpha },
    halo: resolved.halo
      ? { ...resolved.halo, alpha: resolved.halo.alpha * alpha }
      : undefined,
  };
}
