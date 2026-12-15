/**
 * The home feed's editorial rhythm — one source of truth for which tile is
 * the dominant object and the geometry it reserves.
 *
 * REA grounding (2026-12-14, rea CLI 6.3.0 / JADX): Pinterest 14.43.0 keeps
 * its home as `com.pinterest.feature.home.mainfeed.HomeFeedFragment` over a
 * tuned tab pager (`fragment_home_feed_view_pager_with_tuner.xml`,
 * `HomeFeedTunerTab`) and reserves the grid's loading geometry up front
 * (`grid_placeholder_loading_layout.xml`, `rounded_rect_grid_pin_placeholder`,
 * `grid_placeholder_loading_gradient`). Instagram 454.0.0.54.77 hashes every
 * resource name (0 tray/feed hits across 7,202 res entries — name recovery
 * failed), so its side falls back to the documented home grammar: a story
 * tray over a large-media feed. Both references open with one dominant media
 * object above the fold rather than a field of equal cards.
 *
 * This feed therefore opens with a full-span editorial hero — the serve's
 * top unit, cropped to one authored frame — and varies below it with the
 * featured rhythm. The hero is a composition decision over real feed data:
 * no item is invented, reordered or fabricated to fill the slot.
 */
import { FeedLayout } from '../../theme/designTokens';
import type { HomeDiscoveryItemVM } from '../../presentation/homeDiscoveryViewModel';

/**
 * The hero's authored media height ÷ width. Every editorial unit is this
 * shape regardless of the listing's natural ratio — the cover crops to the
 * frame at its authored focal point, so the dominant object is a design
 * decision, not whatever the upload happened to be. A fixed ratio (not a
 * clamp) is deliberate: the loading skeleton reserves the exact final
 * geometry, so data landing never shifts the first viewport.
 */
export const HERO_MEDIA_HEIGHT_RATIO = 1.05;

/**
 * Featured rhythm for the products after the hero: block sizes 6–10, never
 * identical twice in a row, so the breaks read as an authored cadence rather
 * than a mechanical every-8th (and never random — randomness would cause
 * layout jumps on data refresh).
 */
const FEATURED_RHYTHM = [7, 9, 6, 10, 8] as const;

/** The rhythm's own break decision, over products counted after the hero. */
function rhythmFeatured(rhythmIndex: number): boolean {
  let pos = 0;
  let i = rhythmIndex;
  while (i >= FEATURED_RHYTHM[pos % FEATURED_RHYTHM.length]) {
    i -= FEATURED_RHYTHM[pos % FEATURED_RHYTHM.length];
    pos++;
  }
  return i === FEATURED_RHYTHM[pos % FEATURED_RHYTHM.length] - 1;
}

/**
 * Whether the tile at `index` is the feed's editorial unit: index 0 opens as
 * the hero (the dominant object above the fold); later breaks follow the
 * varied rhythm so the grid never reads as a uniform card field. Every block
 * is ≥6 products, so two editorial tiles are never adjacent.
 */
export function isEditorialIndex(index: number): boolean {
  return index === 0 || rhythmFeatured(index - 1);
}

/**
 * Width a full-span tile renders at on `gridColumns` columns: the tile
 * widths plus the gutters between them. The masonry renderer and the loading
 * skeleton both resolve the hero through this one formula, so first paint
 * and loaded content share the dominant object's exact geometry.
 */
export function editorialRowWidth(gridTileWidth: number, gridColumns: number): number {
  return gridTileWidth * gridColumns + FeedLayout.gridGap * (gridColumns - 1);
}

/** The hero's reserved media height for a resolved row width. */
export function heroMediaHeight(rowWidth: number): number {
  return Math.round(rowWidth * HERO_MEDIA_HEIGHT_RATIO);
}

/**
 * The editorial variant of a feed tile — pure decoration applied where the
 * feed data is built, so the rendered item's identity is stable across
 * renders. Featured spans the row; the media frame is the authored hero
 * ratio; the measured-ratio reservation is dropped because it would restore
 * the listing's natural (potentially very tall) crop on a later visit and
 * desync the skeleton's reserved geometry from what renders.
 */
export function toEditorialTile(vm: HomeDiscoveryItemVM): HomeDiscoveryItemVM {
  return {
    ...vm,
    featured: true,
    mediaHeightRatio: HERO_MEDIA_HEIGHT_RATIO,
    media: { ...vm.media, measurementKey: undefined },
  };
}