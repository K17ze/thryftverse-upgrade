/**
 * Camera live-preview ↔ editor parity.
 *
 * Before this existed, the live viewfinder rendered a derived 4×5 affine
 * approximation of each lens while the editor baked the real recipe to a
 * LUT — the look picked at capture drifted from the look that landed in
 * the composer. The viewfinder now runs the same develop pipeline
 * (compileEffectStack → baked 3D LUT → DEVELOP_SKSL) as the editor,
 * thumbnails and export, so the only remaining parity question is the
 * recipe: does the lens registry compile the same node the editor
 * persists from capture metadata?
 *
 * Editor side (mediaBuilders.createMediaLayer /
 * useLookEntryTransition): `media.cameraEffect` — the CameraEffectId
 * verbatim — becomes `effects: [{type:'filter', id, amount:1}]`.
 * Live side (useCameraEffectProcessor / CameraLensPreview):
 * `cameraEffectNodes(effectId)` — the EFFECT_TO_FILTER map.
 *
 * These tests compare the compiled pipelines (pure — no rendering), so a
 * lens that ever maps to a different recipe fails here, not on-device.
 */
import { describe, it, expect, vi } from 'vitest';

// CAMERA_EFFECTS lives in a UI module whose import chain reaches Skia and
// expo-haptics — neither exists under vitest. The registry itself is a
// plain data table; these stand-ins satisfy the module bindings without
// exercising a render path.
vi.mock('@shopify/react-native-skia', () => ({
  Canvas: 'SkiaCanvas',
  Rect: 'SkiaRect',
  Shader: 'SkiaShader',
  ImageShader: 'SkiaImageShader',
  Circle: 'SkiaCircle',
  Line: 'SkiaLine',
  FilterMode: { Linear: 'linear' },
  TileMode: { Clamp: 'clamp' },
  AlphaType: { Unpremul: 'unpremul' },
  ColorType: { RGBA_8888: 'rgba8888' },
  Skia: {
    RuntimeEffect: { Make: () => null },
    Data: { fromBytes: () => ({}) },
    Image: { MakeImage: () => null },
  },
}));
vi.mock('../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: {}, isDark: false }),
}));
vi.mock('../../hooks/useHaptic', () => ({
  useHaptic: () => ({ selection: vi.fn(), light: vi.fn(), medium: vi.fn() }),
}));

import { CAMERA_EFFECTS } from '../camera/CameraEffectBar';
import type { CameraEffectId } from '../camera/CameraEffectBar';
import { EFFECT_TO_FILTER, cameraEffectNodes } from '../camera/cameraEffectMap';
import {
  bakeLut,
  compileEffectStack,
  NAMED_FILTER_RECIPES,
  type EffectNodeLike,
} from '../../../modules/thryft-media-export/src/colorPipeline';

/** The effect stack the editor persists for a captured lens id — mirrors
 *  mediaBuilders.createMediaLayer (`effects: [{type:'filter', id:
 *  media.cameraEffect, amount:1}]`; 'none' writes no node at all). */
function editorNodes(effectId: CameraEffectId): EffectNodeLike[] {
  if (effectId === 'none') return [];
  return [{ type: 'filter', id: effectId, amount: 1 }];
}

describe('live preview ↔ editor recipe parity', () => {
  it('every CAMERA_EFFECTS id resolves a canonical recipe', () => {
    for (const def of CAMERA_EFFECTS) {
      expect(
        NAMED_FILTER_RECIPES[EFFECT_TO_FILTER[def.id]],
        `no NAMED_FILTER_RECIPES entry for lens "${def.id}"`,
      ).toBeDefined();
    }
  });

  it.each(CAMERA_EFFECTS.map((d) => d.id))(
    'lens "%s" compiles the same stack the editor applies post-capture',
    (id) => {
      const live = compileEffectStack(cameraEffectNodes(id));
      const editor = compileEffectStack(editorNodes(id));
      // Full CompiledEffects equality — colour ops, blur, sharpness,
      // vignette, grain and the LUT cache key.
      expect(live).toEqual(editor);
      // And the bakes themselves are byte-identical.
      expect(bakeLut(live.colorOps)).toEqual(bakeLut(editor.colorOps));
    },
  );

  it.each(CAMERA_EFFECTS.map((d) => d.id))(
    'lens "%s" keeps the EFFECT_TO_FILTER map identical to the persisted id',
    (id) => {
      // The editor persists the CameraEffectId verbatim; the map may only
      // rename 'none' → 'normal'. Any other divergence silently changes
      // the look between viewfinder and composer.
      if (id !== 'none') {
        expect(EFFECT_TO_FILTER[id]).toBe(id);
      }
    },
  );

  it.each(CAMERA_EFFECTS.filter((d) => d.id !== 'none').map((d) => d.id))(
    'lens "%s" produces a real (non-identity) grade',
    (id) => {
      const live = compileEffectStack(cameraEffectNodes(id));
      expect(
        !live.isColorIdentity ||
          live.vignette > 0 ||
          live.grain > 0 ||
          live.sharpness > 0 ||
          live.blurRadius > 0,
        `lens "${id}" compiled to a no-op — the registry entry is a stub`,
      ).toBe(true);
    },
  );

  it('"none" is the identity on both surfaces', () => {
    const live = compileEffectStack(cameraEffectNodes('none'));
    expect(live.isColorIdentity).toBe(true);
    expect(live.lutKey).toBe('identity');
  });
});
