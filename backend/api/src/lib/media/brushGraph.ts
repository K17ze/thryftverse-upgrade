/**
 * brushGraph — the canonical brush render-graph parameters for every
 * stroked brush (pen, marker, highlighter, neon, glow, chalk, eraser)
 * plus the animated-doodle family (wiggle, electricity, glitter, water,
 * pixelate).
 *
 * Brushes are post-process graphs, not single strokes:
 *   - halo brushes (neon, glow): the stroke drawn at a dilated width
 *     through a gaussian blur (the halo) then the white-mixed core on top;
 *   - roughened brushes (marker, highlighter, chalk): turbulence
 *     displacement (edge wobble) → thresholded turbulence "tooth" (paper
 *     gaps) → erode → small blur.
 *
 * `*Ref` values are pixels at the 1920px reference canvas height and are
 * scaled by k = canvasHeightPx / 1920 so every renderer (preview dp,
 * export px, server px) draws the same proportions. Our own parameter
 * values — technique only.
 *
 * Zero imports by contract: the backend vendors this file verbatim and a
 * mirror test asserts the copies never drift.
 */

// ── Reference height ────────────────────────────────────────────────────

/** Canvas height the *Ref parameters were tuned for. */
export const BRUSH_REFERENCE_HEIGHT = 1920;

// ── Look types ──────────────────────────────────────────────────────────

export interface BrushLook {
  cap: 'round' | 'butt';
  core: {
    /** Stroke-width multiplier vs the authored stroke width. */
    widthFactor: number;
    alpha: number;
    blend: 'srcOver' | 'multiply' | 'dstOut';
    /** 0..1 — core colour mixed toward white (neon core). */
    whiteMix: number;
  };
  /** Coloured halo under the core (neon, glow). */
  halo?: {
    /** Extra half-width at the reference height (px). */
    dilateRef: number;
    /** Extra half-width per authored-stroke px. */
    dilateStrokeFactor: number;
    /** Gaussian blur sigma at the reference height (px). */
    blurRef: number;
    /** Additional sigma per authored-stroke px. */
    blurStrokeFactor: number;
    alpha: number;
    /** Halo colour mixed toward white (glow's lighter halo). */
    whiteMix: number;
  };
  /** Edge wobble + paper tooth (marker, highlighter, chalk). */
  roughen?: {
    /** Displacement magnitude at the reference height (px). */
    displaceRef: number;
    /** Displacement turbulence base frequency at the reference height. */
    displaceFreqRef: number;
    /** 0..1 — how much tooth (paper grain) eats the stroke. */
    toothAmount: number;
    /** Tooth turbulence base frequency at the reference height. */
    toothFreqRef: number;
    /** Ink-bleed dilate radius at the reference height (px, 0 = none) —
     * applied between displacement and the tooth mask (IG's marker bleed
     * pass). */
    dilateRef?: number;
    /** Erode radius at the reference height (px). */
    erodeRef: number;
    /** Final soften blur sigma at the reference height (px). */
    blurRef: number;
    /** Base noise seed — the caller adds the stroke index. */
    seed: number;
  };
  /**
   * Textured stamps along the stroke (marker, highlighter, chalk): the
   * core is drawn as a row of textured elliptical stamps spaced along the
   * path — the IG brush grammar of a material stamp repeated with rotation
   * jitter and pressure-style size/alpha variation — instead of one plain
   * swept disc. The paper-fiber grain is an anisotropic turbulence mask
   * composited over the merged stamp field, so the texture is continuous
   * yet each stamp samples a different part of it.
   *
   * Every distance is derived from the resolved core width, so stamp count
   * scales with stroke width — never with canvas pixels.
   */
  stamp?: {
    /** Stamp advance (spacing) as a multiple of the core stroke width. */
    spacingFactor: number;
    /** Stamp full length along the stroke as a multiple of core width. */
    lengthFactor: number;
    /** Stamp full thickness across the stroke as a multiple of core width. */
    widthFactor: number;
    /** Per-stamp rotation jitter in degrees (±, seeded per stamp). */
    rotationJitterDeg: number;
    /** Seeded stroke-level template rotation in degrees (±). */
    baseRotationDeg: number;
    /** Seeded start offset as a fraction of the advance (0..1). */
    phaseJitter: number;
    /** Per-stamp size jitter 0..1 (pressure jitter, ±). */
    sizeJitter: number;
    /** Per-stamp alpha jitter 0..1 (pressure jitter, subtractive). */
    alphaJitter: number;
    /** Paper-fiber turbulence frequency along x at the reference height. */
    fiberFreqXRef: number;
    /** Paper-fiber turbulence frequency along y at the reference height. */
    fiberFreqYRef: number;
    /** 0..1 — paper-fiber survival rate; same threshold convention as
     * toothAmount (higher = softer mask, less grain eaten). */
    fiberAmount: number;
    /** Fiber turbulence octaves. */
    fiberOctaves: number;
    /** Seed namespace offset — kept apart from the roughen seeds. */
    seedOffset: number;
  };
  /**
   * Animated-doodle motion — the stroke's layout is a pure function of a
   * `timeSec` clock (the IG `doodle_*` animated stroke effects re-posed in
   * our path grammar: displacement and path-anchored particles instead of
   * a UV shader). See `displaceStrokePolyline` / `layoutDoodleSpecks` /
   * `layoutPixelBlocks` / `doodleFlickerAlpha` below.
   *
   * Still-image renderers (export, server) evaluate the same functions at
   * `timeSec = 0` — the documented "t = 0 frame" contract, the same rule
   * text animations follow.
   */
  animated?: DoodleMotion;
}

