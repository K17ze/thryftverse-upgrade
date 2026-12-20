import React from 'react';
import { NavigationContainer, DarkTheme, DefaultTheme, Theme, createNavigationContainerRef } from '@react-navigation/native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
  Inter_400Regular_Italic,
  Inter_600SemiBold_Italic,
  Inter_700Bold_Italic,
} from '@expo-google-fonts/inter';
import { Anton_400Regular } from '@expo-google-fonts/anton';
import { BebasNeue_400Regular } from '@expo-google-fonts/bebas-neue';
import { Caveat_400Regular } from '@expo-google-fonts/caveat';
import { DancingScript_400Regular } from '@expo-google-fonts/dancing-script';
import { Lobster_400Regular } from '@expo-google-fonts/lobster';
import { Pacifico_400Regular } from '@expo-google-fonts/pacifico';
import { PlayfairDisplay_400Regular, PlayfairDisplay_700Bold, PlayfairDisplay_400Regular_Italic, PlayfairDisplay_700Bold_Italic } from '@expo-google-fonts/playfair-display';
import { PressStart2P_400Regular } from '@expo-google-fonts/press-start-2p';
import { loadAsync as fontLoadAsync } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import * as Linking from 'expo-linking';
import * as Network from 'expo-network';
import * as Notifications from 'expo-notifications';
import { View, ActivityIndicator, Text, TextInput, Alert, AppState } from 'react-native';
import { ReducedMotionConfig, ReduceMotion } from 'react-native-reanimated';
import { ActiveTheme, Colors, DARK_COLORS, LIGHT_COLORS } from './src/constants/colors';
import { ToastProvider, useToast } from './src/context/ToastContext';
import { TabScrollProvider } from './src/context/TabScrollContext';
import { CurrencyProvider } from './src/context/CurrencyContext';
import { BackendDataProvider } from './src/context/BackendDataContext';
import { SettingsPreferencesProvider } from './src/context/SettingsPreferencesContext';
import { AccessibilityPreferencesProvider } from './src/context/AccessibilityPreferencesContext';
import { TaxonomyProvider } from './src/context/TaxonomyContext';
import { ToastContainer, PushSoftAskOverlay } from './src/components/Toast';
import { UpdateManager } from './src/platform/updates';
import { AppErrorBoundary, initSentry, installGlobalErrorHandler, ObserveRoot, markInteractive, Sentry, registerSentryNavigationContainer } from './src/platform/monitoring';
import { registerAppNavigationRef, getAppNavigationRef } from './src/platform/monitoring/appNavigation';
import { KeyboardProvider } from './src/platform/keyboard';
import { ServerStateProvider, useMobileQueryLifecycle } from './src/platform/server';
import { RealtimeProvider } from './src/platform/realtime';
import { PostHogProvider } from './src/analytics/PostHogProvider';
import { SupportProvider } from './src/platform/support';
import { BrandedSplash } from './src/components/BrandedSplash';
import { Typography } from './src/theme/designTokens';
import { ThemeProvider } from './src/theme/ThemeContext';
import {
  applyThemePreference,
  getStoredThemePreference,
  subscribeThemePreferenceChange,
} from './src/theme/themePreference';
import { restoreAuthSession } from './src/services/authApi';
import { reprobeBiometricGateOnForeground, shouldGateAppLaunchOnBiometrics } from './src/store/biometricLoginGate';
import { resumeCreatorUploads } from './src/creator/core/upload';
import { reconcilePublicationAttempts } from './src/creator/publish/publicationAttemptStore';
import { getAuthStoreGeneration, useStore } from './src/store/useStore';
import { joinGroupByInviteOnApi } from './src/services/chatApi';
import { initChatOutboxDrain, drainChatOutbox, settleDrainedChatMessage } from './src/services/chatOutbox';
import { initOutboxDrain } from './src/storage/outboxClient';
import { runSync, type SyncDomain } from './src/storage/syncEngine';
import { parseApiError, replayOfflineRequest } from './src/lib/apiClient';
import { subscribeAccountScope } from './src/lib/accountScope';
import { useOfflineQueue, selectDeadLetterCount } from './src/lib/offlineQueue';
import { useAppTranslation } from './src/i18n/useAppTranslation';
import { getStoredProfileMedia } from './src/preferences/profileMediaPreferences';
import { getStoredAuthSnapshot } from './src/preferences/authSnapshot';
import { getStoredSettingsPreferences } from './src/preferences/settingsPreferences';
import type { RootStackParamList } from './src/navigation/types';
import { extractGroupInviteToken } from './src/utils/groupInviteLink';
import { initializeSslPinning } from './src/utils/sslPinning';
import { linking } from './src/navigation/linking';
import { setEntryGateHold } from './src/navigation/deepLinkGate';
import { SignupWallProvider } from './src/hooks/useSignupWall';
import { usePushNotificationTap, setNavigationReady } from './src/hooks/usePushNotificationTap';
import { surfacePersistedNotifications } from './src/services/inAppNotificationsApi';
import { useUnreadNotificationCount } from './src/hooks/useUnreadNotificationCount';
import { usePushTokenCleanup } from './src/hooks/usePushTokenCleanup';
import { useNotificationRealtime } from './src/hooks/notifications/useNotificationRealtime';
import { useDeepLinkAuth } from './src/hooks/useDeepLinkAuth';
import { useScreenshotTracking } from './src/platform/screenCapture';
import { trackScreenView } from './src/lib/telemetry';
import { trackScreenChange } from './src/analytics/useScreenTracking';
import { auditColorContrast } from './src/utils/accessibilityAudit';
import {BrowserPreviewNotice} from './src/components/BrowserPreviewNotice';
import {BidIntentOutcomeNotice} from './src/components/BidIntentOutcomeNotice';
import { OfflineBanner } from './src/components/OfflineBanner';

