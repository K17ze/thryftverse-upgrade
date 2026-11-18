/**
 * textEditorShared — shared types, option sets, and helpers for the text
 * editor sheet.
 *
 * Extracted from TextEditorSheet.tsx (pure extraction, zero behavior change):
 *   - AlignmentKey / AnimationKey / ColorSection union types
 *   - ALIGNMENTS / ANIMATIONS option lists and ANIMATION_TO_PAYLOAD map
 *   - clamp / hexToColor / colorToRgba helpers
 */
import type React from 'react';
import type { Animated } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { CreatorGlyphName } from '../../controls/CreatorGlyph';
import {
  parseHexToColorOrDefault,
  toRgbaString,
  WHITE,
  type CreatorColor } from '../../color';
import type { TextStyleConfig } from './textStylePresets';
import type { TextAnimationId, TextTreatmentId } from '../../../../modules/thryft-media-export/src/textTreatments';

// ── Types ────────────────────────────────────────────────────────────

export type AlignmentKey = 'left' | 'center' | 'right' | 'justify';
/* The first six keys predate the treatment catalog; 'rise' aliases the
 * 'slide' payload. The temporal families added for T2 use their payload
 * id as the key so a saved document maps back to its tab verbatim. */
export type AnimationKey =
  | 'none' | 'fade' | 'rise' | 'type' | 'pop' | 'slide'
  | 'glitchIn' | 'glitchOut' | 'wave' | 'karaoke'
  | 'blurIn' | 'blurOut' | 'displaceIn' | 'displaceOut'
  | 'stretch' | 'bulge' | 'softMaskIn' | 'softMaskOut'
  | 'path' | 'crafty' | 'spooky';
export type ColorSection = 'fill' | 'stroke' | 'shadow' | 'background';
export type TreatmentKey = 'none' | TextTreatmentId;

/** Measured position of a tab item, used to drive the animated underline. */
export interface TabLayout {
  x: number;
  width: number;
}

/** Signature of the underline spring animation shared by both tab bars. */
export type AnimateUnderline = (
  layouts: TabLayout[],
  leftVal: Animated.Value,
  widthVal: Animated.Value,
  index: number,
) => void;

// ── Static option sets ────────────────────────────────────────────────

/* Option lists carry i18n KEYS, not display strings — a module-level label
   would freeze whichever language was active at import (the same rule
   InlineTextEditor.colorTargets documents). Components resolve them with
   t() at render time. */
export const ALIGNMENTS: Array<{ key: AlignmentKey; glyph: CreatorGlyphName; labelKey: string }> = [
  { key: 'left', glyph: 'align-left', labelKey: 'text.alignLeft' },
  { key: 'center', glyph: 'align-center', labelKey: 'text.alignCenter' },
  { key: 'right', glyph: 'align-right', labelKey: 'text.alignRight' },
];

/** State-word labels for the inline editor's "Text alignment: {{x}}" readout —
    the lowercase citation form, distinct from the tab's action phrase. */
export const ALIGNMENT_STATE_KEYS: Record<AlignmentKey, string> = {
  left: 'text.alignmentLeft',
  center: 'text.alignmentCenter',
  right: 'text.alignmentRight',
  justify: 'text.alignmentJustify' };

export const ANIMATIONS: Array<{ key: AnimationKey; labelKey: string; icon: React.ComponentProps<typeof Ionicons>['name']; glyph?: CreatorGlyphName }> = [
  { key: 'none', labelKey: 'text.animNone', icon: 'close-outline' },
  { key: 'fade', labelKey: 'text.animFade', icon: 'eye-outline', glyph: 'fade-in' },
  { key: 'rise', labelKey: 'text.animRise', icon: 'arrow-up-outline' },
  { key: 'type', labelKey: 'text.animType', icon: 'keypad-outline' },
  { key: 'pop', labelKey: 'text.animPop', icon: 'add-circle-outline' },
  { key: 'slide', labelKey: 'text.animSlide', icon: 'arrow-forward-outline' },
  { key: 'glitchIn', labelKey: 'text.animGlitchIn', icon: 'flash-outline' },
  { key: 'glitchOut', labelKey: 'text.animGlitchOut', icon: 'flash-off-outline' },
  { key: 'wave', labelKey: 'text.animWave', icon: 'water-outline' },
  { key: 'karaoke', labelKey: 'text.animKaraoke', icon: 'color-wand-outline' },
  { key: 'blurIn', labelKey: 'text.animBlurIn', icon: 'eye-off-outline' },
  { key: 'blurOut', labelKey: 'text.animBlurOut', icon: 'eye-off-outline' },
  { key: 'displaceIn', labelKey: 'text.animDisplaceIn', icon: 'expand-outline' },
  { key: 'displaceOut', labelKey: 'text.animDisplaceOut', icon: 'contract-outline' },
  { key: 'stretch', labelKey: 'text.animStretch', icon: 'swap-horizontal-outline' },
  { key: 'bulge', labelKey: 'text.animBulge', icon: 'ellipse-outline' },
  { key: 'softMaskIn', labelKey: 'text.animSoftMaskIn', icon: 'enter-outline' },
  { key: 'softMaskOut', labelKey: 'text.animSoftMaskOut', icon: 'exit-outline' },
  { key: 'path', labelKey: 'text.animPath', icon: 'move-outline' },
  { key: 'crafty', labelKey: 'text.animCrafty', icon: 'cut-outline' },
  { key: 'spooky', labelKey: 'text.animSpooky', icon: 'skull-outline' },
];

export const ANIMATION_TO_PAYLOAD: Record<AnimationKey, TextAnimationId> = {
  none: 'none',
  fade: 'fade',
  rise: 'slide',
  type: 'typewriter',
  pop: 'bounce',
  slide: 'slide',
  glitchIn: 'glitchIn',
  glitchOut: 'glitchOut',
  wave: 'wave',
  karaoke: 'karaoke',
  blurIn: 'blurIn',
  blurOut: 'blurOut',
  displaceIn: 'displaceIn',
  displaceOut: 'displaceOut',
  stretch: 'stretch',
  bulge: 'bulge',
  softMaskIn: 'softMaskIn',
  softMaskOut: 'softMaskOut',
  path: 'path',
  crafty: 'crafty',
  spooky: 'spooky' };

/**
 * The composed-treatment picker entries, in rail order. Every id maps to
 * a real evaluator in thryft-media-export/src/textTreatments.ts — the same
 * copies the swatch draws are the ones the canvas, the exporter and the
 * server renderer stamp, so a tile is a preview, not a promise.
 */
export const TREATMENTS: Array<{ key: TreatmentKey; labelKey: string }> = [
  { key: 'none', labelKey: 'text.treatmentNone' },
  { key: 'extrude', labelKey: 'text.treatmentExtrude' },
  { key: 'block', labelKey: 'text.treatmentBlock' },
  { key: 'chromatic', labelKey: 'text.treatmentChromatic' },
  { key: 'offset', labelKey: 'text.treatmentOffset' },
  { key: 'lift', labelKey: 'text.treatmentLift' },
  { key: 'matcha', labelKey: 'text.treatmentMatcha' },
];

// ── Helpers ───────────────────────────────────────────────────────────

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function hexToColor(hex: string): CreatorColor {
  return parseHexToColorOrDefault(hex, WHITE);
}

export function colorToRgba(c: CreatorColor): string {
  return toRgbaString(c);
}
