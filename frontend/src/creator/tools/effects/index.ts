/**
 * Barrel exports for the creator native effect system.
 *
 * Replaces the legacy CSS-filter approach with a real GPU-based Skia render
 * graph (spec 07). The same EffectNode graph powers thumbnail, canvas,
 * viewer, and export — guaranteeing WYSIWYG.
 */
export type {
  AdjustNode,
  MatrixNode,
  LutNode,
  BlurNode,
  GrainNode,
  MaskNode,
  EffectNode,
  EffectPresetCategory,
  EffectPreset,
  EffectStack,
} from '../../../../../packages/domain/creatorEffectTypes';

export {
  IDENTITY_MATRIX,
  getThumbnailMatrix,
  interpolateMatrix,
} from '../../../../../packages/domain/creatorEffectTypes';

export {
  FILTER_PRESETS,
  ADJUST_PARAMETERS,
  ADJUST_PARAM_MAP,
  type AdjustParameterId,
} from './EffectPresets';

export { EffectPreviewThumb } from './EffectPreviewThumb';
export type { EffectPreviewThumbProps } from './EffectPreviewThumb';

export { EffectPreviewRail } from './EffectPreviewRail';
export type { EffectPreviewRailProps } from './EffectPreviewRail';

export { AdjustPanel } from './AdjustPanel';
export type { AdjustPanelProps } from './AdjustPanel';

export { computeAutoAdjust, isAutoAdjustNode, isFallbackPreset } from './AutoAdjust';
export type { AutoAdjustResult } from './AutoAdjust';

export {
  applyFilterToAllMediaLayers,
  applyAiEffectToAllMediaLayers,
  applyEffectsStackToAllMediaLayers,
  applyAdjustToAllMediaLayers,
} from './effectBatchOps';

export { AutoAdjustButton } from './AutoAdjustButton';
export type { AutoAdjustButtonProps } from './AutoAdjustButton';

export { MotionEffectPicker, MOTION_EFFECT_PRESETS } from './MotionEffectPicker';
export type { MotionEffectPickerProps, MotionEffectPreset } from './MotionEffectPicker';

export { GridLayoutPicker, GRID_LAYOUT_SIZES } from './GridLayoutPicker';
export type { GridLayoutPickerProps } from './GridLayoutPicker';

export {
  CURVES_EFFECT_ID,
  getToneChannels,
  withToneChannels,
  applyToneChannelsToAllMediaLayers,
} from './colorRecipeNodes';
export type { ToneChannels, ToneCurvePoints } from './colorRecipeNodes';

export { ToneCurveEditor } from './ToneCurveEditor';
export type { ToneCurveEditorProps } from './ToneCurveEditor';

export {
  LUT_EFFECT_ID,
  getAppliedLut,
  withLutNode,
  lutImportErrorText,
} from './lutRecipeNodes';
export type { LutRecipeNode } from './lutCube';

export { LutImportRow } from './LutImportRow';
export type { LutImportRowProps } from './LutImportRow';
