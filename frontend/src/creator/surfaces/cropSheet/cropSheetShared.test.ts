import { describe, expect, it } from 'vitest';
import { createEmptyDocument, type CreatorLayer } from '../../core/projectStore/composition';
import { baseLayer } from '../../core/projectStore/composition/baseLayer';
import { buildCropCommit, cropSourceHasAlpha, fitBoxToAspect } from './cropSheetShared';

type MediaLayer = Extract<CreatorLayer, { type: 'media' }>;

function mediaLayer(overrides: Partial<MediaLayer['payload']> = {}, layer: Partial<MediaLayer> = {}): MediaLayer {
  return {
    ...baseLayer('m1', 0),
    width: 1,
    height: 0.5,
    ...layer,
    type: 'media',
    payload: {
      mediaUri: 'file:///cache/photo.jpg',
      mediaType: 'image',
      contentFit: 'cover',
      opacity: 1,
      mediaFinalizationId: 'fin_1',
      mediaAssetId: 'asset_1',
      focalPoint: { x: 0.2, y: 0.2 },
      ...overrides,
    },
  } as MediaLayer;
}

const onCanvasAspect = (box: { width: number; height: number }, canvasAspect: number) =>
  (box.width * canvasAspect) / box.height;

describe('fitBoxToAspect', () => {
  it('re-fits a landscape box to a square crop, keeping the longer on-canvas side', () => {
    const box = fitBoxToAspect({ width: 0.9, height: 0.3 }, 1080, 1080, 0.8);
    expect(onCanvasAspect(box, 0.8)).toBeCloseTo(1, 6);
    expect(box.width * 0.8).toBeCloseTo(0.72, 6);
  });

  it('re-fits to a portrait crop using the longer side as height', () => {
    const box = fitBoxToAspect({ width: 0.5, height: 0.6 }, 600, 1200, 1);
    expect(onCanvasAspect(box, 1)).toBeCloseTo(0.5, 6);
    expect(box.height).toBeCloseTo(0.6, 6);
  });

  it('shrinks uniformly so the re-fitted box never exceeds the canvas', () => {
    const box = fitBoxToAspect({ width: 1, height: 0.4 }, 1000, 3000, 0.5625);
    expect(box.width).toBeLessThanOrEqual(1);
    expect(box.height).toBeLessThanOrEqual(1);
    expect(onCanvasAspect(box, 0.5625)).toBeCloseTo(1 / 3, 6);
  });

  it('returns the original box for degenerate inputs', () => {
    const original = { width: 0.4, height: 0.4 };
    expect(fitBoxToAspect(original, 0, 100, 1)).toBe(original);
    expect(fitBoxToAspect(original, 100, Number.NaN, 1)).toBe(original);
    expect(fitBoxToAspect(original, 100, 100, 0)).toBe(original);
  });
});

describe('cropSourceHasAlpha', () => {
  it('flags cutout and PNG sources so the crop bakes to PNG', () => {
    expect(cropSourceHasAlpha(mediaLayer())).toBe(false);
    expect(cropSourceHasAlpha(mediaLayer({ contentFit: 'contain' }))).toBe(true);
    expect(cropSourceHasAlpha(mediaLayer({ mediaUri: 'file:///cutout.PNG' }))).toBe(true);
    expect(cropSourceHasAlpha(mediaLayer({}, { maskRef: 'mask_1' }))).toBe(true);
  });
});

describe('buildCropCommit', () => {
  it('commits pixels, focal point and the re-fitted box as one edit with cleared upload evidence', () => {
    const doc = createEmptyDocument('look');
    const layer = mediaLayer();
    const commit = buildCropCommit(layer, {
      uri: 'file:///cache/cropped.jpg', width: 800, height: 800, focalPoint: { x: 0.6, y: 0.4 },
    }, doc.canvas.aspectRatio);
    expect(commit.payload?.mediaUri).toBe('file:///cache/cropped.jpg');
    expect(commit.payload?.focalPoint).toEqual({ x: 0.6, y: 0.4 });
    expect(commit.payload?.mediaFinalizationId).toBeUndefined();
    expect(commit.payload?.mediaAssetId).toBeUndefined();
    expect(commit.payload?.contentFit).toBe('cover');
    expect(onCanvasAspect({ width: commit.width!, height: commit.height! }, doc.canvas.aspectRatio)).toBeCloseTo(1, 6);
  });
});
