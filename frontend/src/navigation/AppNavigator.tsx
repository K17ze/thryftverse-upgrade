import React from 'react';
import { View, Pressable, StyleSheet, Platform } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { NavigationContainerRefContext } from '@react-navigation/native';
import type { NavigationState } from '@react-navigation/routers';
import { RootStackParamList, ROOT_STACK_ROUTES } from './types';
import { Radius, HitSlop } from '../theme/designTokens';
import { useStore } from '../store/useStore';
import { useAppTheme } from '../theme/ThemeContext';
import { isOnboardingComplete } from '../screens/OnboardingScreen';
import { isAgeVerified } from '../screens/AgeVerificationScreen';
import { InAppNotificationCenter } from '../components/notifications/InAppNotificationCenter';
import { CommandPalette } from '../components/CommandPalette';
import { AppIcon } from '../components/common/AppIcon';
import { useAppTranslation } from '../i18n/useAppTranslation';
import {
  registerRecentScreen,
  useCommandPaletteStore,
} from '../hooks/useCommandPalette';
import {
  loadNavigationState,
  saveNavigationState,
  clearNavigationState,
} from './navigationPersistence';
import {
  consumeNavigationRestoreYield,
  isEntryGateHoldActive,
  releaseEntryGateHold,
} from './deepLinkGate';
import {
  ScreenBoundaryLayout,
  withScreenErrorBoundary,
} from '../components/ScreenErrorBoundary';
import { UploadFailureNotifier } from '../creator/publish/UploadFailureNotifier';

// Eager — initial routes needed immediately at startup.
// TabNavigator (MainTabs) is the initial route for both authenticated and
// guest sessions; AuthLandingScreen is reachable on demand (Profile tab,
// signup wall, sign-out) rather than being the door.
import AuthLandingScreen from '../screens/AuthLandingScreen';
import TabNavigator from './TabNavigator';
import { IconSize } from '../theme/iconTokens';

const Stack = createNativeStackNavigator<RootStackParamList>();

// native-stack: horizontal push is the default presentation.
// gestureEnabled keeps iOS swipe-back. No transitionSpec needed —
// native UINavigationController/Fragment handles transitions.
const pushScreenOptions = {
  headerShown: false,
  gestureEnabled: true,
};

// native-stack: presentation: 'modal' maps to native modal presentation
// (slide-from-bottom on iOS, bottom-sheet-style on Android).
// gestureEnabled keeps swipe-to-dismiss. No transitionSpec needed.
const modalScreenOptions = {
  presentation: 'modal' as const,
  gestureEnabled: true,
};

// native-stack: transparentModal provides overlay automatically.
// cardStyle → contentStyle. animationEnabled: false → animation: 'none'.
const formSheetScreenOptions = {
  presentation: Platform.select({
    ios: 'formSheet' as const,
    android: 'modal' as const,
    default: 'modal' as const,
  }),
  gestureEnabled: true,
};

// Screens that render their own sheet chrome (custom overlay, snap points,
// pan-to-dismiss). Hosting them in a native formSheet produced double
// chrome and two competing drag gestures — transparentModal hands the
// whole presentation to the screen's own sheet.
const customSheetScreenOptions = {
  presentation: 'transparentModal' as const,
  gestureEnabled: false,
};

// ──────────────────────────────────────────────────────────────────────────
// Structural screen boundary
// ----------------------------------------------------------------------------
// Coverage used to depend on a screen author remembering to pass
// `getComponent={withScreenErrorBoundary(...)}`. 29 of 180 screens did; a throw
// in any of the other 151 unmounted the whole navigator and left the user on a
// blank frame with no way back. A boundary attached to the navigator's `layout`
// cannot be forgotten, so every current and future screen is covered by
// construction. The boundary itself lives beside the per-screen HOC so both
// forms share one implementation.
//
// The per-screen `withScreenErrorBoundary` wrappers stay in place: they catch
// first and carry the screen's real name into the error report. This layout is
// the safety net underneath them, not a replacement.
// ──────────────────────────────────────────────────────────────────────────

