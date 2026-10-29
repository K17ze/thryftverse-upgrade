/**
 * chromaKey — the shared chroma-key (green screen) maths contract.
 *
 * One implementation of the keying model runs on every renderer:
 *
 *   editor preview   → CHROMA_KEY_SKSL RuntimeEffect (MediaLayerContent)
 *   live viewfinder  → same SkSL via useCameraEffectProcessor
 *   on-device export → same SkSL via jsExportImage's drawMediaLayer
 *   backend image    → keyRgbaBuffer on the decoded RGBA raster
 *   backend video    → ffmpegChromaKeyFilters (FFmpeg chromakey/despill
 *                      approximation — the colour-distance mapping below)
 *
 * The backend vendors this file verbatim (lib/media/chromaKey.ts) and a
 * byte-identical mirror test fails on any drift, so preview and export
 * can never disagree about what "keyed" means.
 *
 * Technique provenance: IG's ChromaKeyFilter (chroma_key.iglu) keys on
 * Euclidean distance in BT.601 CbCr chroma space — not RGB — so achromatic
 * pixels all sit at the chroma origin and luma plays no part in the key.
 * IG applies a normalised mask curve `pow(clamp((dist - radius)/window,
 * 0, 1), 1.5)` with a hard threshold; we keep the same distance metric and
 * curve exponent but let the mask itself carry the alpha, which turns
 * IG's binary cut into a soft edge driven by the authored feather. On top
 * of IG's model we add a classic despill stage (the dominant-channel clamp
 * FFmpeg's despill filter implements) so spill fringes on kept pixels are
 * pulled back toward the neutral axis — IG's script has no despill, but
 * production keyers always pair key + despill, and the sheet exposes it.
 *
 * This module is intentionally pure TypeScript — no Skia, RN, or Node
 * imports — so the backend copy stays byte-identical and unit tests run
 * on both sides.
 */

// ── Authored input shape ────────────────────────────────────────────────

/**
 * The fields the green-screen sheet authors and the layer payload persists
 * (`payload.greenScreen`). `backgroundUri` is resolved by the renderer —
 * this module only needs the keying parameters.
 */
export interface ChromaKeySettings {
  /** Key colour as a hex string ('#00ff00'). Malformed → green. */
  keyColor: string;
  /** Sheet tolerance 0–1: how far from the key colour a pixel may sit and
   *  still be removed. Mapped onto a CbCr distance threshold. */
  tolerance: number;
  /** Sheet edge feather in pixels: softness of the alpha boundary. Mapped
   *  onto a CbCr distance ramp width. */
  feather: number;
  /** Spill suppression 0–1. Absent on documents authored before the field
   *  existed → DEFAULT_DESPILL. */
  despill?: number;
}

/** Despill strength applied when the payload does not carry the field. */
export const DEFAULT_DESPILL = 1;

/**
 * The full persisted recipe — the keying parameters plus the authored
 * backdrop. `payload.greenScreen` deserializes into this shape; renderers
 * that only key pixels consume the ChromaKeySettings subset.
 */
export interface GreenScreenRecipe extends ChromaKeySettings {
  /** Backdrop image composited UNDER the keyed media. Required — a
   *  recipe without a backdrop keys nothing anywhere. */
  backgroundUri: string;
}

// ── Colour conversion ───────────────────────────────────────────────────

/**
 * Parse a '#rrggbb' (or '#rgb') hex string into normalized RGB (0–1).
 * Malformed input resolves to pure green — the canonical green-screen key —
 * never to black, which would silently key every achromatic pixel.
 */
export function parseKeyColorHex(hex: string): { r: number; g: number; b: number } {
  const cleaned = hex.trim().replace(/^#/, '');
  const parse = (h: string) => ({
    r: parseInt(h.slice(0, 2), 16) / 255,
    g: parseInt(h.slice(2, 4), 16) / 255,
    b: parseInt(h.slice(4, 6), 16) / 255,
  });
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) return parse(cleaned);
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return parse(cleaned[0]! + cleaned[0]! + cleaned[1]! + cleaned[1]! + cleaned[2]! + cleaned[2]!);
  }
  return { r: 0, g: 1, b: 0 };
}

/**
 * RGB (0–1) → BT.601 chroma coordinates (Cb, Cr), centred on 0.5 — the
 * same luma-independent chroma space IG's ChromaKeyFilter measures in.
 * Achromatic colours collapse to (0.5, 0.5), so chroma distance alone
 * cannot separate black from white from grey — that is a property of the
 * technique, not an accident.
 */
