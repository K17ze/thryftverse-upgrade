/**
 * Mirror test — the backend vendors `motionEffects.ts` verbatim. Any drift
 * between the two copies means the preview transform overlay and the
 * FFmpeg staircase diverge, so this fails before it can ship.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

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
});
