import { IconSize } from '../theme/iconTokens';
import { AvatarSize, Radius, Space, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import type { ThemeColors } from '../theme/ThemeContext';

// Reference: .flagship/oct26-chrome-audit/reference-standards.txt:178-180,189-191,202-204
const INDICATOR_WIDTH = 56;
// Reference: .flagship/oct26-chrome-audit/reference-standards.txt:112-114,122-124,132-134
const INDICATOR_HEIGHT = 32;
// Reference: .flagship/oct26-chrome-audit/reference-standards.txt:168-180,190-204
const INDICATOR_MARGIN_HORIZONTAL = Space.xs;
// Reference: .flagship/oct26-chrome-audit/reference-standards.txt:181-182,192-193
const LABEL_GAP = Space.xs;
// Profile tab avatar: `AvatarSize.inline` (24pt) is the scale's own rung for an
// inline metadata avatar — the 27pt box it replaced sat on no rung, and the
// 24pt avatar plus its 2pt focus ring (28pt footprint) still fits the 32pt
// indicator band.
const PROFILE_AVATAR_SIZE = AvatarSize.inline;

/**
 * The selected tab's visual chrome — a pill behind the icon, the strongest
 * silent affordance either reference ships: Depop's `DepopActiveIndicator` is
 * a `#F3F3F3` capsule at 90% alpha and eBay measures a 56x32dp pill; the
 * references' `m3_comp_nav_bar_item_active_indicator_color = secondaryContainer`
 * is the same idea named as a role. `surfaceAlt` is the app's own recessed
 * surface grey (#EFEFEF light / #1C1C1C dark) — the theme's analogue of Depop's
 * `depop_light_grey` pill, rather than a brand tint or a hardcoded hex.
 * The extracted active-indicator table is at
 * `.flagship/oct26-chrome-audit/reference-standards.txt:156-206`.
 */
export const TAB_SELECTION_CHROME = {
  indicatorWidth: INDICATOR_WIDTH,
  indicatorHeight: INDICATOR_HEIGHT,
  indicatorMarginHorizontal: INDICATOR_MARGIN_HORIZONTAL,
  indicatorRadius: Radius.full,
  indicatorColorToken: 'surfaceAlt' as const satisfies keyof ThemeColors,
  iconWrapWidth: INDICATOR_WIDTH + INDICATOR_MARGIN_HORIZONTAL * 2,
  iconWrapHeight: INDICATOR_HEIGHT,
  glyphWrapSize: IconSize.lg + LABEL_GAP,
  iconSize: IconSize.lg,
  labelGap: LABEL_GAP,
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
 * Returns whether the selected indicator and the existing labelled icon stack
 * fit inside the tab bar's content band. The taller of the indicator and glyph
 * owns the icon row; the label gap and line then follow below it.
 */
export function tabIconBandFit({
  barHeight,
  indicatorHeight,
  iconSize,
  labelGap,
  labelLineHeight,
}: TabIconBandFitInput): boolean {
  const occupiedHeight = Math.max(indicatorHeight, iconSize) + labelGap + labelLineHeight;
  return occupiedHeight <= barHeight;
}
