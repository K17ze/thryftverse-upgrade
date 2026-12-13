/**
 * Unit tests for the declarative onboarding step graph (campaign D1).
 *
 * Covers the mechanism contract extracted from TikTok's shipped
 * nuj_flow.json (REA evidence 2026-12-12, U1): filter operators, fallbacks,
 * fail-soft handling of unknown component keys and malformed filters, graph
 * ordering, deterministic reduced evaluation — and the D1 acceptance line:
 * the default graph resolves to exactly today's first-launch screen order
 * for a default first-launch context.
 */
import { describe, expect, it } from 'vitest';
import { resolveStepGraph } from './stepGraph';
import type {
  OnboardingStep,
  StepFilter,
  StepFilterOperator,
  StepFilterValue,
  StepRuntimeContext,
} from './stepGraph';
import { DEFAULT_ONBOARDING_STEP_GRAPH } from './defaultStepGraph';

/**
 * A default first-launch context: the values the shipping code observes for
 * a brand-new user — age not yet verified (SecureStore empty, the
 * isAgeVerified() AppNavigator gates on) and push permission not yet
 * determined (the state getPushPermissionStatus() reports before the OS
 * dialog is ever shown — the same initial state wave2-C G8's test mocks).
 */
const FIRST_LAUNCH_CONTEXT: StepRuntimeContext = {
  ageVerified: false,
  pushPermissionStatus: 'undetermined',
};

function step(overrides: Partial<OnboardingStep> = {}): OnboardingStep {
  return { id: 's', componentKey: 'Component', ...overrides };
}

describe('resolveStepGraph — filter operators', () => {
  const context: StepRuntimeContext = {
    ageVerified: false,
    pushPermissionStatus: 'undetermined',
    storeRegion: 'FR',
  };

  it('eq holds when the context value equals the filter value', () => {
    const steps = [step({ filters: [{ name: 'ageVerified', operator: 'eq', value: false }] })];
    const resolution = resolveStepGraph(steps, context);
    expect(resolution.run).toHaveLength(1);
    expect(resolution.diagnostics).toHaveLength(0);
  });

  it('eq fails — and skips with a diagnostic — when the context value differs', () => {
    const steps = [step({ filters: [{ name: 'ageVerified', operator: 'eq', value: true }] })];
    const resolution = resolveStepGraph(steps, context);
    expect(resolution.run).toHaveLength(0);
    expect(resolution.diagnostics).toEqual([
      expect.objectContaining({
        stepId: 's',
        reason: 'filtered_out',
        detail: expect.stringContaining('ageVerified eq true'),
      }),
    ]);
  });

  it('ne holds when the context value differs and fails when equal', () => {
    const runCount = (pushPermissionStatus: unknown) =>
      resolveStepGraph(
        [step({ filters: [{ name: 'pushPermissionStatus', operator: 'ne', value: 'granted' }] })],
        { pushPermissionStatus },
      ).run.length;
    expect(runCount('undetermined')).toBe(1);
    expect(runCount('granted')).toBe(0);
  });

  it('in holds for array membership and fails otherwise', () => {
    const steps = [
      step({ filters: [{ name: 'storeRegion', operator: 'in', value: ['FR', 'DE', 'IT'] }] }),
    ];
    expect(resolveStepGraph(steps, context).run).toHaveLength(1);
    expect(resolveStepGraph(steps, { storeRegion: 'US' }).run).toHaveLength(0);
  });

  it('in accepts the comma-separated wire shape nuj_flow.json uses', () => {
    const steps = [
      step({ filters: [{ name: 'storeRegion', operator: 'in', value: 'FR,DE, IT' }] }),
    ];
    expect(resolveStepGraph(steps, context).run).toHaveLength(1);
    expect(resolveStepGraph(steps, { storeRegion: 'US' }).run).toHaveLength(0);
  });

  it('not_in holds outside the list and fails inside it', () => {
    const steps = [
      step({ filters: [{ name: 'storeRegion', operator: 'not_in', value: ['FR', 'DE'] }] }),
    ];
    expect(resolveStepGraph(steps, context).run).toHaveLength(0); // FR is in the list
    expect(resolveStepGraph(steps, { storeRegion: 'US' }).run).toHaveLength(1);
  });

  it('treats a missing or non-string context value as not a member', () => {
    const inSteps = [step({ filters: [{ name: 'storeRegion', operator: 'in', value: ['FR'] }] })];
    const notInSteps = [
      step({ filters: [{ name: 'storeRegion', operator: 'not_in', value: ['FR'] }] }),
    ];
    expect(resolveStepGraph(inSteps, {}).run).toHaveLength(0); // key absent → not a member
    expect(resolveStepGraph(notInSteps, {}).run).toHaveLength(1); // not a member → holds
    expect(resolveStepGraph(notInSteps, { storeRegion: 42 }).run).toHaveLength(1);
  });

  it('requires every filter to hold (AND semantics)', () => {
    const steps = [
      step({
        filters: [
          { name: 'ageVerified', operator: 'eq', value: false },
          { name: 'storeRegion', operator: 'in', value: ['FR', 'DE'] },
        ],
      }),
    ];
    expect(resolveStepGraph(steps, context).run).toHaveLength(1);
    expect(resolveStepGraph(steps, { ...context, storeRegion: 'US' }).run).toHaveLength(0);
  });
});

