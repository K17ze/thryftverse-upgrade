import React, { useState, useMemo, useCallback } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import type { NativeStackScreenProps, RootStackParamList } from '../navigation/types';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { AppIcon } from '../components/common/AppIcon';
import { AppButton } from '../components/ui/AppButton';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useConnectivity } from '../hooks/useConnectivity';
import { ChromeGeometry, Space } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { IconSize } from '../theme/iconTokens';
import { useStore } from '../store/useStore';
import {
  confirmEmailVerification,
  fetchAuthMeUser,
} from '../services/authApi';
import { useEmailVerification, refreshEmailVerifiedFlag } from '../hooks/verification';
import { getAuthSession } from '../lib/apiClient';
import { useAppTranslation } from '../i18n/useAppTranslation';

/**
 * Email-verification landing — one surface, two arrivals:
 *
 * 1. The step_up signup outcome (session issued, no token): the user is
 *    routed here instead of MainTabs and sends themselves the link.
 * 2. The verification email's deep link (thryftverse://auth/verify-
 *    email?token=…): the token is consumed on arrival and the surface
 *    reports the verified outcome.
 *
 * The session is real in both arrivals — this screen never fabricates a
 * logged-in state; the entry into the app happens only through the
 * explicit Continue action once verification is confirmed.
 */

type Props = NativeStackScreenProps<RootStackParamList, 'VerifyEmail'>;

type ConfirmState = 'idle' | 'verifying' | 'success' | 'invalid';

