import { Skia, type SkSVG } from '@shopify/react-native-skia';
import { getDrawingEmojiArtwork, requireDrawingEmojiArtwork } from './drawingEmojiArtwork';
import type { DrawingStroke } from './drawingGeometry';
import { EMOJISLIDER_CARD, QUIZ_CARD, WEATHER_CARD } from './stickerCardGeometry';

interface Layer {
  hidden: boolean; opacity: number; type: string;
  payload: { opacity?: number; emoji?: unknown; strokes?: DrawingStroke[] };
}

/**
 * An export owns its SVG DOMs. No platform-font or missing-artwork substitution is
 * allowed. A `draw` layer stamps emoji from this set, and a quiz or an emoji
 * slider draws one as the first thing on its card — both read the same catalog
 * (`drawingEmojiArtwork.ts`), so both are loaded here rather than per renderer.
 */
export function loadDrawingEmojiResources(layers: Layer[]): Map<string, SkSVG> {
  const resources = new Map<string, SkSVG>();
  try {
    for (const layer of layers) {
      if (layer.hidden || layer.opacity <= 0 || (layer.payload.opacity ?? 1) <= 0) continue;
      if (layer.type === 'quiz' || layer.type === 'emojiSlider' || layer.type === 'weather') {
        const emoji = typeof layer.payload.emoji === 'string' && layer.payload.emoji.length > 0
          ? layer.payload.emoji
          : layer.type === 'quiz' ? QUIZ_CARD.defaultEmoji
            : layer.type === 'weather' ? WEATHER_CARD.defaultEmoji
              : EMOJISLIDER_CARD.defaultEmoji;
        // Loaded only when the artwork exists. A missing one is not this loader's
        // decision to make: `stickerCardRenderer.ts` names it as a capability
        // refusal the caller can answer, while a drawn emoji keeps the hard
        // refusal the gate and `requireDrawingEmojiArtwork` already give it.
        const artwork = getDrawingEmojiArtwork(emoji);
        if (!artwork || resources.has(artwork.sha256)) continue;
        const svg = Skia.SVG.MakeFromString(artwork.svg);
        if (!svg) throw new Error('Emoji artwork could not be rendered. Your sticker is preserved.');
        resources.set(artwork.sha256, svg);
        continue;
      }
      if (layer.type !== 'draw') continue;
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
