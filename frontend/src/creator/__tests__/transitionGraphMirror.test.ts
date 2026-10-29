/**
 * Mirror test — the backend vendors `transitionGraph.ts` verbatim (the
 * colorPipeline.ts/brushGraph.ts pattern). The two copies define one
 * contract: the editor's transition evaluator and the backend's FFmpeg
 * `xfade` mapping. Any drift means preview and export diverge, so this
 * fails before it can ship.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const FRONTEND = resolve(
  __dirname,
  '../poster/transitions/engine/transitionGraph.ts',
);
const BACKEND = resolve(
  __dirname,
  '../../../../backend/api/src/lib/media/transitionGraph.ts',
);

describe('transitionGraph.ts mirror', () => {
  it('the frontend and backend copies are byte-identical', () => {
    const fe = readFileSync(FRONTEND, 'utf8');
    const be = readFileSync(BACKEND, 'utf8');
    expect(fe).toBe(be);
  });
});
