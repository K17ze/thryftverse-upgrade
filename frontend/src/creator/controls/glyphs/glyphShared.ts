/**
 * Shared constants and props for the CreatorGlyph renderers.
 *
 * All glyphs share one optical system, the house grammar measured from a
 * real editor icon store (metrics only — paths are our own):
 *   - 24×24 viewBox
 *   - 2.0 stroke width, round caps and joins
 *   - CONTAINER glyphs (rounded-square nouns: layout, gif, text-bg,
 *     sticker, adjust…) draw the 20×20 centerline box at x/y 2..22 with a
 *     5-unit corner radius → a 22×22 outer live area spanning 1..23.
 *   - OPEN glyphs span ≥18 on their major axis; everything stays inside
 *     [1,23] including half the stroke.
 *   - Selected variants are SOLID silhouettes whose interior meaning is
 *     kept as evenodd knockouts — never a filled blob.
 */
export const STROKE_WIDTH = 2.0;
export const STROKE_LINECAP = 'round';
export const STROKE_LINEJOIN = 'round';

/** The shared rounded-square container: 20×20 centerline at 2..22, r=5. */
export const GLYPH_CONTAINER = { x: 2, y: 2, size: 20, radius: 5 } as const;
/** Glyph artwork may use the full 1..23 live area including stroke. */
export const GLYPH_LIVE_MIN = 1;
export const GLYPH_LIVE_MAX = 23;

/** Centerline path for the shared container box (20×20 @2..22, r5). */
export const CONTAINER_D =
  'M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5z';

/**
 * The 24-grid stroke weight that renders at the same optical weight as the
 * Ionicons outline set beside it — kept ONLY for the handful of plugin
 * tools that still fall back to an AppIcon inside a rail row. Creator
 * glyphs own the rails now and render at the house weight (2.0).
 */
export const IONICONS_MATCH_STROKE = 1.5;
/**
 * Dashed guide strokes use square dash ends. A round cap adds ~1px of
 * painted length at both ends of every dash, which fuses the family's
 * 2–3 unit dashes and 2-unit gaps into a visually solid line — `butt`
 * keeps the dasharray legible as actual dashes.
 */
export const DASH_LINECAP = 'butt';

export interface GlyphRenderProps {
  selected: boolean;
  /**
   * Stroke weight in 24-grid units (default {@link STROKE_WIDTH}).
   * Plugin tools rendering an AppIcon fallback may pass
   * {@link IONICONS_MATCH_STROKE}; authored glyphs use the house weight.
   */
  strokeWidth?: number;
}
