import type { LinkingOptions } from '@react-navigation/native';
import { getStateFromPath as defaultGetStateFromPath } from '@react-navigation/core';
import type { RootStackParamList } from './types';
import {
  DEEP_LINK_PREFIXES,
  holdDeepLink,
  isEntryGateHoldActive,
  noteDeepLinkDelivered,
  shouldGateAuthRequiredDeepLink,
} from './deepLinkGate';

// The prefix list lives in deepLinkGate (the gate module owns the URL
// vocabulary both this config and the hold read); re-exported so existing
// importers of this module keep working.
export { DEEP_LINK_PREFIXES };

/**
 * Legacy deep-link path → converged path rewrites.
 *
 * Routes removed during IA convergence (item-26) are kept reachable via
 * their original public URLs. React Navigation v7's dynamic linking config
 * maps one path per screen, so we rewrite legacy paths before the default
 * parser sees them. This preserves external bookmarks, push-notification
 * URLs, and shared links without keeping dead routes in the navigator.
 *
 * | Legacy path       | Converged path  | Reason                          |
 * |-------------------|-----------------|---------------------------------|
 * | wallet/activity   | wallet/history  | WalletActivity → WalletHistory  |
 * | auctions/all      | auctions        | Auctions → AuctionHome          |
 *
 * Deep-link paths for Galleria ('galleria'), PulseFeed ('pulse') and
 * ConversationalSearch ('ai-search') moved between tabs during IA convergence
 * (item-26 Phase 3) and now live in the ROOT stack alongside LookDetail,
 * GalleriaCollectionDetail, MoodboardHome and YourAlgorithm. Their paths are
 * unchanged; they are declared at root level so the parser resolves to the
 * navigator that actually registers them.
 */
const LEGACY_PATH_REWRITES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^wallet\/activity$/, 'wallet/history'],
  [/^market$/, 'co-own'],
  [/^co-own\/pools(?:\/.*)?$/, 'co-own'],
  [/^auctions\/all$/, 'auctions'],
];

/**
 * `/@{username}` shop share links (shareLinks.buildShopShareUrl). A literal
 * `@` can't be expressed in a React Navigation path pattern (params must
 * start a segment) and the segment is a username, not a userId — so we
 * rewrite to the resolver route, which performs the async
 * GET /users/by-username/:username lookup before replacing to UserProfile.
 */
const USERNAME_PATH_REWRITE = /^@([^/]+)$/;
function rewriteUsernamePath(path: string): string | null {
  const match = USERNAME_PATH_REWRITE.exec(path);
  return match ? `user-resolve/${match[1]}` : null;
}

// Exported for unit tests — the vitest alias stubs @react-navigation/core,
// so the rewrite behaviour is exercised directly rather than through
// getStateFromPath.
export function rewriteLegacyPath(path: string): string {
  const resolved = rewriteUsernamePath(path);
  if (resolved) return resolved;
  for (const [pattern, replacement] of LEGACY_PATH_REWRITES) {
    if (pattern.test(path)) return replacement;
  }
  return path;
}

/**
 * React Navigation deep-linking configuration.
 *
 * Every screen name below MUST match a key in `RootStackParamList`
 * (or `TabParamList` for nested tab screens). The path parameter names
 * match the route parameter names declared in `types.ts` so that parsed
 * params are passed straight through to the screen without renaming.
 *
 * Screens that are intentionally omitted from this map (auth, creation
 * flows, settings sub-screens, etc.) are not reachable via public deep
 * links — they are internal navigation destinations only.
 *
 * Two gates wrap the resolution (see `deepLinkGate.ts` for the mechanism and
 * its source-verified rationale):
 *
 * 1. `filter` holds every deep link while the entry-gate chain
 *    (AgeVerification → Onboarding → BiometricLogin) is unresolved — a cold
 *    link would otherwise become the container's initial state and replace
 *    initialRouteName, landing a first-run user straight on the linked
 *    screen. The held link replays when the chain clears.
 * 2. `getStateFromPath` resolves a guest's auth-required deep link to
 *    AuthLanding instead of the linked screen's internals; the destination
 *    is queued by useDeepLinkAuth for the post-login replay.
 */
