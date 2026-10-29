/**
 * cameraEffectMap — the single bridge between the camera lens registry
 * (`CAMERA_EFFECTS` in CameraEffectBar) and the canonical colour pipeline.
 *
 * Every camera surface resolves a lens through the SAME recipe table the
 * editor and export use (`NAMED_FILTER_RECIPES` in colorPipeline.ts):
 *
 *   live viewfinder  → cameraEffectNodes → compileEffectStack → LUT → DEVELOP_SKSL
 *   lens tiles       → cameraEffectNodes → compileEffectStack → LUT → DEVELOP_SKSL
 *   editor/export    → persisted {type:'filter', id, amount:1} → same table
 *
 * This file is intentionally pure (type-only imports are erased at
 * compile time) so the parity test can load it without the Skia or
 * React Native runtime.
 */
import type { ImageFilter } from '../../components/poster/filters/filterConfig';
import type { CameraEffectId } from './CameraEffectBar';
import type { EffectNodeLike } from '../../../modules/thryft-media-export/src/colorPipeline';

// ── Effect → ImageFilter mapping ────────────────────────────────────
// CameraEffectId uses a subset of the filter system's names. Every
// non-'none' id currently maps to the same-named named recipe — the
// parity test (cameraLivePreviewParity.test.ts) fails if this map ever
// points a lens at a different look than the editor resolves from the
// persisted capture id.
export const EFFECT_TO_FILTER: Record<CameraEffectId, ImageFilter> = {
  none: 'normal',
  vintage: 'vintage',
  noir: 'noir',
  vivid: 'vivid',
  warm: 'warm',
  cool: 'cool',
  fade: 'fade',
  clarendon: 'clarendon',
  moon: 'moon',
  gingham: 'gingham',
};

/**
 * The effect stack the live viewfinder and the lens tiles compile — the
 * same `{type:'filter', id, amount:1}` shape the editor persists from
 * capture metadata (`media.cameraEffect` → mediaBuilders /
 * useLookEntryTransition), resolved through `NAMED_FILTER_RECIPES` on
 * every renderer. 'none' produces no node (identity — the plain `Camera`
 * surface, no frame processor).
 */
export function cameraEffectNodes(effectId: CameraEffectId): EffectNodeLike[] {
  if (effectId === 'none') return [];
  return [
    { type: 'filter', id: EFFECT_TO_FILTER[effectId] ?? 'normal', amount: 1 },
  ];
}
