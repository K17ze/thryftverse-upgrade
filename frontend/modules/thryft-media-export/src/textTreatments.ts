/**
 * textTreatments — the composed-glyph treatment catalog for text layers.
 *
 * Techniques are re-implemented from the published text-effect grammar
 * (IG `text_*.iglu` filters): a treatment is a set of tinted copies of the
 * glyph silhouette painted back-to-front beneath the fill text — the same
 * thing IG's dilate→compose passes produce, expressed so every renderer
 * can draw it: the canvas stacks offset glyph copies (the technique the
 * stroke preview already uses), the device exporter repaints the shaped
 * paragraph, and the server renderer re-tints the glyph mask.
 *
 * What this module is not: the legacy `textEffect` enum (none/shadow/
 * neon/outline/glow) stays mapped onto the stroke/shadow payload fields
 * by the payload migration. Treatments live on `textTreatment`, a
 * distinct field — the two never collide.
 *
 * This module is intentionally PURE TypeScript with ZERO imports — the same
 * file is vendored verbatim into `backend/api/src/lib/media/textTreatments.ts`
 * and a mirror test asserts the two copies never drift. Do not add imports.
 */

// ── Treatment catalogue ─────────────────────────────────────────────

/**
 * The authored treatment ids persisted on `textLayer.payload.textTreatment`.
 * Absent field = no treatment; 'none' is never written (the field is simply
 * omitted). Unknown values normalize to undefined so a document written by
 * a newer build degrades to plain text rather than failing to render.
 */
export const TEXT_TREATMENT_IDS = ['extrude', 'block', 'chromatic', 'offset', 'lift', 'matcha'] as const;
export type TextTreatmentId = (typeof TEXT_TREATMENT_IDS)[number];

export function normalizeTextTreatment(value: unknown): TextTreatmentId | undefined {
  return typeof value === 'string' && (TEXT_TREATMENT_IDS as readonly string[]).includes(value)
    ? (value as TextTreatmentId)
    : undefined;
}

// ── Copy model ──────────────────────────────────────────────────────

/** An sRGB colour with straight (non-premultiplied) alpha, 0–1 channels —
 * the exact wire shape of CreatorColor/TextColorRange fills, so evaluator
 * output can flow straight into colour ranges and rgba() serializers. */
export interface TreatmentColor {
  space: 'srgb';
  r: number;
  g: number;
  b: number;
  a: number;
}

/**
 * One painted copy of the glyph silhouette. `dx`/`dy`/`blur` are in render
 * pixels, resolved against the same font size the renderer drew the glyphs
 * at (typography.fontSize on every surface), so a treatment scales with
 * the text exactly the way the IG filters scale with fontSize.
 *
 * Copies are ordered back-to-front: renderers paint them in array order
 * and then paint the fill text on top, matching the IG compose pass.
 */