export function rgbToChroma(r: number, g: number, b: number): [number, number] {
  return [
    r * -0.169 + g * -0.331 + b * 0.5 + 0.5,
    r * 0.5 + g * -0.419 + b * -0.081 + 0.5,
  ];
}

/** Euclidean distance between two points in CbCr space. */
export function chromaDistance(
  cbA: number, crA: number, cbB: number, crB: number,
): number {
  const dCb = cbA - cbB;
  const dCr = crA - crB;
  return Math.sqrt(dCb * dCb + dCr * dCr);
}

// ── Resolved keying parameters ──────────────────────────────────────────

/**
 * Renderer-agnostic resolved parameters: the sheet's tolerance/feather
 * mapped onto chroma-space units, the key colour pre-converted, and the
 * despill axis (the key colour's dominant channel as a one-hot vector,
 * or the zero vector when the key is achromatic and no channel can spill).
 */
export interface ChromaKeyParams {
  /** Key colour in CbCr space. */
  keyCb: number;
  keyCr: number;
  /** Chroma distance below which a pixel keys out (fully transparent). */
  threshold: number;
  /** Chroma distance over which alpha ramps 0→1 above the threshold —
   *  IG's smoothness window carrying the authored feather. */
  softness: number;
  /** Spill suppression strength 0–1. */
  despill: number;
  /** One-hot dominant channel of the key colour ([r,g,b] weights). The
   *  zero vector for achromatic keys — there is no channel to clamp. */
  despillAxis: [number, number, number];
}

/**
 * The chroma distance scale's useful radius. CbCr distances run 0 at the
 * achromatic origin to ~0.71 at saturated primaries; a tolerance of 0
 * still keys the exact key colour (hairline radius) and 1 approaches the
 * saturated-colour boundary. The map is linear in sheet space so the
 * slider feels even.
 */
const THRESHOLD_MIN = 0.08;
const THRESHOLD_MAX = 0.62;

/**
 * Sheet feather (px) → chroma-space ramp width. The sheet's px vocabulary
 * is a softness feel, not a raster kernel: at 1080p a 1px feather is a
 * hairline and 8px is a wide halo, and this maps that feel onto the
 * distance ramp so preview and export stay in one unit system. Feather 0
 * keeps a minimal band so the ramp is never a division-by-zero step.
 */
const SOFTNESS_BASE = 0.025;
const SOFTNESS_PER_PX = 0.035;
const SOFTNESS_MAX = 0.35;

/** A channel must lead its siblings by this much to count as dominant. */
const DOMINANT_CHANNEL_EPSILON = 0.05;

/**
 * Resolve authored settings into renderer parameters. Every renderer —
 * SkSL shader, byte raster pass, FFmpeg filter string — consumes this one
 * mapping so the same payload keys identically everywhere.
 */
export function resolveChromaKeyParams(settings: ChromaKeySettings): ChromaKeyParams {
  const key = parseKeyColorHex(settings.keyColor);
  const [keyCb, keyCr] = rgbToChroma(key.r, key.g, key.b);

  const t = Math.max(0, Math.min(1, settings.tolerance));
  const threshold = THRESHOLD_MIN + (THRESHOLD_MAX - THRESHOLD_MIN) * t;

  const featherPx = Math.max(0, settings.feather);
  const softness = Math.min(
    SOFTNESS_MAX,
    SOFTNESS_BASE + featherPx * SOFTNESS_PER_PX,
  );

  const despill = Math.max(0, Math.min(1, settings.despill ?? DEFAULT_DESPILL));

  // Dominant channel → the axis spill gets clamped along. An achromatic
  // key (grey/black/white) has no dominant channel: despill is a no-op,
  // matching FFmpeg despill's green/blue-only vocabulary.
  const maxC = Math.max(key.r, key.g, key.b);
  const minC = Math.min(key.r, key.g, key.b);
  const despillAxis: [number, number, number] =
    maxC - minC < DOMINANT_CHANNEL_EPSILON
      ? [0, 0, 0]
      : maxC === key.r
        ? [1, 0, 0]
        : maxC === key.g
          ? [0, 1, 0]
          : [0, 0, 1];

  return { keyCb, keyCr, threshold, softness, despill, despillAxis };
}

