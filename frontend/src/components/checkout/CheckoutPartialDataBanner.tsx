import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { Control, FontFamily, HitSlop, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { IconSize } from '../../theme/iconTokens';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

interface Props {
  icon: IoniconName;
  message: string;
  actionLabel: string;
  onAction: () => void;
}

// Partial-data inline prompt (§14). Quiet, friendly — the checkout is
// still usable. Distinct from full error states.
function CheckoutPartialDataBannerBase({ icon, message, actionLabel, onAction }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.banner}>
      <AppIcon name={icon} size="sm" color="warningText" decorative />
      <Text style={styles.message} numberOfLines={3} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {message}
      </Text>
      <Pressable
        style={styles.action}
        onPress={onAction}
        hitSlop={{ top: HitSlop.around(IconSize.compact), bottom: HitSlop.around(IconSize.compact), left: HitSlop.around(IconSize.compact), right: HitSlop.around(IconSize.compact) }}
        accessibilityRole="button"
        accessibilityLabel={actionLabel}
        accessibilityHint="Retry loading the missing checkout details"
      >
        <Text style={styles.actionText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{actionLabel}</Text>
      </Pressable>
    </View>
  );
}

const CheckoutPartialDataBanner = React.memo(CheckoutPartialDataBannerBase);
CheckoutPartialDataBanner.displayName = 'CheckoutPartialDataBanner';
export { CheckoutPartialDataBanner };

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginHorizontal: Space.md,
    marginTop: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    borderRadius: RadiusRoleValue.mediaThumbnail,
    borderWidth: Stroke.hairline,
    borderColor: colors.warningBorder,
    backgroundColor: colors.warningSubtle,
  },
  message: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    fontVariant: ['tabular-nums'],
    color: colors.warningText,
  },
  action: {
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.xs + 1,
    borderRadius: RadiusRoleValue.compactControl,
    borderWidth: Stroke.standard,
    minHeight: Control.chromeCompact,
    justifyContent: 'center',
    borderColor: colors.warningBorder,
    backgroundColor: colors.surface,
  },
  actionText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    color: colors.warningText,
  },
});
