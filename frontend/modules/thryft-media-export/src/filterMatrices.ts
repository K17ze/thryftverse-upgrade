/**
 * filterMatrices — compatibility shims over the canonical colour pipeline.
 *
 * The named presets are no longer colour matrices: they are recipes in
 * `colorPipeline.NAMED_FILTER_RECIPES` (curves + adjust + spatial nodes),
 * baked to a 3D LUT by every production renderer. The `FILTER_PRESET_MATRICES`
 * table here is DERIVED from those recipes via `deriveApproxMatrix` — a
 * least-commitment affine approximation kept only for surfaces that cannot
 * run the LUT pipeline (the live camera frame processor, which applies a
 * ColorMatrix to every viewfinder frame).
 *
 * Do NOT use this table in a render path that publishes pixels — preview,
 * JS export, and backend all go through `compileEffectStack` + the LUT.
 */
import {
  compileEffectStack,
  deriveApproxMatrix,
  NAMED_FILTER_RECIPES,
} from './colorPipeline';

/** 4×5 row-major identity color matrix (no-op). */
export const IDENTITY_MATRIX: number[] = [
  1, 0, 0, 0, 0,
  0, 1, 0, 0, 0,
  0, 0, 1, 0, 0,
  0, 0, 0, 1, 0,
];

/**
 * Camera-only matrix approximations of the named filter recipes, derived
 * from the canonical NAMED_FILTER_RECIPES table so the approximation can
 * never drift from the look the LUT pipeline renders.
 */
export const FILTER_PRESET_MATRICES: Record<string, number[]> = Object.fromEntries(
  Object.entries(NAMED_FILTER_RECIPES).map(([id, recipe]) => [
    id,
    recipe.length === 0
      ? [...IDENTITY_MATRIX]
      : deriveApproxMatrix(compileEffectStack([
          { type: 'filter', id, amount: 1, recipe },
        ]).colorOps),
  ]),
);

/**
 * Interpolate between the identity matrix and a filter's target matrix
 * by intensity (0..1). Kept for the camera approximation path.
 */
export function interpolateMatrix(target: number[], intensity: number): number[] {
  const t = Math.max(0, Math.min(1, intensity));
  return IDENTITY_MATRIX.map((id, i) => id + (target[i] - id) * t);
}

/** Returns true when the matrix is effectively the identity (no-op). */
export function isIdentityMatrix(m: number[]): boolean {
  return m.every((v, i) => Math.abs(v - IDENTITY_MATRIX[i]) < 1e-6);
}

/** Multiply two 4×5 color matrices (row-major). */
export function multiplyMatrix(a: readonly number[], b: readonly number[]): number[] {
  const result = new Array(20).fill(0);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 5; col++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += a[row * 5 + k] * b[k * 5 + col];
      }
      if (col === 4) sum += a[row * 5 + 4];
      result[row * 5 + col] = sum;
    }
  }
  return result;
}
