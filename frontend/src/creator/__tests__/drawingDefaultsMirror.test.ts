/**
 * Mirror test — the backend vendors `drawingDefaults.ts` verbatim.
 *
 * The two app trees and the server renderer all recover an omitted draw-stroke field from these eight values.
 * A server that recovers a different stamp size, spacing, jitter or rotation publishes a drawing the app
 * refuses to show, and nothing else in the build would notice: a default is not an enum member, so the schema
 * drift gate cannot see it. This test is what keeps the copies honest, the same way `gridLayoutMirror.test.ts`
 * and its seven siblings keep the other vendored contract files honest.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const FRONTEND = resolve(
  __dirname,
  '../../../modules/thryft-media-export/src/drawingDefaults.ts',
);
const BACKEND = resolve(
  __dirname,
  '../../../../backend/api/src/lib/media/drawingDefaults.ts',
);

describe('drawingDefaults.ts mirror', () => {
  it('the frontend and backend copies are byte-identical', () => {
    const fe = readFileSync(FRONTEND, 'utf8');
    const be = readFileSync(BACKEND, 'utf8');
    expect(fe).toBe(be);
  });
});
