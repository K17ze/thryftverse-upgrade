/**
 * drawingMigrator — versioned migration for persisted draw-layer payloads.
 *
 * Snap parity (§A.4 `DrawingSnapDocMigrator` / `DrawingEntityValue`): drawing
 * state migrates with the document schema instead of trusting that a payload
 * written by an older build still matches the workspace's expectations. The
 * migrator runs at the single seam where persisted data re-enters the editor
 * (`workspaceDrawing`), is deterministic, and is idempotent — migrating a
 * current payload is a no-op.
 *
 * v0 → v1 semantics:
 *   - unknown/legacy `tool` values fall back to 'pen' (pre-pills builds);
 *   - non-finite point coordinates are dropped; a stroke with no surviving
 *     points is dropped (it cannot render);
 *   - authored params are clamped to the stroke schema's ranges;
 *   - emoji strokes are normalized to a complete config with pinned artwork;
 *   - a missing/invalid `sourceWidth|sourceHeight` pair becomes undefined so
 *     authored-unit scaling stays at its documented fallback.
 *
 * Pure module — no RN imports.
 */
import type { CreatorLayer } from '../../core/projectStore/composition';
import type { BrushType } from '../../core/projectStore/composition/drawingTypes';
import { DRAWING_EMOJI_ARTWORK_ID } from '../../../../modules/thryft-media-export/src/drawingEmojiArtwork';

export const DRAWING_DOC_VERSION = 1;

type DrawPayload = Extract<CreatorLayer, { type: 'draw' }>['payload'];
type DrawStrokePayload = DrawPayload['strokes'][number];

const VALID_TOOLS = new Set<BrushType>([
  'pen', 'marker', 'highlighter', 'neon', 'glow', 'chalk', 'eraser', 'emoji',
  'wiggle', 'electricity', 'glitter', 'water', 'pixelate',
]);
const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Migrate one stroke. Returns null when nothing renderable survives. */
function migrateStroke(raw: DrawStrokePayload): DrawStrokePayload | null {
  const stroke = raw as Record<string, unknown>;
  const points = Array.isArray(stroke.points)
    ? stroke.points.filter(
        (point): point is { x: number; y: number } =>
          !!point && typeof point === 'object' && finite(point.x) && finite(point.y),
      )
    : [];
  if (points.length === 0) return null;

  const tool = VALID_TOOLS.has(stroke.tool as BrushType) ? (stroke.tool as BrushType) : 'pen';
  const width = finite(stroke.width) && stroke.width > 0 ? clamp(stroke.width, 0.05, 10000) : 4;
  const opacity = finite(stroke.opacity) ? clamp(stroke.opacity, 0, 1) : undefined;
  const color = typeof stroke.color === 'string' && HEX_RE.test(stroke.color) ? stroke.color : '#ffffff';
  const sourceWidth = finite(stroke.sourceWidth) && stroke.sourceWidth > 0 ? stroke.sourceWidth : undefined;
  const sourceHeight = finite(stroke.sourceHeight) && stroke.sourceHeight > 0 ? stroke.sourceHeight : undefined;

  const migrated: DrawStrokePayload = {
    points,
    color,
    width,
    opacity,
    tool,
    // Emoji stamp params are required schema fields with defaults — every
    // stroke carries them, matching what the adapter writes.
    emojiSize: finite(stroke.emojiSize) && stroke.emojiSize > 0
      ? clamp(stroke.emojiSize, 0.05, 10000)
      : 32,
    emojiSpacing: finite(stroke.emojiSpacing) && stroke.emojiSpacing > 0
      ? clamp(stroke.emojiSpacing, 0.05, 10000)
      : 24,
    emojiJitter: finite(stroke.emojiJitter) ? clamp(stroke.emojiJitter, 0, 1) : 0,
    sourceWidth,
    sourceHeight,
  };

  if (tool === 'emoji') {
    migrated.emoji = typeof stroke.emoji === 'string' && stroke.emoji.length > 0 ? stroke.emoji : '🔥';
    migrated.emojiRotation = finite(stroke.emojiRotation) ? clamp(stroke.emojiRotation, 0, 180) : undefined;
    migrated.emojiArtworkId =
      typeof stroke.emojiArtworkId === 'string' && stroke.emojiArtworkId.length > 0
        ? stroke.emojiArtworkId
        : DRAWING_EMOJI_ARTWORK_ID;
  }

  return migrated;
}

/**
 * Migrate a persisted draw-layer payload to the current drawing document
 * version. Accepts already-parsed payload shapes (and tolerates legacy
 * fields at runtime) — the output always satisfies the current stroke
 * schema. Idempotent: `migrate(migrate(p))` deep-equals `migrate(p)`.
 */
export function migrateDrawPayload(payload: DrawPayload): DrawPayload {
  const strokes = (payload.strokes ?? [])
    .map(migrateStroke)
    .filter((stroke): stroke is DrawStrokePayload => stroke !== null);
  const opacity = finite(payload.opacity) ? clamp(payload.opacity, 0, 1) : 1;
  return { ...payload, strokes, opacity };
}
