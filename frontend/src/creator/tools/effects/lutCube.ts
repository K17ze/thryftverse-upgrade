/**
 * lutCube — `.cube` LUT parser and recipe-table packer.
 *
 * Imports an Adobe/Resolve `.cube` 3-D lookup table and produces the exact
 * `lut` RecipeNode the composition contract already persists and every
 * renderer already evaluates:
 *
 *   { type: 'lut', size, data }   — data = base64 RGB8, canonical lattice
 *   order: index (r,g,b) at (g·size² + b·size + r)·3
 *   (colorPipeline.sampleTable / bakeLut strip layout — byte-compatible).
 *
 * `.cube` data order is red-fastest, then green, then blue-slowest
 * (row k ↔ input r=k%N, g=⌊k/N⌋%N, b=⌊k/N²⌋). The packed order swaps the
 * middle axes — g slowest, b middle, r fastest — so the parser permutes
 * rows into canonical order explicitly; getting this backwards swaps the
 * green and blue grades.
 *
 * Honest limits (typed LutParseError, never a silent mis-grade):
 *   - LUT_1D_SIZE present → 'unsupported-1d' (no 1-D path in the pipeline)
 *   - DOMAIN_MIN/MAX ≠ [0,1] → 'domain' (the renderer samples a [0,1] cube)
 *   - wrong row count / malformed numbers / non-finite or absurd values
 *     → typed errors
 *
 * Size handling: the schema caps `data` at 262,144 base64 chars = 4·size³,
 * so size ≤ 40 stores natively. Larger source tables (65³ is the pro
 * standard) are deterministically trilinear-resampled to 40 — the same
 * sampling the renderer's own 33³ bake applies, so the grade survives.
 *
 * A table that quantizes to the identity ramp returns null — applying a
 * no-op LUT would claim a grade that changes nothing.
 */
import type { RecipeNode } from '../../core/projectStore/composition';

/** The persisted `lut` recipe variant — size + base64 RGB8 table. */
export type LutRecipeNode = Extract<RecipeNode, { type: 'lut' }>;

/** Why a `.cube` file was rejected. Mapped to `effects.lut.errors.*` copy. */
export type LutParseErrorCode =
  | 'empty'            // no usable text
  | 'missing-size'     // no LUT_3D_SIZE keyword
  | 'bad-size'         // size not an integer in [2, MAX_CUBE_DIMENSION] or declared twice
  | 'unsupported-1d'   // LUT_1D_SIZE present — pipeline has no 1-D path
  | 'domain'           // DOMAIN_MIN/MAX ≠ [0,1]
  | 'row-format'       // a data line is not exactly three numbers
  | 'bad-value'        // non-finite or malformed number
  | 'out-of-range'     // value absurdly outside [0,1] — corrupt/wrong file
  | 'row-count';       // data rows ≠ size³

export class LutParseError extends Error {
  readonly code: LutParseErrorCode;
  constructor(code: LutParseErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'LutParseError';
    this.code = code;
  }
}

/** Sanity ceiling on the declared grid — bounds parse memory; real LUTs ≤ 65. */
const MAX_CUBE_DIMENSION = 256;
/** Largest lattice the recipe contract carries: 4·40³ = 256,000 chars ≤
 *  the schema's 262,144-char `data` cap (41³ would need 275,684). */
const MAX_STORED_LUT_SIZE = 40;
/** Values beyond ±this around [0,1] are a corrupt file, not a grade. The
 *  renderer clamps channel output to [0,1] anyway, so finite values inside
 *  the limit are clamped at quantize — render-identical. */
const VALUE_RANGE_LIMIT = 0.5;
const DOMAIN_EPSILON = 1e-6;

const NUMBER_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const B64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export interface ParsedCubeLut {
  /** `TITLE "…"` when present (informational — not persisted). */
  title: string | null;
  /** Declared `LUT_3D_SIZE`. */
  size: number;
  /** Output RGB per lattice point as floats in [0,1], packed in the
   *  renderer's canonical order — (g·size² + b·size + r)·3. */
  rgb: Float32Array;
}

function parseTriple(rest: string, lineNo: number): [number, number, number] {
  const tokens = rest.trim().split(/\s+/).filter(Boolean);
  if (tokens.length !== 3) {
    throw new LutParseError('row-format', `line ${lineNo}: expected 3 values, got ${tokens.length}`);
  }
  const out: number[] = [];
  for (const tok of tokens) {
    if (!NUMBER_RE.test(tok)) {
      throw new LutParseError('bad-value', `line ${lineNo}: "${tok}"`);
    }
    const v = Number(tok);
    if (!Number.isFinite(v)) {
      throw new LutParseError('bad-value', `line ${lineNo}: "${tok}"`);
    }
    if (v < -VALUE_RANGE_LIMIT || v > 1 + VALUE_RANGE_LIMIT) {
      throw new LutParseError('out-of-range', `line ${lineNo}: ${v}`);
    }
    out.push(Math.min(1, Math.max(0, v)));
  }
  return [out[0]!, out[1]!, out[2]!];
}

