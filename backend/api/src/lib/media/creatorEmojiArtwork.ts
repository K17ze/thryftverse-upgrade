import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const ARTWORK_ID = 'twemoji-17.0.3';
/* The catalog is a shipped data asset, and this pin is what makes it one: the
 * bytes served here and the bytes the client packages (`modules/thryft-media-export/assets/creator-emoji`)
 * are the same file, so a composition either side can draw the other can draw
 * too. The pin changes only when the asset file changes - adding artwork from
 * the same pinned upstream commit moves the hash, never the artwork version,
 * because persisted strokes are keyed by `ARTWORK_ID`, not by the glyph count. */
const CATALOG_SHA256 = 'dee07bd1e96103459138f758c75cbb9a1f8fa30c37ffce00368a3e088699bd43';
const schema = z.object({ artworkId: z.literal(ARTWORK_ID), assets: z.record(z.object({
  svg: z.string(), width: z.number().positive().max(360), height: z.number().positive().max(360),
  sha256: z.string().length(64),
})) });
let catalog: z.infer<typeof schema> | undefined;

/** Only the shipped, hash-pinned catalog is used. Request data never selects a file or remote URL. */
export function creatorEmojiArtwork(emoji: string, artworkId = ARTWORK_ID) {
  if (artworkId !== ARTWORK_ID) throw new Error('Unsupported emoji artwork version');
  if (!catalog) {
    const bytes = readFileSync(fileURLToPath(new URL('../../../assets/creator-emoji/catalog.json', import.meta.url)));
    if (createHash('sha256').update(bytes).digest('hex') !== CATALOG_SHA256) throw new Error('Required emoji artwork catalog failed verification');
    catalog = schema.parse(JSON.parse(bytes.toString('utf8')));
  }
  if (!Object.hasOwn(catalog.assets, emoji)) throw new Error('Required emoji artwork is unavailable');
  return catalog.assets[emoji];
}
