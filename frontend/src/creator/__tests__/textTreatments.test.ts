/**
 * textTreatments — evaluator contract tests.
 *
 * The evaluator is the only place treatment geometry lives: the canvas
 * underlay stack, the sheet preview, the Skia exporter and the server
 * renderer all stamp exactly what `treatmentCopies` returns. These tests
 * pin the geometry and colour grammar so a "harmless" tweak on one
 * surface cannot silently change what every other surface draws.
 */
import { describe, expect, it } from 'vitest';
import {
  TEXT_TREATMENT_IDS, TEXT_ANIMATION_IDS,
  normalizeTextTreatment, normalizeTextAnimation,
  treatmentCopies, complementaryOffsetColor, karaokeAccentColor,
  parseHexColor, glitchOffsetEm, waveCharOffsetEm,
  GLITCH_MAX_OFFSET_EM, GLITCH_TIME_STEPS,
  WAVE_AMPLITUDE_EM, WAVE_PERIOD_CHARS,
  stretchScale, bulgeScale, softMaskAlpha, pathTravel,
  craftyStepPose, spookyStepPose,
  STRETCH_AMPLITUDE, BULGE_SWELL, BULGE_SHRINK,
  SOFT_MASK_RAMP, PATH_TRAVEL,
  CRAFTY_STEP_CYCLE, SPOOKY_POSES_PER_LOOP, SPOOKY_JITTER_EM,
  type TreatmentColor,
} from '../../../modules/thryft-media-export/src/textTreatments';

const WHITE: TreatmentColor = { space: 'srgb', r: 1, g: 1, b: 1, a: 1 };
const BLACK: TreatmentColor = { space: 'srgb', r: 0, g: 0, b: 0, a: 1 };
const RED: TreatmentColor = { space: 'srgb', r: 1, g: 0, b: 0, a: 1 };

describe('treatment id vocabulary', () => {
  it('publishes the authored ids in rail order', () => {
    expect(TEXT_TREATMENT_IDS).toEqual(['extrude', 'block', 'chromatic', 'offset', 'lift', 'matcha']);
  });

  it('publishes the full animation vocabulary including the temporal families', () => {
    expect(TEXT_ANIMATION_IDS).toEqual([
      'none', 'typewriter', 'bounce', 'fade', 'slide',
      'glitchIn', 'glitchOut', 'wave', 'karaoke',
      'blurIn', 'blurOut', 'displaceIn', 'displaceOut',
      'stretch', 'bulge', 'softMaskIn', 'softMaskOut',
      'path', 'crafty', 'spooky',
    ]);
  });

  it('normalizes unknown treatment values to undefined — a newer build degrades, never crashes', () => {
    expect(normalizeTextTreatment('extrude')).toBe('extrude');
    expect(normalizeTextTreatment('hologram')).toBeUndefined();
    expect(normalizeTextTreatment(42)).toBeUndefined();
    expect(normalizeTextTreatment(undefined)).toBeUndefined();
  });

  it('normalizes unknown animation values to none', () => {
    expect(normalizeTextAnimation('wave')).toBe('wave');
    expect(normalizeTextAnimation('spin')).toBe('none');
    expect(normalizeTextAnimation(null)).toBe('none');
  });
});

