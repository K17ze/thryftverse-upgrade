import * as Linking from 'expo-linking';
import { useStore } from '../store/useStore';

/**
 * The deep-link gate — how a deep link is gated BEFORE it resolves.
 *
 * Two gates live here, both verified against @react-navigation/native 7.5.1's
 * linking behaviour (useLinking.native: a resolved deep-link state becomes the
 * container's initial state and REPLACES the navigator's initialRouteName
 * entirely):
 *
 * 1. THE ENTRY-GATE HOLD. A cold deep link resolves into the container's
 *    initial state before any navigator renders, which replaces
 *    AppNavigator's initialRouteName chain (AgeVerification → Onboarding →
 *    BiometricLogin → MainTabs). A first-run user could therefore land
 *    straight on the linked screen — a minor reaching a product or auction
 *    deep link without ever seeing the 18+ gate. While the entry-gate chain
 *    is unresolved, linking.ts's `filter` captures every incoming deep link
 *    and refuses it; AppNavigator's release effect replays the held link once
 *    the root reaches MainTabs. The hold defaults to ACTIVE (fail-closed):
 *    the App.tsx bootstrap settles it from the persisted gate state before
 *    the navigation container mounts, because the container's linking
 *    resolves the cold URL before AppNavigator's own gate checks run.
 *
 * 2. THE AUTH-REQUIRED GUEST REDIRECT. `useDeepLinkAuth` queues a post-login
 *    replay but cannot block resolution — the link would still land inside
 *    the linked screen's internals (a guest 401 or a half-state). The block
 *    happens one layer down, in linking.ts's `getStateFromPath`: a guest
 *    deep link to an auth-required path resolves to AuthLanding instead, with
 *    the destination queued by useDeepLinkAuth for the post-login replay.
 *    Public deep links (product, auction, look, profile, discovery) are
 *    untouched — browse-first.
 *
 * This module is the single source of truth for both decisions; linking.ts,
 * useDeepLinkAuth, App.tsx and AppNavigator.tsx all read from it. It also
 * records the delivered-link claim the navigation-state restore yields to
 * (see the claim note below) — the ordering between a delivered cold link
 * and the persisted-state restore is gate knowledge, not restore knowledge.
 */

/**
 * URL prefixes that the navigation container will accept as deep links.
 *
 * 1. `thryftverse://` — the custom app scheme declared in `app.json` (`expo.scheme`).
 * 2. `https://thryftverse.com` — iOS Universal Links / Android App Links apex domain.
 * 3. `https://www.thryftverse.com` — the `www` variant so both hosts verify.
 *
 * The corresponding domain verification files must be served from the domains:
 *  - iOS:   `https://thryftverse.com/.well-known/apple-app-site-association`
 *  - Android: `https://thryftverse.com/.well-known/assetlinks.json`
 *
 * See `frontend/docs/DEEP_LINKS.md` for the full setup guide.
 */
export const DEEP_LINK_PREFIXES: readonly string[] = [
  'thryftverse://',
  'https://thryftverse.com',
  'https://www.thryftverse.com',
];

/**
 * Deep-link routes that require an authenticated session.
 *
 * A guest deep link to one of these resolves to the sign-in surface
 * (AuthLanding) with the destination queued for post-login replay — it never
 * resolves into the screen's internals. Paths NOT in this set are public and
 * resolve directly for guests (browse-first: product detail, auctions, looks,
 * user profiles, discovery, co-own asset browsing).
 *
 * Matching: exact path, then progressively shorter prefixes (so
 * `chat/:conversationId` matches the `chat` entry), then the pattern list
 * (for paths whose first segment is public but whose deeper form is not —
 * `moodboards` is the public home, `moodboards/:id` the account-bound editor).
 */
