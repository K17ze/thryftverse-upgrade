import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The deep-link gate contracts (navigation/security wave — the two
 * deep-link findings flagged by the routing-contract review).
 *
 * Both fixes exist because of one source-verified mechanism in
 * @react-navigation/native 7.5.1 (useLinking.native → NavigationContainer →
 * BaseNavigationContainer): a resolved cold deep-link state becomes the
 * container's initial state and REPLACES the navigator's initialRouteName
 * entirely. Two consequences, two gates (deepLinkGate.ts):
 *
 *   1. COLD LINKS BYPASS THE ENTRY-GATE CHAIN. On a first run the gate
 *      state is unresolved by construction — the container blocks its
 *      children until linking resolves, so AppNavigator's age/onboarding
 *      checks cannot have run yet — and a cold link lands a first-run minor
 *      straight on the linked screen. Fix: linking.ts's `filter` holds every
 *      deep link while the chain is unresolved (fail-closed default, settled
 *      by the App.tsx bootstrap before the container mounts); AppNavigator's
 *      release effect replays the held link when the root reaches MainTabs.
 *
 *   2. GUEST LINKS TO AUTH-REQUIRED PATHS LAND INSIDE THOSE SCREENS.
 *      useDeepLinkAuth queues a post-login replay but the resolution still
 *      happens — a guest on `wallet`/`me`/`inbox` hits the screen's internals
 *      (a 401 or a half-state). Fix: linking.ts's `getStateFromPath` resolves
 *      a guest's auth-required deep link to AuthLanding instead; the queue
 *      (unchanged) carries the destination through login.
 *
 * The gates are locked here in the two grammars this family uses: the pure
 * decisions are exercised behaviourally against the real modules (the
 * linking harness stubs @react-navigation/core, so the guest redirect is
 * observable without a renderer), and the wiring — who settles the hold, who
 * releases it, who reads the shared path set — is pinned by source reading,
 * matching linking/navigationStackTaxonomy/guestBrowseEntryContract.
 *
 * Wave 70 added a third lock family to the same mechanism: the container's
 * initial state being deep-link-owned also means the navigation-state
 * restore (AppNavigator) must not resetRoot over it. The filter's pass path
 * records the delivery (deepLinkGate's claim) and the restore consumes the
 * yield before resetRoot — locked behaviourally below and pinned in the
 * wiring block.
 */

// expo-linking resolves to the harness (vitest.config.ts alias): openURL is
// the recorded replay channel, so the held-link replay is observable here.
import { openURL } from 'expo-linking';
import { linking } from '../navigation/linking';
import {
  consumeNavigationRestoreYield,
  isAppDeepLink,
  isAuthRequiredDeepLinkPath,
  isEntryGateHoldActive,
  releaseEntryGateHold,
  setEntryGateHold,
  shouldGateAuthRequiredDeepLink,
} from '../navigation/deepLinkGate';
import { useStore } from '../store/useStore';

const SRC = join(__dirname, '..');
const read = (file: string): string => readFileSync(join(SRC, file), 'utf8');

// The parser's options bag — the harness stub never reads it; the type
// requires a screens map.
const OPTIONS = { screens: {} } as const;

describe('the auth-required deep-link path set', () => {
  it.each([
    // Marketplace account surfaces.
    ['me'],
    ['inbox'],
    ['chat/conv_1'],
    // Orders & every money surface — including the exchange/send gaps this
    // wave closed (backend fxWallet/transfers routes are not public).
    ['wallet'],
    ['wallet/exchange'],
    ['wallet/send'],
    ['wallet/bank-account'],
    ['orders'],
    ['order/order_1'],
    ['checkout/item_1'],
    // Co-Own account records (the discovery surfaces stay public — below).
    ['portfolio'],
    ['co-own/orders'],
    ['co-own/statements'],
    ['co-own/issuances'],
    ['co-own/recurring'],
    // Account-bound auction + saved search + settings family.
    ['auctions/my-bids'],
    ['saved-searches'],
    ['settings'],
    ['account-security/recovery/case_1'],
    // The moodboard editor: first segment public, deeper form account-bound.
    ['moodboards/moodboard_1'],
  ])('marks %s as auth-required', (path) => {
    expect(isAuthRequiredDeepLinkPath(path)).toBe(true);
  });

  it.each([
    // The browse-first set: product/auction/look links must resolve for
    // guests (the task's hard constraint), plus the discovery surfaces the
    // backend serves anonymously.
    ['product/item_1'],
    ['item/item_1'],
    ['auctions'],
    ['auction/auction_1'],
    ['looks/look_1'],
    ['user/user_1'],
    ['u/user_1'],
    ['user-resolve/alice'],
    ['seller/seller_1/reviews'],
    ['co-own'],
    ['asset/asset_1'],
    ['asset/asset_1/due-diligence'],
    ['leaderboard'],
    ['galleria'],
    ['galleria/collections/collection_1'],
    ['galleria/editorials/editorial_1'],
    ['moodboards'],
    ['search'],
    ['home'],
    ['explore'],
    ['category/category_1'],
    ['live'],
    ['live/session_1'],
    // Token-authenticated auth flows — openable without a session.
    ['auth/reset-password'],
    ['auth/verify-email'],
  ])('leaves %s public for guests', (path) => {
    expect(isAuthRequiredDeepLinkPath(path)).toBe(false);
  });

  it('strips the query string before matching', () => {
    expect(isAuthRequiredDeepLinkPath('wallet?token=abc')).toBe(true);
    expect(isAuthRequiredDeepLinkPath('product/item_1?ref=share')).toBe(false);
  });

  it('only recognises our own URLs as app deep links', () => {
    expect(isAppDeepLink('thryftverse://wallet')).toBe(true);
    expect(isAppDeepLink('https://thryftverse.com/wallet')).toBe(true);
    expect(isAppDeepLink('https://www.thryftverse.com/wallet')).toBe(true);
    expect(isAppDeepLink('https://example.com/wallet')).toBe(false);
  });
});

describe('the guest auth-required redirect at the linking layer', () => {
  // The store default is the guest posture; the authenticated case flips it.
  afterEach(() => {
    useStore.setState({ isAuthenticated: false, currentUser: null });
  });

  it('resolves a guest auth-required deep link to AuthLanding, not the screen', () => {
    expect(useStore.getState().isAuthenticated).toBe(false);
    expect(linking.getStateFromPath?.('wallet', OPTIONS)).toEqual({
      routes: [{ name: 'AuthLanding' }],
    });
    expect(linking.getStateFromPath?.('me', OPTIONS)).toEqual({
      routes: [{ name: 'AuthLanding' }],
    });
  });

  it('composes with the legacy rewrites — wallet/activity is still gated', () => {
    expect(linking.getStateFromPath?.('wallet/activity', OPTIONS)).toEqual({
      routes: [{ name: 'AuthLanding' }],
    });
  });

  it('leaves public deep links on the real parser for guests', () => {
    // The harness stubs the default parser; the lock is that the guest
    // redirect did NOT swallow the link — it fell through to parsing.
    const state = linking.getStateFromPath?.('product/item_1', OPTIONS);
    expect(state).not.toEqual({ routes: [{ name: 'AuthLanding' }] });
  });

  it('does not gate authenticated users', () => {
    useStore.setState({ isAuthenticated: true });
    expect(shouldGateAuthRequiredDeepLink('wallet')).toBe(false);
    expect(linking.getStateFromPath?.('wallet', OPTIONS)).not.toEqual({
      routes: [{ name: 'AuthLanding' }],
    });
  });
});

describe('the entry-gate hold on cold deep links', () => {
  beforeEach(() => {
    vi.mocked(openURL).mockClear();
  });

  it('starts fail-closed — the hold is active until the bootstrap settles it', () => {
    // The module default, before any setter in this file runs. Locked here
    // first so no earlier test can have mutated it, and re-locked against
    // the source below.
    expect(isEntryGateHoldActive()).toBe(true);
  });

  it('refuses a deep link while the hold is active', () => {
    setEntryGateHold(true);
    // false = React Navigation will not resolve this URL — the container
    // seeds nothing, so initialRouteName (the gate chain) governs.
    expect(linking.filter?.('thryftverse://product/item_1')).toBe(false);
    expect(linking.filter?.('thryftverse://wallet')).toBe(false);
  });

  it('passes deep links once the hold is released', () => {
    setEntryGateHold(false);
    expect(linking.filter?.('thryftverse://product/item_1')).toBe(true);
    expect(linking.filter?.('thryftverse://wallet')).toBe(true);
  });

  it('replays the held link when the hold is released', () => {
    setEntryGateHold(true);
    expect(linking.filter?.('thryftverse://product/item_1')).toBe(false);
    // The capture is observable only through the replay — last intent wins.
    releaseEntryGateHold();
    expect(openURL).toHaveBeenCalledTimes(1);
    expect(openURL).toHaveBeenCalledWith('thryftverse://product/item_1');
    expect(isEntryGateHoldActive()).toBe(false);
  });

  it('releases without a replay when nothing was held', () => {
    setEntryGateHold(true);
    releaseEntryGateHold();
    expect(openURL).not.toHaveBeenCalled();
    expect(isEntryGateHoldActive()).toBe(false);
  });

  it('never captures group invites — App.tsx owns those even mid-gate', () => {
    setEntryGateHold(true);
    expect(linking.filter?.('thryftverse://group-invite/token123')).toBe(false);
    releaseEntryGateHold();
    expect(openURL).not.toHaveBeenCalled();
  });
});

describe('the navigation-state restore yields to a delivered deep link', () => {
  // The claim is module state shared with the hold locks above: those tests
  // pass links through the filter, which claims the yield. Drain the
  // pending claim so each lock here starts from a clean gate (the module is
  // a per-launch singleton across this file, and a boolean holds at most
  // one pending claim).
  beforeEach(() => {
    consumeNavigationRestoreYield();
  });

  it('a resolved tab-nested cold link survives the restore for an authed user with saved state', () => {
    // The authenticated returning member: the bootstrap settled the hold
    // inactive (gates cleared) before the container mounted, so the cold
    // tab-nested link resolves through the filter into the container's
    // initial state instead of being held. The container blocks its
    // children until linking resolves, so this state is already in place
    // when AppNavigator's restore effect runs.
    setEntryGateHold(false);
    expect(linking.filter?.('thryftverse://category/category_1')).toBe(true);

    // The restore's decision, in the shape AppNavigator takes it (the
    // wiring is pinned by the source lock in the block below): a saved
    // state exists whose root matches the initial route — the one
    // condition under which resetRoot fires — and the gate's claim is what
    // stands between it and the linked route.
    const savedState = { routes: [{ name: 'MainTabs' }] };
    const initialRoute = 'MainTabs';
    const rootMatches = savedState.routes[0].name === initialRoute;
    const resetsRoot = rootMatches && !consumeNavigationRestoreYield();
    expect(resetsRoot).toBe(false);
  });

  it('a held link claims nothing — its replay is dispatched after the restore', () => {
    // The held ordering is the opposite: the release effect runs after the
    // restore effect in the same commit, and the OS re-delivery lands even
    // later — the replay lands ON TOP of whatever the restore left, so a
    // held link must not suppress the restore.
    setEntryGateHold(true);
    expect(linking.filter?.('thryftverse://category/category_1')).toBe(false);
    expect(consumeNavigationRestoreYield()).toBe(false);
    releaseEntryGateHold();
  });

  it('the yield is taken once — a second decision finds nothing to yield to', () => {
    setEntryGateHold(false);
    expect(linking.filter?.('thryftverse://product/item_1')).toBe(true);
    expect(consumeNavigationRestoreYield()).toBe(true);
    expect(consumeNavigationRestoreYield()).toBe(false);
  });

  it('group invites never claim the yield — App.tsx owns those', () => {
    setEntryGateHold(false);
    expect(linking.filter?.('thryftverse://group-invite/token123')).toBe(false);
    expect(consumeNavigationRestoreYield()).toBe(false);
  });
});

describe('the gate wiring stays pinned', () => {
  it('App.tsx settles the hold before the navigation container can mount', () => {
    const app = readFileSync(join(SRC, '..', 'App.tsx'), 'utf8');
    // The gate pre-read feeds the settle ...
    expect(app).toContain('isAgeVerified()');
    expect(app).toContain('isOnboardingComplete()');
    expect(app).toContain('biometricLoginPending');
    // ... and the settle runs BEFORE the navigator is handed to the
    // container — the container's linking resolves the cold URL at mount,
    // so anything later is too late to influence it.
    const settleIndex = app.indexOf('setEntryGateHold(');
    const navigatorIndex = app.indexOf("require('./src/navigation/AppNavigator')");
    expect(settleIndex).toBeGreaterThan(-1);
    expect(navigatorIndex).toBeGreaterThan(-1);
    expect(settleIndex).toBeLessThan(navigatorIndex);
  });

  it('AppNavigator releases the hold when the root reaches MainTabs', () => {
    const navigator = read('navigation/AppNavigator.tsx');
    expect(navigator).toContain("releaseEntryGateHold()");
    expect(navigator).toMatch(/rootName !== 'MainTabs'/);
    // The routing contract's stale claim is gone — the comment now describes
    // the hold instead of deferring it.
    expect(navigator).not.toContain('Known pre-existing gap');
    expect(navigator).toContain('BROWSE-FIRST FRONT DOOR');
  });

  it('useDeepLinkAuth reads the shared path set and keeps its replay', () => {
    const hook = read('hooks/useDeepLinkAuth.ts');
    expect(hook).toContain("from '../navigation/deepLinkGate'");
    // The local duplicate is gone — one source of truth for the set.
    expect(hook).not.toContain('AUTH_REQUIRED_DEEP_LINK_ROUTES');
    expect(hook).not.toContain('function isAuthRequiredPath');
    // The post-login replay mechanism is intact (extended, not rebuilt).
    expect(hook).toContain('Linking.openURL(destination.url)');
  });

  it('linking.ts holds after the group-invite exclusion and redirects at the parser', () => {
    const config = read('navigation/linking.ts');
    // Order matters: group invites own themselves (App.tsx joins them) and
    // must never be captured by the deep-link hold.
    const groupInviteIndex = config.indexOf('group-invite');
    const holdIndex = config.indexOf('isEntryGateHoldActive()');
    expect(groupInviteIndex).toBeGreaterThan(-1);
    expect(holdIndex).toBeGreaterThan(groupInviteIndex);
    // The guest redirect resolves to AuthLanding — never the screen.
    expect(config).toContain('shouldGateAuthRequiredDeepLink(rewritten)');
    expect(config).toContain("{ routes: [{ name: 'AuthLanding' }] }");
  });

  it('the hold module defaults to fail-closed in source', () => {
    const gate = read('navigation/deepLinkGate.ts');
    expect(gate).toMatch(/let entryGateHoldActive = true;/);
    // The replay re-enters the linking pipeline through the OS — the same
    // grammar useDeepLinkAuth uses after login.
    expect(gate).toContain('Linking.openURL(held)');
  });

  it('AppNavigator\'s restore consults the gate\'s claim before resetRoot', () => {
    const navigator = read('navigation/AppNavigator.tsx');
    // The ordering pin for the behavioural locks above: the consume guards
    // the exact resetRoot call, inside the restore closure — a delivered
    // cold link owns the initial state, and the persisted-state restore
    // must yield instead of clobbering the linked route back to tabs.
    const restoreIndex = navigator.indexOf('const restore = () =>');
    const yieldIndex = navigator.indexOf('consumeNavigationRestoreYield()');
    const resetIndex = navigator.indexOf('resetRoot(savedState)');
    expect(restoreIndex).toBeGreaterThan(-1);
    expect(yieldIndex).toBeGreaterThan(restoreIndex);
    expect(resetIndex).toBeGreaterThan(yieldIndex);
  });

  it('linking.ts records the delivery on the filter pass path only', () => {
    const config = read('navigation/linking.ts');
    // The recording sits after the hold check — a held link claims nothing,
    // because its replay is dispatched after the restore runs.
    const holdIndex = config.indexOf('holdDeepLink(url)');
    const noteIndex = config.indexOf('noteDeepLinkDelivered()');
    expect(holdIndex).toBeGreaterThan(-1);
    expect(noteIndex).toBeGreaterThan(holdIndex);
  });
});
