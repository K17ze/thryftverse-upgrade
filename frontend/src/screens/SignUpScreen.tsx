import React, { useState, useMemo, useCallback } from 'react';
import { View, Text, StyleSheet, StatusBar, Keyboard, Linking, Pressable, ActivityIndicator } from 'react-native';
import Reanimated, { useSharedValue, useAnimatedStyle, withSequence, withTiming, FadeInRight, FadeOutLeft, FadeInUp, FadeOutUp, Layout } from 'react-native-reanimated';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as AppleAuthentication from 'expo-apple-authentication';
import { AppIcon } from '../components/common/AppIcon';
import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import { useAppTheme } from '../theme/ThemeContext';
import type { ThemeColors } from '../theme/ThemeContext';
import { useStore } from '../store/useStore';
import { signupWithPassword, loginWithAppleIdentityToken, loginWithGoogleIdToken, AUTH_ERROR_CODE_RATE_LIMITED, type SignupFailureError } from '../services/authApi';
import { generateAuthNonce } from '../lib/authNonce';
import { track, trackFunnelStep } from '../analytics/track';
import { AppInput } from '../components/ui/AppInput';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppButton } from '../components/ui/AppButton';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { useHaptic } from '../hooks/useHaptic';
import { Motion } from '../theme/motionTokens';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import { Control, DockConstants, Radius, Space, Stroke, Typography } from '../theme/designTokens';
import { IconSize } from '../theme/iconTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { StepProgressIndicator } from '../onboarding/StepProgressIndicator';
import { RootStackParamList } from '../navigation/types';
import { hasGoogleOAuthConfig, googleIdTokenAuthRequestConfig } from '../lib/googleOAuthConfig';

WebBrowser.maybeCompleteAuthSession();

type SignUpStep = 0 | 1 | 2;

type Props = NativeStackScreenProps<RootStackParamList, 'SignUp'>;

// The payload's '/support' route, mapped to the surface a session-less
// user can actually reach: the public support page (the in-app
// HelpSupport screen requires a session this user does not have). Same
// established link grammar as the terms/privacy targets below.
const SUPPORT_URL = 'https://thryftverse.com/support';

