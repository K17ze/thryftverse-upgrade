import React, { useMemo } from 'react';
import { View, Text, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { Control } from '../../theme/designTokens';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';
import { AppInput } from '../ui/AppInput';
import { AppButton } from '../ui/AppButton';
import { createLoginScreenStyles } from './loginScreenStyles';

/** Shared trust header for both 2FA challenge blocks — identical markup in
 *  the original screen, extracted once to keep the two blocks in sync. */
function TwoFactorHeader() {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('auth');
  const styles = useMemo(() => createLoginScreenStyles(colors), [colors]);
  return (
    <View style={styles.twoFactorHeader}>
      <View style={[styles.twoFactorIcon, { backgroundColor: colors.commerceTrustSubtle }]}>
        <AppIcon name="protection" variant="filled" size={IconSize.sm} color="commerceTrust" accessible={false} />
      </View>
      <Text style={styles.twoFactorTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('twoFactor.panelTitle')}</Text>
    </View>
  );
}

export interface LoginTwoFactorFieldsProps {
  twoFactorCode: string;
  onTwoFactorCodeChange: (value: string) => void;
  recoveryCode: string;
  onRecoveryCodeChange: (value: string) => void;
}

/**
 * Inline 2FA challenge for the password-login flow — authenticator code plus
 * an optional recovery code. Rendered only when the backend answers with a
 * two-factor error code; extraction-only, markup verbatim.
 */
export const LoginTwoFactorFields: React.FC<LoginTwoFactorFieldsProps> = ({
  twoFactorCode,
  onTwoFactorCodeChange,
  recoveryCode,
  onRecoveryCodeChange,
}) => {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('auth');
  const styles = useMemo(() => createLoginScreenStyles(colors), [colors]);
  return (
    <View style={styles.twoFactorGroup}>
      <TwoFactorHeader />
      <AppInput
        label={t('twoFactor.authenticatorLabel')}
        placeholder="123456"
        keyboardType="number-pad"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={6}
        value={twoFactorCode}
        onChangeText={onTwoFactorCodeChange}
      />

      <Text style={styles.twoFactorHint} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('twoFactor.lostAccessHint')}</Text>

      <AppInput
        label={t('twoFactor.recoveryLabelOptional')}
        placeholder="ABCD-1234"
        autoCapitalize="characters"
        autoCorrect={false}
        value={recoveryCode}
        onChangeText={onRecoveryCodeChange}
      />
    </View>
  );
};

export interface LoginOtpTwoFactorFieldsProps {
  otpUseRecovery: boolean;
  otpTwoFactorCode: string;
  onOtpTwoFactorCodeChange: (value: string) => void;
  otpRecoveryCode: string;
  onOtpRecoveryCodeChange: (value: string) => void;
  onToggleUseRecovery: () => void;
  isVerifying: boolean;
  onVerify: () => void;
  onCancel: () => void;
}

/**
 * Inline 2FA challenge for the OTP flow. The backend does NOT consume the
 * OTP challenge when TWO_FACTOR_REQUIRED is returned, so the same
 * challengeId + OTP code are retried with the code collected here.
 * Extraction-only — markup, labels and hitSlop verbatim.
 */
export const LoginOtpTwoFactorFields: React.FC<LoginOtpTwoFactorFieldsProps> = ({
  otpUseRecovery,
  otpTwoFactorCode,
  onOtpTwoFactorCodeChange,
  otpRecoveryCode,
  onOtpRecoveryCodeChange,
  onToggleUseRecovery,
  isVerifying,
  onVerify,
  onCancel,
}) => {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('auth');
  const styles = useMemo(() => createLoginScreenStyles(colors), [colors]);
  return (
    <View style={styles.otpTwoFactorGroup}>
      <TwoFactorHeader />
      <Text style={styles.otpTwoFactorBody} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('twoFactor.body')}</Text>

      {otpUseRecovery ? (
        <AppInput
          label={t('twoFactor.recoveryLabel')}
          placeholder="XXXX-XXXX-XXXX-XXXX"
          autoCapitalize="characters"
          autoCorrect={false}
          value={otpRecoveryCode}
          onChangeText={onOtpRecoveryCodeChange}
        />
      ) : (
        <AppInput
          label={t('twoFactor.authenticatorLabel')}
          placeholder="000000"
          keyboardType="number-pad"
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={6}
          autoFocus
          value={otpTwoFactorCode}
          onChangeText={onOtpTwoFactorCodeChange}
        />
      )}

      <Pressable
        onPress={onToggleUseRecovery}
        hitSlop={Control.hit / 2}
        accessibilityRole="button"
        accessibilityLabel={otpUseRecovery ? t('twoFactor.useAuthenticator') : t('twoFactor.useRecovery')}
        accessibilityHint={otpUseRecovery ? t('twoFactor.useAuthenticatorHint') : t('twoFactor.useRecoveryHint')}
        style={styles.otpTwoFactorToggle}
      >
        <Text style={styles.otpTwoFactorToggleText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {otpUseRecovery ? t('twoFactor.useAuthenticator') : t('twoFactor.useRecovery')}
        </Text>
      </Pressable>

      <AppButton
        title={isVerifying ? t('login.verifying') : t('common:buttons.verify')}
        style={styles.otpVerifyBtn}
        titleStyle={styles.otpVerifyText}
        variant="primary"
        size="md"
        onPress={onVerify}
        disabled={isVerifying}
        loading={isVerifying}
        hapticFeedback="medium"
      />

      <Pressable
        onPress={onCancel}
        hitSlop={Control.hit / 2}
        accessibilityRole="button"
        accessibilityLabel={t('twoFactor.cancelLabel')}
        accessibilityHint={t('twoFactor.cancelToOtpHint')}
        style={styles.otpTwoFactorCancel}
      >
        <Text style={styles.otpTwoFactorCancelText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {t('common:buttons.cancel')}
        </Text>
      </Pressable>
    </View>
  );
};
