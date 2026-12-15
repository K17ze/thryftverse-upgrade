import React, { useMemo, useCallback, useRef, useState } from 'react';
import { View, Text, StatusBar, Keyboard, Pressable, type TextInput } from 'react-native';
import Reanimated from 'react-native-reanimated';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import { useAppTheme } from '../theme/ThemeContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { useStore } from '../store/useStore';
import { AppButton } from '../components/ui/AppButton';
import { AppInput } from '../components/ui/AppInput';
import { AppIcon } from '../components/common/AppIcon';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { markInteractive } from '../platform/monitoring';
import { track } from '../analytics';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import { Control, HitSlop } from '../theme/designTokens';
import { MAX_FONT_SCALE } from '../theme/typography.v2';
import {
  LoginTwoFactorFields,
  LoginSocialSection,
  LoginOtpSection,
  LoginStatusFooter,
  createLoginScreenStyles } from '../components/login';
import {
  useLoginFormState,
  useLoginStatusFeedback,
  useLoginDerivedState,
  useSocialSignIn,
  useLoginSubmission } from '../hooks/login';
import type { LoginAuthMethod, LoginAuthResult } from '../components/login/loginViewModels';
import { IconSize } from '../theme/iconTokens';

WebBrowser.maybeCompleteAuthSession();

