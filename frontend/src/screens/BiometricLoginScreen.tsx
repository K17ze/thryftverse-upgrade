import React, { useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, StatusBar, ActivityIndicator } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as LocalAuthentication from 'expo-local-authentication';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useStore } from '../store/useStore';
import { AppButton } from '../components/ui/AppButton';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { Control, Space } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { restoreAuthSession } from '../services/authApi';
import { track } from '../analytics';
import { useAppTranslation } from '../i18n/useAppTranslation';

/**
 * Biometric login gate for returning users.
 *
 * When the user has enabled "Biometric login" in Settings and the app has a
 * stored auth snapshot, App.tsx restores the session into the store but sets
 * `biometricLoginPending = true`. This screen becomes the initial route
 * instead of MainTabs. The user must pass Face ID / Touch ID / fingerprint
 * before the main app is revealed.
 *
 * On success: clears the pending flag and navigates to MainTabs.
 * On failure/cancel: logs out (clearing the restored session) and navigates
 * to AuthLanding so the user can sign in manually.
 *
 * If biometric hardware is unavailable at runtime (e.g. user removed enrolled
 * fingerprints since enabling the feature), the screen falls back to the
 * manual sign-in flow rather than blocking forever — truthful UI per AGENTS.md.
 */

/**
 * Maps an expo-local-authentication failure code to the locale key of the
 * sentence the screen renders (resolved under
 * `settings:security.biometricLogin.error.*`). Kept pure and exported so the
 * mapping is testable without mounting the screen. Every branch names the
 * real outcome — a cancelled prompt, a device lockout, a removed enrolment
 * and a device without a passcode are different situations and must not
 * collapse into "failed". The copy itself lives in the catalogue so the
 * screen is not English-hardcoded.
 */
