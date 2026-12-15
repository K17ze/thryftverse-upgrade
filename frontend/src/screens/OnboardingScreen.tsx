import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { Space, Radius, FontFamily, LetterSpacing, DockConstants } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { OfflineBanner } from '../components/OfflineBanner';
import { requestPushPermissionWithContextDetailed, getPushPermissionStatus, SOFT_ASK_COPY } from '../lib/pushPermission';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_ONBOARDING_STEP_GRAPH } from '../onboarding/defaultStepGraph';
import { resolveStepGraph } from '../onboarding/stepGraph';
import type { OnboardingStep, StepRuntimeContext } from '../onboarding/stepGraph';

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

// ──────────────────────────────────────────────────────────────────────────
// Progress grammar decision (visual pass 2026-12-15): this screen deliberately
// draws NO step indicator. REA on TikTok_40.6.3.apk (assets/strategy/
// nuj_push_permission_background.json) shows the push step as an independent,
// data-gated journey step — and TikTok's "step X of N" chrome only appears on
// committed walks. Here every step offers Skip / "Not now" that ends onboarding
// anywhere, so any counter would be a claim the user can invalidate with one
// tap — dishonest progress by construction. Segmented honest progress lives
// where the walk is committed (SignUpScreen, via onboarding/StepProgressIndicator).
// ──────────────────────────────────────────────────────────────────────────

// ──────────────────────────────────────────────────────────────────────────
// Step-graph wiring — campaign D1 (.flagship/decisions.md)
// ----------------------------------------------------------------------------
// The screen's internal sequencing is data, not branching: the bundled step
// graph (onboarding/defaultStepGraph.ts) resolves against a runtime context
// this screen injects, and the walk is whatever the resolver returns. The
// graph encodes the shipped first-run order — welcome → push pre-prompt →
// personalisation — plus the two navigation-level gates around it (age
// verification ahead of this screen, auth entry after Personalisation). Those
// gates resolve, but this screen deliberately does not double-implement them:
// AppNavigator picks the age screen as the initial route, and
// PersonalisationScreen continues into AuthLanding.
// ──────────────────────────────────────────────────────────────────────────

/** The componentKeys this screen's wiring binds: the two internal views and
 * the terminal Personalisation navigation (performed by finishOnboarding). */
const ONBOARDING_SCREEN_COMPONENT_KEYS: ReadonlySet<string> = new Set([
  'OnboardingWelcome',
  'OnboardingPushPrePrompt',
  'Personalisation',
]);

const PUSH_PRE_PROMPT_KEY = 'OnboardingPushPrePrompt';

/** Today's hardcoded internal order — the escape-hatch fallback. A literal
 * on purpose: the hatch must not depend on the graph it is rescuing. */
const FALLBACK_ONBOARDING_FLOW: readonly OnboardingStep[] = [
  { id: 'welcome', componentKey: 'OnboardingWelcome' },
  { id: 'push_pre_prompt', componentKey: 'OnboardingPushPrePrompt' },
  { id: 'personalisation', componentKey: 'Personalisation' },
];

/**
 * Resolve the internal walk this screen drives, from the bundled graph and
 * the injected runtime context — the single seam the screen and the D1
 * golden-parity test both go through.
 *
 * Escape hatch (decisions.md D1): a resolution that throws, or yields a run
 * with nothing this screen renders, falls back to today's hardcoded order
 * with a diagnostic. A first run is never blank because the resolver had a
 * bad day.
 */
export function resolveOnboardingScreenFlow(
  runtimeContext: StepRuntimeContext,
): readonly OnboardingStep[] {
  try {
    const resolution = resolveStepGraph(DEFAULT_ONBOARDING_STEP_GRAPH, runtimeContext);
    if (resolution.run.length === 0) {
      console.warn(
        '[onboarding] step graph resolved to an empty run — using the built-in first-run order',
        resolution.diagnostics,
      );
      return FALLBACK_ONBOARDING_FLOW;
    }
    const flow = resolution.run.filter((step) =>
      ONBOARDING_SCREEN_COMPONENT_KEYS.has(step.componentKey),
    );
    if (flow.length === 0) {
      console.warn(
        '[onboarding] step graph run contained no steps this screen renders — using the built-in first-run order',
        resolution.diagnostics,
      );
      return FALLBACK_ONBOARDING_FLOW;
    }
    return flow;
  } catch (error) {
    console.warn(
      '[onboarding] step graph resolution threw — using the built-in first-run order',
      error,
    );
    return FALLBACK_ONBOARDING_FLOW;
  }
}

