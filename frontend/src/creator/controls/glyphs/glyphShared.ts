/**
 * Shared constants and props for the CreatorGlyph renderers.
 *
 * All glyphs share one optical system: 24×24 viewBox, 1.9 stroke width,
 * round caps and joins. See CreatorGlyph.tsx for the full spec.
 */
export const STROKE_WIDTH = 1.9;
export const STROKE_LINECAP = 'round';
export const STROKE_LINEJOIN = 'round';
/**
 * The 24-grid stroke weight that renders at the same optical weight as the
 * Ionicons outline set beside it. Ionicons strokes are baked at 32 font
 * units on a 512 em, so an Ionicons glyph renders size × 32/512 = size ×
 * 0.0625 of stroke; a CreatorGlyph path renders size × strokeWidth/24.
 * Setting strokeWidth = 1.5 makes the two equal at *every* render size
 * (24 × 0.0625 = 1.5). Surfaces that place CreatorGlyph next to Ionicons
 * pass this via the `strokeWidth` prop so the co-rendered row shares one
 * weight — the house weight (1.9) stays the default wherever creator
 * glyphs own the whole surface.
 */
export const IONICONS_MATCH_STROKE = 1.5;
/**
 * Dashed guide strokes use square dash ends. A round cap adds ~0.95px of
 * painted length at both ends of every dash, which fuses the family's 2–3
 * unit dashes and 2-unit gaps into a visually solid line — `butt` keeps the
 * dasharray legible as actual dashes.
 */
export const DASH_LINECAP = 'butt';

export interface GlyphRenderProps {
  selected: boolean;
  /**
   * Stroke weight in 24-grid units (default {@link STROKE_WIDTH}).
   * Pass {@link IONICONS_MATCH_STROKE} on surfaces that co-render Ionicons
   * so both families render at one optical weight.
   */
  strokeWidth?: number;
}
