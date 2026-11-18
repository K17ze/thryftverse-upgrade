/**
 * transitionGraph — the canonical page-transition contract shared by the
 * editor preview compositor and the FFmpeg export mapping.
 *
 * A single table (`TRANSITION_ENGINE`) describes every supported preset:
 * its visual family, its per-preset engine parameters, its default/bounded
 * duration, and the FFmpeg `xfade` transition name used by the backend
 * renderer. `evaluateTransition` is the pure per-frame evaluator: given a
 * preset id and a progress in [0,1] it returns a renderer-agnostic frame
 * spec (per-side transforms, a progressive clip reveal for the incoming
 * frame, and overlay/edge-band layers) that the React Native compositor
 * can realize with plain views.
 *
 * This module is intentionally PURE TypeScript with ZERO imports. The native
 * authoring copy lives at `frontend/modules/thryft-media-export/src/transitionGraph.ts`,
 * beside the other contracts the backend vendors verbatim — `colorPipeline.ts`,
 * `brushGraph.ts` and `chromaKey.ts` — and
 * `backend/api/src/lib/media/transitionGraph.ts` is a byte-identical copy of
 * it, enforced by `creator/__tests__/transitionGraphMirror.test.ts` and by the
 * timing parity test in `packages/domain/creatorTransitionTiming.test.cjs`.
 * It is a contract shared by the editor preview, the export chain and the web
 * timeline model, so no feature owns it. Do not add imports.
 */

// ── Types ────────────────────────────────────────────────────────────

/** Visual grammar families — how the two frames composite over the window. */
export type TransitionFamily =
  | 'cut'
  | 'fade'
  | 'slide'
  | 'wipe'
  | 'zoom'
  | 'cube'
  | 'spin'
  | 'flash'
  | 'exposure'
  | 'blur'
  | 'glitch'
  | 'checkerboard'
  | 'lightwipe'
  | 'scanner'
  | 'blinds'
  | 'jumpcut'
  | 'unfold'
  | 'scroll'
  | 'fall'
  | 'rock'
  | 'centerwipe'
  | 'shapewipe'
  | 'diagonalwipe'
  | 'maskwipe'
  | 'datamosh'
  | 'morphflow'
  | 'frames'
  | 'fireflies'
  | 'ripple'
  | 'hinge'
  | 'spray'
  | 'brush'
  | 'cloneslide'
  | 'emphasis';

/** Direction of travel for directional families (slide/wipe/lightwipe). */
/** Shape vocabulary for the maskwipe family — rasterized into strip
 *  windows by the compositor (`rasterizeTransitionMask`). `ellipse` is the
 *  frame-aspect oval (IG wipe_oval_*), `circle` the aspect-corrected disc
 *  (wipe_circle_*), `heart` the mask-wipe heart, `blob` a noise-wobbled
 *  organic mask (gel fill). */
export type TransitionMaskShape = 'ellipse' | 'circle' | 'heart' | 'blob';

/** Direction of travel for directional families (slide/wipe/lightwipe). */
export type TransitionDirection = 'left' | 'right' | 'up' | 'down';

/**
 * Engine descriptor for one preset. `id` is the document-facing preset key
 * (stored on `page.transitionId`); `xfade` is the FFmpeg filter name, or
 * null for a hard cut (plain concatenation, no xfade stage).
 */
export interface TransitionSpec {
  /** Visual grammar family — selects the evaluator branch. */
  family: TransitionFamily;
  /** FFmpeg `xfade` transition name. null on a `cut` preset means plain
   *  concat; null on a `previewOnly` preset degrades export to a `fade`
   *  crossfade rather than faking the effect. */
  xfade: string | null;
  /** Default window length (ms). */
  durationMs: number;
  /** Authorable duration bounds (ms). */
  minDurationMs: number;
  maxDurationMs: number;
  /** Direction of travel (slide/wipe/lightwipe families). */
  direction?: TransitionDirection;
  /** Feathered edge width as a fraction of the travel axis (wipe). */
  feather?: number;
  /** Peak exposure gain exponent (exposure family). */
  gain?: number;
  /** Reveal grid / quantization granularity (checkerboard, dissolve),
   *  strip count (blinds/frames), or pass count (cloneslide). */
  cells?: number;
  /** Displacement intensity 0..1 (glitch/datamosh families). */
  intensity?: number;
  /** Edge light band color (lightwipe/scanner/brush families). */
  bandColor?: string;
  /** Edge light band width as a fraction of the travel axis. */
  bandWidth?: number;
  /** Scale depth (zoom family). */
  zoomAmount?: number;
  /** Full rotations over the window (spin family); hinge swing extent in
   *  the rotate-warp family (0.5 = the reference's half turn). */
  turns?: number;
  /** Reveal axis for symmetric center reveals (centerwipe family). */
  axis?: 'x' | 'y';
  /** Mask shape for the maskwipe family. */
  shape?: TransitionMaskShape;
  /** maskwipe: reveal B OUTSIDE the shape — the shrinking shape-hole of
   *  the outgoing frame (IG wipe_*_in semantics). */
  invert?: boolean;
  /** slide: easeOutBack overshoot instead of the cubic ease (IG
   *  slide_bounce). */
  bounce?: boolean;
  /** Clip-space rotation in degrees (brush family). */
  angle?: number;
  /** Deterministic scatter seed (datamosh/frames/fireflies/blob). */
  seed?: number;
  /** Preview-only grammar: no honest `xfade` equivalent exists, so the
   *  backend export falls back to a plain `fade` (never a fake). */
  previewOnly?: boolean;
}

/**
 * Renderer-agnostic per-side transform. Translations are fractions of the
 * canvas dimension (-1..1 typical); `blur` is a px hint for view-level
 * blur approximations; `rotateY` drives the pseudo-3D cube turn.
 */
export interface TransitionNodeSpec {
  opacity: number;
  translateX: number;
  translateY: number;
  scale: number;
  /** Z rotation in degrees (spin family). */
  rotateZ: number;
  /** Y rotation in degrees (cube family) — rendered with perspective. */
  rotateY: number;
  /** Blur hint in px (blur family) — approximated by a BlurView. */
  blur: number;
}

/**
 * A screen-space overlay layer on top of both frames: either a full-bleed
 * fill (flash/exposure/checkerboard pulse/glitch tint) or an edge light
 * band tracking the wipe edge (lightwipe/scanner families — `axis`,
 * `position` 0..1 and `width` fraction of the travel axis).
 */
export interface TransitionOverlaySpec {
  color: string;
  opacity: number;
  axis?: 'x' | 'y';
  position?: number;
  width?: number;
  /** Concentric ring overlay (ripple family): ring stroke radius as a
   *  fraction of the canvas' small axis, centered on the frame. */
  ringRadius?: number;
  /** Ring stroke thickness as a fraction of the canvas' small axis. */
  ringThickness?: number;
}

/**
 * Fractional insets (0..1) progressively hiding the incoming frame —
 * the clip reveal for wipe/lightwipe/scanner families.
 */
export interface TransitionClipInsets {
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** Optional rotation (degrees) of the clip coordinate space — diagonal
   *  wipes clip inside a rotated frame; the compositor counter-rotates the
   *  content within it. */
  angle?: number;
  /** Fractional content displacement INSIDE the window — the strip-smear
   *  primitive the datamosh/morph-flow/frames families use for luma- and
   *  flow-driven row/column displacement (the content shifts while the
   *  window stays put). */
  offsetX?: number;
  offsetY?: number;
  /** Per-window film-frame border (frames family) — `width`/`radius` are
   *  fractions of the canvas' small axis. */
  frame?: { color: string; width: number; radius: number };
}

/**
 * A shape-mask reveal on the incoming frame (maskwipe family). The
 * evaluator stays aspect-agnostic: the compositor rasterizes the mask
 * into strip windows against the real canvas aspect via
 * {@link rasterizeTransitionMask}, so `circle` stays a true circle on any
 * canvas.
 */
export interface TransitionMaskSpec {
  shape: TransitionMaskShape;
  /** Mask scale — 0 collapses the shape, 1 covers the whole frame. */
  scale: number;
  /** Reveal B outside the shape (shrinking shape-hole of A) instead of
   *  inside it (IG wipe_*_in semantics). */
  invert?: boolean;
  /** Deterministic seed for noise-wobbled shapes (blob). */
  seed?: number;
}

/** A screen-space particle emitter (fireflies family). */
export interface TransitionParticle {
  /** Normalized center (0..1 of the canvas axes; may stray off-frame). */
  x: number;
  y: number;
  /** Radius as a fraction of the canvas' small axis. */
  radius: number;
  color: string;
  opacity: number;
}

