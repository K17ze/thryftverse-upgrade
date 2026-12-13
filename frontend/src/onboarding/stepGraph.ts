/**
 * Declarative onboarding step graph — schema + pure resolver (campaign D1,
 * .flagship/decisions.md).
 *
 * Modelled on the mechanism TikTok ships as a data asset
 * (`assets/strategy/nuj_flow.json` — REA evidence 2026-12-12, finding U1):
 * progression steps are data — id, component key, runtime filters, an
 * explicit fallback result — so the first-run path is driven by data rather
 * than by imperative screen sequencing. Thryftverse v1 keeps the graph
 * bundled; remote override is explicitly out of scope (decisions.md D1).
 *
 * Resolver contract:
 * - Pure: reads only its arguments — no clock, no storage, no randomness.
 *   Time- or device-dependent checks take injected runtime-context values,
 *   so evaluation is deterministic and testable.
 * - Fail-soft: never throws on unknown component keys, malformed steps, or
 *   malformed filters — the offending step is skipped with a diagnostic.
 * - Total: every input step yields exactly one outcome — an entry in `run`
 *   or one diagnostic. A step never appears in both.
 *
 * Filter semantics: a step runs when it carries no filters, or when EVERY
 * filter holds against the runtime context. The first filter that does not
 * hold applies the step's fallbackResult — 'skip' by default; only the
 * literal 'run' forces a failed step into the run list. A filter reading a
 * key the context does not carry evaluates against undefined — `eq` fails,
 * `ne` holds, `in` fails, `not_in` holds — so graph authors pick operators
 * that keep the intended posture (show vs hide) when a signal is missing.
 */

/** Comparison operators. `eq`/`ne` compare the context value with
 * `===`/`!==`; `in`/`not_in` test string membership. */
export type StepFilterOperator = 'eq' | 'ne' | 'in' | 'not_in';

/** A filter's comparison value. `in`/`not_in` additionally accept a
 * comma-separated string — the wire shape TikTok's nuj_flow.json uses
 * (`"value": "FR,DE,IT"`). */
export type StepFilterValue = string | number | boolean | readonly string[];

export interface StepFilter {
  /** Runtime-context key this filter reads, e.g. 'pushPermissionStatus'. */
  name: string;
  operator: StepFilterOperator;
  value: StepFilterValue;
}

/** What a step does when its filters do not all hold. */
export type StepFallbackResult = 'run' | 'skip';

export interface OnboardingStep {
  /** Stable graph id — the identity diagnostics and golden tests key on. */
  id: string;
  /** Registry key the renderer binds to a component: a route name for a
   * whole-screen step, or a view identity for a step inside a route. */
  componentKey: string;
  /** A step runs only when EVERY filter holds; the first filter that does
   * not hold applies the fallback. Absent or empty filters always run. */
  filters?: readonly StepFilter[];
  /** Result applied when the filters do not all hold. Default: 'skip' —
   * only the literal 'run' forces inclusion. */
  fallbackResult?: StepFallbackResult;
}

/** Values filters are evaluated against, injected by the caller. The
 * resolver never resolves these itself, so a "time-dependent" check is a
 * value the caller resolved (e.g. a countdown deadline) — never a clock read
 * inside here. */
export type StepRuntimeContext = Readonly<Record<string, unknown>>;

export type StepDiagnosticReason =
  /** The step object itself is unusable — not an object, or missing id or
   * componentKey. */
  | 'malformed_step'
  /** A later copy of an id already seen; the graph keeps the first. */
  | 'duplicate_step_id'
  /** componentKey is absent from the renderer's known keys. */
  | 'unknown_component'
  /** A filter definition is unusable — unknown operator, missing name or
   * value, a membership value that is not a non-empty string list, or a
   * non-array `filters` field. */
  | 'malformed_filter'
  /** Well-formed filters were evaluated and did not all hold; the step took
   * its fallback. */
  | 'filtered_out';

export interface StepDiagnostic {
  /** The step this concerns; null when the entry itself is unusable. */
  stepId: string | null;
  reason: StepDiagnosticReason;
  /** Why — enough to debug a resolution without rerunning it. */
  detail: string;
}

export interface StepGraphResolution {
  /** Steps that run, in graph order. */
  run: readonly OnboardingStep[];
  /** One entry per step that did not run, plus unusable inputs. Empty when
   * the whole graph ran. */
  diagnostics: readonly StepDiagnostic[];
}

