import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet } from 'react-native';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import type { NativeStackScreenProps, RootStackParamList } from '../navigation/types';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { AppInput } from '../components/ui/AppInput';
import { AppButton } from '../components/ui/AppButton';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useConnectivity } from '../hooks/useConnectivity';
import { ChromeGeometry, Space, HitSlop } from '../theme/designTokens';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { confirmPasswordReset, type PasswordResetError } from '../services/authApi';
import { useAppTranslation } from '../i18n/useAppTranslation';

type Props = NativeStackScreenProps<RootStackParamList, 'ResetPassword'>;

const MIN_PASSWORD_LENGTH = 8;

export default function ResetPasswordScreen({ navigation, route }: Props) {
  const { colors } = useAppTheme();
  const { isOffline } = useConnectivity();
  const { t } = useAppTranslation('auth');
  const token = route.params?.token;
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [newPasswordError, setNewPasswordError] = useState('');
  const [confirmPasswordError, setConfirmPasswordError] = useState('');
  const [submitError, setSubmitError] = useState('');
  // The "request a new link" recovery button is gated on the failure class,
  // not on the translated message text — a locale must not hide the way out.
  const [showResendLink, setShowResendLink] = useState(false);
  const [isSecure, setIsSecure] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const [passkeysEnrolled, setPasskeysEnrolled] = useState(false);
  const styles = useMemo(() => createStyles(colors), [colors]);

  const handleBack = useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.replace('AuthLanding');
    }
  }, [navigation]);

  const goToForgotPassword = useCallback(() => {
    navigation.replace('ForgotPassword');
  }, [navigation]);

  const goToLogin = useCallback(() => {
    navigation.replace('AuthLanding');
  }, [navigation]);

  const validate = useCallback((): boolean => {
    let valid = true;
    if (!newPassword) {
      setNewPasswordError(t('resetPassword.errorRequired'));
      valid = false;
    } else if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setNewPasswordError(t('validation.passwordMin', { count: MIN_PASSWORD_LENGTH }));
      valid = false;
    } else {
      setNewPasswordError('');
    }

    if (!confirmPassword) {
      setConfirmPasswordError(t('resetPassword.errorConfirmRequired'));
      valid = false;
    } else if (confirmPassword !== newPassword) {
      setConfirmPasswordError(t('resetPassword.errorMismatch'));
      valid = false;
    } else {
      setConfirmPasswordError('');
    }

    return valid;
  }, [newPassword, confirmPassword, t]);

  const eyeIcon = (
    <AnimatedPressable
      onPress={() => setIsSecure(!isSecure)}
      hitSlop={HitSlop.around(IconSize.md)}
      accessibilityRole="button"
      accessibilityLabel={isSecure ? t('changePassword.showPasswords') : t('changePassword.hidePasswords')}
    >
      <AppIcon
        name={isSecure ? 'eyeOff' : 'eye'}
        size="md"
        color="textSecondary"
        decorative
      />
    </AnimatedPressable>
  );

  const handleSubmit = useCallback(async () => {
    if (isSubmitting || !token) return;
    setSubmitError('');
    setShowResendLink(false);
    if (!validate()) return;

    setIsSubmitting(true);
    try {
      const result = await confirmPasswordReset(token, newPassword);
      setPasskeysEnrolled(result.passkeysEnrolled);
      setIsComplete(true);
    } catch (error) {
      // Distinguish the failure classes the endpoint can produce:
      //  - 400 → the token was rejected (invalid, used, or expired) — offer
      //    the request-a-new-link recovery, not a retry.
      //  - 429 → rate-limited — tell the user to wait, not to retry now.
      //  - no status → the request never reached the server — connectivity,
      //    not a token problem.
      const resetError = error as PasswordResetError;
      const message = resetError.message || '';
      const lower = message.toLowerCase();
      if (
        resetError.code === 'RATE_LIMITED' ||
        resetError.status === 429
      ) {
        setSubmitError(t('resetPassword.errorRateLimited'));
      } else if (
        resetError.code === 'NETWORK_UNREACHABLE' ||
        resetError.code === 'OFFLINE_UNREACHABLE' ||
        resetError.code === 'OFFLINE_WRITE_QUEUED'
      ) {
        setSubmitError(t('resetPassword.errorOffline'));
      } else if (
        resetError.status === 400 ||
        lower.includes('invalid') ||
        lower.includes('expired') ||
        lower.includes('token')
      ) {
        setSubmitError(t('resetPassword.errorInvalidLink'));
        setShowResendLink(true);
      } else {
        setSubmitError(message || t('resetPassword.errorFailed'));
      }
    } finally {
      setIsSubmitting(false);
    }
  }, [isSubmitting, token, newPassword, validate, t]);

  // ── Missing / incomplete token — honest error, no form ──
  if (!token) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={
          <FlagshipHeader title="" onBack={handleBack} showBackButton />
        }
      >
        <View style={styles.stateContainer}>
          <AppIcon name="link" size={IconSize.display} color="textMuted" accessible={false} />
          <Text style={styles.stateTitle}>{t('resetPassword.incompleteTitle')}</Text>
          <Text style={styles.stateBody} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('resetPassword.incompleteBody')}
          </Text>
          <AppButton
            title={t('resetPassword.requestNew')}
            onPress={goToForgotPassword}
            variant="primary"
            size="lg"
            style={{ marginTop: Space.lg }}
            accessibilityLabel={t('resetPassword.requestNewA11y')}
            accessibilityHint={t('resetPassword.requestNewHint')}
          />
        </View>
      </FlagshipScreen>
    );
  }

  // ── Success — password reset complete ──
  if (isComplete) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={
          <FlagshipHeader title="" onBack={handleBack} showBackButton />
        }
      >
        <View style={styles.stateContainer}>
          <AppIcon name="protection" variant="filled" size={IconSize.display} color="successText" accessible={false} />
          <Text style={styles.stateTitle}>{t('resetPassword.successTitle')}</Text>
          <Text style={styles.stateBody} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {passkeysEnrolled
              ? t('resetPassword.successBodyPasskeys')
              : t('resetPassword.successBody')}
          </Text>
          <AppButton
            title={t('resetPassword.backToLogin')}
            onPress={goToLogin}
            variant="primary"
            size="lg"
            style={{ marginTop: Space.lg }}
            accessibilityLabel={t('resetPassword.backToLoginA11y')}
            accessibilityHint={t('resetPassword.backToLoginHint')}
          />
        </View>
      </FlagshipScreen>
    );
  }

  // ── Form — enter new password ──
  const canSubmit = newPassword.length > 0 && confirmPassword.length > 0 && !isSubmitting && !isOffline;

  return (
    <FlagshipScreen
      scrollEnabled={false}
      header={
        <FlagshipHeader title="" onBack={handleBack} showBackButton />
      }
    >
      <KeyboardAwareScrollView
        style={styles.content}
        contentContainerStyle={styles.contentContainer}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        <View>
          <Text style={styles.title}>{t('resetPassword.formTitle')}</Text>
        </View>

        <View style={styles.form}>
          <Text style={styles.subtitle}>{t('resetPassword.subtitle')}</Text>

          <AppInput
            label={t('resetPassword.newLabel')}
            placeholder={t('resetPassword.newPlaceholder')}
            secureTextEntry={isSecure}
            rightAction={eyeIcon}
            autoCapitalize="none"
            autoCorrect={false}
            value={newPassword}
            onChangeText={(value) => {
              setNewPassword(value);
              if (newPasswordError) setNewPasswordError('');
              if (submitError) {
                setSubmitError('');
                setShowResendLink(false);
              }
            }}
            errorText={newPasswordError}
            containerStyle={styles.inputGroup}
            accessibilityLabel={t('resetPassword.newA11y')}
            accessibilityHint={t('resetPassword.newHint')}
          />

          <AppInput
            label={t('resetPassword.confirmLabel')}
            placeholder={t('resetPassword.confirmPlaceholder')}
            secureTextEntry={isSecure}
            autoCapitalize="none"
            autoCorrect={false}
            value={confirmPassword}
            onChangeText={(value) => {
              setConfirmPassword(value);
              if (confirmPasswordError) setConfirmPasswordError('');
              if (submitError) {
                setSubmitError('');
                setShowResendLink(false);
              }
            }}
            errorText={confirmPasswordError}
            containerStyle={styles.inputGroup}
            accessibilityLabel={t('resetPassword.confirmA11y')}
            accessibilityHint={t('resetPassword.confirmHint')}
          />

          {isOffline && (
            <Text style={styles.offlineText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility} accessibilityLiveRegion="polite">
              {t('resetPassword.offline')}
            </Text>
          )}

          {!!submitError && (
            <Text style={styles.errorText} accessibilityLiveRegion="polite">
              {submitError}
            </Text>
          )}

          <View style={styles.footer}>
            <AppButton
              title={t('resetPassword.submit')}
              onPress={handleSubmit}
              disabled={!canSubmit}
              loading={isSubmitting}
              variant="primary"
              size="lg"
              style={{ marginTop: Space.lg }}
              accessibilityLabel={t('resetPassword.submitA11y')}
              accessibilityHint={t('resetPassword.submitHint')}
            />
            {showResendLink && (
              <AppButton
                title={t('resetPassword.requestNew')}
                onPress={goToForgotPassword}
                variant="secondary"
                size="md"
                style={{ marginTop: Space.md }}
                accessibilityLabel={t('resetPassword.requestNewA11y')}
                accessibilityHint={t('resetPassword.requestNewHint')}
              />
            )}
          </View>
        </View>
      </KeyboardAwareScrollView>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    content: { flex: 1, paddingHorizontal: Space.lg },
    contentContainer: { justifyContent: 'center', flexGrow: 1, paddingBottom: ChromeGeometry.screenBottomInset },
    title: {
      fontSize: TypographyV2.display.size,
      fontFamily: TypographyV2.display.fontFamily,
      color: colors.textPrimary,
      lineHeight: TypographyV2.display.lineHeight,
      letterSpacing: TypographyV2.display.letterSpacing,
      marginBottom: Space.lg },
    subtitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textSecondary,
      marginBottom: Space.xl,
      lineHeight: TypographyV2.sectionTitle.lineHeight },
    form: { marginBottom: Space.xl },
    inputGroup: { marginBottom: Space.lg },
    footer: { paddingBottom: Space.xl },
    errorText: {
      color: colors.dangerText,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      marginBottom: Space.xs },
    offlineText: {
      color: colors.textMuted,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      marginBottom: Space.sm },
    stateContainer: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: Space.lg },
    stateTitle: {
      fontSize: TypographyV2.screenTitle.size,
      fontFamily: TypographyV2.screenTitle.fontFamily,
      color: colors.textPrimary,
      lineHeight: TypographyV2.screenTitle.lineHeight,
      letterSpacing: TypographyV2.screenTitle.letterSpacing,
      marginTop: Space.lg,
      marginBottom: Space.md,
      textAlign: 'center' },
    stateBody: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      maxWidth: 300 } });
}
