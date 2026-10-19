// Layout geometry for the public user-profile surface — shared between the
// screen orchestrator, the scroll hook, and the extracted chrome components.
export const COVER_HEIGHT = 160;
// Depop shop-grid geometry (com.depop base.apk, resources.arsc):
// `grid_spacing = 2dp` and `item_grid_square_product` carries
// `layout_constraintDimensionRatio="H,1:1"` — a dense, square, media-only
// mosaic. The grid runs edge-to-edge so the inventory is the colour.
export const GRID_GAP = 2;
export const CARD_ASPECT = 1;
export const SHOP_COLS = 3;
export const LOOK_GAP = 4;
export const LOOK_COLS = 3;
export const COLLAPSED_BAR_HEIGHT = 50;
export const PROFILE_WEB_BASE = 'https://thryftverse.com';
