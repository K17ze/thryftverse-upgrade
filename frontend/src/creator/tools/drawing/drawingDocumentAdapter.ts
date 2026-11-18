import type { CreatorLayer } from '../../core/projectStore/composition';
import type { DrawingDocument } from '../../core/projectStore/composition/drawingTypes';
import { drawingWidthScale } from '../../../../modules/thryft-media-export/src/drawingGeometry';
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
    emoji: stroke.emojiConfig?.emoji, emojiSize: stroke.emojiConfig?.size ?? 32,
    emojiSpacing: stroke.emojiConfig?.spacing ?? 24, emojiJitter: stroke.emojiConfig?.jitter ?? 0,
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
    return { id: `restored_${index}`, brushType: stroke.tool, color: stroke.color,
      size: stroke.width * scale, opacity: stroke.opacity,
      points: stroke.points.map(point => ({ x: point.x * width, y: point.y * height })),
      emojiConfig: stroke.tool === 'emoji' ? { emoji: stroke.emoji ?? '', size: stroke.emojiSize * scale,
        spacing: stroke.emojiSpacing * scale, jitter: stroke.emojiJitter, rotation: stroke.emojiRotation ?? 15,
        artworkId: stroke.emojiArtworkId ?? DRAWING_EMOJI_ARTWORK_ID } : undefined,
    };
  }) };
}
