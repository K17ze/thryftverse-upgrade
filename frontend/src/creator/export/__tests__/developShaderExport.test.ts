/**
 * developShaderExport — an effected media layer in an on-device export
 * must render through the develop RuntimeEffect with the baked 3D LUT as
 * its second shader child, not a color-matrix fold.
 *
 * The Skia stand-ins live in `skiaExportHarness.ts`; these tests count
 * what the exporter asked Skia for — RuntimeEffect.Make calls and the
 * children each makeShaderWithChildren was handed — because the pixels
 * themselves need a device.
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
import { posterDocument, storyIntent } from './skiaExportHarness';

function mediaLayer(effects: unknown[] | undefined, id = 'media_1') {
  return {
    id, type: 'media',
    x: 0.5, y: 0.5, width: 1, height: 1,
    scale: 1, rotation: 0, zIndex: 0, hidden: false, opacity: 1,
    payload: {
      mediaUri: 'file:///photo.jpg',
      mediaType: 'image',
      contentFit: 'cover',
      opacity: 1,
      ...(effects ? { effects } : {}),
    },
  };
}

beforeEach(() => {
  exportHarness.reset();
});

describe('the develop shader in an on-device export', () => {
  it('a filtered media layer draws via makeShaderWithChildren with two children', async () => {
    const result = await jsExportImage(
      JSON.stringify(posterDocument([mediaLayer([{ type: 'filter', id: 'warm', amount: 1 }])])),
      'page', storyIntent, 'job',
    );
    expect(result.uri).toMatch(/^file:\/\/\/cache\//);
    expect(state.runtimeEffectMakes).toBeGreaterThanOrEqual(1);
    const call = state.shaderCalls[0];
    expect(call).toBeDefined();
    // The source image and the baked LUT image — in declaration order.
    expect(call!.children).toBe(2);
    // The media layer's own rect was drawn with the shader paint.
    expect(state.rects.some((r) => r.hadShader)).toBe(true);
  });

  it('RuntimeEffect.Make compiles once, not per effected layer', async () => {
    const makesBefore = state.runtimeEffectMakes;
    await jsExportImage(
      JSON.stringify(posterDocument([
        mediaLayer([{ type: 'filter', id: 'warm', amount: 1 }], 'media_1'),
        mediaLayer([{ type: 'adjust', saturation: 0.4 }], 'media_2'),
      ])),
      'page', storyIntent, 'job',
    );
    // Both layers share the one cached RuntimeEffect — two layers compile
    // at most one effect (zero when an earlier export warmed the cache).
    expect(state.runtimeEffectMakes - makesBefore).toBeLessThanOrEqual(1);
    expect(state.shaderCalls.length).toBe(2);
    for (const call of state.shaderCalls) {
      expect(call.children).toBe(2);
    }
  });

  it('a layer with no effects draws without the shader', async () => {
    await jsExportImage(
      JSON.stringify(posterDocument([mediaLayer(undefined)])),
      'page', storyIntent, 'job',
    );
    expect(state.shaderCalls.length).toBe(0);
    // The image still drew — through the plain drawImageRect path, so no
    // rect carries a shader paint.
    expect(state.rects.filter((r) => r.hadShader).length).toBe(0);
  });
});
