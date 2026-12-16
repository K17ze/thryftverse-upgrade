import React, { useMemo } from 'react';
import { View, Text, StatusBar, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Linking from 'expo-linking';
import { AppIcon } from '../components/common/AppIcon';
import { Control } from '../theme/designTokens';
import { MAX_FONT_SCALE } from '../theme/typography.v2';
import { useAppTheme } from '../theme/ThemeContext';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppInput } from '../components/ui/AppInput';
import { loginWithPassword } from '../services/authApi';
import { useAuthLanding } from '../hooks/authlanding/useAuthLanding';
import { useConnectivity } from '../hooks/useConnectivity';
import { createAuthLandingStyles } from '../components/login/authLandingStyles';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { IconSize } from '../theme/iconTokens';

export default function AuthLandingScreen() {
  const { colors, isDark } = useAppTheme();
  const { t } = useAppTranslation('auth');
  const { isOffline } = useConnectivity();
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
    bidIntentResume,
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
  // The legal line is one translated sentence with two link slots, so every language keeps
  // its own word order instead of being assembled from English fragments.
  const legalParts = t('legal.line').split(/(\{\{terms\}\}|\{\{privacy\}\})/);
  const openLegalLink = (url: string) => void Linking.openURL(url);
  return (
    <View style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} translucent backgroundColor="transparent" />

      <SafeAreaView style={styles.safeArea}>
        {/* Wordmark — top-left, not centered. The product name is the
            only identity element above the hero. No subtitle, no
            trust row, no decorative chrome competing for attention. */}
        <Text style={styles.wordmark} maxFontSizeMultiplier={1.2}>
          Thryftverse
        </Text>

        {/* Hero — the dominant object is one typographic statement, not a
            gradient panel or a stock illustration. It repeats the promise
            the splash makes, so the launch sequence reads as one brand. */}
        <View style={styles.hero}>
          <Text
            style={styles.heroHeadline}
            maxFontSizeMultiplier={1.2}
            accessibilityRole="header"
          >
            {t('landing.headline')}
          </Text>
          <Text style={styles.heroSupport} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('landing.support')}
          </Text>
        </View>

        {/* The session-death resume line — a bid whose POST was lost to a
            dead session. Truthful: the interruption is stated, the outcome
            is not guessed, and the check happens after signing back in
            (where the lookup-by-key path resolves it). One quiet line,
            never a modal. */}
        {bidIntentResume ? (
          <View
            style={styles.resumeNotice}
            accessibilityLiveRegion="polite"
          >
            <AppIcon concept="pending" size="compact" color="warningText" decorative />
            <Text style={styles.resumeNoticeText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {t('signIn.bidIntentResume', { title: bidIntentResume.auctionTitle })}
            </Text>
          </View>
        ) : null}

        {/* Inline auth error banner — accessible, recoverable. */}
        {authError ? (
          <View
            style={styles.errorBanner}
            accessibilityRole="alert"
            accessibilityLiveRegion="assertive"
          >
            <AppIcon concept="error" size="compact" color="dangerText" decorative />
            <Text style={styles.errorBannerText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{authError}</Text>
            <Pressable
              onPress={() => setAuthError(null)}
              hitSlop={Control.hit / 2}
              accessibilityRole="button"
              accessibilityLabel={t('signIn.dismissError')}
              accessibilityHint={t('signIn.dismissErrorHint')}
            >
              <AppIcon concept="close" size="compact" color="textMuted" decorative />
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
                <AppIcon concept="lock" size="compact" color="commerceTrust" decorative />
              </View>
              <Text style={styles.twoFactorNoticeTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {t('twoFactor.title')}
              </Text>
            </View>
            <Text style={styles.twoFactorNoticeBody} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {t('twoFactor.body')}
            </Text>

            {magicLinkUseRecovery ? (
              <AppInput
                appearance="outline"
                label={t('twoFactor.recoveryLabel')}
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
                label={t('twoFactor.authenticatorLabel')}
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
              accessibilityLabel={magicLinkUseRecovery ? t('twoFactor.useAuthenticator') : t('twoFactor.useRecovery')}
              accessibilityHint={magicLinkUseRecovery ? t('twoFactor.useAuthenticatorHint') : t('twoFactor.useRecoveryHint')}
              style={styles.twoFactorNoticeToggle}
            >
              <Text style={styles.twoFactorNoticeToggleText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {magicLinkUseRecovery ? t('twoFactor.useAuthenticator') : t('twoFactor.useRecovery')}
              </Text>
            </Pressable>

            {magicLinkTwoFactorError ? (
              <Text
                style={styles.twoFactorNoticeError}
                accessibilityLiveRegion="assertive"
                maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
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
              accessibilityLabel={t('twoFactor.verifyLabel')}
              accessibilityHint={t('twoFactor.verifyHint')}
            >
              {isMagicLinkTwoFactorVerifying ? (
                <ActivityIndicator color={colors.textInverse} size="small" />
              ) : (
                <Text style={styles.twoFactorNoticePrimaryText} maxFontSizeMultiplier={1.2}>
                  {t('common:buttons.verify')}
                </Text>
              )}
            </AnimatedPressable>

            <Pressable
              onPress={cancelMagicLinkTwoFactor}
              hitSlop={Control.hit / 2}
              accessibilityRole="button"
              accessibilityLabel={t('common:buttons.cancel')}
              accessibilityHint={t('twoFactor.cancelHint')}
              style={styles.twoFactorNoticeCancel}
            >
              <Text style={styles.twoFactorNoticeCancelText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {t('common:buttons.cancel')}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {isMagicLinkLoading && (
          <Text style={styles.magicLinkLoadingText} accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('signIn.magicLinkLoading')}
          </Text>
        )}

        {/* Actions anchored to the bottom third, inside thumb reach
            (Depop welcome evidence: the brand fills the unreachable
            area; everything tappable sits low). Social paths are filled
            capsules, email is the same capsule in outline, and passkey /
            existing-account links stay quiet beneath. */}
        <View style={styles.footer}>
          {isOffline ? (
            <View style={styles.offlineNotice} accessibilityLiveRegion="polite">
              <AppIcon concept="offline" size="xs" color="warningText" decorative />
              <Text style={styles.offlineNoticeText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {t('errors.offline')}
              </Text>
            </View>
          ) : null}

          {hasAppleSignIn ? <AnimatedPressable
            style={[styles.appleBtn, (!!socialLoading || isMagicLinkLoading) && styles.socialBtnDisabled]}
            activeOpacity={0.85}
            onPress={handleAppleSignIn}
            disabled={!!socialLoading || isMagicLinkLoading}
            accessibilityRole="button"
            accessibilityLabel={t('signIn.continueWithApple')}
            accessibilityHint={t('signIn.appleHint')}
          >
            {socialLoading === 'apple' ? (
              <ActivityIndicator color={colors.background} size="small" />
            ) : (
              <>
                <AppIcon name="logo-apple" size="md" color="background" decorative />
                <Text style={styles.appleBtnText} maxFontSizeMultiplier={1.2}>{t('signIn.continueWithApple')}</Text>
              </>
            )}
          </AnimatedPressable> : null}

          {hasGoogleOAuth ? (
            <AnimatedPressable
              style={[styles.googleBtn, (!!socialLoading || isMagicLinkLoading) && styles.socialBtnDisabled]}
              activeOpacity={0.85}
              onPress={handleGoogleSignIn}
              disabled={!!socialLoading || isMagicLinkLoading}
              accessibilityRole="button"
              accessibilityLabel={t('signIn.continueWithGoogle')}
              accessibilityHint={t('signIn.googleHint')}
            >
              {socialLoading === 'google' ? (
                <ActivityIndicator color={colors.textPrimary} size="small" />
              ) : (
                <>
                  <AppIcon name="logo-google" size="compact" color="textPrimary" decorative />
                  <Text style={styles.googleBtnText} maxFontSizeMultiplier={1.2}>{t('signIn.continueWithGoogle')}</Text>
                </>
              )}
            </AnimatedPressable>
          ) : null}

          {/* Email — same capsule geometry as the social buttons, outline
              treatment only (Depop welcome evidence: hierarchy by fill vs.
              stroke, not by size). A bare "or" — no rules — separates the
              social and email tiers. When no social provider is configured
              it promotes to the filled primary slot. */}
          {hasAppleSignIn || hasGoogleOAuth ? (
            <>
              <Text style={styles.orSeparator} maxFontSizeMultiplier={MAX_FONT_SCALE.utility} accessible={false}>
                {t('signIn.orSeparator')}
              </Text>
              <AnimatedPressable
                style={[styles.emailBtn, (!!socialLoading || isMagicLinkLoading) && styles.socialBtnDisabled]}
                activeOpacity={0.85}
                onPress={() => navigation.navigate('SignUp')}
                disabled={!!socialLoading || isMagicLinkLoading}
                accessibilityRole="button"
                accessibilityLabel={t('signIn.continueWithEmail')}
                accessibilityHint={t('signIn.signUpHint')}
              >
                <AppIcon concept="mail" size="compact" color="textPrimary" decorative />
                <Text style={styles.emailBtnText} maxFontSizeMultiplier={1.2}>
                  {t('signIn.continueWithEmail')}
                </Text>
              </AnimatedPressable>
            </>
          ) : (
            <Pressable
              onPress={() => navigation.navigate('SignUp')}
              style={[styles.textLinkBtn, styles.primaryEmailButton]}
              accessibilityRole="button"
              accessibilityLabel={t('signIn.signUpWithEmail')}
              accessibilityHint={t('signIn.signUpHint')}
            >
              <Text style={[styles.textLinkText, { color: colors.textInverse }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {t('signIn.signUpWithEmail')}
              </Text>
            </Pressable>
          )}

          {hasPasskey ? <Pressable
            onPress={handlePasskeySignIn}
            disabled={!!socialLoading || isMagicLinkLoading}
            style={styles.textLinkBtn}
            accessibilityRole="button"
            accessibilityLabel={t('signIn.passkeyLabel')}
            accessibilityHint={t('signIn.passkeyHint')}
          >
            {socialLoading === 'passkey' ? (
              <ActivityIndicator color={colors.textSecondary} size="small" />
            ) : (
              <Text style={styles.textLinkText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {t('signIn.passkeyAction')}
              </Text>
            )}
          </Pressable> : null}

          <Pressable
            onPress={() => navigation.navigate('Login')}
            style={styles.textLinkBtn}
            accessibilityRole="button"
            accessibilityLabel={t('signIn.loginExistingLabel')}
            accessibilityHint={t('signIn.loginHint')}
          >
            <Text style={styles.textLinkText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {t('signIn.loginExisting')}
            </Text>
          </Pressable>

          {/* Browse-first escape hatch (AppNavigator's front-door decision,
              2026-12-16). This screen is no longer the door — it is reached
              on demand (guest Profile tab, signup wall, sign-out) — so it
              must not trap: the quiet text-tier entry below is the way back
              into the guest MainTabs. Deliberately the LAST action above the
              legal line: same text-link grammar as "Log in", no fill, no
              separator — it never competes with the sign-in actions. */}
          <Pressable
            onPress={() => navigation.navigate('MainTabs')}
            style={styles.textLinkBtn}
            accessibilityRole="button"
            accessibilityLabel={t('landing.browseGuest')}
            accessibilityHint={t('landing.browseGuestHint')}
          >
            <Text style={styles.textLinkText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {t('landing.browseGuest')}
            </Text>
          </Pressable>

          {/* Legal links remain separate from authentication actions. */}
          <Text style={styles.termsText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {legalParts.map((part, index) => {
              if (part === '{{terms}}') {
                return (
                  <Text key="legal-terms" style={styles.termsLink} onPress={() => openLegalLink('https://thryftverse.com/terms')}>
                    {t('legal.terms')}
                  </Text>
                );
              }
              if (part === '{{privacy}}') {
                return (
                  <Text key="legal-privacy" style={styles.termsLink} onPress={() => openLegalLink('https://thryftverse.com/privacy')}>
                    {t('legal.privacy')}
                  </Text>
                );
              }
              return part ? <Text key={'legal-text-' + index}>{part}</Text> : null;
            })}
          </Text>

          {__DEV__ && (
            <AnimatedPressable
              style={[styles.devBypassBtn, isDevBypassLoading && { opacity: 0.6 }]}
              activeOpacity={0.8}
              disabled={isDevBypassLoading}
              accessibilityRole="button"
              accessibilityLabel={t('landing.devBypass')}
              accessibilityHint={t('landing.devBypassHint')}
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
                } catch {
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
                <ActivityIndicator size="small" color={colors.textMuted} />
              ) : (
                <>
                  <AppIcon name="construct-outline" size={IconSize.xs} color="textMuted" decorative />
                  <Text style={styles.devBypassText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('landing.devBypass')}</Text>
                </>
              )}
            </AnimatedPressable>
          )}
        </View>
      </SafeAreaView>
    </View>
  );
}
