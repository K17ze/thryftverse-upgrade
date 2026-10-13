import { Skia, type SkSVG } from '@shopify/react-native-skia';
import { requireDrawingEmojiArtwork } from './drawingEmojiArtwork';
import type { DrawingStroke } from './drawingGeometry';

interface Layer { hidden: boolean; opacity: number; type: string; payload: { opacity?: number; strokes?: DrawingStroke[] } }

/** An export owns its SVG DOMs. No platform-font or missing-artwork substitution is allowed. */
export function loadDrawingEmojiResources(layers: Layer[]): Map<string, SkSVG> {
  const resources = new Map<string, SkSVG>();
  try {
    for (const layer of layers) {
      if (layer.type !== 'draw' || layer.hidden || layer.opacity <= 0 || (layer.payload.opacity ?? 1) <= 0) continue;
      for (const stroke of layer.payload.strokes ?? []) {
        if (stroke.tool !== 'emoji' || !stroke.points.length) continue;
        const artwork = requireDrawingEmojiArtwork(stroke.emoji ?? '', stroke.emojiArtworkId);
        if (resources.has(artwork.sha256)) continue;
        const svg = Skia.SVG.MakeFromString(artwork.svg);
        if (!svg) throw new Error('Emoji artwork could not be rendered. Your drawing is preserved.');
        resources.set(artwork.sha256, svg);
      }
    }
    return resources;
  } catch (error) { for (const svg of resources.values()) svg.dispose(); throw error; }
}
