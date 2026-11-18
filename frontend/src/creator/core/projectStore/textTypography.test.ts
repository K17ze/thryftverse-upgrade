/**
 * Authored text coordinates in the document.
 *
 * What belongs here: a legacy layer keeps rendering at the size it was made for,
 * a document only opts into explicit typography when it is edited, and bold,
 * italic, spacing and line height survive validation as the fields they are.
 *
 * What used to be here and moved: the case that holds the creator font rail, the
 * preset it writes and the resolver the canvas and exporter run to one face. That
 * is a claim about the catalogue the text feature authors, so it lives in
 * src/__tests__/textFaceParityContract.test.ts, beside the rest of that contract.
 * Keeping it here meant the record layer importing `tools/text/FontRegistry` and
 * `tools/text/textStylePresets` — an edge pointing the wrong way.
 */
import { describe, expect, it } from 'vitest';
import { authorTextTypography, resolveTextTypography } from '../../../../modules/thryft-media-export/src/textTypography';
import { addLayerToPage, createEmptyDocument, updateLayerInPage, CreatorDocumentSchema, type CreatorLayer } from './composition';

const textLayer = (): Extract<CreatorLayer, { type: 'text' }> => ({ id: 'text', type: 'text', x: 0.5, y: 0.5,
  width: 0.8, height: 0.2, scale: 1, rotation: 0, zIndex: 1, locked: false, hidden: false, opacity: 1,
  payload: { text: 'Your words', textStyle: 'clean', textColor: '#ffffff', alignment: 'center', opacity: 1 } });

describe('authored text coordinates', () => {
  it('preserves legacy canvas style and opts into explicit typography on edit', () => {
    const doc = createEmptyDocument('look');
    const legacy = textLayer(); legacy.payload.fontSize = 100;
    doc.pages[0].layers = [legacy];
    expect(resolveTextTypography(legacy.payload, 360).fontSize).toBe(15);
    const moved = updateLayerInPage(doc, 0, 'text', { x: 0.6 });
    expect(moved.pages[0].layers[0].payload).not.toHaveProperty('fontReferenceWidth');
    const edited = updateLayerInPage(moved, 0, 'text', { payload: { ...legacy.payload, fontSize: 24 } });
    const editedLayer = edited.pages[0].layers[0];
    if (editedLayer.type !== 'text') throw new Error('Expected an editable text layer');
    const payload = editedLayer.payload;
    expect(payload).toMatchObject({ fontReferenceWidth: 360, fontSize: 24, fontFamilyId: 'Inter_400Regular' });
    expect(resolveTextTypography(payload, 180).fontSize).toBe(12);
    expect(resolveTextTypography(payload, 1080, 2).fontSize).toBe(144);
    expect(legacy.payload).not.toHaveProperty('fontReferenceWidth');
  });

  it('preserves selected bold/italic face, spacing and line height through document validation', () => {
    const layer = textLayer();
    layer.payload = authorTextTypography({ ...layer.payload, bold: true, italic: true,
      fontSize: 22, lineHeight: 1.6, letterSpacing: 1.5, underline: true });
    const doc = CreatorDocumentSchema.parse(addLayerToPage(createEmptyDocument('look'), 0, layer));
    const persisted = doc.pages[0].layers[0];
    if (persisted.type !== 'text') throw new Error('Expected a persisted text layer');
    const typography = resolveTextTypography(persisted.payload, 720);
    expect(typography).toMatchObject({ fontId: 'Inter_700Bold_Italic', fontSize: 44, letterSpacing: 3, lineHeight: 1.6 });
  });

});
