/**
 * A canvas format is a promise about the composition, not only about the frame. These tests hold
 * that promise: every layer keeps the shape its author gave it, a full-bleed background stays
 * full-bleed, an auto-composed object stays on the canvas, a hand-placed object is not moved, and
 * a format change with its undo lands back where the author started.
 */
import { describe, expect, it } from 'vitest';
import { baseLayerPose } from './baseLayer';
import { migrateDocument } from './migrations';
import { goldenLookFixture, goldenPosterFixture } from './fixtures';
import { safeValidateDocument, type CreatorDocument } from './document';
import type { CreatorLayer } from './layers';
import { CREATOR_CANVAS_ASPECT_LIMITS } from '../../../../../../packages/domain/creatorCompositionVocabulary';
import {
  LEGACY_POSTER_LANDSCAPE_RATIO,
  LOOK_DEFAULT_ASPECT_RATIO,
  POSTER_DEFAULT_ASPECT_RATIO,
} from './constants';
import { isSameCanvasFormat, layerRenderedSize, resizeDocumentAspect } from './resizeAspect';

// Test-local names for the shared bounds, so the cases below read as ratios rather than as field
// lookups. The values are the document schema's own, not a copy of them.
const CANVAS_ASPECT_MIN = CREATOR_CANVAS_ASPECT_LIMITS.min;
const CANVAS_ASPECT_MAX = CREATOR_CANVAS_ASPECT_LIMITS.max;

/**
 * A frame only means anything next to the pixels it occupies, and aspectRatio is always
 * width / height. Every preview surface fitting a portrait document on a phone fixes the canvas
 * height to the device and lets the width follow the aspect, so the height is held constant here
 * and everything is asserted in the units a reader actually sees.
 */
const CANVAS_HEIGHT = 960;

function rendered(layer: CreatorLayer, aspectRatio: number) {
  return layerRenderedSize(layer, CANVAS_HEIGHT * aspectRatio, CANVAS_HEIGHT);
}

function renderedAspect(layer: CreatorLayer, aspectRatio: number) {
  const size = rendered(layer, aspectRatio);
  return size.width / size.height;
}

function footprint(layer: CreatorLayer) {
  const w = Math.abs(layer.width * layer.scale);
  const h = Math.abs(layer.height * layer.scale);
  return { w, h, left: layer.x - w / 2, right: layer.x + w / 2, top: layer.y - h / 2, bottom: layer.y + h / 2 };
}

function covers(layer: CreatorLayer) {
  const f = footprint(layer);
  return f.left <= 1e-6 && f.right >= 1 - 1e-6 && f.top <= 1e-6 && f.bottom >= 1 - 1e-6;
}

function inside(layer: CreatorLayer) {
  const f = footprint(layer);
  return f.left >= -1e-6 && f.right <= 1 + 1e-6 && f.top >= -1e-6 && f.bottom <= 1 + 1e-6;
}

/** A media layer as the app authors one: a box, plus media that fills it. */
function mediaLayer(id: string, geometry: Partial<CreatorLayer>, zIndex = 0): CreatorLayer {
  return {
    ...baseLayerPose(id, zIndex),
    width: 0.4,
    height: 0.4,
    ...geometry,
    type: 'media',
    payload: { mediaUri: 'file:///photograph.jpg', mediaType: 'image', contentFit: 'cover', opacity: 1 },
  };
}

function documentAt(aspectRatio: number, layers: CreatorLayer[]): CreatorDocument {
  const base = aspectRatio === LOOK_DEFAULT_ASPECT_RATIO ? goldenLookFixture() : goldenPosterFixture();
  return {
    ...base,
    canvas: { ...base.canvas, aspectRatio },
    pages: [{ id: 'page_1', layers }],
  };
}

