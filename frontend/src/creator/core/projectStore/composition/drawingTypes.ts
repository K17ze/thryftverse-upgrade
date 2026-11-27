/**
 * DrawingTypes — shared type definitions for the drawing workspace.
 *
 * Per spec 07_MEDIA_TOOLCHAIN: freehand strokes with brush types
 * (pen, marker, highlighter, neon, eraser, emoji). Points are normalized
 * 0–1 relative to the drawing canvas bounds, so a drawing can be rendered
 * at any resolution.
 *
 * BrushType is the persisted tool vocabulary, not a second copy of it. It comes from
 * CREATOR_DRAW_TOOL_IDS — the zero-import domain module the draw-layer payload validates against
 * (composition/layers.ts:631 `tool: z.enum(CREATOR_DRAW_TOOL_IDS)`) and the web document port reads,
 * with packages/domain/creatorCompositionSchema.test.cjs holding that vocabulary and
 * CREATOR_DRAWING_TOOL_CATALOG (the toolbar order) in step with each other. Writing the same thirteen
 * ids out again here put the workspace outside that gate: a brush added to the vocabulary would have
 * reached the app as a rejected save, and a brush added here would not have persisted. Derived from the
 * vocabulary, the mismatch is a compile error in the file that owns the brush table — DrawingBrushes.ts
 * is `Record<BrushType, BrushSpec>` — which is where adding a brush belongs.
 */
import { CREATOR_DRAW_TOOL_IDS } from '../../../../../../packages/domain/creatorCompositionVocabulary';

export type BrushType = (typeof CREATOR_DRAW_TOOL_IDS)[number];

/**
 * Emoji brush configuration. Each stamp uses pinned licensed SVG artwork
 * on the Skia canvas, spaced `spacing` px apart along the drag path.
 */
export interface EmojiBrushConfig {
  /** The emoji character to stamp (e.g. "🔥"). */
  emoji: string;
  /** Render size of each emoji stamp in px. */
  size: number;
  /** Distance between consecutive stamps in px. */
  spacing: number;
  /**
   * Rotation variation per stamp in degrees. 0 = fixed upright;
   * >0 = random rotation within ±rotation degrees.
   */
  rotation: number;
  /** Random position offset 0–1 as a fraction of stamp size. */
  jitter: number;
  /** Immutable bundled artwork version; absent on historical system-font drafts. */
  artworkId?: string;
}

export interface Stroke {
  id: string;
  brushType: BrushType;
  color: string;
  size: number;
  /** User-controlled opacity 0–1 (multiplied with brush-specific opacity). */
  opacity?: number;
  points: { x: number; y: number }[];
  /** Emoji brush config — present only when brushType === 'emoji'. */
  emojiConfig?: EmojiBrushConfig;
}

export interface DrawingDocument {
  strokes: Stroke[];
  width: number;
  height: number;
}
