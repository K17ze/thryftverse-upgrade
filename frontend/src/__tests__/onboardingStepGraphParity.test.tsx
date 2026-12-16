/**
 * Golden parity — campaign D1 step 2 (.flagship/decisions.md).
 *
 * The OnboardingScreen's internal sequencing now resolves through the
 * bundled step graph instead of hardcoded branching. This test pins that
 * the resolved first-run path is identical to the order it replaced —
 *
 *   welcome → push pre-prompt → personalisation
 *
 * — in the screen's own wiring terms (resolveOnboardingScreenFlow, the seam
 * the screen renders through), that the two runtime drops match today's
 * behavior (the age gate, which AppNavigator owns ahead of the screen, and
 * the pre-prompt, skipped once push is granted — the G8 granted-skip), and
 * that a malformed runtime context or a resolver failure still produces
 * today's order: a first run is never blank.
 *
 * The render-level half of the contract — the pre-prompt sequencing itself —
 * stays owned by onboardingPermissionPrePrompt.test.tsx (G8); this file is
 * the resolution parity the screen's wiring depends on.
 */
import { describe, expect, it, vi } from 'vitest';
import type { StepRuntimeContext } from '../onboarding/stepGraph';

// The resolver the screen's wiring calls is swappable so the escape hatch
// (throw / empty run → today's order) can be pinned. By default it delegates
// to the real pure resolver, so every other assertion in this file runs the
// real resolution.
const { resolveStepGraphMock } = vi.hoisted(() => ({ resolveStepGraphMock: vi.fn() }));

vi.mock('../onboarding/stepGraph', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../onboarding/stepGraph')>();
  resolveStepGraphMock.mockImplementation(actual.resolveStepGraph);
  return {
    ...actual,
    resolveStepGraph: (...args: Parameters<typeof actual.resolveStepGraph>) =>
      resolveStepGraphMock(...args),
  };
});

import { resolveOnboardingScreenFlow } from '../screens/OnboardingScreen';
import { DEFAULT_ONBOARDING_STEP_GRAPH } from '../onboarding/defaultStepGraph';
import { resolveStepGraph } from '../onboarding/stepGraph';

/**
 * A default first-launch context: the values the shipping code observes for
 * a brand-new user — age not yet verified and push permission not yet
 * determined (the same initial state the G8 suite mocks).
 */
const FIRST_LAUNCH_CONTEXT: StepRuntimeContext = {
  ageVerified: false,
  pushPermissionStatus: 'undetermined',
};

/** Today's hardcoded internal order, in the screen's wiring terms. */
const TODAYS_INTERNAL_ORDER = ['welcome', 'push_pre_prompt', 'personalisation'];

