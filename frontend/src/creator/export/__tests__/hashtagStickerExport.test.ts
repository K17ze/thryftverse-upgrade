/**
 * hashtagStickerExport — a hashtag sticker is now an object the app can save.
 *
 * Until this file existed, `imageResources.ts` refused every poster sticker, so
 * a frame carrying a hashtag could be published (the server draws it) and could
 * not be saved to the camera roll. A hashtag is a rounded rectangle and one
 * line of text, which the on-device renderer already knows how to draw; the
 * refusal was a table entry, not a limit.
 *
 * These tests run the real Skia exporter against a stubbed Skia, so what they
 * assert are the numbers the exporter asked Skia for — the corner radius, the
 * label, the width the label was laid out to — because a picture of the result
 * needs a device and there is no device here. The stand-ins live in
 * `skiaExportHarness.ts`, shared with the other sticker tests.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { exportHarness } from './skiaExportHarness';

const state = exportHarness.state;

vi.mock('react-native', () => exportHarness.reactNative());
vi.mock('../../../../modules/thryft-media-export/src/textFonts', () => exportHarness.textFonts());
vi.mock('react-native-nitro-modules', () => exportHarness.nitro());
vi.mock('expo-file-system', () => exportHarness.fileSystem());
vi.mock('@shopify/react-native-skia', () => exportHarness.skia());

import { jsExportImage } from '../../../../modules/thryft-media-export/src';
import { canRenderStaticLayers, unsupportedStaticLayers } from '../../../../modules/thryft-media-export/src/imageResources';
import { HASHTAG_CHIP } from '../../../../modules/thryft-media-export/src/stickerChipGeometry';
import { EXPORT_UNIT, posterDocument, storyIntent } from './skiaExportHarness';
import { exportDocumentImage, imageSaveFailureCopy } from '../mediaExportService';
import { layerTypeLabel } from '../../shared/layerUtils';

function hashtagLayer(overrides: Record<string, unknown> = {}) {
  return {
    id: 'tag_1', type: 'hashtag',
    x: 0.5, y: 0.86, width: 0.3, height: 0.06,
    scale: 1, rotation: 0, zIndex: 4, hidden: false, opacity: 1,
    payload: { tag: 'trailjacket', backgroundColor: '#1f1f1f', textColor: '#f6f6f6', opacity: 1, ...overrides },
  };
}

const UNIT = EXPORT_UNIT;

beforeEach(() => {
  exportHarness.reset();
});

describe('a hashtag sticker in an on-device export', () => {
  it('is drawn as a pill whose corner is the sticker radius and whose label is the tag with its mark', async () => {
    const result = await jsExportImage(JSON.stringify(posterDocument([hashtagLayer()])), 'page', storyIntent, 'job');

    expect(result.uri).toMatch(/^file:\/\/\/cache\//);
    const pill = state.rrects.find((r) => Math.abs(r.rect.width - 0.3 * 1080) < 0.001);
    expect(pill).toBeDefined();
    expect(pill!.rx).toBe(HASHTAG_CHIP.radius * UNIT);
    expect(pill!.ry).toBe(HASHTAG_CHIP.radius * UNIT);
    expect(state.texts).toContain('#trailjacket');
  });

  it('lays the label out inside the pill, not across it', async () => {
    await jsExportImage(JSON.stringify(posterDocument([hashtagLayer()])), 'page', storyIntent, 'job');

    const pill = state.rrects.find((r) => Math.abs(r.rect.width - 0.3 * 1080) < 0.001)!;
    const laidOut = state.layouts.find((width) => Math.abs(width - (pill.rect.width - 2 * HASHTAG_CHIP.paddingX * UNIT)) < 0.001);
    expect(laidOut).toBeDefined();
  });

  it('sets the label in the medium face at the role size, in a face this module can actually load', async () => {
    await jsExportImage(JSON.stringify(posterDocument([hashtagLayer()])), 'page', storyIntent, 'job');

    expect(state.fontRegister).toContain(HASHTAG_CHIP.fontId);
    const style = state.styles.find((s) => s.fontFamilies?.[0] === HASHTAG_CHIP.fontId);
    expect(style?.fontFamilies?.[0]).toBe(HASHTAG_CHIP.fontId);
    expect(style!.fontSize).toBe(HASHTAG_CHIP.fontSize * UNIT);
    // No tracking: `HashtagLayerContent.tsx:20` names a family and a size on a plain style object,
    // and nothing else - which is what `CHIP_GEOMETRY.letterSpacing` records for all four pills.
    expect(style!.letterSpacing).toBe(0);
    expect(style!.heightMultiplier).toBeCloseTo(HASHTAG_CHIP.lineHeight / HASHTAG_CHIP.fontSize, 6);
    expect(style!.color).toBe('#f6f6f6');
  });

  it('offers the export a surface can offer: the gate no longer refuses the sticker', () => {
    expect(unsupportedStaticLayers([hashtagLayer() as never])).toEqual([]);
    expect(canRenderStaticLayers([hashtagLayer() as never])).toBe(true);
  });

  it('refuses a pill with nothing written on it, and says which kind it refused', () => {
    const blank = hashtagLayer({ tag: '   ' });
    expect(unsupportedStaticLayers([blank as never]).map((layer) => layer.id)).toEqual(['tag_1']);
    const message = imageSaveFailureCopy(
      Object.assign(new Error('refused'), { name: 'ImageExportCapabilityError', cause: 'unsupported_layers', layerTypes: ['hashtag'] }),
      'poster',
    );
    expect(message).toContain(layerTypeLabel('hashtag', 'poster'));
    expect(message).not.toMatch(/\bhashtag\b/);
  });

  it('does not let an invisible blank sticker block the export', () => {
    const hiddenBlank = { ...hashtagLayer({ tag: '' }), hidden: true };
    expect(unsupportedStaticLayers([hiddenBlank as never])).toEqual([]);
  });

  it('still exports a frame that pairs the sticker with text', async () => {
    const caption = {
      id: 'text_1', type: 'text',
      x: 0.5, y: 0.3, width: 0.6, height: 0.1,
      scale: 1, rotation: 0, zIndex: 2, hidden: false, opacity: 1,
      payload: { text: 'Well kept', textStyle: 'clean', textColor: '#111111', opacity: 1 },
    };
    const result = await jsExportImage(JSON.stringify(posterDocument([caption, hashtagLayer()])), 'page', storyIntent, 'job');
    expect(exportDocumentImage).toBeTypeOf('function');
    expect(result.uri).toMatch(/^file:\/\/\/cache\//);
    expect(state.texts).toContain('#trailjacket');
    expect(state.texts).toContain('Well kept');
  });
});
