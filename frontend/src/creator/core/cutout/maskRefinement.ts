/**
 * maskRefinement — pure pixel-level mask quality operations.
 *
 * The brush pipeline (MaskRenderer / CutoutService) produces hard-edged
 * stroke masks. A raw stroke edge does not follow the subject — it
 * follows where the finger went, so cutouts look scissored rather than
 * segmented. Three operations close that gap, all implemented here over
 * plain arrays so the rules are unit-testable without Skia or a device:
 *
 *   1. Guided-filter refinement (He et al., "Guided Image Filtering",
 *      TPAMI 2013). The source image is the guide: the alpha edge is
 *      re-fit to the image's own gradients, so the mask boundary snaps
 *      to the visible edge instead of the brush path. This is the same
 *      family of edge-aware refinement flagship editors run after a
 *      coarse mask (the pulled Snapchat artifact ships guided-filter and
 *      edge-snapping markers in its media stack — see research doc 114).
 *
 *   2. Edge-band compositing. The refined alpha is blended back only
 *      inside a band around the mask boundary; deep interior and deep
 *      exterior pixels keep their original alpha exactly. Strokes the
 *      user painted deliberately are not second-guessed by the filter —
 *      only the uncertain boundary is re-fit.
 *
 *   3. Opaque bounds ("seeded crop"). The bounding box of the kept
 *      region, so a cutout can be measured and cropped to its content
 *      rather than carrying a full-frame mask.
 *
 * Conventions: alpha and luma are Float32Array in [0,1], one value per
 * pixel, row-major. RGBA buffers are Uint8ClampedArray/Uint8Array RGBA.
 *
 * No Skia, no platform imports — this file must stay pure.
 */

// ── Separable box filter (sliding window, normalized borders) ──────
//
// The guided filter needs six box means over the image. A summed-area
// table would cost (w+1)(h+1) float64s per plane; a separable sliding
// window does the same work in O(1) per pixel with a single scratch row
// of bookkeeping. Border windows are normalized by their true element
// count so edges do not darken.

function boxMeanHorizontal(
  src: Float32Array,
  w: number,
  h: number,
  r: number,
  out: Float32Array,
): void {
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let hi = Math.min(r, w - 1);
    let lo = 0;
    let acc = 0;
    for (let i = lo; i <= hi; i++) acc += src[row + i];
    out[row] = acc / (hi - lo + 1);
    for (let x = 1; x < w; x++) {
      const newHi = Math.min(w - 1, x + r);
      const newLo = Math.max(0, x - r);
      if (newHi > hi) acc += src[row + newHi];
      if (newLo > lo) acc -= src[row + lo];
      hi = newHi;
      lo = newLo;
      out[row + x] = acc / (hi - lo + 1);
    }
  }
}

function boxMeanVertical(
  src: Float32Array,
  w: number,
  h: number,
  r: number,
  out: Float32Array,
): void {
  for (let x = 0; x < w; x++) {
    let hi = Math.min(r, h - 1);
    let lo = 0;
    let acc = 0;
    for (let i = lo; i <= hi; i++) acc += src[i * w + x];
    out[x] = acc / (hi - lo + 1);
    for (let y = 1; y < h; y++) {
      const newHi = Math.min(h - 1, y + r);
      const newLo = Math.max(0, y - r);
      if (newHi > hi) acc += src[newHi * w + x];
      if (newLo > lo) acc -= src[lo * w + x];
      hi = newHi;
      lo = newLo;
      out[y * w + x] = acc / (hi - lo + 1);
    }
  }
}

function boxMean(
  src: Float32Array,
  w: number,
  h: number,
  r: number,
  tmp: Float32Array,
  out: Float32Array,
): void {
  boxMeanHorizontal(src, w, h, r, tmp);
  boxMeanVertical(tmp, w, h, r, out);
}

// ── Guided filter ───────────────────────────────────────────────────

/**
 * Refine an alpha mask against a guide image's luminance.
 *
 * Per-pixel local linear model: in each window, alpha ≈ a·luma + b where
 * a,b are solved by least squares. Inside a flat region the window
 * variance is ~0 so the output tracks the (smoothed) mask; across a
 * strong image edge the guide's variance dominates and the output edge
 * is pulled onto the image edge.
 *
 * @param guide   Luminance of the source image, [0,1], length w*h.
 * @param alpha   Mask alpha, [0,1], length w*h.
 * @param radius  Filter window radius in px (4–16 typical).
 * @param eps     Regularization — larger = smoother, more mask-faithful;
 *                smaller = sharper, more edge-snapping. ~1e-3 to 1e-2.
 * @returns Refined alpha, [0,1].
 */
export function guidedFilterAlpha(
  guide: Float32Array,
  alpha: Float32Array,
  w: number,
  h: number,
  radius: number,
  eps: number,
): Float32Array {
  const n = w * h;
  if (guide.length !== n || alpha.length !== n) {
    throw new Error('guidedFilterAlpha: guide and alpha must be w*h long');
  }
  if (radius <= 0 || w === 0 || h === 0) return Float32Array.from(alpha);

  const tmp = new Float32Array(n);
  const meanI = new Float32Array(n);
  const meanP = new Float32Array(n);
  const i2 = new Float32Array(n);
  const ip = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const g = guide[i];
    i2[i] = g * g;
    ip[i] = g * alpha[i];
  }
  boxMean(guide, w, h, radius, tmp, meanI);
  boxMean(alpha, w, h, radius, tmp, meanP);
  const corrI = new Float32Array(n);
  const corrIP = new Float32Array(n);
  boxMean(i2, w, h, radius, tmp, corrI);
  boxMean(ip, w, h, radius, tmp, corrIP);

  const a = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const varI = corrI[i] - meanI[i] * meanI[i];
    const covIP = corrIP[i] - meanI[i] * meanP[i];
    a[i] = covIP / (varI + eps);
    b[i] = meanP[i] - a[i] * meanI[i];
  }

  const meanA = new Float32Array(n);
  const meanB = new Float32Array(n);
  boxMean(a, w, h, radius, tmp, meanA);
  boxMean(b, w, h, radius, tmp, meanB);

  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = meanA[i] * guide[i] + meanB[i];
    out[i] = v < 0 ? 0 : v > 1 ? 1 : v;
  }
  return out;
}