/** The composited frame spec for one progress value. */
export interface TransitionFrameSpec {
  /** Outgoing frame transform (rendered underneath). */
  a: TransitionNodeSpec;
  /** Incoming frame transform (rendered on top, possibly clipped). */
  b: TransitionNodeSpec;
  /** A second incoming-frame render behind B — the trailing clone/ghost
   *  of the clone-slide and emphasis families. */
  bGhost?: TransitionNodeSpec;
  /** Progressive clip reveal on the incoming frame, when the family uses one. */
  bClip?: TransitionClipInsets;
  /** Multi-window clip reveal on the incoming frame (blinds family — the
   *  strip grid; datamosh/morph-flow/frames/spray smear strips). When
   *  present, B renders once per window and `bClip` is unused. */
  bClips?: TransitionClipInsets[];
  /** Shape-mask reveal on the incoming frame (maskwipe family) — the
   *  compositor rasterizes it into strip windows at render time. */
  bMask?: TransitionMaskSpec;
  /** Screen-space overlay layers (fills, edge light bands, rings), in
   *  paint order. */
  overlays: TransitionOverlaySpec[];
  /** Particle emitters drawn over the composite (fireflies family). */
  particles?: TransitionParticle[];
}

// ── Preset table ─────────────────────────────────────────────────────

/**
 * The canonical transition catalog. IDs are stable — documents persist
 * `page.transitionId` — so existing entries are never renamed or removed;
 * new presets only ever extend the table.
 *
 * `xfade` names are the FFmpeg filter vocabulary (fade/dissolve, the four
 * directional wipe and slide families, pixelize/hblur/hlslice/radial/
 * zoomin/squeezeh/smoothleft/hlwind/fadewhite). Preview effects that have
 * no exact xfade equivalent map to the closest exportable grammar —
 * parity notes live beside each entry.
 */
