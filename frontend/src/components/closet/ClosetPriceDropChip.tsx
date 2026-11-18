import React from 'react';
import { Text } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { closetStyles, useClosetThemedStyles } from './closetStyles';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';

interface ClosetPriceDropChipProps {
  count: number;
  active: boolean;
  onToggle: () => void;
}

/**
 * "Price drops (n)" filter chip — Wishlist tab only. Renders just the chip;
 * the parent owns the filterChipRow wrapper so sibling signal chips (e.g.
 * "Ending soon") share one row instead of stacking.
 */
export function ClosetPriceDropChip({ count, active, onToggle }: ClosetPriceDropChipProps) {
  const { colors } = useAppTheme();
  const t = useClosetThemedStyles();
  const { t: translate } = useAppTranslation('closet');
  const label = translate('filters.priceDrops', { count });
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
      accessibilityLabel={translate('filters.priceDropsA11y', { count })}
    >
      <AppIcon
        decorative
        name="cash-outline"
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
