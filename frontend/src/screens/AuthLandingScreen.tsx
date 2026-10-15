import React, { useMemo } from 'react';
import { View, Text, StatusBar, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { Control } from '../theme/designTokens';
import { useAppTheme } from '../theme/ThemeContext';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppInput } from '../components/ui/AppInput';
import { loginWithPassword } from '../services/authApi';
import { useAuthLanding } from '../hooks/authlanding/useAuthLanding';
import { createAuthLandingStyles } from '../components/login/authLandingStyles';

export default function AuthLandingScreen() {
  const { colors, isDark } = useAppTheme();
  const styles = useMemo(() => createAuthLandingStyles(colors), [colors]);
  const {
    navigation,
    hasAppleSignIn,
    hasPasskey,
    hasGoogleOAuth,
    login,
    setTwoFactorEnabled,
    fetchMyProfile,
    socialLoading,
    isMagicLinkLoading,
    isDevBypassLoading,
    setIsDevBypassLoading,
    authError,
    setAuthError,
    magicLinkTwoFactorRequired,
    magicLinkTwoFactorCode,
    setMagicLinkTwoFactorCode,
    magicLinkRecoveryCode,
    setMagicLinkRecoveryCode,
    magicLinkUseRecovery,
    setMagicLinkUseRecovery,
    isMagicLinkTwoFactorVerifying,
    magicLinkTwoFactorError,
    setMagicLinkTwoFactorError,
    handleVerifyMagicLinkTwoFactor,
    cancelMagicLinkTwoFactor,
    handleGoogleSignIn,
    handlePasskeySignIn,
    handleAppleSignIn,
  } = useAuthLanding();
  return (
    <View style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} translucent backgroundColor="transparent" />

      <SafeAreaView style={styles.safeArea}>
        {/* Wordmark — top-left, not centered. The product name is the
            only identity element above the actions. No subtitle, no
            trust row, no decorative chrome competing for attention. */}
        <Text style={styles.wordmark} maxFontSizeMultiplier={1.2}>
          ThryftVerse
        </Text>

        {/* Inline auth error banner — accessible, recoverable. */}
        {authError ? (
          <View
            style={styles.errorBanner}
            accessibilityRole="alert"
            accessibilityLiveRegion="assertive"
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.dangerText} />
            <Text style={styles.errorBannerText} maxFontSizeMultiplier={1.3}>{authError}</Text>
            <Pressable
              onPress={() => setAuthError(null)}
              hitSlop={Control.hit / 2}
              accessibilityRole="button"
              accessibilityLabel="Dismiss error"
            >
              <Ionicons name="close" size={18} color={colors.textMuted} />
            </Pressable>
          </View>
        ) : null}

        {/* Inline 2FA challenge for magic-link sign-in. The backend does NOT
            consume the token when TWO_FACTOR_REQUIRED is returned (the
            transaction rolls back), so the same token can be retried with a
            2FA code. */}
        {magicLinkTwoFactorRequired ? (
          <View
            style={styles.twoFactorNotice}
            accessibilityRole="alert"
            accessibilityLiveRegion="assertive"
          >
            <View style={styles.twoFactorNoticeHeader}>
              <View style={[styles.twoFactorNoticeIcon, { backgroundColor: colors.commerceTrustSubtle }]}>
                <Ionicons name="lock-closed-outline" size={18} color={colors.commerceTrust} />
              </View>
              <Text style={styles.twoFactorNoticeTitle} maxFontSizeMultiplier={1.3}>
                Two-factor authentication required
              </Text>
            </View>
            <Text style={styles.twoFactorNoticeBody} maxFontSizeMultiplier={1.3}>
              Enter the code from your authenticator app to continue signing in.
            </Text>

            {magicLinkUseRecovery ? (
              <AppInput
                appearance="outline"
                label="Recovery code"
                placeholder="XXXX-XXXX-XXXX-XXXX"
                autoCapitalize="characters"
                autoCorrect={false}
                value={magicLinkRecoveryCode}
                onChangeText={(value) => {
                  setMagicLinkRecoveryCode(value.toUpperCase());
                  if (magicLinkTwoFactorError) {
                    setMagicLinkTwoFactorError(null);
                  }
                }}
                containerStyle={styles.twoFactorNoticeInput}
              />
            ) : (
              <AppInput
                appearance="outline"
                label="Authenticator code"
                placeholder="000000"
                keyboardType="numeric"
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={6}
                autoFocus
                value={magicLinkTwoFactorCode}
                onChangeText={(value) => {
                  setMagicLinkTwoFactorCode(value.replace(/\D/g, '').slice(0, 6));
                  if (magicLinkTwoFactorError) {
                    setMagicLinkTwoFactorError(null);
                  }
                }}
                containerStyle={styles.twoFactorNoticeInput}
              />
            )}

            <Pressable
              onPress={() => {
                setMagicLinkUseRecovery((prev) => !prev);
                setMagicLinkTwoFactorError(null);
              }}
              hitSlop={Control.hit / 2}
              accessibilityRole="button"
              accessibilityLabel={magicLinkUseRecovery ? 'Use authenticator code instead' : 'Use recovery code instead'}
              style={styles.twoFactorNoticeToggle}
            >
              <Text style={styles.twoFactorNoticeToggleText} maxFontSizeMultiplier={1.3}>
                {magicLinkUseRecovery ? 'Use authenticator code' : 'Use recovery code'}
              </Text>
            </Pressable>

            {magicLinkTwoFactorError ? (
              <Text
                style={styles.twoFactorNoticeError}
                accessibilityLiveRegion="assertive"
                maxFontSizeMultiplier={1.3}
              >
                {magicLinkTwoFactorError}
              </Text>
            ) : null}

            <AnimatedPressable
              style={[styles.twoFactorNoticePrimaryBtn, isMagicLinkTwoFactorVerifying && styles.socialBtnDisabled]}
              activeOpacity={0.9}
              onPress={handleVerifyMagicLinkTwoFactor}
              disabled={isMagicLinkTwoFactorVerifying}
              accessibilityRole="button"
              accessibilityLabel="Verify two-factor code"
              accessibilityHint="Submits your two-factor code and continues signing in"
            >
              {isMagicLinkTwoFactorVerifying ? (
                <ActivityIndicator color={colors.textInverse} size="small" />
              ) : (
                <Text style={styles.twoFactorNoticePrimaryText} maxFontSizeMultiplier={1.2}>
                  Verify
                </Text>
              )}
            </AnimatedPressable>

            <Pressable
              onPress={cancelMagicLinkTwoFactor}
              hitSlop={Control.hit / 2}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              accessibilityHint="Dismisses the two-factor prompt and returns to the sign-in screen"
              style={styles.twoFactorNoticeCancel}
            >
              <Text style={styles.twoFactorNoticeCancelText} maxFontSizeMultiplier={1.3}>
                Cancel
              </Text>
            </Pressable>
          </View>
        ) : null}

        {isMagicLinkLoading && (
          <Text style={styles.magicLinkLoadingText} accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.3}>
            Signing you in from your email link...
          </Text>
        )}

        {/* Actions anchored to the bottom. Two primary social paths
            (Apple, Google) as full-width buttons. Passkey and email
            are quiet text links — not equal-weight pills — because
            they are secondary paths, not the main entry. */}
        <View style={styles.footer}>
          {hasAppleSignIn ? <AnimatedPressable
            style={[styles.socialFullBtn, (!!socialLoading || isMagicLinkLoading) && styles.socialBtnDisabled]}
            activeOpacity={0.85}
            onPress={handleAppleSignIn}
            disabled={!!socialLoading || isMagicLinkLoading}
            accessibilityRole="button"
            accessibilityLabel="Continue with Apple"
            accessibilityHint="Authenticate using your Apple ID"
          >
            {socialLoading === 'apple' ? (
              <ActivityIndicator color={colors.textPrimary} size="small" />
            ) : (
              <>
                <Ionicons name="logo-apple" size={20} color={colors.textPrimary} />
                <Text style={styles.socialFullText} maxFontSizeMultiplier={1.2}>Continue with Apple</Text>
              </>
            )}
          </AnimatedPressable> : null}

          {hasGoogleOAuth ? (
            <AnimatedPressable
              style={[styles.socialFullBtn, (!!socialLoading || isMagicLinkLoading) && styles.socialBtnDisabled]}
              activeOpacity={0.85}
              onPress={handleGoogleSignIn}
              disabled={!!socialLoading || isMagicLinkLoading}
              accessibilityRole="button"
              accessibilityLabel="Continue with Google"
              accessibilityHint="Authenticate using your Google account"
            >
              {socialLoading === 'google' ? (
                <ActivityIndicator color={colors.textPrimary} size="small" />
              ) : (
                <>
                  <Ionicons name="logo-google" size={18} color={colors.textPrimary} />
                  <Text style={styles.socialFullText} maxFontSizeMultiplier={1.2}>Continue with Google</Text>
                </>
              )}
            </AnimatedPressable>
          ) : null}

          {/* Email becomes the primary path when no social provider is available. */}
          {hasPasskey ? <Pressable
            onPress={handlePasskeySignIn}
            disabled={!!socialLoading || isMagicLinkLoading}
            style={styles.textLinkBtn}
            accessibilityRole="button"
            accessibilityLabel="Sign in with passkey"
            accessibilityHint="Use Face ID, Touch ID, or a security key to sign in"
          >
            {socialLoading === 'passkey' ? (
              <ActivityIndicator color={colors.textSecondary} size="small" />
            ) : (
              <Text style={styles.textLinkText} maxFontSizeMultiplier={1.3}>
                Use passkey
              </Text>
            )}
          </Pressable> : null}

          <Pressable
            onPress={() => navigation.navigate('SignUp')}
            style={[styles.textLinkBtn, !hasAppleSignIn && !hasGoogleOAuth && styles.primaryEmailButton]}
            accessibilityRole="button"
            accessibilityLabel="Sign up with email"
            accessibilityHint="Opens the sign-up screen"
          >
            <Text style={[styles.textLinkText, !hasAppleSignIn && !hasGoogleOAuth && { color: colors.textInverse }]} maxFontSizeMultiplier={1.3}>
              Sign up with email
            </Text>
          </Pressable>

          <Pressable
            onPress={() => navigation.navigate('Login')}
            style={styles.textLinkBtn}
            accessibilityRole="button"
            accessibilityLabel="Log in to existing account"
            accessibilityHint="Opens the login screen"
          >
            <Text style={styles.textLinkText} maxFontSizeMultiplier={1.3}>
              Already have an account? Log in
            </Text>
          </Pressable>

          {/* Legal links remain separate from authentication actions. */}
          <Text style={styles.termsText} maxFontSizeMultiplier={1.3}>
            by continuing, you agree to our{' '}
            <Text
              style={styles.termsLink}
              onPress={() => void Linking.openURL('https://thryftverse.com/terms')}
            >
              terms
            </Text>
            {' '}and{' '}
            <Text
              style={styles.termsLink}
              onPress={() => void Linking.openURL('https://thryftverse.com/privacy')}
            >
              privacy policy
            </Text>
            .
          </Text>

          {__DEV__ && (
            <AnimatedPressable
              style={[styles.devBypassBtn, isDevBypassLoading && { opacity: 0.6 }]}
              activeOpacity={0.8}
              disabled={isDevBypassLoading}
              onPress={async () => {
                setIsDevBypassLoading(true);
                setAuthError(null);
                try {
                  // Authenticate as seed_u1 (marie@seed.test) through the real
                  // backend so the full personalised auction experience —
                  // watchlist, attention strip, bid states, seller auctions —
                  // renders with backend data. Without a real auth session the
                  // backend treats every request as anonymous and the auction
                  // home degrades to an unpersonalised, structurally different
                  // composition.
                  const result = await loginWithPassword({
                    email: 'marie@seed.test',
                    password: 'seed12345' });
                  login(result.storeUser);
                  setTwoFactorEnabled(result.user.twoFactorEnabled);
                  // Hydrate the full profile (avatar, displayName, bio, …)
                  // so downstream screens that read currentUser look correct.
                  void fetchMyProfile();
                  navigation.replace('MainTabs');
                } catch (err) {
                  // Backend not running or DB not seeded. Stay on the auth
                  // screen with a clear, actionable error so the user knows
                  // exactly what to do — navigating into an unpersonalised
                  // empty auction home would reproduce the original bug.
                  setAuthError(
                    'Dev login failed — backend unreachable or DB not seeded. ' +
                    'Start the backend, run seed-dev-data.ts, then try again. ' +
                    '(seed_u1 / marie@seed.test / seed12345)'
                  );
                } finally {
                  setIsDevBypassLoading(false);
                }
              }}
            >
              {isDevBypassLoading ? (
                <ActivityIndicator size="small" color={colors.successText} />
              ) : (
                <Text style={styles.devBypassText} maxFontSizeMultiplier={1.3}>Dev Bypass (UI Testing)</Text>
              )}
            </AnimatedPressable>
          )}
        </View>
      </SafeAreaView>
    </View>
  );
}
