import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const ARTWORK_ID = 'twemoji-17.0.3';
const CATALOG_SHA256 = '6abbbc392238bdb96435454330e2e9a130b002025615cbb639a9174271186597';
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
