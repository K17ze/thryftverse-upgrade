import React from 'react';
import { Text } from 'react-native';
import { SvgXml } from 'react-native-svg';
import {
  getDrawingEmojiArtwork,
  requireDrawingEmojiArtwork,
} from '../../../modules/thryft-media-export/src/drawingEmojiArtwork';

/**
 * EmojiArtworkIcon — the one place this app paints an emoji an author picked.
 *
 * Three surfaces read it. The emoji-brush grid asks for `required`: its palette
 * is the catalog itself, so a glyph missing from it is a fault worth crashing
 * over rather than a brush that quietly drew something else. A sticker card takes
 * the fallback, because a card's payload can carry anything an imported document
 * or an older client left in it, and a composer must not lose a sticker over a
 * missing vector.
 *
 * The image export is the third surface and the only one with no third option:
 * it owns no colour-emoji face, so it refuses the composition outright
 * (`stickerCardRenderer.ts`) and the caller routes that refusal. Every glyph
 * either sticker sheet offers has artwork, so through the app the three surfaces
 * paint the same file — the same one the published render composites
 * (`creatorEmojiArtwork.ts`).
 */
export function EmojiArtworkIcon({ emoji, size, required = false }: {
  emoji: string;
  size: number;
  required?: boolean;
}) {
  const artwork = required ? requireDrawingEmojiArtwork(emoji) : getDrawingEmojiArtwork(emoji);
  if (!artwork) return <Text style={{ fontSize: size }}>{emoji}</Text>;
  return <SvgXml xml={artwork.svg} width={size} height={size} pointerEvents="none" accessible={false} />;
}
