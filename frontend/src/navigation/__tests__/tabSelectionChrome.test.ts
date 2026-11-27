import { describe, expect, it } from 'vitest';
import { ChromeGeometry, Stroke } from '../../theme/designTokens';
import {
  TAB_SELECTION_CHROME,
  tabIconBandFit,
} from '../tabSelectionChrome';

describe('tab selection chrome geometry', () => {
  it('fits the active rule, optical band and label in the actual rail', () => {
    const barHeight = ChromeGeometry.tabBar;
    const indicatorHeight = TAB_SELECTION_CHROME.indicatorHeight;
    const iconSize = TAB_SELECTION_CHROME.iconWrapHeight;
    const labelGap = TAB_SELECTION_CHROME.labelGap;
    const labelLineHeight = TAB_SELECTION_CHROME.labelLineHeight;
    const occupiedHeight = indicatorHeight + iconSize + labelGap + labelLineHeight;
    expect(indicatorHeight).toBe(Stroke.emphasis);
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
      iconSize: TAB_SELECTION_CHROME.iconWrapHeight,
      labelGap: TAB_SELECTION_CHROME.labelGap,
      labelLineHeight: TAB_SELECTION_CHROME.labelLineHeight,
    };

    const height = band.indicatorHeight + band.iconSize + band.labelGap + band.labelLineHeight;
    expect(tabIconBandFit({ ...band, barHeight: height - 1 })).toBe(false);
    expect(tabIconBandFit({ ...band, barHeight: height })).toBe(true);
  });

  it('contains the existing profile focus ring after the wrap grows', () => {
    expect(TAB_SELECTION_CHROME.profileFocusRingWidth).toBe(Stroke.emphasis);
    const profileVisualHeight = TAB_SELECTION_CHROME.profileAvatarSize
      + TAB_SELECTION_CHROME.profileFocusRingWidth * 2;

    expect(profileVisualHeight).toBeLessThanOrEqual(TAB_SELECTION_CHROME.iconWrapHeight);
    expect(TAB_SELECTION_CHROME.profileAvatarSize).toBeGreaterThan(0);
  });

  it('centres the active rule above the icon and uses readable foreground ink', () => {
    expect(TAB_SELECTION_CHROME.iconWrapWidth).toBe(
      TAB_SELECTION_CHROME.indicatorWidth + TAB_SELECTION_CHROME.indicatorMarginHorizontal * 2
    );
    expect(TAB_SELECTION_CHROME.indicatorColorToken).toBe('textPrimary');
  });
});