export function localAuthErrorMessageKey(errorCode: string | undefined): string {
  switch (errorCode) {
    case 'user_cancel':
    case 'app_cancel':
    case 'system_cancel':
      return 'security.biometricLogin.error.cancelled';
    case 'user_fallback':
      return 'security.biometricLogin.error.fallback';
    case 'lockout':
      return 'security.biometricLogin.error.lockout';
    case 'not_enrolled':
    case 'not_available':
      return 'security.biometricLogin.error.notEnrolled';
    case 'passcode_not_set':
      return 'security.biometricLogin.error.passcodeNotSet';
    default:
      return 'security.biometricLogin.error.failed';
  }
}
export default function BiometricLoginScreen() {
  const navigation = useNavigation<any>();
  const { colors, isDark } = useAppTheme();
  const { t } = useAppTranslation('settings');
  const currentUser = useStore((state) => state.currentUser);
  const setBiometricLoginPending = useStore((state) => state.setBiometricLoginPending);
  const logout = useStore((state) => state.logout);
  const [isAuthenticating, setIsAuthenticating] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [hardwareChecked, setHardwareChecked] = React.useState(false);
  const [biometricAvailable, setBiometricAvailable] = React.useState(false);
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  // Probe hardware availability once on mount. If biometrics are not
  // available (e.g. user removed fingerprints since enabling the feature),
  // fall back to manual sign-in instead of blocking forever.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const hasHardware = await LocalAuthentication.hasHardwareAsync();
        const enrolled = await LocalAuthentication.isEnrolledAsync();
        if (cancelled) return;
        setBiometricAvailable(hasHardware && enrolled);
      } catch {
        if (cancelled) return;
        setBiometricAvailable(false);
      } finally {
        if (!cancelled) setHardwareChecked(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const handleSuccess = useCallback(() => {
    setBiometricLoginPending(false);
    track('biometric_login_success');
    navigation.replace('MainTabs');
  }, [navigation, setBiometricLoginPending]);

  const handleFallbackToSignIn = useCallback(() => {
    track('biometric_login_cancelled');
    logout();
    navigation.replace('AuthLanding');
  }, [logout, navigation]);

  const authenticate = useCallback(async () => {
    if (isAuthenticating) return;
    setIsAuthenticating(true);
    setError(null);
    track('biometric_login_attempted');
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: currentUser?.username
          ? t('security.biometricLogin.osPromptWithName', { name: currentUser.username })
          : t('security.biometricLogin.osPrompt'),
        fallbackLabel: t('security.biometricLogin.usePassword'),
        disableDeviceFallback: false,
        cancelLabel: t('security.biometricLogin.cancel') });
      if (result.success) {
        // Refresh the live session in the background — the restored snapshot
        // is already in the store, so the user sees the app immediately.
        restoreAuthSession().catch(() => {
          // Best-effort — the snapshot is already restored.
        });
        handleSuccess();
        return;
      }
      setError(t(localAuthErrorMessageKey(result.error)));
    } catch {
      setError(t('security.biometricLogin.error.failed'));
    } finally {
      setIsAuthenticating(false);
    }
  }, [currentUser?.username, handleSuccess, isAuthenticating, t]);

  // Auto-prompt exactly once when hardware is confirmed available. Without
  // the one-shot guard, a cancelled/failed attempt flips isAuthenticating
  // back to false and this effect re-fires — the OS prompt reopens
  // immediately and the user can never reach the manual sign-in path.
  const autoPromptedRef = useRef(false);
  useEffect(() => {
    if (!hardwareChecked || !biometricAvailable || autoPromptedRef.current) {
      return;
    }
    autoPromptedRef.current = true;
    void authenticate();
    // `authenticate` is intentionally omitted from the deps — it is
    // re-created every time isAuthenticating flips, and re-running on that
    // signal is exactly the re-prompt loop this guard prevents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hardwareChecked, biometricAvailable]);

  // If biometric hardware is not available, fall back to sign-in immediately.
  useEffect(() => {
    if (hardwareChecked && !biometricAvailable) {
      handleFallbackToSignIn();
    }
  }, [hardwareChecked, biometricAvailable, handleFallbackToSignIn]);

  if (!hardwareChecked) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator color={colors.brand} />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />

      <View style={styles.content}>
        <AppIcon
          name="fingerprint"
          size={IconSize.display}
          color="brand"
          accessible={false}
          style={styles.biometricIcon}
        />

        <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE.utility} accessibilityRole="header">
          {t('security.biometricLogin.welcome')}
        </Text>
        <Text style={styles.subtitle} maxFontSizeMultiplier={1.4}>
          {currentUser?.username
            ? t('security.biometricLogin.promptWithName', { name: currentUser.username })
            : t('security.biometricLogin.prompt')}
        </Text>

        {error ? (
          <Text
            style={styles.errorText}
            maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
            accessibilityLiveRegion="polite"
          >
            {error}
          </Text>
        ) : null}

        <AppButton
          title={isAuthenticating ? t('security.biometricLogin.authenticating') : t('security.biometricLogin.authenticate')}
          onPress={authenticate}
          variant="primary"
          size="lg"
          loading={isAuthenticating}
          disabled={isAuthenticating}
          style={styles.authButton}
          accessibilityLabel={t('security.biometricLogin.authA11y')}
          accessibilityHint={t('security.biometricLogin.authHint')}
          hapticFeedback="medium"
        />

        <AnimatedPressable
          style={styles.fallbackBtn}
          onPress={handleFallbackToSignIn}
          accessibilityRole="button"
          accessibilityLabel={t('security.biometricLogin.manualA11y')}
          accessibilityHint={t('security.biometricLogin.manualHint')}
        >
          <Text style={styles.fallbackText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('security.biometricLogin.signInManually')}
          </Text>
        </AnimatedPressable>
      </View>
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    loadingContainer: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.background },
    container: {
      flex: 1,
      backgroundColor: colors.background },
    content: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: Space.xl },
    biometricIcon: {
      marginBottom: Space.lg },
    title: {
      fontSize: TypographyV2.display.size,
      lineHeight: TypographyV2.display.lineHeight,
      fontWeight: TypographyV2.display.weight as any,
      letterSpacing: TypographyV2.display.letterSpacing,
      color: colors.textPrimary,
      textAlign: 'center' },
    subtitle: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.textSecondary,
      textAlign: 'center',
      marginTop: Space.sm },
    errorText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      color: colors.dangerText,
      textAlign: 'center',
      marginTop: Space.md },
    authButton: {
      marginTop: Space.xxl,
      minWidth: 220 },
    fallbackBtn: {
      marginTop: Space.lg,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      minHeight: Control.row,
      alignItems: 'center',
      justifyContent: 'center' },
    fallbackText: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.textSecondary } });
}