/** Animated-doodle displacement/particle family. */
export type DoodleKind = 'wiggle' | 'electricity' | 'water' | 'pixelate' | 'glitter';

export interface DoodleMotion {
  kind: DoodleKind;
  /** Primary displacement amplitude at the reference height (px). */
  amplitudeRef: number;
  /**
   * Primary spatial frequency — wave cycles (or, for electricity, noise
   * cells) per reference-height of arc length along the stroke. Resolves
   * to cycles-per-px so the wave count along a stroke is identical at
   * every render size.
   */
  freqRef: number;
  /** Primary phase/jitter cadence in cycles (frames) per second. */
  speed: number;
  /**
   * Second decorrelated channel — electricity's twin noise field, the
   * wiggle high-frequency shimmer term, water's perpendicular axis.
   */
  amplitude2Ref?: number;
  freq2Ref?: number;
  speed2?: number;
  /** Stop-motion quantization fps (IG doodle_wiggle) — 0 = continuous. */
  stopMotionFps?: number;
  /** Whole-stroke alpha flicker depth 0..1 (electricity). */
  flickerAmount?: number;
  /** Flicker cadence in frames per second. */
  flickerSpeed?: number;
  /** Pixelate block edge as a multiple of the core stroke width. */
  blockFactor?: number;
  /**
   * Glitter speck field (IG doodle_glitter's sparkle field, honestly
   * re-posed): specks are path-anchored particles stamped along the
   * stroke — they exist only where the stroke passed and twinkle per
   * speck — not a screen-space voronoi field clipped by the stroke.
   */
  specks?: {
    /** Speck advance along the stroke as a multiple of core width. */
    spacingFactor: number;
    /** Speck radius as a multiple of core width. */
    sizeFactor: number;
    /** 0..1 — fraction of the twinkle cycle a speck stays lit (IG density). */
    density: number;
    /** Twinkle phase speed in cycles per second. */
    twinkleSpeed: number;
    /** Perpendicular scatter as a multiple of core width (±). */
    spreadFactor: number;
    /** Seed namespace offset — kept apart from the stamp/roughen seeds. */
    seedOffset: number;
  };
  /** Seed namespace — the caller adds the stroke index (IG phaseSeed). */
  seed: number;
}

// ── Brush looks (our own parameter values) ──────────────────────────────

