/**
 * SheetChrome — the single measured authority for bottom-sheet geometry.
 *
 * Evidence supplied by the repository's reference resource tables:
 * - com.pinterest, com.depop and com.ebay.mobile all name the 32dp × 4dp
 *   Material bottom-sheet drag handle and the 20dp bottom padding below it.
 * - com.ebay.mobile names a 24dp bottom-sheet corner radius; this app's named
 *   role is `Radius.sheet`.
 * - All three apps name a 640dp bottom-sheet maximum width.
 * - com.pinterest's Gestalt sheet header is `comp_sheet_header_min_height`
 *   = 64dp (its app-level `bottom_sheet_header_cell_height` = 60dp is the
 *   legacy cell variant); all three name `m3_btn_dialog_btn_min_width` = 64dp
 *   and `abc_alert_dialog_button_dimen` = 48dp.
 * - The tables name `mtrl_min_touch_target_size` = 48dp in all three apps and
 *   `min_touch_target_unit` = 48dp alongside `abc_action_button_min_height_material`
 *   = 48dp; this app's aliases are imported below.
 *   (An earlier revision also cited a Depop `click_area_height` = 48dp. That key
 *   is not in the retained table — `.flagship/oct26-chrome-audit/
 *   chrome-standard-table.txt` names the 48dp floor as
 *   `mtrl_min_touch_target_size` / `min_touch_target_unit` only. The conclusion
 *   was right; the citation was not, so it is removed rather than repeated.)
 *
 * Bounded negative result: com.snapchat.android strips 3,809 of its 3,864
 * resource names, so it names none of these. That is a limitation of that
 * artifact, not a licence to leave our sheet unmeasured.
 */
import { ChromeGeometry, Control, HitSlop, Radius } from './designTokens';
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
  /**
   * Pinterest `comp_sheet_header_min_height` = 64dp (sema-tokens.md §9) — the
   * Gestalt header component's own min height, read from `ChromeGeometry` so
   * the sheet authority and the chrome grammar publish one number.
   * `bottom_sheet_header_cell_height` = 60dp is the app-level header *cell*
   * this field used to cite; the comp token is the designed value.
   */
  header: {
    minHeight: ChromeGeometry.sheetHeader,
  },
  /**
   * One row in the refinement (filter) list. eBay names this row outright in its
   * own resource table: `best_offer_simple_refine_item_height` = 56dp — a filter
   * option is taller than a settings row (48dp) because it carries a checkbox or
   * radio plus, often, a count. Read from com.ebay.mobile 6.277.0.3's
   * aapt2-decoded `resources.arsc` (1,707 named dimens).
   */
  refineRow: {
    minHeight: 56,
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

/** Narrowest sheet the content rows can lay out in without wrapping to slivers. */
const MIN_SHEET_WIDTH = 280;

/** Return the absolute-positioning frame for a centred, width-capped sheet. */
export function sheetFrameFor(windowWidth: number, cap: number = SheetChrome.maxWidth): SheetFrame {
  // A window width of 0 means dimensions have not synced yet (Android dimension
  // event race during a screen transition). Collapsing to that value rendered
  // every sheet as a ~30px sliver with 1-3 character text wraps; report an empty
  // frame instead so the consumer can skip a frame rather than draw a sliver.
  if (windowWidth <= 0) return { width: 0, left: 0, right: 0 };
  const width = Math.max(MIN_SHEET_WIDTH, Math.min(windowWidth, cap));
  // The leftover width is split equally between the two sides to centre the frame.
  const inset = Math.max(0, (windowWidth - width) / 2);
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
