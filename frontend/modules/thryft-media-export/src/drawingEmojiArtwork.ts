import catalog from '../assets/creator-emoji/catalog.json';
import { DRAWING_EMOJI_ARTWORK_ID } from './drawingEmojiArtworkMeta';

export { DRAWING_EMOJI_ARTWORK_ID };
export const DRAWING_EMOJI_CREDIT_TITLE = `Twemoji ${catalog.version}`;
export const DRAWING_EMOJI_ATTRIBUTION = catalog.attribution;
export const DRAWING_EMOJI_LICENSE_URL = catalog.licenseUrl;
export const DRAWING_EMOJI_SOURCE_URL = catalog.sourceUrl;
export interface DrawingEmojiArtwork { svg: string; width: number; height: number; sha256: string; fileName: string }
const assets: Readonly<Record<string, DrawingEmojiArtwork>> = catalog.assets;

export function getDrawingEmojiArtwork(emoji: string, artworkId = DRAWING_EMOJI_ARTWORK_ID): DrawingEmojiArtwork | null {
  return artworkId === DRAWING_EMOJI_ARTWORK_ID && Object.hasOwn(assets, emoji) ? assets[emoji] : null;
}

export function requireDrawingEmojiArtwork(emoji: string, artworkId?: string): DrawingEmojiArtwork {
  const artwork = getDrawingEmojiArtwork(emoji, artworkId);
  if (!artwork) throw new Error('This emoji artwork is unavailable. Choose another emoji or remove its stroke.');
  return artwork;
}

export function emojiArtworkBounds(artwork: DrawingEmojiArtwork, size: number) {
  const scale = size / Math.max(artwork.width, artwork.height);
  return { width: artwork.width * scale, height: artwork.height * scale };
}