describe('resolveStepGraph — fallbacks', () => {
  it('skips a step whose filters fail, with the default skip fallback', () => {
    const steps = [
      step({ id: 'gated', filters: [{ name: 'ageVerified', operator: 'eq', value: true }] }),
    ];
    const resolution = resolveStepGraph(steps, { ageVerified: false });
    expect(resolution.run).toHaveLength(0);
    expect(resolution.diagnostics).toEqual([
      expect.objectContaining({
        stepId: 'gated',
        reason: 'filtered_out',
        detail: expect.stringContaining('fallback "skip" applied'),
      }),
    ]);
  });

  it('honours an explicit skip fallback', () => {
    const steps = [
      step({
        id: 'gated',
        filters: [{ name: 'ageVerified', operator: 'eq', value: true }],
        fallbackResult: 'skip',
      }),
    ];
    const resolution = resolveStepGraph(steps, { ageVerified: false });
    expect(resolution.run).toHaveLength(0);
    expect(resolution.diagnostics.map((d) => d.reason)).toEqual(['filtered_out']);
  });

  it('honours a run fallback — a failed filter does not drop the step', () => {
    const steps = [
      step({
        id: 'gated',
        filters: [{ name: 'ageVerified', operator: 'eq', value: true }],
        fallbackResult: 'run',
      }),
    ];
    const resolution = resolveStepGraph(steps, { ageVerified: false });
    expect(resolution.run.map((s) => s.id)).toEqual(['gated']);
    expect(resolution.diagnostics).toHaveLength(0);
  });

  it('treats an unknown fallbackResult as skip (fail-closed on junk)', () => {
    const steps = [
      step({
        id: 'gated',
        filters: [{ name: 'ageVerified', operator: 'eq', value: true }],
        fallbackResult: 'RUN' as unknown as OnboardingStep['fallbackResult'],
      }),
    ];
    expect(resolveStepGraph(steps, { ageVerified: false }).run).toHaveLength(0);
  });
});