SplashScreen.preventAutoHideAsync().catch(() => {
  // Keep app startup resilient even if splash API rejects.
});

initSentry();

// Wrap React Native's default global JS error handler so uncaught errors are
// logged and forwarded to Sentry, while preserving the dev redbox and native
// crash reporting behaviour. Idempotent — safe to call once at startup.
installGlobalErrorHandler();

// ──────────────────────────────────────────────────────────────────────────
// Foreground notification presentation
// ----------------------------------------------------------------------------
// `setNotificationHandler` MUST be configured at module level (outside any
// React component) so expo-notifications can consult it before the first
// component mounts. Without it, notifications delivered while the app is in
// the foreground are silently dropped — no alert, no banner, no sound.
//
// Single-surfacing: in the foreground the in-app banner is the presenter
// (see the handler below and usePushNotificationTap's shared claim set), so
// the OS alert chrome is suppressed there. Background/locked-screen delivery
// is presented by the OS and untouched.
//
// Presentation is driven by the notification's `eventType` payload field:
//   - Actionable events (auction outbid/won, order lifecycle, chat, payouts,
//     resolution) interrupt with a sound, badge update, and high priority
//     when the OS is the presenter.
//   - Low-priority "generic" / news notifications present silently with a
//     default priority so they don't pull the user's attention away from the
//     foreground task.
//
// The brand accent colour for notification chrome is applied via the
// navigation theme (`notification: Colors.danger`) and the Android
// notification channel colour — `NotificationBehavior` itself exposes no
// colour field, so the brand token is referenced here for documentation.
// ──────────────────────────────────────────────────────────────────────────
const ACTIONABLE_EVENT_TYPES: ReadonlySet<string> = new Set([
  'auction_outbid',
  'auction_won',
  'auction_ending_soon',
  'order_created',
  'order_paid',
  'order_dispatched',
  'order_delivered',
  'order_cancelled',
  'order_refunded',
  'resolution_opened',
  'resolution_status_changed',
  'chat_message',
  'payout_processed',
  'refund_completed',
]);

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const data = (notification.request.content.data ?? {}) as Record<string, unknown>;
    const eventType = typeof data.eventType === 'string' ? data.eventType : null;
    const isActionable = eventType ? ACTIONABLE_EVENT_TYPES.has(eventType) : false;
    const isGeneric = eventType === null || eventType === 'generic';

    // Single-surfacing: while the app is in the foreground the in-app banner
    // (InAppNotificationCenter, fed by the shared claimPersistedEventSurface
    // set) is the presenter — it routes through the same resolver-validated
    // destinations as the feed and push taps, carries the read-state
    // engagement contract, and can batch a backlog. The OS alert beside it
    // is the duplicate, so the alert chrome (banner + sound) is suppressed
    // in the foreground; a sound with no visible banner is a signal with
    // nothing behind it. The notification still lands in the OS list — it
    // is a persisted feed row.
    //
    // Background/locked-screen delivery never consults this handler (the OS
    // presents those natively), and the non-foreground branch returns
    // exactly the pre-existing values, so OS-presented delivery is untouched
    // by construction.
    const inForeground = AppState.currentState === 'active';

    return {
      // iOS: present an alert banner; Android: show the heads-up banner.
      shouldShowAlert: !inForeground,
      shouldShowBanner: !inForeground,
      shouldShowList: true,
      // Sound only for actionable categories, and never in the foreground —
      // the in-app presenter is silent and the foreground experience stays
      // calm.
      shouldPlaySound: !inForeground && isActionable,
      // Badge updates for everything except generic news pings.
      shouldSetBadge: !isGeneric,
      // Android priority: HIGH interrupts with a heads-up; DEFAULT respects
      // the channel's importance without forcing a peek.
      priority: isActionable
        ? Notifications.AndroidNotificationPriority.HIGH
        : Notifications.AndroidNotificationPriority.DEFAULT,
    };
  },
});

// ──────────────────────────────────────────────────────────────────────────
// Notification action categories — interactive buttons on notifications.
// ----------------------------------------------------------------------------
// G5: Per-type iOS notification categories so the OS presents inline action
// buttons relevant to the event type, not just chat messages.
// ──────────────────────────────────────────────────────────────────────────

// Message category: Reply + Mark as read
Notifications.setNotificationCategoryAsync('message', [
  {
    identifier: 'reply',
    buttonTitle: 'Reply',
    // The action must do what it says. `textInput` makes iOS present an
    // inline text field (UNTextInputNotificationAction) and deliver what the
    // user typed on the response as `userText`, which
    // usePushNotificationTap hands to the canonical chat send path
    // (services/pushChatReply.ts) — a reply that actually sends. Before this
    // the button was labelled "Reply" but only navigated, a control that
    // promised one thing and delivered another (§11). Empty submissions
    // arrive with no `userText` (the iOS bridge drops them) and a payload
    // without a conversation id cannot be answered — both degrade to plain
    // navigation, which is what the action used to be.
    textInput: {
      submitButtonTitle: 'Send',
      placeholder: 'Message',
    },
    options: { opensAppToForeground: false },
  },
  {
    identifier: 'mark_as_read',
    buttonTitle: 'Mark as read',
    options: { opensAppToForeground: false, isDestructive: false },
  },
]).catch(() => { /* best-effort */ });

// Order category: Track order + Mark as read
Notifications.setNotificationCategoryAsync('order', [
  {
    identifier: 'track_order',
    buttonTitle: 'Track',
    options: { opensAppToForeground: true },
  },
  {
    identifier: 'mark_as_read',
    buttonTitle: 'Mark as read',
    options: { opensAppToForeground: false, isDestructive: false },
  },
]).catch(() => { /* best-effort */ });

