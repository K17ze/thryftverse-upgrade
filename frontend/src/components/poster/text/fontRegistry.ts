/**
 * Font registry for the poster text overlay system.
 *
 * Everything offered here is a face this app bundles, can draw on screen, and
 * can draw again when the poster is exported. The authority for that list is
 * `modules/thryft-media-export/src/textFaces.ts`; this file maps its own option
 * keys onto those faces and offers nothing else.
 *
 * What used to be offered, and why it is gone:
 *   - Impact, Georgia, Times New Roman, Helvetica, Courier and a generic
 *     "System" entry. Android has none of these. The picker rendered six pills
 *     that all previewed as the platform font, a person chose one of them, and
 *     the published artwork carried the platform default. Six options that all
 *     mean the same thing are not a font picker.
 *   - A "Mono" option wired to Inter regular. Inter is not a monospace face, so
 *     the label promised a typographic property the rendering did not have. A
 *     monospace option returns only when a monospace face is bundled.
 *
 * The remaining weights of Inter are kept as separate options because this
 * surface sets weight through the family name rather than a bold control; they
 * are labelled as weights, not presented as different faces.
 *
 * @module fontRegistry
 */

// ── Types ───────────────────────────────────────────────────────────────────

export type FontFamily =
  // One typeface, its available weights.
  | 'bold'
  | 'classic'
  | 'modern'
  // Display.
  | 'anton'
  | 'bebas'
  // Serif.
  | 'playfair'
  // Hand script.
  | 'caveat'
  | 'dancing'
  // Rounded and vintage display.
  | 'pacifico'
  | 'lobster'
  // Retro.
  | 'pressstart';

export type FontCategory =
  | 'sans'
  | 'serif'
  | 'display'
  | 'handwriting'
  | 'decorative';

export const FONT_CATEGORIES: readonly FontCategory[] = [
  'sans',
  'display',
  'serif',
  'handwriting',
  'decorative',
];

// ── Font map: FontFamily → the bundled font file name ───────────────────────

/**
 * Maps each FontFamily key to the family string used by Text/TextInput. Every
 * value is a weight listed in the shared face catalog, so the same key renders
 * in the export path as well.
 */
export const FONT_MAP: Record<FontFamily, string> = {
  bold: 'Inter_700Bold',
  classic: 'Inter_600SemiBold',
  modern: 'Inter_500Medium',
  anton: 'Anton_400Regular',
  bebas: 'BebasNeue_400Regular',
  playfair: 'PlayfairDisplay_400Regular',
  caveat: 'Caveat_400Regular',
  dancing: 'DancingScript_400Regular',
  pacifico: 'Pacifico_400Regular',
  lobster: 'Lobster_400Regular',
  pressstart: 'PressStart2P_400Regular',
};

// ── Font options for the picker UI ──────────────────────────────────────────

export interface FontOption {
  key: FontFamily;
  label: string;
  /** The real typeface a person is choosing, named as it is named. */
  typeface: string;
  category: FontCategory;
  /** Short preview text rendered in the font itself */
  preview: string;
}

/**
 * Eleven options across nine typefaces: one entry per distinct face, plus the
 * three Inter weights this surface needs to set weight. Grouped by category for
 * the picker.
 */
export const FONT_OPTIONS: FontOption[] = [
  // Sans — one face, three weights.
  { key: 'modern', label: 'Inter Medium', typeface: 'Inter', category: 'sans', preview: 'Aa' },
  { key: 'classic', label: 'Inter SemiBold', typeface: 'Inter', category: 'sans', preview: 'Aa' },
  { key: 'bold', label: 'Inter Bold', typeface: 'Inter', category: 'sans', preview: 'Aa' },
  // Display.
  { key: 'anton', label: 'Anton', typeface: 'Anton', category: 'display', preview: 'Aa' },
  { key: 'bebas', label: 'Bebas Neue', typeface: 'Bebas Neue', category: 'display', preview: 'Aa' },
  { key: 'lobster', label: 'Lobster', typeface: 'Lobster', category: 'display', preview: 'Aa' },
  // Serif.
  { key: 'playfair', label: 'Playfair Display', typeface: 'Playfair Display', category: 'serif', preview: 'Aa' },
  // Hand script.
  { key: 'caveat', label: 'Caveat', typeface: 'Caveat', category: 'handwriting', preview: 'Aa' },
  { key: 'dancing', label: 'Dancing Script', typeface: 'Dancing Script', category: 'handwriting', preview: 'Aa' },
  // Rounded and retro.
  { key: 'pacifico', label: 'Pacifico', typeface: 'Pacifico', category: 'decorative', preview: 'Aa' },
  { key: 'pressstart', label: 'Press Start 2P', typeface: 'Press Start 2P', category: 'decorative', preview: 'Aa' },
];

// ── Category labels for grouped display ─────────────────────────────────────

export const CATEGORY_LABELS: Record<FontCategory, string> = {
  sans: 'Sans',
  serif: 'Serif',
  display: 'Display',
  handwriting: 'Script',
  decorative: 'Display type',
};

// ── Size constants ──────────────────────────────────────────────────────────

export const FONT_SIZE_MIN = 12;
export const FONT_SIZE_MAX = 72;
export const FONT_SIZE_DEFAULT = 24;

export const STROKE_WIDTH_MIN = 1;
export const STROKE_WIDTH_MAX = 8;
export const STROKE_WIDTH_DEFAULT = 2;