const AUTH_REQUIRED_DEEP_LINK_ROUTES: ReadonlySet<string> = new Set([
  // Chat / messaging
  'chat',
  'inbox',
  // Seller tools
  'seller-hub',
  'seller-analytics',
  'creator-analytics',
  'inventory',
  // Orders & wallet — every money surface is account-bound.
  'orders',
  'order',
  'wallet',
  'wallet/balance',
  'wallet/withdraw',
  'wallet/earnings',
  'wallet/history',
  'wallet/convert',
  'wallet/exchange',
  'wallet/send',
  'wallet/bank-account',
  // Co-Own trading (account-bound). The co-own DISCOVERY surfaces
  // (hub, asset detail, due diligence, leaderboard) stay public — the
  // backend serves them as anonymous browsing.
  'portfolio',
  'co-own/orders',
  'co-own/statements',
  'co-own/issuances',
  'co-own/recurring',
  // Auctions (account-bound)
  'auctions/my-bids',
  // Settings & account
  'me/edit',
  'settings',
  'personalisation',
  'closet',
  'notifications',
  'addresses',
  'payments',
  'verification',
  'account-security',
  'account-security/recovery',
  // Profile
  'me',
  // Support
  'resolution-centre',
  'support/conversation',
  'support/case',
  'support/order',
  // Agent ledger
  'agent-ledger',
  // Saved searches
  'saved-searches',
  // Checkout
  'checkout',
]);

/**
 * Account-bound deep-link paths that a prefix match cannot express because
 * their first segment is public. `moodboards` resolves to the public board
 * home; `moodboards/:moodboardId` resolves to the editor, which writes to
 * the account. (GalleriaDesk is deliberately NOT here: the screen already
 * renders its own guest gate — "members write for the Galleria; guests get
 * the way in" — so a guest deep link lands on an honest in-screen gate, not
 * a half-state.)
 */
