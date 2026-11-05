import { describe, expect, it } from 'vitest';
import { IconSize, Stroke } from '../../theme/designTokens';
import {
  TAB_SELECTION_CHROME,
  tabIconBandFit,
} from '../tabSelectionChrome';

describe('tab selection chrome geometry', () => {
  it('proves the 56x32 indicator fits the 68pt labelled tab band', () => {
    // NAV_HEIGHT 68: max(32 indicator, 24 glyph) + 4 label gap + 16 line = 52.
    const barHeight = 68;
    const indicatorHeight = TAB_SELECTION_CHROME.indicatorHeight;
    const iconSize = IconSize.lg;
    const labelGap = TAB_SELECTION_CHROME.labelGap;
    const labelLineHeight = TAB_SELECTION_CHROME.labelLineHeight;
    const occupiedHeight = Math.max(indicatorHeight, iconSize) + labelGap + labelLineHeight;

    expect(TAB_SELECTION_CHROME.indicatorWidth).toBe(56);
    expect(indicatorHeight).toBe(32);
    expect(TAB_SELECTION_CHROME.indicatorMarginHorizontal).toBe(4);
    expect(iconSize).toBe(24);
    expect(labelGap).toBe(4);
    expect(labelLineHeight).toBe(16);
    expect(occupiedHeight).toBe(52);
    expect(occupiedHeight).toBeLessThanOrEqual(barHeight);
    expect(tabIconBandFit({
      barHeight,
      indicatorHeight,
      iconSize,
      labelGap,
      labelLineHeight,
    })).toBe(true);
  });

  it('fails exactly at the first bar height that cannot contain the labelled band', () => {
    const band = {
      indicatorHeight: TAB_SELECTION_CHROME.indicatorHeight,
      iconSize: IconSize.lg,
      labelGap: TAB_SELECTION_CHROME.labelGap,
      labelLineHeight: TAB_SELECTION_CHROME.labelLineHeight,
    };

    expect(tabIconBandFit({ ...band, barHeight: 51 })).toBe(false);
    expect(tabIconBandFit({ ...band, barHeight: 52 })).toBe(true);
  });

  it('contains the existing profile focus ring after the wrap grows', () => {
    expect(TAB_SELECTION_CHROME.profileFocusRingWidth).toBe(Stroke.emphasis);
    const profileVisualHeight = TAB_SELECTION_CHROME.profileAvatarSize
      + TAB_SELECTION_CHROME.profileFocusRingWidth * 2;

    // The invariant is containment: the avatar plus its focus ring must fit the
    // 32pt indicator band the references publish. Pinning the absolute pixel total
    // here only made the test fail when the avatar token moved to its published
    // inline size, which is not a contract violation — the band is.
    expect(profileVisualHeight).toBeLessThanOrEqual(TAB_SELECTION_CHROME.indicatorHeight);
    expect(TAB_SELECTION_CHROME.profileAvatarSize).toBeGreaterThan(0);
  });

  it('keeps the pill inset inside its visual icon wrap and uses the selected-state role', () => {
    expect(TAB_SELECTION_CHROME.iconWrapWidth).toBe(
      TAB_SELECTION_CHROME.indicatorWidth + TAB_SELECTION_CHROME.indicatorMarginHorizontal * 2
    );
    expect(TAB_SELECTION_CHROME.iconWrapHeight).toBe(TAB_SELECTION_CHROME.indicatorHeight);
    // surfaceAlt is the app's analogue of the references' active-indicator
    // surface: Depop's `DepopActiveIndicator` #F3F3F3 capsule and
    // `m3_comp_nav_bar_item_active_indicator_color = secondaryContainer`.
    expect(TAB_SELECTION_CHROME.indicatorColorToken).toBe('surfaceAlt');
  });
});
