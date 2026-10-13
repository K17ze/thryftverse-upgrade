import { describe, expect, it } from 'vitest';
import { authorTextTypography, resolveTextTypography } from '../../../../modules/thryft-media-export/src/textTypography';
import { addLayerToPage, createEmptyDocument, updateLayerInPage, CreatorDocumentSchema, type CreatorLayer } from './composition';
import { CURATED_FONTS } from '../../tools/text/FontRegistry';
import { TEXT_STYLE_PRESETS } from '../../tools/text/textStylePresets';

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

  it('uses the same selected face in the chooser, inline editor and canvas/export resolver', () => {
    for (const font of CURATED_FONTS) {
      const preset = TEXT_STYLE_PRESETS.find(p => p.id === font.id)!;
      const resolved = resolveTextTypography(authorTextTypography({ textStyle: font.id }), 360);
      expect(font.family).toBe(resolved.fontId);
      expect(preset.fontFamily).toBe(resolved.fontId);
      expect(font.lineHeightMultiplier).toBe(resolved.lineHeight);
    }
  });
});
