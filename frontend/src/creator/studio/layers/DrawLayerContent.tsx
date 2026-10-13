import React, { useMemo } from 'react';
import { View } from 'react-native';
import {
  Canvas as SkiaCanvas,
  Path as SkiaPath,
  Skia } from '@shopify/react-native-skia';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { EmojiStroke } from '../../tools/drawing/EmojiStroke';
import { drawingPaintPasses, drawingWidthScale, traceDrawingPath } from '../../../../modules/thryft-media-export/src/drawingGeometry';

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
    <View style={{ width, height, opacity: payload.opacity }} accessibilityLabel="Drawing layer" accessibilityRole="image" accessibilityHint="Shows the drawn strokes on the canvas">
      <SkiaCanvas style={{ width, height }} pointerEvents="none">
        {payload.strokes.map((stroke, index) => {
          if (stroke.tool === 'emoji') {
            const scale = drawingWidthScale(stroke.sourceWidth, width);
            return <EmojiStroke key={index} emoji={stroke.emoji ?? ''} artworkId={stroke.emojiArtworkId}
              points={stroke.points.map(point => ({ x: point.x * width, y: point.y * height }))}
              size={stroke.emojiSize * scale} spacing={Math.max(4, stroke.emojiSpacing * scale)}
              jitter={stroke.emojiJitter} rotation={stroke.emojiRotation ?? 15} opacity={stroke.opacity ?? 1} seed={index} />;
          }
          const sp = strokePaths.get(index);
          if (!sp) return null;
          const tool = sp.stroke.tool;
          return drawingPaintPasses(tool, sp.stroke.opacity).map((pass, index) => (
            <SkiaPath
              key={`${sp.key}_${index}`}
              path={sp.path}
              style="stroke"
              strokeWidth={sp.stroke.width * drawingWidthScale(sp.stroke.sourceWidth, width) * pass.width}
              color={sp.stroke.color}
              strokeCap={tool === 'highlighter' ? 'butt' : 'round'}
              strokeJoin="round"
              opacity={pass.alpha}
              blendMode={pass.blend}
            />
          ));
        })}
      </SkiaCanvas>
    </View>
  );
}
