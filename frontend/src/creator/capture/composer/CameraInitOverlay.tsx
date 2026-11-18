import React from 'react';
import { View, Text, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Reanimated, { type AnimatedStyle } from 'react-native-reanimated';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { styles } from '../CreatorCameraStyles';

// ── Camera initialization loading overlay ────────────────────────────
// Shown between permission granted and cameraReady=true. A subtle
// spinner on the dark preview communicates "starting" instead of a
// black screen with no feedback.

export interface CameraInitOverlayProps {
  showInitLabel: boolean;
  spinnerStyle: StyleProp<AnimatedStyle<ViewStyle>>;
}

export function CameraInitOverlay({ showInitLabel, spinnerStyle }: CameraInitOverlayProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  return (
    // Polite live region — screen readers announce "Starting camera"
    // once when the delayed label mounts instead of silence over a
    // black viewfinder.
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityLiveRegion="polite">
      <View style={[styles.cameraInitOverlay, { backgroundColor: colors.mediaOverlayScrim }]} />
      <View style={styles.cameraInitSpinnerWrap}>
        <Reanimated.View style={[styles.cameraInitSpinner, { borderColor: colors.scrimTextTertiary, borderTopColor: colors.scrimTextPrimary }, spinnerStyle]} />
        {showInitLabel && (
          <Text style={[styles.cameraInitLabel, { color: colors.scrimTextSecondary }]}>{t('camera.initStarting')}</Text>
        )}
      </View>
    </View>
  );
}