/**
 * Key alpha for a chroma distance: 0 at/below threshold, ramping to 1 over
 * `softness`, shaped by IG's 1.5 exponent (the smoothness curve that keeps
 * the transition tight near the cut and eases out at the boundary).
 */
export function chromaKeyAlpha(dist: number, params: ChromaKeyParams): number {
  const t = Math.max(0, Math.min(1, (dist - params.threshold) / params.softness));
  return Math.pow(t, 1.5);
}

// ── Despill ─────────────────────────────────────────────────────────────

/**
 * Dominant-channel despill: pull the key colour's dominant channel back
 * toward the stronger of the other two, scaled by `despill`. With despill
 * 1 the dominant channel is clamped to max(other channels) — the standard
 * green-channel clamp — which removes green/magenta fringes on kept
 * pixels without touching achromatic or fully-keyed content.
 *
 * Operates on normalized (0–1) unpremultiplied channels in place via the
 * returned tuple; achromatic keys (zero axis) return the input unchanged.
 */
export function applyDespill(
  r: number, g: number, b: number, params: ChromaKeyParams,
): [number, number, number] {
  const [ar, ag, ab] = params.despillAxis;
  if (params.despill <= 0 || (ar === 0 && ag === 0 && ab === 0)) {
    return [r, g, b];
  }
  const dominant = r * ar + g * ag + b * ab;
  // `1 - axis` masks the dominant channel out of the max() over siblings.
  const other = Math.max(
    r * (1 - ar),
    g * (1 - ag),
    b * (1 - ab),
  );
  const excess = Math.max(0, dominant - other);
  const cut = excess * params.despill;
  return [r - ar * cut, g - ag * cut, b - ab * cut];
}

// ── Pixel-level keying (raster path) ────────────────────────────────────

/**
 * Key one RGBA pixel (normalized 0–1, unpremultiplied). The alpha ramp is
 * measured on the SOURCE chroma — despilling first would clamp the key
 * colour itself toward achromatic, push its distance past the threshold,
 * and let the backdrop survive as a dark smear. Despill then corrects
 * only the colour of surviving pixels, which is where spill lives.
 * Returns [r, g, b, a] with alpha already folded through the key.
 */
export function keyPixel(
  r: number, g: number, b: number, a: number, params: ChromaKeyParams,
): [number, number, number, number] {
  const [cb, cr] = rgbToChroma(r, g, b);
  const alpha = chromaKeyAlpha(chromaDistance(cb, cr, params.keyCb, params.keyCr), params);
  const [dr, dg, db] = applyDespill(r, g, b, params);
  return [dr, dg, db, a * alpha];
}

/**
 * Key an interleaved RGBA byte raster in place (0–255, 4 channels per
 * pixel, tightly packed). This is the backend sharp raw-pass entry point
 * and the reference implementation the SkSL shader mirrors line-for-line.
 */
export function keyRgbaBuffer(
  data: Uint8Array,
  params: ChromaKeyParams,
): void {
  for (let i = 0; i + 3 < data.length; i += 4) {
    const r = data[i]! / 255;
    const g = data[i + 1]! / 255;
    const b = data[i + 2]! / 255;
    const a = data[i + 3]! / 255;
    const [kr, kg, kb, ka] = keyPixel(r, g, b, a, params);
    data[i] = Math.round(kr * 255);
    data[i + 1] = Math.round(kg * 255);
    data[i + 2] = Math.round(kb * 255);
    data[i + 3] = Math.round(ka * 255);
  }
}

// ── SkSL shader ─────────────────────────────────────────────────────────

/**
 * The RuntimeEffect the preview and on-device export run. One `image`
 * child (the media, sampled through its fit transform); the uniform order
 * below is the flat layout `chromaKeyUniformArray` emits:
 *
 *   float2 keyCbCr, float threshold, float softness,
 *   float despill, float3 despillAxis
 *
 * The pixel maths mirrors keyPixel exactly: unpremultiply → despill →
 * CbCr distance → 1.5-power alpha ramp → premultiplied output, so the
 * device frame and the backend raster agree pixel-for-pixel.
 */