describe('onboarding step graph — golden parity (D1 step 2)', () => {
  it('resolves a first-launch context to today\'s order, in the screen\'s wiring terms', () => {
    // The golden line: the walk the screen drives is exactly the order it
    // shipped with before the resolver took over.
    const flow = resolveOnboardingScreenFlow(FIRST_LAUNCH_CONTEXT);
    expect(flow.map((step) => step.id)).toEqual(TODAYS_INTERNAL_ORDER);
    expect(flow.map((step) => step.componentKey)).toEqual([
      'OnboardingWelcome',
      'OnboardingPushPrePrompt',
      'Personalisation',
    ]);

    // The navigation-level gates resolve in the graph itself — data the
    // screen acknowledges, never steps it double-implements.
    const resolution = resolveStepGraph(DEFAULT_ONBOARDING_STEP_GRAPH, FIRST_LAUNCH_CONTEXT);
    expect(resolution.run.map((step) => step.id)).toEqual([
      'age_gate',
      'welcome',
      'push_pre_prompt',
      'personalisation',
      'guest_entry',
    ]);
    expect(resolution.diagnostics).toHaveLength(0);
  });

  it('drops only the age gate once 18+ is verified — a gate the screen never owned', () => {
    // Graph level: the gate step is filtered out of the run, mirroring
    // AppNavigator's needsAgeVerification gate (current behavior).
    const resolution = resolveStepGraph(DEFAULT_ONBOARDING_STEP_GRAPH, {
      ...FIRST_LAUNCH_CONTEXT,
      ageVerified: true,
    });
    expect(resolution.run.map((step) => step.id)).toEqual([
      'welcome',
      'push_pre_prompt',
      'personalisation',
      'guest_entry',
    ]);
    expect(resolution.diagnostics.map((diagnostic) => diagnostic.stepId)).toEqual(['age_gate']);

    // Wiring level: the walk is identical either way — the age gate lives
    // ahead of this screen (AppNavigator picks it as the initial route) and
    // is not double-implemented here.
    expect(
      resolveOnboardingScreenFlow({ ...FIRST_LAUNCH_CONTEXT, ageVerified: true }).map(
        (step) => step.id,
      ),
    ).toEqual(TODAYS_INTERNAL_ORDER);
  });

  it('drops only the pre-prompt once push is granted — today\'s granted skip', () => {
    const resolution = resolveStepGraph(DEFAULT_ONBOARDING_STEP_GRAPH, {
      ...FIRST_LAUNCH_CONTEXT,
      pushPermissionStatus: 'granted',
    });
    expect(resolution.run.map((step) => step.id)).toEqual([
      'age_gate',
      'welcome',
      'personalisation',
      'guest_entry',
    ]);
    expect(resolution.diagnostics.map((diagnostic) => diagnostic.stepId)).toEqual([
      'push_pre_prompt',
    ]);

    // Wiring level: the walk ends after welcome — the screen completes
    // onboarding without interposing the panel, exactly like the old granted
    // branch the G8 suite pins at render level.
    const flow = resolveOnboardingScreenFlow({
      ...FIRST_LAUNCH_CONTEXT,
      pushPermissionStatus: 'granted',
    });
    expect(flow.map((step) => step.id)).toEqual(['welcome', 'personalisation']);
    expect(flow.map((step) => step.componentKey)).toEqual([
      'OnboardingWelcome',
      'Personalisation',
    ]);
  });

  it('keeps the pre-prompt when the push status is unreadable — today\'s catch-through', () => {
    // handleContinue()'s catch leaves the status unknown; `ne 'granted'`
    // holds for a missing status the same way, so the step survives.
    const flow = resolveOnboardingScreenFlow({ ageVerified: false });
    expect(flow.map((step) => step.id)).toEqual(TODAYS_INTERNAL_ORDER);
  });

  it('produces today\'s order for a malformed context — fail-soft, never blank', () => {
    const malformedContexts: readonly unknown[] = [null, undefined, 'garbage', 42, []];
    for (const context of malformedContexts) {
      expect(
        resolveOnboardingScreenFlow(context as StepRuntimeContext).map((step) => step.id),
      ).toEqual(TODAYS_INTERNAL_ORDER);
    }
    // Junk values behave like missing signals: `eq false` fails on a string,
    // `ne 'granted'` holds on a number.
    expect(
      resolveOnboardingScreenFlow({ ageVerified: 'yes', pushPermissionStatus: 7 }).map(
        (step) => step.id,
      ),
    ).toEqual(TODAYS_INTERNAL_ORDER);
  });

  it('falls back to today\'s order when resolution throws — the escape hatch', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    resolveStepGraphMock.mockImplementationOnce(() => {
      throw new Error('resolver exploded');
    });

    const flow = resolveOnboardingScreenFlow(FIRST_LAUNCH_CONTEXT);
    expect(flow.map((step) => step.id)).toEqual(TODAYS_INTERNAL_ORDER);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('falls back to today\'s order when the resolved run is empty — the escape hatch', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    resolveStepGraphMock.mockImplementationOnce(() => ({ run: [], diagnostics: [] }));

    const flow = resolveOnboardingScreenFlow(FIRST_LAUNCH_CONTEXT);
    expect(flow.map((step) => step.id)).toEqual(TODAYS_INTERNAL_ORDER);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('falls back to today\'s order when the run holds only steps this screen does not render — the escape hatch', () => {
    // The third trigger: the resolver succeeds and yields a non-empty run, but
    // every componentKey is one this screen does not bind — an unrenderable
    // run. Returning it would strand the first run on a screen with nothing
    // to render, so the walk must fall back with its own diagnostic — the
    // unrenderable-run branch, distinct from the throw and empty-run warns.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    resolveStepGraphMock.mockImplementationOnce(() => ({
      run: [
        { id: 'style_quiz', componentKey: 'OnboardingStyleQuiz' },
        { id: 'referral_offer', componentKey: 'ReferralBonus' },
      ],
      diagnostics: [],
    }));

    const flow = resolveOnboardingScreenFlow(FIRST_LAUNCH_CONTEXT);
    expect(flow.map((step) => step.id)).toEqual(TODAYS_INTERNAL_ORDER);
    expect(flow.map((step) => step.componentKey)).toEqual([
      'OnboardingWelcome',
      'OnboardingPushPrePrompt',
      'Personalisation',
    ]);
    // The fallback order is the built-in one — the unrenderable keys are
    // gone — and the diagnostic that fired is this screen's unrenderable-run
    // warn, not the throw or empty-run diagnostic.
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('no steps this screen renders');
    warn.mockRestore();
  });
});
