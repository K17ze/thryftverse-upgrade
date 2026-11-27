import { describe, expect, it } from 'vitest';
import {
  createEmptyDocument,
  createMediaLayer,
  type CreatorDocument,
  type CreatorLayer,
  type EffectNode,
} from '../../core/projectStore/composition';
import { CURVES_EFFECT_ID, getToneChannels, withToneChannels, applyToneChannelsToAllMediaLayers } from './colorRecipeNodes';
import type { ToneChannels } from './colorRecipeNodes';
import { buildFilterEffectNode, getPresetFilter, withPresetFilter, withPresetAmount } from './filterNode';

// G8 tone curves — persisted as a `curves` recipe node inside a dedicated
// filter EffectNode. These tests pin the upsert/remove semantics and the
// sibling-of-preset composition contract.

const MASTER_S_CURVE: [number, number][] = [[0, 0], [0.5, 0.7], [1, 1]];
const CHANNELS: ToneChannels = { master: MASTER_S_CURVE };

function docWithEffects(effects: EffectNode[]): CreatorDocument {
  const doc = createEmptyDocument('poster');
  const layer = createMediaLayer({ uri: 'https://cdn.example/a.jpg', kind: 'image' });
  doc.pages[0].layers = [{ ...layer, payload: { ...layer.payload, effects } }];
  return doc;
}

describe('withToneChannels', () => {
  it('appends a curves carrier node when channels are set', () => {
    const adjust: EffectNode = { type: 'adjust', exposure: 0.2 };
    const out = withToneChannels([adjust], CHANNELS);
    expect(out).toHaveLength(2);
    const carrier = out[1]!;
    expect(carrier.type).toBe('filter');
    if (carrier.type !== 'filter') return;
    expect(carrier.id).toBe(CURVES_EFFECT_ID);
    expect(carrier.amount).toBe(1);
    expect(carrier.recipe).toEqual([{ type: 'curves', master: MASTER_S_CURVE }]);
    // Input stack untouched.
    expect(out[0]).toBe(adjust);
  });

  it('preserves a preset filter as a sibling — curves compose on top', () => {
    const preset: EffectNode = { type: 'filter', id: 'juno', amount: 0.9 };
    const out = withToneChannels([preset], { r: [[0, 0], [1, 1]], g: [[0, 0], [0.5, 0.4], [1, 1]] });
    expect(out).toHaveLength(2);
    expect(out[0]).toBe(preset);
    const carrier = out[1]!;
    if (carrier.type !== 'filter') throw new Error('expected filter');
    expect(carrier.recipe).toEqual([
      { type: 'curves', r: [[0, 0], [1, 1]], g: [[0, 0], [0.5, 0.4], [1, 1]] },
    ]);
  });

  it('replaces the existing curves node instead of duplicating', () => {
    const first = withToneChannels([], CHANNELS);
    const second = withToneChannels(first, { b: [[0, 0], [1, 0.8]] });
    const carriers = second.filter((n) => n.type === 'filter' && n.id === CURVES_EFFECT_ID);
    expect(carriers).toHaveLength(1);
    const carrier = carriers[0]!;
    if (carrier.type !== 'filter') throw new Error('expected filter');
    expect(carrier.recipe).toEqual([{ type: 'curves', b: [[0, 0], [1, 0.8]] }]);
    expect(getToneChannels(second)).toEqual({ b: [[0, 0], [1, 0.8]] });
  });

  it('removes the carrier when channels are null or empty', () => {
    const withCurves = withToneChannels([], CHANNELS);
    expect(withToneChannels(withCurves, null)).toEqual([]);
    expect(withToneChannels(withCurves, {})).toEqual([]);
    expect(withToneChannels(withCurves, { master: [] })).toEqual([]);
  });

  it('does not mutate the input stack', () => {
    const input: EffectNode[] = [{ type: 'adjust', exposure: 0 }];
    const snapshot = [...input];
    withToneChannels(input, CHANNELS);
    expect(input).toEqual(snapshot);
  });

  it('edits preset intensity and curve order independently of imported LUTs', () => {
    const lut: EffectNode = { type: 'filter', id: 'lut', amount: 1 };
    const grade = withToneChannels([], CHANNELS)[0];
    const preset = buildFilterEffectNode('warm');
    expect(getPresetFilter([grade, lut])).toBeUndefined();
    expect(withPresetFilter([grade, lut], preset)).toEqual([preset, grade, lut]);
    const stack = withPresetAmount([preset, grade, lut], 0.4);
    expect(getPresetFilter(stack)?.amount).toBe(0.4);
    expect(stack[1]).toBe(grade);
    expect(stack[2]).toBe(lut);
    expect(withPresetFilter(stack)).toEqual([grade, lut]);
    const updated = withToneChannels(stack, { b: [[0, 0], [1, 0.8]] });
    expect(updated[2]).toBe(lut);
    expect(getToneChannels(updated)).toEqual({ b: [[0, 0], [1, 0.8]] });
  });
});

describe('getToneChannels', () => {
  it('returns null without a curves carrier', () => {
    expect(getToneChannels([])).toBeNull();
    expect(getToneChannels([{ type: 'filter', id: 'juno', amount: 1 }])).toBeNull();
    expect(getToneChannels([{ type: 'filter', id: CURVES_EFFECT_ID, amount: 1 }])).toBeNull();
  });

  it('round-trips all four channels', () => {
    const channels: ToneChannels = {
      master: [[0, 0], [1, 1]],
      r: [[0, 0], [0.5, 0.6], [1, 1]],
      g: [[0, 0], [1, 0.9]],
      b: [[0, 0.1], [1, 1]],
    };
    const stack = withToneChannels([], channels);
    expect(getToneChannels(stack)).toEqual(channels);
  });
});

describe('applyToneChannelsToAllMediaLayers', () => {
  it('writes channels onto every media layer and skips text layers', () => {
    const doc = createEmptyDocument('poster');
    const mk = (): CreatorLayer => {
      const l = createMediaLayer({ uri: 'https://cdn.example/a.jpg', kind: 'image' });
      return { ...l, payload: { ...l.payload, effects: [] } };
    };
    const text = {
      id: 't1', type: 'text', x: 0.5, y: 0.5, width: 0.4, height: 0.1,
      rotation: 0, scale: 1, zIndex: 2, hidden: false, locked: false,
      opacity: 1, payload: { text: 'hi', fontSize: 20 },
    } as CreatorLayer;
    doc.pages[0].layers = [mk(), mk(), text];
    const out = applyToneChannelsToAllMediaLayers(doc, CHANNELS);
    const media = out.pages[0].layers.filter((l) => l.type === 'media');
    for (const l of media) {
      if (l.type !== 'media') continue;
      expect(getToneChannels(l.payload.effects ?? [])).toEqual(CHANNELS);
    }
    const textLayer = out.pages[0].layers.find((l) => l.type === 'text');
    expect(textLayer).toBe(text);
  });

  it('returns the same document when nothing changes', () => {
    const doc = docWithEffects([]);
    expect(applyToneChannelsToAllMediaLayers(doc, null)).toBe(doc);
  });
});
