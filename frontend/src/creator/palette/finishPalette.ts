/**
 * The creator finish palette.
 *
 * A canvas finish is artwork content, not app chrome. A poster or a Look is
 * exported and published, so its background must look the same whether the app is
 * in light or dark mode — a deep ink ground does not invert with the interface.
 * What *is* themed is everything around it: the sheet, its labels and its rings
 * come from ThemeContext as usual. The existing code in
 * `creator/look/backgroundSheet/backgroundSheetShared.ts` already states this
 * rule; this module keeps the rule and replaces the values.
 *
 * What was replaced: the previous swatch list was `White, Black, Dark, Light,
 * Silver` and the previous gradients were `Dark to Light, Warm, Cool, Neutral,
 * Sunset, Ocean`. Five of those names describe a lightness level rather than a
 * material, and "Neutral"/"Cool"/"Warm" gradient names describe temperature
 * rather than anything a seller could choose on purpose. A palette whose entries
 * are named after their own brightness reads as decoration chosen value by value.
 *
 * The families here are the ones this product already paints with — warm neutral
 * ink through bone, clay and ochre, the app's deep greens, its deep reds — each
 * finish declaring which text token sits on it, chosen from luminance rather than
 * from a hardcoded black or white.
 *
 * Deliberately absent:
 * - `antiqueGold` (#C9A46A) and `bronze` (#8A6A3F). constants/colors.ts marks
 *   both `@deprecated` and says creator surfaces should use neutral tokens per
 *   AGENTS.md §4, and the colour census over this source tree found #C9A46A to be
 *   the single most-used literal in the app, across nineteen files. A background
 *   picker is the place most likely to add another gold rectangle, so the warm
 *   family here is carried by the brand's own cream neutrals and by darkening
 *   them, not by the accent. `bone-wash` reaches its far end by dimming the brand
 *   surface, which is a continuation of a colour the product already has.
 * - The generic dark-navy trio (#1a1a2e, #16213e, #0f3460) and the blue-grey
 *   ramp (#222f3e … #dfe6e9) the poster surface used. Those belong to no decision
 *   this product made.
 */
import { isLightColor } from '../../components/poster/shared/colorUtils';

export type FinishFamily = 'neutral' | 'warm' | 'forest' | 'wine';

export interface CanvasFinish {
  /** Stable id. Stored on the composition, so an id's value must never change. */
  id: string;
  /** Copy key inside the `creator` namespace: `background.<id>`. */
  nameKey: string;
  family: FinishFamily;
  /** One stop is a solid finish. Two or three describe a gradient. */
  stops: readonly string[];
  /**
   * Which caption ink a person's text should use on this finish. This is content,
   * not chrome: a published poster keeps its ink when the app theme inverts, so
   * text drawn on the artwork resolves to the artwork's own ink rather than to a
   * theme token that would flip with the interface.
   */
  caption: 'ink' | 'bone';
  /** Why this finish exists, so the set can be argued about rather than grown. */
  reason: string;
}

export interface CanvasGradientFinish extends Omit<CanvasFinish, 'reason'> {
  /**
   * Two stops, because that is what the background sheet's quick-select carries
   * (`value` and `secondaryValue`). A preset that declared three stops would
   * render as something other than what it declares. The GradientEditor next to
   * the presets is where a person builds a gradient with more stops.
   */
  stops: readonly [string, string];
}

/** Hue bounds per family. The test checks each finish against its own family. */
export const FAMILY_HUES: Record<FinishFamily, [number, number]> = {
  neutral: [-1, -1], // achromatic: no hue to check
  warm: [20, 55],
  forest: [130, 165],
  wine: [330, 360],
};