export const BRUSH_LOOKS: Record<string, BrushLook> = {
  pen: {
    cap: 'round',
    core: { widthFactor: 1, alpha: 1, blend: 'srcOver', whiteMix: 0 },
  },
  marker: {
    cap: 'round',
    core: { widthFactor: 1.25, alpha: 0.9, blend: 'srcOver', whiteMix: 0 },
    roughen: {
      displaceRef: 3.8, displaceFreqRef: 0.011,
      toothAmount: 0.83, toothFreqRef: 0.014, dilateRef: 2.43,
      erodeRef: 0.7, blurRef: 0.8, seed: 11,
    },
    // Overlapping flattened stamps + long horizontal paper fibers.
    stamp: {
      spacingFactor: 0.55, lengthFactor: 0.85, widthFactor: 0.95,
      rotationJitterDeg: 9, baseRotationDeg: 7, phaseJitter: 1,
      sizeJitter: 0.22, alphaJitter: 0.14,
      fiberFreqXRef: 0.16, fiberFreqYRef: 0.018,
      fiberAmount: 0.62, fiberOctaves: 2,
      seedOffset: 211,
    },
  },
  highlighter: {
    cap: 'butt',
    core: { widthFactor: 1.8, alpha: 0.3, blend: 'multiply', whiteMix: 0 },
    roughen: {
      displaceRef: 3.8, displaceFreqRef: 0.011,
      toothAmount: 0.83, toothFreqRef: 0.014, dilateRef: 2.43,
      erodeRef: 0.7, blurRef: 0.8, seed: 23,
    },
    // Dense, wide, low-contrast stamps — the soft-edge transparency
    // falloff comes from near-round stamps behind a weak fiber mask.
    stamp: {
      spacingFactor: 0.38, lengthFactor: 1.05, widthFactor: 1.05,
      rotationJitterDeg: 5, baseRotationDeg: 4, phaseJitter: 1,
      sizeJitter: 0.14, alphaJitter: 0.18,
      fiberFreqXRef: 0.05, fiberFreqYRef: 0.011,
      fiberAmount: 0.82, fiberOctaves: 1,
      seedOffset: 223,
    },
  },
  neon: {
    cap: 'round',
    core: { widthFactor: 1, alpha: 1, blend: 'srcOver', whiteMix: 0.85 },
    halo: {
      dilateRef: 10, dilateStrokeFactor: 0.5,
      blurRef: 13, blurStrokeFactor: 0.35,
      alpha: 0.95, whiteMix: 0,
    },
  },
  glow: {
    cap: 'round',
    core: { widthFactor: 1, alpha: 1, blend: 'srcOver', whiteMix: 0 },
    halo: {
      dilateRef: 16.5, dilateStrokeFactor: 0.6,
      blurRef: 10.7, blurStrokeFactor: 0.4,
      alpha: 0.9, whiteMix: 0.35,
    },
  },
  chalk: {
    cap: 'round',
    core: { widthFactor: 1, alpha: 1, blend: 'srcOver', whiteMix: 0 },
    roughen: {
      displaceRef: 0, displaceFreqRef: 0.011,
      toothAmount: 0.9, toothFreqRef: 0.03,
      erodeRef: 0.655, blurRef: 0.4, seed: 37,
    },
    // Crumbly grit: loose stamps with strong rotation/size jitter behind
    // a coarse, near-isotropic grain mask.
    stamp: {
      spacingFactor: 0.8, lengthFactor: 0.7, widthFactor: 0.9,
      rotationJitterDeg: 18, baseRotationDeg: 12, phaseJitter: 1,
      sizeJitter: 0.38, alphaJitter: 0.3,
      fiberFreqXRef: 0.046, fiberFreqYRef: 0.04,
      fiberAmount: 0.55, fiberOctaves: 3,
      seedOffset: 239,
    },
  },
  // ── Animated doodle family — strokes whose layout is a pure function
  // of the shared `timeSec` clock. All are plain cores (plus a neon halo
  // on electricity) whose points/specks/blocks are displaced or emitted
  // per frame by the shared evaluators below.
  wiggle: {
    cap: 'round',
    core: { widthFactor: 1, alpha: 1, blend: 'srcOver', whiteMix: 0 },
    // Perpendicular sine wobble + a faint higher-frequency shimmer term,
    // stop-motion quantized (IG doodle_wiggle's sine+noise channels).
    animated: {
      kind: 'wiggle',
      amplitudeRef: 5.5, freqRef: 7, speed: 1.1,
      amplitude2Ref: 2, freq2Ref: 19, speed2: 1.7,
      stopMotionFps: 10, seed: 401,
    },
  },
  electricity: {
    cap: 'round',
    core: { widthFactor: 0.9, alpha: 1, blend: 'srcOver', whiteMix: 0.55 },
    halo: {
      dilateRef: 8, dilateStrokeFactor: 0.4,
      blurRef: 9, blurStrokeFactor: 0.3,
      alpha: 0.85, whiteMix: 0,
    },
    // High-frequency twin-channel hash jitter at a stop-motion cadence
    // (the bolt) plus whole-stroke alpha flicker (IG doodle_electricity's
    // two animated noise fields).
    animated: {
      kind: 'electricity',
      amplitudeRef: 10, freqRef: 40, speed: 12,
      amplitude2Ref: 7, freq2Ref: 31, speed2: 12,
      stopMotionFps: 12, flickerAmount: 0.4, flickerSpeed: 11,
      seed: 417,
    },
  },
  glitter: {
    cap: 'round',
    core: { widthFactor: 0.85, alpha: 0.5, blend: 'srcOver', whiteMix: 0.25 },
    // A dim base trace plus sparse bright specks twinkling per speck along
    // the stroke (IG doodle_glitter's sparkle field, path-anchored).
    animated: {
      kind: 'glitter',
      amplitudeRef: 0, freqRef: 0, speed: 0,
      stopMotionFps: 10,
      specks: {
        spacingFactor: 0.55, sizeFactor: 0.4, density: 0.45,
        twinkleSpeed: 1.2, spreadFactor: 0.5, seedOffset: 509,
      },
      seed: 433,
    },
  },
  water: {
    cap: 'round',
    core: { widthFactor: 1.1, alpha: 0.85, blend: 'srcOver', whiteMix: 0.15 },
    // Low-frequency decorrelated x/y ripple, continuous (IG doodle_water's
    // two-axis low-frequency UV ripple — caustics/bevel have no path-model
    // analog and are dropped).
    animated: {
      kind: 'water',
      amplitudeRef: 7, freqRef: 3, speed: 0.9,
      amplitude2Ref: 5, freq2Ref: 4.5, speed2: 0.6,
      seed: 449,
    },
  },
  pixelate: {
    cap: 'butt',
    core: { widthFactor: 1.4, alpha: 1, blend: 'srcOver', whiteMix: 0 },
    // The stroke as axis-aligned blocks snapped to a block grid — the
    // path-model analog of IG doodle_pixelate's block-quantized sampling.
    // Time-independent; it lives in the animated family for picker
    // placement and the t = 0 export contract.
    animated: {
      kind: 'pixelate',
      amplitudeRef: 0, freqRef: 0, speed: 0,
      blockFactor: 0.8, seed: 461,
    },
  },
  eraser: {
    cap: 'round',
    core: { widthFactor: 2, alpha: 1, blend: 'dstOut', whiteMix: 0 },
  },
  // Emoji is stamped, not stroked — a trivial entry keeps the table total.
  emoji: {
    cap: 'round',
    core: { widthFactor: 1, alpha: 1, blend: 'srcOver', whiteMix: 0 },
  },
};

// ── Resolved (px) look ──────────────────────────────────────────────────

export interface ResolvedCore {
  /** Stroke width in renderer px. */
  width: number;
  alpha: number;
  blend: 'srcOver' | 'multiply' | 'dstOut';
  whiteMix: number;
}

