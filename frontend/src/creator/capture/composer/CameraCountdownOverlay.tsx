import React from 'react';
import { Text, View, StyleSheet, type StyleProp, type TextStyle } from 'react-native';
import Reanimated, { type AnimatedStyle } from 'react-native-reanimated';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { Space, Typography } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { styles } from '../CreatorCameraStyles';

// ── Countdown overlay ────────────────────────────────────────────────
// Reanimated spring scale + fade. Shows the self-timer countdown OR the
// hands-free countdown. The bare digit is ambiguous — the same glyph
// arms two different pending actions (one photo vs a video recording
// that auto-runs to its cap). Snap differentiates the timed-photo
// countdown from the hands-free arm; a small caption under the digit
// names the pending action so 3-2-1 never reads as the wrong take.

/** Which take the countdown will fire — 'photo' for the self-timer,
 *  'video' for hands-free auto-record, null when nothing is armed. */
export function countdownAction(
  countdown: number | null,
  handsFreeCountdown: number | null,
): 'photo' | 'video' | null {
  if (countdown !== null) return 'photo';
  if (handsFreeCountdown !== null) return 'video';
  return null;
}

export interface CameraCountdownOverlayProps {
  countdown: number | null;
  handsFreeCountdown: number | null;
  textStyle: StyleProp<AnimatedStyle<TextStyle>>;
}

export function CameraCountdownOverlay({ countdown, handsFreeCountdown, textStyle }: CameraCountdownOverlayProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const action = countdownAction(countdown, handsFreeCountdown);
  if (action === null) return null;
  const remaining = countdown ?? handsFreeCountdown;
  const actionLabel = action === 'photo' ? t('capture.countdownPhoto') : t('capture.countdownVideo');
  return (
    <View style={styles.countdownOverlay} pointerEvents="none">
      <Reanimated.Text
        style={[styles.countdownText, { color: colors.scrimTextPrimary, textShadowColor: colors.shadow }, textStyle]}
        accessibilityLiveRegion="polite"
        accessibilityLabel={t('capture.countdownA11y', { action: actionLabel, seconds: remaining })}
      >
        {remaining}
      </Reanimated.Text>
      <Text style={[localStyles.countdownCaption, { color: colors.scrimTextSecondary }]}>
        {actionLabel}
      </Text>
    </View>
  );
}

const localStyles = StyleSheet.create({
  countdownCaption: {
    marginTop: Space.xs,
    fontSize: TypographyV2.captionElevated.size,
    fontFamily: Typography.family.semibold,
    letterSpacing: 1.2,
    textTransform: 'uppercase' },
});
