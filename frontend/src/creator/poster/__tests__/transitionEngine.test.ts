/**
 * transitionEngine — unit tests for the pure transition evaluator.
 *
 * The evaluator (`modules/thryft-media-export/src/transitionGraph.ts`) is the
 * single source of truth for the editor compositor, the backend's xfade mapping
 * and the web timeline model, so these tests pin its contract: normalized
 * progress, endpoint identity, per-family grammar, and the preset→xfade mapping.
 * It lives in the shared media module rather than in this feature for that
 * reason; the window rule that consumes it is `core/playback/transitionTiming.ts`.
 */
import { describe, it, expect } from 'vitest';
import {
  TRANSITION_ENGINE,
  evaluateTransition,
  rasterizeTransitionMask,
  resolveTransitionDurationMs,
  resolveTransitionSpec,
  xfadeTransitionName,
} from '../../../../modules/thryft-media-export/src/transitionGraph';
import { TRANSITION_PRESETS } from '../transitions/TransitionPresets';

// ── Catalog integrity ────────────────────────────────────────────────

describe('transition catalog', () => {
  it('preserves the eight legacy ids verbatim', () => {
    for (const id of ['cut', 'fade', 'dissolve', 'slide', 'zoom', 'wipe', 'flash', 'spin']) {
      expect(TRANSITION_ENGINE[id], `missing legacy preset '${id}'`).toBeDefined();
    }
  });

  it('keeps the legacy default durations', () => {
    const defaults: Record<string, number> = {
      cut: 0, fade: 300, dissolve: 400, slide: 350,
      zoom: 300, wipe: 400, flash: 200, spin: 500,
    };
    for (const [id, ms] of Object.entries(defaults)) {
      expect(TRANSITION_ENGINE[id].durationMs, id).toBe(ms);
    }
  });

  it('backs every rail preset with an engine spec', () => {
    for (const preset of TRANSITION_PRESETS) {
      const spec = resolveTransitionSpec(preset.id);
      expect(spec, preset.id).not.toBeNull();
      expect(spec!.family).toBe(preset.family);
      expect(spec!.durationMs).toBe(preset.durationMs);
    }
  });

  it('maps every non-cut preset to an FFmpeg xfade transition', () => {
    for (const [id, spec] of Object.entries(TRANSITION_ENGINE)) {
      if (spec.family === 'cut' || spec.previewOnly) {
        // cut → concat; previewOnly → export falls back to a plain fade.
        expect(spec.xfade, id).toBeNull();
      } else {
        expect(spec.xfade, `${id} needs an xfade mapping`).toBeTruthy();
      }
    }
  });

  it('keeps the preview-only set honest — no xfade name invented', () => {
    for (const [id, spec] of Object.entries(TRANSITION_ENGINE)) {
      if (spec.previewOnly) {
        expect(spec.family, id).not.toBe('cut');
        expect(spec.xfade, id).toBeNull();
      }
    }
  });

  it('returns null for unknown ids (fail-safe, never a fake)', () => {
    expect(resolveTransitionSpec('bogus')).toBeNull();
    expect(resolveTransitionSpec(undefined)).toBeNull();
    expect(xfadeTransitionName('bogus')).toBeNull();
  });
});

// ── Duration resolution ──────────────────────────────────────────────

describe('resolveTransitionDurationMs', () => {
  it('returns the preset default when no override is authored', () => {
    expect(resolveTransitionDurationMs('fade')).toBe(300);
    expect(resolveTransitionDurationMs('dissolve', undefined)).toBe(400);
  });

  it('honors an authored override inside the preset bounds', () => {
    expect(resolveTransitionDurationMs('fade', 600)).toBe(600);
  });

  it('clamps overrides into preset bounds', () => {
    expect(resolveTransitionDurationMs('fade', 20)).toBe(120); // min
    expect(resolveTransitionDurationMs('fade', 99999)).toBe(1500); // max
  });

  it('resolves to 0 for cut and unknown ids', () => {
    expect(resolveTransitionDurationMs('cut')).toBe(0);
    expect(resolveTransitionDurationMs('cut', 500)).toBe(0); // cut bounds are 0..0
    expect(resolveTransitionDurationMs('bogus')).toBe(0);
  });

  it('ignores non-finite overrides', () => {
    expect(resolveTransitionDurationMs('fade', NaN)).toBe(300);
    expect(resolveTransitionDurationMs('fade', Infinity)).toBe(300);
  });
});

