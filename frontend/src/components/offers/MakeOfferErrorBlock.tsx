import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { HitSlop } from '../../theme/designTokens';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { makeOfferScreenStyles as styles } from './makeOfferScreenStyles';

export interface MakeOfferErrorBlockProps {
  message: string;
  onRetry: () => void;
}

/** Inline error + retry row for MakeOfferScreen — shared between the
 *  compose phase and the review sheet. */
export function MakeOfferErrorBlock({ message, onRetry }: MakeOfferErrorBlockProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('offers');

  return (
    <View style={styles.errorBlock}>
      <Text style={[styles.errorText, { color: colors.dangerText }]}>
        {message}
      </Text>
      <Pressable
        style={({ pressed }) => [
          styles.retryBtn,
          { borderColor: colors.danger },
          pressed && { opacity: 0.7 },
        ]}
        onPress={onRetry}
        hitSlop={HitSlop.around(16)}
        accessibilityRole="button"
        accessibilityLabel={t('offers:make.a11y.retrySubmitting')}
      >
        <AppIcon name="refresh-outline" size="sm" color="dangerText" accessible={false} />
        <Text style={[styles.retryBtnText, { color: colors.dangerText }]}>
          {t('offers:make.action.retry')}
        </Text>
      </Pressable>
    </View>
  );
}