// Auction category: View bid + Dismiss
Notifications.setNotificationCategoryAsync('auction', [
  {
    identifier: 'view_bid',
    buttonTitle: 'View',
    options: { opensAppToForeground: true },
  },
  {
    identifier: 'mark_as_read',
    buttonTitle: 'Dismiss',
    options: { opensAppToForeground: false, isDestructive: false },
  },
]).catch(() => { /* best-effort */ });

// Social category: View + Mark as read
Notifications.setNotificationCategoryAsync('social', [
  {
    identifier: 'view',
    buttonTitle: 'View',
    options: { opensAppToForeground: true },
  },
  {
    identifier: 'mark_as_read',
    buttonTitle: 'Mark as read',
    options: { opensAppToForeground: false, isDestructive: false },
  },
]).catch(() => { /* best-effort */ });

const navigationRef = createNavigationContainerRef<RootStackParamList>();

// Register the app's navigation ref immediately — it is the single source of
// truth for every out-of-navigation navigation path: push taps
// (usePushNotificationTap), in-app banner actions (InAppNotificationCenter),
// and error-boundary recovery (resetNavigationToHome). Registering at module
// scope (not just onReady) means the ref is available to holders before the
// container finishes its first transition; callers still gate on isReady().
registerAppNavigationRef(navigationRef);

let lastListingDraftSyncAt = 0;
const LISTING_DRAFT_SYNC_MIN_INTERVAL_MS = 60_000;

function runSyncListingDraft(): void {
  const now = Date.now();
  if (now - lastListingDraftSyncAt < LISTING_DRAFT_SYNC_MIN_INTERVAL_MS) {
    return;
  }
  lastListingDraftSyncAt = now;
  const domain: SyncDomain = 'listing_draft';
  runSync(domain).catch(() => undefined);
}

/** Renders nothing — hosts the notifications realtime subscription. */
function NotificationRealtimeBridge() {
  useNotificationRealtime();
  return null;
}

/**
 * Renders nothing — announces when an offline write lands in the dead-letter
 * queue. Dead letters persisted from a previous session are surfaced durably
 * in Settings instead, so the toast only fires on a *new* terminal failure
 * during this session.
 */
function OfflineDeadLetterWatcher() {
  const { show } = useToast();
  const { t } = useAppTranslation('settings');
  const deadLetterCount = useOfflineQueue(selectDeadLetterCount);
  const previousCountRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    const previous = previousCountRef.current;
    previousCountRef.current = deadLetterCount;
    if (previous === null || deadLetterCount <= previous) {
      return;
    }
    show(t('sync.deadLetterToast', { count: deadLetterCount }), 'error', {
      action: {
        label: t('sync.review'),
        onPress: () => {
          const ref = getAppNavigationRef();
          if (ref?.isReady()) {
            ref.navigate('Settings');
          }
        },
      },
    });
  }, [deadLetterCount, show, t]);

  return null;
}

let globalTypographyApplied = false;

/**
 * Applies the Inter family, a zero tracking baseline and a font-scale ceiling
 * as `defaultProps` on React Native's `Text` and `TextInput`.
 *
 * READ THIS BEFORE RELYING ON IT. React 19 removed `defaultProps` resolution
 * for function components, and React Native's `Text`/`TextInput` are function
 * components. This assignment therefore mutates an object React no longer
 * consults: it is inert. The evidence is in this repo, not in theory —
 * `src/__tests__/coownFinancialReadability.test.tsx:584,713` asserts that a
 * rendered money node has `maxFontSizeMultiplier === undefined`, and that test
 * passes. If these defaults were reaching text nodes, the assertion would read
 * 1.35 and fail.
 *
 * Consequences, all currently true:
 *   - the 1.35 ceiling does not bound anything; OS text scaling is unbounded,
 *     and fixed-height chrome must survive it on its own;
 *   - `fontFamily` is not defaulted, so text only renders Inter when the call
 *     site applies a `TypographyV2` role (the roles carry `fontFamily`) —
 *     a bare `<Text>` with inline sizing falls back to the platform font;
 *   - `letterSpacing: 0` is not defaulted either.
 *
 * It is left in place rather than deleted because removing it changes nothing
 * observable and this file is on the boot path; the honest fix is a real
 * wrapper component, which is a deliberate separate refactor. Do not add
 * behaviour here and assume it applies app-wide.
 */
function applyGlobalTypographyDefaults(useInterFonts: boolean) {
  if (globalTypographyApplied) {
    return;
  }

  globalTypographyApplied = true;

  const textFamily = useInterFonts ? Typography.family.regular : undefined;
  const inputFamily = useInterFonts ? Typography.family.medium : undefined;

  const textDefaultProps = (Text as any).defaultProps ?? {};
  (Text as any).defaultProps = {
    ...textDefaultProps,
    allowFontScaling: true,
    maxFontSizeMultiplier: 1.35,
    style: [textDefaultProps.style, { fontFamily: textFamily, letterSpacing: 0 }],
  };

  const inputDefaultProps = (TextInput as any).defaultProps ?? {};
  (TextInput as any).defaultProps = {
    ...inputDefaultProps,
    allowFontScaling: true,
    maxFontSizeMultiplier: 1.35,
    selectionColor: Colors.brand,
    style: [inputDefaultProps.style, { fontFamily: inputFamily, letterSpacing: 0 }],
  };
}

