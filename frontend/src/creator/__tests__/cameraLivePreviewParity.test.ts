/**
 * Camera lens ↔ document parity.
 *
 * A lens is a capture intent, and it is honoured in three places at once: the live
 * viewfinder and the lens tiles bake a LUT from it, the review image grades with it, and
 * `mediaBuilders` writes it into a saved document as an effect node. If those three resolve
 * different looks, the user picks one look and gets another.
 *
 * Both sides of this test call the real code:
 *
 *   live side      — `cameraEffectNodes(lens)` from the camera grammar, which is what
 *                    `useCameraEffectProcessor` and `CameraLensPreview` compile
 *   document side  — `payload.effects` produced by `createMediaLayer` with
 *                    `preserveCaptureMeta`, i.e. the bytes a capture actually writes
 *
 * Before this wave the document side was written here by hand (`{ type:'filter', id: lens }`)
 * while `mediaBuilders` wrote the lens id verbatim and the preview path went through a map.
 * A test asserting that three spellings coincided is not the same as one bridge; now there is
 * one, and this file checks that the two paths that consume it still compile identically.
 *
 * The last group covers the camera-only fallback: the 4×5 affine approximation a surface uses
 * when it cannot build the LUT develop shader. It is derived from the same recipe, and that
 * was the defect this wave fixed — the approximation was looked up in the poster filter
 * strip's UI registry of ten names, so three of the camera's ten lenses (clarendon, moon,
 * gingham) fell back to no change at all while their tiles showed the look. Measured before
 * and after: identity → a real matrix for those three, and byte-equal to the contract's own
 * derivation for the others (the old path re-interpolated a matrix already at full intensity,
 * which drifted in the last few digits — for `noir` the two paths differed by 4e-17).
 *
 * One measurement this wave recorded and deliberately did not change: `vivid`'s derived
 * approximation is the identity matrix on both paths. `FILTER_PRESET_MATRICES` can only carry
 * affine colour ops, and vivid's look is `vibrance` plus a master curve, which the pipeline
 * reports as a real grade (`isColorIdentity: false`) while the approximation cannot express.
 * On a surface that cannot build the develop shader, vivid therefore shows no grade. That is a
 * limitation of the derivation, not of the lens registry, and it is recorded as a finding.
 */
import { describe, it, expect } from 'vitest';
import {
  CAMERA_EFFECT_IDS,
  EFFECT_TO_FILTER,
  cameraEffectNodes,
  cameraFallbackMatrix,
  type CameraEffectId,
} from '../core/camera/cameraEffects';
import { createMediaLayer } from '../core/projectStore/composition/mediaBuilders';
import {
  bakeLut,
  compileEffectStack,
  NAMED_FILTER_RECIPES,
} from '../../../modules/thryft-media-export/src/colorPipeline';
import {
  FILTER_PRESET_MATRICES,
  isIdentityMatrix,
} from '../../../modules/thryft-media-export/src/filterMatrices';

const LENSES: CameraEffectId[] = [...CAMERA_EFFECT_IDS];
const GRADED_LENSES = LENSES.filter((id) => id !== 'none');

/**
 * The effect stack a capture actually writes into a document, taken from the builder every
 * entry path uses rather than from a description of it.
 */
function documentNodes(effectId: CameraEffectId) {
  const layer = createMediaLayer(
    { uri: 'file://captured-frame.jpg', kind: 'image', cameraEffect: effectId },
    { preserveCaptureMeta: true },
  );
  return layer.payload.effects ?? [];
}

describe('lens ↔ document effect parity', () => {
  it('every lens resolves a canonical recipe', () => {
    for (const id of LENSES) {
      expect(
        NAMED_FILTER_RECIPES[EFFECT_TO_FILTER[id]],
        `no NAMED_FILTER_RECIPES entry for lens "${id}"`,
      ).toBeDefined();
    }
  });

  it.each(LENSES)(
    'lens "%s" compiles the same stack the capture writes into a document',
    (id) => {
      const live = compileEffectStack(cameraEffectNodes(id));
      const document = compileEffectStack(documentNodes(id));
      // Full CompiledEffects equality — colour ops, blur, sharpness, vignette, grain and the
      // LUT cache key.
      expect(live).toEqual(document);
      // And the bakes themselves are byte-identical.
      expect(bakeLut(live.colorOps)).toEqual(bakeLut(document.colorOps));
    },
  );

  it.each(LENSES)(
    'lens "%s" writes the node the grammar resolves, not its own name',
    (id) => {
      // The document may not carry a lens id that the colour pipeline does not implement.
      const nodes = documentNodes(id);
      // The document's nodes are the grammar's nodes, field for field.
      expect(nodes).toEqual(cameraEffectNodes(id));
      for (const node of nodes) {
        expect(node.type, `lens "${id}" wrote a ${node.type} node`).toBe('filter');
        if (node.type !== 'filter') continue;
        expect(EFFECT_TO_FILTER[id]).toBe(node.id);
        expect(NAMED_FILTER_RECIPES[node.id], `no recipe for "${node.id}"`).toBeDefined();
      }
    },
  );

  it.each(GRADED_LENSES)(
    'lens "%s" produces a real (non-identity) grade',
    (id) => {
      const live = compileEffectStack(cameraEffectNodes(id));
      expect(
        !live.isColorIdentity ||
          live.vignette > 0 ||
          live.grain > 0 ||
          live.sharpness > 0 ||
          live.blurRadius > 0,
        `lens "${id}" compiled to a no-op — the lens entry is a stub`,
      ).toBe(true);
    },
  );

  it('every lens has an entry in the contract approximation table', () => {
    // The defect this wave fixed: the fallback matrix was looked up in the poster filter
    // strip's UI registry (`resolveColorMatrix` → `FILTERS.find`), which names ten looks and
    // none of the camera's three Instagram-port lenses. clarendon, moon and gingham — three of
    // the camera's ten lenses — were not in it, so a surface that cannot build the develop
    // shader showed them with no colour change at all while their tiles showed the look.
    // Reading the table the contract derives from the recipes is what closes that gap.
    for (const id of LENSES) {
      const filterId = EFFECT_TO_FILTER[id];
      expect(FILTER_PRESET_MATRICES[filterId], `"${filterId}" has no derived matrix`).toBeDefined();
      expect(cameraFallbackMatrix(id)).toEqual(FILTER_PRESET_MATRICES[filterId]);
    }
  });

  it('the three lenses the old lookup missed now resolve a real approximation', () => {
    // Measured before the change: all three resolved to IDENTITY_MATRIX through the poster
    // registry while their recipes carry adjust/curve/vignette nodes that the LUT path bakes.
    for (const id of ['clarendon', 'moon', 'gingham'] as const) {
      expect(isIdentityMatrix(cameraFallbackMatrix(id)), `lens "${id}" still falls back to no change`)
        .toBe(false);
    }
  });

  it('"none" is the identity everywhere, and writes no node', () => {
    const live = compileEffectStack(cameraEffectNodes('none'));
    expect(live.isColorIdentity).toBe(true);
    expect(live.lutKey).toBe('identity');
    expect(documentNodes('none')).toEqual([]);
    expect(cameraEffectNodes('none')).toEqual([]);
    expect(isIdentityMatrix(cameraFallbackMatrix('none'))).toBe(true);
  });
});
