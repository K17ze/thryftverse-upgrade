import type { OnboardingStep } from './stepGraph';

/**
 * The CURRENT first-launch sequence, encoded as data (campaign D1 — the
 * "encode the current sequence as data" deliverable; rendering through the
 * resolver and the byte-identical golden test land in the next rollout step).
 *
 * Transcribed from the shipping screens, not invented — every entry cites
 * the code it mirrors:
 *
 * 1. age_gate → AppNavigator picks 'AgeVerification' as the initial route
 *    whenever isAgeVerified() is false (SecureStore empty on a fresh
 *    install); AgeVerificationScreen.navigateToNextGate() then replaces into
 *    'Onboarding'.
 * 2. welcome → OnboardingScreen's default view ("Get started").
 * 3. push_pre_prompt → OnboardingScreen's pre-prompt view (wave2-C G8,
 *    Snapchat U5): handleContinue() resolves getPushPermissionStatus()
 *    first — a granted status completes onboarding without showing the
 *    panel, and an unreadable status falls through to it via the catch — so
 *    the step runs unless push is already granted.
 * 4. personalisation → finishOnboarding() does
 *    navigation.replace('Personalisation', { fromOnboarding: true }); the
 *    screen's onboarding footer then continues or skips onward.
 * 5. guest_entry → PersonalisationScreen handleContinue/handleSkip does
 *    navigation.replace('MainTabs') — the browse-first exit (AppNavigator's
 *    front-door decision, 2026-12-16): a first-run user enters the guest
 *    tabs (Home + Explore; Inbox/Profile wall or route to sign-in), and
 *    AuthLanding becomes an on-demand destination rather than the door.
 *    (This step used to be `auth_entry`/`AuthLanding` while the front door
 *    walled every unauthenticated user at the auth landing.)
 *
 * Deliberately NOT steps (they exist, but not as pre-run gated steps):
 * - the permission-denied recovery panel is a post-action STATE of the
 *   pre-prompt step (deny → "Continue without" / "Try again" / "Open
 *   Settings"), reached by an in-step outcome, not by a filter;
 * - "Skip" on the welcome view and "Not now" on the pre-prompt are user
 *   actions inside the flow, not graph filters — the graph orders what runs,
 *   not what the user taps.
 *
 * componentKey values are the registry keys the D1 wiring binds to
 * components: route names where a step is a whole route, view identities
 * where a step is a view inside the Onboarding route.
 */
export const DEFAULT_ONBOARDING_STEP_GRAPH: readonly OnboardingStep[] = [
  {
    id: 'age_gate',
    componentKey: 'AgeVerification',
    // Mirrors AppNavigator's needsAgeVerification gate: the age screen is in
    // the first-run path only for a user who has not confirmed 18+ here.
    filters: [{ name: 'ageVerified', operator: 'eq', value: false }],
  },
  {
    id: 'welcome',
    componentKey: 'OnboardingWelcome',
  },
  {
    id: 'push_pre_prompt',
    componentKey: 'OnboardingPushPrePrompt',
    // Mirrors handleContinue(): the pre-prompt is shown unless push is
    // already granted. A missing/unreadable status also lands here —
    // `ne 'granted'` holds for undefined, matching the catch-through.
    filters: [{ name: 'pushPermissionStatus', operator: 'ne', value: 'granted' }],
  },
  {
    id: 'personalisation',
    componentKey: 'Personalisation',
  },
  {
    id: 'guest_entry',
    componentKey: 'MainTabs',
  },
];