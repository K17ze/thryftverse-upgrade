/**
 * Mirror test — the backend vendors `brushGraph.ts` verbatim. Any drift
 * between the two copies means published strokes and previews diverge.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const FRONTEND = resolve(
  __dirname,
  '../../../modules/thryft-media-export/src/brushGraph.ts',
);
const BACKEND = resolve(
  __dirname,
  '../../../../backend/api/src/lib/media/brushGraph.ts',
);

describe('brushGraph.ts mirror', () => {
  it('the frontend and backend copies are byte-identical', () => {
    expect(readFileSync(FRONTEND, 'utf8')).toBe(readFileSync(BACKEND, 'utf8'));
  });
});
