/**
 * locationTimeStickerExport — the pill with an icon in it is now savable.
 *
 * A location sticker is the same rounded rectangle and the same label as a
 * hashtag, plus one glyph. That glyph was the reason the on-device export
 * refused it, and the reason is now answered: the composer draws it with
 * Ionicons, and the package that renders Ionicons for the interface ships the
 * font file and the name→code-point table. This file proves three things:
 * the pill is drawn from the published numbers, the glyph comes from the same
 * icon set the interface uses, and a clock is formatted by the same call the
 * preview makes. Stand-ins come from `skiaExportHarness.ts`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getIconName } from '../../../theme/iconTokens';

import { exportHarness } from './skiaExportHarness';

const state = exportHarness.state;

vi.mock('react-native', () => exportHarness.reactNative());
vi.mock('../../../../modules/thryft-media-export/src/textFonts', () => exportHarness.textFonts());
// The font file is an asset the bundler resolves; the glyph table is left real,
// because the whole point is that it is the interface's own table.
vi.mock('../../../../modules/thryft-media-export/src/stickerGlyphs', (importOriginal) =>
  exportHarness.stickerGlyphs(importOriginal as () => Promise<Record<string, unknown>>));
vi.mock('react-native-nitro-modules', () => exportHarness.nitro());
vi.mock('expo-file-system', () => exportHarness.fileSystem());
vi.mock('@shopify/react-native-skia', () => exportHarness.skia());

import { jsExportImage } from '../../../../modules/thryft-media-export/src';
import { unsupportedStaticLayers } from '../../../../modules/thryft-media-export/src/imageResources';
import { CHIP_GEOMETRY, CHIP_ROW, CHIP_SCRIM, LOCATION_CHIP, TIME_CHIP } from '../../../../modules/thryft-media-export/src/stickerChipGeometry';
import { STICKER_GLYPH_FACE, stickerGlyphCharacter } from '../../../../modules/thryft-media-export/src/stickerGlyphs';
import { EXPORT_UNIT, posterDocument, stickerLayer, storyIntent } from './skiaExportHarness';
import { imageSaveFailureCopy } from '../mediaExportService';
import { layerTypeLabel } from '../../shared/layerUtils';

/** A 0.8 canvas at a 1080×1350 cap is 1080 wide, so one authored unit is 3 px. */
const UNIT = EXPORT_UNIT;

beforeEach(() => {
  exportHarness.reset();
});

