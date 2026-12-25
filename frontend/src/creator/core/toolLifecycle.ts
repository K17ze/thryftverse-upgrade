/**
 * toolLifecycle — the explicit state machine every creator tool must pass
 * through (D2: "a tool system where every tool is a state machine").
 *
 * ── Why this exists ──────────────────────────────────────────────────
 * The prompt's defect class #1: "A flow with no explicit states — a tool
 * that can be 'half armed', an upload with no per-item status… If the UI
 * infers state from booleans scattered across components, the architecture
 * is wrong." Before this module, a tool's position was inferred from two
 * independent booleans (`busy`, `active`) plus whatever the screen's local
 * state happened to hold — so "armed but not yet manipulating" and
 * "manipulating but not committed" were indistinguishable from idle, and a
 * commit that fired twice or an undo that restored the wrong thing had no
 * contract to violate.
 *
 * Instagram's editor models each tool session as a discrete lifecycle
 * (armed → active → committed/discarded); Snap's `SnapEditorPluginBase`
 * exposes activation hooks (`onActivate`/`onDeactivate`) around the same
 * idea. This module is the Thryftverse analog: one typed state machine,
 * one transition function, one owner per tool session.
 *
 * ── The states ───────────────────────────────────────────────────────
 *   idle          — tool exists on the rail, no session in flight.
 *   armed         — user tapped the tool; its surface/mode is opening or
 *                   open but no manipulation has begun yet. A second tap
 *                   disarms (returns to idle) — this is the toggle case.
 *   manipulating — the user is actively editing (dragging a handle,
 *                   scrubbing a slider, drawing). Live preview state lives
 *                   here; HistoryStack.notePreview is the companion.
 *   committed     — the manipulation landed: a history entry was pushed.
 *                   Transient; the session immediately returns to idle
 *                   (or armed for a toggle tool that stays open).
 *   discarded     — the manipulation was cancelled (back, Escape, sheet
 *                   dismiss). Preview state is rolled back; also transient.
 *
 * `committed` and `discarded` are events, not resting states: a tool never
 * rests in them. The machine's resting states are idle / armed /
 * manipulating. That keeps "half armed" impossible — there is no state
 * between armed and manipulating that lacks a defined exit.
 *
 * ── Integration ──────────────────────────────────────────────────────
 * `useToolLifecycle` is the React binding: one hook per tool session,
 * returning `{ state, arm, disarm, beginManipulation, commit, discard }`.
 * The rail reads `state` to render (idle → normal, armed → selected plate,
 * manipulating → selected + no-press-veto, committed/discarded → brief
 * feedback). Screens own the hook; tools never mutate it directly — they
 * call the transition functions, which validate the edge and refuse illegal
 * ones (e.g. commit from idle is a no-op that logs in dev).
 */

// ── States ────────────────────────────────────────────────────────────

/** The resting states of a tool session. */
export type ToolSessionState = 'idle' | 'armed' | 'manipulating';

/** Events that move a session out of manipulating. Transient — the machine
 *  never rests in one; `commit`/`discard` resolve to the next resting state. */
export type ToolSessionEvent = 'commit' | 'discard';

/** Where a session lands after an event. */
export type ToolSessionResolution =
  /** Session ends (one-shot tools: add-text, crop-confirm). */
  | { kind: 'ended' }
  /** Session stays open but stops manipulating (toggle tools: safe-zone). */
  | { kind: 'disarmed' };

// ── Transition table ──────────────────────────────────────────────────
// One owner for every legal edge. Anything not listed here is illegal and
// the transition function refuses it — a tool cannot invent a state.

type TransitionTable = Record<ToolSessionState, Partial<Record<ToolSessionEvent | 'arm' | 'disarm' | 'beginManipulation', ToolSessionState>>>;

const TRANSITIONS: TransitionTable = {
  idle: {
    arm: 'armed',
  },
  armed: {
    disarm: 'idle',
    beginManipulation: 'manipulating',
  },
  manipulating: {
    // commit/discard are resolved by the caller into ended/disarmed; the
    // table records the resting-state outcome for the common toggle case.
    commit: 'armed',
    discard: 'armed',
  },
};

/** True when `from` → `event` is a legal edge. */
export function canTransition(from: ToolSessionState, event: ToolSessionEvent | 'arm' | 'disarm' | 'beginManipulation'): boolean {
  return TRANSITIONS[from][event] !== undefined;
}

/** The resting state after a legal transition, or `from` when illegal. */
export function transition(from: ToolSessionState, event: ToolSessionEvent | 'arm' | 'disarm' | 'beginManipulation'): ToolSessionState {
  return TRANSITIONS[from][event] ?? from;
}

// ── The session object ────────────────────────────────────────────────
// A plain (non-React) session so the machine is testable without a renderer
// and reusable by non-hook hosts (the plugin registry, tests).

export interface ToolSession {
  readonly toolId: string;
  state: ToolSessionState;
  /** Monotonic counter bumped on every legal transition — lets consumers
   *  detect "the session moved since I last looked" without comparing
   *  states (a commit→arm cycle can land on the same state twice). */
  revision: number;
}

export function createToolSession(toolId: string): ToolSession {
  return { toolId, state: 'idle', revision: 0 };
}

/** Result of applying an event to a session. */
export interface TransitionResult {
  readonly applied: boolean;
  readonly session: ToolSession;
  /** Why an illegal edge was refused — for dev warnings and telemetry. */
  readonly refusal?: string;
}

/** Apply `event` to `session`, mutating it in place (the hook owns the
 *  instance). Illegal edges are refused with a reason, never thrown — a
 *  stray double-commit must not crash the editor. */
export function applyEvent(session: ToolSession, event: ToolSessionEvent | 'arm' | 'disarm' | 'beginManipulation'): TransitionResult {
  if (!canTransition(session.state, event)) {
    return {
      applied: false,
      session,
      refusal: `tool "${session.toolId}": ${event} is not legal from "${session.state}"`,
    };
  }
  const next = transition(session.state, event);
  session.state = next;
  session.revision += 1;
  return { applied: true, session };
}

/** Resolve a manipulating session after commit/discard. `resolution` says
 *  where the session lands: one-shot tools end (idle), toggle tools disarm
 *  (armed). Returns the new resting state. */
export function resolveManipulation(session: ToolSession, resolution: ToolSessionResolution): ToolSessionState {
  if (session.state !== 'manipulating') return session.state;
  const next = resolution.kind === 'ended' ? 'idle' : 'armed';
  session.state = next;
  session.revision += 1;
  return next;
}

// ── Derived UI facts ──────────────────────────────────────────────────
// One owner for "what does the rail render for this state" so the rail,
// the overflow sheet and a11y cannot disagree.

/** Selected-plate treatment: armed and manipulating both show selection. */
export function isToolSelected(state: ToolSessionState): boolean {
  return state === 'armed' || state === 'manipulating';
}

/** Press veto: while manipulating, a second press must not re-arm or open
 *  a competing surface (Snap's mid-dragging no-op semantics). */
export function isToolPressVetoed(state: ToolSessionState): boolean {
  return state === 'manipulating';
}

/** Accessibility state announcement for the current session state. */
export function toolAccessibilityState(state: ToolSessionState): { selected?: boolean; disabled?: boolean } {
  return {
    selected: isToolSelected(state) || undefined,
  };
}