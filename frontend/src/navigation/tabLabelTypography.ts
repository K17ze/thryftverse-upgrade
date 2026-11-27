import type { TextStyle } from 'react-native';
import { TypographyV2 } from '../theme/typography.v2';
import { TAB_SELECTION_CHROME } from './tabSelectionChrome';

// Use a common baseline. The ink rule and glyph state indicate selection.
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
