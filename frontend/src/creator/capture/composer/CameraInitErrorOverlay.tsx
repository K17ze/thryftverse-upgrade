import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { Typography, Space } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { styles } from '../CreatorCameraStyles';

// ── Camera init failure overlay ──────────────────────────────────────
// Dedicated error overlay with retry — distinct from permission-denied.

export interface CameraInitErrorOverlayProps {
  isPoster: boolean;
  onRetry: () => void;
  onGallery: () => void;
}

export function CameraInitErrorOverlay({ isPoster, onRetry, onGallery }: CameraInitErrorOverlayProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const nounType = isPoster ? t('camera.nounStory') : t('camera.nounLook');
  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' }]}>
        <AppIcon concept="camera" size="xl" color="textSecondary" style={{ marginBottom: Space.xs }} decorative />
        <Text style={{ fontFamily: Typography.family.semibold, fontSize: TypographyV2.sectionTitle.size, color: colors.textPrimary, marginTop: Space.xs }}>
          {t('camera.initErrorTitle')}
        </Text>
        <Text style={{ fontFamily: Typography.family.regular, fontSize: TypographyV2.body.size, lineHeight: TypographyV2.body.lineHeight, color: colors.textSecondary, textAlign: 'center', paddingHorizontal: Space.xlXxl }}>
          {t('camera.initErrorBody', { type: nounType })}
        </Text>
        <AnimatedPressable
          style={[styles.cameraInitErrorBtn, { backgroundColor: colors.brand }]}
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel={t('camera.initErrorRetry')}
          accessibilityHint={t('camera.initErrorRetryHint')}
        >
          <Text style={[styles.cameraInitErrorBtnText, { color: colors.textInverse }]}>{t('camera.initErrorRetry')}</Text>
        </AnimatedPressable>
        <AnimatedPressable
          style={styles.cameraInitErrorGalleryBtn}
          onPress={onGallery}
          accessibilityRole="button"
          accessibilityLabel={t('camera.initErrorGallery')}
          accessibilityHint={t('camera.initErrorGalleryHint')}
        >
          <Text style={[styles.cameraInitErrorGalleryText, { color: colors.textSecondary }]}>{t('camera.initErrorGallery')}</Text>
        </AnimatedPressable>
      </View>
    </View>
  );
}
