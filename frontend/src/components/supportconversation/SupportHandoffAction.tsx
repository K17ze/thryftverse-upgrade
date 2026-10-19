import React, { useMemo } from 'react';
import {
  Text,
  StyleSheet,
  ActivityIndicator } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Space, Control, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';

export interface SupportHandoffActionProps {
  isHandingOff: boolean;
  onPress: () => void;
}

// Header right action: "Talk to a person"
export function SupportHandoffAction({ isHandingOff, onPress }: SupportHandoffActionProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('support');
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <AnimatedPressable
      onPress={onPress}
      style={styles.handoffBtn}
      hapticFeedback="light"
      accessibilityRole="button"
      accessibilityLabel={t('conversation.handoff')}
      accessibilityHint={t('conversation.handoffHint')}
      disabled={isHandingOff}
    >
      {isHandingOff ? (
        <ActivityIndicator size="small" color={colors.textSecondary} />
      ) : (
        <Text style={styles.handoffText}>{t('conversation.handoff')}</Text>
      )}
    </AnimatedPressable>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    handoffBtn: {
      minHeight: Control.row,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: Space.xs },
    handoffText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.semibold,
      color: colors.textSecondary,
      letterSpacing: TypographyV2.meta.letterSpacing } });
}