describe('treatmentCopies evaluator', () => {
  it('returns no copies for a non-positive font size', () => {
    expect(treatmentCopies('extrude', WHITE, 0)).toEqual([]);
    expect(treatmentCopies('lift', WHITE, -4)).toEqual([]);
    expect(treatmentCopies('block', WHITE, Number.NaN)).toEqual([]);
  });

  it('every treatment produces copies ordered back-to-front beneath the fill', () => {
    for (const id of TEXT_TREATMENT_IDS) {
      const copies = treatmentCopies(id, WHITE, 40);
      expect(copies.length, `${id} should paint silhouette copies`).toBeGreaterThan(0);
      for (const copy of copies) {
        expect(Number.isFinite(copy.dx)).toBe(true);
        expect(Number.isFinite(copy.dy)).toBe(true);
        expect(copy.blur).toBeGreaterThanOrEqual(0);
        for (const channel of [copy.color.r, copy.color.g, copy.color.b, copy.color.a]) {
          expect(channel).toBeGreaterThanOrEqual(0);
          expect(channel).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('scales all offsets with font size — em geometry, not absolute pixels', () => {
    const small = treatmentCopies('extrude', WHITE, 20);
    const large = treatmentCopies('extrude', WHITE, 40);
    expect(small.length).toBe(large.length);
    large.forEach((copy, i) => {
      expect(copy.dx).toBeCloseTo(small[i]!.dx * 2, 6);
      expect(copy.dy).toBeCloseTo(small[i]!.dy * 2, 6);
    });
  });

  it('extrude darkens the deepest copies and lightens toward the fill (IG 3d extrusion gradient)', () => {
    const copies = treatmentCopies('extrude', RED, 40);
    const deepest = copies[0]!;
    const nearest = copies[copies.length - 1]!;
    // Deepest copy is furthest along the direction and darker.
    expect(Math.hypot(deepest.dx, deepest.dy)).toBeGreaterThan(Math.hypot(nearest.dx, nearest.dy));
    expect(deepest.color.r).toBeLessThan(nearest.color.r);
    // The nearest copy approaches the fill colour but stays shaded.
    expect(nearest.color.r).toBeLessThan(RED.r);
    expect(nearest.color.r).toBeGreaterThan(deepest.color.r);
  });

  it('chromatic paints one offset copy in the complementary colour, never the fill colour', () => {
    const copies = treatmentCopies('chromatic', RED, 40);
    expect(copies).toHaveLength(1);
    expect(copies[0]!.color).not.toEqual(RED);
    expect(Math.hypot(copies[0]!.dx, copies[0]!.dy)).toBeGreaterThan(0);
  });

  it('block picks a contrast edge — white extrusion under dark fill', () => {
    const dark = treatmentCopies('block', BLACK, 40);
    expect(dark[0]!.color.r).toBeGreaterThan(0.9);
    const light = treatmentCopies('block', WHITE, 40);
    expect(light[0]!.color.r).toBeLessThan(0.1);
  });

  it('lift and matcha carry blurred silhouettes — the soft-edged treatments', () => {
    expect(treatmentCopies('lift', WHITE, 40).every((c) => c.blur > 0)).toBe(true);
    expect(treatmentCopies('matcha', WHITE, 40).every((c) => c.blur > 0)).toBe(true);
    const hard = treatmentCopies('offset', WHITE, 40);
    expect(hard.every((c) => c.blur === 0)).toBe(true);
  });

  it('matcha blooms in the fill colour — a chalk halo, not a contrast edge', () => {
    const copies = treatmentCopies('matcha', RED, 40);
    expect(copies.length).toBeGreaterThan(0);
    for (const copy of copies) {
      // Every copy keeps the fill hue; only alpha attenuates outward.
      expect(copy.color.r).toBeCloseTo(RED.r, 6);
      expect(copy.color.g).toBeCloseTo(RED.g, 6);
      expect(copy.color.b).toBeCloseTo(RED.b, 6);
      expect(copy.color.a).toBeLessThanOrEqual(RED.a);
      expect(copy.color.a).toBeGreaterThan(0);
    }
    // The outermost ring sits further from the glyph than the tight body.
    const outer = copies[0]!;
    const body = copies[copies.length - 1]!;
    expect(Math.hypot(outer.dx, outer.dy)).toBeGreaterThan(Math.hypot(body.dx, body.dy));
    expect(outer.color.a).toBeLessThan(body.color.a);
  });

  it('is deterministic — identical inputs produce identical copies', () => {
    expect(treatmentCopies('block', RED, 33)).toEqual(treatmentCopies('block', RED, 33));
  });
});

describe('complementary offset colour', () => {
  it('keeps the fill alpha', () => {
    expect(complementaryOffsetColor({ ...RED, a: 0.5 }).a).toBe(0.5);
  });

  it('darkens a light fill and lightens a dark fill — the contrast flip', () => {
    const fromLight = complementaryOffsetColor(WHITE);
    expect(fromLight.r + fromLight.g + fromLight.b).toBeLessThan(3 * 0.7);
    const fromDark = complementaryOffsetColor(BLACK);
    expect(fromDark.r + fromDark.g + fromDark.b).toBeGreaterThan(1.5);
  });

  it('the karaoke accent follows the same grammar', () => {
    expect(karaokeAccentColor(RED)).toEqual(complementaryOffsetColor(RED));
  });
});

describe('animation helpers', () => {
  it('glitch offsets stay inside the max bound and decay to rest at progress 1', () => {
    for (let step = 0; step < 40; step += 1) {
      for (const p of [0, 0.25, 0.5, 0.75, 1]) {
        const v = glitchOffsetEm(step, p, false);
        expect(Math.abs(v)).toBeLessThanOrEqual(GLITCH_MAX_OFFSET_EM + 1e-9);
      }
    }
    // At completion the posterized curve leaves (nearly) no displacement.
    expect(Math.abs(glitchOffsetEm(0, 1, false))).toBeLessThan(0.01);
    // Outro mirrors: near-zero at start, displaced at end.
    expect(Math.abs(glitchOffsetEm(3, 0, true))).toBeLessThan(0.01);
  });

  it('the glitch hash is deterministic per posterized step', () => {
    // Same step bucket → same offset; neighbouring progress inside the
    // bucket quantizes identically (the posterize, not the input, drives).
    expect(glitchOffsetEm(2, 0.501, false)).toBe(glitchOffsetEm(2, 0.501, false));
    const a = glitchOffsetEm(2, 0.5, false);
    const b = glitchOffsetEm(2, 0.5 + 1 / GLITCH_TIME_STEPS, false);
    // One posterized step later the offset is allowed to differ.
    expect(Number.isFinite(a) && Number.isFinite(b)).toBe(true);
  });

  it('wave offsets stay inside the amplitude and phase-shift per glyph', () => {
    for (let index = 0; index < WAVE_PERIOD_CHARS * 3; index += 1) {
      const v = waveCharOffsetEm(index, 0);
      expect(Math.abs(v)).toBeLessThanOrEqual(WAVE_AMPLITUDE_EM + 1e-9);
    }
    // A full period of indices returns to the same offset.
    expect(waveCharOffsetEm(0, 1.3)).toBeCloseTo(waveCharOffsetEm(WAVE_PERIOD_CHARS, 1.3), 6);
    // Adjacent glyphs sit at different phases of the cosine.
    expect(waveCharOffsetEm(0, 0)).not.toBeCloseTo(waveCharOffsetEm(2, 0), 6);
  });
});

describe('round-2 animation helpers', () => {
  it('stretch oscillates each axis inside the moderated amplitude', () => {
    for (const phase of [0, 0.13, 0.5, 0.77, 0.999]) {
      for (const channel of [0, 1] as const) {
        const s = stretchScale(phase, channel);
        expect(s).toBeGreaterThanOrEqual(1 - STRETCH_AMPLITUDE - 1e-9);
        expect(s).toBeLessThanOrEqual(1 + STRETCH_AMPLITUDE + 1e-9);
      }
    }
    // The two channels run decorrelated — the squash is non-uniform.
    expect(stretchScale(0.25, 0)).not.toBeCloseTo(stretchScale(0.25, 1), 6);
  });

  it('bulge pinches below rest and briefly swells above it', () => {
    // c = cos(2πt): swell tops at BULGE_SWELL, pinch bottoms at -BULGE_SHRINK.
    expect(bulgeScale(0)).toBeCloseTo(1 + BULGE_SWELL, 6);
    expect(bulgeScale(0.5)).toBeCloseTo(1 - BULGE_SHRINK, 6);
    expect(bulgeScale(0.25)).toBeCloseTo(1, 6);
    for (const phase of [0, 0.1, 0.3, 0.6, 0.9]) {
      expect(bulgeScale(phase)).toBeGreaterThan(0);
      expect(bulgeScale(phase)).toBeLessThanOrEqual(1 + BULGE_SWELL + 1e-9);
    }
  });

  it('soft mask wipes a directional edge across the line', () => {
    // Intro: everything hidden at progress 0, everything visible at 1.
    for (const x of [0, 0.25, 0.5, 0.75, 1]) {
      expect(softMaskAlpha(x, 0, false)).toBe(0);
      expect(softMaskAlpha(x, 1, false)).toBe(1);
      expect(softMaskAlpha(x, 0, true)).toBe(1);
      expect(softMaskAlpha(x, 1, true)).toBe(0);
    }
    // Mid-wipe the edge is soft: leading glyph revealed, trailing hidden,
    // a partially-covered glyph gets a fractional alpha.
    expect(softMaskAlpha(0, 0.5, false)).toBe(1);
    expect(softMaskAlpha(1, 0.5, false)).toBe(0);
    const partial = softMaskAlpha(0.55, 0.55, false);
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(1);
    // The ramp width is the authored .1 edge.
    expect(SOFT_MASK_RAMP).toBeCloseTo(0.1, 6);
  });

  it('path drift sweeps the full ±travel range and wraps', () => {
    expect(pathTravel(0)).toBeCloseTo(-PATH_TRAVEL, 6);
    expect(pathTravel(0.5)).toBeCloseTo(0, 6);
    expect(pathTravel(0.999)).toBeCloseTo(PATH_TRAVEL, 1);
    // Wrap: phase 1.0 is phase 0 of the next loop.
    expect(pathTravel(1.0)).toBeCloseTo(pathTravel(0), 6);
  });

  it('crafty poses are deterministic per step and cycle every 12 steps', () => {
    expect(craftyStepPose(3)).toEqual(craftyStepPose(3));
    expect(craftyStepPose(3)).toEqual(craftyStepPose(3 + CRAFTY_STEP_CYCLE));
    // The stepped poses actually vary — the choppy warp is not a rest state.
    expect(craftyStepPose(0)).not.toEqual(craftyStepPose(1));
    for (let s = 0; s < CRAFTY_STEP_CYCLE; s += 1) {
      const pose = craftyStepPose(s);
      expect(pose.scaleY).toBeGreaterThan(0);
      expect(Math.abs(pose.dxEm)).toBeLessThanOrEqual(0.1 + 1e-9);
      expect(Math.abs(pose.rotDeg)).toBeLessThanOrEqual(2 + 1e-9);
    }
  });

  it('spooky poses quantize to the stop-motion clock with bounded jitter', () => {
    expect(spookyStepPose(5)).toEqual(spookyStepPose(5));
    expect(spookyStepPose(5)).toEqual(spookyStepPose(5 + SPOOKY_POSES_PER_LOOP));
    let flickers = 0;
    for (let s = 0; s < SPOOKY_POSES_PER_LOOP; s += 1) {
      const pose = spookyStepPose(s);
      expect(Math.abs(pose.dxEm)).toBeLessThanOrEqual(SPOOKY_JITTER_EM + 1e-9);
      expect(Math.abs(pose.dyEm)).toBeLessThanOrEqual(SPOOKY_JITTER_EM + 1e-9);
      expect(pose.opacity === 1 || pose.opacity === 0.7).toBe(true);
      if (pose.opacity < 1) flickers += 1;
    }
    // The drip cadence dips some poses but not most.
    expect(flickers).toBeGreaterThan(0);
    expect(flickers).toBeLessThan(SPOOKY_POSES_PER_LOOP / 2);
  });
});

describe('parseHexColor', () => {
  it('parses the legacy textColor grammar', () => {
    expect(parseHexColor('#ffffff')).toEqual(WHITE);
    expect(parseHexColor('ff0000')).toEqual(RED);
    expect(parseHexColor('#f00')).toEqual(RED);
    expect(parseHexColor('#00000080')).toEqual({ space: 'srgb', r: 0, g: 0, b: 0, a: 128 / 255 });
  });

  it('refuses non-hex input', () => {
    expect(parseHexColor(undefined)).toBeUndefined();
    expect(parseHexColor('red')).toBeUndefined();
    expect(parseHexColor('')).toBeUndefined();
    expect(parseHexColor('#ff00')).toBeDefined(); // #RGBA is valid
    expect(parseHexColor('#ff0ff')).toBeUndefined();
  });
});
