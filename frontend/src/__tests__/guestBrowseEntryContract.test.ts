import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The guest browse-first front door (product decision — Option A of the
 * onboarding research, 2026-12-16, documented inline in AppNavigator).
 *
 * The app shipped a complete guest architecture — gated tabs (Home +
 * Explore only), the "Browsing as guest" header, six signup-wall action
 * gates, guest-aware Home rails, and a backend that serves anonymous
 * discovery — behind a wall at the door: every unauthenticated user was
 * routed to AuthLanding, so none of that machinery could ever run. This
 * contract pins the wiring that makes it live, in the source-reading
 * grammar the repository's navigation/linking families use:
 *
 *   1. The cold-start route: gates-cleared unauthenticated users land on
 *      the guest MainTabs — and the age gate keeps ABSOLUTE precedence
 *      (legal requirement first; the guest entry never skips it).
 *   2. The onboarding exit: Personalisation's footer continues or skips
 *      into the guest MainTabs (replace), not into AuthLanding.
 *   3. The age gate's own next-gate contract matches the cold start.
 *   4. AuthLanding — no longer the door — carries a quiet "Browse without
 *      an account" text-tier entry back into the tabs, so the screen can
 *      never trap a user who does not want to sign in.
 *   5. The guest grammar itself stays honest: gated tabs, the guest
 *      header, and the wall actions are still wired (this test fails if
 *      the machinery this decision depends on is removed).
 */

const SRC = join(__dirname, '..');
const read = (file: string): string => readFileSync(join(SRC, file), 'utf8');

describe('the cold-start front door routes guests to the guest MainTabs', () => {
  const navigator = read('navigation/AppNavigator.tsx');

  it('routes gates-cleared unauthenticated users to MainTabs, not AuthLanding', () => {
    // The initialRoute expression: age gate first, then onboarding, then
    // biometric (authenticated only), then MainTabs for everyone else —
    // authenticated OR guest.
    expect(navigator).toMatch(
      /needsAgeVerification\s*\?\s*'AgeVerification'\s*:\s*needsOnboarding\s*\?\s*'Onboarding'\s*:\s*isAuthenticated\s*&&\s*biometricLoginPending\s*\?\s*'BiometricLogin'\s*:\s*'MainTabs'/,
    );
    // The old wall is gone: the unauthenticated branch no longer resolves
    // to AuthLanding as the initial route.
    expect(navigator).not.toMatch(/:\s*'AuthLanding'\s*;/);
  });

  it('keeps the age gate ahead of the guest entry — legal requirement first', () => {
    // needsAgeVerification is the FIRST condition; nothing about being a
    // guest or having finished onboarding can outrank it.
    const initialRouteIndex = navigator.indexOf('const initialRoute');
    expect(initialRouteIndex).toBeGreaterThan(-1);
    const expression = navigator.slice(initialRouteIndex, initialRouteIndex + 400);
    expect(expression.indexOf("'AgeVerification'")).toBeLessThan(expression.indexOf("'MainTabs'"));
    // The gate is still checked asynchronously before the navigator
    // renders — the decision comment must not have removed the checks.
    expect(navigator).toContain('isAgeVerified()');
    expect(navigator).toContain('if (!ageCheckChecked || !onboardingChecked)');
  });

  it('documents the decision inline where the routing is decided', () => {
    expect(navigator).toContain('BROWSE-FIRST FRONT DOOR');
    expect(navigator).toContain('Option A');
  });
});

describe('the onboarding exit lands guests on the guest MainTabs', () => {
  const personalisation = read('screens/PersonalisationScreen.tsx');

  it('continues and skip both replace into MainTabs', () => {
    // Both footer actions share the browse-first exit; replace() keeps the
    // onboarding screens out of the stack under the app.
    const replaces = personalisation.match(/navigation\.replace\('MainTabs'\)/g) ?? [];
    expect(replaces).toHaveLength(2);
    expect(personalisation).not.toMatch(/navigation\.replace\('AuthLanding'\)/);
  });

  it('only the onboarding footer uses the exit — the deep-linked screen keeps its own back', () => {
    // Personalisation outside onboarding (fromOnboarding=false) renders no
    // footer; the exit handlers are footer-only.
    expect(personalisation).toContain('fromOnboarding && (');
  });
});

