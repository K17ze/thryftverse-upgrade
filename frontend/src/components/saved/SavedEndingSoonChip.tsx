import React from 'react';
import { Text } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { closetStyles, useClosetThemedStyles } from '../closet/closetStyles';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';

interface SavedEndingSoonChipProps {
  /** Live-auction count for the active tab — parent renders the chip only
   *  when > 0, so the control exists only while the data supports it. */
  count: number;
  active: boolean;
  onToggle: () => void;
}

/**
 * "Ending soon (n)" segment chip — Saved/Wishlist only, and only while at
 * least one saved item carries a live `auctionEndsAt`. Toggling narrows
 * the grid to live auctions ordered soonest-first (eBay watchlist parity:
 * an honest urgency axis, never a fabricated one).
 */
export function SavedEndingSoonChip({ count, active, onToggle }: SavedEndingSoonChipProps) {
  const { colors } = useAppTheme();
  const t = useClosetThemedStyles();
  const { t: translate } = useAppTranslation('closet');
  const label = translate('filters.endingSoon', { count });
  return (
    <AnimatedPressable
      style={[
        closetStyles.filterChip,
        t.filterChip,
        active && closetStyles.filterChipActive,
        active && t.filterChipActive,
      ]}
      onPress={onToggle}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={translate('filters.endingSoonA11y', { count })}
    >
      <AppIcon
        decorative
        name="clock"
        size={IconSize.xs}
        color={active ? colors.background : colors.brand}
      />
      <Text
        style={[
          closetStyles.filterChipText,
          t.filterChipText,
          active && closetStyles.filterChipTextActive,
          active && t.filterChipTextActive,
        ]}
        maxFontSizeMultiplier={MAX_FONT_SCALE.content}
      >
        {label}
      </Text>
    </AnimatedPressable>
  );
}