describe('resizeDocumentAspect', () => {
  it('keeps the shape of a fitted photograph when the frame changes', () => {
    // A 4:5 photograph fitted to the full width of a 9:16 frame: width 1, height 0.703125 renders
    // at (0.5625 · H) × (0.703125 · H), which is exactly 4:5.
    const photo = mediaLayer('photo', { x: 0.5, y: 0.5, width: 1, height: 0.703125 });
    const document = documentAt(POSTER_DEFAULT_ASPECT_RATIO, [photo]);

    const moved = resizeDocumentAspect(document, 1).pages[0].layers[0];

    expect(renderedAspect(moved, 1)).toBeCloseTo(0.8, 6);
    // The same shape in real pixels, not merely the same ratio: the photograph is not re-scaled,
    // only the frame around it changed.
    expect(rendered(moved, 1)).toEqual(rendered(photo, POSTER_DEFAULT_ASPECT_RATIO));
  });

  it('leaves a full-bleed background filling the new frame with its artwork unrescaled', () => {
    const background = mediaLayer('background', { x: 0.5, y: 0.5, width: 1, height: 1 });
    const document = documentAt(POSTER_DEFAULT_ASPECT_RATIO, [background]);

    const moved = resizeDocumentAspect(document, 1).pages[0].layers[0];

    expect(covers(moved)).toBe(true);
    // 9:16 → 1:1 keeps the artwork at the same on-canvas size and lets the frame window move
    // inside it, which is what changing a crop means.
    expect(renderedAspect(moved, 1)).toBeCloseTo(renderedAspect(background, POSTER_DEFAULT_ASPECT_RATIO), 6);
    expect(moved.height).toBeCloseTo(1 / POSTER_DEFAULT_ASPECT_RATIO, 6);
  });

  it('nudges an auto-composed object the minimum distance instead of resizing it', () => {
    const sticker = mediaLayer('sticker', { x: 0.9, y: 0.5, width: 0.18, height: 0.1 });
    const document = documentAt(1, [sticker]);
    expect(inside(sticker)).toBe(true);

    const moved = resizeDocumentAspect(document, POSTER_DEFAULT_ASPECT_RATIO).pages[0].layers[0];

    // Its size is the one the layout gave it, moved only by the frame change.
    expect(moved.width).toBeCloseTo(0.18 * (1 / POSTER_DEFAULT_ASPECT_RATIO), 6);
    expect(moved.height).toBeCloseTo(0.1, 9);
    expect(inside(moved)).toBe(true);
    // Only the axis that would have fallen off the frame moves, and only as far as it must.
    expect(moved.x).toBeCloseTo(1 - footprint(moved).w / 2, 6);
    expect(moved.x).toBeLessThan(sticker.x);
    expect(moved.y).toBe(sticker.y);
  });

  it('does not move an object a person placed by hand', () => {
    const placed = mediaLayer('placed', { x: 0.9, y: 0.5, width: 0.18, height: 0.1, manuallyPositioned: true });
    const document = documentAt(1, [placed]);

    const moved = resizeDocumentAspect(document, POSTER_DEFAULT_ASPECT_RATIO).pages[0].layers[0];

    // `manuallyPositioned` already means auto-layout may not silently move this object; a resize
    // does not get to move it either, even though it now sits partly outside the frame.
    expect(moved.x).toBe(placed.x);
    expect(moved.y).toBe(placed.y);
    expect(inside(moved)).toBe(false);
    expect(renderedAspect(moved, POSTER_DEFAULT_ASPECT_RATIO))
      .toBeCloseTo(renderedAspect(placed, 1), 6);
  });

  it('shrinks an auto-composed object uniformly when the new frame is smaller than it outright', () => {
    const band = mediaLayer('band', { x: 0.5, y: 0.5, width: 0.4, height: 0.2 });
    const document = documentAt(CANVAS_ASPECT_MAX, [band]);
    const before = renderedAspect(band, CANVAS_ASPECT_MAX);

    const moved = resizeDocumentAspect(document, POSTER_DEFAULT_ASPECT_RATIO).pages[0].layers[0];

    expect(inside(moved)).toBe(true);
    // Shrinking is uniform: the shape is what survives, not either axis on its own.
    expect(renderedAspect(moved, POSTER_DEFAULT_ASPECT_RATIO)).toBeCloseTo(before, 6);
    expect(moved.x).toBe(0.5);
  });

  it('does not second-guess a bleed the author placed on purpose', () => {
    const bleeding = mediaLayer('bleed', { x: 1, y: 0.5, width: 0.4, height: 0.4 });
    const document = documentAt(POSTER_DEFAULT_ASPECT_RATIO, [bleeding]);

    const moved = resizeDocumentAspect(document, 1).pages[0].layers[0];

    // Still hanging off the right edge, still the same shape and the same centre.
    expect(moved.x).toBe(1);
    expect(moved.y).toBe(0.5);
    expect(moved.height).toBeCloseTo(0.4, 9);
    expect(inside(moved)).toBe(false);
    expect(renderedAspect(moved, 1)).toBeCloseTo(renderedAspect(bleeding, POSTER_DEFAULT_ASPECT_RATIO), 6);
  });

  it('leaves a keyframed motion path and an object pin describing the same thing', () => {
    const target = mediaLayer('target', { x: 0.5, y: 0.5, width: 1, height: 1 });
    const sticker: CreatorLayer = {
      ...mediaLayer('sticker', { x: 0.72, y: 0.28, width: 0.3, height: 0.3 }, 2),
      scale: 1.2,
      rotation: -8,
      pin: { layerId: 'target', anchor: { x: 0.25, y: 0.75 } },
      keyframes: [
        { id: 'k1', layerId: 'sticker', property: 'positionY', timeMs: 0, value: 0.28, easing: 'linear' },
        { id: 'k2', layerId: 'sticker', property: 'scale', timeMs: 1200, value: 1.6, easing: 'ease-out' },
      ],
      timeRange: { startMs: 0, endMs: 2000 },
    };
    const document = documentAt(POSTER_DEFAULT_ASPECT_RATIO, [target, sticker]);

    const moved = resizeDocumentAspect(document, 1).pages[0].layers[1];

    expect(moved.keyframes).toEqual(sticker.keyframes);
    expect(moved.pin).toEqual(sticker.pin);
    expect(moved.timeRange).toEqual(sticker.timeRange);
    // The authored scale is a separate property and is never repurposed to carry a resize.
    expect(moved.scale).toBe(1.2);
    expect(moved.rotation).toBe(-8);
    // The box a pin is anchored to keeps its shape too, so the anchor still names the same spot.
    expect(renderedAspect(moved, 1)).toBeCloseTo(renderedAspect(sticker, POSTER_DEFAULT_ASPECT_RATIO), 6);
  });

  it('re-authorises every page, not just the visible one', () => {
    const base = goldenPosterFixture();
    const document: CreatorDocument = {
      ...base,
      pages: [
        { id: 'page_1', layers: [mediaLayer('a', { x: 0.5, y: 0.5, width: 1, height: 1 })], durationMs: 4000 },
        { id: 'page_2', layers: [mediaLayer('b', { x: 0.5, y: 0.5, width: 0.5, height: 0.25 })], durationMs: 4000 },
      ],
    };

    const resized = resizeDocumentAspect(document, 1);

    // The refit is per-axis by definition, and it reaches both pages: a full-bleed box keeps its
    // width and gains height, an inside box keeps its height and loses width.
    expect(resized.pages[0].layers[0].width).toBe(1);
    expect(resized.pages[0].layers[0].height).toBeCloseTo(1 / POSTER_DEFAULT_ASPECT_RATIO, 6);
    expect(resized.pages[1].layers[0].width).toBeCloseTo(0.5 * POSTER_DEFAULT_ASPECT_RATIO, 6);
    expect(resized.pages[1].layers[0].height).toBe(0.25);
    expect(resized.pages[0].durationMs).toBe(4000);
    expect(resized.pages[1].id).toBe('page_2');
  });

  it('records nothing when the format is already the format', () => {
    const document = goldenLookFixture();
    expect(resizeDocumentAspect(document, LOOK_DEFAULT_ASPECT_RATIO)).toBe(document);
    expect(resizeDocumentAspect(document, LOOK_DEFAULT_ASPECT_RATIO + 1e-9)).toBe(document);
  });

  it('refuses an unusable ratio, and only a ratio inside the canvas bounds is accepted', () => {
    const document = goldenLookFixture();
    for (const ratio of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 0.1, 10]) {
      expect(resizeDocumentAspect(document, ratio)).toBe(document);
    }
    expect(resizeDocumentAspect(document, CANVAS_ASPECT_MIN).canvas.aspectRatio).toBe(CANVAS_ASPECT_MIN);
    expect(resizeDocumentAspect(document, CANVAS_ASPECT_MAX).canvas.aspectRatio).toBe(CANVAS_ASPECT_MAX);
    expect(isSameCanvasFormat(LOOK_DEFAULT_ASPECT_RATIO, 0)).toBe(true);
    expect(isSameCanvasFormat(1, POSTER_DEFAULT_ASPECT_RATIO)).toBe(false);
  });

  it('stays inside the geometry bounds the document schema validates, at the steepest change', () => {
    const background = mediaLayer('background', { x: 0.5, y: 0.5, width: 1, height: 1 });
    const document = documentAt(1, [background]);

    const resized = resizeDocumentAspect(document, CANVAS_ASPECT_MIN);
    const moved = resized.pages[0].layers[0];

    expect(safeValidateDocument(resized).success).toBe(true);
    // A square artwork cannot be stretched into a 0.3 frame while keeping its shape, so coverage
    // wins and the media re-crops. What must never happen is a box the schema rejects.
    expect(covers(moved)).toBe(true);
    expect(moved.width).toBeGreaterThanOrEqual(0.05);
    expect(moved.width).toBeLessThanOrEqual(2);
  });

  it('undoes a format change back to the composition it started from', () => {
    const document = goldenPosterFixture();
    const there = resizeDocumentAspect(document, 1);
    const back = resizeDocumentAspect(there, POSTER_DEFAULT_ASPECT_RATIO);

    expect(back.canvas.aspectRatio).toBe(document.canvas.aspectRatio);
    expect(back.pages[0].layers).toHaveLength(document.pages[0].layers.length);
    back.pages[0].layers.forEach((layer, index) => {
      const authored = document.pages[0].layers[index];
      expect(layer.width).toBeCloseTo(authored.width, 6);
      expect(layer.height).toBeCloseTo(authored.height, 6);
      expect(layer.x).toBeCloseTo(authored.x, 6);
      expect(layer.y).toBeCloseTo(authored.y, 6);
    });
  });
});

