import type { TextStyle } from 'react-native';
import { TypographyV2 } from '../theme/typography.v2';
import { TAB_SELECTION_CHROME } from './tabSelectionChrome';

// Nav labels sit at the type floor — 11–12sp in the references (Depop's Aktiv
// nav label ≈12sp; eBay's `ui_bottom_navigation_view` = 9sp) — and 12pt is the
// smallest size this system publishes, so both states read the `meta` role.
// Selected state carries no size or weight delta: the surfaceAlt pill behind
// the icon and the `textPrimary` tint already say which tab is live, which is
// exactly how M3 handles label emphasis. Both use the fixed single-line
// chrome box owned by the tab bar.
export const TAB_LABEL_TYPOGRAPHY = {
  selected: TypographyV2.meta,
  unselected: TypographyV2.meta,
} as const;

export function getTabLabelTypography(focused: boolean): TextStyle {
  const role = focused
    ? TAB_LABEL_TYPOGRAPHY.selected
    : TAB_LABEL_TYPOGRAPHY.unselected;

  return {
    fontSize: role.size,
    lineHeight: TAB_SELECTION_CHROME.labelLineHeight,
    fontFamily: role.fontFamily,
    fontWeight: role.weight,
    letterSpacing: role.letterSpacing,
  };
}
