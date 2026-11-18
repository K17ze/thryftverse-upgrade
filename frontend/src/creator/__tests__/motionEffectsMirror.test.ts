/**
 * Mirror test — the backend vendors `motionEffects.ts` verbatim. Any drift
 * between the two copies means the preview transform overlay and the
 * FFmpeg staircase diverge, so this fails before it can ship.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { SPEED_MAX, SPEED_MIN } from '../../../modules/thryft-media-export/src/speedCurve';

const FRONTEND = resolve(
  __dirname,
  '../../../modules/thryft-media-export/src/motionEffects.ts',
);
const BACKEND = resolve(
  __dirname,
  '../../../../backend/api/src/lib/media/motionEffects.ts',
);

describe('motionEffects.ts mirror', () => {
  it('the frontend and backend copies are byte-identical', () => {
    const fe = readFileSync(FRONTEND, 'utf8');
    const be = readFileSync(BACKEND, 'utf8');
    expect(fe).toBe(be);
  });

  // motionEffects.ts is import-free by contract: a mirrored file cannot
  // `import { SPEED_MIN }` because the backend resolves `./sibling.js` and
  // this tree resolves `./sibling`, which would break byte identity. Its
  // effective-clip-duration calc therefore re-derives the scalar-speed band
  // as literals. This assertion is what keeps those literals honest: if
  // SPEED_MIN/SPEED_MAX ever move, the preview duration math and the export
  // duration math must move with them or the two renderers disagree about
  // how long a slowed clip runs.
  it('the hand-derived speed band equals speedCurve SPEED_MIN/SPEED_MAX', () => {
    const src = readFileSync(FRONTEND, 'utf8');
    const band = src.match(
      /Math\.max\(([\d.]+),\s*Math\.min\(([\d.]+),\s*payload\.speed\b/,
    );
    expect(band, 'motionEffects.ts no longer clamps payload.speed inline').not.toBeNull();
    expect(Number(band![1])).toBe(SPEED_MIN);
    expect(Number(band![2])).toBe(SPEED_MAX);
  });
});
