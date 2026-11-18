/**
 * CutoutPreviewStatus — the "cutout unavailable" and error+retry message
 * blocks of CutoutPreviewSheet. Extracted verbatim.
 */
import React from 'react';
import { View, Text } from 'react-native';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import type { CutoutCapability } from '../../core/cutout/CutoutService';
import { styles } from './cutoutPreviewStyles';

interface CutoutPreviewStatusProps {
  capability: CutoutCapability | null;
  processing: boolean;
  error: string | null;
  onRetry: () => void;
  colors: ThemeColors;
}

export function CutoutPreviewStatus({
  capability,
  processing,
  error,
  onRetry,
  colors }: CutoutPreviewStatusProps) {
  const { t } = useAppTranslation('cutout');
  return (
    <>
      {capability && !capability.brushRefinement && (
        <View style={styles.messageContainer}>
          <Text style={[styles.messageTitle, { color: colors.textPrimary }]}>
            {t('unavailableTitle')}
          </Text>
          <Text style={[styles.messageBody, { color: colors.textSecondary }]}>
            {t('unavailableBody')}
          </Text>
        </View>
      )}

      {capability?.brushRefinement && !processing && error && (
        <View style={styles.messageContainer}>
          <Text style={[styles.messageTitle, { color: colors.textPrimary }]}>
            {t('initFailedTitle')}
          </Text>
          <Text style={[styles.messageBody, { color: colors.textSecondary }]}>
            {error}
          </Text>
          <AnimatedPressable
            onPress={onRetry}
            style={[styles.retryBtn, { backgroundColor: colors.brand }]}
            accessibilityLabel={t('retry')}
            accessibilityHint={t('retryHint')}
            accessibilityRole="button"
          >
            <Text style={[styles.retryBtnText, { color: colors.textInverse }]}>
              {t('retry')}
            </Text>
          </AnimatedPressable>
        </View>
      )}
    </>
  );
}
