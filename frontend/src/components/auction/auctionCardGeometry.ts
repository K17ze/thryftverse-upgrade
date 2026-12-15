import { AspectRatio, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

/**
 * Single source for the auction home's card media heights and text-block
 * reservations — the numbers `LiveComposition` draws with and `AuctionSkeletons`
 * reserves must agree, or every load is a geometry jump. `useAuctionHomeLayout`
 * closed the same drift for widths ("three private gutter models for one grid");
 * this closes it for heights.
 *
 * The *_RESERVE exports mirror the body styles of the cards named beside them.
 * A card that changes its body chrome (a row, a gap, a type role) must update
 * its reserve here in the same commit — `auctionHomeSkeletonGeometry.test.tsx`
 * pins the reserved totals against the published tokens so an unmirrored change
 * fails loudly.
 */

/** Featured card media height on narrow viewports (<360pt), where the featured
 *  lot spans the full content width: a width-derived portrait box would stand
 *  ~440pt tall there, so the composition keeps a fixed editorial height. */
export const FEATURED_IMAGE_HEIGHT_SMALL_WIDTH = 260;

/** Featured card media height when a single lot carries the whole composition
 *  (full content width, one object): tall enough to dominate, short of the
 *  narrow-viewport portrait box. */
export const FEATURED_IMAGE_HEIGHT_SOLO = 280;

/**
 * Featured lot media height in the wide editorial composition. The featured box
 * is a portrait crop of its column width — the same ratio grammar as the grid
 * cards (`AspectRatio.portrait`) — so the composition and its skeleton derive
 * one number instead of the composition hardcoding 300 while the skeleton
 * computed the ratio.
 */
export function featuredImageHeight(
  layout: { featuredWidth: number; isSmallWidth: boolean },
): number {
  if (layout.isSmallWidth) return FEATURED_IMAGE_HEIGHT_SMALL_WIDTH;
  return Math.round(layout.featuredWidth / AspectRatio.portrait);
}

/**
 * Supporting-tile media height: portrait crop of the supporting column width.
 * The tile used to draw `AspectRatio.landscape` — the only wider-than-tall
 * media on the surface, against the published media grammar (every non-square
 * media pair in the reference packages is taller than wide) and against the
 * featured/grid cards beside it.
 */
export function supportingTileImageHeight(columnWidth: number): number {
  return Math.round(columnWidth / AspectRatio.portrait);
}

/**
 * Reserved text block under a featured runway card (metadata-below variant):
 * mirrors `AuctionRunwayCard` belowBody — Space.md−2 top pad, brand (meta),
 * value lockup (priceHero + numericMeta equivalent), one title line (priceList)
 * and the meta row — with the body's Space.xs gaps between them.
 */
export const RUNWAY_CARD_BODY_RESERVE =
  Space.md - 2 + // belowBody paddingTop
  TypographyV2.meta.lineHeight + // brand
  TypographyV2.priceHero.lineHeight + TypographyV2.numericMeta.lineHeight + Space.xxs + // value lockup
  TypographyV2.priceList.lineHeight + // title (canonical one line)
  TypographyV2.meta.lineHeight + // meta row
  Space.xs * 3; // three body gaps (brand · value · title · meta)

/**
 * Reserved text block under a grid card: mirrors `AuctionGridCard` body —
 * Space.sm top pad, brand (meta), value (priceGrid), one title line (body) and
 * the meta row — with the body's Space.xs gaps.
 */
export const GRID_CARD_BODY_RESERVE =
  Space.sm + // body paddingTop
  TypographyV2.meta.lineHeight + // brand
  TypographyV2.priceGrid.lineHeight + // value (no equivalent line)
  TypographyV2.body.lineHeight + // title (canonical one line)
  TypographyV2.meta.lineHeight + // meta row
  Space.xs * 3; // three body gaps (brand · value · title · meta)

/**
 * Reserved text block under a supporting tile: mirrors `AuctionSupportingTile`
 * body — Space.xs top pad, brand, title, value and time (all meta/priceGrid
 * roles) — with the body's Space.xxs gaps.
 */
export const SUPPORTING_TILE_BODY_RESERVE =
  Space.xs + // body paddingTop
  TypographyV2.meta.lineHeight + // brand
  TypographyV2.meta.lineHeight + // title
  TypographyV2.priceGrid.lineHeight + // value
  TypographyV2.meta.lineHeight + // time
  Space.xxs * 3; // three body gaps (brand · title · value · time)