export interface ResolveStepGraphOptions {
  /** Component keys the renderer can actually display. When provided, a step
   * whose componentKey is absent is skipped with an `unknown_component`
   * diagnostic instead of entering the run list. Omit the option to skip the
   * check (resolver-only use, e.g. unit tests). */
  knownComponentKeys?: ReadonlySet<string>;
}

const FILTER_OPERATORS: readonly string[] = ['eq', 'ne', 'in', 'not_in'];

/**
 * Resolve a step graph against a runtime context. Pure and total: see the
 * file header for the contract.
 */
export function resolveStepGraph(
  steps: readonly OnboardingStep[],
  runtimeContext: StepRuntimeContext,
  options: ResolveStepGraphOptions = {},
): StepGraphResolution {
  const run: OnboardingStep[] = [];
  const diagnostics: StepDiagnostic[] = [];

  // Fail-soft at every boundary: a garbage graph or context resolves to an
  // empty run with a diagnostic instead of throwing into the first-run gate.
  if (!Array.isArray(steps)) {
    return {
      run,
      diagnostics: [
        {
          stepId: null,
          reason: 'malformed_step',
          detail: 'steps is not an array — nothing resolved',
        },
      ],
    };
  }
  const context: StepRuntimeContext =
    typeof runtimeContext === 'object' && runtimeContext !== null ? runtimeContext : {};

  const seenIds = new Set<string>();

  steps.forEach((step, index) => {
    // ── Step-level validation (fail-soft: skip + diagnose, never throw) ──
    if (step === null || typeof step !== 'object' || Array.isArray(step)) {
      diagnostics.push({
        stepId: null,
        reason: 'malformed_step',
        detail: `step at index ${index} is not an object`,
      });
      return;
    }

    const id = typeof step.id === 'string' ? step.id : '';
    const componentKey = typeof step.componentKey === 'string' ? step.componentKey : '';
    if (id.length === 0 || componentKey.length === 0) {
      diagnostics.push({
        stepId: id.length > 0 ? id : null,
        reason: 'malformed_step',
        detail: `step at index ${index} is missing ${id.length === 0 ? '"id"' : '"componentKey"'}`,
      });
      return;
    }

    if (seenIds.has(id)) {
      diagnostics.push({
        stepId: id,
        reason: 'duplicate_step_id',
        detail: `step id "${id}" appears more than once; the later copy is skipped`,
      });
      return;
    }
    seenIds.add(id);

    if (options.knownComponentKeys !== undefined && !options.knownComponentKeys.has(componentKey)) {
      diagnostics.push({
        stepId: id,
        reason: 'unknown_component',
        detail: `componentKey "${componentKey}" is not registered with the renderer`,
      });
      return;
    }

    // ── Filters: shape first (pass 1), then holds (pass 2) ───────────────
    // Shape validation runs over every filter before any holds evaluation,
    // so a malformed filter anywhere in the list is caught even when an
    // earlier filter would already have failed the step.
    if (step.filters !== undefined && step.filters !== null && !Array.isArray(step.filters)) {
      diagnostics.push({
        stepId: id,
        reason: 'malformed_filter',
        detail: `step "${id}" has a non-array "filters" value`,
      });
      return;
    }
    const filters: readonly StepFilter[] = Array.isArray(step.filters) ? step.filters : [];

    for (let i = 0; i < filters.length; i += 1) {
      const shape = checkFilterShape(filters[i], i);
      if (!shape.ok) {
        diagnostics.push({
          stepId: id,
          reason: 'malformed_filter',
          detail: `step "${id}" filter ${i}: ${shape.detail}`,
        });
        return;
      }
    }

    // Pass 2 — do all filters hold? Evaluation stops at the first filter
    // that does not (reduced, deterministic work; the diagnostic names it).
    for (const filter of filters) {
      const hold = evaluateFilterHolds(filter, context);
      if (!hold.holds) {
        if (step.fallbackResult === 'run') {
          run.push(step);
        } else {
          diagnostics.push({
            stepId: id,
            reason: 'filtered_out',
            detail: `step "${id}": filter "${describeFilter(filter)}" did not hold (${hold.detail}); fallback "skip" applied`,
          });
        }
        return;
      }
    }

    run.push(step);
  });

  return { run, diagnostics };
}

// ──────────────────────────────────────────────────────────────────────────
// Internals
// ──────────────────────────────────────────────────────────────────────────