export const TRANSITION_ENGINE: Record<string, TransitionSpec> = {
  // ── Core set (legacy ids — preserved verbatim) ────────────────────
  cut: {
    family: 'cut', xfade: null,
    durationMs: 0, minDurationMs: 0, maxDurationMs: 0,
  },
  fade: {
    family: 'fade', xfade: 'fade',
    durationMs: 300, minDurationMs: 120, maxDurationMs: 1500,
  },
  dissolve: {
    family: 'fade', xfade: 'dissolve',
    durationMs: 400, minDurationMs: 120, maxDurationMs: 1500,
    // Quantized opacity steps approximate ffmpeg's hash-noise dissolve
    // (per-pixel random blend) with a granular crossfade.
    cells: 24,
  },
  slide: {
    family: 'slide', xfade: 'slideleft', direction: 'left',
    durationMs: 350, minDurationMs: 120, maxDurationMs: 1500,
  },
  zoom: {
    family: 'zoom', xfade: 'zoomin', zoomAmount: 1.6,
    durationMs: 300, minDurationMs: 120, maxDurationMs: 1500,
  },
  wipe: {
    family: 'wipe', xfade: 'wipeleft', direction: 'left', feather: 0.02,
    durationMs: 400, minDurationMs: 120, maxDurationMs: 1500,
  },
  flash: {
    family: 'flash', xfade: 'fadewhite',
    durationMs: 200, minDurationMs: 100, maxDurationMs: 1000,
  },
  spin: {
    family: 'spin', xfade: 'radial', turns: 1,
    durationMs: 500, minDurationMs: 150, maxDurationMs: 1500,
  },

  // ── Directional slide variants ────────────────────────────────────
  'slide-right': {
    family: 'slide', xfade: 'slideright', direction: 'right',
    durationMs: 350, minDurationMs: 120, maxDurationMs: 1500,
  },
  'slide-up': {
    family: 'slide', xfade: 'slideup', direction: 'up',
    durationMs: 350, minDurationMs: 120, maxDurationMs: 1500,
  },
  'slide-down': {
    family: 'slide', xfade: 'slidedown', direction: 'down',
    durationMs: 350, minDurationMs: 120, maxDurationMs: 1500,
  },

  // ── Directional wipe variants ─────────────────────────────────────
  'wipe-right': {
    family: 'wipe', xfade: 'wiperight', direction: 'right', feather: 0.02,
    durationMs: 400, minDurationMs: 120, maxDurationMs: 1500,
  },
  'wipe-up': {
    family: 'wipe', xfade: 'wipeup', direction: 'up', feather: 0.02,
    durationMs: 400, minDurationMs: 120, maxDurationMs: 1500,
  },
  'wipe-down': {
    family: 'wipe', xfade: 'wipedown', direction: 'down', feather: 0.02,
    durationMs: 400, minDurationMs: 120, maxDurationMs: 1500,
  },

  // ── Extended grammar (IG reference techniques, reimplemented) ─────
  cube: {
    family: 'cube', xfade: 'squeezeh',
    durationMs: 500, minDurationMs: 150, maxDurationMs: 1500,
  },
  exposure: {
    family: 'exposure', xfade: 'fadewhite', gain: 3.6,
    durationMs: 450, minDurationMs: 150, maxDurationMs: 1500,
  },
  blur: {
    family: 'blur', xfade: 'hblur',
    durationMs: 350, minDurationMs: 120, maxDurationMs: 1500,
  },
  glitch: {
    family: 'glitch', xfade: 'hlslice', intensity: 0.3,
    durationMs: 400, minDurationMs: 120, maxDurationMs: 1500,
  },
  checkerboard: {
    family: 'checkerboard', xfade: 'pixelize', cells: 6,
    durationMs: 500, minDurationMs: 150, maxDurationMs: 1500,
  },
  'light-wipe': {
    family: 'lightwipe', xfade: 'smoothleft', direction: 'left',
    bandColor: '#C243F0', bandWidth: 0.18, feather: 0.02,
    durationMs: 450, minDurationMs: 150, maxDurationMs: 1500,
  },
  scanner: {
    family: 'scanner', xfade: 'hlwind', direction: 'left',
    bandColor: '#FA0072', bandWidth: 0.22,
    durationMs: 500, minDurationMs: 150, maxDurationMs: 1500,
  },

  // ── IG multiclip grammar (techniques reimplemented, not ported) ────
  'jump-cut': {
    // IG signature: B pops over untouched A — stepped 8-step swing, lift,
    // and a scale snap. No honest xfade equivalent → preview-only; export
    // falls back to a plain fade crossfade.
    family: 'jumpcut', xfade: null, previewOnly: true,
    durationMs: 400, minDurationMs: 120, maxDurationMs: 1200,
  },
  'blinds-horizontal': {
    // 6 columns, each revealing right→left (IG direction 0 = left sweep).
    family: 'blinds', xfade: 'hlslice', direction: 'left', cells: 6,
    durationMs: 500, minDurationMs: 120, maxDurationMs: 1500,
  },
  'blinds-vertical': {
    // 10 rows, each revealing top→bottom (IG direction 3 = down).
    family: 'blinds', xfade: 'vdslice', direction: 'down', cells: 10,
    durationMs: 500, minDurationMs: 120, maxDurationMs: 1500,
  },
  unfold: {
    // Paper unfolds from the center — B opens flat from an edge-on rotateY
    // pose. vertopen's center slit is the closest exportable grammar.
    family: 'unfold', xfade: 'vertopen',
    durationMs: 500, minDurationMs: 150, maxDurationMs: 1500,
  },
  scroll: {
    // Both clips travel as one strip — B pushes A up on the extracted
    // multi-segment scroll curve (slideup is the paired-travel grammar).
    family: 'scroll', xfade: 'slideup', direction: 'up',
    durationMs: 500, minDurationMs: 150, maxDurationMs: 1500,
  },
  fall: {
    // B drops in from the top on the extracted AE fall keyframes with a
    // rotation swing — no xfade equivalent → preview-only (fade fallback).
    family: 'fall', xfade: null, previewOnly: true,
    durationMs: 600, minDurationMs: 150, maxDurationMs: 1500,
  },
  rock: {
    // B swings in on the extracted pendulum track — position overshoot
    // plus a rotation arc. No xfade equivalent → preview-only.
    family: 'rock', xfade: null, previewOnly: true, direction: 'left',
    durationMs: 700, minDurationMs: 200, maxDurationMs: 1500,
  },
  'center-wipe': {
    // B reveals from the vertical center line expanding horizontally —
    // vertopen is this exact grammar (verified against ffmpeg xfade).
    family: 'centerwipe', xfade: 'vertopen', axis: 'x', feather: 0.1,
    durationMs: 450, minDurationMs: 120, maxDurationMs: 1500,
  },
  'shape-wipe': {
    // B grows out of a centered rect mask (IG shape_wipe_square) —
    // rectcrop is the same grammar in ffmpeg.
    family: 'shapewipe', xfade: 'rectcrop',
    durationMs: 500, minDurationMs: 150, maxDurationMs: 1500,
  },
  'diagonal-wipe': {
    // B reveals from the top-left corner, front traveling along the TL→BR
    // diagonal — ffmpeg's diagbr (verified: B originates at TL).
    family: 'diagonalwipe', xfade: 'diagbr',
    durationMs: 450, minDurationMs: 120, maxDurationMs: 1500,
  },

  // ── Shape-mask wipes (IG wipe_oval_*/wipe_circle_*/mask_wipe_heart) ──
  // IG's "in" is the shrinking shape-hole of A (B closes around it) —
  // verified against ffmpeg: that is `circleclose`, while `circleopen`
  // grows B's island from the center (IG "out").
  'wipe-oval-in': {
    family: 'maskwipe', xfade: 'circleclose', shape: 'ellipse', invert: true,
    durationMs: 450, minDurationMs: 120, maxDurationMs: 1500,
  },
  'wipe-oval-out': {
    family: 'maskwipe', xfade: 'circleopen', shape: 'ellipse',
    durationMs: 450, minDurationMs: 120, maxDurationMs: 1500,
  },
  'wipe-circle-in': {
    // Aspect-corrected disc (the reference divides by the corner vector
    // in aspect space) — the compositor rasterizes against the real
    // canvas aspect.
    family: 'maskwipe', xfade: 'circleclose', shape: 'circle', invert: true,
    durationMs: 450, minDurationMs: 120, maxDurationMs: 1500,
  },
  'wipe-circle-out': {
    family: 'maskwipe', xfade: 'circleopen', shape: 'circle',
    durationMs: 450, minDurationMs: 120, maxDurationMs: 1500,
  },
  'heart-wipe': {
    // IG multiclip_heart_mask_wipe: B grows out of a heart mask over
    // untouched A (quadratic ease, ~0.1 edge smoothness — our raster is a
    // hard edge). circleopen is the same center-out grammar in ffmpeg.
    family: 'maskwipe', xfade: 'circleopen', shape: 'heart',
    durationMs: 500, minDurationMs: 150, maxDurationMs: 1500,
  },
  'gel-fill': {
    // IG multiclip_gel_fill (video_blob_in): a refracting gel blob fills
    // over A — noise-wobbled organic mask. No xfade near-equivalent →
    // preview-only (fade fallback).
    family: 'maskwipe', xfade: null, previewOnly: true, shape: 'blob',
    durationMs: 500, minDurationMs: 150, maxDurationMs: 1500,
  },

  // ── Slide variant + displacement/flow grammar ─────────────────────
  'slide-bounce': {
    // IG slide_bounce: the paired slide on an easeOutBack curve
    // (bounciness=1) — the incoming frame overshoots before settling.
    // slidedown is the same travel grammar without the overshoot.
    family: 'slide', xfade: 'slidedown', direction: 'down', bounce: true,
    durationMs: 450, minDurationMs: 120, maxDurationMs: 1500,
  },
  datamosh: {
    // IG transition_datamosh: luma-driven displacement — rows of B smear
    // horizontally into place (dirFromLuma offsets + a per-row reveal
    // threshold) while a whole-row line-stretch swells mid-window. Our
    // view-level spec carries per-row strip windows with displacement
    // offsets (the reference samples real luma; we carry a deterministic
    // per-row stand-in — documented, not faked). hlslice's sliding
    // horizontal slices are the closest exportable grammar.
    family: 'datamosh', xfade: 'hlslice', intensity: 0.3, seed: 7,
    durationMs: 500, minDurationMs: 150, maxDurationMs: 1500,
  },
  'morph-flow': {
    // IG transition_morph_flow: an optical-flow warp advects A→B — no
    // view-level flow solve exists, so our honest stand-in advects
    // columns of B from alternating vertical offsets that drain to
    // register (the flow-morph read) inside staggered reveal windows.
    family: 'morphflow', xfade: null, previewOnly: true, seed: 11,
    durationMs: 600, minDurationMs: 150, maxDurationMs: 1500,
  },
  frames: {
    // IG transition_frames: a film-strip wipe — `cells` bands slide
    // through in hash order (the reference's offset/threshold grammar)
    // with a rolling content offset and rounded frame borders that swell
    // mid-window (cornerRadius/feather on a parabola).
    family: 'frames', xfade: null, previewOnly: true, cells: 4, seed: 3,
    durationMs: 600, minDurationMs: 150, maxDurationMs: 1500,
  },
  fireflies: {
    // IG transition_fireflies: clip A's light drains into a particle
    // swarm that lifts off frame while the composite dips through black —
    // deterministic scatter (u_time derives from progress). The dip-to-
    // black composite IS the exportable grammar → xfade fadeblack.
    family: 'fireflies', xfade: 'fadeblack', seed: 3,
    durationMs: 700, minDurationMs: 200, maxDurationMs: 1500,
  },
  ripple: {
    // IG transition_ripple: radial sinusoidal displacement + a confined
    // crossfade — the reference warps pixels; our honest stand-in is the
    // same [0.33,0.66] dissolve plus expanding wavefront rings and a
    // distort-gated scale breathe.
    family: 'ripple', xfade: null, previewOnly: true,
    durationMs: 500, minDurationMs: 150, maxDurationMs: 1500,
  },
  'rotate-warp': {
    // IG transition_rotate_warp: a polar warp swinging both frames about
    // a hinge below the frame (rotation 0.5 turns, easeOutBack, motion
    // blur). Our rigid approximation swings A out and B in around the
    // bottom hinge with a velocity-scaled blur hint.
    family: 'hinge', xfade: null, previewOnly: true, turns: 0.5,
    durationMs: 600, minDurationMs: 150, maxDurationMs: 1500,
  },
  'scanner-vertical': {
    // IG transition_scanner_vertical: the scanner band traveling DOWN the
    // frame (yellow→green gradient, edge brightness boost). vdwind is the
    // vertical wind sweep in ffmpeg (verified: B descends from the top).
    family: 'scanner', xfade: 'vdwind', direction: 'down',
    bandColor: '#0CEE78', bandWidth: 0.22,
    durationMs: 500, minDurationMs: 150, maxDurationMs: 1500,
  },

  // ── Mask-reveal + clone/ghost multiclip grammar ───────────────────
  'spray-reveal': {
    // IG multiclip_spray_reveal: B sprays in top-down through a dithered
    // hash frontier while A blurs out underneath (easeOutQuadratic,
    // revealSmoothness 0.25). Our strips give the ragged frontier;
    // wipedown is the same top-down reveal in ffmpeg.
    family: 'spray', xfade: 'wipedown', seed: 5,
    durationMs: 500, minDurationMs: 150, maxDurationMs: 1500,
  },
  'brush-reveal': {
    // IG multiclip_brush_reveal: a rotated brush-stroke mask paints B in
    // (angle 330°, quantized 4fps steps). The production brush texture is
    // unbound even upstream — our rotated clip front + quantized ease is
    // the honest grammar without the texture.
    family: 'brush', xfade: null, previewOnly: true, angle: 330,
    durationMs: 500, minDurationMs: 150, maxDurationMs: 1500,
  },
  doodles: {
    // IG multiclip_doodles: the brush mask with a magenta glow trail
    // (glowColor 0.9,0,1) and an alpha wipe settling the frame — our
    // glowing angled front carries the signature.
    family: 'brush', xfade: null, previewOnly: true, angle: 330,
    bandColor: '#E600FF', bandWidth: 0.14,
    durationMs: 550, minDurationMs: 150, maxDurationMs: 1500,
  },
  'clone-slide-h': {
    // IG multiclip_clone_slide_horizontal: B sweeps horizontally through
    // `cells` passes — full crossings then an ease-out settle — with a
    // velocity-scaled ghost trail behind it.
    family: 'cloneslide', xfade: null, previewOnly: true,
    direction: 'left', cells: 5,
    durationMs: 700, minDurationMs: 200, maxDurationMs: 1500,
  },
  'clone-slide-v': {
    family: 'cloneslide', xfade: null, previewOnly: true,
    direction: 'up', cells: 5,
    durationMs: 700, minDurationMs: 200, maxDurationMs: 1500,
  },
  emphasis: {
    // IG multiclip_emphasis (video_emphasis): B pops in — scale ramp to
    // a 1.3x overshoot, a decaying 40Hz rotation shake, a velocity-
    // scaled ghost duplicate and motion blur (parameters from the
    // reference).
    family: 'emphasis', xfade: null, previewOnly: true, intensity: 0.45,
    durationMs: 500, minDurationMs: 150, maxDurationMs: 1500,
  },
};

/** Look up a preset's engine descriptor. Unknown ids return null. */
export function resolveTransitionSpec(id: string | undefined | null): TransitionSpec | null {
  if (!id) return null;
  return TRANSITION_ENGINE[id] ?? null;
}

/** The FFmpeg `xfade` name for a preset, or null for cut/unknown ids. */
export function xfadeTransitionName(id: string | undefined | null): string | null {
  return resolveTransitionSpec(id)?.xfade ?? null;
}

/**
 * Resolve the effective transition window length for a preset: the authored
 * `page.transitionDurationMs` override wins, clamped into the preset's
 * bounds; otherwise the preset default. Unknown ids resolve to 0.
 */
export function resolveTransitionDurationMs(
  id: string | undefined | null,
  overrideMs?: number,
): number {
  const spec = resolveTransitionSpec(id);
  if (!spec) return 0;
  if (typeof overrideMs !== 'number' || !Number.isFinite(overrideMs)) {
    return spec.durationMs;
  }
  return Math.max(spec.minDurationMs, Math.min(spec.maxDurationMs, overrideMs));
}

