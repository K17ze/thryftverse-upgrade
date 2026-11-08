import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { AppIcon } from '../components/common/AppIcon';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { Space, FontFamily, HitSlop } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { useAppTheme } from '../theme/ThemeContext';
import type { ThemeColors } from '../theme/ThemeContext';
import { useToast } from '../context/ToastContext';
import { useStore } from '../store/useStore';
import { changePassword } from '../services/authApi';
import { haptics } from '../utils/haptics';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppInput } from '../components/ui/AppInput';
import { PasswordStrengthBar } from '../components/settings/PasswordStrengthBar';
import { SettingsSection } from '../components/settings/SettingsSection';
import { SettingsRow } from '../components/settings/SettingsRow';
import { FlagshipScreen, FlagshipHeader, FlagshipStickyFooter, FlagshipFormSection } from '../components/flagship';
import { IconSize } from '../theme/iconTokens';
import { useAppTranslation } from '../i18n/useAppTranslation';

export default function ChangePasswordScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { show } = useToast();
  const { t } = useAppTranslation('auth');
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const twoFactorEnabled = useStore((s) => s.twoFactorEnabled);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSecure, setIsSecure] = useState(true);
  const [isUpdating, setIsUpdating] = useState(false);

  const passwordsMatch = confirmPassword.length > 0 && newPassword === confirmPassword;
  const passwordsMismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;

  const handleUpdate = async () => {
    if (!currentPassword || !newPassword || !confirmPassword) {
      haptics.error();
      show(t('changePassword.errorFillAll'), 'error');
      return;
    }
    if (newPassword.length < 8) {
      haptics.error();
      show(t('changePassword.errorTooShort'), 'error');
      return;
    }
    if (currentPassword === newPassword) {
      haptics.error();
      show(t('changePassword.errorSameAsCurrent'), 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      haptics.error();
      show(t('changePassword.errorMismatch'), 'error');
      return;
    }
    setIsUpdating(true);
    try {
      await changePassword({ currentPassword, newPassword });
      haptics.success();
      show(t('changePassword.updated'), 'success');
      navigation.goBack();
    } catch (error: unknown) {
      haptics.error();
      show(error instanceof Error ? error.message : t('changePassword.failed'), 'error');
    } finally {
      setIsUpdating(false);
    }
  };

  const eyeIcon = (
    <AnimatedPressable onPress={() => setIsSecure(!isSecure)} hitSlop={HitSlop.around(IconSize.md)} accessibilityRole="button" accessibilityLabel={isSecure ? t('changePassword.showPasswords') : t('changePassword.hidePasswords')}>
      <AppIcon
        name={isSecure ? 'eyeOff' : 'eye'}
        size="md"
        color="textSecondary"
        decorative
      />
    </AnimatedPressable>
  );

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('changePassword.title')} onBack={() => navigation.goBack()} />}
      keyboardAvoiding
      stickyFooter={
        <FlagshipStickyFooter
          actions={[
            {
              label: isUpdating ? t('changePassword.ctaInProgress') : t('changePassword.cta'),
              onPress: handleUpdate,
              variant: 'primary',
              disabled: isUpdating,
              loading: isUpdating },
          ]}
        />
      }
    >
      {/* Security — one section label. 2FA status as a flat inline banner,
          separated from the action row. No grey card, no icon circle. */}
      <SettingsSection title={t('changePassword.sectionTitle')}>
        {!twoFactorEnabled && (
          <View style={styles.banner}>
            <AppIcon
              concept="warning"
              size="md"
              color="warningText"
              decorative
            />
            <View style={styles.bannerText}>
              <Text style={[styles.bannerTitle, { color: colors.textPrimary }]}>
                {t('changePassword.twoFactorBannerTitle')}
              </Text>
              <Text style={[styles.bannerSubtitle, { color: colors.textSecondary }]}>
                {t('changePassword.twoFactorBannerSubtitle')}
              </Text>
            </View>
          </View>
        )}
        <SettingsRow
          title={twoFactorEnabled ? t('changePassword.twoFactorRowTitleOn') : t('changePassword.twoFactorRowTitleOff')}
          subtitle={twoFactorEnabled ? t('changePassword.twoFactorRowSubtitleOn') : t('changePassword.twoFactorRowSubtitleOff')}
          icon="lock-closed-outline"
          iconColor={twoFactorEnabled ? colors.successText : undefined}
          onPress={() => navigation.navigate('TwoFactorSetup')}
          accessibilityLabel={t('changePassword.twoFactorRowA11y')}
          accessibilityHint={twoFactorEnabled ? t('changePassword.twoFactorHintOn') : t('changePassword.twoFactorHintOff')}
        />
        <SettingsRow
          title={t('changePassword.sessionsRowTitle')}
          subtitle={t('changePassword.sessionsRowSubtitle')}
          icon="phone-portrait-outline"
          onPress={() => navigation.navigate('AccountSecurity')}
          accessibilityLabel={t('changePassword.sessionsRowA11y')}
          accessibilityHint={t('changePassword.sessionsRowHint')}
        />
      </SettingsSection>

      {/* Flat intro — no hero card. Just a plain description. */}
      <Text style={[styles.intro, { color: colors.textSecondary }]}>
        {t('changePassword.intro')}
      </Text>

      {/* Flat form — no card wrapper. Fields carry their own boundary. */}
        <FlagshipFormSection variant="flat">
          <AppInput
            variant="section"
            label={t('changePassword.currentLabel')}
            value={currentPassword}
            onChangeText={setCurrentPassword}
            secureTextEntry={isSecure}
            placeholder={t('changePassword.currentPlaceholder')}
            rightAction={eyeIcon}
            appearance="filled"
            autoComplete="current-password"
            textContentType="password"
            onFocus={haptics.tap}
          />
          <AppInput
            variant="section"
            label={t('changePassword.newLabel')}
            value={newPassword}
            onChangeText={setNewPassword}
            secureTextEntry={isSecure}
            placeholder={t('changePassword.newPlaceholder')}
            appearance="filled"
            autoComplete="new-password"
            textContentType="newPassword"
            onFocus={haptics.tap}
          />
          {/* Password requirements appear progressively — only once typing starts */}
          {newPassword.length > 0 && (
            <View style={styles.strengthWrap}>
              <PasswordStrengthBar password={newPassword} />
            </View>
          )}
          <AppInput
            variant="section"
            label={t('changePassword.confirmLabel')}
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            secureTextEntry={isSecure}
            placeholder={t('changePassword.confirmPlaceholder')}
            errorText={passwordsMismatch ? t('changePassword.mismatch') : undefined}
            appearance="filled"
            autoComplete="new-password"
            textContentType="newPassword"
            onFocus={haptics.tap}
          />
          {/* Match indicator — flat, no card */}
          {confirmPassword.length > 0 && (
            <View style={styles.matchRow}>
              <View style={[styles.matchDot, { backgroundColor: passwordsMatch ? colors.success : colors.danger }]} />
              <Text style={[styles.matchText, { color: passwordsMatch ? colors.successText : colors.dangerText }]}>
                {passwordsMatch ? t('changePassword.matchLabel') : t('changePassword.mismatch')}
              </Text>
            </View>
          )}
          <AnimatedPressable
            onPress={() => navigation.navigate('ForgotPassword')}
            style={styles.forgotPasswordLink}
            accessibilityRole="button"
            accessibilityLabel={t('changePassword.forgotA11y')}
          >
            <Text style={[styles.forgotPasswordText, { color: colors.brand }]}>{t('changePassword.forgotLink')}</Text>
          </AnimatedPressable>
        </FlagshipFormSection>

      {/* Sessions note — flat info row, no card, no border. */}
        <View style={styles.sessionsNote}>
          <AppIcon
            concept="info"
            size="compact"
            color="textMuted"
            decorative
          />
          <Text style={[styles.sessionsNoteText, { color: colors.textMuted }]}>
            {t('changePassword.sessionsNote')}
          </Text>
        </View>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    banner: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.sm,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm },
    bannerText: {
      flex: 1 },
    bannerTitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.semibold,
      lineHeight: TypographyV2.body.lineHeight,
      letterSpacing: TypographyV2.body.letterSpacing },
    bannerSubtitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
      marginTop: Space.xxs },
    intro: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.regular,
      lineHeight: TypographyV2.body.lineHeight,
      letterSpacing: TypographyV2.body.letterSpacing,
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: Space.lg },
    strengthWrap: {
      marginTop: Space.xs,
      marginBottom: Space.sm },
    matchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      marginTop: Space.xs },
    matchDot: {
      width: Space.sm,
      height: Space.sm,
      borderRadius: Space.xs },
    matchText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.medium },
    forgotPasswordLink: {
      marginTop: Space.sm,
      alignItems: 'center',
      paddingVertical: Space.xs },
    forgotPasswordText: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.medium,
      letterSpacing: TypographyV2.body.letterSpacing },
    sessionsNote: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.sm,
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: Space.lg },
    sessionsNoteText: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing } });
}