export default function VerifyEmailScreen({ navigation, route }: Props) {
  const { colors } = useAppTheme();
  const { isOffline } = useConnectivity();
  const { t } = useAppTranslation('auth');
  const token = route.params?.token;
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [hasSession, setHasSession] = useState<boolean | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState>('idle');
  const [isContinuing, setIsContinuing] = useState(false);
  const emailVerification = useEmailVerification();
  const currentUser = useStore((state) => state.currentUser);

  // Session presence decides the tokenless renders: send prompt (a real
  // session exists — the step_up landing) vs the sign-in prompt.
  React.useEffect(() => {
    let cancelled = false;
    getAuthSession()
      .then((session) => {
        if (!cancelled) setHasSession(Boolean(session?.refreshToken));
      })
      .catch(() => {
        if (!cancelled) setHasSession(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Deep-link token: consume it once, on arrival. The ref guard (not a
  // state-driven dependency) is what makes "once" true: depending on
  // confirmState would cancel the in-flight confirm when it flips to
  // 'verifying' and block the re-run, hanging the surface on the spinner.
  const verifyStartedFor = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!token || verifyStartedFor.current === token) return;
    verifyStartedFor.current = token;
    void (async () => {
      setConfirmState('verifying');
      try {
        await confirmEmailVerification(token);
        setConfirmState('success');
        // Flip the verification row's source of truth for a signed-in
        // visitor; best-effort — the success state stands on the confirm.
        await refreshEmailVerifiedFlag();
      } catch {
        setConfirmState('invalid');
      }
    })();
  }, [token]);

  const handleBack = useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.replace('AuthLanding');
    }
  }, [navigation]);

  const goToSignIn = useCallback(() => {
    navigation.replace('AuthLanding');
  }, [navigation]);

  const handleContinue = useCallback(async () => {
    const store = useStore.getState();
    if (store.currentUser) {
      // Already signed in — this visit came from the verification surface
      // or a deep link; leaving is the honest exit.
      if (navigation.canGoBack()) {
        navigation.goBack();
      } else {
        navigation.navigate('Verification');
      }
      return;
    }

    // step_up landing: a real session exists — complete the entry now
    // that verification is confirmed.
    setIsContinuing(true);
    try {
      const me = await fetchAuthMeUser();
      store.login({ id: me.id, username: me.username, avatar: null });
      store.setTwoFactorEnabled(me.twoFactorEnabled);
      navigation.replace('MainTabs');
    } catch {
      // The session may have lapsed — the sign-in door is the honest exit.
      goToSignIn();
    } finally {
      setIsContinuing(false);
    }
  }, [navigation, goToSignIn]);

  // ── Verified ──
  // Reached by consuming a deep-link token OR by a send the backend
  // answers "already verified" — both are the verified outcome.
  if (confirmState === 'success' || emailVerification.alreadyVerified) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={<FlagshipHeader title="" onBack={handleBack} showBackButton />}
      >
        <View style={styles.stateContainer}>
          <AppIcon name="protection" variant="filled" size={IconSize.display} color="successText" accessible={false} />
          <Text style={styles.stateTitle}>{t('verifyEmail.verifiedTitle')}</Text>
          <Text style={styles.stateBody} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('verifyEmail.verifiedBody')}
          </Text>
          <AppButton
            title={currentUser ? t('verifyEmail.doneAction') : t('verifyEmail.continueAction')}
            onPress={() => void handleContinue()}
            loading={isContinuing}
            variant="primary"
            size="lg"
            style={styles.primaryAction}
          />
        </View>
      </FlagshipScreen>
    );
  }

  // ── Deep link: the token was rejected ──
  if (token && confirmState === 'invalid') {
    const canRequestNew = hasSession === true;
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={<FlagshipHeader title="" onBack={handleBack} showBackButton />}
      >
        <View style={styles.stateContainer}>
          <AppIcon concept="error" size={IconSize.display} color="dangerText" accessible={false} />
          <Text style={styles.stateTitle}>{t('verifyEmail.invalidTitle')}</Text>
          <Text style={styles.stateBody} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('verifyEmail.invalidBody')}
          </Text>
          {canRequestNew ? (
            <AppButton
              title={t('verifyEmail.requestNew')}
              onPress={() => void emailVerification.send()}
              loading={emailVerification.sendState === 'sending'}
              variant="primary"
              size="lg"
              style={styles.primaryAction}
            />
          ) : (
            <AppButton
              title={t('verifyEmail.noSessionAction')}
              onPress={goToSignIn}
              variant="primary"
              size="lg"
              style={styles.primaryAction}
            />
          )}
          {emailVerification.sendState === 'error' && !!emailVerification.sendError && (
            <Text style={styles.errorText} accessibilityLiveRegion="polite">
              {emailVerification.sendError}
            </Text>
          )}
        </View>
      </FlagshipScreen>
    );
  }

  // ── Deep link: consuming the token ──
  // Covers the pre-effect first frame (idle) and the in-flight confirm —
  // a token arrival never flashes the send prompt.
  if (token) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={<FlagshipHeader title="" onBack={handleBack} showBackButton />}
      >
        <View style={styles.stateContainer}>
          <ActivityIndicator color={colors.brand} />
          <Text style={styles.stateBody} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('verifyEmail.verifying')}
          </Text>
        </View>
      </FlagshipScreen>
    );
  }

  // ── No token: session context still loading (a local read — brief) ──
  if (hasSession === null) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={<FlagshipHeader title="" onBack={handleBack} showBackButton />}
      >
        <View style={styles.stateContainer}>
          <ActivityIndicator color={colors.brand} />
        </View>
      </FlagshipScreen>
    );
  }

  // ── No token, no session: verification belongs to an account ──
  if (hasSession === false) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={<FlagshipHeader title="" onBack={handleBack} showBackButton />}
      >
        <View style={styles.stateContainer}>
          <AppIcon concept="mail" size={IconSize.display} color="textMuted" accessible={false} />
          <Text style={styles.stateTitle}>{t('verifyEmail.noSessionTitle')}</Text>
          <Text style={styles.stateBody} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('verifyEmail.noSessionBody')}
          </Text>
          <AppButton
            title={t('verifyEmail.noSessionAction')}
            onPress={goToSignIn}
            variant="primary"
            size="lg"
            style={styles.primaryAction}
          />
        </View>
      </FlagshipScreen>
    );
  }

  // ── No token, session present: the send prompt (step_up landing) ──
  const sendState = emailVerification.sendState;
  const isSent = sendState === 'sent';

  return (
    <FlagshipScreen
      scrollEnabled={false}
      header={<FlagshipHeader title="" onBack={handleBack} showBackButton />}
    >
      <View style={styles.stateContainer}>
        <AppIcon
          concept="mail"
          size={IconSize.display}
          color={isSent ? 'brand' : 'textMuted'}
          accessible={false}
        />
        <Text style={styles.stateTitle}>
          {isSent ? t('verifyEmail.sentTitle') : t('verifyEmail.title')}
        </Text>
        <Text style={styles.stateBody} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {isSent
            ? t('verifyEmail.sentBody')
            : t('verifyEmail.subtitle')}
        </Text>

        {isOffline && (
          <Text style={styles.offlineText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility} accessibilityLiveRegion="polite">
            {t('errors.offline')}
          </Text>
        )}

        {/* Development artifact — the login family's grammar: a link
            handed to the developer (non-production + expose flag), kept
            in English like every other __DEV__ affordance. */}
        {isSent && !!emailVerification.developmentLink && (
          <Text style={styles.developmentText} selectable>
            {`Development verification link: ${emailVerification.developmentLink}`}
          </Text>
        )}

        {sendState === 'error' && !!emailVerification.sendError && (
          <Text style={styles.errorText} accessibilityLiveRegion="polite">
            {emailVerification.sendError}
          </Text>
        )}

        {!isSent ? (
          <AppButton
            title={sendState === 'sending' ? t('verifyEmail.sendActionInProgress') : t('verifyEmail.sendAction')}
            onPress={() => void emailVerification.send()}
            disabled={isOffline || sendState === 'sending'}
            loading={sendState === 'sending'}
            variant="primary"
            size="lg"
            style={styles.primaryAction}
          />
        ) : (
          <AppButton
            title={t('verifyEmail.sendAgain')}
            onPress={() => void emailVerification.send()}
            disabled={isOffline}
            variant="secondary"
            size="md"
            style={styles.secondaryAction}
          />
        )}
      </View>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    stateContainer: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: Space.lg,
      paddingBottom: ChromeGeometry.screenBottomInset,
    },
    stateTitle: {
      fontSize: TypographyV2.screenTitle.size,
      fontFamily: TypographyV2.screenTitle.fontFamily,
      color: colors.textPrimary,
      lineHeight: TypographyV2.screenTitle.lineHeight,
      letterSpacing: TypographyV2.screenTitle.letterSpacing,
      marginTop: Space.lg,
      marginBottom: Space.md,
      textAlign: 'center',
    },
    stateBody: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      maxWidth: 300,
    },
    primaryAction: {
      marginTop: Space.lg,
      alignSelf: 'stretch',
    },
    secondaryAction: {
      marginTop: Space.md,
      alignSelf: 'stretch',
    },
    errorText: {
      marginTop: Space.md,
      color: colors.dangerText,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      textAlign: 'center',
    },
    offlineText: {
      marginTop: Space.sm,
      color: colors.textMuted,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      textAlign: 'center',
    },
    developmentText: {
      marginTop: Space.md,
      color: colors.textMuted,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      textAlign: 'center',
    },
  });
}