/**
 * Parse `.cube` text into a canonical-order float table.
 * Throws {@link LutParseError} on any contract violation.
 */
export function parseCubeLut(text: string): ParsedCubeLut {
  if (typeof text !== 'string' || text.trim().length === 0) {
    throw new LutParseError('empty');
  }

  let size: number | null = null;
  let title: string | null = null;
  // Flat r,g,b output triples in .cube row order (r fastest) — permuted
  // into canonical packed order once `size` is known.
  const rows: number[] = [];

  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!;
    if (i === 0 && line.charCodeAt(0) === 0xfeff) line = line.slice(1); // UTF-8 BOM
    const hash = line.indexOf('#');
    if (hash >= 0) line = line.slice(0, hash);
    line = line.trim();
    if (!line) continue;

    const upper = line.toUpperCase();
    const keywordLen =
      upper.startsWith('LUT_1D_SIZE') ? 'LUT_1D_SIZE'.length
      : upper.startsWith('LUT_3D_SIZE') ? 'LUT_3D_SIZE'.length
      : upper.startsWith('DOMAIN_MIN') ? 'DOMAIN_MIN'.length
      : upper.startsWith('DOMAIN_MAX') ? 'DOMAIN_MAX'.length
      : upper.startsWith('TITLE') ? 'TITLE'.length
      : 0;

    if (keywordLen === 0) {
      // Data row — exactly three numbers (r fastest ordering is implicit
      // in row position; resolved after the header pass). Bail as soon as
      // the count exceeds the declared lattice so a file with a correct
      // header and endless trailing data doesn't get fully scanned.
      if (size !== null && rows.length >= size * size * size * 3) {
        throw new LutParseError('row-count', `size ${size} exceeded`);
      }
      const [r, g, b] = parseTriple(line, i + 1);
      rows.push(r, g, b);
      continue;
    }

    const rest = line.slice(keywordLen);
    const keyword = upper.slice(0, keywordLen);

    if (keyword === 'LUT_1D_SIZE') {
      // A 1-D shaper has no representation in the 3-D-only pipeline —
      // applying just the 3-D half would silently mis-grade.
      throw new LutParseError('unsupported-1d');
    }
    if (keyword === 'LUT_3D_SIZE') {
      if (size !== null) throw new LutParseError('bad-size', 'declared twice');
      const tokens = rest.trim().split(/\s+/).filter(Boolean);
      const n = tokens.length === 1 ? Number(tokens[0]) : NaN;
      if (!Number.isInteger(n) || n < 2 || n > MAX_CUBE_DIMENSION) {
        throw new LutParseError('bad-size', `"${rest.trim()}"`);
      }
      size = n;
      continue;
    }
    if (keyword === 'DOMAIN_MIN' || keyword === 'DOMAIN_MAX') {
      // Domain bounds are declarations, not data — parse them without the
      // data range check so a custom domain reports 'domain', not
      // 'out-of-range'.
      const tokens = rest.trim().split(/\s+/).filter(Boolean);
      if (tokens.length !== 3 || tokens.some((tok) => !NUMBER_RE.test(tok))) {
        throw new LutParseError('bad-value', `line ${i + 1}: ${keyword}`);
      }
      const expected = keyword === 'DOMAIN_MIN' ? 0 : 1;
      for (const tok of tokens) {
        const v = Number(tok);
        if (!Number.isFinite(v) || Math.abs(v - expected) > DOMAIN_EPSILON) {
          throw new LutParseError('domain', `${keyword} ${rest.trim()}`);
        }
      }
      continue;
    }
    // TITLE — cosmetic metadata; tolerate quoted or bare text.
    if (title === null) {
      const quoted = /^\s*"([^"]*)"\s*$/.exec(rest);
      title = quoted ? quoted[1]! : rest.trim().replace(/^"|"$/g, '') || null;
    }
  }

  if (size === null) throw new LutParseError('missing-size');
  const n = size;
  const n2 = n * n;
  const total = n2 * n;
  if (rows.length !== total * 3) {
    throw new LutParseError(
      'row-count',
      `expected ${total} rows for size ${n}, got ${rows.length / 3}`,
    );
  }

  // Permute .cube order (r fastest, g middle, b slowest) into the packed
  // canonical order (g·n² + b·n + r) the recipe contract stores.
  const rgb = new Float32Array(total * 3);
  for (let k = 0; k < total; k++) {
    const r = k % n;
    const g = Math.floor(k / n) % n;
    const b = Math.floor(k / n2);
    const dst = (g * n2 + b * n + r) * 3;
    rgb[dst] = rows[k * 3]!;
    rgb[dst + 1] = rows[k * 3 + 1]!;
    rgb[dst + 2] = rows[k * 3 + 2]!;
  }
  return { title, size: n, rgb };
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Trilinear resample of a canonical-order float table to a smaller lattice. */
function resampleLut(src: Float32Array, srcN: number, dstN: number): Float32Array {
  const srcNm1 = srcN - 1;
  const dstNm1 = dstN - 1;
  const srcN2 = srcN * srcN;
  const dstN2 = dstN * dstN;
  const out = new Float32Array(dstN2 * dstN * 3);

  const tex = (ri: number, gi: number, bi: number, ch: number): number =>
    src[(gi * srcN2 + bi * srcN + ri) * 3 + ch]!;

  for (let b = 0; b < dstN; b++) {
    for (let g = 0; g < dstN; g++) {
      for (let r = 0; r < dstN; r++) {
        const xr = (r / dstNm1) * srcNm1;
        const yg = (g / dstNm1) * srcNm1;
        const zb = (b / dstNm1) * srcNm1;
        const r0 = Math.floor(xr), g0 = Math.floor(yg), b0 = Math.floor(zb);
        const r1 = Math.min(r0 + 1, srcNm1);
        const g1 = Math.min(g0 + 1, srcNm1);
        const b1 = Math.min(b0 + 1, srcNm1);
        const fr = xr - r0, fg = yg - g0, fb = zb - b0;
        const dst = (g * dstN2 + b * dstN + r) * 3;
        for (let ch = 0; ch < 3; ch++) {
          const c000 = tex(r0, g0, b0, ch);
          const c100 = tex(r1, g0, b0, ch);
          const c010 = tex(r0, g1, b0, ch);
          const c110 = tex(r1, g1, b0, ch);
          const c001 = tex(r0, g0, b1, ch);
          const c101 = tex(r1, g0, b1, ch);
          const c011 = tex(r0, g1, b1, ch);
          const c111 = tex(r1, g1, b1, ch);
          const c00 = c000 + (c100 - c000) * fr;
          const c10 = c010 + (c110 - c010) * fr;
          const c01 = c001 + (c101 - c001) * fr;
          const c11 = c011 + (c111 - c011) * fr;
          const c0 = c00 + (c10 - c00) * fg;
          const c1 = c01 + (c11 - c01) * fg;
          out[dst + ch] = clamp01(c0 + (c1 - c0) * fb);
        }
      }
    }
  }
  return out;
}

