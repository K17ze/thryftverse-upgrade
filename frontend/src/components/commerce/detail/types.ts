/**
 * Shared family-aware types for the commerce detail system.
 *
 * These types let the three product-detail families (direct, auction,
 * co_own) share one set of primitives while expressing different
 * transaction priorities through typed variants — without creating
 * duplicate V2 components.
 *
 * Per spec 05 (Shared Component Art Direction):
 *   - one shared system;
 *   - consistency through spacing, typography, motion, interaction,
 *     disclosure and dock behaviour — not through identical rounded
 *     cards;
 *   - family variants change composition weight, not the component
 *     boundary.
 */

/** The three product-detail families. */
export type CommerceDetailFamily = 'direct' | 'auction' | 'co_own';

/**
 * Compact width threshold for product-detail surfaces.
 *
 * Per spec 05 §4: below this width, identity density switches to
 * compact, media height shrinks, and the dock stacks its actions
 * to prevent label truncation. All three product-detail screens
 * and the shared dock must use this single threshold so that a
 * compact-width device sees consistent behaviour across identity,
 * media and dock.
 */
export const COMMERCE_DETAIL_COMPACT_WIDTH = 390;

/**
 * Product-detail media-stage viewport fraction — the height contract for
 * the dominant object of the detail page.
 *
 * The media stage is the first viewport's dominant object (COMPOSITION_GUIDE
 * MediaStageScreen: "Media is the dominant object and the primary colour of
 * the screen"). The fractions are authored against reference evidence:
 * eBay's item page gives the media gallery the top half of the page
 * (`vi_media_gallery_fragment_layout` + the `vi_pages_thumbnail_image`
 * rail family, eBay 6.280 resource inventory) and Depop's item carousel
 * runs roughly half the viewport. Compact widths take the lower fraction
 * so the identity chapter's title + price still peek below the stage —
 * item truth stays above the fold without starving the media.
 *
 * These values establish the screen's silhouette. A mechanical sweep must
 * not shave them (a hit-target offset once did, dropping the stage under
 * its dominance bar); the loading skeleton receives the same fraction via
 * its `heroFraction` prop so loading→populated geometry never shifts.
 */
export const COMMERCE_DETAIL_MEDIA_STAGE_FRACTION = {
  compact: 0.46,
  standard: 0.52,
} as const;

/** Media-stage viewport fraction for a detail screen at the shared
 *  commerce-compact threshold. Pure so the dominance contract is testable
 *  without mounting the screen. */
export function commerceDetailMediaStageFraction(isCommerceCompact: boolean): number {
  return isCommerceCompact
    ? COMMERCE_DETAIL_MEDIA_STAGE_FRACTION.compact
    : COMMERCE_DETAIL_MEDIA_STAGE_FRACTION.standard;
}

/**
 * Section rhythm variants.
 *
 * Per spec 05 §2:
 *   - standard: existing simple section.
 *   - editorial: stronger heading, more breathing room, no divider.
 *   - compact: disclosure row with minimal vertical spacing.
 *   - continuation: no heading or divider.
 *   - legal: subdued, collapsed-first.
 *   - discovery: visual heading and rail spacing.
 */
export type CommerceDetailSectionVariant =
  | 'standard'
  | 'editorial'
  | 'compact'
  | 'continuation'
  | 'legal'
  | 'discovery';

/** Identity density — controls title size and vertical rhythm. */
export type CommerceDetailIdentityDensity = 'compact' | 'standard';

/**
 * Dock layout strategy.
 *
 * Per spec 05 §4:
 *   - inline: actions sit on the right of the value cluster.
 *   - stacked: actions sit below the value cluster, full width.
 *   - auto: inline on sufficient width, stacked on compact widths.
 */
export type CommerceDetailDockLayout = 'inline' | 'stacked' | 'auto';
