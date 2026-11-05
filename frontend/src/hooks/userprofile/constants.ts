// Layout geometry for the public user-profile surface — shared between the
// screen orchestrator, the scroll hook, and the extracted chrome components.
export const COVER_HEIGHT = 160;
// Grid gaps are no longer owned here: Shop/Looks/Boards all read `Space.sm`
// (8dp, the shared feed grammar) at the call sites, so the 2dp/4dp
// authorities were deleted rather than allowed to keep contradicting them.
export const CARD_ASPECT = 1;
export const SHOP_COLS = 3;
export const LOOK_COLS = 3;
export const COLLAPSED_BAR_HEIGHT = 50;
export const PROFILE_WEB_BASE = 'https://thryftverse.com';
