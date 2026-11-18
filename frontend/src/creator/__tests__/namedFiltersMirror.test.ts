/**
 * namedFiltersMirror — the backend vendors `namedFilters.ts` verbatim (the
 * colorPipeline.ts / chromaKey.ts / transitionGraph.ts pattern). The two copies define one
 * vocabulary: the ids the recipe table implements, which the camera lens grammar, the poster
 * filter registry and every renderer resolve against. Drift here means a look exists on one
 * side of the boundary and not the other.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const FRONTEND = resolve(
  __dirname,
  '../../../modules/thryft-media-export/src/namedFilters.ts',
);
const BACKEND = resolve(
  __dirname,
  '../../../../backend/api/src/lib/media/namedFilters.ts',
);

describe('namedFilters.ts mirror', () => {
  it('the frontend and backend copies are byte-identical', () => {
    expect(readFileSync(FRONTEND, 'utf8')).toBe(readFileSync(BACKEND, 'utf8'));
  });
});
