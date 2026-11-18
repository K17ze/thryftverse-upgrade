/**
 * backgroundSheetShared — presets, types and pure helpers for
 * BackgroundSheet.
 *
 * Extracted verbatim from BackgroundSheet.tsx; consumed by the sheet
 * orchestrator and the extracted components under backgroundSheet/.
 */
import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { makeStableId } from '../../../utils/createStableId';
import { fromHexString } from '../../color/';
import type { GradientDefinition } from '../../color/';
import type { CreatorBackground } from '../../core/projectStore/composition';
import { CANVAS_FINISHES, CANVAS_GRADIENTS } from '../finishPalette';

// ── Presets ───────────────────────────────────────────────────────────
// The values come from the shared creator finish palette
// (`creator/look/finishPalette.ts`), which states why canvas backgrounds are
// hardcoded content values rather than theme tokens: they persist on the
// composition and must stay identical across light and dark mode. What changed is
// the set itself. It used to be `White, Black, Dark, Light, Silver` — four names
// that describe a brightness level and one that names a metal — with gradients
// called `Dark to Light`, `Neutral`, `Cool` and `Warm`, which describe colour
// temperature rather than a surface anyone chose for a reason. The palette is now
// one set of named materials shared by every creator surface that offers a
// background, and the labels here are copy keys so a seller sees them in their
// own language.

export interface SolidSwatch {
  id: string;
  label: string;
  value: string;
}

export interface GradientPresetSwatch {
  id: string;
  label: string;
  value: string;
  secondaryValue: string;
}

/** Resolve the solid finishes against the `creator` namespace copy. */
export function solidSwatches(translate: (key: string) => string): SolidSwatch[] {
  return CANVAS_FINISHES.map((finish) => ({
    id: finish.id,
    label: translate(finish.nameKey),
    value: finish.stops[0],
  }));
}

/** Resolve the gradient presets. Two stops each, matching what the sheet renders. */
export function gradientPresets(translate: (key: string) => string): GradientPresetSwatch[] {
  return CANVAS_GRADIENTS.map((gradient) => ({
    id: gradient.id,
    label: translate(gradient.nameKey),
    value: gradient.stops[0],
    secondaryValue: gradient.stops[gradient.stops.length - 1],
  }));
}

export type BgType = CreatorBackground['type'];

export interface TypeChip {
  id: BgType;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
}

const TYPE_CHIP_DEFS: { id: BgType; labelKey: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { id: 'color', labelKey: 'look.background.typeSolid', icon: 'square-outline' },
  { id: 'gradient', labelKey: 'look.background.typeGradient', icon: 'color-filter-outline' },
  { id: 'image', labelKey: 'look.background.typeImage', icon: 'image-outline' },
  { id: 'blur', labelKey: 'look.background.typeBlurred', icon: 'aperture-outline' },
];

/** Resolve the background type tabs against the `creator` namespace copy. */
export function typeChips(translate: (key: string) => string): TypeChip[] {
  return TYPE_CHIP_DEFS.map((chip) => ({
    id: chip.id,
    label: translate(chip.labelKey),
    icon: chip.icon }));
}

// ── Helper: convert a CreatorBackground to a GradientDefinition ───────
// Used to seed the GradientEditor when the sheet opens.
export function backgroundToGradient(bg: CreatorBackground): GradientDefinition {
  if (bg.type === 'gradient' && bg.gradientStops && bg.gradientStops.length >= 2) {
    return {
      type: 'linear',
      angle: bg.gradientAngle ?? 180,
      stops: bg.gradientStops.map((s) => ({
        id: makeStableId('stop'),
        position: s.position,
        color: fromHexString(s.color) ?? { space: 'srgb', r: 0, g: 0, b: 0, a: 1 } })) };
  }
  // Default: two stops from value/secondaryValue.
  const startColor = fromHexString(bg.value) ?? { space: 'srgb' as const, r: 0.1, g: 0.1, b: 0.1, a: 1 };
  const endColor = fromHexString(bg.secondaryValue ?? '#f5f5f5') ?? { space: 'srgb' as const, r: 0.96, g: 0.96, b: 0.96, a: 1 };
  return {
    type: 'linear',
    angle: bg.gradientAngle ?? 180,
    stops: [
      { id: makeStableId('stop'), position: 0, color: startColor },
      { id: makeStableId('stop'), position: 1, color: endColor },
    ] };
}