// ── Evaluator endpoints + clamping ───────────────────────────────────

describe('evaluateTransition — endpoints', () => {
  const nonCutIds = Object.keys(TRANSITION_ENGINE).filter(
    (id) => TRANSITION_ENGINE[id].family !== 'cut',
  );

  it('clamps progress outside [0,1]', () => {
    const below = evaluateTransition('fade', -0.5);
    const above = evaluateTransition('fade', 1.5);
    expect(below.b.opacity).toBe(evaluateTransition('fade', 0).b.opacity);
    expect(above.b.opacity).toBe(evaluateTransition('fade', 1).b.opacity);
  });

  it('starts fully on the outgoing frame for every non-cut preset', () => {
    for (const id of nonCutIds) {
      const spec = evaluateTransition(id, 0);
      // A opens undisturbed — identity transform at full opacity.
      expect(spec.a.opacity, `${id}: a.opacity@0`).toBe(1);
      expect(spec.a.translateX, `${id}: a.tx@0`).toBe(0);
      expect(spec.a.translateY, `${id}: a.ty@0`).toBe(0);
      expect(spec.a.scale, `${id}: a.scale@0`).toBe(1);
      expect(spec.a.rotateZ, `${id}: a.rz@0`).toBe(0);
      expect(spec.a.rotateY, `${id}: a.ry@0`).toBe(0);
      // B is visually absent at the window's open — the grammar decides
      // how: transparent (blend families), off-screen (slide/fall/rock),
      // fully clipped (wipe), empty strip windows (blinds), or edge-on
      // (cube/unfold rotateY poses).
      const clipEmpty = (c: { left: number; top: number; right: number; bottom: number }) =>
        c.left + c.right >= 1 - 1e-9 || c.top + c.bottom >= 1 - 1e-9;
      const maskHidden = spec.bMask != null &&
        (spec.bMask.invert ? spec.bMask.scale >= 1 - 1e-9 : spec.bMask.scale <= 1e-9);
      const hidden =
        spec.b.opacity === 0 ||
        Math.abs(spec.b.translateX) >= 1 ||
        Math.abs(spec.b.translateY) >= 1 ||
        (spec.bClip != null && clipEmpty(spec.bClip)) ||
        (spec.bClips != null && spec.bClips.length > 0 && spec.bClips.every(clipEmpty)) ||
        maskHidden ||
        spec.b.rotateY >= 70 ||
        spec.b.scale <= 0.01;
      expect(hidden, `${id}: b visible at progress 0`).toBe(true);
    }
  });

  it('ends fully on the incoming frame for every non-cut preset', () => {
    for (const id of nonCutIds) {
      const spec = evaluateTransition(id, 1);
      expect(spec.b.opacity, `${id}: b@1`).toBe(1);
      // The incoming frame lands undistorted at the end of the window.
      expect(spec.b.translateX, `${id}: b.tx@1`).toBe(0);
      expect(spec.b.translateY, `${id}: b.ty@1`).toBe(0);
      expect(spec.b.scale, `${id}: b.scale@1`).toBe(1);
      expect(spec.b.rotateZ, `${id}: b.rz@1`).toBe(0);
      expect(spec.b.rotateY, `${id}: b.ry@1`).toBe(0);
      // Any clip reveal is fully drained.
      if (spec.bClip) {
        expect(spec.bClip.left, `${id}: clip@1`).toBe(0);
        expect(spec.bClip.top, `${id}: clip@1`).toBe(0);
        expect(spec.bClip.right, `${id}: clip@1`).toBe(0);
        expect(spec.bClip.bottom, `${id}: clip@1`).toBe(0);
      }
      // Multi-window reveals (blinds) end fully open — the strip windows
      // tile the frame: total visible area sums to the whole canvas.
      if (spec.bClips) {
        const coverage = spec.bClips.reduce(
          (acc, c) => acc + Math.max(0, 1 - c.left - c.right) * Math.max(0, 1 - c.top - c.bottom),
          0,
        );
        expect(coverage, `${id}: bClips coverage@1`).toBeCloseTo(1, 10);
      }
      // Shape-mask reveals land fully: an island mask covers the frame at
      // scale 1, an inverted hole has collapsed to 0.
      if (spec.bMask) {
        if (spec.bMask.invert) {
          expect(spec.bMask.scale, `${id}: bMask scale@1`).toBe(0);
        } else {
          expect(spec.bMask.scale, `${id}: bMask scale@1`).toBeGreaterThanOrEqual(1);
        }
      }
    }
  });

  it('handles NaN progress without producing NaN output', () => {
    const spec = evaluateTransition('fade', NaN);
    expect(Number.isNaN(spec.b.opacity)).toBe(false);
  });
});

