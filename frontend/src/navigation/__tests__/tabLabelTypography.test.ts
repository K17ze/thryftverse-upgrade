import { describe, expect, it } from 'vitest';
import { IconSize } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { TAB_SELECTION_CHROME } from '../tabSelectionChrome';
import {
  TAB_LABEL_TYPOGRAPHY,
  getTabLabelTypography,
} from '../tabLabelTypography';

describe('tab label typography', () => {
  it('uses one label role for both states — emphasis is the pill and tint, not size', () => {
    const selected = getTabLabelTypography(true);
    const unselected = getTabLabelTypography(false);

    // The references put nav labels at the type floor (Depop's active nav label
    // ≈12sp, eBay's `ui_bottom_navigation_view` = 9sp), and Material 3 carries
    // selection on the indicator + tint with no label size delta. So BOTH states
    // read the smallest published role and the selected state differs only in
    // colour — the pill behind the icon is what says which tab is live.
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

  it('keeps the selected label inside the existing 68pt bar arithmetic', () => {
    const barHeight = 68;
    const itemContentHeight = Math.max(
      TAB_SELECTION_CHROME.indicatorHeight,
      IconSize.lg,
    ) + TAB_SELECTION_CHROME.labelGap + TAB_SELECTION_CHROME.labelLineHeight;
    const remainingLabelSlot = barHeight - itemContentHeight;
    const selected = getTabLabelTypography(true);

    expect(itemContentHeight).toBe(52);
    expect(remainingLabelSlot).toBe(16);
    expect(selected.lineHeight).toBe(TAB_SELECTION_CHROME.labelLineHeight);
    expect(selected.fontSize).toBeLessThanOrEqual(remainingLabelSlot);
  });
});