describe('the legacy 16:9 poster migration', () => {
  it('re-authors the composition instead of only rewriting the canvas field', () => {
    const stale = documentAt(LEGACY_POSTER_LANDSCAPE_RATIO, [
      mediaLayer('background', { x: 0.5, y: 0.5, width: 1, height: 1 }),
      mediaLayer('cutout', { x: 0.7, y: 0.3, width: 0.3, height: 0.18 }, 2),
    ]);

    const migrated = migrateDocument(stale);

    expect(migrated.canvas.aspectRatio).toBe(POSTER_DEFAULT_ASPECT_RATIO);
    const background = migrated.pages[0].layers[0];
    const cutout = migrated.pages[0].layers[1];

    // Before this change a 16:9 poster was "migrated" by moving the aspect field alone, which
    // rendered every layer in it stretched sideways — a document in a form its author had never
    // drawn.
    expect(covers(background)).toBe(true);
    expect(inside(cutout)).toBe(true);
    // The cutout keeps its own shape across the trip, which is the whole point of authoring a box.
    expect(renderedAspect(cutout, POSTER_DEFAULT_ASPECT_RATIO))
      .toBeCloseTo(renderedAspect(stale.pages[0].layers[1], LEGACY_POSTER_LANDSCAPE_RATIO), 6);
    expect(safeValidateDocument(migrated).success).toBe(true);
  });

  it('leaves an already-correct composition untouched', () => {
    const document = documentAt(POSTER_DEFAULT_ASPECT_RATIO, [
      mediaLayer('background', { x: 0.5, y: 0.5, width: 1, height: 1 }),
      mediaLayer('sticker', { x: 0.5, y: 0.2, width: 0.3, height: 0.2 }, 2),
    ]);

    expect(migrateDocument(document).pages[0].layers).toBe(document.pages[0].layers);
  });
});