const AUTH_REQUIRED_DEEP_LINK_PATTERNS: readonly RegExp[] = [
  /^moodboards\/[^/?#]+$/,
];

/**
 * Determine whether a parsed deep-link path requires authentication.
 *
 * We match against the first 1–3 path segments because some routes have
 * parameter segments (e.g. `chat/:conversationId`, `order/:orderId`,
 * `account-security/recovery/:caseId`). The longest matching prefix wins.
 */
export function isAuthRequiredDeepLinkPath(path: string): boolean {
  // Normalise: strip leading slash, strip query string.
  const cleanPath = path.replace(/^\//, '').split('?')[0].replace(/\/$/, '');

  // Try exact match first (e.g. "seller-hub", "orders").
  if (AUTH_REQUIRED_DEEP_LINK_ROUTES.has(cleanPath)) {
    return true;
  }

  // Pattern-matched account-bound forms (e.g. "moodboards/:id").
  for (const pattern of AUTH_REQUIRED_DEEP_LINK_PATTERNS) {
    if (pattern.test(cleanPath)) {
      return true;
    }
  }

  // Try progressively shorter prefixes for parameterised routes.
  const segments = cleanPath.split('/');
  for (let i = segments.length; i >= 1; i--) {
    const prefix = segments.slice(0, i).join('/');
    if (AUTH_REQUIRED_DEEP_LINK_ROUTES.has(prefix)) {
      return true;
    }
  }

  return false;
}

/**
 * Check whether a URL belongs to the app (our scheme or our domains).
 */
export function isAppDeepLink(url: string): boolean {
  const lower = url.toLowerCase();
  return DEEP_LINK_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

/**
 * Whether a guest deep link must resolve to the sign-in surface instead of
 * the linked screen. Read at link-resolution time (linking.ts's
 * `getStateFromPath`): the store is settled by then — the App.tsx bootstrap
 * restores the local auth snapshot before the navigation container mounts.
 */
export function shouldGateAuthRequiredDeepLink(path: string): boolean {
  return !useStore.getState().isAuthenticated && isAuthRequiredDeepLinkPath(path);
}

// ──────────────────────────────────────────────────────────────────────────
// The entry-gate hold
// ──────────────────────────────────────────────────────────────────────────

/**
 * Fail-closed default: the hold is ACTIVE until the bootstrap settles it.
 * A bootstrap that never reaches its settle leaves the hold on — cold links
 * are held and the gate chain shows — which is the safe direction for a
 * legal gate. AppNavigator's release effect is the universal safety net:
 * when the root reaches MainTabs the hold ends and any held link replays,
 * even if the bootstrap pre-read and the navigator's own checks disagreed.
 */
let entryGateHoldActive = true;

/**
 * The most recent deep link captured while the hold was active. Last intent
 * wins: a user who taps a second link while the gate chain is still showing
 * means the second link.
 */
let heldDeepLink: string | null = null;

/**
 * Settle the hold from the persisted entry-gate state (App.tsx bootstrap).
 * `hold` is true while any gate in the chain is unmet: age unverified,
 * onboarding incomplete, or biometric login pending.
 */
export function setEntryGateHold(hold: boolean): void {
  entryGateHoldActive = hold;
}

export function isEntryGateHoldActive(): boolean {
  return entryGateHoldActive;
}

/**
 * Capture a deep link arriving while the hold is active (linking.ts's
 * `filter`). Only our own URLs are held; foreign URLs never resolve anyway
 * (the prefix match rejects them).
 */
export function holdDeepLink(url: string): void {
  if (!isAppDeepLink(url)) return;
  heldDeepLink = url;
}

/**
 * End the hold and re-inject any link held under it.
 *
 * The replay re-enters React Navigation's own linking pipeline through the
 * OS (filter → legacy rewrite → parse → dispatch) — the same replay grammar
 * `useDeepLinkAuth` uses after login, so the held link comes back with the
 * same parsing, rewrites and guest redirect the original delivery would have
 * had. If the OS cannot re-deliver the URL, the held destination is lost;
 * the user is already inside the app, which is the accepted failure mode of
 * every replay in this codebase.
 */
export function releaseEntryGateHold(): void {
  entryGateHoldActive = false;
  const held = heldDeepLink;
  heldDeepLink = null;
  if (held === null) return;
  void Linking.openURL(held).catch(() => {
    // Re-delivery failed — the user is in the app; the link is lost.
  });
}

// ──────────────────────────────────────────────────────────────────────────
// The delivered-link claim on the launch's initial state
// ──────────────────────────────────────────────────────────────────────────

/**
 * Whether a deep link was DELIVERED through the linking pipeline this
 * launch — the filter passed it (it was not held), so on a cold start it
 * resolved into the container's initial state, or on a warm delivery it
 * dispatched onto the live state. Recorded by linking.ts's filter on the
 * pass path; a held link claims nothing, because its replay is dispatched
 * after the restore runs and lands on top of whatever the restore leaves.
 *
 * Why the navigation-state restore must yield to a delivered link: the
 * container blocks its children until linking resolves, so by the time
 * AppNavigator's restore effect runs, a resolved cold link is ALREADY the
 * container's state. The restore's `resetRoot(savedState)` — gated only on
 * the saved root name matching the initial route — would then replace the
 * deep-linked state with the saved tabs: for an authenticated user with
 * persisted state, every cold link (root-level `product/:id` or tab-nested
 * `category/:id`) silently died between the container mounting and the
 * first 'ready'. The link is the user's intent for THIS launch; the saved
 * state is a convenience from the LAST one. The link wins.
 *
 * Consumed once: the restore takes this decision exactly once per launch,
 * the same released-once grammar the hold's release uses.
 */
let deepLinkDelivered = false;

/**
 * Record that the filter delivered a link (linking.ts's pass path).
 */
export function noteDeepLinkDelivered(): void {
  deepLinkDelivered = true;
}

/**
 * The restore-yield decision, taken once: true when the persisted
 * navigation-state restore must NOT resetRoot because a delivered deep
 * link owns this launch's initial state.
 */
export function consumeNavigationRestoreYield(): boolean {
  const yieldToDeepLink = deepLinkDelivered;
  deepLinkDelivered = false;
  return yieldToDeepLink;
}
