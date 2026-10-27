import type { TextStyle } from 'react-native';
import { TypographyV2 } from '../theme/typography.v2';
import { TAB_SELECTION_CHROME } from './tabSelectionChrome';

// TypographyV2 has no dedicated 14pt tab-label role. The selected label uses
// the existing 14pt body role; the unselected label keeps the existing 12pt
// meta role. Both use the fixed single-line chrome box owned by the tab bar.
export const TAB_LABEL_TYPOGRAPHY = {
  selected: TypographyV2.body,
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
