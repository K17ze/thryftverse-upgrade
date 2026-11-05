// Layout geometry for the owner-profile (MyProfile) surface — shared between
// the screen orchestrator, the scroll hook, and the extracted components.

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
