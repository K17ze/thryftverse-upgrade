/**
 * effectShader — the Skia "develop" shader shared by every on-device
 * renderer (studio preview, video layer, effect thumbnails, JS export).
 *
 * One SkSL RuntimeEffect consumes the media image plus the baked 3D LUT
 * produced by `colorPipeline.bakeLut`, so device pixels match the server
 * pixel pass (same LUT, same vignette/grain/sharpen maths).
 */
import {
  Skia,
  AlphaType,
  ColorType,
} from '@shopify/react-native-skia';
import type { SkImage, SkRuntimeEffect } from '@shopify/react-native-skia';
import {
  bakeLut,
  LUT_SIZE,
  SHARPEN_GAIN,
  type CompiledEffects,
} from './colorPipeline';
import { CHROMA_KEY_SKSL } from './chromaKey';

// ── SkSL source ─────────────────────────────────────────────────────────
// Declarations order defines the flat uniform layout used by
// `makeShaderWithChildren` / the declarative <Shader uniforms> mapping:
//   children: image, lut
//   floats:   rect(4 = x,y,w,h of the layer rect in shader space),
//             lutSize, sharpness, vignette, grain, seed
// `fragCoord` arrives in the destination rect's coordinate space — for the
// imperative export path that space starts at the rect origin (dx, dy),
// not (0,0) — so every normalisation subtracts `rect.xy` first.
export const DEVELOP_SKSL = `
uniform shader image;
uniform shader lut;
uniform float4 rect;
uniform float lutSize;
uniform float sharpness;
uniform float vignette;
uniform float grain;
uniform float seed;

float3 sampleUnpremul(float2 p) {
  float4 s = image.eval(p);
  return s.a > 0.0 ? s.rgb / s.a : float3(0.0);
}

float3 lutLookup(float3 c) {
  float n = lutSize;
  float3 q = clamp(c, 0.0, 1.0) * (n - 1.0);
  float b0 = floor(q.b);
  float fb = q.b - b0;
  float b1 = min(b0 + 1.0, n - 1.0);
  float3 c0 = lut.eval(float2(b0 * n + q.r + 0.5, q.g + 0.5)).rgb;
  float3 c1 = lut.eval(float2(b1 * n + q.r + 0.5, q.g + 0.5)).rgb;
  return mix(c0, c1, fb);
}

half4 main(float2 fragCoord) {
  float4 src = image.eval(fragCoord);
  float alpha = src.a;
  float3 c = src.rgb / max(alpha, 1e-6);
  float shortSide = min(rect.z, rect.w);

  // Colour grade (3D LUT) — every renderer samples the same baked LUT.
  c = lutLookup(c);

  // Unsharp mask: blur5 = centre + 4 neighbours at ±r on the graded image.
  if (sharpness > 0.0) {
    float r = max(0.5, shortSide / 1080.0);
    float3 l = lutLookup(sampleUnpremul(fragCoord - float2(r, 0.0)));
    float3 rt = lutLookup(sampleUnpremul(fragCoord + float2(r, 0.0)));
    float3 t = lutLookup(sampleUnpremul(fragCoord - float2(0.0, r)));
    float3 b = lutLookup(sampleUnpremul(fragCoord + float2(0.0, r)));
    float3 blur5 = (c + l + rt + t + b) / 5.0;
    c = c + sharpness * ${SHARPEN_GAIN} * (c - blur5);
  }

  // Vignette — same closed form as colorPipeline.vignetteFactor.
  if (vignette > 0.0) {
    float2 p = ((fragCoord - rect.xy) / rect.zw - 0.5) * 2.0;
    float d = length(p) / 1.41421356237;
    float f = 1.0 - vignette * 0.85 * smoothstep(0.3, 1.0, d);
    c *= f;
  }

  // Midtone-weighted film grain — same hash as colorPipeline.grainOffset,
  // with cell coordinates anchored to the layer rect so every renderer
  // phases the pattern identically.
  if (grain > 0.0) {
    float cell = max(0.5, shortSide / 720.0);
    float2 cell2 = mod(floor((fragCoord - rect.xy) / cell), 289.0);
    float n = fract(sin(dot(cell2 + seed, float2(12.9898, 78.233))) * 43758.5453) - 0.5;
    float L = dot(clamp(c, 0.0, 1.0), float3(0.2126, 0.7152, 0.0722));
    c += n * grain * 0.16 * 4.0 * L * (1.0 - L);
  }

  return half4(half3(clamp(c, 0.0, 1.0)) * half(alpha), half(alpha));
}
`;

