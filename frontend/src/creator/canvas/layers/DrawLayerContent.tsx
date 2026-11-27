import React, { useMemo } from 'react';
import { View } from 'react-native';
import {
  Canvas as SkiaCanvas,
  Skia } from '@shopify/react-native-skia';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { EmojiStroke } from '../../core/drawing/EmojiStroke';
import { DoodleClockContext, useCanvasDoodleClock } from '../../core/drawing/useDoodleClock';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { BRUSH_LOOKS } from '../../../../modules/thryft-media-export/src/brushGraph';
import { drawingWidthScale, emojiStrokeFields, traceDrawingPath } from '../../../../modules/thryft-media-export/src/drawingGeometry';
import { brushStrokeElements, DoodleStrokeElements } from '../../core/drawing/drawingSkia';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

// ── Draw layer content ─────────────────────────────────────────────
// Renders freehand strokes using Skia. Points are normalized 0-1
// relative to the layer bounds; scaled to the rendered pixel size.
interface RenderedStroke {
  key: number;
  path: ReturnType<typeof Skia.Path.Make>;
  stroke: Extract<CreatorLayer, { type: 'draw' }>['payload']['strokes'][number];
}

export function DrawLayerContent({ layer, width, height }: { layer: Extract<CreatorLayer, { type: 'draw' }>; width: number; height: number }) {
  const { payload } = layer;
  const { t } = useAppTranslation('creator');
  const reducedMotion = useReducedMotion();
  // One doodle clock per layer drives every animated-doodle stroke via
  // context subscription — the interval only runs while the layer
  // actually carries a doodle, and Reduce Motion pins the clock at
  // t = 0 (the export frame).
  const hasDoodles = payload.strokes.some((stroke) => !!BRUSH_LOOKS[stroke.tool]?.animated);
  const doodleClock = useCanvasDoodleClock(hasDoodles && !reducedMotion);

  const strokePaths = useMemo(() => {
    const result = new Map<number, RenderedStroke>();
    payload.strokes.forEach((stroke, i) => {
      if (stroke.points.length === 0) return;
      if (stroke.tool === 'emoji') return; // stamped, not stroked
      const path = Skia.Path.Make();
      if (!path) return;
      traceDrawingPath(path, stroke.points.map(point => ({ x: point.x * width, y: point.y * height })));
      result.set(i, { key: i, path, stroke });
    });
    return result;
  }, [payload.strokes, width, height]);

  return (
    <View style={{ width, height, opacity: payload.opacity }} accessibilityLabel={t('layers.drawingA11y')} accessibilityRole="image" accessibilityHint={t('layers.drawingHint')}>
      <SkiaCanvas style={{ width, height }} pointerEvents="none">
        <DoodleClockContext.Provider value={doodleClock}>
        {payload.strokes.map((stroke, index) => {
          if (stroke.tool === 'emoji') {
            const scale = drawingWidthScale(stroke.sourceWidth, width);
            const fields = emojiStrokeFields(stroke);
            return <EmojiStroke key={index} emoji={fields.emoji} artworkId={stroke.emojiArtworkId}
              points={stroke.points.map(point => ({ x: point.x * width, y: point.y * height }))}
              size={fields.size * scale} spacing={fields.spacing * scale}
              jitter={fields.jitter} rotation={fields.rotationRange} opacity={stroke.opacity ?? 1} seed={index} />;
          }
          const sp = strokePaths.get(index);
          if (!sp) return null;
          // Same shared brush-graph elements as the drawing workspace —
          // committed draw layers render identically to the editor.
          const opts = {
            brushType: sp.stroke.tool,
            path: sp.path,
            points: sp.stroke.points.map(point => ({ x: point.x * width, y: point.y * height })),
            size: sp.stroke.width * drawingWidthScale(sp.stroke.sourceWidth, width),
            color: sp.stroke.color,
            userOpacity: sp.stroke.opacity ?? 1,
            layerWidth: width,
            layerHeight: height,
            seed: index,
          };
          // Doodle strokes mount the clock-subscribed wrapper; still
          // brushes go through the builder directly and never tick.
          return BRUSH_LOOKS[sp.stroke.tool]?.animated
            ? <DoodleStrokeElements key={sp.key} strokeKey={sp.key} {...opts} />
            : brushStrokeElements({ ...opts, key: sp.key });
        })}
        </DoodleClockContext.Provider>
      </SkiaCanvas>
    </View>
  );
}
