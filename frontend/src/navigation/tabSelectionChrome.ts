import { IconSize } from '../theme/iconTokens';
import { Radius, Space, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import type { ThemeColors } from '../theme/ThemeContext';

const INDICATOR_WIDTH = Space.md;
const ICON_BAND_WIDTH = 44;
const PROFILE_AVATAR_SIZE = IconSize.lg;

/** A short ink rule anchors the active slot above a shared optical icon band. */
export const TAB_SELECTION_CHROME = {
  indicatorWidth: INDICATOR_WIDTH,
  indicatorHeight: Stroke.emphasis,
  indicatorMarginHorizontal: (ICON_BAND_WIDTH - INDICATOR_WIDTH) / 2,
  indicatorRadius: Radius.full,
  indicatorColorToken: 'textPrimary' as const satisfies keyof ThemeColors,
  iconWrapWidth: ICON_BAND_WIDTH,
  iconWrapHeight: PROFILE_AVATAR_SIZE + Stroke.emphasis * 2,
  glyphWrapSize: IconSize.lg,
  iconSize: IconSize.lg,
  labelGap: Space.xxs,
  labelLineHeight: TypographyV2.meta.lineHeight,
  profileAvatarSize: PROFILE_AVATAR_SIZE,
  profileFocusRingWidth: Stroke.emphasis,
} as const;

export interface TabIconBandFitInput {
  barHeight: number;
  indicatorHeight: number;
  iconSize: number;
  labelGap: number;
  labelLineHeight: number;
}

/**
 * Checks whether the indicator, icon band and label fit in the rail.
 */
export function tabIconBandFit({
  barHeight,
  indicatorHeight,
  iconSize,
  labelGap,
  labelLineHeight,
}: TabIconBandFitInput): boolean {
  const occupiedHeight = indicatorHeight + iconSize + labelGap + labelLineHeight;
  return occupiedHeight <= barHeight;
}
