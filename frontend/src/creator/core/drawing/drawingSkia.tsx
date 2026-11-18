/**
 * drawingSkia — Skia availability guard and GPU stroke renderers for the
 * drawing workspace.
 *
 * Extracted from DrawingWorkspace.tsx (pure extraction, zero behavior change):
 *   - `skiaAvailable` module flag + retry probe
 *   - Catmull-Rom spline → Skia path smoothing
 *   - `StrokePath` memoized per-brush Skia renderer
 */
import React from 'react';
import {
  Group,
  Oval as SkiaOval,
  Path as SkiaPath,
  Paint as SkiaPaint,
  Rect as SkiaRect,
  Skia,
} from '@shopify/react-native-skia';
import { Blur } from '@shopify/react-native-skia';
import { DisplacementMap } from '@shopify/react-native-skia';
import { Turbulence } from '@shopify/react-native-skia';
import { ColorMatrix } from '@shopify/react-native-skia';
import { BlurMask } from '@shopify/react-native-skia';
import { Morphology } from '@shopify/react-native-skia';
import {
  displaceStrokePolyline,
  doodleFlickerAlpha,
  layoutBrushStamps,
  layoutDoodleSpecks,
  layoutPixelBlocks,
  quantizeDoodleTime,
  resolveBrushLook,
  stampPhasePx,
  stampRotationDeg,
  toothColorMatrix,
  whiteMixColor,
  type ResolvedBrush,
} from '../../../../modules/thryft-media-export/src/brushGraph';
import type { DerivedValue } from 'react-native-reanimated';
import type { Stroke } from '../projectStore/composition/drawingTypes';
import { useDoodleTimeSec } from './useDoodleClock';
import { traceDrawingPath } from '../../../../modules/thryft-media-export/src/drawingGeometry';
import { EmojiStroke } from './EmojiStroke';

// ─────────────────────────────────────────────────────────────────────────────
// Skia availability guard
// ─────────────────────────────────────────────────────────────────────────────
export let skiaAvailable = false;

/** Probes the Skia native module and refreshes `skiaAvailable`. */
export function probeSkiaAvailability(): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const SkiaModule = require('@shopify/react-native-skia');
    skiaAvailable = !!(SkiaModule && SkiaModule.Canvas && SkiaModule.Skia);
  } catch {
    skiaAvailable = false;
  }
  return skiaAvailable;
}

probeSkiaAvailability();

// ─────────────────────────────────────────────────────────────────────────────
// Catmull-Rom spline → Skia Path (GPU-smoothed strokes)
// ─────────────────────────────────────────────────────────────────────────────
export type SkPath = ReturnType<typeof Skia.Path.Make>;

/**
 * Catmull-Rom spline → Skia path. Carries the 'worklet' directive so the
 * live-stroke pipeline can run it inside a useDerivedValue on the UI thread
 * (Skia.Path.Make is a JSI host function — safe in worklets). Still callable
 * from JS unchanged.
 */
