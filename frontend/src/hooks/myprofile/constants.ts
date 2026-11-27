// Layout geometry for the owner-profile (MyProfile) surface — shared between
// the screen orchestrator, the scroll hook, and the extracted components.

import { FeedLayout } from '../../theme/designTokens';

// A profile cover is identity media, not a thin toolbar backdrop. At 200pt it
// retains a useful crop on common phone widths while leaving the avatar/stats
// seam outside the cover-control layer.
export const COVER_HEIGHT = 200;

// Grid gap is no longer owned here: the profile grids read `Space.sm` (8dp,
// the shared feed grammar) at the call sites, so a second 2dp authority was
// deleted rather than allowed to keep contradicting them.
export const GRID_COLS = 3;
export const CARD_ASPECT = 1;

/** Maximum number of pinned/featured listings in the shop grid. */
export const MAX_FEATURED = 8;

// ── Shop-mosaic cell geometry ────────────────────────────────────────────────
// FlashList divides its own content box into equal columns, so the gutter has
// to live inside the cell — a margin on the tile cannot move the column
// boundary. Every cell therefore pads half the published gutter, which makes
// the outer rail the other half and gives every tile the same width with
// exactly `FeedLayout.gridGap` between neighbours.
//
// This also corrects a latent geometry defect. The previous model padded only
// the inner columns under the heading "edge-to-edge square cells"; against
// equal FlashList columns that rendered 130dp edge tiles beside 122dp inner
// tiles under a 124.67dp tile height — neither square nor equal-width,
// contradicting its own stated intent. The mosaic keeps its edge-to-edge
// intent (outer rail = half the gutter) and now actually ships it, with tile
// width resolved by the one formula the app tests (gridColumnsContract).
export const SHOP_GRID_CELL_PAD = FeedLayout.gridGap / 2;
export const SHOP_GRID_ROW_GAP = FeedLayout.gridGap;

/** Visible tile width for the shop mosaic in a `windowWidth` dp window. */
export function shopTileWidth(windowWidth: number): number {
  // The outer rail is the cell pad, so the edge margin the published formula
  // resolves against is the same half-gutter.
  return FeedLayout.tileWidth(windowWidth, GRID_COLS, SHOP_GRID_CELL_PAD);
}

/** Media height for a shop tile (this surface is 1:1 — CARD_ASPECT). */
export function shopCardHeight(windowWidth: number): number {
  return shopTileWidth(windowWidth) * CARD_ASPECT;
}