// ── Easing + math helpers ────────────────────────────────────────────

function clamp01(v: number): number {
  if (Number.isNaN(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep01(t: number): number {
  const v = clamp01(t);
  return v * v * (3 - 2 * v);
}

function easeInOutCubic(t: number): number {
  const v = clamp01(t);
  return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2;
}

function easeInOutQuartic(t: number): number {
  const v = clamp01(t);
  return v < 0.5 ? 8 * v * v * v * v : 1 - Math.pow(-2 * v + 2, 4) / 2;
}

function easeInOutQuadratic(t: number): number {
  const v = clamp01(t);
  return v < 0.5 ? 2 * v * v : 4 * v - 2 * v * v - 1;
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

function easeOutQuadratic(t: number): number {
  const v = clamp01(t);
  return v * (2 - v);
}

/** easeOutBack with configurable overshoot (the reference uses s=1 for
 *  slide_bounce and 1.70158·0.85 for rotate_warp's motion blur samples). */
function easeOutBack(t: number, s: number): number {
  const v = clamp01(t);
  if (v === 0 || v === 1) return v; // pin endpoints float-exact
  const u = v - 1;
  return u * u * ((s + 1) * u + s) + 1;
}

/** Linear remap clamped to [0,1] — the reference's `ramp`. */
function ramp(e0: number, e1: number, x: number): number {
  return clamp01((x - e0) / (e1 - e0));
}

// Extracted IG effect keyframes (normalized times + values) — the
// structure and numbers of the reference effects, re-rendered as
// piecewise-smooth tracks via `sampleTrack` below.

/** Scroll — remaining travel of the incoming clip, in frame heights. */
const SCROLL_TIMES = [0, 0.2308, 0.6538, 1];
const SCROLL_REMAINING = [1, 261.49 / 778.09, 125.62 / 778.09, 0];

/** Fall — normalized Y position (−1 = one frame above rest) + rotation (deg). */
const FALL_Y_TIMES = [0, 0.231389, 0.405, 0.578611, 0.752222, 1];
const FALL_Y_VALUES = [-1, 0.080196, 0.025586, 0.086837, 0.074727, 0.092305];
const FALL_ROT_TIMES = [0, 0.222133, 0.555467, 0.611067, 0.777733, 1];
const FALL_ROT_VALUES = [-15, -21, 4, 4, -1, 0];

/** Rock — pendulum travel (frame-width fractions) + rotation arc (deg). */
const ROCK_POS_TIMES = [0, 0.3125, 0.65625, 0.9375];
const ROCK_POS_VALUES = [1041 / 720, -136.7 / 720, 36.7 / 720, 0];
const ROCK_ROT_TIMES = [0, 0.375, 0.71875, 1];
const ROCK_ROT_VALUES = [
  0.5411 * (180 / Math.PI),
  0.8378 * (180 / Math.PI),
  -0.2269 * (180 / Math.PI),
  0,
];

/**
 * Sample a keyframe track: piecewise smoothstep between normalized keyframe
 * times — the view-level stand-in for the AE bezier segments baked into the
 * reference effects (the extracted values are preserved; only the
 * interpolation is approximated).
 */
function sampleTrack(times: readonly number[], values: readonly number[], p: number): number {
  const t = clamp01(p);
  if (t <= times[0]) return values[0];
  for (let i = 1; i < times.length; i++) {
    if (t < times[i]) {
      const f = smoothstep01((t - times[i - 1]) / (times[i] - times[i - 1]));
      return values[i - 1] + (values[i] - values[i - 1]) * f;
    }
  }
  return values[values.length - 1];
}

/** Deterministic pseudo-random in [-1,1] — used by the glitch jitter so a
 *  given progress step always jitters identically (stable in tests + export). */
function hashNoise(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

/** Deterministic pseudo-random in [0,1). */
function hash01(seed: number): number {
  return hashNoise(seed) * 0.5 + 0.5;
}

// ── Mask rasterizer (maskwipe family) ────────────────────────────────

/** Columns the mask rasterizer slices the shape into — strips are the
 *  same `bClips` window machinery the blinds family already renders. */
export const MASK_RASTER_COLUMNS = 56;
/** Vertical SDF scan granularity per column. */
const MASK_SCAN_STEPS = 160;

/**
 * Taubin heart — the implicit curve behind IG's mask_wipe_heart: lobes
 * up, tip down. `x`,`y` are in heart units (the curve spans roughly
 * x∈[-1.3,1.3], y∈[-1.0,1.2]); inside when the value is negative.
 * Screen coords map with y negated so the tip points down.
 */
function heartSdf(x: number, y: number): number {
  const x2 = x * x;
  const v = x2 + y * y - 1;
  return v * v * v - x2 * y * y * y;
}

/**
 * Whether a normalized canvas point (u,v ∈ [−0.5,0.5] per axis) sits
 * inside the mask shape at `scale` ∈ [0,1] — scale 1 is defined per shape
 * as covering the whole frame:
 *   ellipse — the IG oval: a circle in uv space normalized to the corner
 *             distance (frame-aspect ellipse on screen);
 *   circle  — IG's aspect-corrected disc (true circle on screen);
 *   heart   — heart units shrunk so the lobes clear the corners;
 *   blob    — the ellipse boundary perturbed by angular sinusoids (the
 *             organic gel wobble), padded so its max radius still covers.
 */
function maskInside(
  shape: TransitionMaskShape,
  u: number,
  v: number,
  scale: number,
  aspect: number,
  seed: number,
): boolean {
  switch (shape) {
    case 'circle': {
      // Distance in isotropic units: u scaled by aspect; cover radius is
      // the corner distance 0.5·hypot(aspect,1).
      const r = Math.hypot(u * aspect, v) / (0.5 * Math.hypot(aspect, 1));
      return r < scale;
    }
    case 'heart': {
      // Heart units: the curve's reach (~1.45) must clear the frame's
      // aspect-scaled half-extents — 0.95 covers portrait and landscape.
      const h = scale * 0.95;
      if (h <= 0) return false;
      return heartSdf((u * aspect) / h, -v / h) < 0;
    }
    case 'blob': {
      const r = Math.hypot(u, v) / 0.70711;
      const th = Math.atan2(v, u);
      const wobble =
        1 +
        0.16 * Math.sin(3 * th + seed * 1.7) +
        0.1 * Math.sin(5 * th - seed * 2.3);
      // Boundary at scale·wobble in corner-normalized units — wobble ∈
      // [0.74,1.26], so a 1.35 pad keeps the whole frame inside at
      // scale 1 while the edge still wobbles mid-transition.
      return r < scale * 1.35 * wobble;
    }
    case 'ellipse':
    default: {
      const r = Math.hypot(u, v) / 0.70711;
      return r < scale;
    }
  }
}

/**
 * Rasterize a shape-mask reveal into `bClips` strip windows against the
 * real canvas aspect. One column per raster slice:
 *   island (default) — the strip shows only the shape's inside interval;
 *   invert           — two strips per column showing outside the shape
 *                      (the shrinking shape-hole of the IG *_in grammar).
 * The scan keeps every shape on one honest code path — no SDF-specific
 * approximations, just high-resolution boundary sampling.
 */
export function rasterizeTransitionMask(
  mask: TransitionMaskSpec,
  columns: number = MASK_RASTER_COLUMNS,
  aspect: number = 1,
): TransitionClipInsets[] {
  const cols = Math.max(2, Math.round(columns));
  const a = Math.max(0.1, aspect);
  const seed = mask.seed ?? 0;
  const scale = Math.max(0, mask.scale);
  const windows: TransitionClipInsets[] = [];
  for (let i = 0; i < cols; i++) {
    const u = (i + 0.5) / cols - 0.5;
    // Column's inside interval in v ∈ [-0.5, 0.5] (mask shapes are
    // y-contiguous per column — ellipse/circle/blob star-shaped, heart
    // contiguous from the notch to the tip).
    let vLo = 0;
    let vHi = 0;
    let found = false;
    for (let s = 0; s <= MASK_SCAN_STEPS; s++) {
      const v = -0.5 + s / MASK_SCAN_STEPS;
      if (maskInside(mask.shape, u, v, scale, a, seed)) {
        if (!found) {
          vLo = v;
          found = true;
        }
        vHi = v;
      }
    }
    const x0 = i / cols;
    const x1 = (i + 1) / cols;
    if (mask.invert) {
      if (!found) {
        // Column fully outside the shape → fully revealed.
        windows.push({ left: x0, top: 0, right: 1 - x1, bottom: 0 });
      } else {
        windows.push(
          { left: x0, top: 0, right: 1 - x1, bottom: 1 - (0.5 + vLo) },
          { left: x0, top: 0.5 + vHi, right: 1 - x1, bottom: 0 },
        );
      }
    } else if (!found) {
      // Column fully outside an island mask → empty window.
      windows.push({ left: x0, top: 0.5, right: 1 - x1, bottom: 0.5 });
    } else {
      windows.push({
        left: x0,
        top: 0.5 + vLo,
        right: 1 - x1,
        bottom: 1 - (0.5 + vHi),
      });
    }
  }
  return windows;
}

const IDENTITY_NODE: TransitionNodeSpec = {
  opacity: 1, translateX: 0, translateY: 0, scale: 1, rotateZ: 0, rotateY: 0, blur: 0,
};

/** Coerce −0 to +0 so emitted specs carry canonical zeros. */
function nz(v: number): number {
  return v === 0 ? 0 : v;
}

function node(partial: Partial<TransitionNodeSpec>): TransitionNodeSpec {
  const m = { ...IDENTITY_NODE, ...partial };
  return {
    opacity: nz(m.opacity),
    translateX: nz(m.translateX),
    translateY: nz(m.translateY),
    scale: nz(m.scale),
    rotateZ: nz(m.rotateZ),
    rotateY: nz(m.rotateY),
    blur: nz(m.blur),
  };
}

// ── Frame evaluator ──────────────────────────────────────────────────

/**
 * Evaluate a preset at `progress` ∈ [0,1] into a renderer-agnostic frame
 * spec. The same spec drives the editor's view-level compositor — per-side
 * transforms + a progressive clip reveal for the incoming frame + overlay
 * layers — and names the closest `xfade` export grammar on the backend.
 *
 * Techniques reimplemented from the IG transition grammar (parameter values
 * and structure, not shader source): directional feathered wipes, eased
 * paired slide, midpoint exposure gain, quantized checkerboard reveal,
 * luma-driven glitch displacement, colored edge light bands, shape-mask
 * reveals (oval/circle/heart/blob) rasterized into strip windows, luma-
 * and flow-driven strip displacement (datamosh/morph-flow), a film-strip
 * band wipe (frames), a dip-through-black particle swarm (fireflies),
 * ripple rings, a bottom-hinge rotate warp, a dithered spray reveal,
 * rotated brush fronts, phase-crossing clone slides with a ghost trail,
 * and a scale-overshoot shake (emphasis).
 */
export function evaluateTransition(
  id: string | undefined | null,
  progress: number,
): TransitionFrameSpec {
  const spec = resolveTransitionSpec(id);
  const p = clamp01(progress);
  const base: TransitionFrameSpec = {
    a: node({}),
    b: node({ opacity: 0 }),
    overlays: [],
  };
  if (!spec || spec.family === 'cut') {
    // Hard cut: the outgoing frame holds until the boundary snaps over.
    return { ...base, b: node({ opacity: p >= 1 ? 1 : 0 }) };
  }

  switch (spec.family) {
    case 'fade': {
      const steps = spec.cells ?? 0;
      const e = steps > 0
        ? Math.round(smoothstep01(p) * steps) / steps
        : smoothstep01(p);
      return { ...base, b: node({ opacity: e }) };
    }

    case 'slide': {
      // slide_bounce rides the same paired travel on an easeOutBack
      // curve — the incoming frame overshoots rest before settling.
      const e = spec.bounce ? easeOutBack(p, 1) : easeInOutCubic(p);
      // Travel direction: the pair moves together — A exits, B follows in.
      switch (spec.direction) {
        case 'right':
          return {
            ...base,
            a: node({ translateX: e }),
            b: node({ translateX: -(1 - e) }),
          };
        case 'up':
          return {
            ...base,
            a: node({ translateY: -e }),
            b: node({ translateY: 1 - e }),
          };
        case 'down':
          return {
            ...base,
            a: node({ translateY: e }),
            b: node({ translateY: -(1 - e) }),
          };
        case 'left':
        default:
          return {
            ...base,
            a: node({ translateX: -e }),
            b: node({ translateX: 1 - e }),
          };
      }
    }

    case 'wipe':
    case 'lightwipe':
    case 'scanner': {
      const e = easeInOutCubic(p);
      // Travel direction → which edge of B is revealed first. A 'left'
      // wipe travels leftward, revealing B from the right edge (the left
      // inset drains to 0).
      const bClip: TransitionClipInsets = (() => {
        switch (spec.direction) {
          case 'right': return { left: 0, top: 0, right: 1 - e, bottom: 0 };
          case 'up': return { left: 0, top: 1 - e, right: 0, bottom: 0 };
          case 'down': return { left: 0, top: 0, right: 0, bottom: 1 - e };
          case 'left':
          default: return { left: 1 - e, top: 0, right: 0, bottom: 0 };
        }
      })();
      const overlays: TransitionOverlaySpec[] = [];
      if (spec.family !== 'wipe' && spec.bandColor) {
        // Colored light band riding the wipe edge — scanner's neon sweep /
        // light-wipe's glow core. Fades in/out with the edge's screen life.
        const horizontal = spec.direction === 'left' || spec.direction === 'right' || !spec.direction;
        const bandOpacity = spec.family === 'scanner'
          ? 0.9
          : Math.sin(Math.PI * e);
        // The band rides the reveal edge: for left/up travel the edge sits
        // at fraction (1-e) of the axis; for right/down at fraction e.
        const edgePos = spec.direction === 'left' || spec.direction === 'up' ? 1 - e : e;
        overlays.push({
          color: spec.bandColor,
          opacity: bandOpacity,
          axis: horizontal ? 'x' : 'y',
          position: edgePos,
          width: spec.bandWidth ?? 0.18,
        });
      }
      return { ...base, b: node({}), bClip, overlays };
    }

    case 'zoom': {
      const e = smoothstep01(p);
      const zoom = spec.zoomAmount ?? 1.6;
      return {
        ...base,
        a: node({ scale: 1 + 0.25 * e }),
        b: node({ opacity: e, scale: zoom - (zoom - 1) * e }),
      };
    }

    case 'cube': {
      const e = easeInOutQuartic(p);
      // Pseudo-3D cube turn: A rotates away left, B rotates in from right.
      // The compositor renders rotateY with a perspective transform.
      return {
        ...base,
        a: node({ translateX: -0.5 * e, rotateY: -70 * e }),
        b: node({ translateX: 0.5 * (1 - e), rotateY: 70 * (1 - e) }),
      };
    }

    case 'spin': {
      const e = easeInOutCubic(p);
      const turns = spec.turns ?? 1;
      return {
        ...base,
        a: node({ opacity: 1 - e, scale: 1 - 0.5 * e, rotateZ: 180 * turns * e }),
        b: node({ opacity: e, scale: 0.6 + 0.4 * e, rotateZ: -180 * turns * (1 - e) }),
      };
    }

    case 'flash': {
      // Dip-to-white: a full-bleed white overlay peaks at the midpoint
      // while the boundary snaps underneath — xfade 'fadewhite' parity.
      const peak = 1 - Math.abs(2 * p - 1);
      return {
        ...base,
        b: node({ opacity: p >= 0.5 ? 1 : 0 }),
        overlays: [{ color: '#FFFFFF', opacity: clamp01(peak) }],
      };
    }

    case 'exposure': {
      // IG exposure grammar: the blend is confined to [0.3,0.7] while a
      // midpoint exposure gain (≈2^3.6) swells the frame toward white.
      const e = smoothstep01((p - 0.3) / 0.4);
      const gain = Math.pow(2, (1 - Math.abs(0.5 - p) * 2) * (spec.gain ?? 3.6));
      return {
        ...base,
        b: node({ opacity: e }),
        overlays: [{ color: '#FFFFFF', opacity: clamp01((gain - 1) / 12) }],
      };
    }

    case 'blur': {
      const e = smoothstep01(p);
      // View-level approximation of ffmpeg 'hblur': crossfade + a blur
      // intensity hint on both sides (BlurView in the compositor).
      return {
        ...base,
        a: node({ blur: 10 * e }),
        b: node({ opacity: e, blur: 14 * (1 - e) }),
      };
    }

    case 'glitch': {
      // Datamosh-lite: a gated reveal with deterministic luma-driven
      // displacement jitter and a faint chroma tint flicker. Jitter is
      // gated by the reveal envelope so the window opens and lands clean.
      const e = smoothstep01((p - 0.3) / 0.6);
      const intensity = spec.intensity ?? 0.3;
      const step = Math.floor(p * 12);
      return {
        ...base,
        a: node({ translateX: hashNoise(step) * intensity * 0.08 * e }),
        b: node({
          opacity: e,
          translateX: hashNoise(step + 41) * intensity * 0.12 * (1 - e),
          translateY: hashNoise(step + 97) * intensity * 0.04 * (1 - e),
        }),
        overlays: [{ color: '#00E0FF', opacity: 0.12 * Math.abs(hashNoise(step + 13)) * Math.sin(Math.PI * clamp01(e)) }],
      };
    }

    case 'checkerboard': {
      // Cell-reveal approximation: the incoming frame steps in over the
      // grid granularity while a midpoint brightness pulse sells the pop.
      const cells = spec.cells ?? 6;
      const e = easeInOutCubic(p);
      const stepped = Math.round(e * cells) / cells;
      const pulse = 1 - Math.abs(2 * p - 1);
      return {
        ...base,
        b: node({ opacity: stepped }),
        overlays: [{ color: '#FFFFFF', opacity: 0.3 * pulse * pulse }],
      };
    }

    case 'blinds': {
      // Venetian blinds (IG video_blinds_*): the incoming frame is clipped
      // into `cells` strips and every strip reveals the same eased fraction
      // from the edge the sweep enters on — a 'left' travel opens each
      // column from its right edge. All strips move in parallel on the
      // reference's quartic ease; the compositor draws B once per window.
      const e = easeInOutQuartic(p);
      const count = Math.max(1, Math.round(spec.cells ?? 6));
      const horizontal = spec.direction === 'left' || spec.direction === 'right';
      const fromEnd = spec.direction === 'left' || spec.direction === 'up';
      const bClips: TransitionClipInsets[] = [];
      for (let i = 0; i < count; i++) {
        const s0 = i / count;
        const s1 = (i + 1) / count;
        const lead = s0 + (1 - e) / count; // window ending at the strip's end edge
        const tail = s0 + e / count;       // window ending e into the strip
        if (horizontal) {
          bClips.push(fromEnd
            ? { left: lead, top: 0, right: 1 - s1, bottom: 0 }
            : { left: s0, top: 0, right: 1 - tail, bottom: 0 });
        } else {
          bClips.push(fromEnd
            ? { left: 0, top: lead, right: 0, bottom: 1 - s1 }
            : { left: 0, top: s0, right: 0, bottom: 1 - tail });
        }
      }
      return { ...base, b: node({}), bClips };
    }

    case 'jumpcut': {
      // IG Jump Cut: the incoming frame pops over untouched A — progress
      // quantized to 8 steps, a damped sinusoid swings x while a lift drops
      // away, rotation wobbles, and the scale ramps 0.5→0.8 before snapping
      // to 1 on the final step. (Parameter values from the reference.)
      const steps = 8;
      const q = clamp01(Math.floor(p * steps) / steps);
      const swing = (1 - q) * Math.sin(Math.PI * 1.5 * q + Math.PI / 2);
      const wobble = (1 - q) * Math.sin(Math.PI * 1.5 * 3.1 * q) * -1.5;
      const snap = q >= 1 - 1 / steps ? 1 : 0;
      const scale = (0.5 + 0.3 * q) * (1 - snap) + snap;
      return {
        ...base,
        b: node({
          opacity: clamp01(q * 8),
          translateX: swing * 0.4,
          translateY: -0.18 * (1 - q),
          scale,
          rotateZ: wobble,
        }),
      };
    }

    case 'unfold': {
      // Paper-unfold grammar (the reference uses a sprite sheet; ours is a
      // rotateY open — cube's one-sided sibling): B opens flat from an
      // edge-on pose about its vertical center axis over untouched A.
      const e = easeInOutQuartic(p);
      return {
        ...base,
        b: node({ opacity: 1, rotateY: 85 * (1 - e), scale: 0.9 + 0.1 * e }),
      };
    }

    case 'scroll': {
      // IG Scroll: A and B travel as one strip — B sits exactly one frame
      // behind A on the extracted scroll track, with a velocity-scaled blur
      // hint standing in for the reference's ghost pass.
      const r = sampleTrack(SCROLL_TIMES, SCROLL_REMAINING, p);
      const rPrev = sampleTrack(SCROLL_TIMES, SCROLL_REMAINING, Math.max(0, p - 0.008));
      const ghost = Math.min(16, Math.abs(r - rPrev) * 60);
      const dir = spec.direction === 'down' ? -1 : 1;
      return {
        ...base,
        a: node({ translateY: dir * (r - 1), blur: ghost }),
        b: node({ translateY: dir * r, blur: ghost }),
      };
    }

    case 'fall': {
      // IG Fall: B drops in from the top on the extracted AE position and
      // rotation keyframes (bounce overshoot); the blur hint stands in for
      // the reference's directional ghost blur.
      const posY = sampleTrack(FALL_Y_TIMES, FALL_Y_VALUES, p);
      const rotateZ = sampleTrack(FALL_ROT_TIMES, FALL_ROT_VALUES, p);
      const ty = posY - FALL_Y_VALUES[FALL_Y_VALUES.length - 1];
      return {
        ...base,
        b: node({
          opacity: p < 0.001 ? 0 : 1,
          translateY: ty,
          rotateZ,
          blur: Math.min(14, Math.abs(ty) * 10),
        }),
      };
    }

    case 'rock': {
      // IG Rock: B swings in on the extracted pendulum track — position
      // overshoot (frame-width fractions) plus a rotation arc — with a
      // velocity-scaled blur hint for the directional ghost pass.
      const pos = sampleTrack(ROCK_POS_TIMES, ROCK_POS_VALUES, p);
      const posPrev = sampleTrack(ROCK_POS_TIMES, ROCK_POS_VALUES, Math.max(0, p - 0.008));
      const rotateZ = sampleTrack(ROCK_ROT_TIMES, ROCK_ROT_VALUES, p);
      const dir = spec.direction === 'right' ? -1 : 1;
      return {
        ...base,
        b: node({
          opacity: 1,
          translateX: dir * pos,
          rotateZ: dir * rotateZ,
          blur: Math.min(18, Math.abs(pos - posPrev) * 400),
        }),
      };
    }

    case 'centerwipe': {
      // IG Center Wipe: B reveals from a center line expanding along the
      // reveal axis — symmetric insets on the reference's quadratic ease.
      const e = easeInOutQuadratic(p);
      const half = 0.5 * (1 - e);
      const bClip: TransitionClipInsets = spec.axis === 'y'
        ? { left: 0, top: half, right: 0, bottom: half }
        : { left: half, top: 0, right: half, bottom: 0 };
      return { ...base, b: node({}), bClip };
    }

    case 'shapewipe': {
      // IG Shape Wipe (square): B grows out of a centered rect mask —
      // symmetric insets on all four edges, quartic ease.
      const e = easeInOutQuartic(p);
      const half = 0.5 * (1 - e);
      const bClip: TransitionClipInsets = { left: half, top: half, right: half, bottom: half };
      return { ...base, b: node({}), bClip };
    }

    case 'diagonalwipe': {
      // IG Linear Wipe Diagonal: B reveals from the top-left corner, the
      // front traveling along the TL→BR diagonal — a straight edge reveal
      // inside a 45°-rotated clip space (the compositor counter-rotates the
      // content inside it).
      const e = easeInOutQuadratic(p);
      const bClip: TransitionClipInsets = { left: 0, top: 0, right: 1 - e, bottom: 0, angle: 45 };
      return { ...base, b: node({}), bClip };
    }

    case 'maskwipe': {
      // Shape-mask reveal (IG wipe_oval/circle_*, mask_wipe_heart,
      // blob/gel): the evaluator emits a semantic mask spec — the
      // compositor rasterizes it into strip windows against the real
      // canvas aspect. Island masks grow B's shape out of the center;
      // `invert` reveals B outside a shrinking shape-hole of A.
      const e = spec.shape === 'heart'
        ? easeInOutQuadratic(p)
        : spec.shape === 'blob'
          ? easeOutQuadratic(p)
          : easeInOutCubic(p);
      const bMask: TransitionMaskSpec = {
        shape: spec.shape ?? 'ellipse',
        scale: spec.invert ? 1 - e : e,
        invert: spec.invert,
        seed: spec.seed,
      };
      return { ...base, b: node({}), bMask };
    }

    case 'datamosh': {
      // IG Datamosh: per-row luma-driven displacement — the reference
      // rotates a direction vector by real luma (dirFromLuma) and smears
      // whole rows by a mid-window line-stretch parabola; our honest
      // stand-in drives the same structure from a deterministic per-row
      // hash (the spec carries no pixels). Rows reveal on staggered
      // thresholds standing in for the reference's rgb-diff blend gate.
      const e = easeInOutCubic(p);
      const rows = Math.max(8, Math.round(spec.cells ?? 24));
      const intensity = spec.intensity ?? 0.3;
      const seed = spec.seed ?? 0;
      const stretch = 0.2 * 4 * e * (1 - e); // lineStretch parabola
      const offsetScale = (1 - e) * intensity;
      const bClips: TransitionClipInsets[] = [];
      for (let i = 0; i < rows; i++) {
        const y0 = i / rows;
        const rowH = 1 / rows;
        const h1 = hash01(seed * 31 + i * 3.7);
        const h2 = hash01(seed * 31 + i * 9.1 + 17);
        const h3 = hashNoise(seed * 31 + i * 5.3 + 41);
        // Staggered per-row reveal — the rgb-diff threshold gate's
        // view-level stand-in (rows grow downward into place).
        const reveal = smoothstep01((e - (0.25 + 0.55 * h1)) / 0.18);
        const ang = h2 * Math.PI * 2; // dirFromLuma stand-in
        const lineShift = h3 * stretch;
        bClips.push({
          left: 0,
          top: y0,
          right: 0,
          bottom: 1 - (y0 + reveal * rowH),
          offsetX: Math.cos(ang) * offsetScale * 0.4 + lineShift * 0.6,
          offsetY: Math.sin(ang) * offsetScale * 0.15,
        });
      }
      // The reference smears A's own sampling too — a mild whole-frame
      // jitter plus a chroma flicker carries that read at view level.
      const step = Math.floor(p * 12);
      return {
        ...base,
        a: node({ translateX: hashNoise(seed + step) * intensity * 0.32 * e * (1 - e) }),
        b: node({}),
        bClips,
        overlays: [{ color: '#FF2EA6', opacity: 0.09 * Math.abs(hashNoise(step + seed + 13)) * Math.sin(Math.PI * e) }],
      };
    }

    case 'morphflow': {
      // IG Morph Flow: an optical-flow solve advects A back and B forward
      // along the flow field. No view-level flow solve exists, so the
      // honest stand-in advects columns of B from alternating vertical
      // offsets that drain to register — the flow-morph read — each in a
      // staggered reveal window, with a velocity-scaled blur hint for the
      // warp's motion smear.
      const e = easeInOutCubic(p);
      const cols = 18;
      const seed = spec.seed ?? 0;
      const bClips: TransitionClipInsets[] = [];
      let maxDrift = 0;
      for (let i = 0; i < cols; i++) {
        const x0 = i / cols;
        const x1 = (i + 1) / cols;
        const h1 = hash01(seed * 17 + i * 7.9);
        const dir = i % 2 === 0 ? 1 : -1;
        // Staggered arrival: each column drains its offset on its own
        // schedule, biased toward the middle band of the window.
        const t = smoothstep01((e - (0.1 + 0.55 * h1)) / 0.35);
        const drift = dir * (1 - t);
        maxDrift = Math.max(maxDrift, Math.abs(drift));
        // The window unrolls from the side the column arrives on while a
        // residual offset drains to register — an empty window before t>0
        // keeps the frame honest at the boundary.
        bClips.push(dir > 0
          ? {
              left: x0,
              top: 1 - t,
              right: 1 - x1,
              bottom: 0,
              offsetY: -0.35 * (1 - t),
              offsetX: hashNoise(seed * 17 + i * 2.3) * 0.04 * (1 - t),
            }
          : {
              left: x0,
              top: 0,
              right: 1 - x1,
              bottom: 1 - t,
              offsetY: 0.35 * (1 - t),
              offsetX: hashNoise(seed * 17 + i * 2.3) * 0.04 * (1 - t),
            });
      }
      return {
        ...base,
        b: node({ opacity: 1, blur: Math.min(10, maxDrift * 14) }),
        bClips,
      };
    }

    case 'frames': {
      // IG Frames: a film strip of `cells` bands slides through — bands
      // flip to B in hash order as the offset sweeps (the reference's
      // floor/random threshold grammar), each band's content rolling
      // continuously, rounded black frame borders swelling mid-window
      // (cornerRadius/feather riding a parabola).
      const e = easeInOutCubic(ramp(0.1, 0.95, p));
      const tiles = Math.max(1, Math.round(spec.cells ?? 4));
      const seed = spec.seed ?? 0;
      const offset = e * tiles;
      const frameAnim = Math.sqrt(4 * p * (1 - p)); // parabola(progress,0.5)
      const bClips: TransitionClipInsets[] = [];
      for (let i = 0; i < tiles; i++) {
        const x0 = i / tiles;
        const x1 = (i + 1) / tiles;
        // The reference flips each band when its swept index crosses a
        // per-index hash threshold — random order, all landed by the end.
        const thresh = hash01(seed * 13 + i * 5.77);
        const on = offset > i + thresh;
        // Rolling strip content: the band slides its frame across the
        // window (frameUv = fract(uv.x + offset) in the reference).
        const roll = -((offset % 1) / tiles);
        bClips.push({
          left: x0,
          top: on ? 0 : 0.5,
          right: 1 - x1,
          bottom: on ? 0 : 0.5,
          offsetX: on ? roll : 0,
          frame: on && frameAnim > 0.02
            ? { color: '#000000', width: 0.02 * frameAnim, radius: 0.14 * frameAnim }
            : undefined,
        });
      }
      return { ...base, b: node({}), bClips };
    }

    case 'fireflies': {
      // IG Fireflies: clip A's light drains into a particle swarm that
      // lifts off frame while the composite dips through black — a hard
      // A→B swap inside the black frame (step, not mix). Timing, flight
      // and flicker are pure functions of progress + seed (the reference
      // derives u_time from progress for deterministic scrubbing); our
      // particles carry the swarm's position/alpha instead of per-particle
      // GLSL — same grammar, view-level emitters.
      const seed = spec.seed ?? 3;
      const darkStart = 0.18;
      const switchAt = 0.34;
      const lightEnd = 0.62;
      const burstAt = 0.28;
      const burstWidth = 0.6;
      const darkT = clamp01((p - darkStart) / (switchAt - darkStart));
      const lightT = clamp01((p - switchAt) / (lightEnd - switchAt));
      const switched = p >= switchAt;
      const bx = (p - burstAt) / burstWidth;
      const flareIn = smoothstep01(p / darkStart);
      const flareOut = 1 - smoothstep01((p - burstAt) / (switchAt - burstAt));
      const flare = Math.exp(-bx * bx) * 0.25 * flareIn * flareOut;
      const overlays: TransitionOverlaySpec[] = [{
        color: '#000000',
        opacity: clamp01((switched ? 1 - smoothstep01(lightT) : smoothstep01(darkT)) - flare * 0.4),
      }];
      const cols = 6;
      const rowsN = 8;
      const particles: TransitionParticle[] = [];
      for (let i = 0; i < cols * rowsN; i++) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const rA = hash01(seed + i * 1.31);
        const rAx = hash01(seed + i * 2.17 + 5);
        const rAy = hash01(seed + i * 3.71 + 11);
        const rB = hash01(seed + i * 0.91 + 91.7);
        const rBy = hash01(seed + i * 1.53 + 47.3);
        const rC = hash01(seed + i * 1.07 + 411.3);
        // Grid home + sub-cell jitter — the reference's scatter, still
        // covering the frame so the swarm reads as clip A granulating.
        const hx = (col + 0.5 + (rAx - 0.5) * 0.7) / cols;
        const hy = (row + 0.5 + (rAy - 0.5) * 0.7) / rowsN;
        const order = rA; // luma-biased ignite rank's deterministic stand-in
        const wake = smoothstep01(p / 0.08) * 0.5;
        const ignite = smoothstep01((p - order * 0.25) / 0.14);
        const lightLevel = Math.max(ignite, wake);
        const burst = Math.exp(-bx * bx);
        // Flight: staggered departure, upward-biased escape, ease-out.
        const flyDelay = order * 0.3;
        const span = Math.max(1 - 0.17 - flyDelay, 0.001);
        const ft = clamp01((p - 0.17 - flyDelay) / span);
        const fease = 1 - Math.pow(1 - ft, 3);
        const ex = (rB - 0.5) * 2;
        const ey = (rBy - 0.5) * 2 - 1.2; // upward bias (u_rise)
        const elen = Math.hypot(ex, ey) || 1;
        const cx = hx - 0.5;
        const cy = hy - 0.5;
        const clen = Math.hypot(cx, cy) || 1;
        const px = hx + (ex / elen) * 0.45 * fease + (cx / clen) * 0.75 * fease
          + Math.sin(p * 3 * (0.5 + rC) + rAy * 6.2831) * 0.05 * ft;
        const py = hy + (ey / elen) * 0.45 * fease + (cy / clen) * 0.75 * fease
          + Math.cos(p * 3 * (0.4 + rBy) + rC * 6.2831) * 0.05 * ft;
        const flick = 0.45 + 0.55 * Math.sin(p * 20 * (0.5 + rC) + rAx * 6.2831);
        const fade = 1 - smoothstep01((ft - 0.3) / 0.7);
        const alpha = clamp01(lightLevel * Math.max(0.4, flick) * fade * (0.55 + 0.45 * rBy));
        if (alpha <= 0.01) continue;
        // Firefly palette: warm amber core tinted toward gold when lit.
        const hot = clamp01(ignite + burst * 0.6);
        particles.push({
          x: px,
          y: py,
          radius: 0.014 * (1 + burst * 1.4),
          color: hot > 0.5 ? '#FFE9A8' : '#FFB24D',
          opacity: alpha,
        });
      }
      return {
        ...base,
        b: node({ opacity: switched ? 1 : 0 }),
        overlays,
        particles,
      };
    }

    case 'ripple': {
      // IG Ripple: radial sinusoidal displacement (frequency 10π, decay
      // triangle envelope) under a crossfade confined to [0.333,0.666] —
      // the reference warps pixels; our honest stand-in keeps the same
      // dissolve window and distort envelope, carries the wavefront as
      // expanding ring overlays, and breathes both sides' scale with the
      // traveling wave.
      const e = easeOutCubic(p);
      const alpha = smoothstep01((e - 0.333) / 0.333);
      const tri = 1 - Math.abs(e - 0.5) * 2; // trianglePulse envelope
      const distort = 0.4 * tri;
      const wave = Math.sin(e * Math.PI * 6);
      const overlays: TransitionOverlaySpec[] = [];
      // Two wavefront rings, one trailing — the ripple crests.
      for (const lag of [0, 0.14]) {
        const r = e * 0.85 - lag;
        if (r <= 0.02) continue;
        overlays.push({
          color: '#DFF4FF',
          opacity: distort * (lag > 0 ? 0.5 : 0.9) * clamp01(1 - r),
          ringRadius: r,
          ringThickness: 0.045,
        });
      }
      return {
        ...base,
        a: node({ scale: 1 + distort * 0.05 * wave }),
        b: node({ opacity: alpha, scale: 1 - distort * 0.04 * wave }),
        overlays,
      };
    }

    case 'hinge': {
      // IG Rotate Warp: a polar warp swings the sampling domain about a
      // hinge below the frame (rotation 0.5 turns, easeOutBack, 10-sample
      // motion blur). The rigid view-level approximation swings A out and
      // B in around a bottom-center pivot — rotate + pivot-compensating
      // translate — with a velocity-scaled blur hint.
      const ease = easeOutBack(p, 1.70158 * 0.85);
      // Swing extent — the reference's `rotation` turns renormalized to
      // clear the frame about a hinge just below it (0.5 turns → 130°).
      const swingMax = (spec.turns ?? 0.5) * 260;
      const pivotY = 1.3;
      const vy = 0.5 - pivotY; // frame center above the pivot
      // A swings out by −thA about the pivot; B lands from +thB. Center
      // displacement for rotation φ about the pivot: disp = R(φ)·v − v.
      const thA = swingMax * ease;
      const thB = swingMax * (1 - ease);
      const radA = (thA * Math.PI) / 180;
      const radB = (thB * Math.PI) / 180;
      const aTx = vy * Math.sin(radA);          // vy<0 → swings left
      const aTy = vy * (Math.cos(radA) - 1);    // → arcs downward
      const bTx = -vy * Math.sin(radB);         // mirrored, from the right
      const bTy = vy * (Math.cos(radB) - 1);
      // Mid-swing scale bump keeps the warped pair covering the frame —
      // gated by a parabola so both endpoints land at scale 1.
      const env = Math.max(0, 4 * ease * (1 - ease));
      const boost = 1 + 0.4 * env;
      // Velocity-scaled motion-blur hint (10-sample smear in the reference).
      const easePrev = easeOutBack(Math.max(0, p - 0.02), 1.70158 * 0.85);
      const blur = Math.min(16, Math.abs(ease - easePrev) * 240);
      return {
        ...base,
        a: node({
          translateX: aTx,
          translateY: aTy,
          rotateZ: -thA,
          scale: boost,
          blur,
        }),
        b: node({
          opacity: 1,
          translateX: bTx,
          translateY: bTy,
          rotateZ: thB,
          scale: boost,
          blur,
        }),
      };
    }

    case 'spray': {
      // IG Spray Reveal: B sprays in top-down — a per-pixel hash frontier
      // dithers the wipe edge (revealSmoothness 0.25 on an easeOutQuadratic
      // progress) while A blurs out underneath (blurSize growing to ~6px
      // at quarter res). Row strips with per-row jittered thresholds give
      // the ragged frontier honestly at view level.
      const e = easeOutQuadratic(p);
      const rows = 40;
      const s = 0.25;
      const seed = spec.seed ?? 0;
      const frontier = e * (1 + s);
      const bClips: TransitionClipInsets[] = [];
      for (let i = 0; i < rows; i++) {
        const y0 = i / rows;
        const rowH = 1 / rows;
        const jitter = hash01(seed * 23 + i * 11.3) * 0.08;
        const reveal = smoothstep01((frontier - jitter - y0) / s);
        bClips.push({
          left: 0,
          top: y0,
          right: 0,
          bottom: 1 - (y0 + reveal * rowH),
        });
      }
      return {
        ...base,
        a: node({ blur: 14 * e }),
        b: node({}),
        bClips,
      };
    }

    case 'brush': {
      // IG Brush Reveal / Doodles: a brush-stroke mask paints B in along
      // a rotated front (angle 330°, quantized ~4fps progress steps),
      // doodles adds a magenta glow trail. Our rotated clip space +
      // quantized ease carries the grammar; the optional band is the
      // glow. (The production brush texture is unbound even upstream —
      // the mask ramp is the honest core.)
      const steps = 14;
      const q = clamp01(Math.floor(p * steps) / steps * 1.15);
      const e = easeOutQuadratic(q);
      const bClip: TransitionClipInsets = {
        left: 0, top: 0, right: 1 - e, bottom: 0,
        angle: ((spec.angle ?? 330) - 270) % 360,
      };
      const overlays: TransitionOverlaySpec[] = [];
      if (spec.bandColor) {
        const bandOpacity = Math.sin(Math.PI * e);
        overlays.push({
          color: spec.bandColor,
          opacity: bandOpacity * 0.9,
          axis: 'x',
          position: e,
          width: spec.bandWidth ?? 0.14,
        });
      }
      return { ...base, b: node({}), bClip, overlays };
    }

    case 'cloneslide': {
      // IG Clone Slide: B sweeps through `cells` passes — full -1→+1
      // crossings then an ease-out settle — with a velocity-tangent ghost
      // trail and directional smear behind it. Ported phase math from the
      // reference (smoothstep progress, per-phase offsets).
      const phases = Math.max(1, Math.round(spec.cells ?? 5));
      const e = smoothstep01(p);
      const scaled = e * phases;
      const phase = Math.floor(Math.min(scaled, phases - 0.001));
      const phaseP = scaled - phase;
      const offset = phase < phases - 1
        ? -1 + phaseP * 2
        : -1 + easeOutCubic(phaseP);
      const horizontal = spec.direction !== 'up' && spec.direction !== 'down';
      // 'left'/'up' enter from the +1 edge sweeping toward −1 (IG
      // directionX/Y = −1); 'right'/'down' mirror it.
      const dir = spec.direction === 'right' || spec.direction === 'down' ? 1 : -1;
      const pos = dir * offset;
      // Ghost: the same position one tick back, opacity/blur driven by
      // the crossing velocity (the reference's tangentNorm).
      const dpdt = 6 * p * (1 - p);
      const phaseMul = phase >= phases - 1 ? 1 + (1 - phaseP) : 2;
      const tangent = clamp01((phaseMul * phases * dpdt) / (3 * phases));
      const ePrev = smoothstep01(Math.max(0, p - 0.04));
      const scaledPrev = ePrev * phases;
      const phasePrev = Math.floor(Math.min(scaledPrev, phases - 0.001));
      const offsetPrev = phasePrev < phases - 1
        ? -1 + (scaledPrev - phasePrev) * 2
        : -1 + easeOutCubic(scaledPrev - phasePrev);
      const posPrev = dir * offsetPrev;
      const bGhost = node(horizontal
        ? { translateX: posPrev, opacity: tangent * 0.45, blur: tangent * 14 }
        : { translateY: posPrev, opacity: tangent * 0.45, blur: tangent * 14 });
      return {
        ...base,
        b: node(horizontal
          ? { translateX: pos, blur: tangent * 10 }
          : { translateY: pos, blur: tangent * 10 }),
        bGhost,
      };
    }

    case 'emphasis': {
      // IG Emphasis: B pops in — scale ramps to a 1.3x overshoot in the
      // first third then settles; a decaying 40Hz rotation shake runs
      // from p=0.25; a velocity-scaled ghost and motion blur trail the
      // motion. Parameter values ported from the reference.
      const amount = spec.intensity ?? 0.45;
      const shakeAmp = 0.1 + 0.9 * amount;
      const overshoot = 1.05 + 0.55 * amount;
      const scaleT = Math.pow(clamp01(p / 0.33), 3);
      const settleT = clamp01((p - 0.33) / 0.25);
      let scale = overshoot * scaleT;
      scale += (1 - scale) * settleT;
      if (settleT >= 1) scale = 1; // pin the landing (float-exact)
      let rot = 0;
      let vel = 0;
      if (p > 0.25 && p < 1) {
        const shakeT = clamp01((p - 0.25) / 0.75);
        const envelope = Math.pow(2, -8 * shakeT);
        rot = shakeAmp * envelope * Math.sin(40 * shakeT);
        vel = Math.abs(shakeAmp * envelope *
          (40 * Math.cos(40 * shakeT) - 8 * 0.6931 * Math.sin(40 * shakeT)));
      }
      const normVel = clamp01(vel / (0.5 * 40));
      const bGhost = node({
        scale: scale * (1 + 0.2 * normVel),
        opacity: normVel * 0.8,
        rotateZ: rot * (180 / Math.PI),
      });
      return {
        ...base,
        b: node({
          opacity: clamp01(p * 10),
          scale: Math.max(0.001, scale),
          rotateZ: rot * (180 / Math.PI),
          blur: normVel * 20,
        }),
        bGhost,
      };
    }
  }

  return base;
}
