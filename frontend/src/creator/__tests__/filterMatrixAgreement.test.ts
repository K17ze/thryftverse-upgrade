/**
 * Cross-renderer filter agreement — in the LUT pipeline architecture the
 * named presets live in ONE table, `NAMED_FILTER_RECIPES` in
 * `colorPipeline.ts`, which the backend vendors verbatim (the mirror test
 * in colorPipelineMirror.test.ts guards byte equality). The old test
 * compared three hand-duplicated matrix tables; those tables are gone.
 *
 * What remains worth pinning:
 *  - every id a document may still carry resolves in the recipe table;
 *  - the camera-only compat matrices (FILTER_PRESET_MATRICES) are the
 *    derived approximations of those same recipes, not an independent
 *    look definition that could drift;
 *  - the backend source contains the vendored recipe table and no
 *    residual duplicate matrix table.
 *
 * The case that used to assert the Poster filter registry pointed at the
 * derived table rather than restating one no longer has a subject: that
 * registry is deleted (no production file imported it). Its ten names are
 * still pinned here as ids documents carry.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  FILTER_PRESET_MATRICES,
  IDENTITY_MATRIX,
} from '../../../modules/thryft-media-export/src/filterMatrices';
import {
  compileEffectStack,
  deriveApproxMatrix,
  NAMED_FILTER_RECIPES,
} from '../../../modules/thryft-media-export/src/colorPipeline';

const BACKEND_FILE = resolve(
  __dirname,
  '../../../../backend/api/src/lib/media/colorPipeline.ts',
);

// The names the deleted Poster filter registry could persist. Documents carrying any of them must
// keep resolving, which is the only reason these ten are listed here.
const LEGACY_IDS = [
  'normal', 'warm', 'cool', 'vintage', 'bw',
  'cinematic', 'fade', 'vivid', 'noir', 'golden',
] as const;

describe('single preset table across renderers', () => {
  it('the vendored backend copy declares the same recipe table', () => {
    const backendSrc = readFileSync(BACKEND_FILE, 'utf8');
    expect(backendSrc).toContain('export const NAMED_FILTER_RECIPES');
    // No leftover duplicate matrix table in the backend renderer.
    const renderer = readFileSync(
      resolve(__dirname, '../../../../backend/api/src/lib/media/compositionRenderer.ts'),
      'utf8',
    );
    expect(renderer).not.toContain('FILTER_PRESET_MATRICES');
  });

  it.each([...LEGACY_IDS])('id "%s" still resolves to a recipe', (id) => {
    expect(NAMED_FILTER_RECIPES[id]).toBeDefined();
  });

  it('the compat matrices are the recipe-derived approximations', () => {
    for (const [id, recipe] of Object.entries(NAMED_FILTER_RECIPES)) {
      const expected = recipe.length === 0
        ? IDENTITY_MATRIX
        : deriveApproxMatrix(
            compileEffectStack([{ type: 'filter', id, amount: 1, recipe }]).colorOps,
          );
      expect(FILTER_PRESET_MATRICES[id]).toEqual(expected);
    }
  });
});
