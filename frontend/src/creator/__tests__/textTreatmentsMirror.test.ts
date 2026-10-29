/**
 * Mirror test — the backend vendors `textTreatments.ts` verbatim. The
 * composed-treatment evaluator is the single source of truth for copy
 * counts, offsets, colours and animation ids across the canvas, the
 * sheet preview, the device exporter and the server renderer; drift
 * between the two copies means a published frame and its preview
 * diverge, so this fails before it can ship.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const FRONTEND = resolve(
  __dirname,
  '../../../modules/thryft-media-export/src/textTreatments.ts',
);
const BACKEND = resolve(
  __dirname,
  '../../../../backend/api/src/lib/media/textTreatments.ts',
);

describe('textTreatments.ts mirror', () => {
  it('the frontend and backend copies are byte-identical', () => {
    const fe = readFileSync(FRONTEND, 'utf8');
    const be = readFileSync(BACKEND, 'utf8');
    expect(fe).toBe(be);
  });
});
