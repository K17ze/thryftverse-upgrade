// Layout geometry for the owner-profile (MyProfile) surface — shared between
// the screen orchestrator, the scroll hook, and the extracted components.

// A profile cover is identity media, not a thin toolbar backdrop. At 200pt it
// retains a useful crop on common phone widths while leaving the avatar/stats
// seam outside the cover-control layer.
export const COVER_HEIGHT = 200;

// Depop shop-grid geometry (com.depop base.apk, resources.arsc):
// `grid_spacing = 2dp`, `item_grid_square_product` is `H,1:1` — a dense
// square mosaic, edge-to-edge. The owner's closet uses the same grammar.
export const GRID_GAP = 2;
export const GRID_COLS = 3;
export const CARD_ASPECT = 1;

/** Maximum number of pinned/featured listings in the shop grid. */
export const MAX_FEATURED = 8;
