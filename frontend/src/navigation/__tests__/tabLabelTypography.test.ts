import { describe, expect, it } from 'vitest';
import { IconSize } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { TAB_SELECTION_CHROME } from '../tabSelectionChrome';
import {
  TAB_LABEL_TYPOGRAPHY,
  getTabLabelTypography,
} from '../tabLabelTypography';

describe('tab label typography', () => {
  it('uses the 14pt body role when selected and the 12pt meta role otherwise', () => {
    const selected = getTabLabelTypography(true);
    const unselected = getTabLabelTypography(false);

    expect(TAB_LABEL_TYPOGRAPHY.selected).toBe(TypographyV2.body);
    expect(TAB_LABEL_TYPOGRAPHY.unselected).toBe(TypographyV2.meta);
    expect(selected.fontSize).toBe(TypographyV2.body.size);
    expect(unselected.fontSize).toBe(TypographyV2.meta.size);
    expect(selected.fontSize).toBe(14);
    expect(unselected.fontSize).toBe(12);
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