export default function AppNavigator() {
  const isAuthenticated = useStore((state) => state.isAuthenticated);
  const biometricLoginPending = useStore((state) => state.biometricLoginPending);
  const storeOnboardingComplete = useStore((state) => state.hasCompletedOnboarding);
  // Onboarding is a first-run gate that sits ahead of auth. The persisted
  // store flag is the source of truth; isOnboardingComplete additionally
  // migrates the legacy AsyncStorage key into the store for installs that
  // completed onboarding before the store owned this state.
  const [onboardingChecked, setOnboardingChecked] = React.useState(storeOnboardingComplete);
  const [needsOnboarding, setNeedsOnboarding] = React.useState(!storeOnboardingComplete);
  // Age verification gate — checked ahead of onboarding. Persisted in
  // SecureStore (see AgeVerificationScreen) so returning users skip it.
  const [ageCheckChecked, setAgeCheckChecked] = React.useState(false);
  const [needsAgeVerification, setNeedsAgeVerification] = React.useState(true);

  React.useEffect(() => {
    let mounted = true;
    isAgeVerified().then((verified) => {
      if (mounted) {
        setNeedsAgeVerification(!verified);
        setAgeCheckChecked(true);
      }
    });
    return () => { mounted = false; };
  }, []);

  React.useEffect(() => {
    if (storeOnboardingComplete) return; // store already says complete
    let mounted = true;
    isOnboardingComplete().then((complete) => {
      if (mounted) {
        setNeedsOnboarding(!complete);
        setOnboardingChecked(true);
      }
    });
    return () => { mounted = false; };
  }, [storeOnboardingComplete]);

  // Hooks must be called unconditionally — before any early return — to
  // satisfy the Rules of Hooks. All hooks below are called on every render
  // regardless of whether the age/onboarding checks have completed.
  const navigationContainerRef = React.useContext(NavigationContainerRefContext);
  const restoredRef = React.useRef(false);

  // First-launch users see the age gate, then onboarding, before the app.
  // When biometric login is enabled and a session was restored from
  // SecureStore, the user must pass Face ID / Touch ID before MainTabs.
  //
  // BROWSE-FIRST FRONT DOOR (product decision — Option A of the onboarding
  // research, 2026-12-16): an unauthenticated user whose gates are cleared
  // lands on the GUEST MainTabs, not on a wall at AuthLanding. The guest
  // architecture already exists and is fully wired — gated tabs (Home +
  // Explore only; Inbox walls to the signup sheet, Profile becomes "Sign
  // in"), the "Browsing as guest" header, six account-bound action walls,
  // and a backend that serves anonymous discovery (listings, search, feed,
  // looks, auctions are public routes) — but the front door used to send
  // every unauthenticated user to AuthLanding, which made all of that
  // unreachable dead machinery. Benchmarks (eBay guest browsing, TikTok
  // unlogin feed) browse first and wall at the action, not the door.
  //
  // The age gate keeps absolute precedence: it is a legal requirement and
  // runs ahead of onboarding AND ahead of the guest entry — no route here
  // skips it. Cold deep links used to skip it too: a resolved deep-link
  // state becomes the container's initial state and replaces initialRouteName
  // entirely, so a first-run user could land straight on the linked screen.
  // The hold now lives in linking.ts's filter (deepLinkGate): while this
  // chain is unresolved every deep link is captured and refused, and the
  // release effect below replays it once the root reaches MainTabs.
  //
  // AuthLanding stays reachable on demand — the guest Profile tab, the
  // signup-wall CTA, sign-out — and now carries a quiet "Browse without
  // an account" entry back into these tabs.
  const initialRoute = needsAgeVerification
    ? 'AgeVerification'
    : needsOnboarding
      ? 'Onboarding'
      : isAuthenticated && biometricLoginPending
        ? 'BiometricLogin'
        : 'MainTabs';

  React.useEffect(() => {
    if (!ageCheckChecked || !onboardingChecked) return;
    if (!navigationContainerRef) return;

    const restore = () => {
      if (restoredRef.current || !navigationContainerRef.isReady()) return;
      const savedState = loadNavigationState();
      if (
        savedState &&
        Array.isArray(savedState.routes) &&
        savedState.routes.length > 0
      ) {
        const savedRootName = savedState.routes[0]?.name;
        // A deep link delivered through the linking pipeline owns this
        // launch's initial state (deepLinkGate's claim): the container
        // blocks its children until linking resolves, so a resolved cold
        // link is already the state this effect would resetRoot over. The
        // linked route is the user's intent for THIS launch — the restore
        // yields to it instead of sending the user back to the saved tabs.
        // A held link claims nothing: its replay is dispatched after this
        // effect runs, so it lands on top of whatever the restore leaves.
        if (savedRootName === initialRoute && !consumeNavigationRestoreYield()) {
          navigationContainerRef.resetRoot(savedState);
        }
      }
      restoredRef.current = true;
    };

    restore();

    const readyUnsub = navigationContainerRef.addListener('ready', restore);
    const stateUnsub = navigationContainerRef.addListener('state', () => {
      if (navigationContainerRef.isReady()) {
        const state = navigationContainerRef.getRootState();
        if (state) {
          saveNavigationState(state);
        }
      }
    });

    return () => {
      readyUnsub?.();
      stateUnsub?.();
    };
  }, [navigationContainerRef, initialRoute, ageCheckChecked, onboardingChecked]);

  React.useEffect(() => {
    if (!isAuthenticated) {
      clearNavigationState();
      restoredRef.current = false;
    }
  }, [isAuthenticated]);

  // ──────────────────────────────────────────────────────────────────────────
  // Entry-gate hold release — cold deep links
  // ----------------------------------------------------------------------------
  // linking.ts's filter holds every deep link while the entry-gate chain
  // (AgeVerification → Onboarding → BiometricLogin) is unresolved, so a cold
  // link can never become the container's initial state and land a first-run
  // user straight on the linked screen (see deepLinkGate). This effect is
  // the release trigger: when the root reaches MainTabs — however the chain
  // was cleared (the gate screens replaced forward, biometric passed, or the
  // bootstrap pre-read and these checks disagreed) — the hold ends and any
  // held link is replayed through the same linking pipeline.
  //
  // The immediate call covers the disagreement case: the root may already be
  // MainTabs when this effect attaches, with a link held under a hold these
  // checks say was never needed.
  // ──────────────────────────────────────────────────────────────────────────
  React.useEffect(() => {
    if (!ageCheckChecked || !onboardingChecked) return;
    if (!navigationContainerRef) return;
    // A hold the bootstrap already settled inactive means no link was ever
    // captured (the filter only holds while it is active) — nothing to
    // release or replay, and no listener to carry for the session.
    if (!isEntryGateHoldActive()) return;

    let released = false;
    let stateUnsub: (() => void) | undefined;
    const release = () => {
      if (released) return;
      const rootName = navigationContainerRef.getRootState()?.routes?.[0]?.name;
      if (rootName !== 'MainTabs') return;
      released = true;
      stateUnsub?.();
      releaseEntryGateHold();
    };

    stateUnsub = navigationContainerRef.addListener('state', release);
    release();
    return () => {
      stateUnsub?.();
    };
  }, [ageCheckChecked, onboardingChecked, navigationContainerRef]);

  React.useEffect(() => {
    if (!__DEV__) return;

    const checkRoutes = () => {
      if (!navigationContainerRef?.isReady()) return;
      const state = navigationContainerRef.getRootState();
      if (!state) return;
      const registeredNames = new Set<string>(state.routeNames);
      const missing = ROOT_STACK_ROUTES.filter(
        (route) => !registeredNames.has(route),
      );
      if (missing.length > 0) {
        console.warn(
          '[Navigation] RootStack routes declared in RootStackParamList but not registered as <Stack.Screen> in AppNavigator:',
          missing,
        );
      }
    };

    // Run immediately if the navigator is already ready, otherwise
    // wait for the 'ready' event before checking.
    checkRoutes();
    const readyUnsub = navigationContainerRef?.addListener('ready', checkRoutes);
    return () => {
      readyUnsub?.();
    };
  }, [navigationContainerRef]);

  if (!ageCheckChecked || !onboardingChecked) {
    return null;
  }

  return (
    <View style={{ flex: 1 }}>
    <Stack.Navigator
      // The key includes the biometric gate state, not just auth: the boot
      // path sets the pending flag before this navigator first mounts, so
      // the gate reads as the initial route. A MID-SESSION flip (the
      // foreground re-probe re-arming the gate when enrolment vanished —
      // see store/biometricLoginGate.ts) cannot ride initialRouteName
      // alone; changing the key remounts the stack onto the gate exactly
      // like an auth transition does.
      key={isAuthenticated
        ? (biometricLoginPending ? 'biometric-pending' : 'authenticated')
        : 'anonymous'}
      initialRouteName={initialRoute}
      screenOptions={pushScreenOptions}
      layout={ScreenBoundaryLayout}
      screenListeners={{
        focus: (e) => {
          // Track recently visited screens for the command palette "Recent"
          // section. The native-stack navigator emits focus with the route
          // name; we persist a friendly title derived from the route name.
          const routeName = (e.target as string | undefined)?.split('-')[0];
          if (routeName) {
            const title = routeName
              .replace(/([A-Z])/g, ' $1')
              .replace(/^./, (c) => c.toUpperCase())
              .trim();
            registerRecentScreen(routeName, title).catch(() => {
              // Best-effort — never block navigation.
            });
          }
        },
      }}
    >

      {/* ── Auth & Onboarding ── */}
      {/* Age gate — 18+ marketplace verification, first-launch only */}
      <Stack.Screen name="AgeVerification" getComponent={() => require('../screens/AgeVerificationScreen').default} options={{ headerShown: false, gestureEnabled: false }} />

      {/* General app onboarding — first-launch only */}
      <Stack.Screen name="Onboarding" getComponent={() => require('../screens/OnboardingScreen').default} />

      {/* Auth Flow */}
      <Stack.Screen name="AuthLanding" component={AuthLandingScreen} />
      <Stack.Screen name="Login" getComponent={() => require('../screens/LoginScreen').default} />
      <Stack.Screen name="SignUp" getComponent={() => require('../screens/SignUpScreen').default} />
      <Stack.Screen name="BiometricLogin" getComponent={() => require('../screens/BiometricLoginScreen').default} options={{ headerShown: false, gestureEnabled: false }} />
      <Stack.Screen name="ForgotPassword" getComponent={() => require('../screens/ForgotPasswordScreen').default} />
      <Stack.Screen name="ResetPassword" getComponent={() => require('../screens/ResetPasswordScreen').default} />
      <Stack.Screen name="VerifyEmail" getComponent={() => require('../screens/VerifyEmailScreen').default} />
      <Stack.Screen name="Personalisation" getComponent={() => require('../screens/PersonalisationScreen').default} options={{ headerShown: false }} />

      {/* ── Main Tabs ── */}
      <Stack.Screen name="MainTabs" component={TabNavigator} />

      {/* ── Commerce ── */}
      {/* getId makes a repeated push of the same product reuse the screen
          already on the stack instead of duplicating it: recommendation taps
          use `push` (see openProductDetail), and without an identity those
          pushes stack identical PDPs. The id is the canonical param for each
          detail family. */}
      <Stack.Screen
        name="ItemDetail"
        getId={({ params }) => String(params.itemId)}
        getComponent={withScreenErrorBoundary(() => require('../screens/ItemDetailScreen').default, 'ItemDetail')}
      />
      <Stack.Screen name="CategoryDetail" getComponent={withScreenErrorBoundary(() => require('../screens/CategoryDetailScreen').default, 'CategoryDetail')} />
      <Stack.Screen name="Browse" getComponent={withScreenErrorBoundary(() => require('../screens/BrowseScreen').default, 'Browse')} />
      <Stack.Screen name="Closet" getComponent={withScreenErrorBoundary(() => require('../screens/ClosetScreen').default, 'Closet')} />
      <Stack.Screen name="CollectionDetail" getComponent={() => require('../screens/CollectionDetailScreen').default} />
      <Stack.Screen name="CategoryTree" getComponent={() => require('../screens/CategoryTreeScreen').default} />
      <Stack.Screen name="Filter" getComponent={() => require('../screens/FilterScreen').default} options={customSheetScreenOptions} />
      <Stack.Screen name="NotificationsList" getComponent={() => require('../screens/NotificationsScreen').default} />

      {/* ── Creator Studio ── */}
      <Stack.Screen name="PosterViewer" getComponent={() => require('../screens/PosterViewerScreen').default} options={{ ...modalScreenOptions, headerShown: false }} />
      <Stack.Screen name="PosterStoryActivity" getComponent={() => require('../screens/PosterStoryActivityScreen').default} options={modalScreenOptions} />
      <Stack.Screen name="PosterArchive" getComponent={() => require('../screens/PosterArchiveScreen').default} options={modalScreenOptions} />
      <Stack.Screen name="PosterHighlightViewer" getComponent={() => require('../screens/PosterHighlightViewerScreen').default} options={modalScreenOptions} />
      <Stack.Screen name="CreatePosterHighlight" getComponent={() => require('../screens/CreatePosterHighlightScreen').default} options={modalScreenOptions} />

      {/* ── Auctions & Trading ── */}
      <Stack.Screen name="Sell" getComponent={() => require('../screens/SellScreen').default} options={modalScreenOptions} />
      {/* ── Catalogue Import ── (concierge importer flow) */}
      <Stack.Screen name="CatalogImportStart" getComponent={() => require('../screens/CatalogImportStartScreen').default} />
      <Stack.Screen name="CatalogImportConsent" getComponent={() => require('../screens/CatalogImportConsentScreen').default} />
      <Stack.Screen name="CatalogImportProgress" getComponent={() => require('../screens/CatalogImportProgressScreen').default} />
      <Stack.Screen name="CatalogImportReview" getComponent={() => require('../screens/CatalogImportReviewScreen').default} />
      <Stack.Screen name="CatalogImportItem" getComponent={() => require('../screens/CatalogImportItemScreen').default} />
      <Stack.Screen name="CatalogImportSummary" getComponent={() => require('../screens/CatalogImportSummaryScreen').default} />
      <Stack.Screen name="AuctionHome" getComponent={withScreenErrorBoundary(() => require('../screens/AuctionHomeScreen').default, 'AuctionHome')} />
      <Stack.Screen name="SellerAuctionCentre" getComponent={() => require('../screens/SellerAuctionCentreScreen').default} />
      <Stack.Screen name="CreateAuction" getComponent={() => require('../screens/CreateAuctionScreen').default} options={modalScreenOptions} />
      <Stack.Screen
        name="AuctionDetail"
        getId={({ params }) => String(params.auctionId)}
        getComponent={withScreenErrorBoundary(() => require('../screens/AuctionDetailScreen').default, 'AuctionDetail')}
      />

      {/* ── Co-Own / Syndicate ── */}
      <Stack.Screen name="CreateCoOwn" getComponent={() => require('../screens/CreateSyndicateScreen').default} options={modalScreenOptions} />
      <Stack.Screen name="CoOwnHub" getComponent={() => require('../screens/SyndicateHubScreen').default} />
      <Stack.Screen
        name="AssetDetail"
        getId={({ params }) => String(params.assetId)}
        getComponent={() => require('../screens/AssetDetailScreen').default}
      />
      <Stack.Screen name="AssetDueDiligence" getComponent={() => require('../screens/AssetDueDiligenceScreen').default} />
      <Stack.Screen name="Trade" getComponent={() => require('../screens/TradeScreen').default} options={modalScreenOptions} />
      <Stack.Screen name="Portfolio" getComponent={() => require('../screens/PortfolioScreen').default} />
      <Stack.Screen name="MyBids" getComponent={() => require('../screens/MyBidsScreen').default} />

      <Stack.Screen name="InventoryManagement" getComponent={() => require('../screens/InventoryManagementScreen').default} />
      <Stack.Screen name="SellerAnalytics" getComponent={() => require('../screens/SellerAnalyticsScreen').default} />
      <Stack.Screen name="SellerHub" getComponent={withScreenErrorBoundary(() => require('../screens/SellerHubScreen').default, 'SellerHub')} />
      <Stack.Screen name="CreatorAnalyticsDashboard" getComponent={() => require('../screens/CreatorAnalyticsDashboardScreen').default} />
      <Stack.Screen name="BundleBag" getComponent={() => require('../screens/BundleBagScreen').default} />
      <Stack.Screen name="Cart" getComponent={() => require('../screens/CartScreen').default} />
      <Stack.Screen name="WantedItems" getComponent={() => require('../screens/WantedItemsScreen').default} />
      <Stack.Screen name="VerificationResponse" getComponent={() => require('../screens/VerificationResponseScreen').default} options={modalScreenOptions} />
      <Stack.Screen name="CoOwnOrderHistory" getComponent={() => require('../screens/SyndicateOrderHistoryScreen').default} />
      <Stack.Screen name="AssetLeaderboard" getComponent={() => require('../screens/AssetLeaderboardScreen').default} />
      <Stack.Screen name="Buyout" getComponent={() => require('../screens/BuyoutScreen').default} />
      <Stack.Screen name="CorporateActionDetail" getComponent={() => require('../screens/CorporateActionDetailScreen').default} />
      <Stack.Screen name="CorporateActionVote" getComponent={() => require('../screens/CorporateActionVoteScreen').default} />
      <Stack.Screen name="DistributionHistory" getComponent={() => require('../screens/DistributionHistoryScreen').default} />
      <Stack.Screen name="CoOwnOnboarding" getComponent={() => require('../screens/SyndicateOnboardingScreen').default} options={modalScreenOptions} />

      {/* ── Co-Own / Syndicate ── (group-buy pools) */}

      {/* ── Chat & Messaging ── */}
      <Stack.Screen name="Chat" getComponent={withScreenErrorBoundary(() => require('../screens/ChatScreen').default, 'Chat')} />
      <Stack.Screen name="Inbox" getComponent={withScreenErrorBoundary(() => require('../screens/InboxScreen').default, 'Inbox')} />
      <Stack.Screen name="SavedMessages" getComponent={withScreenErrorBoundary(() => require('../screens/SavedMessagesScreen').default, 'SavedMessages')} />
      <Stack.Screen name="CreateGroupChat" getComponent={withScreenErrorBoundary(() => require('../screens/CreateGroupChatScreen').default, 'CreateGroupChat')} options={modalScreenOptions} />
      <Stack.Screen name="GroupChatInfo" getComponent={withScreenErrorBoundary(() => require('../screens/GroupChatInfoScreen').default, 'GroupChatInfo')} />
      <Stack.Screen name="GroupMembers" getComponent={withScreenErrorBoundary(() => require('../screens/GroupMembersScreen').default, 'GroupMembers')} />
      <Stack.Screen name="GroupPermissions" getComponent={withScreenErrorBoundary(() => require('../screens/GroupPermissionsScreen').default, 'GroupPermissions')} />
      <Stack.Screen name="GroupBotManagement" getComponent={withScreenErrorBoundary(() => require('../screens/GroupBotManagementScreen').default, 'GroupBotManagement')} />
      <Stack.Screen name="BotDirectory" getComponent={withScreenErrorBoundary(() => require('../screens/BotDirectoryScreen').default, 'BotDirectory')} />
      <Stack.Screen name="BotDetail" getComponent={withScreenErrorBoundary(() => require('../screens/BotDetailScreen').default, 'BotDetail')} />
      <Stack.Screen name="CustomBots" getComponent={withScreenErrorBoundary(() => require('../screens/CustomBotsScreen').default, 'CustomBots')} />
      <Stack.Screen name="BotBuilder" getComponent={withScreenErrorBoundary(() => require('../screens/BotBuilderScreen').default, 'BotBuilder')} options={modalScreenOptions} />
      <Stack.Screen name="EditGroup" getComponent={withScreenErrorBoundary(() => require('../screens/EditGroupScreen').default, 'EditGroup')} options={modalScreenOptions} />

      {/* ── Social / Profile ── */}
      <Stack.Screen name="UserProfile" getComponent={withScreenErrorBoundary(() => require('../screens/UserProfileScreen').default, 'UserProfile')} />
      <Stack.Screen name="UserProfileResolve" getComponent={withScreenErrorBoundary(() => require('../screens/UserProfileResolveScreen').default, 'UserProfileResolve')} />
      <Stack.Screen name="ConnectionList" getComponent={() => require('../screens/ConnectionListScreen').default} />
      {/* Seller reviews — the item page's "See all reviews" row opens this
          surface directly instead of the profile's Reviews tab. Headerless,
          like its siblings: the screen renders its own FlagshipHeader. */}
      <Stack.Screen name="SellerReviews" getComponent={withScreenErrorBoundary(() => require('../screens/SellerReviewsScreen').default, 'SellerReviews')} />
      <Stack.Screen name="LookDetail" getComponent={withScreenErrorBoundary(() => require('../screens/LookDetailScreen').default, 'LookDetail')} />
      {/* Paged ranked-looks destination — the "see all" behind the home
          looks rail and the discovery Looks chapter. */}
      <Stack.Screen name="LooksExplore" getComponent={withScreenErrorBoundary(() => require('../screens/LooksExploreScreen').default, 'LooksExplore')} />

      {/* ── Settings & Account ── (security) */}
      <Stack.Screen name="AccountSecurity" getComponent={() => require('../screens/AccountSecurityScreen').default} options={pushScreenOptions} />
      <Stack.Screen name="AccountSecurityRecovery" getComponent={() => require('../screens/AccountSecurityRecoveryScreen').default} options={pushScreenOptions} />
      {/* The guided security check's result surface — a temporary task, so
          modal presentation (§12). Its remediation links navigate to the
          real fixing screens, which live in the root stack. */}
      <Stack.Screen name="AccountSecurityCheck" getComponent={() => require('../screens/AccountSecurityCheckScreen').default} options={modalScreenOptions} />

      {/* ── Settings & Account ── (profile, preferences, privacy, verification) */}
      <Stack.Screen name="Settings" getComponent={withScreenErrorBoundary(() => require('../screens/SettingsScreen').default, 'Settings')} />
      <Stack.Screen name="EditProfile" getComponent={() => require('../screens/EditProfileScreen').default} options={modalScreenOptions} />
      <Stack.Screen name="AccountSettings" getComponent={() => require('../screens/AccountSettingsScreen').default} />
      <Stack.Screen name="AccountControl" getComponent={() => require('../screens/AccountControlScreen').default} />
      <Stack.Screen name="SavedAddresses" getComponent={() => require('../screens/SavedAddressesScreen').default} />
      <Stack.Screen name="ReturnAddress" getComponent={() => require('../screens/ReturnAddressScreen').default} />
      <Stack.Screen name="BatchLabels" getComponent={() => require('../screens/BatchLabelsScreen').default} />
      <Stack.Screen name="Payments" getComponent={() => require('../screens/PaymentsScreen').default} />
      <Stack.Screen name="PushNotifications" getComponent={() => require('../screens/PushNotificationsScreen').default} />
      <Stack.Screen name="HelpSupport" getComponent={() => require('../screens/HelpSupportScreen').default} />
      <Stack.Screen name="ChangePassword" getComponent={() => require('../screens/ChangePasswordScreen').default} />
      <Stack.Screen name="TwoFactorSetup" getComponent={() => require('../screens/TwoFactorSetupScreen').default} />
      <Stack.Screen name="ChatSettings" getComponent={() => require('../screens/ChatSettingsScreen').default} />
      <Stack.Screen name="ActiveSessions" getComponent={() => require('../screens/ActiveSessionsScreen').default} />
      <Stack.Screen name="BlockedUsers" getComponent={() => require('../screens/BlockedUsersScreen').default} />
      <Stack.Screen name="RestrictedAccounts" getComponent={() => require('../screens/RestrictedAccountsScreen').default} />
      <Stack.Screen name="PrivacySettings" getComponent={() => require('../screens/PrivacySettingsScreen').default} />
      <Stack.Screen name="About" getComponent={() => require('../screens/AboutScreen').default} />
      <Stack.Screen name="MutedConversations" getComponent={() => require('../screens/MutedConversationsScreen').default} />
      <Stack.Screen name="MutedWords" getComponent={() => require('../screens/MutedWordsScreen').default} />
      <Stack.Screen name="ArchivedConversations" getComponent={() => require('../screens/ArchivedConversationsScreen').default} />
      <Stack.Screen name="ManageQuickReplies" getComponent={() => require('../screens/ManageQuickRepliesScreen').default} />
      <Stack.Screen name="ConnectedAccounts" getComponent={() => require('../screens/ConnectedAccountsScreen').default} />
      <Stack.Screen name="EmailNotifications" getComponent={() => require('../screens/EmailNotificationsScreen').default} />
      <Stack.Screen name="AccessibilitySettings" getComponent={() => require('../screens/AccessibilitySettingsScreen').default} />
      <Stack.Screen name="DeleteAccount" getComponent={() => require('../screens/DeleteAccountScreen').default} />
      <Stack.Screen name="DataExport" getComponent={() => require('../screens/DataExportScreen').default} />
      <Stack.Screen name="Verification" getComponent={() => require('../screens/VerificationScreen').default} />
      <Stack.Screen name="VerificationStatus" getComponent={() => require('../screens/VerificationStatusScreen').default} />
      <Stack.Screen name="SellerVerification" getComponent={() => require('../screens/SellerVerificationScreen').default} />
      <Stack.Screen name="KYCVerification" getComponent={() => require('../screens/KYCVerificationScreen').default} />
      <Stack.Screen name="AIPreferences" getComponent={() => require('../screens/AIPreferencesScreen').default} />
      <Stack.Screen name="SustainabilityPreferences" getComponent={() => require('../screens/SustainabilityPreferencesScreen').default} />
      <Stack.Screen name="DataPrivacy" getComponent={() => require('../screens/DataPrivacyScreen').default} />
      <Stack.Screen name="NotificationPreferences" getComponent={() => require('../screens/NotificationPreferencesScreen').default} />
      <Stack.Screen name="AIAgentIntegration" getComponent={() => require('../screens/AIAgentIntegrationScreen').default} />
      <Stack.Screen name="AgentLedger" getComponent={() => require('../screens/AgentLedgerScreen').default} />
      <Stack.Screen name="AgentMemory" getComponent={() => require('../screens/AgentMemoryScreen').default} />

      {/* ── Wallet & Payments ── */}
      <Stack.Screen name="Wallet" getComponent={withScreenErrorBoundary(() => require('../screens/WalletScreen').default, 'Wallet')} />
      {/* Wallet V3 — focused money-movement destinations */}
      <Stack.Screen name="SellerEarnings" getComponent={() => require('../screens/SellerEarningsScreen').default} />
      <Stack.Screen name="SellerTaxStatement" getComponent={() => require('../screens/SellerTaxStatementScreen').default} />
      <Stack.Screen name="WalletConvert" getComponent={() => require('../screens/WalletConvertScreen').default} />
      <Stack.Screen name="WalletExchange" getComponent={() => require('../screens/WalletExchangeScreen').default} />
      <Stack.Screen name="WalletSend" getComponent={() => require('../screens/WalletSendScreen').default} options={formSheetScreenOptions} />
      <Stack.Screen name="CoOwnStatements" getComponent={() => require('../screens/CoOwnStatementsScreen').default} />
      <Stack.Screen name="CoOwnIssuances" getComponent={() => require('../screens/CoOwnIssuancesScreen').default} />
      <Stack.Screen name="CoOwnRecurring" getComponent={() => require('../screens/CoOwnRecurringScreen').default} />
      <Stack.Screen name="WalletHistory" getComponent={() => require('../screens/WalletHistoryScreen').default} />
      <Stack.Screen name="MyOrders" getComponent={() => require('../screens/MyOrdersScreen').default} />
      <Stack.Screen name="MyReturns" getComponent={() => require('../screens/MyReturnsScreen').default} />

      {/* ── Commerce ── (orders, offers, checkout, listings) */}
      {/* new screens */}
      <Stack.Screen name="MakeOffer" getComponent={() => require('../screens/MakeOfferScreen').default} options={formSheetScreenOptions} />
      <Stack.Screen name="Offers" getComponent={withScreenErrorBoundary(() => require('../screens/OffersScreen').default, 'Offers')} />
      <Stack.Screen name="Postage" getComponent={() => require('../screens/PostageScreen').default} />
      <Stack.Screen name="InviteFriends" getComponent={() => require('../screens/InviteFriendsScreen').default} />
      <Stack.Screen name="BalanceHistory" getComponent={() => require('../screens/BalanceHistoryScreen').default} />

      {/* new screens */}
      <Stack.Screen name="AddBankAccount" getComponent={() => require('../screens/AddBankAccountScreen').default} options={formSheetScreenOptions} />

      {/* new screens */}
      <Stack.Screen name="OrderDetail" getComponent={withScreenErrorBoundary(() => require('../screens/OrderDetailScreen').default, 'OrderDetail')} />
      <Stack.Screen name="SellerFulfilment" getComponent={() => require('../screens/SellerFulfilmentScreen').default} />
      <Stack.Screen name="OrderReceipt" getComponent={withScreenErrorBoundary(() => require('../screens/OrderReceiptScreen').default, 'OrderReceipt')} />

      {/* new screens */}
      <Stack.Screen name="Checkout" getComponent={withScreenErrorBoundary(() => require('../screens/CheckoutScreen').default, 'Checkout')} />
      <Stack.Screen name="AddressForm" getComponent={() => require('../screens/AddressFormScreen').default} options={formSheetScreenOptions} />
      <Stack.Screen name="Success" getComponent={() => require('../screens/SuccessScreen').default} />
      <Stack.Screen name="ManageListing" getComponent={() => require('../screens/ManageListingScreen').default} />
      <Stack.Screen name="Withdraw" getComponent={() => require('../screens/WithdrawScreen').default} options={formSheetScreenOptions} />

      {/* new screens */}
      <Stack.Screen name="ListingSuccess" getComponent={() => require('../screens/ListingSuccessScreen').default} />
      <Stack.Screen name="EditListing" getComponent={() => require('../screens/EditListingScreen').default} options={modalScreenOptions} />

      {/* new screens */}
      <Stack.Screen name="WriteReview" getComponent={() => require('../screens/WriteReviewScreen').default} options={formSheetScreenOptions} />

      {/* ── Support & Help ── (report) */}
      <Stack.Screen name="Report" getComponent={() => require('../screens/ReportScreen').default} options={modalScreenOptions} />

      {/* ── Support & Help ── (appeal — DSA Article 20 user-facing complaint) */}
      <Stack.Screen name="Appeal" getComponent={() => require('../screens/AppealScreen').default} />

      {/* ── Creator Studio ── (visual search, camera, looks, studio, outfits, explore) */}
      {/* Visual Search — full-screen camera viewfinder with its own header on results */}
      <Stack.Screen name="VisualSearch" getComponent={() => require('../screens/VisualSearchScreen').default} options={{ headerShown: false }} />

      {/* Explore / Creator screens */}
      <Stack.Screen name="CreatorStudio" getComponent={() => require('../creator').CreatorStudioScreen} options={modalScreenOptions} />
      <Stack.Screen name="CreatorDraftList" getComponent={() => require('../creator/studio/CreatorDraftListScreen').CreatorDraftListScreen} options={modalScreenOptions} />
      <Stack.Screen name="OutfitBuilder" getComponent={() => require('../screens/OutfitBuilderScreen').default} options={modalScreenOptions} />
      <Stack.Screen name="CoOwnIssue" getComponent={() => require('../screens/CoOwnIssueScreen').default} options={modalScreenOptions} />

      {/* ── Chat & Messaging ── (conversations, messages, media) */}
      {/* UI Architecture + Feature Depth */}
      <Stack.Screen name="ConversationInfo" getComponent={() => require('../screens/ConversationInfoScreen').default} />
      <Stack.Screen name="MessageRequests" getComponent={() => require('../screens/MessageRequestsScreen').default} />
      <Stack.Screen name="NewMessage" getComponent={() => require('../screens/NewMessageScreen').default} options={modalScreenOptions} />
      <Stack.Screen name="SharedConversationMedia" getComponent={() => require('../screens/SharedConversationMediaScreen').default} />

      {/* ── Commerce ── (collections) */}
      <Stack.Screen name="ManageCollectionItems" getComponent={() => require('../screens/ManageCollectionItemsScreen').default} />
      <Stack.Screen name="CreateCollection" getComponent={() => require('../screens/CreateCollectionScreen').default} options={modalScreenOptions} />

      {/* ── Support & Help ── (order support, buyer protection) */}
      <Stack.Screen name="OrderSupport" getComponent={() => require('../screens/OrderSupportScreen').default} />
      <Stack.Screen name="BuyerProtection" getComponent={() => require('../screens/BuyerProtectionScreen').default} />

      {/* ── Co-Own / Syndicate ── (price alerts) */}
      <Stack.Screen name="CoOwnPriceAlerts" getComponent={() => require('../screens/CoOwnPriceAlertsScreen').default} />

      {/* ── Chat & Messaging ── (media preview) */}
      <Stack.Screen name="ChatMediaPreview" getComponent={() => require('../screens/ChatMediaPreviewScreen').default} options={modalScreenOptions} />

      {/* ── Commerce ── (collection editing) */}
      {/* Reference-perfect product UX */}
      <Stack.Screen name="EditCollection" getComponent={() => require('../screens/EditCollectionScreen').default} options={modalScreenOptions} />

      {/* ── Support & Help ── (tickets, resolution centre, conversations) */}
      <Stack.Screen name="SupportTicketDetail" getComponent={() => require('../screens/SupportTicketDetailScreen').default} />
      <Stack.Screen name="ResolutionCentre" getComponent={() => require('../screens/ResolutionCentreScreen').default} />
      <Stack.Screen name="SupportConversation" getComponent={() => require('../screens/SupportConversationScreen').default} />
      <Stack.Screen name="SupportCaseDetail" getComponent={() => require('../screens/SupportCaseDetailScreen').default} />

      {/* ── Seller Tools ── (listing preview) */}
      {/* Sell / Co-own / Chat marketplace UX */}
      <Stack.Screen name="ListingPreview" getComponent={() => require('../screens/ListingPreviewScreen').default} options={modalScreenOptions} />

      {/* ── Auctions & Trading ── (trade confirm) */}
      <Stack.Screen name="TradeConfirm" getComponent={() => require('../screens/TradeConfirmScreen').default} options={modalScreenOptions} />

      {/* ── Live Shopping ── */}
      {/* Live shopping — live commerce */}
      <Stack.Screen name="LiveShopping" getComponent={() => require('../screens/LiveShoppingHomeScreen').default} />
      <Stack.Screen name="LiveStreamViewer" getComponent={() => require('../screens/LiveStreamViewerScreen').LiveStreamViewerScreen} options={{ headerShown: false }} />
      <Stack.Screen name="LiveStreamReplay" getComponent={() => require('../screens/LiveStreamReplayScreen').LiveStreamReplayScreen} options={{ headerShown: false }} />
      <Stack.Screen name="LiveStreamSeller" getComponent={() => require('../screens/LiveStreamSellerScreen').LiveStreamSellerScreen} options={{ headerShown: false }} />

      {/* ── Seller Tools ── (AI listing, bulk, inventory, KYC) */}
      <Stack.Screen name="AIPoweredListing" getComponent={() => require('../screens/AIPoweredListingScreen').default} options={modalScreenOptions} />

      {/* Pro seller tools */}
      <Stack.Screen name="BulkListing" getComponent={() => require('../screens/BulkListingScreen').default} options={modalScreenOptions} />

      {/* ── Discovery & Editorial ── (AI photo enhancement, moodboard editor) */}
      {/* AI photo enhancement */}
      <Stack.Screen name="AIPhotoEnhancement" getComponent={() => require('../screens/AIPhotoEnhancementScreen').default} options={modalScreenOptions} />

      {/* Moodboard editor — modal editor (home list is in the Home tab stack) */}
      <Stack.Screen name="MoodboardEditor" getComponent={() => require('../screens/MoodboardEditorScreen').default} options={modalScreenOptions} />

      {/* Galleria collection detail — accessible from HomeStack and GalleriaScreen */}
      <Stack.Screen name="GalleriaCollectionDetail" getComponent={() => require('../screens/GalleriaCollectionDetailScreen').default} />

      {/* Editorial article reader — the real destination behind editorial
          teasers on UnifiedDiscovery and the Galleria (S21-02). */}
      <Stack.Screen name="GalleriaEditorial" getComponent={() => require('../screens/GalleriaEditorialScreen').default} />

      {/* The member's editorial desk — my pieces, composer, withdraw
          (web parity: /galleria/desk). */}
      <Stack.Screen name="GalleriaDesk" getComponent={() => require('../screens/GalleriaDeskScreen').default} />

      {/* ── Discovery & Editorial ── (galleria, algorithm, moodboards, explore, AI search) */}
      <Stack.Screen name="UnifiedDiscovery" getComponent={() => require('../screens/UnifiedDiscoveryScreen').default} options={{ headerShown: false }} />
      <Stack.Screen name="Galleria" getComponent={() => require('../screens/GalleriaScreen').default} />
      <Stack.Screen name="YourAlgorithm" getComponent={() => require('../screens/YourAlgorithmScreen').default} />
      <Stack.Screen name="ConversationalSearch" getComponent={() => require('../screens/ConversationalSearchScreen').default} />
      <Stack.Screen name="MoodboardHome" getComponent={() => require('../screens/MoodboardHomeScreen').default} />
      <Stack.Screen name="PulseFeed" getComponent={() => require('../screens/PulseFeedScreen').default} />
      <Stack.Screen name="ExploreCollection" getComponent={() => require('../screens/ExploreCollectionScreen').default} />
      <Stack.Screen name="SavedSearches" getComponent={() => require('../screens/SavedSearchesScreen').default} />

      {/* Diagnostic — dev only */}
      {__DEV__ && (
        <Stack.Screen name="RuntimeSmokeTest" getComponent={() => require('../screens/RuntimeSmokeTestScreen').default} />
      )}

      {/* Model artifact registry — operator surface gated server-side by admin
          auth; entry point lives in Settings → Advanced (developer mode). */}
      <Stack.Screen name="ModelRegistry" getComponent={() => require('../screens/ModelRegistryScreen').default} />
    </Stack.Navigator>
    {/* Backgrounded-upload failure notification — every UploadManager job is
        publish-bound, so progress itself lives on the feed-row PostingIndicator
        (IG grammar); the app-root mount exists so a failed upload surfaces a
        toast even when the feed isn't on screen. The root useUploadManager
        subscription also runs upload reconciliation on cold start. */}
    <UploadFailureNotifier />
    {/* Global in-app notification overlay — renders above all screens but
        below native modals (modals are presented by the OS above this view). */}
    <InAppNotificationCenter />
    {/* Command palette — global search/navigation modal. Production entry
        points: long-press the Home header search button, or Settings →
        Experience → "Search & commands". Any surface can also call
        useCommandPaletteStore().open(). The floating trigger below is a
        dev-only convenience. Rendered at the root so it overlays every
        screen. */}
    <CommandPalette />
    {__DEV__ && <CommandPaletteTrigger />}
    </View>
  );
}

/**
 * Dev-only floating trigger for the command palette. A small, unobtrusive
 * chrome-receding button anchored to the bottom-right edge so the palette is
 * reachable from any screen during development without wiring up a per-screen
 * trigger. Hidden in production builds.
 */
function CommandPaletteTrigger() {
  const open = useCommandPaletteStore((s) => s.open);
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commandPalette');
  return (
    <Pressable
      onPress={open}
      hitSlop={HitSlop.around(IconSize.standard)}
      style={[triggerStyles.fab, { backgroundColor: colors.overlay }]}
      accessibilityRole="button"
      accessibilityLabel={t('chrome.openLabel')}
      accessibilityHint={t('chrome.openHint')}
    >
      <AppIcon name="terminal-outline" size="standard" color="surface" decorative />
    </Pressable>
  );
}

const triggerStyles = StyleSheet.create({
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 96,
    width: 44,
    height: 44,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