export default function SignUpScreen({ navigation }: Props) {
  const { colors, isDark } = useAppTheme();
  const { t } = useAppTranslation('auth');
  const haptic = useHaptic();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const login = useStore((state) => state.login);
  const setTwoFactorEnabled = useStore((state) => state.setTwoFactorEnabled);

  // Progressive disclosure — one field per step (email → password → username).
  // Per 2026 research (Eleken, Snoopr), breaking signup into small focused
  // steps reduces cognitive load and improves completion rates.
  const [step, setStep] = useState<SignUpStep>(0);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [socialLoading, setSocialLoading] = useState<'google' | 'apple' | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [usernameError, setUsernameError] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  // Depop password grammar: "Show password" affordance inside the field.
  const [showPassword, setShowPassword] = useState(false);
  // Depop email-taken recovery: the signup error carries a "Log in" path
  // (signup_email_existing_error → "…please use another or Log in").
  const [showLoginRecovery, setShowLoginRecovery] = useState(false);
  // Risk-engine outcomes that are not a normal entry. account_under_review:
  // the account exists but NO session was issued — the screen replaces the
  // form with the honest under-review state and never enters MainTabs.
  // denied: the risk engine refused the account — the error line gains the
  // support path the payload names.
  const [underReview, setUnderReview] = useState(false);
  const [deniedOutcome, setDeniedOutcome] = useState(false);
  const reducedMotionEnabled = useReducedMotion();

  // Offered only when this platform's resolved client id is a real
  // Google-issued one — a build with placeholder or forgotten ids renders
  // no Google button rather than one that fails obscurely (see
  // lib/googleOAuthConfig.ts for the full rule).
  const hasGoogleOAuth = hasGoogleOAuthConfig();

  const [googleRequest, googleResponse, promptGoogleAuth] = Google.useIdTokenAuthRequest(
    googleIdTokenAuthRequestConfig());

  // Handle Google OAuth response — creates account or signs in if it exists.
  React.useEffect(() => {
    if (!googleResponse) return;
    if (googleResponse.type !== 'success') {
      setSocialLoading(null);
      return;
    }
    const idToken = googleResponse.authentication?.idToken
      ?? (typeof googleResponse.params?.id_token === 'string' ? googleResponse.params.id_token : null);
    if (!idToken) {
      setSocialLoading(null);
      setAuthError(t('signUp.social.googleNoToken'));
      return;
    }
    void (async () => {
      try {
        const result = await loginWithGoogleIdToken(idToken);
        login(result.storeUser);
        setTwoFactorEnabled(result.user.twoFactorEnabled);
        track('user_signed_up', { method: 'google' });
        trackFunnelStep('signup', 'signup_completed', { method: 'google' });
        navigation.replace('MainTabs');
      } catch (error) {
        setAuthError(t('signUp.social.providerFailed', { provider: 'Google', message: (error as Error).message }));
      } finally {
        setSocialLoading(null);
      }
    })();
  }, [googleResponse, login, navigation, setTwoFactorEnabled, t]);

  const handleGoogleSignUp = async () => {
    if (socialLoading) return;
    if (!googleRequest) {
      setAuthError(t('signUp.social.googleUnavailable'));
      return;
    }
    setSocialLoading('google');
    try {
      const response = await promptGoogleAuth();
      if (response.type !== 'success') setSocialLoading(null);
    } catch (error) {
      setSocialLoading(null);
      setAuthError(t('signUp.social.providerFailed', { provider: 'Google', message: (error as Error).message }));
    }
  };

  const handleAppleSignUp = async () => {
    if (socialLoading) return;
    const available = await AppleAuthentication.isAvailableAsync();
    if (!available) {
      setAuthError(t('signUp.social.appleIosOnly'));
      return;
    }
    setSocialLoading('apple');
    try {
      // Per-attempt nonce — same contract as the landing screen's Apple
      // path (see lib/authNonce.ts): generated fresh per attempt, passed to
      // signInAsync, and sent alongside the identity token so the backend
      // can bind the token to this attempt (assertAppleNonceClaim).
      const nonce = generateAuthNonce();
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
        nonce });
      if (!credential.identityToken) throw new Error(t('signUp.social.missingToken'));
      // credential.fullName arrives on FIRST Apple authorization only —
      // the SDK's formatFullName composes it (locale-aware) into the
      // display name the backend seeds the profile with. Absent stays
      // honestly absent; the identity-completion moment covers the gap.
      const appleFullName = credential.fullName
        ? AppleAuthentication.formatFullName(credential.fullName)
        : null;
      const result = await loginWithAppleIdentityToken(
        credential.identityToken,
        nonce,
        appleFullName && appleFullName.trim().length > 0 ? appleFullName : null
      );
      login(result.storeUser);
      setTwoFactorEnabled(result.user.twoFactorEnabled);
      track('user_signed_up', { method: 'apple' });
      trackFunnelStep('signup', 'signup_completed', { method: 'apple' });
      navigation.replace('MainTabs');
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== 'ERR_REQUEST_CANCELED') {
        setAuthError(t('signUp.social.providerFailed', { provider: 'Apple', message: (error as Error).message }));
      }
    } finally {
      setSocialLoading(null);
    }
  };

  const canSubmit = username.trim().length > 0 && email.trim().length > 0 && password.length > 0 && termsAccepted && !isSubmitting;

  // Password requirements — live-checklist rendering of Depop's stated
  // rule ("at least 8 characters and include both a symbol and a number",
  // signup_password_card_body). Each row ticks as the requirement is met,
  // so the rule is legible before the first submit attempt, not after.
  const passwordRequirements = useMemo(() => [
    { key: 'length', label: t('signUp.passwordReqLength'), met: password.length >= 8 },
    { key: 'number', label: t('signUp.passwordReqNumber'), met: /\d/.test(password) },
    { key: 'symbol', label: t('signUp.passwordReqSymbol'), met: /[^A-Za-z0-9]/.test(password) },
  ], [password, t]);

  // Password strength — computed from length, character variety, and common
  // pattern checks. Provides real-time behavioral feedback so the user knows
  // their password meets requirements before submitting.
  const passwordStrength = useMemo(() => {
    const len = password.length;
    if (len === 0) return { level: 0, label: '', color: colors.textMuted };
    const hasUpper = /[A-Z]/.test(password);
    const hasLower = /[a-z]/.test(password);
    const hasNumber = /\d/.test(password);
    const hasSpecial = /[^A-Za-z0-9]/.test(password);
    const variety = [hasUpper, hasLower, hasNumber, hasSpecial].filter(Boolean).length;
    let score = 0;
    if (len >= 8) score++;
    if (len >= 12) score++;
    if (variety >= 3) score++;
    if (variety >= 4 && len >= 10) score++;
    if (score <= 1) return { level: 1, label: t('signUp.strength.weak'), color: colors.dangerText };
    if (score === 2) return { level: 2, label: t('signUp.strength.fair'), color: colors.warningText };
    // Strength labels follow the theme's *Text ladder (dangerText/warningText/
    // successText): bronze sits in colors.ts's deprecated premium set and
    // measured 3.97:1 as small text on dark surfaces — below WCAG AA 4.5.
    if (score === 3) return { level: 3, label: t('signUp.strength.good'), color: colors.successText };
    return { level: 4, label: t('signUp.strength.strong'), color: colors.successText };
  }, [password, colors, t]);

  const errorPulse = useSharedValue(1);

  const triggerErrorFeedback = () => {
    if (reducedMotionEnabled) {
      errorPulse.value = 1;
      return;
    }
    errorPulse.value = withSequence(
      withTiming(0.95, { duration: Motion.duration.fast }),
      withTiming(1, { duration: Motion.duration.normal })
    );
  };

  const errorPulseStyle = useAnimatedStyle(() => ({
    opacity: errorPulse.value
  }));

  const statusEnterAnimation = reducedMotionEnabled
    ? undefined
    : FadeInUp.springify().damping(20);
  const statusExitAnimation = reducedMotionEnabled ? undefined : FadeOutUp;
  const layoutAnimation = reducedMotionEnabled ? undefined : Layout.springify();
  const stepEnter = reducedMotionEnabled ? undefined : FadeInRight.springify().damping(22);
  const stepExit = reducedMotionEnabled ? undefined : FadeOutLeft.duration(Motion.duration.normal);


  // Step 0 → 1: validate email before advancing
  const handleContinueFromEmail = useCallback(() => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setErrorMsg(t('signUp.validation.emailRequiredMsg'));
      setEmailError(t('signUp.validation.emailRequired'));
      triggerErrorFeedback();
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
      setErrorMsg(t('signUp.validation.emailInvalid'));
      setEmailError(t('signUp.validation.emailInvalid'));
      triggerErrorFeedback();
      return;
    }
    setErrorMsg('');
    setEmailError('');
    haptic.light();
    setStep(1);
  }, [email, haptic, t]);

  // Step 1 → 2: validate password before advancing
  const handleContinueFromPassword = useCallback(() => {
    if (!password) {
      setErrorMsg(t('signUp.validation.passwordRequiredMsg'));
      setPasswordError(t('signUp.validation.passwordRequired'));
      triggerErrorFeedback();
      return;
    }
    if (password.length < 8) {
      setErrorMsg(t('signUp.validation.passwordTooShort'));
      setPasswordError(t('signUp.validation.passwordTooShort'));
      triggerErrorFeedback();
      return;
    }
    setErrorMsg('');
    setPasswordError('');
    haptic.light();
    setStep(2);
  }, [password, haptic, t]);

  const handleBack = useCallback(() => {
    haptic.light();
    // The under-review state replaced the form — stepping "back" would be
    // a control with no visible effect. Leaving the screen is the honest
    // exit (the user can sign up with a different email from the door).
    if (underReview) {
      navigation.goBack();
      return;
    }
    if (step > 0) {
      setStep((s) => (s - 1) as SignUpStep);
      setErrorMsg('');
      setEmailError('');
      setPasswordError('');
      setUsernameError('');
      setShowLoginRecovery(false);
    } else {
      navigation.goBack();
    }
  }, [step, underReview, haptic, navigation]);

  const handleSignUp = async () => {
    if (isSubmitting) return;

    const normalizedUsername = username.trim();
    const normalizedEmail = email.trim().toLowerCase();

    if (!normalizedUsername) {
      setErrorMsg(t('signUp.validation.usernameRequiredMsg'));
      setUsernameError(t('signUp.validation.usernameRequired'));
      triggerErrorFeedback();
      return;
    }
    if (normalizedUsername.length < 3) {
      setErrorMsg(t('signUp.validation.usernameTooShort'));
      setUsernameError(t('signUp.validation.usernameTooShort'));
      triggerErrorFeedback();
      return;
    }
    if (!termsAccepted) {
      setErrorMsg(t('signUp.validation.termsRequired'));
      triggerErrorFeedback();
      return;
    }

    setErrorMsg('');
    setUsernameError('');
    setShowLoginRecovery(false);
    setIsSubmitting(true);
    trackFunnelStep('signup', 'signup_started', { method: 'email' });

    try {
      const normalizedReferralCode = referralCode.trim().toUpperCase();
      const result = await signupWithPassword({
        username: normalizedUsername,
        email: normalizedEmail,
        password,
        // The form's checkbox IS the acceptance — sent explicitly so the
        // backend records an explicit assertion (an already-shipped client
        // that never sent it is recorded as client-gated; see
        // recordAccountCreationAgreement). The checkbox gates submission,
        // so this is always true here.
        acceptedTerms: true,
        ...(normalizedReferralCode ? { referralCode: normalizedReferralCode } : {}) });

      if (result.outcome === 'account_under_review') {
        // The account exists but NO session was issued — never enter the
        // app, never fabricate a logged-in state. Show the honest
        // under-review state with the support path.
        setUnderReview(true);
        track('user_signed_up', { method: 'email', outcome: 'account_under_review' });
        return;
      }

      if (result.outcome === 'verify_email') {
        // The risk engine asked for email verification before full
        // access. The session is real (persisted by the service), but the
        // store is deliberately NOT logged in here: logging in flips
        // isAuthenticated, which remounts the root navigator at MainTabs
        // and would swallow this navigation. VerifyEmailScreen completes
        // the entry (login + MainTabs) once verification is confirmed.
        track('user_signed_up', { method: 'email', outcome: 'verify_email' });
        trackFunnelStep('signup', 'signup_completed', { method: 'email' });
        // Tokenless by design — the step-up outcome issues no verification
        // token; VerifyEmailScreen's send-prompt state is this path. The
        // explicit empty params match the repo's grammar for optional-param
        // routes (EditProfile, BotBuilder) now that navigation is typed.
        navigation.replace('VerifyEmail', {});
        return;
      }

      login(result.storeUser);
      setTwoFactorEnabled(result.user.twoFactorEnabled);
      track('user_signed_up', { method: 'email', outcome: result.outcome });
      trackFunnelStep('signup', 'signup_completed', { method: 'email' });
      navigation.replace('MainTabs');
    } catch (error) {
      const signupError = error as SignupFailureError;
      const message = signupError.message || t('signUp.errors.createFailed');
      // The backend returns 409 "An account with this email already
      // exists" for a taken email — offer Depop's recovery path ("please
      // use another or Log in") instead of a dead-end error.
      setShowLoginRecovery(/already exists|already in use|is taken/i.test(message));
      // deny → the risk engine refused the account: the error line gains
      // the support path the payload names. Branch on the typed
      // nextAction (or the 403 it rides on), never on message text.
      setDeniedOutcome(signupError.nextAction?.type === 'denied' || signupError.status === 403);
      if (signupError.status === 429 || signupError.code === AUTH_ERROR_CODE_RATE_LIMITED) {
        setErrorMsg(t('errors.rateLimited'));
      } else if (signupError.code === 'PASSWORD_TOO_COMMON') {
        // The backend's common-password screen (signup / change / reset).
        // Branch on the typed code, never on message text — the copy names
        // the actual problem instead of relaying a server sentence. The
        // rejection routes back to the password step: the fix lives in that
        // field, and an error about a password nobody can see is not an
        // honest error placement.
        setStep(1);
        setPasswordError(t('signUp.validation.passwordTooCommon'));
        setErrorMsg(t('signUp.validation.passwordTooCommon'));
      } else {
        setErrorMsg(message);
      }
      triggerErrorFeedback();
    } finally {
      setIsSubmitting(false);
    }
  };

  const stepTitle = step === 0 ? t('signUp.steps.email.title') : step === 1 ? t('signUp.steps.password.title') : t('signUp.steps.handle.title');
  const stepSubtitle = step === 0
    ? t('signUp.steps.email.subtitle')
    : step === 1
    ? t('signUp.steps.password.subtitle')
    : t('signUp.steps.handle.subtitle');

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />

      <View style={styles.header}>
        <AnimatedPressable
          style={styles.backBtn}
          onPress={handleBack}
          accessibilityRole="button"
          accessibilityLabel={t('signUp.a11y.goBack')}
          accessibilityHint={step > 0 ? t('signUp.a11y.backStep') : t('signUp.a11y.backScreen')}
        >
          <AppIcon concept="back" variant="filled" size="standard" color="textPrimary" decorative />
        </AnimatedPressable>
      </View>

      {/* Under review — the risk engine held the account (manual_review).
          No session was issued, so there is nothing to enter: the form is
          replaced by the honest outcome state with the support path the
          payload names. The progress bar and the form never render for a
          user who cannot proceed. */}
      {underReview ? (
        <View style={styles.outcomeContainer}>
          <AppIcon concept="shield" size={IconSize.display} color="textMuted" accessible={false} />
          <Text style={styles.outcomeTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.utility} accessibilityRole="header">
            {t('signUp.underReview.title')}
          </Text>
          <Text style={styles.outcomeBody} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('signUp.underReview.body')}
          </Text>
          <AppButton
            title={t('signUp.contactSupport')}
            onPress={() => void Linking.openURL(SUPPORT_URL)}
            variant="primary"
            size="lg"
            style={styles.outcomeAction}
            accessibilityLabel={t('signUp.contactSupportA11y')}
          />
        </View>
      ) : (
        <>
      {/* Progress — segmented, honest (StepProgressIndicator, REA 2026-12-15:
          neither TikTok's NUJ nor Instagram's data-driven signup paints a bar
          that claims completion the flow hasn't earned). The old fill bar hit
          100% on the final step before the account existed. */}
      <StepProgressIndicator
        step={step}
        total={3}
        label={t('signUp.progress.step', { current: step + 1, total: 3 })}
        colors={colors}
      />

      <KeyboardAwareScrollView
        style={styles.content}
        contentContainerStyle={styles.contentContainer}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        <View>
          <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE.utility} accessibilityRole="header">{stepTitle}</Text>
          <Text style={styles.subtitle} maxFontSizeMultiplier={1.4}>{stepSubtitle}</Text>

          {/* Social signup — only on step 0, above the email field.
              Per 2026 research, social auth goes first to reduce friction.
              Provider grammar matches AuthLandingScreen (one system, not
              many): Apple takes the solid inverted slot per Apple HIG,
              Google keeps the stroked capsule. The separator between the
              social and email tiers is the family's bare centred "or" —
              AuthLanding's Depop-welcome evidence ("hierarchy through
              absence, not ornament"), replacing the ruled uppercase eyebrow
              this screen used to draw. */}
          {step === 0 && (
            <View style={styles.socialGroup}>
              <AnimatedPressable
                style={[styles.socialFullBtn, styles.socialAppleBtn, (!!socialLoading) && styles.socialBtnDisabled]}
                activeOpacity={0.85}
                onPress={handleAppleSignUp}
                disabled={!!socialLoading}
                accessibilityRole="button"
                accessibilityLabel={t('signUp.social.apple')}
                accessibilityHint={t('signUp.social.appleHint')}
              >
                {socialLoading === 'apple' ? (
                  <ActivityIndicator color={colors.background} size="small" />
                ) : (
                  <>
                    <AppIcon name="logo-apple" size="md" color="background" decorative />
                    <Text style={styles.socialAppleText} maxFontSizeMultiplier={1.2}>{t('signUp.social.apple')}</Text>
                  </>
                )}
              </AnimatedPressable>

              {hasGoogleOAuth ? (
                <AnimatedPressable
                  style={[styles.socialFullBtn, (!!socialLoading) && styles.socialBtnDisabled]}
                  activeOpacity={0.85}
                  onPress={handleGoogleSignUp}
                  disabled={!!socialLoading}
                  accessibilityRole="button"
                  accessibilityLabel={t('signUp.social.google')}
                  accessibilityHint={t('signUp.social.googleHint')}
                >
                  {socialLoading === 'google' ? (
                    <ActivityIndicator color={colors.textPrimary} size="small" />
                  ) : (
                    <>
                      <AppIcon name="logo-google" size="compact" color="textPrimary" decorative />
                      <Text style={styles.socialFullText} maxFontSizeMultiplier={1.2}>{t('signUp.social.google')}</Text>
                    </>
                  )}
                </AnimatedPressable>
              ) : null}

              <View style={styles.socialDivider}>
                <Text style={styles.socialDividerText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('signUp.social.orEmail')}</Text>
              </View>
            </View>
          )}

          {/* Inline auth error banner for social signup failures */}
          {authError ? (
            <View style={styles.errorBanner} accessibilityRole="alert" accessibilityLiveRegion="assertive">
              <AppIcon concept="error" size="sm" color="dangerText" decorative />
              <Text style={styles.errorBannerText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{authError}</Text>
              <Pressable
                onPress={() => setAuthError(null)}
                hitSlop={Control.hit / 2}
                accessibilityRole="button"
                accessibilityLabel={t('signUp.a11y.dismissError')}
              >
                <AppIcon concept="close" size="sm" color="textMuted" decorative />
              </Pressable>
            </View>
          ) : null}

          {/* Step content — keyed by step so Reanimated replays the
              transition on every step change. */}
          <Reanimated.View
            key={`step-${step}`}
            entering={stepEnter}
            exiting={stepExit}
          >
            {step === 0 && (
              <AppInput
                label={t('signUp.fields.email')}
                placeholder={t('signUp.fields.emailPlaceholder')}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="next"
                value={email}
                errorText={emailError || undefined}
                onChangeText={(value) => {
                  setEmail(value);
                  if (errorMsg) setErrorMsg('');
                  if (emailError) setEmailError('');
                  if (authError) setAuthError(null);
                  if (showLoginRecovery) setShowLoginRecovery(false);
                }}
                onSubmitEditing={() => {
                  Keyboard.dismiss();
                  handleContinueFromEmail();
                }}
                containerStyle={styles.inputGroup}
              />
            )}

            {step === 1 && (
              <View>
                <AppInput
                  label={t('signUp.fields.password')}
                  placeholder={t('signUp.fields.passwordPlaceholder')}
                  secureTextEntry={!showPassword}
                  rightAction={
                    <Pressable
                      onPress={() => setShowPassword((v) => !v)}
                      hitSlop={Control.hit / 4}
                      accessibilityRole="button"
                      accessibilityLabel={showPassword ? t('signUp.hidePassword') : t('signUp.showPassword')}
                    >
                      <AppIcon
                        name={showPassword ? 'eyeOff' : 'eye'}
                        size="md"
                        color="textMuted"
                        decorative
                      />
                    </Pressable>
                  }
                  returnKeyType="done"
                  value={password}
                  errorText={passwordError || undefined}
                  onChangeText={(value) => {
                    setPassword(value);
                    if (errorMsg) setErrorMsg('');
                    if (passwordError) setPasswordError('');
                    if (showLoginRecovery) setShowLoginRecovery(false);
                  }}
                  onSubmitEditing={() => {
                    Keyboard.dismiss();
                    handleContinueFromPassword();
                  }}
                  containerStyle={styles.inputGroup}
                />
                {/* Requirement checklist — Depop's rule stated as live
                    rows ("at least 8 characters and include both a symbol
                    and a number"), each ticking as it is satisfied. */}
                <View style={styles.passwordReqList} accessibilityLiveRegion="polite">
                  {passwordRequirements.map((req) => (
                    <View key={req.key} style={styles.passwordReqRow}>
                      <AppIcon
                        name={req.met ? 'checkmark-circle' : 'ellipse-outline'}
                        size="xs"
                        color={req.met ? 'brand' : 'textMuted'}
                        decorative
                      />
                      <Text
                        style={[styles.passwordReqText, req.met && { color: colors.textPrimary }]}
                        maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
                      >
                        {req.label}
                      </Text>
                    </View>
                  ))}
                </View>
                {/* Password strength indicator — behavioral-level feedback.
                    Shows the user how strong their password is as they type. */}
                {password.length > 0 && (
                  <View
                    style={styles.passwordStrength}
                    accessibilityRole="text"
                    accessibilityLabel={t('signUp.a11y.passwordStrength', { label: passwordStrength.label })}
                  >
                    <View style={styles.strengthBars}>
                      {[0, 1, 2, 3].map((i) => (
                        <View
                          key={i}
                          style={[
                            styles.strengthBar,
                            {
                              backgroundColor:
                                i < passwordStrength.level
                                  ? passwordStrength.color
                                  : colors.surfaceAlt },
                          ]}
                        />
                      ))}
                    </View>
                    <Text style={[styles.strengthLabel, { color: passwordStrength.color }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                      {passwordStrength.label}
                    </Text>
                  </View>
                )}
              </View>
            )}

            {step === 2 && (
              <View>
                <AppInput
                  label={t('signUp.fields.username')}
                  placeholder={t('signUp.fields.usernamePlaceholder')}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="done"
                  value={username}
                  errorText={usernameError || undefined}
                  onChangeText={(value) => {
                    setUsername(value);
                    if (errorMsg) setErrorMsg('');
                    if (usernameError) setUsernameError('');
                    if (showLoginRecovery) setShowLoginRecovery(false);
                  }}
                  onSubmitEditing={() => {
                    Keyboard.dismiss();
                    if (canSubmit) void handleSignUp();
                  }}
                  containerStyle={styles.inputGroup}
                />

                {/* Optional referral code — attributes this signup to the
                    friend who invited them. Skippable; an empty field is a
                    normal signup. */}
                <AppInput
                  label={t('signUp.fields.referral')}
                  placeholder="TV-XXXXXX"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  returnKeyType="done"
                  value={referralCode}
                  onChangeText={setReferralCode}
                  onSubmitEditing={() => {
                    Keyboard.dismiss();
                    if (canSubmit) void handleSignUp();
                  }}
                  containerStyle={styles.inputGroup}
                />

                {/* Terms acceptance — the CHECKBOX row accepts the agreement; the
                    two legal links are separate targets below it.
                    Device finding: the links used to be nested Text `onPress`
                    handlers inside the checkbox Pressable, so tapping "Terms of
                    Service" opened the browser and never toggled the checkbox that
                    the whole row claims to be. A control cannot both be a checkbox
                    and contain its own links: the row is now one toggle target with
                    plain copy, and the links are their own focusable row. */}
                <Pressable
                  style={styles.termsRow}
                  onPress={() => {
                    haptic.light();
                    setTermsAccepted((v) => !v);
                  }}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: termsAccepted }}
                  accessibilityLabel={t('signUp.terms.acceptA11y')}
                >
                  <View style={[styles.checkbox, termsAccepted && styles.checkboxActive]}>
                    {termsAccepted && (
                      <AppIcon concept="check" size="sm" color="textInverse" decorative />
                    )}
                  </View>
                  <Text style={styles.termsText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                    {t('signUp.terms.agree')}
                  </Text>
                </Pressable>
                <View style={styles.termsLinksRow}>
                  <Pressable
                    style={styles.termsLinkTarget}
                    onPress={() => void Linking.openURL('https://thryftverse.com/terms')}
                    accessibilityRole="link"
                    accessibilityLabel={t('signUp.terms.openTermsA11y')}
                  >
                    <Text
                      style={styles.termsLink}
                      maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
                      suppressHighlighting
                    >
                      {t('signUp.terms.termsLink')}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={styles.termsLinkTarget}
                    onPress={() => void Linking.openURL('https://thryftverse.com/privacy')}
                    accessibilityRole="link"
                    accessibilityLabel={t('signUp.terms.openPrivacyA11y')}
                  >
                    <Text
                      style={styles.termsLink}
                      maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
                      suppressHighlighting
                    >
                      {t('signUp.terms.privacyLink')}
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}
          </Reanimated.View>
        </View>

        <View style={styles.footer}>
          {!!errorMsg && (
            <Reanimated.Text
              entering={statusEnterAnimation}
              exiting={statusExitAnimation}
              layout={layoutAnimation}
              style={styles.errorText}
              accessibilityLiveRegion="assertive"
              maxFontSizeMultiplier={1.4}
            >
              {errorMsg}
              {showLoginRecovery ? (
                <Text
                  style={styles.errorLoginLink}
                  onPress={() => navigation.navigate('Login')}
                  accessibilityRole="link"
                  accessibilityLabel={t('signUp.loginLink')}
                  accessibilityHint={t('signUp.loginLinkHint')}
                >
                  {' '}{t('signUp.loginLink')}
                </Text>
              ) : null}
              {deniedOutcome ? (
                <Text
                  style={styles.errorLoginLink}
                  onPress={() => void Linking.openURL(SUPPORT_URL)}
                  accessibilityRole="link"
                  accessibilityLabel={t('signUp.contactSupportA11y')}
                >
                  {' '}{t('signUp.contactSupport')}
                </Text>
              ) : null}
            </Reanimated.Text>
          )}

          <Reanimated.View style={errorPulseStyle} layout={layoutAnimation}>
            {step < 2 ? (
              <AppButton
                title={t('signUp.actions.continue')}
                variant="primary"
                size="lg"
                onPress={step === 0 ? handleContinueFromEmail : handleContinueFromPassword}
                trailingIcon={<AppIcon concept="forward" variant="filled" size="md" color="textInverse" decorative />}
                style={styles.primaryBtn}
                hapticFeedback="medium"
                accessibilityLabel={t('signUp.a11y.continueStep')}
              />
            ) : (
              <AppButton
                title={isSubmitting ? t('signUp.actions.creating') : t('signUp.actions.createAccount')}
                variant="primary"
                size="lg"
                onPress={handleSignUp}
                disabled={!canSubmit}
                loading={isSubmitting}
                style={styles.primaryBtn}
                hapticFeedback="medium"
                accessibilityLabel={t('signUp.actions.createAccountA11y')}
              />
            )}
          </Reanimated.View>
        </View>
      </KeyboardAwareScrollView>
        </>
      )}
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: { paddingHorizontal: Space.md, paddingTop: Space.sm, paddingBottom: Space.xs },
  backBtn: { width: Control.hit, height: Control.hit, borderRadius: Radius.xxl, alignItems: 'center', justifyContent: 'center' },

  content: { flex: 1 },
  contentContainer: {
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingHorizontal: Space.lg,
    paddingTop: Space.sm,
    paddingBottom: Space.lg },
  title: { fontSize: TypographyV2.display.size, fontFamily: TypographyV2.display.fontFamily, color: colors.textPrimary, lineHeight: TypographyV2.display.lineHeight, letterSpacing: TypographyV2.display.letterSpacing, marginBottom: Space.sm },
  subtitle: { fontSize: TypographyV2.body.size, lineHeight: TypographyV2.body.lineHeight + 2, color: colors.textSecondary, fontFamily: TypographyV2.body.fontFamily, marginBottom: Space.lg },

  socialGroup: {
    marginBottom: Space.lg,
    gap: Space.smPlus },
  socialFullBtn: {
    flexDirection: 'row',
    minHeight: DockConstants.primaryButtonHeight,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.smPlus,
    backgroundColor: colors.surface,
    borderWidth: Stroke.standard,
    borderColor: colors.border },
  socialFullText: {
    color: colors.textPrimary,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
 },
  socialBtnDisabled: { opacity: 0.7 },
  // Apple's solid slot — theme-inverted fill, the same grammar
  // AuthLandingScreen draws (Apple HIG: at least as prominent as the other
  // providers). Geometry is the shared capsule; only the fill inverts.
  socialAppleBtn: {
    backgroundColor: colors.textPrimary,
    borderColor: colors.textPrimary },
  socialAppleText: {
    color: colors.background,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  // Bare centred separator — no rules either side (Depop welcome evidence,
  // as registered in authLandingStyles.orSeparator). One separator grammar
  // across the auth family.
  socialDivider: {
    alignItems: 'center',
    marginTop: Space.xsSm },
  socialDividerText: {
    color: colors.textMuted,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },

  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xsSm,
    marginBottom: Space.md,
    borderRadius: Radius.lg,
    backgroundColor: colors.dangerSubtle,
    borderWidth: Stroke.standard,
    borderColor: colors.dangerBorder },
  errorBannerText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.dangerText,
    lineHeight: TypographyV2.meta.lineHeight },

  inputGroup: { marginBottom: Space.md },

  passwordReqList: {
    gap: Space.xs,
    marginTop: -Space.xs,
    marginBottom: Space.sm },
  passwordReqRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm },
  passwordReqText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    lineHeight: TypographyV2.meta.lineHeight },
  passwordStrength: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginTop: -Space.xs,
    marginBottom: Space.md },
  strengthBars: {
    flexDirection: 'row',
    gap: Space.xs,
    flex: 1 },
  strengthBar: {
    flex: 1,
    height: 3,
    borderRadius: Radius.full },
  strengthLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
 },

  termsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.smPlus,
    marginTop: Space.sm },
  checkbox: {
    width: Control.chrome,
    height: Control.chrome,
    borderRadius: Radius.sm,
    borderWidth: Stroke.standard,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Space.xxs },
  checkboxActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand },
  termsText: {
    flex: 1,
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    color: colors.textSecondary,
    lineHeight: TypographyV2.metaCopy.lineHeight },
  // The legal links are their own targets, indented under the checkbox copy so
  // the section still reads as one block. Each target clears the 44pt inline floor
  // via its declared box rather than hitSlop.
  termsLinksRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.sm,
    marginTop: Space.xs,
    marginLeft: Control.chrome + Space.smPlus },
  termsLinkTarget: {
    minHeight: Control.hit,
    justifyContent: 'center' },
  termsLink: { fontFamily: Typography.family.semibold, color: colors.textPrimary, textDecorationLine: 'underline' },

  footer: { paddingBottom: Space.sm, position: 'relative' },

  // Under-review outcome state — the screen's honest dead-end: one icon,
  // one sentence, one way out. No progress bar, no form, no fabricated
  // entry into the app.
  outcomeContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.lg,
    paddingBottom: Space.lg,
  },
  outcomeTitle: {
    fontSize: TypographyV2.screenTitle.size,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    color: colors.textPrimary,
    lineHeight: TypographyV2.screenTitle.lineHeight,
    letterSpacing: TypographyV2.screenTitle.letterSpacing,
    marginTop: Space.lg,
    marginBottom: Space.md,
    textAlign: 'center',
  },
  outcomeBody: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    maxWidth: 300,
  },
  outcomeAction: {
    marginTop: Space.lg,
    alignSelf: 'stretch',
  },
  errorText: { color: colors.dangerText, fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily, textAlign: 'center', marginBottom: Space.smMd },
  // Recovery link inside the error line — weight + underline affordance in
  // the same danger hue, matching Depop's bold-not-coloured link grammar.
  errorLoginLink: { fontFamily: Typography.family.semibold, textDecorationLine: 'underline' },
  // The dominant full-width CTA grammar: DockConstants.primaryButtonHeight on
  // Radius.full (Design.md:213). This screen drew 56 where the rest of the auth
  // family draws 52 — one height per role, owned by the token.
  primaryBtn: { backgroundColor: colors.brand, minHeight: DockConstants.primaryButtonHeight, borderRadius: Radius.full, alignItems: 'center', justifyContent: 'center' },
  primaryBtnDisabled: { opacity: 0.45 },
  primaryText: { color: colors.textInverse, fontSize: TypographyV2.body.size + 2, fontFamily: TypographyV2.body.fontFamily } });
}
