import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { Gesture } from 'react-native-gesture-handler';
import { createEmptyDocument } from '../../core/projectStore/composition/operations';
import { CreatorLayerSchema } from '../../core/projectStore/composition/layers';
import { DrawingCompositionStage } from './DrawingCompositionStage';
import type { CreatorCanvasProps } from '../../canvas/CreatorCanvas';

let rendered: CreatorCanvasProps;
vi.mock('../../canvas/CreatorCanvas', () => ({
  CreatorCanvas: (props: CreatorCanvasProps) => {
    rendered = props;
    return null;
  },
}));
vi.mock('@shopify/react-native-skia', () => ({
  Canvas: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  Group: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));

describe('drawing delegates the full scene to the canonical renderer', () => {
  it('preserves background, media crops, z-order and outer transforms while replacing only the live ink content', () => {
    const document = createEmptyDocument('look');
    document.canvas.background = { type: 'gradient', value: '#0000ff', secondaryValue: '#ffffff' };
    const photo = CreatorLayerSchema.parse({
      id: 'photo',
      type: 'media',
      zIndex: 1,
      width: 0.6,
      height: 0.7,
      rotation: 15,
      payload: {
        mediaUri: 'https://cdn.example.com/owned-photo.png',
        mediaType: 'image',
        contentFit: 'cover',
        focalPoint: { x: 0.25, y: 0.75 },
        crop: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
      },
    });
    const layer = CreatorLayerSchema.parse({
      id: 'ink',
      type: 'draw',
      zIndex: 2,
      width: 0.4,
      height: 0.6,
      scale: 1.5,
      rotation: 90,
      opacity: 0.6,
      payload: { strokes: [], opacity: 0.4 },
    });
    if (layer.type !== 'draw') throw new Error('Expected draw layer');
    const caption = CreatorLayerSchema.parse({
      id: 'caption',
      type: 'text',
      zIndex: 3,
      payload: { text: 'Real caption' },
    });
    document.pages[0].layers = [photo, layer, caption];
    const before = structuredClone(document);
    let view: TestRenderer.ReactTestRenderer;
    act(() => {
      view = TestRenderer.create(
        <DrawingCompositionStage
          scene={{ document, page: document.pages[0] }}
          layer={layer}
          width={360}
          height={450}
          gesture={Gesture.Pan()}
        >
          <></>
        </DrawingCompositionStage>,
      );
    });
    expect(rendered.document).toBe(document);
    expect(rendered.page.layers.map((item) => item.id)).toEqual(['photo', 'ink', 'caption']);
    expect(rendered.page.layers[0]).toBe(photo);
    expect(rendered.page.layers[2]).toBe(caption);
    expect(rendered.page.layers[1]).toMatchObject({ scale: 1.5, rotation: 90, opacity: 0.6 });
    expect(rendered.layerContentOverrides?.size).toBe(1);
    expect(rendered.interactionEnabled).toBe(false);
    const ink = rendered.layerContentOverrides?.get(layer.id);
    if (!React.isValidElement<{ style: { width: number; height: number; opacity: number } }>(ink))
      throw new Error('Expected ink surface');
    expect(ink.props.style).toEqual({ width: 144, height: 270, opacity: 0.4 });
    expect(document).toEqual(before);
    act(() => view!.unmount());
  });
});