// ── Per-family grammar ───────────────────────────────────────────────

describe('evaluateTransition — families', () => {
  it('cut holds A until the boundary then snaps to B', () => {
    expect(evaluateTransition('cut', 0.999).b.opacity).toBe(0);
    expect(evaluateTransition('cut', 1).b.opacity).toBe(1);
    expect(evaluateTransition('cut', 0.5).overlays).toHaveLength(0);
  });

  it('unknown ids evaluate as a cut (fail-safe)', () => {
    const spec = evaluateTransition('no-such-preset', 0.5);
    expect(spec.b.opacity).toBe(0);
    expect(spec.overlays).toHaveLength(0);
  });

  it('fade crossfades opacity only', () => {
    const spec = evaluateTransition('fade', 0.5);
    expect(spec.b.opacity).toBeCloseTo(0.5, 5);
    expect(spec.b.translateX).toBe(0);
    expect(spec.bClip).toBeUndefined();
    expect(spec.overlays).toHaveLength(0);
  });

  it('dissolve quantizes the crossfade into granular steps', () => {
    const cells = TRANSITION_ENGINE.dissolve.cells!;
    const spec = evaluateTransition('dissolve', 0.5);
    // Stepped output — lands on a 1/cells boundary.
    expect((spec.b.opacity * cells) % 1).toBeCloseTo(0, 5);
    expect(spec.b.opacity).toBeCloseTo(0.5, 1);
  });

  it('slide moves the pair together in the preset direction', () => {
    const left = evaluateTransition('slide', 0.5);
    expect(left.a.translateX).toBeCloseTo(-0.5, 2);
    expect(left.b.translateX).toBeCloseTo(0.5, 2);
    const right = evaluateTransition('slide-right', 0.5);
    expect(right.a.translateX).toBeGreaterThan(0);
    expect(right.b.translateX).toBeLessThan(0);
    const up = evaluateTransition('slide-up', 0.5);
    expect(up.a.translateY).toBeLessThan(0);
    expect(up.b.translateY).toBeGreaterThan(0);
  });

  it('wipe reveals B via a directional clip inset, both frames stationary', () => {
    const spec = evaluateTransition('wipe', 0.5);
    expect(spec.bClip).toBeDefined();
    expect(spec.bClip!.left).toBeGreaterThan(0);
    expect(spec.bClip!.left).toBeLessThan(1);
    expect(spec.b.translateX).toBe(0);
    expect(spec.a.translateX).toBe(0);
    const right = evaluateTransition('wipe-right', 0.5);
    expect(right.bClip!.right).toBeGreaterThan(0);
  });

  it('light-wipe and scanner carry a colored edge band riding the reveal', () => {
    const lw = evaluateTransition('light-wipe', 0.5);
    expect(lw.overlays.length).toBeGreaterThan(0);
    expect(lw.overlays[0].axis).toBe('x');
    expect(lw.overlays[0].color).toBe(TRANSITION_ENGINE['light-wipe'].bandColor);
    const sc = evaluateTransition('scanner', 0.5);
    expect(sc.overlays[0].color).toBe(TRANSITION_ENGINE.scanner.bandColor);
  });

  it('zoom dives through scale with the incoming frame approaching', () => {
    const spec = evaluateTransition('zoom', 0.5);
    expect(spec.a.scale).toBeGreaterThan(1);
    expect(spec.b.scale).toBeLessThan(TRANSITION_ENGINE.zoom.zoomAmount!);
    expect(spec.b.opacity).toBeGreaterThan(0);
  });

  it('cube turns both frames on the Y axis around the midpoint', () => {
    const spec = evaluateTransition('cube', 0.5);
    expect(spec.a.rotateY).toBeLessThan(0);
    expect(spec.b.rotateY).toBeGreaterThan(0);
  });

  it('spin rotates A out and B in around Z', () => {
    const spec = evaluateTransition('spin', 0.5);
    expect(spec.a.rotateZ).toBeGreaterThan(0);
    expect(spec.b.rotateZ).toBeLessThan(0);
    expect(spec.a.opacity).toBeCloseTo(0.5, 2);
    expect(spec.b.opacity).toBeCloseTo(0.5, 2);
  });

  it('flash peaks a white overlay at the midpoint and snaps at 0.5', () => {
    const mid = evaluateTransition('flash', 0.5);
    expect(mid.overlays[0].color).toBe('#FFFFFF');
    expect(mid.overlays[0].opacity).toBeCloseTo(1, 5);
    expect(mid.b.opacity).toBe(1); // boundary snaps under the white peak
    expect(evaluateTransition('flash', 0.2).b.opacity).toBe(0);
    expect(evaluateTransition('flash', 0).overlays[0].opacity).toBe(0);
    expect(evaluateTransition('flash', 1).overlays[0].opacity).toBe(0);
  });

  it('exposure confines the blend to the middle band with a white swell', () => {
    expect(evaluateTransition('exposure', 0.15).b.opacity).toBe(0);
    expect(evaluateTransition('exposure', 0.85).b.opacity).toBe(1);
    const mid = evaluateTransition('exposure', 0.5);
    expect(mid.overlays[0].opacity).toBeGreaterThan(0);
  });

  it('blur carries a blur hint on both sides over the crossfade', () => {
    const early = evaluateTransition('blur', 0.1);
    expect(early.b.blur).toBeGreaterThan(0);
    const late = evaluateTransition('blur', 0.9);
    expect(late.a.blur).toBeGreaterThan(0);
    expect(late.b.opacity).toBeGreaterThan(0.9);
  });

  it('glitch is deterministic — identical progress yields identical jitter', () => {
    const a = evaluateTransition('glitch', 0.42);
    const b = evaluateTransition('glitch', 0.42);
    expect(a).toEqual(b);
  });

  it('checkerboard steps the reveal on the cell grid', () => {
    const cells = TRANSITION_ENGINE.checkerboard.cells!;
    const spec = evaluateTransition('checkerboard', 0.5);
    expect((spec.b.opacity * cells) % 1).toBeCloseTo(0, 5);
  });

  // ── IG multiclip grammar ──────────────────────────────────────────

  it('blinds emits one strip window per cell, all equally revealed', () => {
    const h = evaluateTransition('blinds-horizontal', 0.5);
    const cells = TRANSITION_ENGINE['blinds-horizontal'].cells!;
    expect(h.bClips).toHaveLength(cells);
    for (const c of h.bClips!) {
      // Every column is equally open — the venetian grammar.
      expect(1 - c.left - c.right).toBeCloseTo(1 / (2 * cells), 5);
      expect(c.top).toBe(0);
      expect(c.bottom).toBe(0);
    }
    const v = evaluateTransition('blinds-vertical', 0.5);
    expect(v.bClips).toHaveLength(TRANSITION_ENGINE['blinds-vertical'].cells!);
    expect(v.bClips![0].left).toBe(0);
    expect(v.bClips![0].right).toBe(0);
    // 'down' sweeps from each strip's top edge — first strip opens at top.
    expect(v.bClips![0].top).toBe(0);
  });

  it('blinds coverage grows monotonically with progress', () => {
    const coverage = (p: number) =>
      evaluateTransition('blinds-horizontal', p).bClips!.reduce(
        (acc, c) => acc + (1 - c.left - c.right),
        0,
      );
    expect(coverage(0)).toBeCloseTo(0, 5);
    expect(coverage(0.25)).toBeLessThan(coverage(0.75));
    expect(coverage(1)).toBeCloseTo(1, 5);
  });

  it('jump-cut snaps the incoming frame over untouched A in steps', () => {
    const early = evaluateTransition('jump-cut', 0.05);
    const mid = evaluateTransition('jump-cut', 0.5);
    const late = evaluateTransition('jump-cut', 0.95);
    // A is never touched — the pop lives entirely on B.
    expect(mid.a).toEqual({ opacity: 1, translateX: 0, translateY: 0, scale: 1, rotateZ: 0, rotateY: 0, blur: 0 });
    // Quantized: same step → identical spec; the next step differs.
    expect(evaluateTransition('jump-cut', 0.51)).toEqual(mid);
    expect(evaluateTransition('jump-cut', 0.66)).not.toEqual(mid);
    // The signature: undersized, swinging, lifted — then a full-size snap.
    expect(early.b.scale).toBeLessThan(0.8);
    expect(late.b.scale).toBe(1);
    expect(early.b.translateY).toBeLessThan(0);
    expect(early.b.translateX).toBeGreaterThan(0);
  });

  it('unfold opens B flat from an edge-on rotateY pose', () => {
    const start = evaluateTransition('unfold', 0.1);
    const end = evaluateTransition('unfold', 0.9);
    expect(start.b.rotateY).toBeGreaterThan(40);
    expect(end.b.rotateY).toBeLessThan(15);
    // A is untouched — the fold is a one-sided open like cube's sibling.
    expect(end.a.rotateY).toBe(0);
    expect(start.b.opacity).toBe(1);
  });

  it('scroll travels the pair as one strip, B exactly one frame behind', () => {
    const spec = evaluateTransition('scroll', 0.5);
    // Paired travel: B trails A by exactly one frame height.
    expect(spec.a.translateY).toBeCloseTo(spec.b.translateY - 1, 5);
    expect(spec.b.translateY).toBeGreaterThan(0); // still rising into frame
    const late = evaluateTransition('scroll', 0.95);
    expect(late.b.translateY).toBeLessThan(0.1);
    expect(late.b.translateY).toBeGreaterThanOrEqual(0);
  });

  it('fall drops B from above with a rotation swing', () => {
    const start = evaluateTransition('fall', 0);
    expect(start.b.opacity).toBe(0);
    const mid = evaluateTransition('fall', 0.4);
    expect(mid.b.rotateZ).not.toBe(0);
    // The bounce overshoots past rest on the extracted keyframes.
    const near = evaluateTransition('fall', 0.3);
    expect(near.b.translateY).toBeLessThan(0);
    const end = evaluateTransition('fall', 1);
    expect(end.b.translateY).toBe(0);
    expect(end.b.rotateZ).toBe(0);
  });

  it('rock swings B in on the pendulum track with position overshoot', () => {
    const spec = evaluateTransition('rock', 0.5);
    expect(spec.b.rotateZ).not.toBe(0);
    // Overshoot: mid-window the position crosses past center.
    const overshoot = evaluateTransition('rock', 0.45);
    expect(overshoot.b.translateX).toBeLessThan(0.2);
    expect(evaluateTransition('rock', 1).b.translateX).toBe(0);
  });

  it('center-wipe reveals symmetric insets from the vertical center line', () => {
    const spec = evaluateTransition('center-wipe', 0.5);
    expect(spec.bClip).toBeDefined();
    expect(spec.bClip!.left).toBeCloseTo(spec.bClip!.right, 10);
    expect(spec.bClip!.left).toBeGreaterThan(0);
    expect(spec.bClip!.top).toBe(0);
    expect(spec.bClip!.bottom).toBe(0);
    expect(spec.b.translateX).toBe(0); // pure reveal, frames stay put
  });

  it('shape-wipe grows a centered rect mask on all four edges', () => {
    const spec = evaluateTransition('shape-wipe', 0.5);
    expect(spec.bClip!.left).toBeCloseTo(spec.bClip!.right, 10);
    expect(spec.bClip!.top).toBeCloseTo(spec.bClip!.bottom, 10);
    expect(spec.bClip!.left).toBeGreaterThan(0);
  });

  it('diagonal-wipe clips inside a rotated clip space', () => {
    const spec = evaluateTransition('diagonal-wipe', 0.5);
    expect(spec.bClip!.angle).toBe(45);
    expect(spec.bClip!.right).toBeGreaterThan(0);
    expect(spec.bClip!.right).toBeLessThan(1);
    const end = evaluateTransition('diagonal-wipe', 1);
    expect(end.bClip!.right).toBe(0);
  });

  it('preview-only presets evaluate fully even without an xfade name', () => {
    for (const id of ['jump-cut', 'fall', 'rock']) {
      expect(TRANSITION_ENGINE[id].xfade).toBeNull();
      const spec = evaluateTransition(id, 0.5);
      expect(spec.b.opacity).toBeGreaterThan(0);
    }
  });

  // ── Shape-mask wipes (oval/circle/heart/blob) ─────────────────────

  it('maskwipe emits a semantic mask that grows (out) or shrinks (in)', () => {
    const out = evaluateTransition('wipe-circle-out', 0.5);
    expect(out.bMask).toBeDefined();
    expect(out.bMask!.shape).toBe('circle');
    expect(out.bMask!.invert).toBeUndefined();
    expect(out.bMask!.scale).toBeCloseTo(0.5, 1);
    const inv = evaluateTransition('wipe-oval-in', 0.5);
    expect(inv.bMask!.invert).toBe(true);
    expect(inv.bMask!.scale).toBeCloseTo(0.5, 1);
    // The map is verified against ffmpeg: IG "in" (shrinking hole) is
    // circleclose; IG "out" (growing island) is circleopen.
    expect(TRANSITION_ENGINE['wipe-circle-in'].xfade).toBe('circleclose');
    expect(TRANSITION_ENGINE['wipe-oval-out'].xfade).toBe('circleopen');
    expect(TRANSITION_ENGINE['heart-wipe'].xfade).toBe('circleopen');
    // Frames stay put — the mask does all the work.
    expect(out.a.translateX).toBe(0);
    expect(out.b.translateX).toBe(0);
  });

  it('rasterizeTransitionMask tiles the frame at scale 1 and empties at 0', () => {
    const cover = rasterizeTransitionMask({ shape: 'ellipse', scale: 1 }, 24, 9 / 16);
    const coverage = cover.reduce(
      (acc, c) => acc + Math.max(0, 1 - c.left - c.right) * Math.max(0, 1 - c.top - c.bottom),
      0,
    );
    expect(coverage).toBeCloseTo(1, 5);
    const empty = rasterizeTransitionMask({ shape: 'circle', scale: 0 }, 24, 9 / 16);
    const emptyCoverage = empty.reduce(
      (acc, c) => acc + Math.max(0, 1 - c.left - c.right) * Math.max(0, 1 - c.top - c.bottom),
      0,
    );
    expect(emptyCoverage).toBe(0);
  });

  it('rasterizeTransitionMask invert leaves a shrinking hole, then covers', () => {
    // A half-scale inverted circle: columns through the center keep a
    // hidden interval (the hole), outer columns are fully revealed.
    const windows = rasterizeTransitionMask(
      { shape: 'circle', scale: 0.5, invert: true }, 24, 1,
    );
    const coverage = windows.reduce(
      (acc, c) => acc + Math.max(0, 1 - c.left - c.right) * Math.max(0, 1 - c.top - c.bottom),
      0,
    );
    expect(coverage).toBeGreaterThan(0.5); // ring area > hole area
    expect(coverage).toBeLessThan(1);
    // Inverted columns emit paired top/bottom windows around the hole.
    expect(windows.length).toBeGreaterThan(24);
    const heart = rasterizeTransitionMask({ shape: 'heart', scale: 1 }, 24, 9 / 16);
    const heartCoverage = heart.reduce(
      (acc, c) => acc + Math.max(0, 1 - c.left - c.right) * Math.max(0, 1 - c.top - c.bottom),
      0,
    );
    expect(heartCoverage).toBeCloseTo(1, 5);
  });

  // ── Displacement + flow grammar ───────────────────────────────────

  it('slide-bounce overshoots rest before settling', () => {
    expect(TRANSITION_ENGINE['slide-bounce'].bounce).toBe(true);
    const late = evaluateTransition('slide-bounce', 0.9);
    // easeOutBack passes 1 near the end — the bounce overshoot.
    expect(late.b.translateY).toBeGreaterThan(0);
    expect(evaluateTransition('slide-bounce', 1).b.translateY).toBe(0);
    expect(TRANSITION_ENGINE['slide-bounce'].xfade).toBe('slidedown');
  });

  it('datamosh emits smeared row strips on staggered thresholds', () => {
    const spec = evaluateTransition('datamosh', 0.55);
    expect(spec.bClips).toBeDefined();
    expect(spec.bClips!.length).toBeGreaterThanOrEqual(8);
    // Mid-window some rows carry displacement offsets; all are bounded.
    const offsets = spec.bClips!.map((c) => Math.abs(c.offsetX ?? 0));
    expect(Math.max(...offsets)).toBeGreaterThan(0);
    expect(Math.max(...offsets)).toBeLessThan(0.5);
    // Deterministic — same progress, same smear.
    expect(evaluateTransition('datamosh', 0.55)).toEqual(spec);
    expect(TRANSITION_ENGINE.datamosh.xfade).toBe('hlslice');
  });

  it('morph-flow advects columns from alternating vertical offsets', () => {
    const spec = evaluateTransition('morph-flow', 0.4);
    expect(spec.bClips).toBeDefined();
    const ys = spec.bClips!.map((c) => c.offsetY ?? 0);
    expect(Math.max(...ys)).toBeGreaterThan(0);
    expect(Math.min(...ys)).toBeLessThan(0);
    // Columns drain to register — offsets vanish at the end.
    const end = evaluateTransition('morph-flow', 1);
    expect(end.bClips!.every((c) => (c.offsetY ?? 0) === 0)).toBe(true);
  });

  it('frames flips film bands in hash order with rolling content', () => {
    const early = evaluateTransition('frames', 0.1);
    const mid = evaluateTransition('frames', 0.55);
    const tiles = TRANSITION_ENGINE.frames.cells!;
    expect(mid.bClips).toHaveLength(tiles);
    const countOn = (clips: NonNullable<typeof mid.bClips>) =>
      clips.filter((c) => c.top + c.bottom < 1 - 1e-9).length;
    expect(countOn(early.bClips!)).toBeLessThan(countOn(mid.bClips!));
    // Frame borders swell mid-window.
    expect(mid.bClips!.some((c) => c.frame != null)).toBe(true);
    expect(evaluateTransition('frames', 1).bClips!.every((c) => c.frame == null)).toBe(true);
  });

  // ── Particles, rings, hinge ───────────────────────────────────────

  it('fireflies dips through black and emits a lifting swarm', () => {
    const dark = evaluateTransition('fireflies', 0.3);
    // Inside the dip the veil overlay is heavy and B is still cut out.
    expect(dark.overlays[0].color).toBe('#000000');
    expect(dark.overlays[0].opacity).toBeGreaterThan(0.5);
    expect(dark.b.opacity).toBe(0);
    const lit = evaluateTransition('fireflies', 0.5);
    expect(lit.b.opacity).toBe(1); // hard swap inside the black frame
    expect(lit.particles!.length).toBeGreaterThan(0);
    // The composite IS dip-to-black — the honest xfade grammar.
    expect(TRANSITION_ENGINE.fireflies.xfade).toBe('fadeblack');
    expect(evaluateTransition('fireflies', 0).particles).toHaveLength(0);
  });

  it('ripple keeps the confined dissolve and carries wavefront rings', () => {
    // The reference eases progress (easeOutCubic) then blends inside
    // [0.333,0.666] of the eased value.
    expect(evaluateTransition('ripple', 0.05).b.opacity).toBe(0);
    expect(evaluateTransition('ripple', 0.9).b.opacity).toBe(1);
    const mid = evaluateTransition('ripple', 0.5);
    expect(mid.overlays.some((o) => o.ringRadius != null)).toBe(true);
    // The distort envelope peaks mid-window (scale breathe is gated).
    expect(mid.a.scale).not.toBe(1);
    expect(evaluateTransition('ripple', 0).a.scale).toBe(1);
  });

  it('rotate-warp swings both frames around the bottom hinge', () => {
    const mid = evaluateTransition('rotate-warp', 0.25);
    expect(mid.a.rotateZ).toBeLessThan(-20);
    expect(mid.b.rotateZ).toBeGreaterThan(20);
    expect(mid.a.blur).toBeGreaterThan(0);
    // Lands clean: B rests, A has swung fully off.
    const end = evaluateTransition('rotate-warp', 1);
    expect(end.b.rotateZ).toBe(0);
    expect(end.b.translateX).toBe(0);
  });

  // ── Mask reveals, dithered spray, clones + shake ──────────────────

  it('spray-reveal sweeps a jittered top-down frontier over blurring A', () => {
    const mid = evaluateTransition('spray-reveal', 0.5);
    expect(mid.bClips).toBeDefined();
    expect(mid.a.blur).toBeGreaterThan(0);
    // Frontier is mid-frame: top rows revealed, bottom rows still empty.
    const first = mid.bClips![0];
    const last = mid.bClips![mid.bClips!.length - 1];
    expect(1 - first.top - first.bottom).toBeGreaterThan(0);
    expect(1 - last.top - last.bottom).toBe(0);
    expect(TRANSITION_ENGINE['spray-reveal'].xfade).toBe('wipedown');
  });

  it('brush and doodles sweep a rotated clip front', () => {
    const b = evaluateTransition('brush-reveal', 0.5);
    expect(b.bClip).toBeDefined();
    expect(b.bClip!.angle).toBe(60);
    expect(b.overlays).toHaveLength(0); // plain brush has no glow band
    const d = evaluateTransition('doodles', 0.5);
    expect(d.overlays.length).toBeGreaterThan(0); // magenta glow trail
    expect(d.overlays[0].color).toBe(TRANSITION_ENGINE.doodles.bandColor);
  });

  it('clone-slide sweeps phased crossings with a trailing ghost', () => {
    const spec = evaluateTransition('clone-slide-h', 0.4);
    expect(spec.bGhost).toBeDefined();
    // Mid-window the incoming frame is mid-crossing.
    expect(Math.abs(spec.b.translateX)).toBeLessThanOrEqual(1);
    const late = evaluateTransition('clone-slide-h', 0.95);
    expect(late.b.translateX).toBeGreaterThanOrEqual(0);
    expect(late.b.translateX).toBeLessThan(0.2); // settling from the right
    const v = evaluateTransition('clone-slide-v', 0.4);
    expect(v.b.translateY).toBeDefined();
    expect(v.bGhost).toBeDefined();
  });

  it('emphasis pops B with a scale overshoot and decaying shake', () => {
    const pop = evaluateTransition('emphasis', 0.33);
    expect(pop.b.scale).toBeGreaterThan(1.1); // overshoot peak band
    const shake = evaluateTransition('emphasis', 0.35);
    expect(Math.abs(shake.b.rotateZ)).toBeGreaterThan(0.1);
    expect(shake.bGhost).toBeDefined();
    const end = evaluateTransition('emphasis', 1);
    expect(end.b.scale).toBe(1);
    expect(end.b.rotateZ).toBe(0);
  });

  it('scanner-vertical travels downward with a vertical band', () => {
    const spec = evaluateTransition('scanner-vertical', 0.5);
    expect(spec.bClip).toBeDefined();
    expect(spec.bClip!.bottom).toBeGreaterThan(0); // down-travel reveal
    expect(spec.overlays[0].axis).toBe('y');
    expect(TRANSITION_ENGINE['scanner-vertical'].xfade).toBe('vdwind');
  });
});