export default function LoginScreen() {
  const navigation = useNavigation<any>();
  const { colors, isDark } = useAppTheme();
  const { t } = useAppTranslation('auth');
  const canGoBack = navigation.canGoBack();
  const styles = useMemo(() => createLoginScreenStyles(colors), [colors]);
  const passwordInputRef = useRef<TextInput>(null);
  // Depop field grammar: a "Show password" affordance sits inside the
  // password row (password_toggle_content_description → "Show password").
  const [showPassword, setShowPassword] = useState(false);
  const login = useStore(state => state.login);
  const setTwoFactorEnabled = useStore(state => state.setTwoFactorEnabled);

  const form = useLoginFormState();
  const { triggerErrorFeedback, errorPulseStyle, layoutAnimation } = useLoginStatusFeedback();
  const { canSubmit, canRequestMagicLink, canRequestOtp, canVerifyOtp } = useLoginDerivedState(form);

  // Single auth-success routine — identical ordering for every method:
  // store login → analytics → 2FA flag → replace to MainTabs → TTI mark.
  // EAS Observe: only the first markInteractive() app-wide records the TTI
  // metric, so the per-method surfaces are safe alongside each other.
  const onAuthSuccess = useCallback(
    (result: LoginAuthResult, method: LoginAuthMethod, surface: string) => {
      login(result.storeUser);
      track('user_logged_in', { method });
      setTwoFactorEnabled(result.user.twoFactorEnabled);
      navigation.replace('MainTabs');
      markInteractive({ surface });
    },
    [login, navigation, setTwoFactorEnabled]
  );

  const { socialLoading, hasGoogleOAuth, hasAppleSignIn, handleGoogleSignIn, handleAppleSignIn } = useSocialSignIn({
    isSubmitting: form.isSubmitting,
    setErrorMsg: form.setErrorMsg,
    onAuthSuccess });

  const {
    handleLogin,
    handleRequestOtp,
    handleRequestMagicLink,
    handleVerifyOtp,
    handleVerifyOtpTwoFactor } = useLoginSubmission({ form, triggerErrorFeedback, onAuthSuccess });

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />

      <View style={styles.header}>
        {canGoBack ? (
          <AnimatedPressable
            style={styles.backBtn}
            onPress={() => navigation.goBack()}
            accessibilityRole="button"
            accessibilityLabel={t('common:accessibility.goBack')}
            accessibilityHint={t('common:accessibility.backHint')}
          >
            <AppIcon name="arrow-back" size={Control.icon} color="textPrimary" accessible={false} />
          </AnimatedPressable>
        ) : (
          <View style={styles.backBtnSpacer} />
        )}
      </View>

      <KeyboardAwareScrollView
        style={styles.content}
        contentContainerStyle={styles.contentContainer}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
          <View>
            <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE.utility} accessibilityRole="header">{t('login.welcomeTitle')}</Text>

            <View style={styles.form}>
              <AppInput
                label={t('login.emailLabel')}
                placeholder={t('login.emailPlaceholder')}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => passwordInputRef.current?.focus()}
                value={form.email}
                errorText={form.emailError || undefined}
                onChangeText={form.onEmailChange}
                containerStyle={styles.inputGroup}
              />

              {form.requiresTwoFactor && (
                <LoginTwoFactorFields
                  twoFactorCode={form.twoFactorCode}
                  onTwoFactorCodeChange={form.onTwoFactorCodeChange}
                  recoveryCode={form.recoveryCode}
                  onRecoveryCodeChange={form.onRecoveryCodeChange}
                />
              )}

              <AppInput
                ref={passwordInputRef}
                label={t('login.passwordLabel')}
                placeholder={t('login.passwordPlaceholder')}
                secureTextEntry={!showPassword}
                rightAction={
                  <Pressable
                    onPress={() => setShowPassword((v) => !v)}
                    hitSlop={HitSlop.around(IconSize.md)}
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? t('login.hidePassword') : t('login.showPassword')}
                  >
                    <AppIcon
                      name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                      size={IconSize.md}
                      color="textMuted"
                      accessible={false}
                    />
                  </Pressable>
                }
                returnKeyType="done"
                value={form.password}
                errorText={form.passwordError || undefined}
                onChangeText={form.onPasswordChange}
                onSubmitEditing={() => {
                  Keyboard.dismiss();
                  if (canSubmit) {
                    void handleLogin();
                  }
                }}
                containerStyle={styles.inputGroup}
              />

              <AnimatedPressable
                style={styles.forgotBtn}
                onPress={() => navigation.navigate('ForgotPassword')}
                accessibilityRole="button"
                accessibilityLabel={t('login.forgotPassword')}
                accessibilityHint={t('login.forgotPasswordHint')}
              >
                <Text style={styles.forgotText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('login.forgotPassword')}</Text>
              </AnimatedPressable>

              {/* Primary action — visually dominant, placed immediately after
                  the password field so the recommended path is obvious.
                  Per the research, the flat column of three equally-weighted
                  buttons was ambiguous; the primary "Log In" must dominate. */}
              <Reanimated.View style={errorPulseStyle} layout={layoutAnimation}>
                <AppButton
                  title={form.isSubmitting ? t('login.actionInProgress') : t('login.action')}
                  style={[styles.primaryBtn, !canSubmit && styles.primaryBtnDisabled]}
                  titleStyle={styles.primaryText}
                  variant="primary"
                  size="lg"
                  onPress={handleLogin}
                  disabled={!canSubmit}
                  loading={form.isSubmitting}
                  hapticFeedback="medium"
                />
              </Reanimated.View>

              <LoginSocialSection
                socialLoading={socialLoading}
                isSubmitting={form.isSubmitting}
                hasGoogleOAuth={hasGoogleOAuth}
                hasAppleSignIn={hasAppleSignIn}
                onAppleSignIn={handleAppleSignIn}
                onGoogleSignIn={handleGoogleSignIn}
              />

              {/* Same bare centred separator grammar as the social tier above
                  and AuthLanding's "or" — one separator system across the
                  auth family, no ruled uppercase eyebrows. */}
              <View style={styles.dividerRow}>
                <Text style={styles.dividerText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('login.moreOptions')}</Text>
              </View>

              <AppButton
                title={form.isOtpSending ? t('login.otpActionInProgress') : t('login.otpAction')}
                style={[styles.otpRequestBtn, !canRequestOtp && styles.primaryBtnDisabled]}
                titleStyle={styles.otpRequestText}
                variant="secondary"
                size="sm"
                onPress={handleRequestOtp}
                disabled={!canRequestOtp}
                accessibilityHint={t('login.otpActionHint')}
              />

              <AppButton
                title={form.isMagicSending ? t('login.magicActionInProgress') : t('login.magicAction')}
                style={[styles.magicLinkBtn, !canRequestMagicLink && styles.primaryBtnDisabled]}
                titleStyle={styles.magicLinkText}
                variant="secondary"
                size="sm"
                onPress={handleRequestMagicLink}
                disabled={!canRequestMagicLink}
                accessibilityHint={t('login.magicActionHint')}
              />

              {!!form.otpChallengeId && (
                <LoginOtpSection
                  otpCode={form.otpCode}
                  onOtpCodeChange={form.setOtpCode}
                  canVerifyOtp={canVerifyOtp}
                  isOtpVerifying={form.isOtpVerifying}
                  onVerifyOtp={handleVerifyOtp}
                  otpTwoFactorRequired={form.otpTwoFactorRequired}
                  otpUseRecovery={form.otpUseRecovery}
                  otpTwoFactorCode={form.otpTwoFactorCode}
                  onOtpTwoFactorCodeChange={form.onOtpTwoFactorCodeChange}
                  otpRecoveryCode={form.otpRecoveryCode}
                  onOtpRecoveryCodeChange={form.onOtpRecoveryCodeChange}
                  onToggleOtpUseRecovery={form.onToggleOtpUseRecovery}
                  isOtpTwoFactorVerifying={form.isOtpTwoFactorVerifying}
                  onVerifyOtpTwoFactor={handleVerifyOtpTwoFactor}
                  onCancelOtpTwoFactor={form.cancelOtpTwoFactor}
                />
              )}
            </View>
          </View>

          <LoginStatusFooter
            infoMsg={form.infoMsg}
            errorMsg={form.errorMsg}
            onSignUpPress={() => navigation.navigate('SignUp')}
          />
      </KeyboardAwareScrollView>
    </SafeAreaView>
  );
}
