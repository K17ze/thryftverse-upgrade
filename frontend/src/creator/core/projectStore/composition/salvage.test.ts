import { describe, expect, it } from 'vitest';

import { createEmptyDocument } from './operations';
import { parseCreatorDocument } from './salvage';
import { LATEST_DOCUMENT_VERSION } from './migrations';
import type { CreatorLayer } from './layers';

function mediaLayer(id: string, mediaUri = 'file:///photo.jpg'): CreatorLayer {
  return {
    type: 'media',
    id,
    x: 0.5,
    y: 0.5,
    width: 1,
    height: 1,
    scale: 1,
    rotation: 0,
    zIndex: 0,
    locked: false,
    hidden: false,
    opacity: 1,
    payload: { mediaUri, mediaType: 'image', contentFit: 'cover', opacity: 1 },
  } as CreatorLayer;
}

describe('parseCreatorDocument', () => {
  it('returns success for a well-formed document', () => {
    const doc = createEmptyDocument('look');
    doc.pages[0].layers.push(mediaLayer('m1'));
    const result = parseCreatorDocument(JSON.parse(JSON.stringify(doc)));
    expect(result.status).toBe('success');
    expect(result.document).toEqual(doc);
    expect(result.droppedLayerCount).toBe(0);
  });

  it('fails on non-object input', () => {
    expect(parseCreatorDocument(null).status).toBe('failed');
    expect(parseCreatorDocument('{broken').status).toBe('failed');
    expect(parseCreatorDocument(42).status).toBe('failed');
  });

  it('salvages valid layers when one layer is corrupt', () => {
    const doc = createEmptyDocument('look');
    doc.pages[0].layers.push(mediaLayer('good'), mediaLayer('bad') );
    const raw = JSON.parse(JSON.stringify(doc));
    // Corrupt the second layer: payload.mediaUri must be a string.
    raw.pages[0].layers[1].payload.mediaUri = 12345;
    const result = parseCreatorDocument(raw);
    expect(result.status).toBe('partial');
    expect(result.droppedLayerCount).toBe(1);
    expect(result.document!.pages[0].layers).toHaveLength(1);
    expect(result.document!.pages[0].layers[0].id).toBe('good');
  });

  it('drops an unknown layer type but keeps the page', () => {
    const doc = createEmptyDocument('look');
    doc.pages[0].layers.push(mediaLayer('m1'));
    const raw = JSON.parse(JSON.stringify(doc));
    // A layer written by a future build with a new type string.
    raw.pages[0].layers.push({
      ...mediaLayer('future'),
      type: 'hologram',
      payload: { whatever: true },
    });
    const result = parseCreatorDocument(raw);
    expect(result.status).toBe('partial');
    expect(result.document!.pages[0].layers.map((l) => l.id)).toEqual(['m1']);
  });

  it('drops a page whose envelope is corrupt while keeping valid pages', () => {
    const doc = createEmptyDocument('poster');
    doc.pages.push({ id: 'page_2', layers: [mediaLayer('m2')] });
    const raw = JSON.parse(JSON.stringify(doc));
    raw.pages[0] = { layers: 'not-an-array' }; // missing id
    const result = parseCreatorDocument(raw);
    expect(result.status).toBe('partial');
    expect(result.droppedPageCount).toBe(1);
    expect(result.document!.pages).toHaveLength(1);
    expect(result.document!.pages[0].id).toBe('page_2');
  });

  it('recovers a page when only an optional field is invalid', () => {
    const doc = createEmptyDocument('look');
    doc.pages[0].layers.push(mediaLayer('m1'));
    const raw = JSON.parse(JSON.stringify(doc));
    raw.pages[0].durationMs = 'thirty'; // invalid type
    const result = parseCreatorDocument(raw);
    expect(result.status).toBe('partial');
    expect(result.droppedPageCount).toBe(0);
    expect(result.document!.pages[0].durationMs).toBeUndefined();
    expect(result.document!.pages[0].layers).toHaveLength(1);
  });

  it('fails when no page survives salvage', () => {
    const doc = createEmptyDocument('look');
    const raw = JSON.parse(JSON.stringify(doc));
    raw.pages = [{ nope: true }];
    const result = parseCreatorDocument(raw);
    expect(result.status).toBe('failed');
    expect(result.document).toBeUndefined();
  });

  it('fails when the envelope itself is corrupt rather than guessing metadata', () => {
    const doc = createEmptyDocument('look');
    const raw = JSON.parse(JSON.stringify(doc));
    // visibility is integrity-critical — a corrupt value must not be
    // defaulted to 'public'.
    raw.metadata.visibility = 'everyone';
    const result = parseCreatorDocument(raw);
    expect(result.status).toBe('failed');
    expect(result.document).toBeUndefined();
  });

  it('reports version_mismatch for a newer document that still parses', () => {
    const doc = createEmptyDocument('look');
    const raw = JSON.parse(JSON.stringify(doc));
    raw.version = LATEST_DOCUMENT_VERSION + 1;
    const result = parseCreatorDocument(raw);
    expect(result.status).toBe('version_mismatch');
    expect(result.document).toBeDefined();
  });

  it('reports version_mismatch with a salvaged doc for a corrupt newer document', () => {
    const doc = createEmptyDocument('look');
    doc.pages[0].layers.push(mediaLayer('m1'), mediaLayer('m2'));
    const raw = JSON.parse(JSON.stringify(doc));
    raw.version = LATEST_DOCUMENT_VERSION + 1;
    raw.pages[0].layers[1] = { garbage: true };
    const result = parseCreatorDocument(raw);
    expect(result.status).toBe('version_mismatch');
    expect(result.document!.pages[0].layers.map((l) => l.id)).toEqual(['m1']);
    expect(result.droppedLayerCount).toBe(1);
  });

  it('caps salvaged pages at the document maximum', () => {
    const doc = createEmptyDocument('look');
    const raw = JSON.parse(JSON.stringify(doc));
    raw.pages = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, layers: [] }));
    // Force strict failure another way so salvage runs: 12 pages already
    // exceeds max(10), so strict parse fails and salvage truncates.
    const result = parseCreatorDocument(raw);
    expect(result.status).toBe('partial');
    expect(result.document!.pages).toHaveLength(10);
    expect(result.droppedPageCount).toBe(2);
  });
});

