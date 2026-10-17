/**
 * Barrel exports for the creator text editor system.
 *
 * Extracted from CreatorAssetPicker's monolithic TextPicker (spec 07_MEDIA_TOOLCHAIN).
 *
 * Usage:
 *   import { TextEditorSheet, FontChooserRail, TEXT_STYLE_PRESETS } from '@/creator/tools/text';
 *
 *   <TextEditorSheet
 *     visible={visible}
 *     onClose={() => setVisible(false)}
 *     initialText={layer?.payload.text ?? ''}
 *     initialStyle={layer?.payload}
 *     onConfirm={(text, style) => { ... }}
 *   />
 */
export { TextEditorSheet } from './TextEditorSheet';
export type { TextEditorSheetProps } from './TextEditorSheet';

export { FontChooserRail } from './FontChooserRail';
export type { FontChooserRailProps } from './FontChooserRail';

export {
  TEXT_STYLE_PRESETS,
  DEFAULT_TEXT_STYLE,
  getPresetById,
  resolvePreviewStyle,
  type TextStylePreset,
  type TextStyleCategory,
  type TextStyleConfig,
} from './textStylePresets';

// ── Font Registry (spec 06_TEXT_TYPOGRAPHY §2) ───────────────────────
// `fontChoices` is what a picker should render: one entry per distinct face.
// `treatmentChoices` is separate on purpose — those are settings applied to a
// face already on offer, not fonts.
export {
  CURATED_FONTS,
  FONT_CATEGORIES,
  fontChoices,
  treatmentChoices,
  typefaceFor,
  getFontById,
  getDefaultFont,
  resolveFontPreviewStyle,
  getFontsByCategory,
  type FontArchetype,
  type FontCategory,
} from './FontRegistry';