export function smoothPathToSkia(points: { x: number; y: number }[], tension = 0.5): SkPath | null {
  'worklet';
  if (!skiaAvailable || points.length === 0) return null;
  const path = Skia.Path.Make();
  traceDrawingPath(path, points, tension);
  return path;
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared brush-graph elements — ONE builder used by BOTH the committed
// StrokePath and the live LiveStrokePath, so live and committed strokes
// are pixel-identical by construction.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Render a stroked brush as declarative Skia elements through the
 * canonical brush graph (modules/thryft-media-export/brushGraph):
 *   - halo brushes (neon, glow): dilated + gaussian-blurred halo path
 *     under the white-mixed core;
 *   - roughened brushes (marker, highlighter, chalk): turbulence
 *     displacement on the core, a DstIn thresholded-turbulence tooth rect
 *     inside an isolated layer, then erode + blur as layer image filters.
 * `layerWidth`/`layerHeight` are the drawing layer's rendered size in this
 * renderer's units (dp in the preview).
 */
export function brushStrokeElements(opts: {
  brushType: string;
  path: SkPath | DerivedValue<SkPath>;
  /** Stroke points in the same coordinate space as `path` — required to lay
   * out textured stamps and animated-doodle layouts (omitted on the
   * UI-thread live path, which falls back to the plain stroked core). */
  points?: { x: number; y: number }[];
  size: number;
  color: string;
  userOpacity: number;
  layerWidth: number;
  layerHeight: number;
  seed: number;
  /**
   * Animated-doodle clock in seconds — brushes with an `animated` look
   * evaluate their displaced/sparkled/block layout at this instant.
   * Omit (or pass 0) for the still frame every exporter draws.
   */
  timeSec?: number;
  key?: React.Key;
}): React.ReactNode {
  const { brushType, path, points, size, color, userOpacity, layerWidth, layerHeight, seed } = opts;
  const resolved = resolveBrushLook(brushType, size, layerHeight);
  const coreColor = whiteMixColor(color, resolved.core.whiteMix);
  const cap = resolved.cap;
  const blend = resolved.core.blend === 'multiply' ? 'multiply'
    : resolved.core.blend === 'dstOut' ? 'dstOut' : 'srcOver';
  // ── Animated doodle frame ──
  // The frame's displaced geometry comes from the same shared evaluator
  // the exporters run at t = 0 — live, committed, studio and server are
  // the same drawing by construction. Flicker is a whole-stroke alpha.
  const anim = resolved.animated;
  const frameTime = anim ? quantizeDoodleTime(opts.timeSec ?? 0, anim.stopMotionFps) : 0;
  const frameAlpha = anim ? doodleFlickerAlpha(anim, opts.timeSec ?? 0, seed) : 1;
  const drawPoints = anim && points && points.length > 0
    ? displaceStrokePolyline(points, anim, frameTime, seed)
    : points;
  const renderPath = anim && drawPoints && drawPoints !== points
    ? (smoothPathToSkia(drawPoints) ?? path)
    : path;
  const core = (
    <SkiaPath
      path={renderPath}
      style="stroke"
      strokeCap={cap}
      strokeJoin="round"
      strokeWidth={resolved.core.width}
    >
      <SkiaPaint color={coreColor} blendMode={blend} opacity={resolved.core.alpha * userOpacity * frameAlpha} />
    </SkiaPath>
  );
  const st = resolved.stamp;
  // Textured stamp field: elliptical stamps laid out along the stroke by
  // the shared layout (same positions/rotations/jitter on every renderer).
  // Animated doodles stamp along the frame's displaced points. Falls back
  // to the swept core when no point list was supplied or the layout
  // refuses the geometry (over-limit stroke keeps its plain stroke
  // instead of crashing the canvas).
  let stampField: React.ReactNode[] | null = null;
  if (st && drawPoints && drawPoints.length > 0) {
    try {
      stampField = layoutBrushStamps(drawPoints, st.spacingPx, stampPhasePx(st, seed),
        stampRotationDeg(st, seed), st.rotationJitterDeg, st.sizeJitter,
        st.alphaJitter, seed).map((stamp, index) => (
        <Group key={index} origin={{ x: stamp.x, y: stamp.y }}
          transform={[{ rotate: stamp.rotationDeg * Math.PI / 180 }]}>
          <SkiaOval
            x={stamp.x - st.halfLength * stamp.scale}
            y={stamp.y - st.halfWidth * stamp.scale}
            width={2 * st.halfLength * stamp.scale}
            height={2 * st.halfWidth * stamp.scale}
          >
            <SkiaPaint color={coreColor} blendMode={blend}
              opacity={resolved.core.alpha * userOpacity * stamp.alpha * frameAlpha} />
          </SkiaOval>
        </Group>
      ));
    } catch {
      stampField = null;
    }
  }
  // Pixelate: the stroke as axis-aligned blocks — the same shared grid
  // layout the exporters emit at t = 0.
  let blockField: React.ReactNode[] | null = null;
  if (anim?.kind === 'pixelate' && anim.blockPx > 0 && drawPoints && drawPoints.length > 0) {
    try {
      blockField = layoutPixelBlocks(drawPoints, anim.blockPx, resolved.core.width / 2)
        .map((block, index) => (
          <SkiaRect
            key={index}
            x={block.x - block.size / 2}
            y={block.y - block.size / 2}
            width={block.size}
            height={block.size}
          >
            <SkiaPaint color={coreColor} blendMode={blend}
              opacity={resolved.core.alpha * userOpacity * frameAlpha} />
          </SkiaRect>
        ));
    } catch {
      blockField = null;
    }
  }
  // Glitter: sparse bright specks twinkling along the stroke — honest
  // path-anchored particles, not a screen-space sparkle field.
  let speckField: React.ReactNode[] | null = null;
  if (anim?.kind === 'glitter' && anim.specks && drawPoints && drawPoints.length > 0) {
    try {
      speckField = layoutDoodleSpecks(drawPoints, anim.specks, frameTime, seed)
        .filter(speck => speck.alpha > 0.02)
        .map((speck, index) => (
          <SkiaOval
            key={index}
            x={speck.x - speck.radiusPx}
            y={speck.y - speck.radiusPx}
            width={speck.radiusPx * 2}
            height={speck.radiusPx * 2}
          >
            <SkiaPaint color={whiteMixColor(color, 0.85)} blendMode="srcOver"
              opacity={userOpacity * frameAlpha * speck.alpha} />
          </SkiaOval>
        ));
    } catch {
      speckField = null;
    }
  }
  const mark = blockField
    ? <Group>{blockField}</Group>
    : speckField
      ? <Group>{core}{speckField}</Group>
      : stampField ? <Group>{stampField}</Group> : core;
  const fiber = st && stampField ? (
    <SkiaRect x={0} y={0} width={Math.max(1, layerWidth)} height={Math.max(1, layerHeight)}>
      <SkiaPaint blendMode="dstIn">
        <Turbulence freqX={st.fiberFreqX} freqY={st.fiberFreqY} octaves={st.fiberOctaves}
          seed={(resolved.roughen?.seed ?? 0) + seed + st.seedOffset} />
        <ColorMatrix matrix={toothColorMatrix(st.fiberAmount)} />
      </SkiaPaint>
    </SkiaRect>
  ) : null;
  if (!resolved.halo && !resolved.roughen) {
    return <Group key={opts.key}>
      {stampField
        ? <Group layer>{mark}{fiber}</Group>
        : mark}
    </Group>;
  }
  const parts: React.ReactNode[] = [];
  if (resolved.halo) {
    parts.push(
      <SkiaPath
        key="halo"
        path={renderPath}
        style="stroke"
        strokeCap={cap}
        strokeJoin="round"
        strokeWidth={resolved.halo.width}
      >
        <SkiaPaint
          color={whiteMixColor(color, resolved.halo.whiteMix)}
          blendMode="srcOver"
          opacity={resolved.halo.alpha * userOpacity * frameAlpha}
        >
          <BlurMask blur={resolved.halo.blurSigma} style="normal" respectCTM={false} />
        </SkiaPaint>
      </SkiaPath>,
    );
  }
  parts.push(stampField && !resolved.roughen
    ? <Group key="core" layer>{mark}{fiber}</Group>
    : <Group key="core">{mark}</Group>);
  if (!resolved.roughen) {
    return <Group key={opts.key}>{parts}</Group>;
  }
  const r = resolved.roughen;
  const toothMatrix = toothColorMatrix(r.toothAmount);
  return (
    // The paper-fiber mask sits OUTSIDE the erode+blur layer so the
    // morphology never sees a sparse mask field — at small render sizes a
    // post-mask erosion would swallow the stroke whole.
    <Group key={opts.key} layer>
      <Group layer={<SkiaPaint><Blur blur={r.blurSigma} /></SkiaPaint>}>
        <Group layer={<SkiaPaint><Morphology operator="erode" radius={{ x: Math.max(0.1, r.erodeRadius), y: Math.max(0.1, r.erodeRadius) }} /></SkiaPaint>}>
          <Group layer>
            {(() => {
              // Displacement then ink-bleed dilate apply to the merged mark
              // only — never to the tooth mask. The stamp field shares one
              // displaced layer rather than per-stamp image filters; a plain
              // path keeps its paint-level displacement (same result for a
              // single draw, and it stays inspectable on the paint).
              let markChain = mark;
              if (r.displacePx > 0) {
                markChain = stampField ? (
                  <Group layer={<SkiaPaint>
                    <DisplacementMap channelX="r" channelY="g" scale={r.displacePx}>
                      <Turbulence freqX={r.displaceFreq} freqY={r.displaceFreq} octaves={2} seed={r.seed + seed} />
                    </DisplacementMap>
                  </SkiaPaint>}>{markChain}</Group>
                ) : (
                  <SkiaPath
                    path={renderPath}
                    style="stroke"
                    strokeCap={cap}
                    strokeJoin="round"
                    strokeWidth={resolved.core.width}
                  >
                    <SkiaPaint color={coreColor} blendMode={blend} opacity={resolved.core.alpha * userOpacity * frameAlpha}>
                      <DisplacementMap channelX="r" channelY="g" scale={r.displacePx}>
                        <Turbulence freqX={r.displaceFreq} freqY={r.displaceFreq} octaves={2} seed={r.seed + seed} />
                      </DisplacementMap>
                    </SkiaPaint>
                  </SkiaPath>
                );
              }
              if (r.dilatePx > 0) {
                markChain = (
                  <Group layer={<SkiaPaint>
                    <Morphology operator="dilate" radius={{ x: r.dilatePx, y: r.dilatePx }} />
                  </SkiaPaint>}>{markChain}</Group>
                );
              }
              return markChain;
            })()}
            <SkiaRect x={0} y={0} width={Math.max(1, layerWidth)} height={Math.max(1, layerHeight)}>
              <SkiaPaint blendMode="dstIn">
                <Turbulence freqX={r.toothFreq} freqY={r.toothFreq} octaves={2} seed={r.seed + seed + 101} />
                <ColorMatrix matrix={toothMatrix} />
              </SkiaPaint>
            </SkiaRect>
          </Group>
        </Group>
      </Group>
      {fiber}
    </Group>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Single-stroke Skia renderer (memoized)
// ─────────────────────────────────────────────────────────────────────────────
interface StrokePathProps {
  stroke: Stroke;
  keyPrefix: string;
  seed: number;
  /** Drawing layer rendered size (dp) — brush graph scale. */
  layerWidth: number;
  layerHeight: number;
  /** Animated-doodle clock in seconds — ignored by still brushes. */
  timeSec?: number;
}

/**
 * Animated-doodle frame wrapper — subscribes to the canvas doodle clock
 * and re-evaluates `brushStrokeElements` for each tick. Only doodle
 * strokes mount this; still brushes go through `brushStrokeElements`
 * directly and never see the clock.
 */
export function DoodleStrokeElements(props: Parameters<typeof brushStrokeElements>[0] & { strokeKey?: React.Key }) {
  const timeSec = useDoodleTimeSec(true);
  const { strokeKey, ...rest } = props;
  // `key` is reserved on JSX elements — the caller forwards it as
  // `strokeKey` so the shared builder's root Group keeps its key.
  return brushStrokeElements({ ...rest, key: strokeKey, timeSec });
}

export const StrokePath = React.memo(function StrokePath({ stroke, keyPrefix, seed, layerWidth, layerHeight, timeSec }: StrokePathProps) {
  if (!skiaAvailable) return null;

  const userOpacity = stroke.opacity ?? 1;

  if (stroke.brushType === 'eraser') {
    const path = smoothPathToSkia(stroke.points);
    if (!path) return null;
    return brushStrokeElements({
      key: `${keyPrefix}_${stroke.id}`,
      brushType: 'eraser', path, size: stroke.size, color: '#000000',
      userOpacity: 1, layerWidth, layerHeight, seed,
    });
  }

  if (stroke.brushType === 'emoji') {
    const config = stroke.emojiConfig;
    if (!config?.emoji) throw new Error('Required emoji drawing settings are missing');
    return <EmojiStroke emoji={config.emoji} artworkId={config.artworkId} points={stroke.points}
      size={config.size} spacing={config.spacing} jitter={config.jitter} rotation={config.rotation}
      opacity={userOpacity} seed={seed} />;
  }

  const path = smoothPathToSkia(stroke.points);
  if (!path) return null;

  return brushStrokeElements({
    key: `${keyPrefix}_${stroke.id}`,
    brushType: stroke.brushType, path, points: stroke.points, size: stroke.size,
    color: stroke.color, userOpacity, layerWidth, layerHeight, seed, timeSec,
  });
});

/**
 * Animated-doodle stroke — subscribes to the canvas doodle clock so the
 * stroke re-evaluates each tick. Memoized on props: the store, not the
 * parent render, drives the frame updates.
 */
export const DoodleStrokePath = React.memo(function DoodleStrokePath(props: StrokePathProps) {
  const timeSec = useDoodleTimeSec(true);
  return <StrokePath {...props} timeSec={timeSec} />;
});

// ─────────────────────────────────────────────────────────────────────────────
// Live stroke — UI-thread derived path, zero React re-renders mid-stroke
// ─────────────────────────────────────────────────────────────────────────────
interface LiveStrokePathProps {
  /** Fixed brush meta for the in-progress stroke (set once at gesture begin). */
  meta: Stroke;
  /** Derived Skia path rebuilt on the UI thread as points accumulate. */
  path: DerivedValue<SkPath>;
  /** Drawing layer rendered size (dp) — brush graph scale. */
  layerWidth: number;
  layerHeight: number;
  /** Animated-doodle clock in seconds — ignored by still brushes. */
  timeSec?: number;
}

/**
 * Renders the in-progress stroke from a UI-thread derived path — mirrors
 * StrokePath's per-brush paint structure exactly so live preview and the
 * committed stroke are pixel-identical. Emoji strokes return null (stamps
 * render through the RN-Text overlay driven by JS state).
 */
export function LiveStrokePath({ meta, path, layerWidth, layerHeight, timeSec }: LiveStrokePathProps) {
  if (!skiaAvailable) return null;

  const userOpacity = meta.opacity ?? 1;

  if (meta.brushType === 'eraser') {
    return brushStrokeElements({
      key: 'live_eraser',
      brushType: 'eraser', path, size: meta.size, color: '#000000',
      userOpacity: 1, layerWidth, layerHeight, seed: 0,
    });
  }

  if (meta.brushType === 'emoji') {
    return null;
  }

  return brushStrokeElements({
    key: 'live',
    brushType: meta.brushType, path, size: meta.size, color: meta.color,
    userOpacity, layerWidth, layerHeight, seed: 0, timeSec,
  });
}