describe('resolveStepGraph — fail-soft on unknown keys and malformed input', () => {
  it('skips a step whose componentKey is not registered, without throwing', () => {
    const steps = [step({ id: 'welcome', componentKey: 'OnboardingWelcome' })];
    const resolution = resolveStepGraph(steps, {}, {
      knownComponentKeys: new Set(['AgeVerification']),
    });
    expect(resolution.run).toHaveLength(0);
    expect(resolution.diagnostics).toEqual([
      expect.objectContaining({ stepId: 'welcome', reason: 'unknown_component' }),
    ]);
  });

  it('runs every step when no known-component registry is provided', () => {
    const steps = [step({ componentKey: 'Whatever' })];
    expect(resolveStepGraph(steps, {}).run).toHaveLength(1);
  });

  it('skips a step with an unknown filter operator', () => {
    const steps = [
      step({
        filters: [
          { name: 'ageVerified', operator: 'gt' as unknown as StepFilterOperator, value: 18 },
        ],
      }),
    ];
    const resolution = resolveStepGraph(steps, { ageVerified: false });
    expect(resolution.run).toHaveLength(0);
    expect(resolution.diagnostics).toEqual([
      expect.objectContaining({ reason: 'malformed_filter' }),
    ]);
  });

  it('skips steps with malformed filters (missing value, bad operator, non-list value, non-object)', () => {
    const steps: readonly OnboardingStep[] = [
      { id: 'a', componentKey: 'A', filters: [{ name: 'x', operator: 'eq', value: undefined as unknown as StepFilterValue }] },
      { id: 'b', componentKey: 'B', filters: [{ name: 'x', operator: 'nope' as unknown as StepFilterOperator, value: 1 }] },
      { id: 'c', componentKey: 'C', filters: [{ name: 'x', operator: 'in', value: 42 as unknown as StepFilterValue }] },
      { id: 'd', componentKey: 'D', filters: ['not-a-filter' as unknown as StepFilter] },
    ];
    const resolution = resolveStepGraph(steps, { x: 1 });
    expect(resolution.run).toHaveLength(0);
    expect(resolution.diagnostics).toHaveLength(4);
    expect(resolution.diagnostics.every((d) => d.reason === 'malformed_filter')).toBe(true);
  });

  it('skips a step whose filters field is not an array', () => {
    const steps = [
      { id: 'a', componentKey: 'A', filters: 'ageVerified' as unknown as StepFilter[] },
    ];
    const resolution = resolveStepGraph(steps, {});
    expect(resolution.run).toHaveLength(0);
    expect(resolution.diagnostics.map((d) => d.reason)).toEqual(['malformed_filter']);
  });

  it('skips malformed steps and duplicate ids without throwing', () => {
    const steps: readonly OnboardingStep[] = [
      null as unknown as OnboardingStep, // not an object
      { id: 'dup', componentKey: 'A' }, // first copy — runs
      { id: 'dup', componentKey: 'A' }, // second copy — duplicate
      { id: '', componentKey: 'B' }, // missing id
      { id: 'noKey', componentKey: '' }, // missing componentKey
      { id: 'fine', componentKey: 'C' }, // runs
    ];
    const resolution = resolveStepGraph(steps, {});
    expect(resolution.run.map((s) => s.id)).toEqual(['dup', 'fine']);
    expect(resolution.diagnostics.map((d) => d.reason)).toEqual([
      'malformed_step',
      'duplicate_step_id',
      'malformed_step',
      'malformed_step',
    ]);
  });

  it('returns an empty resolution for a non-array graph instead of throwing', () => {
    const resolution = resolveStepGraph(null as unknown as readonly OnboardingStep[], {});
    expect(resolution.run).toHaveLength(0);
    expect(resolution.diagnostics).toHaveLength(1);
    expect(resolution.diagnostics[0].reason).toBe('malformed_step');
  });

  it('treats a missing runtime context as empty and never throws', () => {
    const steps = [step({ filters: [{ name: 'ageVerified', operator: 'eq', value: false }] })];
    const resolution = resolveStepGraph(steps, undefined as unknown as StepRuntimeContext);
    // undefined !== false → the filter does not hold → the step is skipped.
    expect(resolution.run).toHaveLength(0);
  });
});

describe('resolveStepGraph — ordering', () => {
  it('preserves graph order when middle steps are filtered out', () => {
    const steps = [
      step({ id: 'one', componentKey: 'One' }),
      step({ id: 'two', componentKey: 'Two', filters: [{ name: 'flag', operator: 'eq', value: false }] }),
      step({ id: 'three', componentKey: 'Three' }),
      step({ id: 'four', componentKey: 'Four', filters: [{ name: 'flag', operator: 'ne', value: true }] }),
      step({ id: 'five', componentKey: 'Five' }),
    ];
    const resolution = resolveStepGraph(steps, { flag: true });
    expect(resolution.run.map((s) => s.id)).toEqual(['one', 'three', 'five']);
    expect(resolution.diagnostics.map((d) => d.stepId)).toEqual(['two', 'four']);
  });
});

