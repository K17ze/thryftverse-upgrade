import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, type PanGesture } from 'react-native-gesture-handler';
import { Canvas, Group } from '@shopify/react-native-skia';
import { CreatorCanvas, type CreatorCanvasProps } from '../../studio/CreatorCanvas';
import type { DrawLayer } from './drawingViewport';
import { DRAWING_REFERENCE_WIDTH } from './drawingViewport';

export type DrawingScene = Pick<
  CreatorCanvasProps,
  'document' | 'page' | 'playbackClock' | 'currentTimeMs' | 'activeClip'
>;

interface DrawingCompositionStageProps {
  scene: DrawingScene;
  layer: DrawLayer;
  width: number;
  height: number;
  gesture: PanGesture;
  children: React.ReactNode;
}

/** The canonical renderer owns every background/media crop and outer layer
 * transform. The drawing tool supplies only its live, isolated ink surface. */
export function DrawingCompositionStage({
  scene,
  layer,
  width,
  height,
  gesture,
  children,
}: DrawingCompositionStageProps) {
  const page = useMemo(
    () => ({
      ...scene.page,
      layers: scene.page.layers.some((item) => item.id === layer.id)
        ? scene.page.layers.map((item) => (item.id === layer.id ? layer : item))
        : [...scene.page.layers, layer],
    }),
    [scene.page, layer],
  );
  const layerWidth = layer.width * width;
  const layerHeight = layer.height * height;
  const transform = useMemo(() => [{ scale: width / DRAWING_REFERENCE_WIDTH }], [width]);
  const inkStyle = useMemo(
    () => ({ width: layerWidth, height: layerHeight, opacity: layer.payload.opacity }),
    [layerWidth, layerHeight, layer.payload.opacity],
  );
  const contentOverrides = useMemo(
    () =>
      new Map([
        [
          layer.id,
          <Canvas key={layer.id} style={inkStyle} pointerEvents="none">
            <Group transform={transform}>{children}</Group>
          </Canvas>,
        ],
      ]),
    [layer.id, inkStyle, transform, children],
  );
  const frameStyle = useMemo(() => ({ width, height }), [width, height]);
  return (
    <View style={frameStyle}>
      <CreatorCanvas
        {...scene}
        page={page}
        canvasWidth={width}
        canvasHeight={height}
        mode="edit"
        interactionEnabled={false}
        layerContentOverrides={contentOverrides}
      />
      <GestureDetector gesture={gesture}>
        <View style={StyleSheet.absoluteFill} collapsable={false} accessible={false} />
      </GestureDetector>
    </View>
  );
}
