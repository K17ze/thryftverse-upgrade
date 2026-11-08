import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  AppState,
  Linking,
} from 'react-native';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme } from '../theme/ThemeContext';
import { useHaptic } from '../hooks/useHaptic';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useConnectivity } from '../hooks/useConnectivity';
import { useStore } from '../store/useStore';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { track, trackFunnelStep } from '../analytics/track';
import { Space, Radius, FontFamily, LetterSpacing } from '../theme/designTokens';;
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { OfflineBanner } from '../components/OfflineBanner';
import { requestPushPermissionWithContextDetailed, getPushPermissionStatus } from '../lib/pushPermission';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Onboarding completion is owned by the persisted store flag
 * (`hasCompletedOnboarding` in useStore — backed by synchronous MMKV storage,
 * so it is already hydrated when the navigator reads it). This AsyncStorage
 * key is a leftover write from builds that dual-wrote completion; it is read
 * once below to migrate those installs into the store, then removed.
 */
const LEGACY_ONBOARDING_KEY = '@thryftverse_onboarding_complete';

export async function isOnboardingComplete(): Promise<boolean> {
  if (useStore.getState().hasCompletedOnboarding) {
    return true;
  }
  try {
    const legacy = await AsyncStorage.getItem(LEGACY_ONBOARDING_KEY);
    if (legacy !== 'true') {
      return false;
    }
    // Migrate the legacy flag into the store — the single owner — and drop
    // the old key so the two sources cannot diverge again.
    useStore.getState().setHasCompletedOnboarding(true);
    void AsyncStorage.removeItem(LEGACY_ONBOARDING_KEY).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export function markOnboardingComplete(): void {
  useStore.getState().setHasCompletedOnboarding(true);
}

export default function OnboardingScreen() {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('auth');
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { isOffline } = useConnectivity();

  const [isRequestingPermission, setIsRequestingPermission] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  // False when the OS can no longer re-prompt (iOS after the one-shot dialog
  // is denied) — the recovery action becomes "Open Settings" instead of a
  // "Try again" that would loop on a prompt the OS will never re-show.
  const [canAskAgain, setCanAskAgain] = useState(true);

  // Completion is one-shot: "Skip" stays tappable while the permission
  // request is in flight, and the AppState re-check can also resolve — all
  // three paths funnel here, so a second invocation must not double-track
  // the funnel event or push a second navigation.
  const completedRef = useRef(false);
  const finishOnboarding = useCallback(() => {
    if (completedRef.current) {
      return;
    }
    completedRef.current = true;
    markOnboardingComplete();
    track('onboarding_completed');
    trackFunnelStep('signup', 'onboarding_completed');
    navigation.replace('Personalisation', { fromOnboarding: true });
  }, [navigation]);

  const handleContinue = useCallback(async () => {
    haptic.success();
    setIsRequestingPermission(true);
    try {
      const result = await requestPushPermissionWithContextDetailed('settings');
      setIsRequestingPermission(false);
      setCanAskAgain(result.canAskAgain);
      if (result.granted) {
        finishOnboarding();
      } else {
        setPermissionDenied(true);
      }
    } catch {
      setIsRequestingPermission(false);
      setPermissionDenied(true);
    }
  }, [haptic, finishOnboarding]);

  const handleSkip = useCallback(() => {
    haptic.light();
    finishOnboarding();
  }, [haptic, finishOnboarding]);

  const handleContinueWithout = useCallback(() => {
    haptic.light();
    finishOnboarding();
  }, [haptic, finishOnboarding]);

  const handleRetryPermission = useCallback(() => {
    haptic.medium();
    setPermissionDenied(false);
  }, [haptic]);

  const handleOpenSettings = useCallback(() => {
    haptic.light();
    void Linking.openSettings().catch(() => undefined);
  }, [haptic]);

  // Settings recovery — the OS dialog cannot be re-shown once permanently
  // denied, so the grant happens in system Settings. When the user returns
  // with permission granted, onboarding completes automatically.
  useEffect(() => {
    if (!permissionDenied || canAskAgain) {
      return;
    }
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        return;
      }
      void (async () => {
        try {
          const status = await getPushPermissionStatus();
          if (status.status === 'granted') {
            finishOnboarding();
          }
        } catch {
          // A failed foreground re-check must not crash onboarding — the
          // user can still reopen Settings or continue without.
        }
      })();
    });
    return () => subscription.remove();
  }, [permissionDenied, canAskAgain, finishOnboarding]);

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      <Text
        style={[styles.wordmark, { color: colors.textPrimary }]}
        maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
      >
        Thryftverse
      </Text>

      {isOffline && (
        <View style={styles.bannerWrap}>
          <OfflineBanner message={t('onboarding.offlineBanner')} />
        </View>
      )}

      {permissionDenied ? (
        <Reanimated.View
          entering={reducedMotion ? undefined : FadeIn}
          style={styles.content}
        >
          <Text
            style={[styles.headline, { color: colors.textPrimary }]}
            accessibilityRole="header"
            maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
          >
            {t('onboarding.deniedHeadline')}
          </Text>

          <Text
            style={[styles.sub, { color: colors.textSecondary }]}
            maxFontSizeMultiplier={MAX_FONT_SCALE.heading}
          >
            {t('onboarding.deniedSub')}
          </Text>

          <AnimatedPressable
            onPress={handleContinueWithout}
            style={[styles.cta, { backgroundColor: colors.brand }]}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityLabel={t('onboarding.continueWithoutA11y')}
            accessibilityHint={t('onboarding.continueWithoutHint')}
            accessibilityRole="button"
          >
            <Text style={[styles.ctaText, { color: colors.background }]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
              {t('onboarding.continueWithout')}
            </Text>
          </AnimatedPressable>

          {canAskAgain ? (
            <AnimatedPressable
              onPress={handleRetryPermission}
              style={styles.skipLink}
              scaleValue={0.98}
              hapticFeedback="light"
              accessibilityLabel={t('onboarding.tryAgainA11y')}
              accessibilityHint={t('onboarding.tryAgainHint')}
              accessibilityRole="button"
            >
              <Text style={[styles.skipText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
                {t('onboarding.tryAgain')}
              </Text>
            </AnimatedPressable>
          ) : (
            <AnimatedPressable
              onPress={handleOpenSettings}
              style={styles.skipLink}
              scaleValue={0.98}
              hapticFeedback="light"
              accessibilityLabel={t('onboarding.openSettingsA11y')}
              accessibilityHint={t('onboarding.openSettingsHint')}
              accessibilityRole="button"
            >
              <Text style={[styles.skipText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
                {t('onboarding.openSettings')}
              </Text>
            </AnimatedPressable>
          )}
        </Reanimated.View>
      ) : (
        <Reanimated.View
          entering={reducedMotion ? undefined : FadeIn}
          style={styles.content}
        >
          <Text
            style={[styles.headline, { color: colors.textPrimary }]}
            accessibilityRole="header"
            maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
          >
            {t('onboarding.headline')}
          </Text>

          <Text
            style={[styles.sub, { color: colors.textSecondary }]}
            maxFontSizeMultiplier={MAX_FONT_SCALE.heading}
          >
            {t('onboarding.subtitle')}
          </Text>

          <AnimatedPressable
            onPress={handleContinue}
            disabled={isRequestingPermission}
            style={[styles.cta, { backgroundColor: colors.brand }]}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityLabel={t('onboarding.getStartedA11y')}
            accessibilityHint={t('onboarding.getStartedHint')}
            accessibilityRole="button"
          >
            {isRequestingPermission ? (
              <ActivityIndicator size="small" color={colors.background} />
            ) : (
              <Text style={[styles.ctaText, { color: colors.background }]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
                {t('onboarding.getStarted')}
              </Text>
            )}
          </AnimatedPressable>

          <AnimatedPressable
            onPress={handleSkip}
            style={styles.skipLink}
            scaleValue={0.98}
            hapticFeedback="light"
            accessibilityLabel={t('onboarding.skipA11y')}
            accessibilityHint={t('onboarding.skipHint')}
            accessibilityRole="button"
          >
            <Text style={[styles.skipText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
              {t('onboarding.skip')}
            </Text>
          </AnimatedPressable>
        </Reanimated.View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    paddingHorizontal: Space.lg,
  },
  wordmark: {
    fontFamily: FontFamily.bold,
    fontSize: TypographyV2.bodyStrong.size,
    letterSpacing: LetterSpacing.tight,
    paddingTop: Space.xxl,
  },
  bannerWrap: {
    marginTop: Space.md,
  },
  content: {
    flex: 1,
    justifyContent: 'flex-end',
    paddingBottom: Space.xxl + Space.lg,
  },
  headline: {
    fontFamily: FontFamily.bold,
    fontSize: TypographyV2.display.size + 4,
    lineHeight: TypographyV2.display.lineHeight + 4,
    letterSpacing: LetterSpacing.tight,
    marginBottom: Space.md,
    maxWidth: 320,
  },
  sub: {
    fontFamily: FontFamily.regular,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight + 4,
    marginBottom: Space.xxl,
    maxWidth: 300,
  },
  cta: {
    height: 52,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Space.md,
  },
  ctaText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size,
  },
  skipLink: {
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipText: {
    fontFamily: FontFamily.regular,
    fontSize: TypographyV2.body.size,
  },
});