/** Does the resolved walk still contain the push pre-prompt step? The graph
 * drops it once push is granted — today's granted-skip, expressed as a
 * filter outcome instead of a branch. */
function flowHasPushPrePrompt(flow: readonly OnboardingStep[]): boolean {
  return flow.some((step) => step.componentKey === PUSH_PRE_PROMPT_KEY);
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
  // Value pre-prompt panel (Snapchat U5, REA 2026-12-12): the one-shot OS
  // notification prompt is never fired cold from the main CTA. Tapping
  // "Get started" first resolves whether an ask is even needed, and otherwise
  // interposes this panel — the value proposition for notifications — so the
  // user conceptually consents before the system dialog spends the one-shot.
  const [showPrePrompt, setShowPrePrompt] = useState(false);
  // False when the OS can no longer re-prompt (iOS after the one-shot dialog
  // is denied) — the recovery action becomes "Open Settings" instead of a
  // "Try again" that would loop on a prompt the OS will never re-show.
  const [canAskAgain, setCanAskAgain] = useState(true);

  // ── Step-graph runtime context (campaign D1) ────────────────────────────
  // The signals this screen already reads: push permission status, from the
  // same source the G8 permission flow uses (getPushPermissionStatus). It
  // starts unknown — the graph's `ne 'granted'` filter holds for unknown, so
  // the pre-prompt step survives until a read says otherwise. Age
  // verification is deliberately not injected: that gate is navigation-level
  // (AppNavigator resolves it ahead of this screen mounting) and must not be
  // double-implemented here.
  const [pushPermissionStatus, setPushPermissionStatus] = useState<
    string | undefined
  >(undefined);

  // The internal walk, resolved from the bundled graph against the injected
  // context — welcome → push pre-prompt → personalisation for a first launch,
  // with the pre-prompt dropped once push is granted.
  const flow = useMemo(
    () => resolveOnboardingScreenFlow({ pushPermissionStatus }),
    [pushPermissionStatus],
  );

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
    // The walk's terminal step (componentKey 'Personalisation'): onboarding
    // completes and hands off to the personalisation route, which continues
    // into auth entry — a navigation-level gate this screen does not own.
    navigation.replace('Personalisation', { fromOnboarding: true });
  }, [navigation]);

  // "Get started" no longer fires the OS prompt directly. It first resolves
  // whether an ask is needed at all — a user who already granted (restored
  // from Settings, or an earlier session) goes straight through — and
  // otherwise interposes the value pre-prompt before the system dialog.
  // The branch itself belongs to the graph: the status read feeds the
  // runtime context, and the walk advances only while the resolved flow
  // keeps the pre-prompt step. A granted status filters that step out, the
  // flow ends, and onboarding completes — the old granted branch, now a
  // filter outcome.
  const handleContinue = useCallback(async () => {
    haptic.success();
    let status: string | undefined;
    try {
      status = (await getPushPermissionStatus()).status;
    } catch {
      // An unreadable status must not strand the CTA. It stays unknown: the
      // graph's `ne 'granted'` filter holds for unknown, so the pre-prompt
      // step survives — the old catch-through, expressed as filter semantics.
    }
    setPushPermissionStatus(status);
    // Resolved here for the synchronous advance decision (the render's memo
    // recomputes the same flow from the updated state): the walk ends — and
    // onboarding completes — exactly when the pre-prompt step is gone.
    if (flowHasPushPrePrompt(resolveOnboardingScreenFlow({ pushPermissionStatus: status }))) {
      setShowPrePrompt(true);
    } else {
      finishOnboarding();
    }
  }, [haptic, finishOnboarding]);

  // The pre-prompt's primary action — the only path that fires the OS prompt
  // from onboarding. The CTA carries the in-flight state (ProgressButton
  // grammar, Snapchat U5): the button itself shows the spinner while the
  // request is in flight, not an overlay.
  const handleAllowNotifications = useCallback(async () => {
    if (isRequestingPermission) {
      return;
    }
    setIsRequestingPermission(true);
    try {
      const result = await requestPushPermissionWithContextDetailed('settings');
      setIsRequestingPermission(false);
      setCanAskAgain(result.canAskAgain);
      if (result.granted) {
        finishOnboarding();
      } else {
        setShowPrePrompt(false);
        setPermissionDenied(true);
      }
    } catch {
      setIsRequestingPermission(false);
      setShowPrePrompt(false);
      setPermissionDenied(true);
    }
  }, [isRequestingPermission, finishOnboarding]);

  // A soft decline is a decision, not a dead end: onboarding completes
  // without notifications, exactly like Skip. The one-shot OS prompt is not
  // spent and nothing is marked as asked, so a future contextual moment can
  // still soft-ask (same posture as requestPushPermissionWithSoftAsk).
  const handleNotNow = useCallback(() => {
    haptic.light();
    finishOnboarding();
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
    // Retry re-enters the ask itself — the pre-prompt that explains what
    // notifications are for — not the product tour the user has already seen.
    setShowPrePrompt(true);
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
      ) : showPrePrompt && flowHasPushPrePrompt(flow) ? (
        // ── Value pre-prompt (Snapchat U5) ─────────────────────────────
        // The permission ask sequenced as its own step: the value proposition
        // first, the system dialog only after conceptual consent. Copy comes
        // from SOFT_ASK_COPY — the same strings the app-wide soft-ask sheet
        // uses — so the pre-prompt never disagrees with the contextual one.
        // Button labels match that sheet's ("Allow" / "Not now") for one
        // permission grammar across the app.
        // The step is on screen only while the resolved walk keeps it
        // (campaign D1): a granted push status filters it out — today's
        // granted-skip — and the walk falls through to the welcome view.
        <Reanimated.View
          entering={reducedMotion ? undefined : FadeIn}
          style={styles.content}
        >
          <Text
            style={[styles.headline, { color: colors.textPrimary }]}
            accessibilityRole="header"
            maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
          >
            {SOFT_ASK_COPY.settings.title}
          </Text>

          <Text
            style={[styles.sub, { color: colors.textSecondary }]}
            maxFontSizeMultiplier={MAX_FONT_SCALE.heading}
          >
            {SOFT_ASK_COPY.settings.body}
          </Text>

          <AnimatedPressable
            onPress={handleAllowNotifications}
            disabled={isRequestingPermission}
            style={[styles.cta, { backgroundColor: colors.brand }]}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityLabel="Allow push notifications"
            accessibilityHint="Shows the system permission prompt"
            accessibilityRole="button"
            accessibilityState={{ disabled: isRequestingPermission, busy: isRequestingPermission }}
          >
            {isRequestingPermission ? (
              <ActivityIndicator size="small" color={colors.background} />
            ) : (
              <Text style={[styles.ctaText, { color: colors.background }]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
                Allow
              </Text>
            )}
          </AnimatedPressable>

          <AnimatedPressable
            onPress={handleNotNow}
            style={styles.skipLink}
            scaleValue={0.98}
            hapticFeedback="light"
            accessibilityLabel="Skip push notifications for now"
            accessibilityHint="Asks again at a later moment"
            accessibilityRole="button"
          >
            <Text style={[styles.skipText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
              Not now
            </Text>
          </AnimatedPressable>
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

          {/* The CTA no longer carries a spinner: the OS request moved to the
              pre-prompt's "Allow" button, and this button only resolves a
              local status read before the panel swap — the press feedback and
              the swap itself are the acknowledgement. */}
          <AnimatedPressable
            onPress={handleContinue}
            style={[styles.cta, { backgroundColor: colors.brand }]}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityLabel={t('onboarding.getStartedA11y')}
            accessibilityHint={t('onboarding.getStartedHint')}
            accessibilityRole="button"
          >
            <Text style={[styles.ctaText, { color: colors.background }]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
              {t('onboarding.getStarted')}
            </Text>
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
  // The dominant full-width CTA grammar shared with AuthLandingScreen,
  // AgeVerificationScreen and SignUpScreen: DockConstants.primaryButtonHeight
  // on Radius.full (Design.md:213). One height per role, owned by the token.
  cta: {
    minHeight: DockConstants.primaryButtonHeight,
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
