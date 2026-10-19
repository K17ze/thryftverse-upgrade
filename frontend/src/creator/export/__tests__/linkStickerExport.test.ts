/**
 * linkStickerExport — a link pill saves with the words the person typed.
 *
 * `LinkLayerContent.tsx` composes this sticker the same way the location and
 * time pills are composed: a glyph, a gap, a line of text, a rounded
 * background. Two things differ, and both matter enough to test. The inset is
 * wider - `paddingHorizontal: Space.md`, `paddingVertical: Space.smMd`,
 * `minWidth: 120` - so the inset belongs to the kind and not to the family, and
 * the label is `payload.ctaText`, which the document stores
 * (`composition/layers.ts:309-314`, default `Link`, at most 40 characters): the
 * export writes what the person wrote, never a label it invented. An empty CTA
 * is allowed by the schema, so it is a state the export has to answer.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { exportHarness } from './skiaExportHarness';

const state = exportHarness.state;

vi.mock('react-native', () => exportHarness.reactNative());
vi.mock('../../../../modules/thryft-media-export/src/textFonts', () => exportHarness.textFonts());
vi.mock('../../../../modules/thryft-media-export/src/stickerGlyphs', (importOriginal) =>
  exportHarness.stickerGlyphs(importOriginal as () => Promise<Record<string, unknown>>));
vi.mock('react-native-nitro-modules', () => exportHarness.nitro());
vi.mock('expo-file-system', () => exportHarness.fileSystem());
vi.mock('@shopify/react-native-skia', () => exportHarness.skia());

import { jsExportImage } from '../../../../modules/thryft-media-export/src';
import { canRenderStaticLayers, unsupportedStaticLayers } from '../../../../modules/thryft-media-export/src/imageResources';
import { CHIP_GEOMETRY, CHIP_ROW, LINK_CHIP } from '../../../../modules/thryft-media-export/src/stickerChipGeometry';
import { STICKER_GLYPH_FACE, stickerGlyphCharacter } from '../../../../modules/thryft-media-export/src/stickerGlyphs';
import { EXPORT_UNIT, posterDocument, stickerLayer, storyIntent } from './skiaExportHarness';
import { imageSaveFailureCopy } from '../mediaExportService';
import { layerTypeLabel } from '../../shared/layerUtils';

const UNIT = EXPORT_UNIT;
const link = (payload: Record<string, unknown>, width = 0.25) =>
  stickerLayer('link', 'link_1', { url: 'https://thryft.example/jacket', ctaText: 'Shop the jacket', backgroundColor: '#C9A46A', textColor: '#FFFFFF', ...payload }, width);

beforeEach(() => {
  exportHarness.reset();
});

describe('a link sticker in an on-device export', () => {
  it('draws the chain and the call to action the document carries', async () => {
    const result = await jsExportImage(JSON.stringify(posterDocument([link({})])), 'page', storyIntent, 'job');

    expect(result.uri).toMatch(/^file:\/\/\/cache\//);
    expect(state.texts).toContain('Shop the jacket');
    expect(state.texts).toContain(stickerGlyphCharacter(LINK_CHIP.glyph));
    expect(state.fontRegister).toContain(STICKER_GLYPH_FACE);
  });

  it('takes its inset and its floor width from its own component, not from the other pills', async () => {
    // The composed View is wider inset than the hashtag, location and time pills:
    // Space.md / Space.smMd against their Space.smMd / Space.sm.
    expect(LINK_CHIP.paddingX).toBeGreaterThan(CHIP_GEOMETRY.paddingX);
    expect(LINK_CHIP.paddingY).toBeGreaterThan(CHIP_GEOMETRY.paddingY);

    await jsExportImage(JSON.stringify(posterDocument([link({}, 0.18)])), 'page', storyIntent, 'job');

    const pill = state.rrects.find((r) => r.rect.width === LINK_CHIP.minWidth * UNIT);
    expect(pill).toBeDefined();
    expect(pill!.rx).toBe(CHIP_GEOMETRY.radius * UNIT);
    const labelWidth = LINK_CHIP.minWidth * UNIT - 2 * LINK_CHIP.paddingX * UNIT - CHIP_ROW.glyphSize * UNIT - CHIP_ROW.gap * UNIT;
    expect(state.layouts).toContain(labelWidth);
    const glyphStyle = state.styles.find((s) => s.fontFamilies?.[0] === STICKER_GLYPH_FACE);
    expect(glyphStyle?.fontSize).toBe(LINK_CHIP.glyphSize * UNIT);
  });

  it('paints the sticker background and text colours the document carries, which is what the preview paints', async () => {
    await jsExportImage(JSON.stringify(posterDocument([link({ backgroundColor: '#1c1c1c', textColor: '#e8e8e8' })])), 'page', storyIntent, 'job');

    expect(state.rrects.some((r) => r.fill === '#1c1c1c')).toBe(true);
    const label = state.styles.find((s) => s.fontFamilies?.[0] === CHIP_GEOMETRY.fontId);
    expect(label?.color).toBe('#e8e8e8');
  });

  it('no longer refuses the kind, so a frame with a link can be offered for saving', () => {
    expect(unsupportedStaticLayers([link({}) as never])).toEqual([]);
    expect(canRenderStaticLayers([link({}) as never])).toBe(true);
  });

  it('refuses a link whose call to action is blank, and names the kind it refused', () => {
    // `ctaText` may be an empty string under `layers.ts:311`, so this is a
    // document the app can hold, not a hypothetical one.
    const blank = stickerLayer('link', 'link_2', { url: 'https://thryft.example', ctaText: '   ', backgroundColor: '#C9A46A', textColor: '#FFFFFF' });
    expect(unsupportedStaticLayers([blank as never]).map((l) => l.id)).toEqual(['link_2']);
    const copy = imageSaveFailureCopy(
      Object.assign(new Error('refused'), { name: 'ImageExportCapabilityError', cause: 'unsupported_layers', layerTypes: ['link'] }),
      'poster',
    );
    expect(copy).toContain(layerTypeLabel('link', 'poster'));
  });

  it('does not let an invisible blank link block the export', () => {
    const hiddenBlank = { ...stickerLayer('link', 'link_3', { url: 'https://thryft.example', ctaText: '' }), hidden: true };
    expect(unsupportedStaticLayers([hiddenBlank as never])).toEqual([]);
  });

  it('exports a frame that carries a link beside a hashtag and a pin', async () => {
    const layers = [
      link({}),
      stickerLayer('hashtag', 'tag_1', { tag: 'trailjacket', backgroundColor: '#101010', textColor: '#fafafa' }, 0.3),
      stickerLayer('location', 'loc_1', { placeName: 'Kyoto' }),
    ];
    const result = await jsExportImage(JSON.stringify(posterDocument(layers)), 'page', storyIntent, 'job');

    expect(result.uri).toMatch(/^file:\/\/\/cache\//);
    expect(state.texts).toContain('Shop the jacket');
    expect(state.texts).toContain('#trailjacket');
    expect(state.texts).toContain('Kyoto');
    // Three pills that carry a glyph share one face: nothing else is registered,
    // and no glyph-only face is invented for an individual kind.
    expect([...new Set(state.fontRegister)].sort()).toEqual([CHIP_GEOMETRY.fontId, STICKER_GLYPH_FACE].sort());
  });
});
