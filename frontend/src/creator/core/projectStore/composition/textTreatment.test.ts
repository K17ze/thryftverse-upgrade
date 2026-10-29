/**
 * textTreatment / textAnimation payload contract — schema round-trip and
 * salvage behaviour for the composed text treatment catalog (T2).
 *
 * `textTreatment` is a distinct field from the legacy `textEffect` enum:
 * the legacy values keep their stroke/shadow migration, and the catalog
 * ids live on their own field so the two never collide. The `.catch`
 * on both fields exists so a document written by a newer build (a
 * treatment id this build does not know) keeps its text layer instead of
 * dropping it in salvage — the text renders, the unknown effect doesn't.
 */
import { describe, expect, it } from 'vitest';

import { createEmptyDocument } from './operations';
import { parseCreatorDocument } from './salvage';
import { CreatorLayerSchema } from './layers';
import { TEXT_ANIMATION_IDS, TEXT_TREATMENT_IDS } from '../../../../../modules/thryft-media-export/src/textTreatments';
import type { CreatorLayer } from './layers';

function textLayer(id: string, payload: Record<string, unknown> = {}): CreatorLayer {
  return {
    type: 'text',
    id,
    x: 0.5,
    y: 0.5,
    width: 0.6,
    height: 0.12,
    scale: 1,
    rotation: 0,
    zIndex: 0,
    locked: false,
    hidden: false,
    opacity: 1,
    payload: { text: 'Hello', ...payload },
  } as CreatorLayer;
}

describe('textTreatment payload schema', () => {
  it.each([...TEXT_TREATMENT_IDS])('accepts treatment id %s and round-trips it', (treatment) => {
    const parsed = CreatorLayerSchema.safeParse(textLayer('t1', { textTreatment: treatment }));
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.type === 'text') {
      expect(parsed.data.payload.textTreatment).toBe(treatment);
    }
  });

  it('keeps textTreatment through a JSON serialize/parse round-trip', () => {
    const layer = textLayer('t1', { textTreatment: 'extrude', textAnimation: 'karaoke' });
    const raw = JSON.parse(JSON.stringify(layer));
    const parsed = CreatorLayerSchema.safeParse(raw);
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.type === 'text') {
      expect(parsed.data.payload.textTreatment).toBe('extrude');
      expect(parsed.data.payload.textAnimation).toBe('karaoke');
    }
  });

  it('does not collide with the legacy textEffect enum', () => {
    // A document may carry both: the legacy mirror keeps its value and the
    // treatment keeps its own — the fields are independent.
    const parsed = CreatorLayerSchema.safeParse(
      textLayer('t1', { textEffect: 'neon', textTreatment: 'chromatic' }),
    );
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.type === 'text') {
      expect(parsed.data.payload.textEffect).toBe('neon');
      expect(parsed.data.payload.textTreatment).toBe('chromatic');
    }
  });

  it('omits an unknown treatment id but keeps the layer — forward compatibility', () => {
    const parsed = CreatorLayerSchema.safeParse(
      textLayer('t1', { textTreatment: 'iridescent-shimmer' }),
    );
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.type === 'text') {
      expect(parsed.data.payload.textTreatment).toBeUndefined();
      expect(parsed.data.payload.text).toBe('Hello');
    }
  });
});

describe('textAnimation payload schema', () => {
  it.each([...TEXT_ANIMATION_IDS])('accepts animation id %s', (animation) => {
    const parsed = CreatorLayerSchema.safeParse(textLayer('t1', { textAnimation: animation }));
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.type === 'text') {
      expect(parsed.data.payload.textAnimation).toBe(animation);
    }
  });

  it('degrades an unknown animation id rather than dropping the layer', () => {
    const parsed = CreatorLayerSchema.safeParse(textLayer('t1', { textAnimation: 'explode' }));
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.type === 'text') {
      expect(parsed.data.payload.textAnimation).toBeUndefined();
    }
  });
});

describe('salvage', () => {
  it('a layer whose treatment this build does not know survives salvage', () => {
    const doc = createEmptyDocument('look');
    doc.pages[0].layers.push(textLayer('t1', { textTreatment: 'future-fx' }));
    const raw = JSON.parse(JSON.stringify(doc));
    const result = parseCreatorDocument(raw);
    expect(result.status).toBe('success');
    const layer = result.document!.pages[0].layers[0];
    expect(layer.type).toBe('text');
    if (layer.type === 'text') {
      expect(layer.payload.text).toBe('Hello');
      expect(layer.payload.textTreatment).toBeUndefined();
    }
  });

  it('a layer carrying a valid treatment survives salvage intact', () => {
    const doc = createEmptyDocument('look');
    doc.pages[0].layers.push(textLayer('t1', { textTreatment: 'block', textAnimation: 'wave' }));
    const raw = JSON.parse(JSON.stringify(doc));
    const result = parseCreatorDocument(raw);
    expect(result.status).toBe('success');
    const layer = result.document!.pages[0].layers[0];
    if (layer.type === 'text') {
      expect(layer.payload.textTreatment).toBe('block');
      expect(layer.payload.textAnimation).toBe('wave');
    }
  });
});
