import { describe, expect, it } from 'vitest';
import { ChromeGeometry } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { TAB_SELECTION_CHROME } from '../tabSelectionChrome';
import {
  TAB_LABEL_TYPOGRAPHY,
  getTabLabelTypography,
} from '../tabLabelTypography';

describe('tab label typography', () => {
  it('uses the same text geometry in both states', () => {
    const selected = getTabLabelTypography(true);
    const unselected = getTabLabelTypography(false);

    expect(TAB_LABEL_TYPOGRAPHY.selected).toBe(TypographyV2.meta);
    expect(TAB_LABEL_TYPOGRAPHY.unselected).toBe(TypographyV2.meta);
    expect(TAB_LABEL_TYPOGRAPHY.selected).toBe(TAB_LABEL_TYPOGRAPHY.unselected);
    expect(selected.fontSize).toBe(TypographyV2.meta.size);
    expect(unselected.fontSize).toBe(TypographyV2.meta.size);
    // The floor is real: 12pt is the smallest the system publishes, and the label
    // must never grow past the body role inside the bar's fixed line box.
    expect(selected.fontSize).toBeLessThan(TypographyV2.body.size);
    expect(selected.fontSize).toBeLessThanOrEqual(14);
    expect(selected.lineHeight).toBe(unselected.lineHeight);
  });

  it('leaves room for the label below the icon band', () => {
    const remainingLabelSlot = ChromeGeometry.tabBar - TAB_SELECTION_CHROME.indicatorHeight
      - TAB_SELECTION_CHROME.iconWrapHeight - TAB_SELECTION_CHROME.labelGap;
    const selected = getTabLabelTypography(true);

    expect(selected.lineHeight).toBe(TAB_SELECTION_CHROME.labelLineHeight);
    expect(selected.lineHeight).toBeLessThanOrEqual(remainingLabelSlot);
  });
});
