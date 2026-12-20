import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Image,
  TextInput,
  Pressable } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { AspectRatio, Control, HitSlop, LetterSpacing, Radius, Space, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { FlagshipState } from '../components/flagship/FlagshipState';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useHaptic } from '../hooks/useHaptic';
import { parseApiError } from '../lib/apiClient';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { requestTwoFactorEnrollment, verifyTwoFactorEnrollment, disableTwoFactor, regenerateTwoFactorRecoveryCodes } from '../services/authApi';
import { shareTwoFactorRecoveryCodes } from '../services/twoFactorRecoveryExport';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { FlagshipStickyFooter } from '../components/flagship/FlagshipStickyFooter';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import { AppButton } from '../components/ui/AppButton';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { SettingsInfoBanner } from '../components/settings/SettingsInfoBanner';
import QRCode from 'qrcode';
import * as Clipboard from 'expo-clipboard';

type Props = NativeStackScreenProps<RootStackParamList, 'TwoFactorSetup'>;

type Phase = 'setup' | 'verify' | 'recovery' | 'disable' | 'disable-confirm' | 'regenerate';

const OTP_CELLS = 6;

export default function TwoFactorSetupScreen({ navigation }: Props) {
  const { show } = useToast();
  const haptic = useHaptic();
  const twoFactorEnabled = useStore((state) => state.twoFactorEnabled);
  const setTwoFactorEnabled = useStore((state) => state.setTwoFactorEnabled);
  const fetchMyProfile = useStore((state) => state.fetchMyProfile);
  const { t } = useAppTranslation('auth');
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [phase, setPhase] = useState<Phase>(twoFactorEnabled ? 'disable' : 'setup');
  const [code, setCode] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [manualKey, setManualKey] = useState('');
  const [otpauthUrl, setOtpauthUrl] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [isLoadingEnrollment, setIsLoadingEnrollment] = useState(true);
  const [isVerifying, setIsVerifying] = useState(false);
  const [showManualKey, setShowManualKey] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [codesCopied, setCodesCopied] = useState(false);
  const [disableCode, setDisableCode] = useState('');
  const [disableRecoveryCode, setDisableRecoveryCode] = useState('');
  const [isDisabling, setIsDisabling] = useState(false);
  // Regeneration proof — the SAME input grammar as disable, kept separate so
  // a failed regeneration never clears what the user typed for disabling.
  const [regenCode, setRegenCode] = useState('');
  const [regenRecoveryCode, setRegenRecoveryCode] = useState('');
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const otpRefs = useRef<(TextInput | null)[]>([]);
  const [otpDigits, setOtpDigits] = useState<string[]>(Array(OTP_CELLS).fill(''));

  const canVerify = otpDigits.join('').length === OTP_CELLS && !isLoadingEnrollment && !isVerifying;
  const canDisable = (disableCode.trim().length > 0 || disableRecoveryCode.trim().length > 0) && !isDisabling;
  const canRegenerate = (regenCode.trim().length > 0 || regenRecoveryCode.trim().length > 0) && !isRegenerating;

  // ── Sensitive value cleanup on unmount ──
  useEffect(() => {
    return () => {
      setManualKey('');
      setOtpauthUrl('');
      setQrDataUrl('');
      setCode('');
      setOtpDigits(Array(OTP_CELLS).fill(''));
      setRecoveryCodes([]);
      setDisableCode('');
      setDisableRecoveryCode('');
      setRegenCode('');
      setRegenRecoveryCode('');
    };
  }, []);

  const fetchEnrollment = useCallback(async () => {
    setIsLoadingEnrollment(true);
    setErrorMsg('');
    setQrDataUrl('');
    setManualKey('');
    setOtpauthUrl('');
    try {
      const result = await requestTwoFactorEnrollment();
      setManualKey(result.secret);
      setOtpauthUrl(result.otpauthUrl);
    } catch (error) {
      const parsed = parseApiError(error, t('twoFactor.setup.error.startSetup'));
      setErrorMsg(parsed.message);
    } finally {
      setIsLoadingEnrollment(false);
    }
  }, []);

  // The persisted flag was captured at login — 2FA may have been toggled on
  // another device or the web since. Refresh the profile payload on mount so
  // the entry phase reflects server truth, not a stale local snapshot.
  useEffect(() => {
    void fetchMyProfile();
  }, [fetchMyProfile]);

  useEffect(() => {
    // Re-derive the entry phase only while the user is still on it — never
    // yank them out of 'verify', 'recovery' or 'disable-confirm' when the
    // refreshed flag lands.
    setPhase((current) => {
      if (current !== 'setup' && current !== 'disable') return current;
      return twoFactorEnabled ? 'disable' : 'setup';
    });
  }, [twoFactorEnabled]);

  useEffect(() => {
    if (phase === 'setup' && !twoFactorEnabled) {
      void fetchEnrollment();
    }
  }, [phase, twoFactorEnabled, fetchEnrollment]);

  useEffect(() => {
    if (!otpauthUrl) return;
    let cancelled = false;
    QRCode.toDataURL(otpauthUrl, { width: 240, margin: Space.xxs, errorCorrectionLevel: 'M' })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => { cancelled = true; };
  }, [otpauthUrl]);

  // ── OTP cell handling ──
  const handleOtpChange = (index: number, value: string) => {
    const digit = value.replace(/\D/g, '').slice(-1);
    const next = [...otpDigits];
    next[index] = digit;
    setOtpDigits(next);
    if (errorMsg) setErrorMsg('');
    if (digit && index < OTP_CELLS - 1) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyPress = (index: number, key: string) => {
    if (key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, OTP_CELLS).split('');
    const next = Array(OTP_CELLS).fill('');
    digits.forEach((d, i) => { next[i] = d; });
    setOtpDigits(next);
    if (digits.length > 0) {
      otpRefs.current[Math.min(digits.length, OTP_CELLS - 1)]?.focus();
    }
  };

  const handleCopyKey = async () => {
    if (!manualKey) return;
    await Clipboard.setStringAsync(manualKey);
    show(t('twoFactor.setup.toast.manualKeyCopied'), 'success');
  };

  const handleVerify = async () => {
    const fullCode = otpDigits.join('');
    if (fullCode.length !== OTP_CELLS) {
      setErrorMsg(t('twoFactor.authenticatorRequired'));
      return;
    }
    setErrorMsg('');
    setIsVerifying(true);
    try {
      const result = await verifyTwoFactorEnrollment(fullCode);
      setTwoFactorEnabled(true);
      setRecoveryCodes(result.recoveryCodes);
      setPhase('recovery');
      haptic.medium();
      show(t('twoFactor.setup.toast.enabled'), 'success');
    } catch (error) {
      const parsed = parseApiError(error, t('twoFactor.setup.error.verifyFailed'));
      setErrorMsg(parsed.message);
      haptic.light();
    } finally {
      setIsVerifying(false);
    }
  };

  const handleCopyRecoveryCodes = async () => {
    if (recoveryCodes.length === 0) return;
    await Clipboard.setStringAsync(recoveryCodes.join('\n'));
    setCodesCopied(true);
    show(t('twoFactor.setup.toast.recoveryCodesCopied'), 'success');
    setTimeout(() => setCodesCopied(false), 3000);
  };

  const handleExportRecoveryCodes = async () => {
    if (recoveryCodes.length === 0 || isExporting) return;
    setIsExporting(true);
    try {
      await shareTwoFactorRecoveryCodes(recoveryCodes);
    } catch (error) {
      const parsed = parseApiError(error, t('twoFactor.setup.recovery.exportError'));
      show(parsed.message, 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleRecoveryDone = () => {
    // Clear sensitive recovery codes from state before leaving
    setRecoveryCodes([]);
    setManualKey('');
    setOtpauthUrl('');
    setQrDataUrl('');
    setOtpDigits(Array(OTP_CELLS).fill(''));
    navigation.goBack();
  };

  // Re-issue the backup code set WITHOUT disabling 2FA. The server requires
  // proof of the current factor and invalidates the old set in the same
  // transaction — on success the new codes land in the one-time 'recovery'
  // display, exactly as at activation.
  const handleRegenerate = async () => {
    const normalizedCode = regenCode.replace(/\s+/g, '').trim();
    const normalizedRecovery = regenRecoveryCode.trim().toUpperCase();
    if (!normalizedCode && !normalizedRecovery) {
      show(t('twoFactor.setup.regenerate.toast.needProof'), 'error');
      return;
    }
    setIsRegenerating(true);
    try {
      const result = await regenerateTwoFactorRecoveryCodes({
        code: normalizedCode || undefined,
        recoveryCode: normalizedRecovery || undefined });
      setRecoveryCodes(result.recoveryCodes);
      setRegenCode('');
      setRegenRecoveryCode('');
      setPhase('recovery');
      haptic.medium();
      show(t('twoFactor.setup.regenerate.toast.done'), 'success');
    } catch (error) {
      const parsed = parseApiError(error, t('twoFactor.setup.regenerate.error'));
      show(parsed.message, 'error');
      haptic.light();
    } finally {
      setIsRegenerating(false);
    }
  };

  const handleDisable2FA = async () => {
    const normalizedCode = disableCode.replace(/\s+/g, '').trim();
    const normalizedRecovery = disableRecoveryCode.trim().toUpperCase();
    if (!normalizedCode && !normalizedRecovery) {
      show(t('twoFactor.setup.toast.enterCodeOrRecovery'), 'error');
      return;
    }
    setIsDisabling(true);
    try {
      await disableTwoFactor({
        code: normalizedCode || undefined,
        recoveryCode: normalizedRecovery || undefined });
      setTwoFactorEnabled(false);
      haptic.medium();
      show(t('twoFactor.setup.toast.disabled'), 'info');
      navigation.goBack();
    } catch (error) {
      const parsed = parseApiError(error, t('twoFactor.setup.error.disableFailed'));
      show(parsed.message, 'error');
      haptic.light();
    } finally {
      setIsDisabling(false);
    }
  };

  const handleBack = () => {
    if (phase === 'verify') {
      setPhase('setup');
    } else if (phase === 'recovery') {
      handleRecoveryDone();
    } else if (phase === 'disable-confirm') {
      setDisableCode('');
      setDisableRecoveryCode('');
      setPhase('disable');
    } else if (phase === 'regenerate') {
      setRegenCode('');
      setRegenRecoveryCode('');
      setPhase('disable');
    } else {
      navigation.goBack();
    }
  };

  // ── Phase: disable (overview when 2FA is already enabled) ──
  const renderDisableOverview = () => (
    <>
      <View style={styles.phaseIntro}>
        <View style={[styles.statusBadge, { backgroundColor: colors.successSubtle }]}>
          <AppIcon name="checkmark-circle" size={IconSize.sm} color="successText" opticalCenter accessible={false} />
          <Text style={[styles.statusBadgeText, { color: colors.successText }]}>{t('twoFactor.setup.disable.badgeProtected')}</Text>
        </View>
        <Text style={styles.phaseTitle}>{t('twoFactor.setup.disable.title')}</Text>
        <Text style={[styles.phaseBody, { color: colors.textSecondary }]}>
          {t('twoFactor.setup.disable.body')}
        </Text>
      </View>

      <View style={styles.infoStack}>
        <View style={[styles.infoRow, { borderColor: colors.border }]}>
          <AppIcon concept="phone" size={IconSize.md} color="textSecondary" opticalCenter accessible={false} />
          <View style={styles.infoText}>
            <Text style={[styles.infoLabel, { color: colors.textPrimary }]}>{t('twoFactor.setup.disable.appLabel')}</Text>
            <Text style={[styles.infoValue, { color: colors.textMuted }]}>{t('twoFactor.setup.disable.appValue')}</Text>
          </View>
        </View>
        <View style={[styles.infoRow, { borderColor: colors.border }]}>
          <AppIcon concept="key" size={IconSize.md} color="textSecondary" opticalCenter accessible={false} />
          <View style={styles.infoText}>
            <Text style={[styles.infoLabel, { color: colors.textPrimary }]}>{t('twoFactor.setup.disable.recoveryLabel')}</Text>
            <Text style={[styles.infoValue, { color: colors.textMuted }]}>{t('twoFactor.setup.disable.recoveryValue')}</Text>
          </View>
        </View>
        <View style={[styles.infoRow, { borderBottomWidth: 0 }]}>
          <AppIcon concept="lock" size={IconSize.md} color="textSecondary" opticalCenter accessible={false} />
          <View style={styles.infoText}>
            <Text style={[styles.infoLabel, { color: colors.textPrimary }]}>{t('twoFactor.setup.disable.protectionLabel')}</Text>
            <Text style={[styles.infoValue, { color: colors.textMuted }]}>{t('twoFactor.setup.disable.protectionValue')}</Text>
          </View>
        </View>
      </View>

      <View style={{ marginTop: Space.lg }}>
        <AppButton
          title={t('twoFactor.setup.disable.disableCta')}
          onPress={() => { haptic.medium(); setPhase('disable-confirm'); }}
          variant="secondary"
          size="md"
        />
      </View>

      {/* Lost or untrusted backup codes used to mean disabling 2FA
          entirely. Regeneration re-issues the set (old codes die in the
          same transaction) with 2FA staying on. */}
      <View style={{ marginTop: Space.sm }}>
        <AppButton
          title={t('twoFactor.setup.regenerate.cta')}
          onPress={() => { haptic.light(); setPhase('regenerate'); }}
          variant="ghost"
          size="md"
        />
      </View>
    </>
  );

  // ── Phase: regenerate (proof of current factor, then one-time display) ──
  const renderRegenerate = () => (
    <>
      <View style={styles.phaseIntro}>
        <Text style={styles.phaseTitle}>{t('twoFactor.setup.regenerate.title')}</Text>
        <Text style={[styles.phaseBody, { color: colors.textSecondary }]}>
          {t('twoFactor.setup.regenerate.body')}
        </Text>
      </View>

      <View style={styles.disableForm}>
        <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>{t('twoFactor.setup.confirm.authenticatorLabel')}</Text>
        <TextInput
          style={[styles.textInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
          value={regenCode}
          onChangeText={(v) => setRegenCode(v.replace(/\D/g, '').slice(0, 6))}
          keyboardType="number-pad"
          placeholder="123456"
          placeholderTextColor={colors.textMuted}
          maxLength={6}
          editable={!isRegenerating}
        />
        <Text style={[styles.inputDivider, { color: colors.textMuted }]}>{t('twoFactor.setup.confirm.or')}</Text>
        <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>{t('twoFactor.setup.confirm.recoveryLabel')}</Text>
        <TextInput
          style={[styles.textInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
          value={regenRecoveryCode}
          onChangeText={setRegenRecoveryCode}
          placeholder="XXXX-XXXX-XXXX-XXXX"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="characters"
          editable={!isRegenerating}
        />
      </View>
    </>
  );

  // ── Phase: disable-confirm ──
  const renderDisableConfirm = () => (
    <>
      <View style={styles.phaseIntro}>
        <View style={[styles.statusBadge, { backgroundColor: colors.dangerSubtle }]}>
          <AppIcon concept="lock" size={IconSize.sm} color="dangerText" opticalCenter accessible={false} />
          <Text style={[styles.statusBadgeText, { color: colors.dangerText }]}>{t('twoFactor.setup.confirm.badge')}</Text>
        </View>
        <Text style={styles.phaseTitle}>{t('twoFactor.setup.confirm.title')}</Text>
        <Text style={[styles.phaseBody, { color: colors.textSecondary }]}>
          {t('twoFactor.setup.confirm.body')}
        </Text>
      </View>

      <View style={styles.disableForm}>
        <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>{t('twoFactor.setup.confirm.authenticatorLabel')}</Text>
        <TextInput
          style={[styles.textInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
          value={disableCode}
          onChangeText={(v) => setDisableCode(v.replace(/\D/g, '').slice(0, 6))}
          keyboardType="number-pad"
          placeholder="123456"
          placeholderTextColor={colors.textMuted}
          maxLength={6}
          editable={!isDisabling}
        />
        <Text style={[styles.inputDivider, { color: colors.textMuted }]}>{t('twoFactor.setup.confirm.or')}</Text>
        <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>{t('twoFactor.setup.confirm.recoveryLabel')}</Text>
        <TextInput
          style={[styles.textInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
          value={disableRecoveryCode}
          onChangeText={setDisableRecoveryCode}
          placeholder="XXXX-XXXX-XXXX-XXXX"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="characters"
          editable={!isDisabling}
        />
      </View>
    </>
  );

  // ── Phase: setup (QR + manual key) ──
  const renderSetup = () => (
    <>
      <View style={styles.phaseIntro}>
        <Text style={styles.phaseTitle}>{t('twoFactor.setup.enroll.title')}</Text>
        <Text style={[styles.phaseBody, { color: colors.textSecondary }]}>
          {t('twoFactor.setup.enroll.body')}
        </Text>
      </View>

      <View style={styles.qrContainer}>
        {isLoadingEnrollment ? (
          <View style={styles.qrLoading}>
            <FlagshipState variant="loading" title={t('twoFactor.setup.enroll.generating')} />
          </View>
        ) : qrDataUrl ? (
          <View style={[styles.qrFrame, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Image
              source={{ uri: qrDataUrl }}
              style={styles.qrImage}
              onError={() => setQrDataUrl('')}
              accessibilityLabel={t('twoFactor.setup.enroll.qrA11y')}
              accessibilityRole="image"
            />
          </View>
        ) : (
          <View style={[styles.qrError, { borderColor: colors.dangerBorder }]}>
            <AppIcon name="alert-circle-outline" size={IconSize.xl} color="dangerText" opticalCenter accessible={false} />
            <Text style={[styles.qrErrorText, { color: colors.dangerText }]}>{t('twoFactor.setup.enroll.qrError')}</Text>
            <AnimatedPressable onPress={() => void fetchEnrollment()} scaleValue={0.97}>
              <Text style={[styles.qrRetry, { color: colors.brand }]}>{t('twoFactor.setup.enroll.retry')}</Text>
            </AnimatedPressable>
          </View>
        )}
      </View>

      {/* Manual key with reveal toggle */}
      {!isLoadingEnrollment && manualKey ? (
        <View style={styles.manualKeySection}>
          <Pressable
            onPress={() => setShowManualKey(!showManualKey)}
            style={styles.manualKeyToggle}
            accessibilityRole="button"
            accessibilityLabel={showManualKey ? t('twoFactor.setup.enroll.hideKeyA11y') : t('twoFactor.setup.enroll.showKeyA11y')}
          >
            <AppIcon name={showManualKey ? 'eye-off-outline' : 'eye-outline'} size={IconSize.sm} color="textSecondary" opticalCenter accessible={false} />
            <Text style={[styles.manualKeyToggleText, { color: colors.textSecondary }]}>
              {showManualKey ? t('twoFactor.setup.enroll.hideKey') : t('twoFactor.setup.enroll.enterKeyManually')}
            </Text>
          </Pressable>
          {showManualKey ? (
            <View style={[styles.manualKeyBox, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
              <Text style={[styles.manualKeyValue, { color: colors.textPrimary }]} numberOfLines={2}>
                {manualKey}
              </Text>
              <AnimatedPressable
                onPress={handleCopyKey}
                scaleValue={0.97}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel={t('twoFactor.setup.enroll.copyKeyA11y')}
                hitSlop={HitSlop.around(IconSize.md)}
              >
                <AppIcon name="copy-outline" size={IconSize.md} color="brand" opticalCenter decorative />
              </AnimatedPressable>
            </View>
          ) : null}
        </View>
      ) : null}

      {errorMsg ? (
        <Text style={styles.errorText}>{errorMsg}</Text>
      ) : null}

      <View style={{ marginTop: Space.md }}>
        <AppButton
          title={t('twoFactor.setup.enroll.continueCta')}
          onPress={() => { haptic.light(); setPhase('verify'); setErrorMsg(''); }}
          variant="primary"
          size="md"
          disabled={isLoadingEnrollment || !qrDataUrl}
        />
      </View>
    </>
  );

  // ── Phase: verify (6-cell OTP input) ──
  const renderVerify = () => (
    <>
      <View style={styles.phaseIntro}>
        <Text style={styles.phaseTitle}>{t('twoFactor.setup.verify.title')}</Text>
        <Text style={[styles.phaseBody, { color: colors.textSecondary }]}>
          {t('twoFactor.setup.verify.body')}
        </Text>
      </View>

      <View style={styles.otpRow}>
        {otpDigits.map((digit, i) => (
          <TextInput
            key={i}
            ref={(ref) => { otpRefs.current[i] = ref; }}
            style={[
              styles.otpCell,
              {
                color: colors.textPrimary,
                borderColor: digit ? colors.brand : colors.border,
                backgroundColor: colors.surface },
            ]}
            value={digit}
            onChangeText={(value) => {
              if (value.length > 1) {
                handleOtpPaste(value);
              } else {
                handleOtpChange(i, value);
              }
            }}
            onKeyPress={(e) => handleOtpKeyPress(i, e.nativeEvent.key)}
            keyboardType="number-pad"
            maxLength={1}
            selectTextOnFocus
            accessibilityLabel={t('twoFactor.setup.verify.digitA11y', { n: i + 1 })}
          />
        ))}
      </View>

      {errorMsg ? (
        <Text style={styles.errorText}>{errorMsg}</Text>
      ) : null}

      <View style={{ marginTop: Space.md }}>
        <AppButton
          title={isVerifying ? t('twoFactor.setup.verify.verifying') : t('twoFactor.setup.verify.enableCta')}
          onPress={() => void handleVerify()}
          variant="primary"
          size="md"
          disabled={!canVerify}
          loading={isVerifying}
        />
      </View>
    </>
  );

  // ── Phase: recovery (persistent display) ──
  const renderRecovery = () => (
    <>
      <View style={styles.phaseIntro}>
        <View style={[styles.statusBadge, { backgroundColor: colors.successSubtle }]}>
          <AppIcon name="checkmark-circle" size={IconSize.sm} color="successText" opticalCenter accessible={false} />
          <Text style={[styles.statusBadgeText, { color: colors.successText }]}>{t('twoFactor.setup.recovery.badge')}</Text>
        </View>
        <Text style={styles.phaseTitle}>{t('twoFactor.setup.recovery.title')}</Text>
        <Text style={[styles.phaseBody, { color: colors.textSecondary }]}>
          {t('twoFactor.setup.recovery.body')}
        </Text>
      </View>

      <View style={[styles.recoveryCodesContainer, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {recoveryCodes.map((code, i) => (
          <View
            key={i}
            style={[
              styles.recoveryCodeRow,
              i < recoveryCodes.length - 1 && { borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
            ]}
          >
            <Text style={[styles.recoveryCodeIndex, { color: colors.textMuted }]}>{i + 1}</Text>
            <Text style={[styles.recoveryCodeValue, { color: colors.textPrimary }]}>{code}</Text>
          </View>
        ))}
      </View>

      <View style={styles.recoveryActions}>
        <AnimatedPressable
          onPress={handleCopyRecoveryCodes}
          style={[styles.recoveryActionBtn, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
          scaleValue={0.97}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('twoFactor.setup.recovery.copyAllA11y')}
        >
          <AppIcon name={codesCopied ? 'checkmark' : 'copy-outline'} size={IconSize.sm} color={codesCopied ? colors.successText : 'textPrimary'} opticalCenter accessible={false} />
          <Text style={[styles.recoveryActionText, { color: colors.textPrimary }]}>
            {codesCopied ? t('twoFactor.setup.recovery.copied') : t('twoFactor.setup.recovery.copyAll')}
          </Text>
        </AnimatedPressable>
        {/* Save-to-files — the established export grammar (cache dir → write
            → share sheet). The clipboard is ephemeral; a file survives. */}
        <AnimatedPressable
          onPress={() => void handleExportRecoveryCodes()}
          style={[styles.recoveryActionBtn, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
          scaleValue={0.97}
          hapticFeedback="light"
          disabled={isExporting}
          accessibilityRole="button"
          accessibilityLabel={t('twoFactor.setup.recovery.exportA11y')}
        >
          <AppIcon name="share" size={IconSize.sm} color="textPrimary" opticalCenter accessible={false} />
          <Text style={[styles.recoveryActionText, { color: colors.textPrimary }]}>
            {t('twoFactor.setup.recovery.exportAll')}
          </Text>
        </AnimatedPressable>
      </View>

      <Text style={[styles.recoveryWarning, { color: colors.textMuted }]}>
        {t('twoFactor.setup.recovery.warning')}
      </Text>
    </>
  );

  const showFooter = phase === 'verify' || phase === 'disable-confirm' || phase === 'recovery' || phase === 'regenerate';

  const footerActions = (() => {
    if (phase === 'verify') {
      return [{
        label: isVerifying ? t('twoFactor.setup.verify.verifying') : t('twoFactor.setup.verify.enableCta'),
        onPress: () => void handleVerify(),
        variant: 'primary' as const,
        disabled: !canVerify,
        loading: isVerifying }];
    }
    if (phase === 'disable-confirm') {
      return [{
        label: isDisabling ? t('twoFactor.setup.footer.disabling') : t('twoFactor.setup.disable.disableCta'),
        onPress: () => void handleDisable2FA(),
        variant: 'danger' as const,
        disabled: !canDisable,
        loading: isDisabling }];
    }
    if (phase === 'recovery') {
      return [{
        label: t('twoFactor.setup.footer.savedCodes'),
        onPress: handleRecoveryDone,
        variant: 'primary' as const }];
    }
    if (phase === 'regenerate') {
      return [{
        label: isRegenerating ? t('twoFactor.setup.regenerate.submitting') : t('twoFactor.setup.regenerate.submit'),
        onPress: () => void handleRegenerate(),
        variant: 'primary' as const,
        disabled: !canRegenerate,
        loading: isRegenerating }];
    }
    return [];
  })();

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('twoFactor.setup.title')}
          subtitle={twoFactorEnabled ? t('twoFactor.setup.subtitleEnabled') : t('twoFactor.setup.subtitleSetup')}
          onBack={handleBack}
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      stickyFooter={showFooter && footerActions.length > 0 ? (
        <FlagshipStickyFooter actions={footerActions} />
      ) : undefined}
    >
      <KeyboardAwareScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: Space.md, paddingTop: Space.sm, paddingBottom: Space.xxl }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
          <View>
            {phase === 'disable' && renderDisableOverview()}
            {phase === 'disable-confirm' && renderDisableConfirm()}
            {phase === 'setup' && renderSetup()}
            {phase === 'verify' && renderVerify()}
            {phase === 'recovery' && renderRecovery()}
            {phase === 'regenerate' && renderRegenerate()}
          </View>
      </KeyboardAwareScrollView>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  phaseIntro: {
    paddingTop: Space.md,
    paddingBottom: Space.lg,
    gap: Space.xs },
  phaseTitle: {
    fontSize: TypographyV2.screenTitle.size,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.screenTitle.letterSpacing,
    lineHeight: TypographyV2.screenTitle.lineHeight },
  phaseBody: {
    fontSize: TypographyV2.bodyCopy.size,
    fontFamily: TypographyV2.bodyCopy.fontFamily,
    lineHeight: TypographyV2.bodyCopy.lineHeight,
    letterSpacing: TypographyV2.bodyCopy.letterSpacing },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    alignSelf: 'flex-start',
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
    marginBottom: Space.xs },
  statusBadgeText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  // Info stack (disable overview)
  infoStack: {
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden' },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.md,
    paddingHorizontal: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth },
  infoText: {
    flex: 1,
    gap: Space.xxs },
  infoLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  infoValue: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  // Disable confirm form
  disableForm: {
    gap: Space.xs },
  inputLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  textInput: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.md,
    paddingVertical: Space.smPlus,
    paddingHorizontal: Space.md,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: LetterSpacing.caps + 1.18,
    minHeight: Space.xxl },
  inputDivider: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center',
    paddingVertical: Space.xs,
    letterSpacing: TypographyV2.meta.letterSpacing },
  // QR
  qrContainer: {
    alignItems: 'center',
    paddingVertical: Space.md },
  qrFrame: {
    padding: Space.sm,
    borderRadius: Radius.xl,
    borderWidth: StyleSheet.hairlineWidth },
  qrImage: {
    width: Space.xxl * 5,
    height: Space.xxl * 5,
    borderRadius: Radius.lg },
  qrLoading: {
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.xl },
  qrLoadingText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  qrError: {
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.lg,
    width: Space.xxl * 5 },
  qrErrorText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  qrRetry: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  // Manual key
  manualKeySection: {
    gap: Space.sm },
  manualKeyToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.xs },
  manualKeyToggleText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  manualKeyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderWidth: StyleSheet.hairlineWidth },
  manualKeyValue: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: LetterSpacing.caps + 0.18 },
  // OTP cells
  otpRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingVertical: Space.md },
  otpCell: {
    flex: 1,
    aspectRatio: AspectRatio.portrait,
    borderWidth: Stroke.standard + Stroke.hairline,
    borderRadius: Radius.md,
    fontSize: TypographyV2.screenTitle.size,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    textAlign: 'center',
    textAlignVertical: 'center' },
  errorText: {
    color: colors.dangerText,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.sm,
    letterSpacing: TypographyV2.meta.letterSpacing },
  // Recovery codes
  recoveryCodesContainer: {
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    marginBottom: Space.md },
  recoveryCodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.smPlus,
    paddingHorizontal: Space.md },
  recoveryCodeIndex: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    width: Space.mdLg,
    textAlign: 'right' },
  recoveryCodeValue: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: LetterSpacing.caps + 1.18 },
  recoveryActions: {
    flexDirection: 'row',
    gap: Space.sm,
    marginBottom: Space.md },
  recoveryActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    borderRadius: Radius.md,
    paddingVertical: Space.smPlus,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: Control.row },
  recoveryActionText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  recoveryWarning: {
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    letterSpacing: TypographyV2.metaCopy.letterSpacing,
    textAlign: 'center' } });
}
