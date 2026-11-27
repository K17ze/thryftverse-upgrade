import type { CreatorLayer } from '../../core/projectStore/composition';
import type { DrawingDocument } from '../../core/projectStore/composition/drawingTypes';
import { drawingWidthScale, emojiStrokeFields } from '../../../../modules/thryft-media-export/src/drawingGeometry';
import {
  DEFAULT_EMOJI_STAMP_JITTER,
  DEFAULT_EMOJI_STAMP_SIZE,
  DEFAULT_EMOJI_STAMP_SPACING,
} from '../../../../modules/thryft-media-export/src/drawingDefaults';
import { DRAWING_EMOJI_ARTWORK_ID } from '../../../../modules/thryft-media-export/src/drawingEmojiArtwork';
import { migrateDrawPayload } from './drawingMigrator';

type DrawPayload = Extract<CreatorLayer, { type: 'draw' }>['payload'];

export function compositionDrawingStrokes(drawing: DrawingDocument): DrawPayload['strokes'] {
  if (![drawing.width, drawing.height].every(Number.isFinite) || drawing.width <= 0 || drawing.height <= 0) {
    throw new Error('Drawing dimensions are unavailable');
  }
  return drawing.strokes.map(stroke => ({
    points: stroke.points.map(point => ({ x: point.x / drawing.width, y: point.y / drawing.height })),
    color: stroke.color, width: stroke.size, opacity: stroke.opacity ?? 1, tool: stroke.brushType,
    emoji: stroke.emojiConfig?.emoji, emojiSize: stroke.emojiConfig?.size ?? DEFAULT_EMOJI_STAMP_SIZE,
    emojiSpacing: stroke.emojiConfig?.spacing ?? DEFAULT_EMOJI_STAMP_SPACING, emojiJitter: stroke.emojiConfig?.jitter ?? DEFAULT_EMOJI_STAMP_JITTER,
    emojiRotation: stroke.emojiConfig?.rotation,
    emojiArtworkId: stroke.brushType === 'emoji' ? stroke.emojiConfig?.artworkId ?? DRAWING_EMOJI_ARTWORK_ID : undefined,
    sourceWidth: drawing.width, sourceHeight: drawing.height,
  }));
}

export function workspaceDrawing(payload: DrawPayload, width: number, height: number): DrawingDocument {
  // SnapDoc-style migrator seam — persisted payloads pass through the
  // versioned migrator before the workspace reads them.
  const migrated = migrateDrawPayload(payload);
  return { width, height, strokes: migrated.strokes.map((stroke, index) => {
    const scale = drawingWidthScale(stroke.sourceWidth, width);
    const emoji = stroke.tool === 'emoji' ? emojiStrokeFields(stroke) : undefined;
    return { id: `restored_${index}`, brushType: stroke.tool, color: stroke.color,
      size: stroke.width * scale, opacity: stroke.opacity,
      points: stroke.points.map(point => ({ x: point.x * width, y: point.y * height })),
      emojiConfig: emoji ? { emoji: emoji.emoji, size: emoji.size * scale,
        spacing: emoji.spacing * scale, jitter: emoji.jitter, rotation: emoji.rotationRange,
        artworkId: stroke.emojiArtworkId ?? DRAWING_EMOJI_ARTWORK_ID } : undefined,
    };
  }) };
}
