/**
 * Mirror test — the backend vendors `chromaKey.ts` verbatim (the
 * colorPipeline.ts/brushGraph.ts/transitionGraph.ts pattern). The two
 * copies define one contract: the chroma-distance keying maths the
 * Skia preview, the on-device export and the backend raster/FFmpeg
 * paths all resolve. Any drift means preview and export diverge, so
 * this fails before it can ship.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const FRONTEND = resolve(
  __dirname,
  '../../../modules/thryft-media-export/src/chromaKey.ts',
);
const BACKEND = resolve(
  __dirname,
  '../../../../backend/api/src/lib/media/chromaKey.ts',
);

describe('chromaKey.ts mirror', () => {
  it('the frontend and backend copies are byte-identical', () => {
    const fe = readFileSync(FRONTEND, 'utf8');
    const be = readFileSync(BACKEND, 'utf8');
    expect(fe).toBe(be);
  });
});
