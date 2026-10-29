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
  fromHexString,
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

export const ALIGNMENTS: Array<{ key: AlignmentKey; glyph: CreatorGlyphName }> = [
  { key: 'left', glyph: 'align-left' },
  { key: 'center', glyph: 'align-center' },
  { key: 'right', glyph: 'align-right' },
];

export const ANIMATIONS: Array<{ key: AnimationKey; label: string; icon: React.ComponentProps<typeof Ionicons>['name']; glyph?: CreatorGlyphName }> = [
  { key: 'none', label: 'None', icon: 'close-outline' },
  { key: 'fade', label: 'Fade', icon: 'eye-outline', glyph: 'fade-in' },
  { key: 'rise', label: 'Rise', icon: 'arrow-up-outline' },
  { key: 'type', label: 'Type', icon: 'keypad-outline' },
  { key: 'pop', label: 'Pop', icon: 'add-circle-outline' },
  { key: 'slide', label: 'Slide', icon: 'arrow-forward-outline' },
  { key: 'glitchIn', label: 'Glitch in', icon: 'flash-outline' },
  { key: 'glitchOut', label: 'Glitch out', icon: 'flash-off-outline' },
  { key: 'wave', label: 'Wave', icon: 'water-outline' },
  { key: 'karaoke', label: 'Karaoke', icon: 'color-wand-outline' },
  { key: 'blurIn', label: 'Blur in', icon: 'eye-off-outline' },
  { key: 'blurOut', label: 'Blur out', icon: 'eye-off-outline' },
  { key: 'displaceIn', label: 'Displace in', icon: 'expand-outline' },
  { key: 'displaceOut', label: 'Displace out', icon: 'contract-outline' },
  { key: 'stretch', label: 'Stretch', icon: 'swap-horizontal-outline' },
  { key: 'bulge', label: 'Bulge', icon: 'ellipse-outline' },
  { key: 'softMaskIn', label: 'Wipe in', icon: 'enter-outline' },
  { key: 'softMaskOut', label: 'Wipe out', icon: 'exit-outline' },
  { key: 'path', label: 'Drift', icon: 'move-outline' },
  { key: 'crafty', label: 'Crafty', icon: 'cut-outline' },
  { key: 'spooky', label: 'Spooky', icon: 'skull-outline' },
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
export const TREATMENTS: Array<{ key: TreatmentKey; label: string }> = [
  { key: 'none', label: 'None' },
  { key: 'extrude', label: '3D' },
  { key: 'block', label: 'Block' },
  { key: 'chromatic', label: 'Chroma' },
  { key: 'offset', label: 'Offset' },
  { key: 'lift', label: 'Lift' },
  { key: 'matcha', label: 'Matcha' },
];

// ── Helpers ───────────────────────────────────────────────────────────

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function hexToColor(hex: string): CreatorColor {
  return fromHexString(hex) ?? WHITE;
}

export function colorToRgba(c: CreatorColor): string {
  return toRgbaString(c);
}