export interface ResolvedHalo {
  /** Outer halo stroke width in renderer px (includes the dilate growth). */
  width: number;
  /** Gaussian blur sigma in renderer px. */
  blurSigma: number;
  alpha: number;
  whiteMix: number;
}

export interface ResolvedRoughen {
  /** Displacement magnitude in renderer px (0 = no displacement). */
  displacePx: number;
  /** Displacement turbulence base frequency in this renderer's units. */
  displaceFreq: number;
  toothAmount: number;
  toothFreq: number;
  /** Ink-bleed dilate radius in renderer px (0 = no dilate pass). */
  dilatePx: number;
  /** Erode radius in renderer px. */
  erodeRadius: number;
  /** Final blur sigma in renderer px. */
  blurSigma: number;
  seed: number;
}

export interface ResolvedStamp {
  /** Stamp advance (spacing) in renderer px. */
  spacingPx: number;
  /** Stamp half-length along the stroke in px. */
  halfLength: number;
  /** Stamp half-thickness across the stroke in px. */
  halfWidth: number;
  rotationJitterDeg: number;
  baseRotationDeg: number;
  phaseJitter: number;
  sizeJitter: number;
  alphaJitter: number;
  fiberFreqX: number;
  fiberFreqY: number;
  fiberAmount: number;
  fiberOctaves: number;
  seedOffset: number;
}

export interface ResolvedDoodle {
  kind: DoodleKind;
  /** Primary displacement amplitude in renderer px. */
  amplitudePx: number;
  /** Primary spatial frequency in cycles per renderer px of arc length. */
  freqPerPx: number;
  speed: number;
  amplitude2Px: number;
  freq2PerPx: number;
  speed2: number;
  stopMotionFps: number;
  flickerAmount: number;
  flickerSpeed: number;
  /** Pixelate block edge in renderer px (0 = not pixelate). */
  blockPx: number;
  specks?: {
    spacingPx: number;
    radiusPx: number;
    density: number;
    twinkleSpeed: number;
    spreadPx: number;
    seedOffset: number;
  };
  seed: number;
}

export interface ResolvedBrush {
  cap: 'round' | 'butt';
  core: ResolvedCore;
  halo?: ResolvedHalo;
  roughen?: ResolvedRoughen;
  stamp?: ResolvedStamp;
  animated?: ResolvedDoodle;
}

/**
 * Resolve a brush look to concrete px values for one renderer.
 *
 * `strokeWidthPx` is the authored stroke width already scaled into this
 * renderer's units (the existing `drawingWidthScale` logic). `canvasHeightPx`
 * is the drawing layer's rendered height in the same units — dp in the
 * preview, px in export and server — and k = canvasHeightPx / 1920 scales
 * every *Ref value. Frequencies scale by 1/k so noise features keep the
 * same physical size relative to the layer.
 */
export function resolveBrushLook(
  tool: string,
  strokeWidthPx: number,
  canvasHeightPx: number,
): ResolvedBrush {
  const look = BRUSH_LOOKS[tool] ?? BRUSH_LOOKS['pen']!;
  const k = canvasHeightPx > 0 ? canvasHeightPx / BRUSH_REFERENCE_HEIGHT : 1;
  const coreWidth = strokeWidthPx * look.core.widthFactor;
  return {
    cap: look.cap,
    core: {
      width: coreWidth,
      alpha: look.core.alpha,
      blend: look.core.blend,
      whiteMix: look.core.whiteMix,
    },
    halo: look.halo
      ? {
          width: coreWidth + 2 * (look.halo.dilateRef * k
            + look.halo.dilateStrokeFactor * strokeWidthPx),
          blurSigma: look.halo.blurRef * k
            + look.halo.blurStrokeFactor * strokeWidthPx,
          alpha: look.halo.alpha,
          whiteMix: look.halo.whiteMix,
        }
      : undefined,
    roughen: look.roughen
      ? {
          displacePx: look.roughen.displaceRef * k,
          displaceFreq: look.roughen.displaceFreqRef / k,
          toothAmount: look.roughen.toothAmount,
          toothFreq: look.roughen.toothFreqRef / k,
          dilatePx: (look.roughen.dilateRef ?? 0) * k,
          erodeRadius: look.roughen.erodeRef * k,
          blurSigma: look.roughen.blurRef * k,
          seed: look.roughen.seed,
        }
      : undefined,
    stamp: look.stamp
      ? {
          // Spacing tracks the stroke width — a wider brush stamps less
          // often, so the stamp count stays bounded at any canvas size.
          spacingPx: Math.max(1, look.stamp.spacingFactor * coreWidth),
          halfLength: Math.max(0.5, look.stamp.lengthFactor * coreWidth / 2),
          halfWidth: Math.max(0.5, look.stamp.widthFactor * coreWidth / 2),
          rotationJitterDeg: look.stamp.rotationJitterDeg,
          baseRotationDeg: look.stamp.baseRotationDeg,
          phaseJitter: look.stamp.phaseJitter,
          sizeJitter: look.stamp.sizeJitter,
          alphaJitter: look.stamp.alphaJitter,
          fiberFreqX: look.stamp.fiberFreqXRef / k,
          fiberFreqY: look.stamp.fiberFreqYRef / k,
          fiberAmount: look.stamp.fiberAmount,
          fiberOctaves: look.stamp.fiberOctaves,
          seedOffset: look.stamp.seedOffset,
        }
      : undefined,
    animated: look.animated
      ? {
          kind: look.animated.kind,
          amplitudePx: look.animated.amplitudeRef * k,
          // Cycles per renderer px — freqRef counts cycles over a
          // reference-height of arc, so dividing by the renderer's height
          // keeps the wave count along the stroke identical at any size.
          freqPerPx: canvasHeightPx > 0
            ? look.animated.freqRef / canvasHeightPx
            : look.animated.freqRef / BRUSH_REFERENCE_HEIGHT,
          speed: look.animated.speed,
          amplitude2Px: (look.animated.amplitude2Ref ?? 0) * k,
          freq2PerPx: canvasHeightPx > 0
            ? (look.animated.freq2Ref ?? 0) / canvasHeightPx
            : (look.animated.freq2Ref ?? 0) / BRUSH_REFERENCE_HEIGHT,
          speed2: look.animated.speed2 ?? 0,
          stopMotionFps: look.animated.stopMotionFps ?? 0,
          flickerAmount: look.animated.flickerAmount ?? 0,
          flickerSpeed: look.animated.flickerSpeed ?? 0,
          blockPx: (look.animated.blockFactor ?? 0) * coreWidth,
          specks: look.animated.specks
            ? {
                spacingPx: Math.max(1, look.animated.specks.spacingFactor * coreWidth),
                radiusPx: Math.max(0.5, look.animated.specks.sizeFactor * coreWidth),
                density: look.animated.specks.density,
                twinkleSpeed: look.animated.specks.twinkleSpeed,
                spreadPx: look.animated.specks.spreadFactor * coreWidth,
                seedOffset: look.animated.specks.seedOffset,
              }
            : undefined,
          seed: look.animated.seed,
        }
      : undefined,
  };
}

