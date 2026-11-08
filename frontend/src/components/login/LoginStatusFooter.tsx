import React, { useMemo } from 'react';
import { View, Text } from 'react-native';
import Reanimated, { FadeInUp, FadeOutUp, Layout } from 'react-native-reanimated';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { AnimatedPressable } from '../AnimatedPressable';
import { createLoginScreenStyles } from './loginScreenStyles';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';

export interface LoginStatusFooterProps {
  infoMsg: string;
  errorMsg: string;
  onSignUpPress: () => void;
}

/**
 * Login status footer — animated info/error live regions plus the sign-up
 * switch row. Entering/exiting/layout animations honour Reduce Motion
 * exactly as the original screen did. Extraction-only, markup verbatim.
 */
export const LoginStatusFooter: React.FC<LoginStatusFooterProps> = ({
  infoMsg,
  errorMsg,
  onSignUpPress,
}) => {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('auth');
  const styles = useMemo(() => createLoginScreenStyles(colors), [colors]);
  const reducedMotionEnabled = useReducedMotion();

  const statusEnterAnimation = reducedMotionEnabled
    ? undefined
    : FadeInUp.springify().damping(20);
  const statusExitAnimation = reducedMotionEnabled ? undefined : FadeOutUp;
  const layoutAnimation = reducedMotionEnabled ? undefined : Layout.springify();

  return (
    <View style={styles.footer}>
      {!!infoMsg && !errorMsg && (
        <Reanimated.Text
          entering={statusEnterAnimation}
          exiting={statusExitAnimation}
          layout={layoutAnimation}
          style={styles.infoText}
          accessibilityLiveRegion="polite"
          maxFontSizeMultiplier={1.4}
        >
          {infoMsg}
        </Reanimated.Text>
      )}

      {!!errorMsg && (
        <Reanimated.Text
          entering={statusEnterAnimation}
          exiting={statusExitAnimation}
          layout={layoutAnimation}
          style={styles.errorText}
          accessibilityLiveRegion="assertive"
          maxFontSizeMultiplier={1.4}
        >
          {errorMsg}
        </Reanimated.Text>
      )}

      <View style={styles.switchRow}>
        <Text style={styles.switchText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('signIn.newToApp')}</Text>
        <AnimatedPressable
          style={styles.switchLinkTarget}
          onPress={onSignUpPress}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={t('signIn.createAccount')}
          accessibilityHint={t('signIn.signUpHint')}
        >
          <Text style={styles.switchLink} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('signIn.createAccount')}</Text>
        </AnimatedPressable>
      </View>
    </View>
  );
};