// ── RuntimeEffect (compiled once) ───────────────────────────────────────

let cachedEffect: SkRuntimeEffect | null | undefined;

/** Compile the develop shader once and cache the RuntimeEffect. */
export function getDevelopEffect(): SkRuntimeEffect | null {
  if (cachedEffect === undefined) {
    try {
      cachedEffect = Skia.RuntimeEffect.Make(DEVELOP_SKSL);
    } catch {
      cachedEffect = null;
    }
  }
  return cachedEffect;
}

// ── Chroma-key RuntimeEffect (compiled once) ────────────────────────────
// The green-screen shader — CHROMA_KEY_SKSL lives in the vendored
// chromaKey.ts so the preview, viewfinder, JS export and backend raster
// all resolve one maths contract. Compiled lazily like the develop
// effect; null when the surface cannot build SkSL.

let cachedChromaKeyEffect: SkRuntimeEffect | null | undefined;

/** Compile the chroma-key shader once and cache the RuntimeEffect. */
export function getChromaKeyEffect(): SkRuntimeEffect | null {
  if (cachedChromaKeyEffect === undefined) {
    try {
      cachedChromaKeyEffect = Skia.RuntimeEffect.Make(CHROMA_KEY_SKSL);
    } catch {
      cachedChromaKeyEffect = null;
    }
  }
  return cachedChromaKeyEffect;
}

// ── LUT image cache (LRU) ───────────────────────────────────────────────

const LUT_CACHE_MAX = 16;
const lutImageCache = new Map<string, SkImage>();

/**
 * Bake the compiled colour ops into a Skia LUT image (strip layout
 * width=size², height=size, RGBA_8888 unpremultiplied). Cached by lutKey;
 * the 33³ identity bake lives at key 'identity' so identity-grade shader
 * draws (sharpen/vignette/grain only) share one image.
 */
export function getLutImage(compiled: CompiledEffects): SkImage | null {
  const key = compiled.lutKey;
  const hit = lutImageCache.get(key);
  if (hit) {
    // Refresh LRU order.
    lutImageCache.delete(key);
    lutImageCache.set(key, hit);
    return hit;
  }
  try {
    const bytes = bakeLut(compiled.colorOps, LUT_SIZE);
    const data = Skia.Data.fromBytes(bytes);
    const img = Skia.Image.MakeImage(
      {
        width: LUT_SIZE * LUT_SIZE,
        height: LUT_SIZE,
        alphaType: AlphaType.Unpremul,
        colorType: ColorType.RGBA_8888,
      },
      data,
      LUT_SIZE * LUT_SIZE * 4,
    );
    if (!img) return null;
    if (lutImageCache.size >= LUT_CACHE_MAX) {
      const oldest = lutImageCache.keys().next().value;
      if (oldest !== undefined) {
        lutImageCache.get(oldest)?.dispose();
        lutImageCache.delete(oldest);
      }
    }
    lutImageCache.set(key, img);
    return img;
  } catch {
    return null;
  }
}

/**
 * Uniforms matching the SkSL declaration order — suitable for the
 * declarative <Shader uniforms> map. `rect` is the layer rect in the
 * shader's coordinate space: (0,0,w,h) for the per-layer preview canvases.
 */
export function developUniforms(
  compiled: CompiledEffects,
  x: number,
  y: number,
  w: number,
  h: number,
  seed: number,
): Record<string, number | number[]> {
  return {
    rect: [x, y, w, h],
    lutSize: LUT_SIZE,
    sharpness: compiled.sharpness,
    vignette: compiled.vignette,
    grain: compiled.grain,
    seed,
  };
}

/** Flattened numeric uniforms in SkSL declaration order (imperative path). */
export function developUniformArray(
  compiled: CompiledEffects,
  x: number,
  y: number,
  w: number,
  h: number,
  seed: number,
): number[] {
  return [
    x, y, w, h,
    LUT_SIZE,
    compiled.sharpness,
    compiled.vignette,
    compiled.grain,
    seed,
  ];
}

/** Whether the develop shader is needed (any non-blur work). */
export function needsDevelopShader(compiled: CompiledEffects): boolean {
  return (
    !compiled.isColorIdentity ||
    compiled.sharpness > 0 ||
    compiled.vignette > 0 ||
    compiled.grain > 0
  );
}