// ── Stamp layout ────────────────────────────────────────────────────────

/** Deterministic hash noise in [0,1) — same generator the emoji layout uses. */
export function stampNoise(seed: number): number {
  'worklet';
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
}

/** Hard cap on stamps per stroke — mirrors the emoji-stamp render limit. */
export const MAX_BRUSH_STAMPS = 4096;

/** Seeded stroke-level template rotation within ±baseRotationDeg. */
export function stampRotationDeg(stamp: ResolvedStamp, seed: number): number {
  return (stampNoise(seed * 991 + stamp.seedOffset + 3) - 0.5) * 2 * stamp.baseRotationDeg;
}

/** Seeded start offset in px — a fraction of one advance. */
export function stampPhasePx(stamp: ResolvedStamp, seed: number): number {
  return stampNoise(seed * 991 + stamp.seedOffset + 11) * stamp.phaseJitter * stamp.spacingPx;
}

export interface BrushStamp {
  x: number;
  y: number;
  /** Total stamp rotation: path tangent + seeded base + per-stamp jitter. */
  rotationDeg: number;
  /** Scale multiplier (pressure jitter). */
  scale: number;
  /** Alpha multiplier 0..1 (pressure jitter). */
  alpha: number;
}

/**
 * Exact-distance stamp layout shared by every renderer: emit a stamp every
 * `spacingPx` along the polyline, starting `phasePx` in. The rotation is
 * the local segment tangent plus the seeded base rotation plus per-stamp
 * jitter; `scale`/`alpha` carry the pressure-style jitter. All variation
 * is seeded by `seed` (the stroke index) + the stamp index, so preview,
 * export and server produce the same stamp field for the same stroke.
 */
export function layoutBrushStamps(
  points: { x: number; y: number }[],
  spacingPx: number,
  phasePx: number,
  baseRotationDeg: number,
  rotationJitterDeg: number,
  sizeJitter: number,
  alphaJitter: number,
  seed = 0,
): BrushStamp[] {
  if (points.length === 0) return [];
  if (!Number.isFinite(spacingPx) || spacingPx <= 0
    || !Number.isFinite(phasePx) || phasePx < 0
    || !Number.isFinite(baseRotationDeg) || !Number.isFinite(rotationJitterDeg)
    || !Number.isFinite(sizeJitter) || !Number.isFinite(alphaJitter)
    || points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    throw new Error('Invalid brush stamp geometry. Your drawing is preserved.');
  }
  const stamps: BrushStamp[] = [];
  const makeStamp = (x: number, y: number, tangentDeg: number, j: number): BrushStamp => ({
    x,
    y,
    rotationDeg: tangentDeg + baseRotationDeg
      + (stampNoise(seed * 991 + j * 37 + 5) - 0.5) * 2 * rotationJitterDeg,
    scale: Math.max(0.1, 1 + (stampNoise(seed * 991 + j * 53 + 7) - 0.5) * 2 * sizeJitter),
    alpha: Math.max(0, Math.min(1, 1 - stampNoise(seed * 991 + j * 71 + 9) * alphaJitter)),
  });
  const firstTangent = (): number => {
    for (let i = 1; i < points.length; i++) {
      const dx = points[i]!.x - points[i - 1]!.x;
      const dy = points[i]!.y - points[i - 1]!.y;
      if (dx !== 0 || dy !== 0) return Math.atan2(dy, dx) * 180 / Math.PI;
    }
    return 0;
  };
  if (points.length === 1) {
    return [makeStamp(points[0]!.x, points[0]!.y, 0, 0)];
  }
  // Walk the polyline; emit at exact distances phase, phase+spacing, ...
  let nextEmit = phasePx;
  let walked = 0;
  let stampIndex = 0;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const dx = curr.x - prev.x;
    const dy = curr.y - prev.y;
    const segLen = Math.sqrt(dx * dx + dy * dy);
    if (segLen === 0) continue;
    const tangentDeg = Math.atan2(dy, dx) * 180 / Math.PI;
    while (walked + segLen >= nextEmit) {
      if (stamps.length >= MAX_BRUSH_STAMPS) {
        throw new Error('This stroke is too large to render. Shorten it or use a wider brush.');
      }
      const t = (nextEmit - walked) / segLen;
      stamps.push(makeStamp(prev.x + dx * t, prev.y + dy * t, tangentDeg, stampIndex));
      stampIndex += 1;
      nextEmit += spacingPx;
    }
    walked += segLen;
  }
  if (stamps.length === 0) {
    // A degenerate or sub-phase stroke still stamps once at its start.
    stamps.push(makeStamp(points[0]!.x, points[0]!.y, firstTangent(), 0));
  }
  return stamps;
}

