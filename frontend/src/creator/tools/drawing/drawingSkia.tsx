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
  Path as SkiaPath,
  Paint as SkiaPaint,
  Skia,
} from '@shopify/react-native-skia';
import type { DerivedValue } from 'react-native-reanimated';
import type { Stroke } from './DrawingTypes';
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
// Single-stroke Skia renderer (memoized)
// ─────────────────────────────────────────────────────────────────────────────
interface StrokePathProps {
  stroke: Stroke;
  keyPrefix: string;
  seed: number;
}

export const StrokePath = React.memo(function StrokePath({ stroke, keyPrefix, seed }: StrokePathProps) {
  if (!skiaAvailable) return null;

  const userOpacity = stroke.opacity ?? 1;

  if (stroke.brushType === 'eraser') {
    const path = smoothPathToSkia(stroke.points);
    if (!path) return null;
    return (
      <SkiaPath
        key={`${keyPrefix}_${stroke.id}`}
        path={path}
        style="stroke"
        strokeCap="round"
        strokeJoin="round"
        strokeWidth={stroke.size * 2}
      >
        <SkiaPaint color="#000000" blendMode="dstOut" opacity={1} />
      </SkiaPath>
    );
  }

  if (stroke.brushType === 'emoji') {
    const config = stroke.emojiConfig;
    if (!config?.emoji) throw new Error('Required emoji drawing settings are missing');
    return <EmojiStroke emoji={config.emoji} artworkId={config.artworkId} points={stroke.points}
      size={config.size} spacing={Math.max(4, config.spacing)} jitter={config.jitter} rotation={config.rotation}
      opacity={userOpacity} seed={seed} />;
  }

  const path = smoothPathToSkia(stroke.points);
  if (!path) return null;

  if (stroke.brushType === 'highlighter') {
    return (
      <SkiaPath
        key={`${keyPrefix}_${stroke.id}`}
        path={path}
        style="stroke"
        strokeCap="butt"
        strokeJoin="round"
        strokeWidth={stroke.size * 1.8}
      >
        <SkiaPaint color={stroke.color} blendMode="multiply" opacity={0.3 * userOpacity} />
      </SkiaPath>
    );
  }

  if (stroke.brushType === 'neon') {
    return (
      <Group key={`${keyPrefix}_${stroke.id}`} blendMode="plus">
        <SkiaPath path={path} style="stroke" strokeCap="round" strokeJoin="round" strokeWidth={stroke.size * 3}>
          <SkiaPaint color={stroke.color} blendMode="plus" opacity={0.15 * userOpacity} />
        </SkiaPath>
        <SkiaPath path={path} style="stroke" strokeCap="round" strokeJoin="round" strokeWidth={stroke.size * 2}>
          <SkiaPaint color={stroke.color} blendMode="plus" opacity={0.3 * userOpacity} />
        </SkiaPath>
        <SkiaPath path={path} style="stroke" strokeCap="round" strokeJoin="round" strokeWidth={stroke.size}>
          <SkiaPaint color={stroke.color} blendMode="srcOver" opacity={1 * userOpacity} />
        </SkiaPath>
      </Group>
    );
  }

  if (stroke.brushType === 'marker') {
    return (
      <SkiaPath
        key={`${keyPrefix}_${stroke.id}`}
        path={path}
        style="stroke"
        strokeCap="round"
        strokeJoin="round"
        strokeWidth={stroke.size * 1.25}
      >
        <SkiaPaint color={stroke.color} blendMode="srcOver" opacity={0.6 * userOpacity} />
      </SkiaPath>
    );
  }

  // pen — solid, full opacity
  return (
    <SkiaPath
      key={`${keyPrefix}_${stroke.id}`}
      path={path}
      style="stroke"
      strokeCap="round"
      strokeJoin="round"
      strokeWidth={stroke.size}
    >
      <SkiaPaint color={stroke.color} blendMode="srcOver" opacity={userOpacity} />
    </SkiaPath>
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// Live stroke — UI-thread derived path, zero React re-renders mid-stroke
// ─────────────────────────────────────────────────────────────────────────────
interface LiveStrokePathProps {
  /** Fixed brush meta for the in-progress stroke (set once at gesture begin). */
  meta: Stroke;
  /** Derived Skia path rebuilt on the UI thread as points accumulate. */
  path: DerivedValue<SkPath>;
}

/**
 * Renders the in-progress stroke from a UI-thread derived path — mirrors
 * StrokePath's per-brush paint structure exactly so live preview and the
 * committed stroke are pixel-identical. Emoji strokes return null (stamps
 * render through the RN-Text overlay driven by JS state).
 */
export function LiveStrokePath({ meta, path }: LiveStrokePathProps) {
  if (!skiaAvailable) return null;

  const userOpacity = meta.opacity ?? 1;

  if (meta.brushType === 'eraser') {
    return (
      <SkiaPath
        path={path}
        style="stroke"
        strokeCap="round"
        strokeJoin="round"
        strokeWidth={meta.size * 2}
      >
        <SkiaPaint color="#000000" blendMode="dstOut" opacity={1} />
      </SkiaPath>
    );
  }

  if (meta.brushType === 'emoji') {
    return null;
  }

  if (meta.brushType === 'highlighter') {
    return (
      <SkiaPath
        path={path}
        style="stroke"
        strokeCap="butt"
        strokeJoin="round"
        strokeWidth={meta.size * 1.8}
      >
        <SkiaPaint color={meta.color} blendMode="multiply" opacity={0.3 * userOpacity} />
      </SkiaPath>
    );
  }

  if (meta.brushType === 'neon') {
    return (
      <Group blendMode="plus">
        <SkiaPath path={path} style="stroke" strokeCap="round" strokeJoin="round" strokeWidth={meta.size * 3}>
          <SkiaPaint color={meta.color} blendMode="plus" opacity={0.15 * userOpacity} />
        </SkiaPath>
        <SkiaPath path={path} style="stroke" strokeCap="round" strokeJoin="round" strokeWidth={meta.size * 2}>
          <SkiaPaint color={meta.color} blendMode="plus" opacity={0.3 * userOpacity} />
        </SkiaPath>
        <SkiaPath path={path} style="stroke" strokeCap="round" strokeJoin="round" strokeWidth={meta.size}>
          <SkiaPaint color={meta.color} blendMode="srcOver" opacity={1 * userOpacity} />
        </SkiaPath>
      </Group>
    );
  }

  if (meta.brushType === 'marker') {
    return (
      <SkiaPath
        path={path}
        style="stroke"
        strokeCap="round"
        strokeJoin="round"
        strokeWidth={meta.size * 1.25}
      >
        <SkiaPaint color={meta.color} blendMode="srcOver" opacity={0.6 * userOpacity} />
      </SkiaPath>
    );
  }

  // pen — solid, full opacity
  return (
    <SkiaPath
      path={path}
      style="stroke"
      strokeCap="round"
      strokeJoin="round"
      strokeWidth={meta.size}
    >
      <SkiaPaint color={meta.color} blendMode="srcOver" opacity={userOpacity} />
    </SkiaPath>
  );
}