type FilterShapeCheck = { ok: true } | { ok: false; detail: string };

/** Pass 1 — is this filter definition usable at all? A malformed filter is
 * never a soft failure: the whole step is skipped (fail-closed on bad data),
 * whatever its fallbackResult says. */
function checkFilterShape(filter: unknown, index: number): FilterShapeCheck {
  if (filter === null || typeof filter !== 'object' || Array.isArray(filter)) {
    return { ok: false, detail: `filter ${index} is not an object` };
  }
  const { name, operator, value } = filter as {
    name?: unknown;
    operator?: unknown;
    value?: unknown;
  };
  if (typeof name !== 'string' || name.length === 0) {
    return { ok: false, detail: `filter ${index} is missing a "name"` };
  }
  if (!isOperator(operator)) {
    return { ok: false, detail: `filter "${name}" has unknown operator ${renderOperator(operator)}` };
  }
  if (value === undefined || value === null) {
    return { ok: false, detail: `filter "${name}" is missing a "value"` };
  }
  if ((operator === 'in' || operator === 'not_in') && normalizeMembership(value) === null) {
    return {
      ok: false,
      detail: `filter "${name}" (${operator}) needs a non-empty string list or comma-separated string`,
    };
  }
  return { ok: true };
}

type FilterHold = { holds: true } | { holds: false; detail: string };

/** Pass 2 — does one well-formed filter hold against the context? */
function evaluateFilterHolds(filter: StepFilter, context: StepRuntimeContext): FilterHold {
  const actual = context[filter.name];

  if (filter.operator === 'eq') {
    return actual === filter.value
      ? { holds: true }
      : { holds: false, detail: `actual ${describeContextValue(actual)}` };
  }
  if (filter.operator === 'ne') {
    return actual !== filter.value
      ? { holds: true }
      : { holds: false, detail: `actual ${describeContextValue(actual)}` };
  }

  // in / not_in — string membership. A missing or non-string context value
  // is definitionally not a member of a string list.
  const members = normalizeMembership(filter.value);
  if (members === null) {
    // Unreachable after the shape pass; defensive for direct callers.
    return { holds: false, detail: 'membership value could not be normalised' };
  }
  const isMember = typeof actual === 'string' && members.includes(actual);
  const holds = filter.operator === 'in' ? isMember : !isMember;
  if (holds) {
    return { holds: true };
  }
  return {
    holds: false,
    detail:
      filter.operator === 'in'
        ? `actual ${describeContextValue(actual)} is not in [${members.join(', ')}]`
        : `actual ${describeContextValue(actual)} is in [${members.join(', ')}]`,
  };
}

function isOperator(value: unknown): value is StepFilterOperator {
  return typeof value === 'string' && FILTER_OPERATORS.includes(value);
}

/** Membership list for in/not_in: an array of strings, or a comma-separated
 * string (the nuj_flow.json wire shape). Members are trimmed; an empty or
 * whitespace-only result is null — the caller treats that as a malformed
 * filter, never as "matches nothing". */
function normalizeMembership(value: unknown): readonly string[] | null {
  if (typeof value === 'string') {
    return splitTrimFilter(value.split(','));
  }
  if (Array.isArray(value)) {
    // Declared shape is a string array; the guard covers JS callers handing
    // in a mixed array — a non-string member makes the filter malformed.
    if (!value.every((member: unknown) => typeof member === 'string')) {
      return null;
    }
    return splitTrimFilter(value as readonly string[]);
  }
  return null;
}

function splitTrimFilter(parts: readonly string[]): readonly string[] | null {
  const members = parts.map((part) => part.trim()).filter((part) => part.length > 0);
  return members.length > 0 ? members : null;
}

function renderOperator(operator: unknown): string {
  return typeof operator === 'string' ? `"${operator}"` : String(operator);
}

function describeFilter(filter: StepFilter): string {
  const { name, operator, value } = filter;
  if (Array.isArray(value)) {
    return `${name} ${operator} ${(value as readonly unknown[]).join(', ')}`;
  }
  return `${name} ${operator} ${String(value)}`;
}

function describeContextValue(value: unknown): string {
  if (value === undefined) return 'undefined (key absent)';
  if (value === null) return 'null';
  if (typeof value === 'string') return `"${value}"`;
  if (typeof value === 'object' || typeof value === 'function') return typeof value;
  return String(value);
}