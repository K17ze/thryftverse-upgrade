import React, { useMemo } from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { AnimatedPressable } from '../AnimatedPressable';
import { createLoginScreenStyles } from './loginScreenStyles';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';

export interface LoginSocialSectionProps {
  socialLoading: 'google' | 'apple' | null;
  isSubmitting: boolean;
  hasGoogleOAuth: boolean;
  hasAppleSignIn: boolean;
  onAppleSignIn: () => void;
  onGoogleSignIn: () => void;
}

/**
 * Social sign-in methods supported by this device and configuration.
 * Preserve the provider handlers, disabled states and in-flight feedback.
 */
export const LoginSocialSection: React.FC<LoginSocialSectionProps> = ({
  socialLoading,
  isSubmitting,
  hasGoogleOAuth,
  hasAppleSignIn,
  onAppleSignIn,
  onGoogleSignIn,
}) => {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('auth');
  const styles = useMemo(() => createLoginScreenStyles(colors), [colors]);
  const disabled = !!socialLoading || isSubmitting;

  if (!hasAppleSignIn && !hasGoogleOAuth) return null;

  return (
    <>
      {/* Social login — per 2026 research, social sign-in below the
          primary email/password path gives users a low-friction
          alternative. Full-width labeled buttons, not icon circles.
          Separator is the auth family's bare centred "or" (AuthLanding's
          Depop-welcome evidence: hierarchy through absence, not ornament) —
          the ruled uppercase eyebrow this screen used to draw belonged to no
          other surface in the flow. */}
      <View style={styles.socialDivider}>
        <Text style={styles.socialDividerText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('signIn.orContinueWith')}</Text>
      </View>

      <View style={styles.socialGroup}>
        {hasAppleSignIn ? <AnimatedPressable
          style={[styles.socialFullBtn, disabled && styles.socialBtnDisabled]}
          activeOpacity={0.85}
          onPress={onAppleSignIn}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={t('signIn.continueWithApple')}
          accessibilityHint={t('signIn.appleHint')}
        >
          {socialLoading === 'apple' ? (
            <ActivityIndicator color={colors.textPrimary} size="small" />
          ) : (
            <>
              <AppIcon name="logo-apple" size={IconSize.md} color="textPrimary" accessible={false} />
              <Text style={styles.socialFullText} maxFontSizeMultiplier={1.2}>{t('signIn.continueWithApple')}</Text>
            </>
          )}
        </AnimatedPressable> : null}

        {hasGoogleOAuth ? (
          <AnimatedPressable
            style={[styles.socialFullBtn, disabled && styles.socialBtnDisabled]}
            activeOpacity={0.85}
            onPress={onGoogleSignIn}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={t('signIn.continueWithGoogle')}
            accessibilityHint={t('signIn.googleHint')}
          >
            {socialLoading === 'google' ? (
              <ActivityIndicator color={colors.textPrimary} size="small" />
            ) : (
              <>
                <AppIcon name="logo-google" size={IconSize.compact} color="textPrimary" accessible={false} />
                <Text style={styles.socialFullText} maxFontSizeMultiplier={1.2}>{t('signIn.continueWithGoogle')}</Text>
              </>
            )}
          </AnimatedPressable>
        ) : null}
      </View>
    </>
  );
};
