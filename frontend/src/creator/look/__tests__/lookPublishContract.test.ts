import { describe, expect, it } from 'vitest';

import { createEmptyDocument, type CreatorLayer } from '../../core/projectStore/composition';
import {
  serialiseCompositionDocument,
  serialiseToLookPayload,
} from '../../core/projectStore/compositionContract';

// A bare single-media look — the baseline that omits compositionDocument.
const bareMedia = (payload: Record<string, unknown>, layer: Partial<CreatorLayer> = {}): CreatorLayer => ({
  id: 'media_1',
  type: 'media',
  x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0,
  zIndex: 0, locked: false, hidden: false, opacity: 1,
  payload: { mediaUri: 'https://cdn.example.com/p.jpg', mediaType: 'image', contentFit: 'cover', opacity: 1, ...payload },
  ...layer,
} as CreatorLayer);

function lookWith(layer: CreatorLayer) {
  const doc = createEmptyDocument('look');
  doc.pages[0].layers = [layer];
  return doc;
}

describe('Look publish — primary-media authored state keeps compositionDocument', () => {
  it('omits compositionDocument only for a truly bare single-media look', () => {
    const { payload } = serialiseToLookPayload(lookWith(bareMedia({})));
    expect(payload.compositionDocument).toBeUndefined();
    expect(serialiseCompositionDocument(lookWith(bareMedia({})))).toBeUndefined();
  });

  // Each case is an authored field that only survives inside the
  // compositionDocument — omitting it silently drops the edit at publish.
  const authoredMediaCases: Array<[string, Record<string, unknown>]> = [
    ['contentFit fill', { contentFit: 'fill' }],
    ['focal point', { focalPoint: { x: 0.3, y: 0.7 } }],
    ['effect stack', { effects: [{ type: 'filter', id: 'vintage', amount: 1 }] }],
    ['motion effect', { motionEffect: { id: 'handheld', intensity: 1 } }],
    ['grid collage', { gridLayout: { size: 2, introMs: 0 } }],
    ['green screen', { greenScreen: { backgroundUri: 'https://cdn.example.com/bg.jpg', keyColor: '#00ff00', tolerance: 0.4, feather: 2 } }],
    ['speed curve', { speedCurve: { points: [{ id: 'p1', position: 0, speed: 2 }], easing: 'linear' } }],
    ['volume', { volume: 0.5 }],
    ['audio fade in', { fadeInMs: 300 }],
    ['audio fade out', { fadeOutMs: 300 }],
    ['freeze frame', { freezeFrameMs: 400 }],
    ['trim', { trimStartMs: 500 }],
    ['speed', { speed: 2 }],
    ['reversed', { reversed: true }],
  ];
  for (const [label, payload] of authoredMediaCases) {
    it(`includes compositionDocument for media ${label}`, () => {
      const doc = lookWith(bareMedia(payload));
      expect(serialiseToLookPayload(doc).payload.compositionDocument, label).toBeDefined();
      expect(serialiseCompositionDocument(doc), label).toBeDefined();
    });
  }

  const authoredLayerCases: Array<[string, Partial<CreatorLayer>]> = [
    ['mask ref', { maskRef: 'file:///mask.png' }],
    ['time range', { timeRange: { startMs: 0, endMs: 1000 } }],
    ['keyframes', { keyframes: [{ id: 'k1', layerId: 'media_1', property: 'scale' as const, timeMs: 0, value: 1, easing: 'linear' as const }] }],
    ['pin', { pin: { layerId: 'media_1', anchor: { x: 0.5, y: 0.5 } } }],
    ['clip anchor', { clipId: 'media_1' }],
    ['layer opacity', { opacity: 0.8 }],
    ['transform', { x: 0.3 }],
  ];
  for (const [label, layer] of authoredLayerCases) {
    it(`includes compositionDocument for layer ${label}`, () => {
      const doc = lookWith(bareMedia({}, layer));
      expect(serialiseToLookPayload(doc).payload.compositionDocument, label).toBeDefined();
      expect(serialiseCompositionDocument(doc), label).toBeDefined();
    });
  }
});
