import { describe, expect, it } from 'vitest';
import {
  createEmptyDocument,
  createMediaLayer,
  type CreatorDocument,
  type CreatorLayer,
  type EffectNode,
} from '../../core/projectStore/composition';
import {
  applyAdjustToAllMediaLayers,
  applyAiEffectToAllMediaLayers,
  applyEffectsStackToAllMediaLayers,
  applyFilterToAllMediaLayers,
} from './effectBatchOps';

// G9 "apply to all" — the batch form of the single-layer effect handlers in
// usePosterEffects/useLookEffects. These tests pin the per-layer semantics:
// filter presets replace the whole filter stack, ai: effects replace only
// prior ai: filters, adjust merges per layer.

function docWithLayers(layers: CreatorLayer[]): CreatorDocument {
  const doc = createEmptyDocument('poster');
  doc.pages[0].layers = layers;
  return doc;
}

function mediaWithEffects(effects: EffectNode[]): CreatorLayer {
  const layer = createMediaLayer({ uri: 'https://cdn.example/a.jpg', kind: 'image' });
  return { ...layer, payload: { ...layer.payload, effects } };
}

const FILTER_A: EffectNode = { type: 'filter', id: 'vivid', amount: 1 };
const FILTER_AI: EffectNode = { type: 'filter', id: 'ai:glow', amount: 0.8 };
const ADJUST_EXISTING: EffectNode = { type: 'adjust', exposure: 0.5, contrast: -0.2 };
const TEXT_LAYER = {
  id: 'txt1',
  type: 'text',
  x: 0.5,
  y: 0.5,
  width: 0.4,
  height: 0.1,
  rotation: 0,
  scale: 1,
  zIndex: 2,
  hidden: false,
  locked: false,
  opacity: 1,
  payload: { text: 'hello', fontSize: 42 },
} as CreatorLayer;

describe('applyFilterToAllMediaLayers', () => {
  it('replaces every filter node on every media layer, preserving adjust', () => {
    const doc = docWithLayers([
      mediaWithEffects([FILTER_A, ADJUST_EXISTING]),
      mediaWithEffects([FILTER_AI]),
      mediaWithEffects([]),
      TEXT_LAYER,
    ]);
    const out = applyFilterToAllMediaLayers(doc, 'mono');
    const layers = out.pages[0].layers;
    const fx = (i: number) =>
      (layers[i] as Extract<CreatorLayer, { type: 'media' }>).payload.effects;

    // Layer 0: old filter + ai filter gone, adjust kept, preset appended.
    expect(fx(0)).toEqual([
      ADJUST_EXISTING,
      expect.objectContaining({ type: 'filter', id: 'mono' }),
    ]);
    // Layer 1: ai filter replaced by preset.
    expect(fx(1)).toEqual([
      expect.objectContaining({ type: 'filter', id: 'mono' }),
    ]);
    // Layer 2: empty stack gains the preset.
    expect(fx(2)).toEqual([
      expect.objectContaining({ type: 'filter', id: 'mono' }),
    ]);
    // Non-media layer untouched (same reference — mapMediaLayers skips it).
    expect(layers[3]).toBe(TEXT_LAYER);
  });

  it('returns the identical document when no media layers exist', () => {
    const doc = docWithLayers([TEXT_LAYER]);
    expect(applyFilterToAllMediaLayers(doc, 'mono')).toBe(doc);
  });
});

describe('applyAiEffectToAllMediaLayers', () => {
  it('drops only prior ai: filters; regular filter and adjust survive', () => {
    const doc = docWithLayers([
      mediaWithEffects([FILTER_A, FILTER_AI, ADJUST_EXISTING]),
      mediaWithEffects([FILTER_A]),
    ]);
    const out = applyAiEffectToAllMediaLayers(doc, 'glow', 0.5);
    const fx = (i: number) =>
      (out.pages[0].layers[i] as Extract<CreatorLayer, { type: 'media' }>).payload.effects;

    expect(fx(0)).toEqual([
      FILTER_A,
      ADJUST_EXISTING,
      expect.objectContaining({ type: 'filter', id: 'ai:glow', amount: 0.5 }),
    ]);
    // Layer without an ai: filter keeps its regular filter and gains the ai node.
    expect(fx(1)).toEqual([
      FILTER_A,
      expect.objectContaining({ type: 'filter', id: 'ai:glow' }),
    ]);
  });
});

describe('applyAdjustToAllMediaLayers', () => {
  it('merges the patch onto each layer’s own adjust node', () => {
    const doc = docWithLayers([
      mediaWithEffects([ADJUST_EXISTING, FILTER_A]),
      mediaWithEffects([]),
    ]);
    const out = applyAdjustToAllMediaLayers(doc, { saturation: 0.4 });
    const fx = (i: number) =>
      (out.pages[0].layers[i] as Extract<CreatorLayer, { type: 'media' }>).payload.effects;

    // Layer 0: existing fields kept, patch field added, filter preserved.
    expect(fx(0)).toEqual([
      FILTER_A,
      { type: 'adjust', exposure: 0.5, contrast: -0.2, saturation: 0.4 },
    ]);
    // Layer 1: no adjust node → gains one with just the patch fields.
    expect(fx(1)).toEqual([
      { type: 'adjust', saturation: 0.4 },
    ]);
  });

  it('does not write a type field from the patch', () => {
    const doc = docWithLayers([mediaWithEffects([])]);
    const out = applyAdjustToAllMediaLayers(doc, { exposure: 0.1 });
    const fx = (out.pages[0].layers[0] as Extract<CreatorLayer, { type: 'media' }>).payload.effects;
    expect(fx?.[0]).toMatchObject({ type: 'adjust', exposure: 0.1 });
  });
});

describe('applyEffectsStackToAllMediaLayers', () => {
  it('copies the source stack to every media layer verbatim', () => {
    const source = mediaWithEffects([FILTER_A, ADJUST_EXISTING]);
    const doc = docWithLayers([
      source,
      mediaWithEffects([FILTER_AI]),
      mediaWithEffects([]),
      TEXT_LAYER,
    ]);
    const out = applyEffectsStackToAllMediaLayers(doc, source.id);
    const fx = (i: number) =>
      (out.pages[0].layers[i] as Extract<CreatorLayer, { type: 'media' }>).payload.effects;

    const expected = [FILTER_A, ADJUST_EXISTING];
    expect(fx(0)).toEqual(expected);
    expect(fx(1)).toEqual(expected);
    expect(fx(2)).toEqual(expected);
    expect(out.pages[0].layers[3]).toBe(TEXT_LAYER);
  });

  it('returns the identical document with fewer than two media layers', () => {
    const only = mediaWithEffects([FILTER_A]);
    const doc = docWithLayers([only, TEXT_LAYER]);
    expect(applyEffectsStackToAllMediaLayers(doc, only.id)).toBe(doc);
  });

  it('returns the identical document for an unknown source id', () => {
    const doc = docWithLayers([
      mediaWithEffects([FILTER_A]),
      mediaWithEffects([]),
    ]);
    expect(applyEffectsStackToAllMediaLayers(doc, 'nope')).toBe(doc);
  });
});
