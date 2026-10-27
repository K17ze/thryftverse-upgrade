/**
 * SheetChrome — the single measured authority for bottom-sheet geometry.
 *
 * Evidence supplied by the repository's reference resource tables:
 * - com.pinterest, com.depop and com.ebay.mobile all name the 32dp × 4dp
 *   Material bottom-sheet drag handle and the 20dp bottom padding below it.
 * - com.ebay.mobile names a 24dp bottom-sheet corner radius; this app's named
 *   role is `Radius.sheet`.
 * - All three apps name a 640dp bottom-sheet maximum width.
 * - com.pinterest names a 60dp bottom-sheet header cell; all three name
 *   `m3_btn_dialog_btn_min_width` = 64dp and `abc_alert_dialog_button_dimen`
 *   = 48dp.
 * - The tables name `mtrl_min_touch_target_size` = 48dp,
 *   `min_touch_target_unit` = 48dp, `abc_action_button_min_height_material` =
 *   48dp, and Depop `click_area_height` = 48dp; this app's aliases are
 *   imported below.
 *
 * Bounded negative result: com.snapchat.android strips 3,809 of its 3,864
 * resource names, so it names none of these. That is a limitation of that
 * artifact, not a licence to leave our sheet unmeasured.
 */
import { Control, HitSlop, Radius } from './designTokens';
import { IconHitTarget } from './iconTokens';
import { useWindowDimensions } from 'react-native';

export const SheetChrome = {
  /** eBay `bottom_sheet_corner_radius` = 24dp; use the app's named sheet role. */
  radius: Radius.sheet,
  grabber: {
    /** Pinterest, Depop and eBay `m3_comp_sheet_bottom_docked_drag_handle_width` = 32dp. */
    width: 32,
    /** Pinterest, Depop and eBay `m3_comp_sheet_bottom_docked_drag_handle_height` = 4dp. */
    height: 4,
    borderRadius: Radius.full,
  },
  handle: {
    /** The reference touch dimensions are 48dp; the app's row token owns that value. */
    touchHeight: Control.row,
    /** Pinterest, Depop and eBay `m3_bottom_sheet_drag_handle_bottom_padding` = 20dp. */
    bottomPadding: 20,
  },
  /** Pinterest `bottom_sheet_header_cell_height` = 60dp. */
  header: {
    minHeight: 60,
  },
  done: {
    /** Pinterest, Depop and eBay `m3_btn_dialog_btn_min_width` = 64dp. */
    minWidth: 64,
    /** Pinterest, Depop and eBay `abc_alert_dialog_button_dimen` = 48dp. */
    minHeight: Control.row,
  },
  /** Pinterest, Depop and eBay `material_bottom_sheet_max_width` = 640dp. */
  maxWidth: 640,
  /** The app's three named 48dp touch aliases, all resolving to the same evidence. */
  touchTarget: {
    row: Control.row,
    hitSlop: HitSlop.target,
    icon: IconHitTarget.preferred,
  },
} as const;

export interface SheetFrame {
  width: number;
  left: number;
  right: number;
}

/** Return the absolute-positioning frame for a centred, width-capped sheet. */
export function sheetFrameFor(windowWidth: number, cap: number = SheetChrome.maxWidth): SheetFrame {
  const width = Math.min(windowWidth, cap);
  // The leftover width is split equally between the two sides to centre the frame.
  const inset = (windowWidth - width) / 2;
  return { width, left: inset, right: inset };
}

/**
 * Return the width available to a sheet's own body, including the same cap and
 * centred side insets as `sheetFrameFor`. Consumers must not use raw
 * `windowWidth` inside a capped sheet: the body is laid out in the capped frame,
 * so raw window geometry can make grids and previews wider than their container.
 */
export function sheetContentWidthFor(windowWidth: number, cap: number = SheetChrome.maxWidth): number {
  return sheetFrameFor(windowWidth, cap).width;
}

/** React hook counterpart for sheet content that follows window rotation. */
export function useSheetContentWidth(cap: number = SheetChrome.maxWidth): number {
  const { width: windowWidth } = useWindowDimensions();
  return sheetContentWidthFor(windowWidth, cap);
}