export const CHROMA_KEY_SKSL = `
uniform shader image;
uniform float2 keyCbCr;
uniform float threshold;
uniform float softness;
uniform float despill;
uniform float3 despillAxis;

float2 rgbToCbCr(float3 c) {
  return float2(
    c.r * -0.169 + c.g * -0.331 + c.b *  0.5 + 0.5,
    c.r *  0.5   + c.g * -0.419 + c.b * -0.081 + 0.5
  );
}

half4 main(float2 fragCoord) {
  float4 s = image.eval(fragCoord);
  float3 c = s.a > 0.0 ? s.rgb / s.a : float3(0.0);

  // Chroma-distance alpha — IG's 1.5-power mask curve as a soft ramp,
  // measured on the SOURCE colour (despilling first would push the key
  // colour itself past the threshold and resurrect the backdrop).
  float dist = distance(rgbToCbCr(c), keyCbCr);
  float k = clamp((dist - threshold) / softness, 0.0, 1.0);
  float alpha = s.a * pow(k, 1.5);

  // Despill — same dominant-channel clamp as applyDespill, correcting
  // only the colour of surviving pixels.
  if (despill > 0.0) {
    float dominant = dot(c, despillAxis);
    float3 inv = float3(1.0) - despillAxis;
    float other = max(max(c.r * inv.r, c.g * inv.g), c.b * inv.b);
    float cut = max(0.0, dominant - other) * despill;
    c -= despillAxis * cut;
  }

  return half4(half3(c) * half(alpha), half(alpha));
}
`;

/**
 * Uniform map for the declarative `<Shader uniforms={...}>` form
 * (MediaLayerContent). Keys match CHROMA_KEY_SKSL declarations.
 */
export function chromaKeyUniforms(
  settings: ChromaKeySettings,
): Record<string, number | number[]> {
  const p = resolveChromaKeyParams(settings);
  return {
    keyCbCr: [p.keyCb, p.keyCr],
    threshold: p.threshold,
    softness: p.softness,
    despill: p.despill,
    despillAxis: [p.despillAxis[0], p.despillAxis[1], p.despillAxis[2]],
  };
}

/**
 * Flat uniform array in CHROMA_KEY_SKSL declaration order — the form
 * `makeShaderWithChildren` takes on the imperative paths (viewfinder
 * worklet, jsExportImage).
 */
export function chromaKeyUniformArray(settings: ChromaKeySettings): number[] {
  const p = resolveChromaKeyParams(settings);
  return [
    p.keyCb, p.keyCr,
    p.threshold,
    p.softness,
    p.despill,
    p.despillAxis[0], p.despillAxis[1], p.despillAxis[2],
  ];
}

// ── FFmpeg mapping (backend video path) ─────────────────────────────────

/**
 * The maximum possible CbCr distance — achromatic origin to a saturated
 * corner of chroma space. FFmpeg's chromakey `similarity`/`blend` measure
 * against this scale, so our chroma-space threshold/softness translate
 * directly.
 */
const CHROMA_DISTANCE_MAX = Math.SQRT1_2; // √(0.5² + 0.5²) ≈ 0.707

/**
 * Translate resolved keying params into the FFmpeg `chromakey`/`despill`
 * filter pair for the video transcode path. FFmpeg's chromakey measures
 * the same CbCr distance (`similarity` keys everything below it, `blend`
 * feathers the boundary), and its despill implements the same
 * dominant-channel clamp — the video output is the FFmpeg approximation
 * of this module's maths, exactly like the other spatial effects.
 *
 * Despill is emitted only for keys whose dominant channel FFmpeg knows
 * ('green'/'blue'); a red or achromatic key carries no despill filter —
 * FFmpeg's vocabulary ends there, and faking one would lie about parity.
 */
export function ffmpegChromaKeyFilters(settings: ChromaKeySettings): string[] {
  const p = resolveChromaKeyParams(settings);
  const key = parseKeyColorHex(settings.keyColor);
  const hex = [key.r, key.g, key.b]
    .map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255)
      .toString(16)
      .padStart(2, '0'))
    .join('')
    .toUpperCase();
  const similarity = Math.max(0, Math.min(1, p.threshold / CHROMA_DISTANCE_MAX));
  const blend = Math.max(0, Math.min(1, p.softness / CHROMA_DISTANCE_MAX));
  const filters = [
    `chromakey=0x${hex}:similarity=${similarity.toFixed(4)}:blend=${blend.toFixed(4)}`,
  ];
  if (p.despill > 0) {
    if (p.despillAxis[1] === 1) filters.push(`despill=type=green`);
    else if (p.despillAxis[2] === 1) filters.push(`despill=type=blue`);
  }
  return filters;
}