export default function App() {
  useMobileQueryLifecycle();
  const [showBrandedSplash, setShowBrandedSplash] = React.useState(true);
  const [bootTimedOut, setBootTimedOut] = React.useState(false);
  const [themeInitialized, setThemeInitialized] = React.useState(false);
  const [ThemeReadyNavigator, setThemeReadyNavigator] = React.useState<React.ComponentType | null>(null);
  const [pendingInviteToken, setPendingInviteToken] = React.useState<string | null>(null);
  const [isJoiningInvite, setIsJoiningInvite] = React.useState(false);
  const [queuedConversationId, setQueuedConversationId] = React.useState<string | null>(null);
  const [, setThemeTick] = React.useState(0);
  const isAuthenticated = useStore((state) => state.isAuthenticated);
  const upsertConversation = useStore((state) => state.upsertConversation);

  usePushNotificationTap();
  useUnreadNotificationCount();
  usePushTokenCleanup();
  // Authentication-aware deep-link redirect: intercepts auth-required deep
  // links when the user is unauthenticated, stores the intended destination,
  // and replays it after a successful login. See DEEP_LINK_INVENTORY.md.
  useDeepLinkAuth();
  // Detect screenshots on non-protected screens and report them to analytics.
  // Protected screens block screenshots at the OS level, so this listener only
  // fires on surfaces where tracking (not blocking) is the desired behaviour.
  useScreenshotTracking();

  // Performance: only block first paint on the Inter family (used on every
  // screen from boot). The 8 display fonts below are used exclusively in the
  // Creator canvas/text tools, which the user always navigates to after the
  // first paint. Loading them lazily after appReady removes ~8 font decode
  // operations from the critical cold-start path and directly reduces the
  // "Skipped 185 frames" jank observed on cold start.
  // Wave-34 EBAY-007 audit (2026-11-04): every shipped weight is now
  // per-rung justified — Inter 300 was dropped (zero consumers: no role,
  // no surface, no export style ever named it). 500/600/700 carry role and
  // creator-tool grammars; 800's consumer is the CoOwn numeric face.
  const [fontsLoaded, fontLoadError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
  });

  React.useEffect(() => {
    const timeoutId = setTimeout(() => {
      setBootTimedOut(true);
    }, 4500);

    return () => clearTimeout(timeoutId);
  }, []);

  // Performance: mark the app as interactive as early as possible so Sentry
  // and EAS Observe can correlate the TTI metric. The first markInteractive()
  // call wins; later calls are ignored. A Sentry breadcrumb is also recorded
  // so the timestamp is visible in the event timeline.
  React.useEffect(() => {
    try {
      if (typeof performance !== 'undefined' && typeof performance.mark === 'function') {
        performance.mark('app:interactive');
      }
    } catch {
      // performance API may be unavailable on some platforms.
    }

    Sentry.addBreadcrumb?.({
      category: 'performance',
      message: 'App interactive',
      level: 'info',
      data: { timestamp: Date.now() },
    });

    markInteractive({ surface: 'app_mounted' });
  }, []);

  // ──────────────────────────────────────────────────────────────────────────
  // Dev-only WCAG 2.2 contrast audit at boot.
  // ----------------------------------------------------------------------------
  // Audits the critical text-on-surface color pairs for both base and
  // high-contrast palettes in both themes. Fails are logged to console.error
  // so they surface during development. No-op in production — the function
  // itself returns early when __DEV__ is false.
  // ──────────────────────────────────────────────────────────────────────────
  React.useEffect(() => {
    if (!__DEV__) return;

    const basePairs = [
      // Dark base palette — textMuted must clear 4.5:1 on surface/surfaceAlt
      { name: 'dark.textMuted/surface', foreground: DARK_COLORS.textMuted, background: DARK_COLORS.surface },
      { name: 'dark.textMuted/surfaceAlt', foreground: DARK_COLORS.textMuted, background: DARK_COLORS.surfaceAlt },
      { name: 'dark.textMuted/background', foreground: DARK_COLORS.textMuted, background: DARK_COLORS.background },
      { name: 'dark.textSecondary/surface', foreground: DARK_COLORS.textSecondary, background: DARK_COLORS.surface },
      // Light base palette
      { name: 'light.textMuted/surface', foreground: LIGHT_COLORS.textMuted, background: LIGHT_COLORS.surface },
      { name: 'light.textMuted/surfaceAlt', foreground: LIGHT_COLORS.textMuted, background: LIGHT_COLORS.surfaceAlt },
      { name: 'light.textMuted/background', foreground: LIGHT_COLORS.textMuted, background: LIGHT_COLORS.background },
      { name: 'light.textSecondary/surface', foreground: LIGHT_COLORS.textSecondary, background: LIGHT_COLORS.surface },
    ];

    // ── Pairs added by the colour-token pass ──────────────────────────────
    // These three families were previously uninspectable at boot because the
    // roles did not exist: a destructive CTA label measured 2.40:1 (it painted
    // textInverse on a status fill), a status word measured 2.04:1 (it painted
    // the fill token as text), and every border measured 1.01-1.31:1, so no
    // input had the 3:1 boundary SC 1.4.11 requires. The numbers beside each
    // entry are the measured ratios at the time the pair was added, so a
    // future palette edit that regresses one is immediately legible in the log.
    //
    // `isLargeText` selects the 3.0:1 non-text bar: a border or a focus ring is
    // a UI component boundary, not body copy.
    //
    // Do NOT add rgba() values or `*Subtle` tints here —
    // `utils/accessibility.getContrastRatio` parses only 6-digit hex, so an
    // rgba input resolves to luminance 0 and logs a false 1.00:1 failure.
    // Scrim and media-overlay legibility is covered by scripts/a11y-audit.mjs.
    const statusPairs = [
      // On-status labels — 4.5:1 text bar
      { name: 'dark.onDanger/danger', foreground: DARK_COLORS.onDanger, background: DARK_COLORS.danger }, // 8.74
      { name: 'dark.onSuccess/success', foreground: DARK_COLORS.onSuccess, background: DARK_COLORS.success }, // 8.59
      { name: 'dark.onWarning/warning', foreground: DARK_COLORS.onWarning, background: DARK_COLORS.warning }, // 8.16
      { name: 'light.onDanger/danger', foreground: LIGHT_COLORS.onDanger, background: LIGHT_COLORS.danger }, // 8.74
      { name: 'light.onSuccess/success', foreground: LIGHT_COLORS.onSuccess, background: LIGHT_COLORS.success }, // 8.59
      { name: 'light.onWarning/warning', foreground: LIGHT_COLORS.onWarning, background: LIGHT_COLORS.warning }, // 6.17
      // Interactive border — 3:1 non-text bar, worst backdrop per theme
      { name: 'dark.borderInteractive/background', foreground: DARK_COLORS.borderInteractive, background: DARK_COLORS.background, isLargeText: true }, // 3.88
      { name: 'dark.borderInteractive/surface', foreground: DARK_COLORS.borderInteractive, background: DARK_COLORS.surface, isLargeText: true }, // 3.61
      { name: 'dark.borderInteractive/surfaceAlt', foreground: DARK_COLORS.borderInteractive, background: DARK_COLORS.surfaceAlt, isLargeText: true }, // 3.34
      { name: 'dark.borderInteractive/surfaceElevated', foreground: DARK_COLORS.borderInteractive, background: DARK_COLORS.surfaceElevated, isLargeText: true }, // 3.04
      { name: 'light.borderInteractive/background', foreground: LIGHT_COLORS.borderInteractive, background: LIGHT_COLORS.background, isLargeText: true }, // 3.84
      { name: 'light.borderInteractive/surface', foreground: LIGHT_COLORS.borderInteractive, background: LIGHT_COLORS.surface, isLargeText: true }, // 3.52
      { name: 'light.borderInteractive/surfaceAlt', foreground: LIGHT_COLORS.borderInteractive, background: LIGHT_COLORS.surfaceAlt, isLargeText: true }, // 3.34
      { name: 'light.borderInteractive/rowPressed', foreground: LIGHT_COLORS.borderInteractive, background: LIGHT_COLORS.rowPressed, isLargeText: true }, // 3.22
      // Focus ring — 3:1 non-text bar, worst backdrop per theme
      { name: 'dark.focusRing/surfaceElevated', foreground: DARK_COLORS.focusRing, background: DARK_COLORS.surfaceElevated, isLargeText: true }, // 13.66
      { name: 'light.focusRing/rowPressed', foreground: LIGHT_COLORS.focusRing, background: LIGHT_COLORS.rowPressed, isLargeText: true }, // 15.84
    ];

    auditColorContrast([...basePairs, ...statusPairs], 'App.boot');
  }, []);

  // P0.14: Mount the application-owned chat outbox drain. NetInfo reconnects
  // flush pending messages; an AppState listener re-drains on foreground.
  // The drain's settlement lands on the conversation store immediately
  // (wave 9 R2): a reconciled send reaches 'sent' and a terminal refusal
  // (400 scam block / 403 block-or-membership-loss) reaches 'failed' on the
  // local bubble — without waiting for the next thread sync. Exhausted
  // retries (transient failures that used up the attempt budget) settle to
  // 'failed' too: the row has left the pending set, so the bubble must show
  // the failure with its retry affordance instead of promising a delivery
  // no automatic attempt will ever carry again.
  React.useEffect(() => {
    const onReconciled = (conversationId: string, clientMessageId: string) =>
      settleDrainedChatMessage(conversationId, clientMessageId, 'sent');
    const onRejected = (conversationId: string, clientMessageId: string) =>
      settleDrainedChatMessage(conversationId, clientMessageId, 'failed');
    const onExhausted = (conversationId: string, clientMessageId: string) =>
      settleDrainedChatMessage(conversationId, clientMessageId, 'failed');
    resumeCreatorUploads().catch(() => undefined);
    // Publication attempts are durable and ambiguous by design: reconcile at
    // startup too, not only when the publish sheet happens to mount again.
    reconcilePublicationAttempts().catch(() => undefined);
    initChatOutboxDrain(onReconciled, onRejected, onExhausted);
    drainChatOutbox(onReconciled, onRejected, onExhausted).catch(() => undefined);
    initOutboxDrain();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        resumeCreatorUploads().catch(() => undefined);
        reconcilePublicationAttempts().catch(() => undefined);
        drainChatOutbox(onReconciled, onRejected, onExhausted).catch(() => undefined);
        runSyncListingDraft();
        void useStore.getState().syncWishlistChanges().catch(() => undefined);
        // Surface notifications that were persisted while the app was
        // backgrounded (safety outcomes, order updates) as in-app banners.
        if (useStore.getState().isAuthenticated) {
          surfacePersistedNotifications().catch(() => undefined);
          // Re-probe the biometric launch gate: the boot decision goes stale
          // while the app lives — an enrolment removed mid-session would
          // leave an explicitly-gated posture unenforced. Re-arm the pending
          // flag only on a DEFINITE absence; the gate helper fails open on
          // indeterminate probes (see store/biometricLoginGate.ts).
          void reprobeBiometricGateOnForeground({
            isAuthenticated: useStore.getState().isAuthenticated,
            biometricLoginPending: useStore.getState().biometricLoginPending,
            ownerId: useStore.getState().currentUser?.id ?? null,
          }).then((reGate) => {
            if (reGate) {
              useStore.getState().setBiometricLoginPending(true);
            }
          }).catch(() => undefined);
        }
      }
    });
    return () => subscription.remove();
  }, []);

  React.useEffect(() => {
    const unsubscribe = subscribeThemePreferenceChange(() => {
      setThemeTick((value) => value + 1);
    });

    return unsubscribe;
  }, []);

  React.useEffect(() => {
    let mounted = true;

    const initializeAppBootstrapState = async () => {
      // Initialise SSL public-key pinning before any network request so every
      // HTTPS connection (fetch, Axios, image loaders) is validated against
      // the pinned keys once the native module is installed. Safe to call in
      // dev — it no-ops when the module is absent and never throws.
      try {
        await initializeSslPinning();
      } catch {
        // Pinning init must never block app startup.
      }

      const preference = await getStoredThemePreference();
      applyThemePreference(preference);

      const [storedProfileMedia, localAuthSnapshot, storedSettings, ageVerified, onboardingComplete] =
        await Promise.all([
          getStoredProfileMedia(),
          getStoredAuthSnapshot(),
          getStoredSettingsPreferences(),
          // Entry-gate pre-read (cold deep links): the navigation container's
          // linking resolves the cold URL the moment the container mounts —
          // before AppNavigator renders — so the deep-link hold must be
          // settled from here. AppNavigator's own gate checks run too late
          // to influence the cold resolution. Lazy requires keep these
          // screens off the eager boot graph (AppNavigator already loads
          // them through the same paths).
          require('./src/screens/AgeVerificationScreen').isAgeVerified(),
          require('./src/screens/OnboardingScreen').isOnboardingComplete(),
        ]);

      const store = useStore.getState();

      if (localAuthSnapshot?.user) {
        // When biometric login is enabled, restore the user into the store
        // (so the navigator knows they are authenticated) but set the
        // pending flag so AppNavigator shows BiometricLogin as the initial
        // route instead of MainTabs. The BiometricLogin screen clears the
        // flag after a successful Face ID / Touch ID prompt. The gate fires
        // only with the opt-in preference, a restored session, AND enrolled
        // biometric hardware (see store/biometricLoginGate.ts) — a device
        // with no enrolled biometrics must not be force-logged-out on every
        // launch by the screen's unavailable-hardware fallback.
        if (await shouldGateAppLaunchOnBiometrics({
          biometricLoginEnabled: storedSettings.biometricLoginEnabled,
          snapshot: localAuthSnapshot,
        })) {
          store.setBiometricLoginPending(true);
        }
        store.login(localAuthSnapshot.user);
        store.setTwoFactorEnabled(localAuthSnapshot.twoFactorEnabled);
        runSyncListingDraft();
        store.hydrateBlockedUsers().catch(() => undefined);
        store.hydrateMutedUsers().catch(() => undefined);
        store.hydrateRestrictedUsers().catch(() => undefined);
      }

      // Legacy top-level media has no proven owner. Keep it on disk, but
      // only hydrate records explicitly attributed to this account.
      const mediaOwnerId = useStore.getState().currentUser?.id;
      const ownedMedia = mediaOwnerId ? storedProfileMedia.byUserId[mediaOwnerId] : undefined;
      if (ownedMedia && mediaOwnerId) {
        if (ownedMedia.avatar) store.updateUserAvatar(ownedMedia.avatar);
        if (ownedMedia.cover) store.updateUserCover(ownedMedia.cover);
        store.hydrateProfileMediaOverrides({ [mediaOwnerId]: ownedMedia });
      }

      if (!mounted) {
        return;
      }

      // Settle the cold deep-link hold (deepLinkGate): every entry-gate
      // input is known at this point — the age attestation, the onboarding
      // flag, and the biometric gate decided above. The hold stays on while
      // any gate is unmet; the module default (hold) covers a bootstrap that
      // never reaches here, and AppNavigator's release effect is the safety
      // net when the two gate readers disagree.
      setEntryGateHold(
        !ageVerified ||
          !onboardingComplete ||
          useStore.getState().biometricLoginPending,
      );

      const navigatorModule = require('./src/navigation/AppNavigator');
      setThemeReadyNavigator(() => navigatorModule.default);
      setThemeInitialized(true);

      const restoreStoreGeneration = getAuthStoreGeneration();
      restoreAuthSession()
        .then((restoredSession) => {
          if (!restoredSession || getAuthStoreGeneration() !== restoreStoreGeneration) {
            return;
          }

          const latestStore = useStore.getState();
          latestStore.login(restoredSession.storeUser);
          latestStore.setTwoFactorEnabled(restoredSession.user.twoFactorEnabled);
          runSyncListingDraft();
          latestStore.hydrateBlockedUsers().catch(() => undefined);
          latestStore.hydrateMutedUsers().catch(() => undefined);
          latestStore.hydrateRestrictedUsers().catch(() => undefined);
        })
        .catch(() => {
          // Session refresh is best-effort and should not interrupt app usage.
        });
    };

    initializeAppBootstrapState().catch(() => {
      // Bootstrap failures should never block app startup.

      if (!mounted) {
        return;
      }

      const navigatorModule = require('./src/navigation/AppNavigator');
      setThemeReadyNavigator(() => navigatorModule.default);
      setThemeInitialized(true);
    });

    return () => {
      mounted = false;
    };
  }, []);

  const fontsReady = fontsLoaded || !!fontLoadError || bootTimedOut;
  const appReady = fontsReady && themeInitialized && !!ThemeReadyNavigator;

  // Lazy-load display fonts after the app is interactive so they are
  // available when the user opens the Creator, without blocking boot.
  React.useEffect(() => {
    if (!appReady) return;
    void fontLoadAsync({
      Anton_400Regular,
      BebasNeue_400Regular,
      Caveat_400Regular,
      DancingScript_400Regular,
      Lobster_400Regular,
      Pacifico_400Regular,
      PlayfairDisplay_400Regular,
      PlayfairDisplay_700Bold,
      PlayfairDisplay_400Regular_Italic,
      PlayfairDisplay_700Bold_Italic,
      Inter_400Regular_Italic,
      Inter_600SemiBold_Italic,
      Inter_700Bold_Italic,
      PressStart2P_400Regular,
    });
  }, [appReady]);

  const processedInviteTokensRef = React.useRef<Set<string>>(new Set());

  // Screen-level performance tracking: emit a Sentry breadcrumb on every
  // navigation state change so screen transitions are visible in the event
  // timeline and correlate with per-screen transactions created by the
  // reactNavigationIntegration.
  const onNavigationStateChange = React.useCallback((state: unknown) => {
    if (!state) {
      return;
    }

    try {
      const currentRoute = navigationRef.getCurrentRoute();
      if (currentRoute?.name) {
        Sentry.addBreadcrumb?.({
          category: 'navigation',
          message: `Navigated to ${currentRoute.name}`,
          level: 'info',
        });

        // Privacy-first screen view tracking — only the route name and
        // non-PII params are recorded. PII keys are stripped by the
        // telemetry module, and the user's analytics opt-out preference
        // is respected inside trackTelemetryEvent.
        const params = currentRoute.params as Record<string, string | number> | undefined;
        trackScreenView(currentRoute.name, params);
        // PostHog screen view tracking — emits a typed `screen_view` event
        // with previous-screen context for funnel/flow analysis. No-op in
        // dev mode (no PostHog API key).
        trackScreenChange(currentRoute);
      }
    } catch {
      // Navigation observability must never crash the app.
    }
  }, []);

  const captureInviteFromUrl = React.useCallback((url: string | null) => {
    if (!url) {
      return false;
    }

    // Only accept our registered scheme or HTTPS universal links
    const lowerUrl = url.toLowerCase();
    if (
      !lowerUrl.startsWith('thryftverse://') &&
      !lowerUrl.startsWith('https://thryftverse.') &&
      !lowerUrl.startsWith('exp://')
    ) {
      return false;
    }

    if (!/group-invite/i.test(url)) {
      return false;
    }

    const inviteToken = extractGroupInviteToken(url);
    if (!inviteToken) {
      return false;
    }

    // Validate token length bounds
    if (inviteToken.length < 8 || inviteToken.length > 260) {
      return false;
    }

    // Prevent re-processing the same token across foreground cycles
    if (processedInviteTokensRef.current.has(inviteToken)) {
      return false;
    }

    processedInviteTokensRef.current.add(inviteToken);
    setPendingInviteToken(inviteToken);
    return true;
  }, []);

  React.useEffect(() => {
    void (async () => {
      const initialUrl = await Linking.getInitialURL();
      captureInviteFromUrl(initialUrl);
    })();

    const subscription = Linking.addEventListener('url', ({ url }) => {
      captureInviteFromUrl(url);
    });

    return () => {
      subscription.remove();
    };
  }, [captureInviteFromUrl]);

  React.useEffect(() => {
    if (!appReady || !pendingInviteToken || !isAuthenticated || isJoiningInvite) {
      return;
    }

    let cancelled = false;
    setIsJoiningInvite(true);

    void (async () => {
      try {
        const result = await joinGroupByInviteOnApi(pendingInviteToken);

        if (cancelled) {
          return;
        }

        upsertConversation(result.conversation);
        setPendingInviteToken(null);

        if (navigationRef.isReady()) {
          navigationRef.navigate('Chat', {
            conversationId: result.conversation.id,
          });
          // EAS Observe: deep-link navigation has completed and the user has
          // landed on the invite destination. Harmless if TTI was already
          // recorded — only the first markInteractive() call is kept.
          markInteractive({ surface: 'deep_link_invite' });
        } else {
          setQueuedConversationId(result.conversation.id);
        }

        Alert.alert('Group Invite', result.joined ? 'Joined group successfully.' : 'You are already in this group.');
      } catch (error) {
        if (cancelled) {
          return;
        }

        const parsedError = parseApiError(error, 'Unable to join this group invite.');
        Alert.alert('Group Invite', parsedError.message);
        setPendingInviteToken(null);
      } finally {
        if (!cancelled) {
          setIsJoiningInvite(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [appReady, isAuthenticated, isJoiningInvite, pendingInviteToken, upsertConversation]);

  React.useEffect(() => {
    if (!appReady) {
      return;
    }

    applyGlobalTypographyDefaults(fontsLoaded);
    SplashScreen.hideAsync().catch(() => {
      // Ignore hide failures and continue rendering app.
    });

    // Offline queue listener
    let networkSub: ReturnType<typeof Network.addNetworkStateListener> | undefined;

    // Initial flush attempt if we boot up and have network
    Network.getNetworkStateAsync().then((state) => {
      if (state.isInternetReachable) {
        useOfflineQueue.getState().flushQueue(replayOfflineRequest);
        void useStore.getState().syncWishlistChanges().catch(() => undefined);
      }
    });

    networkSub = Network.addNetworkStateListener((state) => {
      if (state.isInternetReachable) {
        useOfflineQueue.getState().flushQueue(replayOfflineRequest);
        void useStore.getState().syncWishlistChanges().catch(() => undefined);
      }
    });

    const unsubscribeScope = subscribeAccountScope(() => {
      void useOfflineQueue.getState().flushQueue(replayOfflineRequest);
    });
    return () => {
      unsubscribeScope();
      if (networkSub && typeof networkSub.remove === 'function') {
        networkSub.remove();
      }
    };
  }, [appReady, fontsLoaded]);

  if (!appReady) {
    return (
      <View style={{ flex: 1, backgroundColor: '#090909', alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color="#e8dcc8" />
      </View>
    );
  }

  const baseNavigationTheme = ActiveTheme === 'light' ? DefaultTheme : DarkTheme;

  const premiumNavigationTheme: Theme = {
    ...baseNavigationTheme,
    colors: {
      ...baseNavigationTheme.colors,
      primary: Colors.brand,
      background: Colors.background,
      card: Colors.surface,
      text: Colors.textPrimary,
      border: Colors.border,
      notification: Colors.danger,
    },
    fonts: {
      regular: {
        fontFamily: Typography.family.medium,
        fontWeight: '500' as const,
      },
      medium: {
        fontFamily: Typography.family.semibold,
        fontWeight: '600' as const,
      },
      bold: {
        fontFamily: Typography.family.bold,
        fontWeight: '700' as const,
      },
      heavy: {
        fontFamily: Typography.family.bold,
        fontWeight: '700' as const,
      },
    },
  };

  if (showBrandedSplash) {
    return (
      <AccessibilityPreferencesProvider>
        <ThemeProvider>
          <BrandedSplash
            onFinish={() => {
              setShowBrandedSplash(false);
              // EAS Observe: the branded splash has dismissed and the real app
              // surface is about to mount. The first markInteractive() records
              // the TTI metric; later calls are ignored.
              markInteractive({ surface: 'splash_resolved' });
            }}
          />
        </ThemeProvider>
      </AccessibilityPreferencesProvider>
    );
  }

  return (
    <AccessibilityPreferencesProvider>
    <ThemeProvider>
    <AppErrorBoundary>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider>
          <PostHogProvider>
          <SupportProvider>
          <KeyboardProvider>
          <ServerStateProvider>
            <RealtimeProvider>
            <ToastProvider>
              <BackendDataProvider>
                <TaxonomyProvider>
                <CurrencyProvider>
                  <SettingsPreferencesProvider>
                    <TabScrollProvider>
                      {/* Global reduced-motion config — ensures every Reanimated
                          animation respects the device's Reduce Motion setting.
                          Placed at the app root so it covers all child animations. */}
                      <ReducedMotionConfig mode={ReduceMotion.System} />
                      <BrowserPreviewNotice/>
                      {/* Resolved outcome of a bid whose session died
                          mid-action — one toast over the authenticated
                          shell, mounted app-level so it survives the
                          navigator remount a fresh sign-in causes. */}
                      <BidIntentOutcomeNotice/>
                      <NavigationContainer
                        ref={navigationRef}
                        theme={premiumNavigationTheme}
                        linking={linking}
                        onStateChange={onNavigationStateChange}
                        onReady={() => {
                          // Belt-and-braces re-registration (the ref was
                          // registered at module scope): keeps the holder
                          // pointed at the live container across any future
                          // ref re-creation.
                          registerAppNavigationRef(navigationRef);
                          setNavigationReady(true);

                          // Register the navigation container with Sentry's
                          // React Navigation integration so each screen
                          // transition creates a performance transaction.
                          registerSentryNavigationContainer(navigationRef);

                          // EAS Observe: the navigation container is ready and
                          // the user can interact with the real app surface.
                          // This is the primary TTI signal; only the first
                          // markInteractive() call records the metric.
                          markInteractive({ surface: 'navigation_ready' });

                          if (!queuedConversationId) {
                            return;
                          }

                          navigationRef.navigate('Chat', {
                            conversationId: queuedConversationId,
                          });
                          setQueuedConversationId(null);
                        }}
                      >
                        <StatusBar style={ActiveTheme === 'light' ? 'dark' : 'light'} />
                        {/* An explicit flex column is not decoration here.
                            The banner is an in-flow strip, so without a column
                            the navigator — which fills its parent — and the
                            banner would compete for one box and the navigator
                            could collapse to zero height, taking every screen
                            with it. The outer View takes the available height,
                            the banner takes its own, and the inner View hands
                            the remainder to the navigator unchanged. */}
                        <View style={{ flex: 1 }}>
                          {/* Offline is a property of the app, not of a screen.
                              It used to be drawn by four competing banner
                              components mounted on 45 screens, which left the
                              other 135 screens with no offline surface at all:
                              a person who lost signal on a settings screen got
                              silent staleness and no explanation. Mounted once
                              here, inside the navigation container and above
                              the navigator, it cannot be forgotten by a screen
                              and cannot disagree with itself. The per-screen
                              banners are left in place for one release so their
                              `lastSyncedLabel` read-outs are not lost; they
                              should be deleted once this one is device-verified
                              to sit correctly under the status bar. */}
                          <OfflineBanner />
                          <View style={{ flex: 1 }}>
                            <SignupWallProvider>
                              {ThemeReadyNavigator ? <ThemeReadyNavigator /> : null}
                            </SignupWallProvider>
                          </View>
                        </View>
                      </NavigationContainer>
                    </TabScrollProvider>
                  </SettingsPreferencesProvider>
                </CurrencyProvider>
                </TaxonomyProvider>
              </BackendDataProvider>
              <ToastContainer />
              <PushSoftAskOverlay />
              {/* Realtime consumer for notifications.user:{id} — must live
                  inside RealtimeProvider so it can reach the WS client. */}
              <NotificationRealtimeBridge />
              {/* Announces terminally-failed offline writes; the durable
                  retry/discard surface lives in Settings → Sync issues. */}
              <OfflineDeadLetterWatcher />
              <UpdateManager />
            </ToastProvider>
            </RealtimeProvider>
          </ServerStateProvider>
          </KeyboardProvider>
          </SupportProvider>
          </PostHogProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </AppErrorBoundary>
    </ThemeProvider>
    </AccessibilityPreferencesProvider>
  );
}