// ── Edge band ───────────────────────────────────────────────────────

/**
 * Separable window min/max via a monotone deque — O(1) per pixel.
 * Pass `pick` = Math.min or Math.max.
 */
function windowReduce1D(
  src: Float32Array,
  w: number,
  h: number,
  r: number,
  horizontal: boolean,
  pick: (a: number, b: number) => number,
  out: Float32Array,
): void {
  const outer = horizontal ? h : w;
  const inner = horizontal ? w : h;
  const deque = new Int32Array(inner);
  for (let o = 0; o < outer; o++) {
    const base = horizontal ? o * w : o;
    const stride = horizontal ? 1 : w;
    let head = 0;
    let tail = 0;
    let nextAdd = 0; // next column/row index to admit into the deque
    for (let c = 0; c < inner; c++) {
      const wLo = Math.max(0, c - r);
      const wHi = Math.min(inner - 1, c + r);
      // Admit the forward half of the window; a dominated element can
      // never be the extreme while a newer, more extreme one lives.
      while (nextAdd <= wHi) {
        const v = src[base + nextAdd * stride];
        while (tail > head && pick(v, src[base + deque[tail - 1] * stride]) === v) tail--;
        deque[tail++] = nextAdd++;
      }
      // Evict indices the window has slid past.
      while (head < tail && deque[head] < wLo) head++;
      out[base + c * stride] = src[base + deque[head] * stride];
    }
  }
}

function windowReduce(
  src: Float32Array,
  w: number,
  h: number,
  r: number,
  pick: (a: number, b: number) => number,
  tmp: Float32Array,
  out: Float32Array,
): void {
  windowReduce1D(src, w, h, r, true, pick, tmp);
  windowReduce1D(tmp, w, h, r, false, pick, out);
}

/**
 * Weight of "this pixel is near the mask boundary", [0,1].
 *
 * Computed as dilate(alpha) − erode(alpha) over a square of half-size
 * `bandRadius`, then softened by one box pass. Interior and background
 * plateaus weigh ~0; the uncertain boundary weighs ~1. The refinement
 * blend uses this so the filter re-fits only the edge and leaves
 * deliberate brush work untouched.
 */
export function alphaEdgeWeights(
  alpha: Float32Array,
  w: number,
  h: number,
  bandRadius: number,
): Float32Array {
  const n = w * h;
  const tmp = new Float32Array(n);
  const dilated = new Float32Array(n);
  const eroded = new Float32Array(n);
  windowReduce(alpha, w, h, bandRadius, Math.max, tmp, dilated);
  windowReduce(alpha, w, h, bandRadius, Math.min, tmp, eroded);
  const band = new Float32Array(n);
  for (let i = 0; i < n; i++) band[i] = dilated[i] - eroded[i];
  const softened = new Float32Array(n);
  boxMean(band, w, h, bandRadius, tmp, softened);
  for (let i = 0; i < n; i++) {
    softened[i] = softened[i] > 1 ? 1 : softened[i];
  }
  return softened;
}

/**
 * Blend refined alpha into the original only inside the edge band:
 *   out = alpha·(1−w) + refined·w
 */
export function blendRefinedAlpha(
  alpha: Float32Array,
  refined: Float32Array,
  weights: Float32Array,
): Float32Array {
  const n = alpha.length;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = weights[i];
    out[i] = alpha[i] + (refined[i] - alpha[i]) * t;
  }
  return out;
}

// ── Opaque bounds ("seeded crop") ───────────────────────────────────

export interface AlphaBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Bounding box of pixels whose alpha exceeds `threshold` (0–255 on the
 * byte scale is not used here — alpha is [0,1], threshold default 0.03
 * ≈ 8/255, above antialias residue but below any deliberate stroke).
 * Returns null for an empty mask.
 */
export function opaqueBounds(
  alpha: Float32Array,
  w: number,
  h: number,
  threshold = 0.03,
): AlphaBounds | null {
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (alpha[row + x] > threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

// ── RGBA ↔ plane adapters ───────────────────────────────────────────

/** Rec. 709 luma from an RGBA byte buffer → Float32Array [0,1]. */
export function lumaFromRGBA(rgba: Uint8Array | Uint8ClampedArray): Float32Array {
  const n = rgba.length >> 2;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    out[i] = (rgba[o] * 0.2126 + rgba[o + 1] * 0.7152 + rgba[o + 2] * 0.0722) / 255;
  }
  return out;
}

/** Alpha plane from an RGBA byte buffer → Float32Array [0,1]. */
export function alphaFromRGBA(rgba: Uint8Array | Uint8ClampedArray): Float32Array {
  const n = rgba.length >> 2;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = rgba[i * 4 + 3] / 255;
  return out;
}

/** Pack a [0,1] alpha plane into an opaque-white RGBA byte buffer. */
export function alphaToRGBA(alpha: Float32Array): Uint8ClampedArray {
  const n = alpha.length;
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    out[o] = 255;
    out[o + 1] = 255;
    out[o + 2] = 255;
    const a = alpha[i];
    out[o + 3] = a < 0 ? 0 : a > 1 ? 255 : Math.round(a * 255);
  }
  return out;
}
