import { ChromeGeometry, Space } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { AppInput } from '../components/ui/AppInput';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { useConnectivity } from '../hooks/useConnectivity';
import { requestPasswordReset } from '../services/authApi';
import { authFailureMessage } from '../components/login/loginViewModels';
import { AppButton } from '../components/ui/AppButton';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';

export default function ForgotPasswordScreen() {
  const navigation = useNavigation<any>();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('auth');
  const { isOffline } = useConnectivity();
  const [email, setEmail] = useState('');
  const [isSent, setIsSent] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [resendMsg, setResendMsg] = useState('');
  const [isResending, setIsResending] = useState(false);
  const canSendReset = email.trim().length > 0 && !isOffline;

  const [isSubmitting, setIsSubmitting] = useState(false);
  const styles = useMemo(() => createStyles(colors), [colors]);

  const handleReset = async () => {
    if (isSubmitting || isOffline) {
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setErrorMsg(t('validation.emailRequired'));
      return;
    }

    if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
      setErrorMsg(t('validation.emailInvalid'));
      return;
    }

    setErrorMsg('');
    setIsSubmitting(true);

    try {
      await requestPasswordReset(normalizedEmail);
      setIsSent(true);
    } catch (error) {
      // Offline and rate-limited failures get fixed copy; anything else keeps
      // the server's reason. The success state is only reached after the
      // request resolves — never a fabricated "email sent".
      setErrorMsg(authFailureMessage(error, t('reset.sendFailed')));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Resend — stays in the success state, re-sends the reset link to the
  // same address. Enriches the success state so the user is not stranded
  // if the first email does not arrive (research §3.6, micro #13).
  const handleResend = async () => {
    if (isResending || isOffline) {
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      return;
    }

    setResendMsg('');
    setIsResending(true);

    try {
      await requestPasswordReset(normalizedEmail);
      setResendMsg(t('reset.resentConfirm'));
    } catch (error) {
      setResendMsg(authFailureMessage(error, t('reset.resendFailed')));
    } finally {
      setIsResending(false);
    }
  };

  return (
    <FlagshipScreen
      scrollEnabled={false}
      header={
        <FlagshipHeader
          title=""
          onBack={() => navigation.goBack()}
          showBackButton
        />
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
          <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE.utility} accessibilityRole="header">{t('reset.title')}</Text>
        </View>

        {isSent ? (
          <View
            style={styles.successState}
          >
            <AppIcon name="mailUnread" size={IconSize.display} color="successText" accessible={false} />
            <Text style={styles.successText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility} accessibilityLiveRegion="polite">
              {t('reset.sentTo', { email })}
            </Text>
            {/* Spam-folder hint — guides the user if the email does not
                arrive immediately. Honest guidance, not a claim. */}
            <Text style={styles.spamHint} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {t('reset.spamHint')}
            </Text>
            {/* Resend action — re-sends the reset link to the same address.
                Shows a loading state while sending and a confirmation once
                sent, so the user knows the action worked. */}
            <AppButton
              title={isResending ? t('reset.resendActionInProgress') : t('reset.resendAction')}
              onPress={handleResend}
              disabled={isResending || isOffline}
              loading={isResending}
              variant="secondary"
              size="md"
              style={{ marginTop: Space.md }}
              accessibilityHint={t('reset.resendActionHint')}
            />
            {!!resendMsg && (
              <Text style={styles.resendMsg} maxFontSizeMultiplier={MAX_FONT_SCALE.utility} accessibilityLiveRegion="polite">
                {resendMsg}
              </Text>
            )}
            <AppButton
              title={t('reset.returnAction')}
              onPress={() => navigation.goBack()}
              variant="primary"
              size="lg"
              style={{ marginTop: Space.lg }}
            />
          </View>
        ) : (
          <View
            style={styles.form}
          >
            <Text style={styles.subtitle} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('reset.subtitle')}</Text>
            <AppInput
              label={t('login.emailLabel')}
              placeholder={t('login.emailPlaceholder')}
              keyboardType="email-address"
              autoCapitalize="none"
              value={email}
              onChangeText={(value) => {
                setEmail(value);
                if (errorMsg) {
                  setErrorMsg('');
                }
              }}
              containerStyle={styles.inputGroup}
            />

            {isOffline && (
              <Text style={styles.offlineText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility} accessibilityLiveRegion="polite">
                {t('errors.offline')}
              </Text>
            )}

            {!!errorMsg && <Text style={styles.errorText}>{errorMsg}</Text>}

            <View
              style={styles.footer}
            >
              <AppButton
                title={isSubmitting ? t('reset.actionInProgress') : t('reset.action')}
                onPress={handleReset}
                disabled={!canSendReset || isSubmitting}
                loading={isSubmitting}
                variant="primary"
                size="lg"
                style={{ marginTop: Space.lg }}
              />
            </View>
          </View>
        )}

      </KeyboardAwareScrollView>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  content: { flex: 1, paddingHorizontal: Space.lg },
  contentContainer: { justifyContent: 'center', flexGrow: 1, paddingBottom: ChromeGeometry.screenBottomInset },
  title: { fontSize: TypographyV2.display.size, fontFamily: TypographyV2.display.fontFamily, color: colors.textPrimary, lineHeight: TypographyV2.display.lineHeight, letterSpacing: TypographyV2.display.letterSpacing, marginBottom: Space.lg },
  subtitle: { fontSize: TypographyV2.body.size, fontFamily: TypographyV2.body.fontFamily, color: colors.textSecondary, marginBottom: Space.xl, lineHeight: TypographyV2.sectionTitle.lineHeight },

  form: { marginBottom: Space.xl },
  inputGroup: { marginBottom: Space.xl },

  footer: { paddingBottom: Space.xl },
  errorText: { color: colors.dangerText, fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily, marginBottom: Space.xs },
  offlineText: { color: colors.textMuted, fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily, marginBottom: Space.sm },

  successState: {
    alignItems: 'center',
    paddingTop: Space.lg },
  successText: {
    fontSize: TypographyV2.body.size,
    color: colors.textPrimary,
    fontFamily: TypographyV2.body.fontFamily,
    textAlign: 'center',
    marginVertical: Space.lg,
    lineHeight: TypographyV2.sectionTitle.lineHeight },
  spamHint: {
    fontSize: TypographyV2.metaCopy.size,
    color: colors.textMuted,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    textAlign: 'center',
    lineHeight: TypographyV2.metaCopy.lineHeight,
    maxWidth: 300 },
  resendMsg: {
    fontSize: TypographyV2.metaCopy.size,
    color: colors.textSecondary,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    textAlign: 'center',
    marginTop: Space.sm,
    lineHeight: TypographyV2.metaCopy.lineHeight } });
}