export const CANVAS_FINISHES: readonly CanvasFinish[] = [
  {
    id: 'ink',
    nameKey: 'background.ink',
    family: 'neutral',
    stops: ['#0A0A0A'],
    caption: 'bone',
    reason: 'The darkest surface the app already defines. Highest contrast for captions and product photography.',
  },
  {
    id: 'graphite',
    nameKey: 'background.graphite',
    family: 'neutral',
    stops: ['#1F1F1F'],
    caption: 'bone',
    reason: 'One step above ink: carries a caption without the harshness of pure black.',
  },
  {
    id: 'slate',
    nameKey: 'background.slate',
    family: 'neutral',
    stops: ['#3A3A3A'],
    caption: 'bone',
    reason: 'Mid neutral for posts showing a dark object on a dark ground.',
  },
  {
    id: 'stone',
    nameKey: 'background.stone',
    family: 'neutral',
    stops: ['#5C5C5C'],
    caption: 'bone',
    reason: 'A mid grey dark enough that white captions clear WCAG AA on it (6.5:1). Lighter greys look like a neutral swatch and fail contrast.',
  },
  {
    id: 'bone',
    nameKey: 'background.bone',
    family: 'warm',
    stops: ['#F4F0E8'],
    caption: 'ink',
    reason: 'The brand surface. The product\'s own light ground rather than a generic off-white.',
  },
  {
    id: 'paper',
    nameKey: 'background.paper',
    family: 'warm',
    stops: ['#FFFFFF'],
    caption: 'ink',
    reason: 'Plain paper for listings where the item is the whole composition.',
  },
  {
    id: 'forest',
    nameKey: 'background.forest',
    family: 'forest',
    stops: ['#215634'],
    caption: 'bone',
    reason: 'The app\'s own deep green: holding, appreciation and verified-value posts.',
  },
  {
    id: 'moss',
    nameKey: 'background.moss',
    family: 'forest',
    stops: ['#2D6A4F'],
    caption: 'bone',
    reason: 'The lighter step of the app\'s green, taken from the value this product already paints with. A lighter green (for example #40916C) reaches only 4.0:1 against white, which is not enough for a caption.',
  },
  {
    id: 'wine',
    nameKey: 'background.wine',
    family: 'wine',
    stops: ['#5F1616'],
    caption: 'bone',
    reason: 'Deep red for drops, ending soon, and price-drop posts.',
  },
  {
    id: 'plum',
    nameKey: 'background.plum',
    family: 'wine',
    stops: ['#6B3245'],
    caption: 'bone',
    reason: 'Warm red-plum for editorial and styling posts.',
  },
];

/**
 * Gradients are pairs inside one family. A gradient that crosses families is where
 * generated interfaces go wrong: Sunset into Lavender into Aurora spans warm,
 * violet and cyan at once, which reads as a random surface rather than a material.
 */
export const CANVAS_GRADIENTS: readonly CanvasGradientFinish[] = [
  {
    id: 'ink-wash',
    nameKey: 'background.inkWash',
    family: 'neutral',
    stops: ['#0A0A0A', '#3A3A3A'],
    caption: 'bone',
  },
  {
    id: 'bone-wash',
    nameKey: 'background.boneWash',
    family: 'warm',
    stops: ['#F4F0E8', '#D8CEBE'],
    caption: 'ink',
  },
  {
    id: 'forest-wash',
    nameKey: 'background.forestWash',
    family: 'forest',
    stops: ['#215634', '#2D6A4F'],
    caption: 'bone',
  },
  {
    id: 'wine-wash',
    nameKey: 'background.wineWash',
    family: 'wine',
    stops: ['#5F1616', '#8A4A5A'],
    caption: 'bone',
  },
];

/**
 * The two inks artwork is allowed to write with. Content values, not theme values:
 * a published finish keeps its caption ink in both app themes, and these are the
 * only text colours the palette can produce, which is what keeps a caption
 * readable on every finish in the set.
 */
export const ART_CAPTIONS = {
  ink: '#0A0A0A',
  bone: '#FFFFFF',
} as const;

/** The caption ink a finish asks for. */
export function finishCaptionColor(finish: { caption: 'ink' | 'bone' }): string {
  return ART_CAPTIONS[finish.caption];
}

/**
 * Whether a finish's declared caption matches its own luminance. A finish that
 * declares dark ink on a dark ground is a mistake in the palette, and the test
 * catches it before a person does.
 */
export function finishCaptionMatchesLuminance(finish: { stops: readonly string[]; caption: 'ink' | 'bone' }): boolean {
  const needsInk = isLightColor(finish.stops[0]);
  return needsInk ? finish.caption === 'ink' : finish.caption === 'bone';
}
