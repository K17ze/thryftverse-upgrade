import { textStyleDefinition } from '../../../../modules/thryft-media-export/src/textTypography';
import type { TextColorRange } from '../../../../modules/thryft-media-export/src/textColorRanges';
import type { TextAnimationId, TextTreatmentId } from '../../../../modules/thryft-media-export/src/textTreatments';
/**
 * textStylePresets — curated text style families for the creator text editor.
 *
 * Extracted from CreatorAssetPicker's monolithic TextPicker (spec 07_MEDIA_TOOLCHAIN).
 * Each preset maps a curated font/weight combination to one of the editorial
 * categories used by the creator canvas text layer.
 *
 * Font availability: every style below resolves through the shared face catalog
 * (`modules/thryft-media-export/src/textFaces.ts`), which lists only typefaces
 * this app bundles and the export renderer can draw. No style here asks for a
 * system face: Android has no such face, so the choice would apply nothing.
 */
import { Typography } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import type { FontCategory } from './FontRegistry';

// ── Categories ────────────────────────────────────────────────────────
// The same taxonomy the font registry and the face catalog use. This file used
// to keep its own seven categories — a third vocabulary for one concept, which
// is how a text tool starts to feel arbitrary to the person using it.
export type TextStyleCategory = FontCategory;

// ── Preset definition ─────────────────────────────────────────────────
export interface TextStylePreset {
  id: string;
  name: string;
  fontFamily: string;
  fontWeight: string;
  /** Sample text shown in the font chooser rail when the user hasn't typed yet. */
  sample: string;
  category: TextStyleCategory;
  /**
   * Optional line-height multiplier. When omitted the rail uses a sensible
   * default derived from the font size.
   */
  lineHeightMultiplier?: number;
}

// ── Curated preset families ───────────────────────────────────────────
// The ten style ids stored in people's documents, each resolving to one
// distinct typeface through `textTypography.ts`, except the two treatments —
// `compact` and `squeeze` — which are settings applied to a face already on
// offer and are never presented as fonts. The `fontWeight` string is kept for
// documentation and for any platform that resolves weight via the family name
// fallback.
export const TEXT_STYLE_PRESETS: TextStylePreset[] = ([
  { id: 'clean', name: 'Clean', sample: 'Aa', category: 'neutral-sans' },
  { id: 'headline', name: 'Headline', sample: 'Aa', category: 'condensed-display' },
  { id: 'editorial', name: 'Editorial', sample: 'Aa', category: 'high-contrast-serif' },
  { id: 'compact', name: 'Compact', sample: 'Aa', category: 'neutral-sans' },
  { id: 'handwritten', name: 'Handwritten', sample: 'Aa', category: 'hand-script' },
  { id: 'signature', name: 'Signature', sample: 'Aa', category: 'hand-script' },
  { id: 'bubble', name: 'Bubble', sample: 'Aa', category: 'rounded-display' },
  { id: 'deco', name: 'Deco', sample: 'Aa', category: 'vintage-display' },
  { id: 'poster', name: 'Poster', sample: 'Aa', category: 'condensed-display' },
  { id: 'squeeze', name: 'Squeeze', sample: 'Aa', category: 'condensed-display' },
] satisfies Omit<TextStylePreset, 'fontFamily' | 'fontWeight' | 'lineHeightMultiplier'>[]).map((font) => ({
  ...font, fontFamily: textStyleDefinition(font.id).fontId,
  fontWeight: textStyleDefinition(font.id).fontId.match(/_(\d+)/)?.[1] ?? '400',
  lineHeightMultiplier: textStyleDefinition(font.id).lineHeight,
}));

// ── TextStyleConfig ───────────────────────────────────────────────────
/**
 * The full text style configuration produced by the text editor. Mirrors the
 * fields of the `text` layer payload in composition.ts so the caller can
 * spread it directly into a CreatorLayer.
 *
 * New fields (fill, stroke, shadow, background) use the canonical
 * CreatorColor type (spec 06_TEXT_TYPOGRAPHY §1). Legacy fields (textColor,
 * backgroundColor, textEffect) are kept for backward compatibility and
 * migrated on load by migrateTextLayerPayload in composition.ts.
 */
export interface TextStyleConfig {
  text: string;
  textStyle: string;
  colorRanges?: TextColorRange[];
  // Legacy color (backward compat) — migrated to `fill` on load
  textColor: string;
  backgroundColor?: string;
  // Canonical fill as CreatorColor (spec 06 §1)
  fill?: { space: 'srgb'; r: number; g: number; b: number; a: number };
  // Stroke with real width + color
  stroke?: {
    color: { space: 'srgb'; r: number; g: number; b: number; a: number };
    width: number;
  };
  // Shadow with real blur + offset + color
  shadow?: {
    color: { space: 'srgb'; r: number; g: number; b: number; a: number };
    blur: number;
    offsetX: number;
    offsetY: number;
  };
  // Background with real color + padding + radius
  background?: {
    color: { space: 'srgb'; r: number; g: number; b: number; a: number };
    radius: number;
    paddingX: number;
    paddingY: number;
    style?: 'block' | 'highlight';
  };
  alignment: 'left' | 'center' | 'right' | 'justify';
  opacity: number;
  // Typography controls (Instagram Stories parity)
  fontSize?: number;
  fontReferenceWidth?: number;
  fontFamilyId?: string;
  lineHeight?: number;
  letterSpacing?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  // Legacy effect (backward compat) — migrated to stroke/shadow on load
  textEffect: 'none' | 'shadow' | 'neon' | 'outline' | 'glow';
  // Composed glyph treatment — the IG text_* catalog. Omitted when unset;
  // distinct from the legacy textEffect enum, which keeps its migration.
  textTreatment?: TextTreatmentId;
  textAnimation: TextAnimationId;
}

/**
 * Default style config used when the editor is opened without an initial
 * style. Matches the defaults in composition.ts TextLayerPayloadSchema.
 */
export const DEFAULT_TEXT_STYLE: TextStyleConfig = {
  text: '',
  textStyle: 'clean',
  textColor: '#ffffff',
  fill: { space: 'srgb', r: 1, g: 1, b: 1, a: 1 },
  alignment: 'center',
  opacity: 1,
  textEffect: 'none',
  textAnimation: 'none' };

// ── Preset lookup helpers ─────────────────────────────────────────────
const PRESET_BY_ID: Record<string, TextStylePreset> = TEXT_STYLE_PRESETS.reduce(
  (acc, p) => {
    acc[p.id] = p;
    return acc;
  },
  {} as Record<string, TextStylePreset>,
);

export function getPresetById(id: string): TextStylePreset | undefined {
  return PRESET_BY_ID[id];
}

/**
 * Resolve a preview text style (fontFamily / fontSize / lineHeight) for a
 * given preset id and base size. Used by FontChooserRail and the live
 * preview in TextEditorSheet.
 */
export function resolvePreviewStyle(
  presetId: string,
  baseSize: number = TypographyV2.bodyStrong.size,
): { fontFamily: string; fontSize: number; lineHeight: number } {
  const preset = PRESET_BY_ID[presetId] ?? PRESET_BY_ID.clean;
  const multiplier = preset?.lineHeightMultiplier ?? 1.25;
  return {
    fontFamily: preset?.fontFamily ?? Typography.family.medium,
    fontSize: baseSize,
    lineHeight: Math.round(baseSize * multiplier) };
}