describe('resolveStepGraph — deterministic, reduced evaluation', () => {
  const steps: readonly OnboardingStep[] = [
    step({ id: 'a', componentKey: 'A', filters: [{ name: 'flag', operator: 'eq', value: true }] }),
    step({ id: 'b', componentKey: 'B', filters: [{ name: 'other', operator: 'eq', value: 1 }] }),
    step({ id: 'c', componentKey: 'C' }),
  ];
  const context: StepRuntimeContext = { flag: true };

  it('yields the same result for the same input (pure, clock-free)', () => {
    const first = resolveStepGraph(steps, context);
    const second = resolveStepGraph(steps, context);
    expect(second).toEqual(first);
  });

  it('does not mutate its inputs and keeps the step references it selected', () => {
    const snapshot = JSON.stringify(steps);
    const resolution = resolveStepGraph(steps, context);
    expect(JSON.stringify(steps)).toBe(snapshot);
    expect(resolution.run[0]).toBe(steps[0]);
    expect(resolution.run[1]).toBe(steps[2]);
  });

  it('short-circuits at the first failing filter (reduced work, first-fault diagnostic)', () => {
    const twoFaults: readonly OnboardingStep[] = [
      step({
        id: 'x',
        componentKey: 'X',
        filters: [
          { name: 'flag', operator: 'eq', value: true }, // holds
          { name: 'other', operator: 'eq', value: 1 }, // fails — the named fault
          { name: 'third', operator: 'eq', value: 2 }, // never evaluated
        ],
      }),
    ];
    const resolution = resolveStepGraph(twoFaults, context);
    expect(resolution.run).toHaveLength(0);
    expect(resolution.diagnostics).toEqual([
      expect.objectContaining({
        detail: expect.stringContaining('other eq 1'),
      }),
    ]);
  });

  it('validates every filter shape before evaluating holds (two-pass order)', () => {
    // The first filter would fail the step on its own, but the second is
    // malformed — shape validation runs first, so the diagnostic is
    // malformed_filter, not filtered_out.
    const mixed: readonly OnboardingStep[] = [
      step({
        id: 'x',
        componentKey: 'X',
        filters: [
          { name: 'flag', operator: 'eq', value: false },
          { name: 'other', operator: 'bogus' as unknown as StepFilterOperator, value: 1 },
        ],
      }),
    ];
    const resolution = resolveStepGraph(mixed, context);
    expect(resolution.run).toHaveLength(0);
    expect(resolution.diagnostics).toEqual([
      expect.objectContaining({ reason: 'malformed_filter' }),
    ]);
  });
});

describe('DEFAULT_ONBOARDING_STEP_GRAPH — today’s first-launch order', () => {
  it('resolves to exactly the shipping screen order for a first-launch context', () => {
    const resolution = resolveStepGraph(DEFAULT_ONBOARDING_STEP_GRAPH, FIRST_LAUNCH_CONTEXT);
    expect(resolution.run.map((s) => s.id)).toEqual([
      'age_gate',
      'welcome',
      'push_pre_prompt',
      'personalisation',
      'auth_entry',
    ]);
    expect(resolution.run.map((s) => s.componentKey)).toEqual([
      'AgeVerification',
      'OnboardingWelcome',
      'OnboardingPushPrePrompt',
      'Personalisation',
      'AuthLanding',
    ]);
    expect(resolution.diagnostics).toHaveLength(0);
  });

  it('drops only the age gate once 18+ is verified', () => {
    const resolution = resolveStepGraph(DEFAULT_ONBOARDING_STEP_GRAPH, {
      ...FIRST_LAUNCH_CONTEXT,
      ageVerified: true,
    });
    expect(resolution.run.map((s) => s.id)).toEqual([
      'welcome',
      'push_pre_prompt',
      'personalisation',
      'auth_entry',
    ]);
    expect(resolution.diagnostics.map((d) => d.stepId)).toEqual(['age_gate']);
  });

  it('drops only the pre-prompt once push is granted', () => {
    const resolution = resolveStepGraph(DEFAULT_ONBOARDING_STEP_GRAPH, {
      ...FIRST_LAUNCH_CONTEXT,
      pushPermissionStatus: 'granted',
    });
    expect(resolution.run.map((s) => s.id)).toEqual([
      'age_gate',
      'welcome',
      'personalisation',
      'auth_entry',
    ]);
    expect(resolution.diagnostics.map((d) => d.stepId)).toEqual(['push_pre_prompt']);
  });

  it('keeps the pre-prompt when the push status is unreadable (today’s catch-through)', () => {
    // handleContinue()'s catch falls through to the pre-prompt; `ne 'granted'`
    // holds for a missing status the same way.
    const resolution = resolveStepGraph(DEFAULT_ONBOARDING_STEP_GRAPH, { ageVerified: false });
    expect(resolution.run.map((s) => s.id)).toContain('push_pre_prompt');
  });

  it('accounts for every step exactly once (run or diagnostic, never both)', () => {
    const resolution = resolveStepGraph(DEFAULT_ONBOARDING_STEP_GRAPH, {
      pushPermissionStatus: 'granted',
    });
    expect(resolution.run.length + resolution.diagnostics.length).toBe(
      DEFAULT_ONBOARDING_STEP_GRAPH.length,
    );
  });
});