describe('the age gate next-gate matches the cold-start contract', () => {
  const ageGate = read('screens/AgeVerificationScreen.tsx');

  it('replaces into MainTabs for every gates-cleared user, guest or not', () => {
    expect(ageGate).toMatch(/navigation\.replace\('MainTabs'\)/);
    // The unauthenticated branch no longer diverts to AuthLanding.
    expect(ageGate).not.toMatch(/navigation\.replace\('AuthLanding'\)/);
  });
});

describe('AuthLanding is no longer the door and never traps', () => {
  const landing = read('screens/AuthLandingScreen.tsx');

  it('carries a quiet Browse-without-an-account entry into the guest tabs', () => {
    // The escape hatch: same text-link grammar as "Log in" (textLinkBtn),
    // placed after it and before the legal line — it must not compete
    // with the sign-in actions.
    expect(landing).toContain("t('landing.browseGuest')");
    expect(landing).toContain("t('landing.browseGuestHint')");
    const browseIndex = landing.indexOf("t('landing.browseGuest')");
    const legalIndex = landing.indexOf('styles.termsText');
    const loginIndex = landing.indexOf("t('signIn.loginExisting')");
    expect(loginIndex).toBeLessThan(browseIndex);
    expect(browseIndex).toBeLessThan(legalIndex);
    // Quiet tier: the textLinkBtn style, not a filled capsule.
    const entryBlock = landing.slice(browseIndex - 400, browseIndex + 200);
    expect(entryBlock).toContain('styles.textLinkBtn');
    expect(entryBlock).toContain("navigation.navigate('MainTabs')");
  });

  it('the copy exists in the catalogue (additive en key)', () => {
    const catalogue = JSON.parse(
      readFileSync(join(SRC, 'i18n/locales/en.json'), 'utf8'),
    ) as { auth: { landing: Record<string, string> } };
    expect(typeof catalogue.auth.landing.browseGuest).toBe('string');
    expect(catalogue.auth.landing.browseGuest.length).toBeGreaterThan(0);
    expect(typeof catalogue.auth.landing.browseGuestHint).toBe('string');
  });
});

describe('the guest machinery this decision depends on stays wired', () => {
  it('TabNavigator still gates the tabs for guests (Home + Explore only)', () => {
    const tabs = read('navigation/TabNavigator.tsx');
    expect(tabs).toContain("isGuest ? ['Home', 'Explore']");
    expect(tabs).toContain("isGuest ? new Set(['Inbox', 'Profile'])");
  });

  it('the guest header label stays truthful and routes to sign-in', () => {
    const header = read('components/home/HomeHeader.tsx');
    expect(header).toContain("t('header.guestLabel')");
    expect(header).toMatch(/navigation\.navigate\('AuthLanding'\)/);
  });

  it('the signup wall still gates the account-bound actions', () => {
    const wall = read('hooks/useSignupWall.tsx');
    expect(wall).toContain('requireAuth');
    // The six wired actions the research verified.
    for (const action of [
      'save_item',
      'follow_seller',
      'message_seller',
      'place_bid',
      'purchase',
      'create_listing',
    ]) {
      expect(wall).toContain(`'${action}'`);
    }
  });

  it('the backend still serves anonymous discovery the guest tabs render', () => {
    // The guest front door is only honest if the API answers guests — the
    // public route list is the contract this app relies on.
    const index = readFileSync(join(SRC, '..', '..', 'backend/api/src/index.ts'), 'utf8');
    expect(index).toContain("'GET /listings'");
    // The home feed is public via the conditional branch (optional auth),
    // not the fixed-route set.
    expect(index).toContain("path === '/feed/home'");
  });
});