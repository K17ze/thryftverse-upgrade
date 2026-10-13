import { describe, expect, it } from 'vitest';
import { createEmptyDocument } from '../../core/projectStore/composition/operations';
import { CreatorLayerSchema } from '../../core/projectStore/composition/layers';
import { PlaybackClock } from '../../core/playback/PlaybackClock';
import { projectTimeline, findActiveClip } from '../../core/playback/TimelineProjector';
import {
  drawingAuthoringSize,
  drawingInputTransform,
  drawingPointFromViewport,
  fitDrawingViewport,
} from './drawingViewport';
import { compositionDrawingStrokes, workspaceDrawing } from './drawingDocumentAdapter';
import { drawingPresentation } from './drawingPresentation';

function target() {
  const layer = CreatorLayerSchema.parse({
    id: 'draw',
    type: 'draw',
    x: 0.3,
    y: 0.6,
    width: 0.4,
    height: 0.6,
    scale: 1.5,
    rotation: 90,
    payload: { strokes: [], opacity: 0.4 },
  });
  if (layer.type !== 'draw') throw new Error('Expected a drawing');
  return layer;
}

describe('authored canvas and drawing coordinates', () => {
  it.each([
    [390, 844, 0.3],
    [1280, 720, 9 / 16],
    [390, 844, 0.8],
    [844, 390, 3],
  ])(
    'fits %s×%s at aspect %s without stretching or cropping the authored canvas',
    (width, height, aspect) => {
      const viewport = fitDrawingViewport(width, height, aspect)!;
      expect(viewport.width / viewport.height).toBeCloseTo(aspect, 10);
      expect(viewport.width).toBeLessThanOrEqual(width);
      expect(viewport.height).toBeLessThanOrEqual(height);
      expect(viewport.left * 2 + viewport.width).toBeCloseTo(width);
      expect(viewport.top * 2 + viewport.height).toBeCloseTo(height);
    },
  );

  it('keeps a transformed touch attached to the same saved point across viewport resizing and reopening', () => {
    const layer = target();
    const size = drawingAuthoringSize(layer, 0.8);
    const original = drawingPointFromViewport(108, 378, drawingInputTransform(layer, 0.8, 360));
    const resized = drawingPointFromViewport(54, 189, drawingInputTransform(layer, 0.8, 180));
    expect(resized.x).toBeCloseTo(original.x);
    expect(resized.y).toBeCloseTo(original.y);
    const strokes = compositionDrawingStrokes({
      ...size,
      strokes: [{ id: 'ink', brushType: 'pen', color: '#ffffff', size: 8, points: [original] }],
    });
    const restored = workspaceDrawing({ strokes, opacity: 1 }, size.width, size.height);
    expect(restored.strokes[0].points[0].x).toBeCloseTo(size.width);
    expect(restored.strokes[0].points[0].y).toBeCloseTo(size.height / 2);
    expect(strokes[0].sourceWidth).toBe(size.width);
  });

  it('uses clip-relative animation while preserving the original timed/hidden layer for persistence', () => {
    const layer = target();
    layer.hidden = true;
    layer.opacity = 0.5;
    layer.timeRange = { startMs: 2000, endMs: 4000 };
    layer.keyframes = [
      {
        id: 'position',
        layerId: layer.id,
        property: 'position',
        timeMs: 500,
        value: 0.7,
        easing: 'linear',
      },
      {
        id: 'scale',
        layerId: layer.id,
        property: 'scale',
        timeMs: 500,
        value: 2,
        easing: 'linear',
      },
      {
        id: 'alpha',
        layerId: layer.id,
        property: 'opacity',
        timeMs: 500,
        value: 0.5,
        easing: 'linear',
      },
    ];
    const document = createEmptyDocument('poster');
    const media = CreatorLayerSchema.parse({
      id: 'media',
      type: 'media',
      payload: { mediaUri: 'https://cdn.example.com/owned-photo.png', mediaType: 'image' },
    });
    document.pages = [
      { ...document.pages[0], durationMs: 2000, layers: [media] },
      { ...document.pages[0], id: 'page_2', durationMs: 1000, layers: [media, layer] },
    ];
    const activeClip = findActiveClip(projectTimeline(document), 2500);
    if (!activeClip) throw new Error('Expected the second projected clip');
    const scene = {
      document,
      page: document.pages[1],
      currentTimeMs: 2500,
      playbackClock: new PlaybackClock(),
      activeClip,
    };
    const before = structuredClone(layer);
    const presentation = drawingPresentation(layer, scene);
    expect(presentation.hiddenPreview).toBe(true);
    expect(presentation.frame).toMatchObject({ x: 0.7, scale: 2, opacity: 0.25, hidden: false });
    expect(presentation.frame.keyframes).toBeUndefined();
    expect(layer).toEqual(before);
  });

  it('keeps zero-alpha or ended layers visible only in the editing preview', () => {
    const layer = target();
    layer.opacity = 0;
    layer.payload.opacity = 0;
    layer.timeRange = { startMs: 0, endMs: 500 };
    const document = createEmptyDocument('poster');
    const preview = drawingPresentation(layer, {
      document,
      page: document.pages[0],
      currentTimeMs: 500,
      playbackClock: new PlaybackClock(),
    });
    expect(preview.hiddenPreview).toBe(true);
    expect(preview.frame.opacity).toBe(1);
    expect(preview.frame.payload.opacity).toBe(1);
    expect(layer.opacity).toBe(0);
    expect(layer.timeRange.endMs).toBe(500);
  });
});
