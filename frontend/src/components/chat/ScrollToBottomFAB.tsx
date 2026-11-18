import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Elevation, Radius, Space, Stroke, Typography, ZIndex } from '../../theme/designTokens'
import { TypographyV2 } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { Caption } from '../ui/Text';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface ScrollToBottomFABProps {
  unreadCount?: number;
  onPress: () => void;
  visible: boolean;
  style?: ViewStyle;
  bottomOffset?: number;
}

export function ScrollToBottomFAB({
  unreadCount = 0,
  onPress,
  visible,
  style,
  bottomOffset,
}: ScrollToBottomFABProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  if (!visible) return null;

  const unread = unreadCount > 0 ? t('inbox.unread', { count: unreadCount }) : '';

  return (
    <View style={[styles.container, bottomOffset !== undefined && { bottom: bottomOffset }, style]}>
      <AnimatedPressable
        style={styles.button}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={t('inbox.scrollToBottom', { unread })}
        accessibilityHint={t('inbox.scrollToBottomHint')}
        activeOpacity={0.7}
        scaleValue={0.97}
        hapticFeedback="light"
      >
        <AppIcon concept="chevron-down" size="md" color="textPrimary" decorative />
        {unreadCount > 0 ? (
          <View style={styles.badge}>
            <Caption color={colors.textInverse} style={styles.badgeText}>
              {unreadCount > 99 ? '99+' : unreadCount}
            </Caption>
          </View>
        ) : null}
      </AnimatedPressable>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: Space.xl + 52,
    right: Space.md,
    zIndex: ZIndex.elevated,
  },
  button: {
    width: 44,
    height: 44,
    borderRadius: Radius.full,
    backgroundColor: colors.surfaceAlt,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    ...Elevation.floating,
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: Radius.lg,
    backgroundColor: colors.brand,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Space.xs,
    borderWidth: Stroke.emphasis,
    borderColor: colors.background,
  },
  badgeText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: Typography.family.bold,
  },
});
