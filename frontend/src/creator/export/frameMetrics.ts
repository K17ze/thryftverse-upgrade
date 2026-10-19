/**
 * frameMetrics — render quality measurement primitives (W46-02).
 *
 * Byte-identical output proves determinism; it does not prove quality.
 * A dropped overlay, a wrong blend mode or a clipped transform can all
 * produce a perfectly deterministic, perfectly wrong frame. The missing
 * assertion is a *similarity* floor: render → encode → decode → compare
 * the produced pixels against a reference at a known tolerance.
 *
 * Two standard metrics, implemented pure so they run in vitest today
 * (over PNG-decoded buffers via pngjs) and on-device later (over frame
 * readbacks):
 *
 *   PSNR — peak signal-to-noise ratio on RGB channels, in dB. Higher is
 *     better; Infinity when identical. Sensible floors: ≥40 dB for a
 *     re-encode of the same frame, ≥30 dB for lossy quality tiers.
 *
 *   SSIM — structural similarity (Wang et al. 2004) over luminance,
 *     8×8 sliding windows. 1.0 = identical. Floors: ≥0.98 for the same
 *     frame re-encoded, ≥0.95 across quality tiers. SSIM tracks what a
 *     viewer notices — edges and structure — where PSNR tracks absolute
 *     error.
 *
 * Buffers are interleaved RGBA bytes, row-major, same dimensions.
 * No platform imports — this file must stay pure.
 */

// ── Helpers ─────────────────────────────────────────────────────────

function assertSameShape(
  a: Uint8Array | Uint8ClampedArray,
  b: Uint8Array | Uint8ClampedArray,
): void {
  if (a.length !== b.length || a.length % 4 !== 0) {
    throw new Error('frameMetrics: buffers must be equal-length RGBA');
  }
}

/** Rec. 709 luminance of pixel i, [0,255] scale. */
function luma(px: Uint8Array | Uint8ClampedArray, i: number): number {
  const o = i * 4;
  return px[o] * 0.2126 + px[o + 1] * 0.7152 + px[o + 2] * 0.0722;
}

// ── PSNR ────────────────────────────────────────────────────────────

/**
 * Peak signal-to-noise ratio over the RGB channels.
 * Returns `Infinity` for identical frames.
 */
export function psnr(
  a: Uint8Array | Uint8ClampedArray,
  b: Uint8Array | Uint8ClampedArray,
): number {
  assertSameShape(a, b);
  let sumSq = 0;
  // Compare RGB only — alpha is compositor state, not rendered signal.
  for (let i = 0; i < a.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const d = a[i + c] - b[i + c];
      sumSq += d * d;
    }
  }
  if (sumSq === 0) return Infinity;
  const mse = sumSq / ((a.length / 4) * 3);
  return 10 * Math.log10((255 * 255) / mse);
}

// ── SSIM ────────────────────────────────────────────────────────────

const SSIM_WINDOW = 8;
const SSIM_K1 = 0.01;
const SSIM_K2 = 0.03;
const SSIM_L = 255;
const SSIM_C1 = (SSIM_K1 * SSIM_L) ** 2;
const SSIM_C2 = (SSIM_K2 * SSIM_L) ** 2;

/**
 * Structural similarity over luminance, mean of 8×8 sliding windows.
 *
 * Returns 1 for identical frames. For images smaller than one window,
 * falls back to a whole-image single window rather than refusing —
 * thumbnails and tiny fixtures still get a number.
 */
export function ssim(
  a: Uint8Array | Uint8ClampedArray,
  b: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): number {
  assertSameShape(a, b);
  if (a.length !== width * height * 4) {
    throw new Error('frameMetrics: buffer length must equal width*height*4');
  }
  const winW = Math.min(SSIM_WINDOW, width);
  const winH = Math.min(SSIM_WINDOW, height);
  const n = winW * winH;
  let acc = 0;
  let windows = 0;

  for (let wy = 0; wy + winH <= height; wy += winH) {
    for (let wx = 0; wx + winW <= width; wx += winW) {
      let meanA = 0;
      let meanB = 0;
      for (let y = 0; y < winH; y++) {
        for (let x = 0; x < winW; x++) {
          const i = (wy + y) * width + (wx + x);
          meanA += luma(a, i);
          meanB += luma(b, i);
        }
      }
      meanA /= n;
      meanB /= n;

      let varA = 0;
      let varB = 0;
      let cov = 0;
      for (let y = 0; y < winH; y++) {
        for (let x = 0; x < winW; x++) {
          const i = (wy + y) * width + (wx + x);
          const da = luma(a, i) - meanA;
          const db = luma(b, i) - meanB;
          varA += da * da;
          varB += db * db;
          cov += da * db;
        }
      }
      varA /= n - 1;
      varB /= n - 1;
      cov /= n - 1;

      const denom = (meanA * meanA + meanB * meanB + SSIM_C1) * (varA + varB + SSIM_C2);
      acc += ((2 * meanA * meanB + SSIM_C1) * (2 * cov + SSIM_C2)) / denom;
      windows++;
    }
  }
  return windows === 0 ? 1 : acc / windows;
}

/**
 * One-shot quality verdict: both metrics at once, against floors the
 * caller chooses. `Infinity` PSNR (identical) always passes.
 */
export function frameQuality(
  produced: Uint8Array | Uint8ClampedArray,
  reference: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  floors: { minPsnrDb: number; minSsim: number },
): { psnrDb: number; ssim: number; pass: boolean } {
  const psnrDb = psnr(produced, reference);
  const ssimValue = ssim(produced, reference, width, height);
  return {
    psnrDb,
    ssim: ssimValue,
    pass: psnrDb >= floors.minPsnrDb && ssimValue >= floors.minSsim,
  };
}