describe('recipe lut node persistence', () => {
  // Registry (ai:) effects bake inline 3-D LUT tables onto the filter
  // node's recipe. Before the `lut` RecipeNodeSchema variant existed the
  // whole media layer dropped in salvage — the authored grade vanished.
  it('keeps a media layer whose filter recipe carries a lut node', () => {
    const doc = createEmptyDocument('look');
    const layer = mediaLayer('lut_layer');
    (layer.payload as Record<string, unknown>).effects = [{
      type: 'filter',
      id: 'ai:ludwig',
      amount: 1,
      recipe: [
        { type: 'lut', size: 33, data: 'QUJD' },
        { type: 'adjust', saturation: 0.12 },
      ],
    }];
    doc.pages[0].layers.push(layer);
    const result = parseCreatorDocument(JSON.parse(JSON.stringify(doc)));
    expect(result.status).toBe('success');
    expect(result.droppedLayerCount).toBe(0);
    const restored = result.document!.pages[0].layers[0]!;
    expect((restored.payload as Record<string, unknown>).effects).toMatchObject([{
      type: 'filter',
      id: 'ai:ludwig',
      recipe: [
        { type: 'lut', size: 33, data: 'QUJD' },
        { type: 'adjust', saturation: 0.12 },
      ],
    }]);
  });

  it('keeps a media layer whose lut node is malformed — per-field salvage drops only the bad field', () => {
    // Contract change (G-13): salvage is now per-field, not per-layer.
    // A malformed optional `effects` entry no longer drops the whole
    // media layer — the corrupt field is excised and the report names
    // the layer and field that were lost.
    const doc = createEmptyDocument('look');
    const layer = mediaLayer('bad_lut');
    (layer.payload as Record<string, unknown>).effects = [{
      type: 'filter',
      id: 'ai:ludwig',
      amount: 1,
      recipe: [{ type: 'lut', size: 1.5, data: '' }],
    }];
    doc.pages[0].layers.push(layer, mediaLayer('good'));
    const result = parseCreatorDocument(JSON.parse(JSON.stringify(doc)));
    expect(result.status).toBe('partial');
    expect(result.droppedLayerCount).toBe(0);
    const ids = result.document!.pages[0].layers.map((l) => l.id);
    expect(ids).toEqual(['bad_lut', 'good']);
    const restored = result.document!.pages[0].layers[0]!;
    // However deep the excision went, no malformed lut node survives —
    // the effect entry is gone or its recipe was emptied.
    const effects = ((restored.payload as Record<string, unknown>).effects ?? []) as {
      recipe?: unknown[];
    }[];
    expect(effects.every((e) => !e.recipe || e.recipe.length === 0)).toBe(true);
    // The report names WHICH layer and field were dropped.
    const detail = result.droppedDetails.find((d) => d.layerId === 'bad_lut');
    expect(detail).toBeDefined();
    expect(detail!.layerType).toBe('media');
    expect(detail!.loss).toContain('effects');
  });
});
