/**
 * doodleBrushSwatch — live preview swatch for the animated-doodle brush
 * pills: a short authored stroke rendered through the SAME
 * `brushStrokeElements` builder the workspace and studio use, subscribed
 * to the picker row's shared doodle clock — a real animated stroke, not
 * a static icon.
 *
 * The swatch pretends to be a ~480dp drawing layer so the *Ref amplitudes
 * resolve to roughly workspace-preview scale (the same proportions a
 * stroke gets on the canvas the user is actually drawing on).
 */
import React, { useMemo } from 'react';
import { Canvas as SkiaCanvas } from '@shopify/react-native-skia';
import { brushStrokeElements, skiaAvailable, smoothPathToSkia } from '../../core/drawing/drawingSkia';
import { useDoodleTimeSec } from '../../core/drawing/useDoodleClock';
import type { BrushType } from '../../core/projectStore/composition/drawingTypes';

const SWATCH_LAYER_HEIGHT = 480;

interface DoodleBrushSwatchProps {
  brushType: BrushType;
  color: string;
  width?: number;
  height?: number;
}

export function DoodleBrushSwatch({
  brushType,
  color,
  width = 52,
  height = 30,
}: DoodleBrushSwatchProps) {
  // A short gentle wave — long enough to show displacement, specks and
  // blocks, short enough to stay legible at pill size.
  const points = useMemo(() => [
    { x: width * 0.08, y: height * 0.55 },
    { x: width * 0.3, y: height * 0.38 },
    { x: width * 0.52, y: height * 0.62 },
    { x: width * 0.74, y: height * 0.4 },
    { x: width * 0.92, y: height * 0.55 },
  ], [width, height]);
  const path = useMemo(
    () => (skiaAvailable ? smoothPathToSkia(points) : null),
    [points],
  );
  const timeSec = useDoodleTimeSec(true);
  if (!skiaAvailable || !path) return null;
  return (
    <SkiaCanvas style={{ width, height }} pointerEvents="none">
      {brushStrokeElements({
        brushType,
        path,
        points,
        size: 7,
        color,
        userOpacity: 1,
        layerWidth: width,
        layerHeight: SWATCH_LAYER_HEIGHT,
        seed: 0,
        timeSec,
      })}
    </SkiaCanvas>
  );
}