describe('a location sticker in an on-device export', () => {
  it('draws the pin from the same icon set the interface uses, beside the place name', async () => {
    const result = await jsExportImage(JSON.stringify(posterDocument([stickerLayer('location', 'loc_1', { placeName: 'Kyoto' })])), 'page', storyIntent, 'job');

    expect(result.uri).toMatch(/^file:\/\/\/cache\//);
    expect(state.fontRegister).toContain(STICKER_GLYPH_FACE);
    const glyphStyle = state.styles.find((s) => s.fontFamilies?.[0] === STICKER_GLYPH_FACE);
    expect(glyphStyle?.fontSize).toBe(LOCATION_CHIP.glyphSize * UNIT);
    expect(state.texts).toContain(stickerGlyphCharacter(LOCATION_CHIP.glyph));
    expect(state.texts).toContain('Kyoto');
  });

  it('never falls back to a glyph that is not the named one', () => {
    expect(stickerGlyphCharacter(LOCATION_CHIP.glyph)).toBe(String.fromCodePoint(0xF3C5));
    expect(stickerGlyphCharacter('no-such-glyph-anywhere')).toBeNull();
  });

  it('fills the pill and its label with the published scrim colours the composer reads from the theme', async () => {
    await jsExportImage(JSON.stringify(posterDocument([stickerLayer('location', 'loc_1', { placeName: 'Kyoto' })])), 'page', storyIntent, 'job');

    expect(state.rrects.some((r) => r.fill === CHIP_SCRIM.background)).toBe(true);
    const label = state.styles.find((s) => s.fontFamilies?.[0] === CHIP_GEOMETRY.fontId);
    expect(label?.color).toBe(CHIP_SCRIM.text);
  });

  it('honours the floor width the component sets, and reserves the glyph row inside the label', async () => {
    await jsExportImage(JSON.stringify(posterDocument([stickerLayer('location', 'loc_1', { placeName: 'Kyoto' }, 0.2)])), 'page', storyIntent, 'job');

    const pill = state.rrects.find((r) => r.rect.width === LOCATION_CHIP.minWidth * UNIT);
    expect(pill).toBeDefined();
    expect(pill!.rx).toBe(CHIP_GEOMETRY.radius * UNIT);
    const labelWidth = LOCATION_CHIP.minWidth * UNIT - 2 * LOCATION_CHIP.paddingX * UNIT - CHIP_ROW.glyphSize * UNIT - CHIP_ROW.gap * UNIT;
    expect(state.layouts).toContain(labelWidth);
  });

  it('refuses a pin with no place in it, and names the kind it refused', () => {
    const blank = stickerLayer('location', 'loc_2', { placeName: '   ' });
    expect(unsupportedStaticLayers([blank as never]).map((l) => l.id)).toEqual(['loc_2']);
    const copy = imageSaveFailureCopy(
      Object.assign(new Error('refused'), { name: 'ImageExportCapabilityError', cause: 'unsupported_layers', layerTypes: ['location'] }),
      'poster',
    );
    expect(copy).toContain(layerTypeLabel('location', 'poster'));
  });
});

describe('a time sticker in an on-device export', () => {
  const iso = '2026-10-18T15:04:00.000Z';

  it('formats the clock the way the preview formats it, on the same engine', async () => {
    const expected = new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    await jsExportImage(JSON.stringify(posterDocument([stickerLayer('time', 'time_1', { displayTime: iso, format: 'time', textColor: '#f2f2f2' })])), 'page', storyIntent, 'job');

    expect(state.texts).toContain(expected);
    expect(state.texts).toContain(stickerGlyphCharacter(TIME_CHIP.glyph));
  });

  it('draws a date and a date-and-time in the same two forms the preview uses', async () => {
    const dateOnly = new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const both = new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    state.texts.length = 0;
    await jsExportImage(JSON.stringify(posterDocument([
      stickerLayer('time', 'time_2', { displayTime: iso, format: 'date', textColor: '#eeeeee' }),
      stickerLayer('time', 'time_3', { displayTime: iso, format: 'datetime', textColor: '#dddddd' }),
    ])), 'page', storyIntent, 'job');

    expect(state.texts).toContain(dateOnly);
    expect(state.texts).toContain(both);
  });

  it('uses the payload colours, and the published scrim when the payload carries no background', async () => {
    await jsExportImage(JSON.stringify(posterDocument([
      stickerLayer('time', 'time_4', { displayTime: iso, format: 'time', textColor: '#112233', backgroundColor: '#445566' }),
    ])), 'page', storyIntent, 'job');

    expect(state.rrects.some((r) => r.fill === '#445566')).toBe(true);
    expect(state.styles.some((s) => s.color === '#112233')).toBe(true);

    state.rrects.length = 0;
    await jsExportImage(JSON.stringify(posterDocument([
      stickerLayer('time', 'time_5', { displayTime: iso, format: 'time', textColor: '#abcdef' }),
    ])), 'page', storyIntent, 'job');

    expect(state.rrects.some((r) => r.fill === TIME_CHIP.backgroundFallback)).toBe(true);
    expect(state.styles.some((s) => s.color === '#abcdef')).toBe(true);
  });

  it('refuses a clock whose time cannot be read, instead of writing the words Invalid Date', () => {
    const broken = stickerLayer('time', 'time_6', { displayTime: 'not-a-time', format: 'time', textColor: '#ffffff' });
    expect(unsupportedStaticLayers([broken as never]).map((l) => l.id)).toEqual(['time_6']);
    const copy = imageSaveFailureCopy(
      Object.assign(new Error('refused'), { name: 'ImageExportCapabilityError', cause: 'unsupported_layers', layerTypes: ['time'] }),
      'poster',
    );
    expect(copy).toContain(layerTypeLabel('time', 'poster'));
  });
});

describe('the icon face is loaded only when a pill needs one', () => {
  it('does not ask for an icon font for a frame that has none', async () => {
    await jsExportImage(JSON.stringify(posterDocument([
      stickerLayer('hashtag', 'tag_1', { tag: 'trailjacket', backgroundColor: '#101010', textColor: '#fafafa' }),
    ])), 'page', storyIntent, 'job');

    expect(state.fontRegister).toContain(CHIP_GEOMETRY.fontId);
    expect(state.fontRegister).not.toContain(STICKER_GLYPH_FACE);
  });

  it('keeps the icon out of the label metrics, and the label tracking out of the icon', async () => {
    await jsExportImage(JSON.stringify(posterDocument([stickerLayer('location', 'loc_3', { placeName: 'Osaka' })])), 'page', storyIntent, 'job');

    const glyph = state.styles.find((s) => s.fontFamilies?.[0] === STICKER_GLYPH_FACE);
    const label = state.styles.find((s) => s.fontFamilies?.[0] === CHIP_GEOMETRY.fontId);
    expect(glyph?.letterSpacing).toBe(0);
    // The label carries no tracking either: `LocationLayerContent.tsx:24` and `TimeLayerContent.tsx:30`
    // name a family and a size and no letter spacing, so the export draws the words the same way.
    expect(label?.letterSpacing).toBe(0);
    expect(label?.heightMultiplier).toBeCloseTo(CHIP_GEOMETRY.lineHeight / CHIP_GEOMETRY.fontSize, 6);
  });

  it('the export refuses a glyph name the installed icon set does not have', () => {
    // The gate asks the geometry module; the renderer checks the glyph table.
    // A name that is not in the table is a refusal, not a substitute mark.
    const source = readFileSync(fileURLToPath(new URL('../../canvas/layers/LocationLayerContent.tsx', import.meta.url)), 'utf8');
    expect(source).toContain('concept="location"');
    expect(stickerGlyphCharacter(getIconName('location'))).not.toBeNull();
    expect(stickerGlyphCharacter('not-a-glyph')).toBeNull();
  });
});