// ── Colour helper ───────────────────────────────────────────────────────

/**
 * Mix a colour channel toward white by `mix` (0..1).
 * out = c + (255 - c) * mix for 0..255 channels.
 */
export function whiteMixChannel(c: number, mix: number): number {
  const t = mix < 0 ? 0 : mix > 1 ? 1 : mix;
  return c + (255 - c) * t;
}

/**
 * Mix a #rgb / #rrggbb / rgba-capable hex colour toward white. Returns a
 * #rrggbb string; unparseable colours are returned unchanged.
 */
export function whiteMixColor(color: string, mix: number): string {
  if (mix <= 0) return color;
  const hex = color.trim();
  let r = 0, g = 0, b = 0;
  const m6 = /^#([0-9a-fA-F]{6})$/.exec(hex);
  const m3 = /^#([0-9a-fA-F]{3})$/.exec(hex);
  if (m6) {
    r = parseInt(m6[1]!.slice(0, 2), 16);
    g = parseInt(m6[1]!.slice(2, 4), 16);
    b = parseInt(m6[1]!.slice(4, 6), 16);
  } else if (m3) {
    r = parseInt(m3[1]![0]! + m3[1]![0]!, 16);
    g = parseInt(m3[1]![1]! + m3[1]![1]!, 16);
    b = parseInt(m3[1]![2]! + m3[1]![2]!, 16);
  } else {
    return color;
  }
  const h = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
  return `#${h(whiteMixChannel(r, mix))}${h(whiteMixChannel(g, mix))}${h(whiteMixChannel(b, mix))}`;
}

/**
 * 4×5 color matrix mapping a turbulence channel's noise into a tooth alpha:
 * alpha' = clamp(K·(b − t)) — a soft threshold at t = 1 − toothAmount.
 * Rows: R,G,B passthrough are irrelevant (DstIn only reads alpha).
 */
export function toothColorMatrix(toothAmount: number): number[] {
  const t = Math.max(0, Math.min(1, toothAmount));
  const threshold = 1 - t;
  const k = 6;
  return [
    0, 0, 0, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, k, 0, -k * threshold,
  ];
}

// ── Animated doodles ──────────────────────────────────────────────────
//
// Every animated doodle is a pure function of (points, resolved params,
// timeSec, seed). Live, committed, studio and server renderers evaluate
// the same functions — preview canvases pass a ticking clock, still
// renderers pass 0 (the documented "t = 0 frame" contract).

const DOODLE_TAU = Math.PI * 2;

function doodleFract(x: number): number {
  'worklet';
  return x - Math.floor(x);
}

/**
 * Stop-motion quantization (IG doodle_wiggle): snap the clock to 1/fps
 * frames so the animation reads hand-animated. fps <= 0 runs continuous.
 */
export function quantizeDoodleTime(timeSec: number, fps: number): number {
  'worklet';
  if (!Number.isFinite(timeSec)) return 0;
  if (!(fps > 0) || !Number.isFinite(fps)) return Math.max(0, timeSec);
  const interval = 1 / fps;
  // The 1e-9 absorbs f32 representation error at exact frame boundaries.
  return Math.floor(timeSec / interval + 1e-9) * interval;
}

/** Resample spacing for displaced doodles — ~6 samples per wave/noise
 * cell, capped by the displacement scale so sparse input points still
 * carry the wobble. */
function doodleSampleStepPx(anim: ResolvedDoodle): number {
  'worklet';
  const f = Math.max(anim.freqPerPx, anim.freq2PerPx);
  const byFreq = f > 0 ? 1 / (f * 6) : Infinity;
  const byAmp = Math.max(1, anim.amplitudePx + anim.amplitude2Px) * 0.75;
  const step = Math.min(byFreq, byAmp);
  return Number.isFinite(step) && step > 0 ? step : 1;
}

/** Arc-length resampled polyline — emits a sample at least every `step`
 * px plus every original vertex so authored corners survive. */
