import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, HitSlop } from '../../theme/designTokens';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { Caption, BodyEmphasis, Meta } from '../ui/Text';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { IconSize } from '../../theme/iconTokens';

interface ReplyQuoteProps {
  senderName: string;
  text: string;
  onClose: () => void;
  onPress?: () => void;
  style?: ViewStyle;
}

export function ReplyQuote({
  senderName,
  text,
  onClose,
  onPress,
  style,
}: ReplyQuoteProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={[styles.container, style]}>
      <View style={styles.bar} />
      {/* Button chrome is honest only when the quote is tappable — in the
          composer context there is no onPress, so the row stays plain
          content rather than a button that does nothing. */}
      <AnimatedPressable
        style={styles.content}
        onPress={onPress}
        disableAnimation={!onPress}
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={t('messageActions.quotedReply', { sender: senderName })}
        accessibilityHint={onPress ? t('messageActions.scrollToOriginal') : undefined}
        activeOpacity={0.7}
        scaleValue={0.985}
        hapticFeedback={onPress ? 'light' : undefined}
      >
        <Meta color={colors.brand}>{senderName}</Meta>
        <Caption color={colors.textSecondary} numberOfLines={1}>
          {text}
        </Caption>
      </AnimatedPressable>
      <AnimatedPressable
        style={styles.closeBtn}
        onPress={onClose}
        hitSlop={HitSlop.around(IconSize.sm)}
        accessibilityRole="button"
        accessibilityLabel={t('messageActions.dismissReply')}
        activeOpacity={0.7}
        scaleValue={0.97}
        hapticFeedback="light"
      >
        <AppIcon name="close" size="sm" color="textMuted" decorative />
      </AnimatedPressable>
    </View>
  );
}

export function ReplyIndicator({
  senderName,
  text,
  style,
}: {
  senderName: string;
  text: string;
  style?: ViewStyle;
}) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={[styles.indicatorContainer, style]}>
      <View style={styles.indicatorBar} />
      <View style={styles.indicatorContent}>
        <Meta color={colors.brand}>{senderName}</Meta>
        <Caption color={colors.textSecondary} numberOfLines={1}>
          {text}
        </Caption>
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: Radius.md,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.sm,
    marginBottom: Space.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  bar: {
    width: 3,
    alignSelf: 'stretch',
    backgroundColor: colors.brand,
    borderRadius: Radius.sm,
    marginRight: Space.sm,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    gap: Space.xxs,
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: Radius.full,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: Space.sm,
  },
  indicatorContainer: {
    flexDirection: 'row',
    marginBottom: Space.xsSm,
    marginLeft: Space.xs,
  },
  indicatorBar: {
    width: 3,
    backgroundColor: colors.brand,
    borderRadius: Radius.sm,
    marginRight: Space.sm,
  },
  indicatorContent: {
    flex: 1,
    justifyContent: 'center',
    gap: Space.xxs,
  },
});