export const linking: LinkingOptions<RootStackParamList> = {
  prefixes: [...DEEP_LINK_PREFIXES],

  // Group-invite URLs are handled manually in `App.tsx` (join + navigate
  // to Chat). Excluding them here prevents React Navigation from trying
  // to resolve them to a screen and keeps the existing invite flow intact.
  //
  // The entry-gate hold comes second: group invites own themselves even
  // while the gate chain is unresolved (App.tsx queues them independently),
  // so they must never be captured by the deep-link hold.
  //
  // The pass path also records the delivery (deepLinkGate's claim): a link
  // the filter does not hold resolves into the container's initial state on
  // a cold start, and the persisted navigation-state restore must yield to
  // it instead of resetRoot-ing it back to the saved tabs. A held link
  // claims nothing — its replay is dispatched after the restore runs.
  filter: (url: string) => {
    if (/group-invite/i.test(url)) return false;
    if (isEntryGateHoldActive()) {
      holdDeepLink(url);
      return false;
    }
    noteDeepLinkDelivered();
    return true;
  },

  // Rewrite legacy deep-link paths before parsing so external URLs that
  // reference removed routes still land on their converged destination.
  // A guest deep link to an auth-required path resolves to the sign-in
  // surface with the destination queued for post-login replay — never into
  // the screen's internals, which for a guest will error or half-state.
  getStateFromPath: (path, options) => {
    const rewritten = rewriteLegacyPath(path);
    if (shouldGateAuthRequiredDeepLink(rewritten)) {
      return { routes: [{ name: 'AuthLanding' }] };
    }
    return defaultGetStateFromPath(rewritten, options);
  },

  config: {
    screens: {
      // Root stack — tab navigator. Each tab wraps a native-stack
      // navigator, so deep-linkable screens nested inside a tab stack
      // are addressable via their own path segments under the tab's
      // `screens` config (e.g. `thryftverse://category/123` resolves to
      // MainTabs > Explore > CategoryDetail).
      MainTabs: {
        screens: {
          Home: {
            screens: {
              Home: 'home',
            },
          },
          Explore: {
            screens: {
              Explore: 'explore',
              CategoryDetail: 'category/:categoryId',
              CollectionDetail: 'collection/:collectionId',
              SavedSearches: 'saved-searches',
            },
          },
          Inbox: 'inbox',
          Profile: {
            screens: {
              Profile: 'me',
            },
          },
        },
      },

      // Marketplace / product surfaces (root stack — cross-tab)
      // `product/:itemId` is the canonical in-app path; `/item/{id}` is the
      // web-canonical share URL every share surface emits
      // (shareLinks.buildListingShareUrl) — accept both.
      ItemDetail: {
        path: 'product/:itemId',
        alias: [{ path: 'item/:itemId' }],
      },
      Checkout: 'checkout/:itemId',
      Browse: 'browse/:categoryId',

      // Discovery (root stack — cross-tab)
      UnifiedDiscovery: 'search',
      GalleriaEditorial: 'galleria/editorials/:editorialId',
      // The desk sits beside the reader paths — a member-only surface, so
      // an unsigned deep link lands on the sign-in gate inside the screen.
      GalleriaDesk: 'galleria/desk',
      // Discovery surfaces live in the ROOT stack (AppNavigator), not inside
      // HomeStack/ExploreStack. Declaring them under the tab stacks made
      // linking resolve to a navigator that has no such screen, so shared
      // links to a look, a moodboard, the algorithm page, pulse, galleria or
      // conversational search opened nothing. Paths are unchanged — only the
      // navigator that owns them is corrected.
      LookDetail: 'looks/:lookId',
      // The paged ranked-looks destination ("see all" behind the home looks
      // rail and the discovery Looks chapter). Without a path it was reachable
      // only by in-app navigate — never by a share URL or deep link.
      LooksExplore: 'looks',
      GalleriaCollectionDetail: 'galleria/collections/:collectionId',
      MoodboardHome: 'moodboards',
      YourAlgorithm: 'algorithm',
      PulseFeed: 'pulse',
      Galleria: 'galleria',
      ConversationalSearch: 'ai-search',
      // "In Search Of" demand board (migration 421). A shareable path so the
      // board — or a buyer's request — can be linked from outside the app; the
      // command palette ("In Search Of") is the in-app entry. Takes no params.
      WantedItems: 'wanted-items',

      // Settings & account (root stack — cross-tab)
      EditProfile: 'me/edit',
      Settings: 'settings',
      Personalisation: 'personalisation',
      Closet: 'closet',
      NotificationsList: 'notifications',
      SavedAddresses: 'addresses',
      ReturnAddress: 'return-address',
      BatchLabels: 'batch-labels',
      Payments: 'payments',
      HelpSupport: 'help',
      Verification: 'verification',
      AccountSecurity: 'account-security',
      AccountSecurityRecovery: 'account-security/recovery/:caseId',

      // Auth — password reset deep link (thryftverse://auth/reset-password?token=…)
      ResetPassword: 'auth/reset-password',
      // Auth — email-verification deep link
      // (thryftverse://auth/verify-email?token=…), same grammar as the
      // password-reset link; the tokenless form is the step_up signup
      // landing surface.
      VerifyEmail: 'auth/verify-email',

      // Auctions
      AuctionHome: 'auctions',
      AuctionDetail: 'auction/:auctionId',
      MyBids: 'auctions/my-bids',

      // Co-Own / syndicate
      CoOwnHub: 'co-own',
      AssetDetail: 'asset/:assetId',
      AssetDueDiligence: 'asset/:assetId/due-diligence',
      Portfolio: 'portfolio',
      CoOwnOrderHistory: 'co-own/orders',
      AssetLeaderboard: 'leaderboard',

      // Chat / social
      Chat: 'chat/:conversationId',
      // `user/:userId` is the canonical in-app path; `/u/{userId}` is the
      // profile share/copy-link form the app emits (useUserProfileActions)
      // — accept both. The `/@{username}` share form
      // (shareLinks.buildShopShareUrl) is rewritten to the resolver route
      // in getStateFromPath (a `@` prefix can't start a path pattern and
      // the handle needs the async by-username lookup).
      UserProfile: {
        path: 'user/:userId',
        alias: [{ path: 'u/:userId' }],
      },
      UserProfileResolve: 'user-resolve/:username',
      // Seller reviews — a shareable surface of its own (the item page's
      // "See all reviews" row). `sellerName` is presentation-only and never
      // required for the reviews fetch, so the token is not in the path.
      SellerReviews: 'seller/:sellerId/reviews',
      BotDirectory: 'bots',
      BotDetail: 'bot/:botId',

      // Orders & wallet
      OrderDetail: 'order/:orderId',
      Wallet: 'wallet',
      MyOrders: 'orders',
      BalanceHistory: 'wallet/balance',
      Withdraw: 'wallet/withdraw',
      SellerEarnings: 'wallet/earnings',
      SellerTaxStatement: 'wallet/tax-statement',
      WalletHistory: 'wallet/history',
      WalletConvert: 'wallet/convert',
      WalletExchange: 'wallet/exchange',
      WalletSend: 'wallet/send',
      CoOwnStatements: 'co-own/statements',
      CoOwnIssuances: 'co-own/issuances',
      CoOwnRecurring: 'co-own/recurring',
      AddBankAccount: 'wallet/bank-account',

      // Agent ledger — transparent record of agent actions and approvals
      AgentLedger: 'agent-ledger',

      // Seller tools
      SellerHub: 'seller-hub',
      SellerAnalytics: 'seller-analytics',
      CreatorAnalyticsDashboard: 'creator-analytics',
      InventoryManagement: 'inventory',

      // Support & help
      ResolutionCentre: 'resolution-centre',
      SupportConversation: 'support/conversation/:conversationId',
      SupportCaseDetail: 'support/case/:caseId',
      OrderSupport: 'support/order/:orderId',
      InviteFriends: 'invite',
      Postage: 'postage',

      // Moodboards
      MoodboardEditor: 'moodboards/:moodboardId',

      // Live shopping — live stream viewer is deep-linkable from push
      // notifications ("Seller is live now") and shared stream URLs.
      LiveShopping: 'live',
      LiveStreamViewer: 'live/:sessionId',
    },
  },
};