function resampleStrokePolyline(
  points: { x: number; y: number }[],
  step: number,
): { x: number; y: number; arc: number }[] {
  'worklet';
  const out: { x: number; y: number; arc: number }[] = [];
  if (points.length === 0) return out;
  out.push({ x: points[0]!.x, y: points[0]!.y, arc: 0 });
  let arc = 0;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const dx = curr.x - prev.x;
    const dy = curr.y - prev.y;
    const segLen = Math.sqrt(dx * dx + dy * dy);
    if (segLen === 0) continue;
    const divisions = Math.max(1, Math.ceil(segLen / step));
    for (let j = 1; j <= divisions; j++) {
      const t = j / divisions;
      out.push({ x: prev.x + dx * t, y: prev.y + dy * t, arc: arc + segLen * t });
    }
    arc += segLen;
  }
  return out;
}

/**
 * Displace a stroke polyline for one animation frame — the path-model
 * pose of the IG doodle displacement shaders:
 *
 *   - wiggle:      sine offset along the local stroke normal plus a
 *                  smaller high-frequency shimmer term;
 *   - water:       low-frequency decorrelated x/y ripple;
 *   - electricity: hash-noise jitter quantized to jagged arc-length cells
 *                  at the stop-motion cadence — normal offset plus a
 *                  second tangent channel (the twin noise fields).
 *
 * `seed` is the stroke index so two strokes never move in unison (the IG
 * phaseSeed decorrelation). Deterministic: same inputs → same frame on
 * every renderer. `glitter` and `pixelate` return the input unchanged —
 * glitter emits specks (`layoutDoodleSpecks`), pixelate emits blocks
 * (`layoutPixelBlocks`) instead of a displaced path.
 */
export function displaceStrokePolyline(
  points: { x: number; y: number }[],
  anim: ResolvedDoodle,
  timeSec: number,
  seed = 0,
): { x: number; y: number }[] {
  'worklet';
  if (points.length < 2 || anim.kind === 'glitter' || anim.kind === 'pixelate') return points;
  const qt = quantizeDoodleTime(timeSec, anim.stopMotionFps);
  const phase = stampNoise(seed * 991 + anim.seed) * DOODLE_TAU;
  const samples = resampleStrokePolyline(points, doodleSampleStepPx(anim));
  if (samples.length < 2) return points;
  const out = new Array<{ x: number; y: number }>(samples.length);
  if (anim.kind === 'electricity') {
    // Jagged bolt: hash jitter is constant inside each arc-length cell so
    // the stroke breaks into straight zigzag runs instead of smooth mush.
    const frame = Math.floor(qt * anim.speed);
    const frame2 = Math.floor(qt * anim.speed2);
    for (let i = 0; i < samples.length; i++) {
      const prev = samples[Math.max(0, i - 1)]!;
      const next = samples[Math.min(samples.length - 1, i + 1)]!;
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.sqrt(dx * dx + dy * dy);
      const tx = len > 0 ? dx / len : 0;
      const ty = len > 0 ? dy / len : 0;
      const s = samples[i]!;
      const cell = Math.floor(s.arc * anim.freqPerPx);
      const cell2 = Math.floor(s.arc * anim.freq2PerPx);
      const n1 = stampNoise(seed * 991 + anim.seed + cell * 37 + frame * 101);
      const n2 = stampNoise(seed * 991 + anim.seed + cell2 * 53 + frame2 * 151 + 7);
      const off = (n1 - 0.5) * 2 * anim.amplitudePx;
      const along = (n2 - 0.5) * 2 * anim.amplitude2Px;
      out[i] = {
        x: s.x + (-ty) * off + tx * along,
        y: s.y + tx * off + ty * along,
      };
    }
    return out;
  }
  for (let i = 0; i < samples.length; i++) {
    const prev = samples[Math.max(0, i - 1)]!;
    const next = samples[Math.min(samples.length - 1, i + 1)]!;
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    const nx = len > 0 ? -dy / len : 0;
    const ny = len > 0 ? dx / len : 0;
    const s = samples[i]!;
    if (anim.kind === 'water') {
      // Two decorrelated screen-space axes — a slow ripple, not a wave
      // pinned to the stroke normal.
      const rx = anim.amplitudePx
        * Math.sin(DOODLE_TAU * (s.arc * anim.freqPerPx + anim.speed * qt) + phase);
      const ry = anim.amplitude2Px
        * Math.sin(DOODLE_TAU * (s.arc * anim.freq2PerPx + anim.speed2 * qt) + phase * 1.31);
      out[i] = { x: s.x + rx, y: s.y + ry };
    } else {
      // wiggle — perpendicular wave + decorrelated shimmer.
      const w = anim.amplitudePx
          * Math.sin(DOODLE_TAU * (s.arc * anim.freqPerPx + anim.speed * qt) + phase)
        + anim.amplitude2Px
          * Math.sin(DOODLE_TAU * (s.arc * anim.freq2PerPx + anim.speed2 * qt) + phase * 1.618);
      out[i] = { x: s.x + nx * w, y: s.y + ny * w };
    }
  }
  return out;
}

/**
 * Whole-stroke alpha flicker (electricity) for one frame — a hashed
 * dip per stop-motion frame. 1 = fully lit.
 */