/** Quantize a canonical float table to packed RGB8 bytes. */
function quantize(table: Float32Array): Uint8Array {
  const out = new Uint8Array(table.length);
  for (let i = 0; i < table.length; i++) {
    out[i] = Math.round(clamp01(table[i]!) * 255);
  }
  return out;
}

/** True when every lattice point's RGB8 equals its own input coordinate —
 *  the file grades nothing, so persisting it would claim a look that is
 *  not there. */
function isIdentityTable(bytes: Uint8Array, n: number): boolean {
  const nm1 = n - 1;
  const n2 = n * n;
  for (let b = 0; b < n; b++) {
    for (let g = 0; g < n; g++) {
      for (let r = 0; r < n; r++) {
        const o = (g * n2 + b * n + r) * 3;
        if (
          bytes[o] !== Math.round((r / nm1) * 255) ||
          bytes[o + 1] !== Math.round((g / nm1) * 255) ||
          bytes[o + 2] !== Math.round((b / nm1) * 255)
        ) {
          return false;
        }
      }
    }
  }
  return true;
}

/** Manual base64 — no atob/Buffer dependency; identical under Hermes,
 *  Node and web runners (same constraint as colorPipeline's decoder). */
function encodeBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1]!;
    const c = bytes[i + 2]!;
    out += B64_ALPHABET[a >> 2]!;
    out += B64_ALPHABET[((a & 3) << 4) | (b >> 4)]!;
    out += B64_ALPHABET[((b & 15) << 2) | (c >> 6)]!;
    out += B64_ALPHABET[c & 63]!;
  }
  return out;
}

/**
 * Pack a parsed `.cube` table into the persisted `lut` recipe node.
 * Resamples to {@link MAX_STORED_LUT_SIZE} when the source exceeds it.
 * Returns null when the table is the identity ramp.
 */
export function packCubeLut(parsed: ParsedCubeLut): LutRecipeNode | null {
  const srcN = parsed.size;
  const dstN = srcN > MAX_STORED_LUT_SIZE ? MAX_STORED_LUT_SIZE : srcN;
  const table = dstN === srcN ? parsed.rgb : resampleLut(parsed.rgb, srcN, dstN);
  const bytes = quantize(table);
  if (isIdentityTable(bytes, dstN)) return null;
  return { type: 'lut', size: dstN, data: encodeBase64(bytes) };
}

/**
 * `.cube` text → persisted `lut` recipe node (or null for identity).
 * Throws {@link LutParseError} on any contract violation.
 */
export function cubeLutTextToRecipeNode(text: string): LutRecipeNode | null {
  return packCubeLut(parseCubeLut(text));
}