export interface TreatmentCopy {
  dx: number;
  dy: number;
  /** Gaussian blur sigma in render pixels (0 = hard copy). */
  blur: number;
  color: TreatmentColor;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/**
 * Parse a legacy hex colour ('#RGB', '#RGBA', '#RRGGBB', '#RRGGBBAA',
 * with or without '#') into a TreatmentColor. Renderers need this to
 * resolve the effective fill when a legacy layer carries only `textColor`.
 * Returns undefined for anything that is not a hex colour.
 */
export function parseHexColor(input: string | undefined | null): TreatmentColor | undefined {
  if (!input) return undefined;
  const h = input.trim().replace(/^#/, '');
  const toByte = (s: string) => parseInt(s, 16) / 255;
  if (/^[0-9a-fA-F]{3,4}$/.test(h)) {
    const e = h.split('').map((c) => c + c);
    return {
      space: 'srgb', r: toByte(e[0]!), g: toByte(e[1]!), b: toByte(e[2]!),
      a: e[3] ? toByte(e[3]) : 1,
    };
  }
  if (/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(h)) {
    return {
      space: 'srgb',
      r: toByte(h.slice(0, 2)), g: toByte(h.slice(2, 4)), b: toByte(h.slice(4, 6)),
      a: h.length === 8 ? toByte(h.slice(6, 8)) : 1,
    };
  }
  return undefined;
}

function norm(dx: number, dy: number): { x: number; y: number } {
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

/** Rec.709 luma — the contrast rule the extrusion filters share. */
function luma(c: TreatmentColor): number {
  return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
}

// ── HSV (the colour-offset grammar) ─────────────────────────────────

function rgb2hsv(c: TreatmentColor): [number, number, number] {
  const max = Math.max(c.r, c.g, c.b);
  const min = Math.min(c.r, c.g, c.b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === c.r) h = ((c.g - c.b) / d) % 6;
    else if (max === c.g) h = (c.b - c.r) / d + 2;
    else h = (c.r - c.g) / d + 4;
    h /= 6;
    if (h < 0) h += 1;
  }
  const s = max === 0 ? 0 : d / max;
  return [h, s, max];
}

function hsv2rgb(h: number, s: number, v: number): [number, number, number] {
  const hue = ((h % 1) + 1) % 1;
  const i = Math.floor(hue * 6);
  const f = hue * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  switch (i % 6) {
    case 0: return [v, t, p];
    case 1: return [q, v, p];
    case 2: return [p, v, t];
    case 3: return [p, q, v];
    case 4: return [t, p, v];
    default: return [v, p, q];
  }
}

/**
 * The hue-shifted complementary colour of the IG colour-offset filter:
 * the hue rotates a quarter-turn toward contrast, and brightness/
 * saturation flip sides so the offset reads against the fill — light
 * fills get a saturated darker twin, dark fills a desaturated bright one.
 */
export function complementaryOffsetColor(fill: TreatmentColor): TreatmentColor {
  let [h, s, v] = rgb2hsv(fill);
  h += h > 0.3 && h < 0.8 ? 0.25 : -0.21;
  if (v > 0.5) {
    s = 1;
    v *= 0.6;
  } else {
    s *= 0.35;
    v = 1;
  }
  const [r, g, b] = hsv2rgb(h, s, v);
  return { space: 'srgb', r: clamp01(r), g: clamp01(g), b: clamp01(b), a: fill.a };
}

/**
 * The karaoke sweep accent: the same complementary grammar as the colour
 * offset, so the highlight reads against the fill instead of guessing a
 * fixed hue. (IG's karaoke wipes to a fixed yellow; deriving it keeps the
 * sweep legible on any authored fill.)
 */
export function karaokeAccentColor(fill: TreatmentColor): TreatmentColor {
  return complementaryOffsetColor(fill);
}

// ── The five treatments ─────────────────────────────────────────────
//
// Geometry is expressed in em (fractions of the resolved font size) — the
// IG filters scale every offset, radius and depth by fontSizeScale, so
// the same proportions hold at every font size on every renderer.

const EXTRUDE_DIRECTION = norm(0.4, -1.0);   // text_3d_extrusion direction
const BLOCK_DIRECTION = norm(0.4, -0.6);     // block/black offset direction
const CHROMATIC_DIRECTION = norm(0.5, -0.5); // text_color_offset direction

function extrudeCopies(fill: TreatmentColor, fontSize: number): TreatmentCopy[] {
  // dilate radius 0 → plain silhouette; N layered copies along the
  // direction with a dark→light gradient (IG mix(dark=0.3, light=0.85)).
  const depth = fontSize * 0.32;
  const layers = 8;
  const copies: TreatmentCopy[] = [];
  for (let k = layers - 1; k >= 0; k--) {
    const distance = (depth * k) / (layers - 1);
    const shade = 0.3 + (0.85 - 0.3) * (1 - k / (layers - 1));
    copies.push({
      dx: EXTRUDE_DIRECTION.x * distance,
      dy: EXTRUDE_DIRECTION.y * distance,
      blur: 0,
      color: { space: 'srgb', r: fill.r * shade, g: fill.g * shade, b: fill.b * shade, a: fill.a },
    });
  }
  return copies;
}

function blockCopies(fill: TreatmentColor, fontSize: number): TreatmentCopy[] {
  // Colour-dependent flat extrusion (IG block_extrusion): dark text →
  // white extrusion, light text → black, mid tones → 30% of the fill.
  const lum = luma(fill);
  const edge: TreatmentColor = lum < 0.1
    ? { space: 'srgb', r: 1, g: 1, b: 1, a: fill.a }
    : lum > 0.9
      ? { space: 'srgb', r: 0, g: 0, b: 0, a: fill.a }
      : { space: 'srgb', r: fill.r * 0.3, g: fill.g * 0.3, b: fill.b * 0.3, a: fill.a };
  const depth = fontSize * 0.3;
  const layers = 6;
  const copies: TreatmentCopy[] = [];
  // The dilation pass fattens the whole silhouette — an 8-direction ring
  // at the far end carries that edge (a ring around every layer would be
  // redundant interior fill).
  const dilate = fontSize * 0.06;
  for (let s = 0; s < 8; s++) {
    const angle = (Math.PI * 2 * s) / 8;
    copies.push({
      dx: BLOCK_DIRECTION.x * depth + Math.cos(angle) * dilate,
      dy: BLOCK_DIRECTION.y * depth + Math.sin(angle) * dilate,
      blur: 0,
      color: edge,
    });
  }
  for (let k = layers - 1; k >= 0; k--) {
    const distance = (depth * k) / (layers - 1);
    copies.push({ dx: BLOCK_DIRECTION.x * distance, dy: BLOCK_DIRECTION.y * distance, blur: 0, color: edge });
  }
  return copies;
}

function chromaticCopies(fill: TreatmentColor, fontSize: number): TreatmentCopy[] {
  // Single offset copy in the hue-shifted complementary colour.
  const distance = fontSize * 0.16;
  return [{
    dx: CHROMATIC_DIRECTION.x * distance,
    dy: CHROMATIC_DIRECTION.y * distance,
    blur: 0,
    color: complementaryOffsetColor(fill),
  }];
}

function offsetCopies(fill: TreatmentColor, fontSize: number): TreatmentCopy[] {
  // Hard silhouette offset (IG black_offset): near-black unless the fill
  // itself is near-black, in which case near-white. The small ring is the
  // dilation pass's slightly expanded silhouette.
  const distance = fontSize * 0.14;
  const cx = BLOCK_DIRECTION.x * distance;
  const cy = BLOCK_DIRECTION.y * distance;
  const edge: TreatmentColor = luma(fill) > 0.1
    ? { space: 'srgb', r: 0, g: 0, b: 0, a: fill.a }
    : { space: 'srgb', r: 0.95, g: 0.95, b: 0.95, a: fill.a };
  const dilate = fontSize * 0.05;
  const copies: TreatmentCopy[] = [];
  for (let s = 0; s < 8; s++) {
    const angle = (Math.PI * 2 * s) / 8;
    copies.push({ dx: cx + Math.cos(angle) * dilate, dy: cy + Math.sin(angle) * dilate, blur: 0, color: edge });
  }
  copies.push({ dx: cx, dy: cy, blur: 0, color: edge });
  return copies;
}

function liftCopies(fill: TreatmentColor, fontSize: number): TreatmentCopy[] {
  // Lift shadow (IG lift_shadow): a dilated, gaussian-blurred dark copy
  // offset up-left — the text reads as floating above the surface.
  const color: TreatmentColor = { space: 'srgb', r: 0, g: 0, b: 0, a: fill.a * 0.75 };
  const blur = fontSize * 0.045;
  const spread = fontSize * 0.035;
  const cx = fontSize * -0.05;
  const cy = fontSize * -0.06;
  const copies: TreatmentCopy[] = [];
  for (let s = 0; s < 4; s++) {
    const angle = (Math.PI * 2 * s) / 4;
    copies.push({ dx: cx + Math.cos(angle) * spread, dy: cy + Math.sin(angle) * spread, blur, color });
  }
  copies.push({ dx: cx, dy: cy, blur, color });
  return copies;
}

function matchaCopies(fill: TreatmentColor, fontSize: number): TreatmentCopy[] {
  /* Soft chalk bloom (IG text_matcha): the filter blurs the glyph mask at
   * two radii (edge .123 / global .2 of font scale) and re-composites it
   * with attenuated alpha, so the fill reads soft-edged — chalk on tooth —
   * instead of a hard cut. The copy stack expresses the same silhouette:
   * a tight blurred body keeps the fill legible and a wider, fainter halo
   * carries the bloom. The shader's lattice wobble (.014 of font size,
   * sub-pixel at every realistic size) and grain crumble have no silhouette
   * equivalent and are dropped rather than faked. */
  const body: TreatmentColor = { space: 'srgb', r: fill.r, g: fill.g, b: fill.b, a: fill.a * 0.9 };
  const edge: TreatmentColor = { space: 'srgb', r: fill.r, g: fill.g, b: fill.b, a: fill.a * 0.5 };
  const halo: TreatmentColor = { space: 'srgb', r: fill.r, g: fill.g, b: fill.b, a: fill.a * 0.28 };
  const spread = fontSize * 0.045;
  const copies: TreatmentCopy[] = [];
  for (let s = 0; s < 6; s++) {
    const angle = (Math.PI * 2 * s) / 6;
    copies.push({
      dx: Math.cos(angle) * spread * 1.6,
      dy: Math.sin(angle) * spread * 1.6,
      blur: fontSize * 0.12,
      color: halo,
    });
  }
  for (let s = 0; s < 4; s++) {
    const angle = (Math.PI * 2 * s) / 4;
    copies.push({
      dx: Math.cos(angle) * spread,
      dy: Math.sin(angle) * spread,
      blur: fontSize * 0.06,
      color: edge,
    });
  }
  copies.push({ dx: 0, dy: 0, blur: fontSize * 0.05, color: body });
  return copies;
}

/**
 * Evaluate a treatment into its copy list. Every renderer consumes this
 * one evaluator, so the canvas, the device exporter and the server
 * renderer cannot drift on counts, offsets or colours — only on how they
 * stamp a tinted glyph silhouette, which is each surface's own technique.
 */
export function treatmentCopies(
  id: TextTreatmentId,
  fill: TreatmentColor,
  fontSize: number,
): TreatmentCopy[] {
  if (!Number.isFinite(fontSize) || fontSize <= 0) return [];
  switch (id) {
    case 'extrude': return extrudeCopies(fill, fontSize);
    case 'block': return blockCopies(fill, fontSize);
    case 'chromatic': return chromaticCopies(fill, fontSize);
    case 'offset': return offsetCopies(fill, fontSize);
    case 'lift': return liftCopies(fill, fontSize);
    case 'matcha': return matchaCopies(fill, fontSize);
  }
}

// ── Text animation ids ──────────────────────────────────────────────
//
// The persisted vocabulary of `textLayer.payload.textAnimation`. The first
// five are the historical set; the remaining are the IG temporal families
// (glitch in/out, wave loop, karaoke wipe, blur in/out, displace in/out,
// stretch/bulge loops, soft-mask wipes, path drift, crafty warp and the
// spooky emitter's stop-motion cadence). Animations are a playback-time
// effect: still renders (image export, server raster) draw the text's rest
// state — fully visible in its authored colours — and this module keeps
// the id list in one place so both schemas accept the same vocabulary.
export const TEXT_ANIMATION_IDS = [
  'none',
  'typewriter',
  'bounce',
  'fade',
  'slide',
  'glitchIn',
  'glitchOut',
  'wave',
  'karaoke',
  'blurIn',
  'blurOut',
  'displaceIn',
  'displaceOut',
  'stretch',
  'bulge',
  'softMaskIn',
  'softMaskOut',
  'path',
  'crafty',
  'spooky',
] as const;
export type TextAnimationId = (typeof TEXT_ANIMATION_IDS)[number];

export function normalizeTextAnimation(value: unknown): TextAnimationId {
  return typeof value === 'string' && (TEXT_ANIMATION_IDS as readonly string[]).includes(value)
    ? (value as TextAnimationId)
    : 'none';
}

// ── Documented capability gap ────────────────────────────────────────
//
// `text_lightspeed` (IG Edits "Lightspeed") is deliberately NOT in either
// vocabulary. Only its manifest survives — the .iglu source was never
// extracted — and the described technique (perspective tapering, per-line
// triangle-wave gradient bands, beveled drop shadow) needs primitives the
// copy-stack model cannot express honestly: a per-line geometry warp is
// not a translated silhouette copy, and a banded gradient is a fill
// texture, not a tinted glyph layer. Inventing parameters for an
// unrecovered shader would be a fake; the gap is recorded here so the
// disposition is findable from the catalog itself.

// ── Shared animation constants ──────────────────────────────────────
//
// Parameters of the IG temporal techniques, published once so the preview
// driver and any future evaluator agree on scale.

/** text_glitch_in/out — posterized band glitch. */
export const GLITCH_TIME_STEPS = 25;
export const GLITCH_MAX_OFFSET_EM = 0.65;
export const GLITCH_FALLOFF_CURVE = 5;

/**
 * Deterministic pseudo-random per posterized step — the golden-ratio dot
 * noise of the IG glitch shader, re-implemented as a scalar hash so it can
 * run inside a Reanimated worklet and in tests.
 */
export function glitchNoise(seed: number): number {
  const x = Math.sin(seed * 113.45) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Signed glitch displacement in em for a posterized step at a normalized
 * progress. `outro` mirrors the IG uniform: 0 = appearing (offset falls
 * off as progress runs 0→1), 1 = disappearing (offset grows).
 */
export function glitchOffsetEm(step: number, progress: number, outro: boolean): number {
  const p = outro ? 1 - progress : progress;
  const posterized = Math.ceil(p * GLITCH_TIME_STEPS) / GLITCH_TIME_STEPS;
  const curve = Math.pow(Math.max(0, 1 - posterized), GLITCH_FALLOFF_CURVE);
  const n = glitchNoise(step * 56.2 + posterized * 7.13);
  const flip = glitchNoise(step * 5.0 + posterized * 16.3) > 0.5 ? 1 : -1;
  return (n - 0.5) * 2 * GLITCH_MAX_OFFSET_EM * curve * flip;
}

/** text_wave_loop — per-glyph vertical cosine, one period per ~8 glyphs. */
export const WAVE_PERIOD_CHARS = 8;
export const WAVE_AMPLITUDE_EM = 0.1;

/** Vertical offset in em for glyph `index` at loop phase (radians). */
export function waveCharOffsetEm(index: number, phase: number): number {
  return Math.cos(phase + (index * Math.PI * 2) / WAVE_PERIOD_CHARS) * WAVE_AMPLITUDE_EM;
}

/** Above this glyph count the preview waves the whole block instead of
 * mounting one Reanimated node per character — same motion, lower cost. */
export const WAVE_BLOCK_MAX_CHARS = 30;

/** text_blur_in/out — radius of the defocused twin in em at progress 0. */
export const BLUR_TWIN_RADIUS_EM = 0.3;

/** text_displace_in/out — rest-state overshoot and residual jitter. */
export const DISPLACE_START_SCALE = 1.034;
export const DISPLACE_JITTER_EM = 0.15;

// ── Round-2 temporal families ───────────────────────────────────────
//
// The remaining IG text_* filters are loop/transform effects whose
// per-fragment primitives (radial UV bulge, LUT-driven scale channels,
// marquee drift, choppy posterized warp, a metaball droplet emitter)
// have no per-glyph equivalent in the document — so each is re-expressed
// as the rigid-block or per-glyph motion our renderers can actually
// drive, with the IG parameter scales published here.

/** text_stretch — looping non-uniform scale. The filter maps a baked LUT
 * onto the authored range (scale_x/y channels, min .5 / max .5–1.5, speed
 * .3); the LUT bitmap is not in the reference set, so a sine carries the
 * excursion. A per-fragment UV stretch collapses into a rigid block scale
 * here, so the amplitude is moderated to the band where the squash still
 * reads as typography rather than a collapse. */
export const STRETCH_PERIOD_MS = 3400;
export const STRETCH_LUT_MIN = 0.5;
export const STRETCH_LUT_MAX = 1.5;
export const STRETCH_AMPLITUDE = 0.22;

/** Loop scale factor for `channel` (0 = x, 1 = y — the IG shader samples
 * two LUT channels, so the axes run decorrelated). */
export function stretchScale(phase: number, channel: 0 | 1): number {
  return 1 + STRETCH_AMPLITUDE * Math.sin((phase + channel * 0.23) * Math.PI * 2);
}

/** text_bulge — looping radial bulge driven by a baked curve
 * (bulgeMin −1 / bulgeMax .16, intensity .7, speed .39). The LUT
 * spends most of its cycle pinching and briefly pops; the asymmetric
 * cosine below carries the same shape for the rigid-block scale that
 * replaces the radial UV bulge. */
export const BULGE_PERIOD_MS = 2600;
export const BULGE_LUT_MIN = -1;
export const BULGE_LUT_MAX = 0.16;
export const BULGE_SWELL = 0.1;   // brief expansion above rest
export const BULGE_SHRINK = 0.38; // dominant pinch below rest

export function bulgeScale(phase: number): number {
  const c = Math.cos(phase * Math.PI * 2);
  return 1 + (c >= 0 ? c * BULGE_SWELL : c * BULGE_SHRINK);
}

/** text_soft_mask_in/out — a soft alpha edge (ramp .1) wipes the glyphs
 * left-to-right as progress runs 0→1. `x` is the normalized horizontal
 * position of the glyph inside its line (0…1); the formula mirrors the
 * shader's smoothstep against the swept threshold `p`. */
export const SOFT_MASK_RAMP = 0.1;
export const SOFT_MASK_DURATION_MS = 800;

function smoothstep01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

/** Alpha for a glyph at normalized line position `x`. `outro` mirrors the
 * IG uniform: false = appearing (softMaskIn), true = disappearing. */
export function softMaskAlpha(x: number, progress: number, outro: boolean): number {
  const p = progress * (1 + 2 * SOFT_MASK_RAMP) - SOFT_MASK_RAMP;
  const v = smoothstep01((x - p) / SOFT_MASK_RAMP + 0.5);
  return outro ? v : 1 - v;
}

/** text_path — looping positional drift along a baked SlideRight path
 * (loc_x sweeps −1.5…1.5 frame widths, speed .3, 2-iteration trail
 * blended, out-of-bounds clipped). A horizontal marquee with a second
 * copy half a period behind reproduces both the sweep and the trail;
 * per-glyph baseline curvature is NOT what this filter does — it
 * translates the raster — so no per-glyph fan-out is needed. */
export const PATH_PERIOD_MS = 3400;
export const PATH_TRAVEL = 1.5; // frame widths each way
export const PATH_TRAIL_PHASE = 0.5; // second iteration's phase offset

/** Horizontal drift in frame widths at loop phase (0…1, wraps). */
export function pathTravel(phase: number): number {
  const t = phase - Math.floor(phase);
  return -PATH_TRAVEL + t * 2 * PATH_TRAVEL;
}

/** text_crafty — choppy posterized warp (speed 5 × posterization .8 → a
 * 4 steps/second quantized clock, 12-step cycle; triangle-wave horizontal
 * warp .03, vertical scale .2, angle shear .2). A per-step rigid pose —
 * horizontal shift, vertical squash, slight rotation — carries the same
 * stop-motion energy where a per-fragment triangle warp cannot run. */
export const CRAFTY_STEP_CYCLE = 12;
export const CRAFTY_PERIOD_MS = 3000; // 12 steps at 4 Hz

/** Rigid pose for posterized step `step` (mod the 12-step cycle). */
export function craftyStepPose(step: number): { dxEm: number; rotDeg: number; scaleY: number } {
  const s = ((Math.floor(step) % CRAFTY_STEP_CYCLE) + CRAFTY_STEP_CYCLE) % CRAFTY_STEP_CYCLE;
  const divisions = Math.sin(s * 0.43) + Math.cos(s * 0.63) + Math.sin(s) + 3;
  const tri = Math.abs(2 * (divisions - Math.floor(divisions)) - 1); // triangleWave(divisions)
  const u = glitchNoise(s * 7.31 + 0.5);
  return {
    dxEm: (tri - 0.5) * 0.2,
    rotDeg: (u - 0.5) * 4,
    scaleY: 1 + (tri - 0.5) * 0.2,
  };
}

/** text_spooky — the goo emitter (stop-motion 12.5 fps, 1.6 s loop) is a
 * metaball particle field the silhouette-copy model cannot express: it
 * spawns geometry the glyphs never had. Its temporal signature — a
 * quantized clock, near-rigid glyph wobble and the drip cadence — is
 * what survives the re-expression honestly, so spooky lands in the
 * animation family as a stepped jitter + flicker rather than a fake
 * droplet. */
export const SPOOKY_LOOP_MS = 1600;
export const SPOOKY_POSES_PER_LOOP = 20; // round(1.6 s × 12.5 fps)
export const SPOOKY_JITTER_EM = 0.03;

/** Stop-motion pose for pose index `step` (mod the loop's pose count). */
export function spookyStepPose(step: number): { dxEm: number; dyEm: number; opacity: number } {
  const s = ((Math.floor(step) % SPOOKY_POSES_PER_LOOP) + SPOOKY_POSES_PER_LOOP) % SPOOKY_POSES_PER_LOOP;
  return {
    dxEm: (glitchNoise(s * 3.71 + 11.3) - 0.5) * 2 * SPOOKY_JITTER_EM,
    dyEm: (glitchNoise(s * 5.13 + 29.7) - 0.5) * 2 * SPOOKY_JITTER_EM,
    // The drip cadence: most poses hold full alpha, occasional poses dip —
    // the emitter's pinch-off read as a flicker, not a fade.
    opacity: glitchNoise(s * 7.77 + 3.1) > 0.82 ? 0.7 : 1,
  };
}