export function doodleFlickerAlpha(anim: ResolvedDoodle, timeSec: number, seed = 0): number {
  'worklet';
  if (anim.flickerAmount <= 0 || anim.flickerSpeed <= 0) return 1;
  const qt = quantizeDoodleTime(timeSec, anim.stopMotionFps);
  const frame = Math.floor(qt * anim.flickerSpeed);
  const n = stampNoise(seed * 991 + anim.seed * 7 + frame * 61 + 3);
  return 1 - anim.flickerAmount * n;
}

export interface DoodleSpeck {
  x: number;
  y: number;
  radiusPx: number;
  /** 0..1 twinkle alpha at the evaluated frame. */
  alpha: number;
}

/**
 * Glitter speck field for one frame — sparse bright specks stamped along
 * the stroke by the shared stamp layout, then scattered perpendicular to
 * the tangent and twinkled per speck: each speck's phase is hashed from
 * (seed, index) and lights while fract(phase + t·speed) sits inside the
 * top `density` slice of its cycle (the IG smoothstep/density gate).
 *
 * These are honest path-anchored particles — specks exist only where the
 * stroke passed — not a screen-space sparkle field clipped by the stroke.
 */
export function layoutDoodleSpecks(
  points: { x: number; y: number }[],
  specks: NonNullable<ResolvedDoodle['specks']>,
  timeSec: number,
  seed = 0,
): DoodleSpeck[] {
  'worklet';
  if (points.length === 0) return [];
  const bases = layoutBrushStamps(points, specks.spacingPx,
    stampNoise(seed * 991 + specks.seedOffset + 11) * specks.spacingPx,
    0, 0, 0, 0, seed);
  return bases.map((base, j) => {
    const normalRad = (base.rotationDeg + 90) * Math.PI / 180;
    const scatter = (stampNoise(seed * 991 + j * 173 + specks.seedOffset + 17) - 0.5)
      * 2 * specks.spreadPx;
    const phase = stampNoise(seed * 991 + j * 131 + specks.seedOffset);
    const v = doodleFract(phase + timeSec * specks.twinkleSpeed);
    const lit = Math.max(0, Math.min(1, (v - (1 - specks.density)) / Math.max(1e-4, specks.density)));
    return {
      x: base.x + Math.cos(normalRad) * scatter,
      y: base.y + Math.sin(normalRad) * scatter,
      radiusPx: specks.radiusPx
        * (0.55 + 0.9 * stampNoise(seed * 991 + j * 167 + specks.seedOffset + 13)),
      alpha: lit * lit * (3 - 2 * lit),
    };
  });
}

export interface PixelBlock {
  /** Block center x in renderer px. */
  x: number;
  /** Block center y in renderer px. */
  y: number;
  /** Block edge in renderer px. */
  size: number;
}

/** Hard cap on emitted pixel blocks — mirrors MAX_BRUSH_STAMPS. */
export const MAX_DOODLE_BLOCKS = 8192;

/**
 * Pixelate — the stroke as axis-aligned blocks: walk the polyline, mark
 * every `blockPx` grid cell the stroke disc (radius `halfWidthPx`)
 * touches, emit one square per cell. The path-model analog of IG
 * doodle_pixelate's block-quantized sampling. Time-independent.
 */
export function layoutPixelBlocks(
  points: { x: number; y: number }[],
  blockPx: number,
  halfWidthPx: number,
): PixelBlock[] {
  'worklet';
  if (points.length === 0) return [];
  if (!Number.isFinite(blockPx) || blockPx <= 0 || !Number.isFinite(halfWidthPx) || halfWidthPx <= 0
    || points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    throw new Error('Invalid brush stamp geometry. Your drawing is preserved.');
  }
  const blocks = new Map<string, PixelBlock>();
  const r = halfWidthPx;
  const step = Math.max(0.5, Math.min(blockPx, r) / 2);
  const mark = (x: number, y: number): void => {
    const cx0 = Math.floor((x - r) / blockPx);
    const cx1 = Math.floor((x + r) / blockPx);
    const cy0 = Math.floor((y - r) / blockPx);
    const cy1 = Math.floor((y + r) / blockPx);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        // Fill a cell when its square intersects the stroke disc — the
        // closest point on the cell rect must sit inside the disc.
        const px = Math.max(cx * blockPx, Math.min(x, cx * blockPx + blockPx));
        const py = Math.max(cy * blockPx, Math.min(y, cy * blockPx + blockPx));
        const ddx = x - px;
        const ddy = y - py;
        if (ddx * ddx + ddy * ddy > r * r) continue;
        const key = `${cx}:${cy}`;
        if (blocks.has(key)) continue;
        if (blocks.size >= MAX_DOODLE_BLOCKS) {
          throw new Error('This stroke is too large to render. Shorten it or use a wider brush.');
        }
        blocks.set(key, { x: (cx + 0.5) * blockPx, y: (cy + 0.5) * blockPx, size: blockPx });
      }
    }
  };
  if (points.length === 1) {
    mark(points[0]!.x, points[0]!.y);
    return [...blocks.values()];
  }
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const dx = curr.x - prev.x;
    const dy = curr.y - prev.y;
    const segLen = Math.sqrt(dx * dx + dy * dy);
    if (segLen === 0) continue;
    const divisions = Math.max(1, Math.ceil(segLen / step));
    for (let j = 0; j <= divisions; j++) {
      const t = j / divisions;
      mark(prev.x + dx * t, prev.y + dy * t);
    }
  }
  return [...blocks.values()];
}
