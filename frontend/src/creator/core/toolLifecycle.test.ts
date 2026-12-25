/**
 * toolLifecycle — unit tests for the explicit tool state machine.
 *
 * The contract these prove (prompt §3 defect class #1): a tool can never be
 * "half armed" — every resting state has defined exits, illegal edges are
 * refused with a reason instead of corrupting state, and commit/discard
 * resolve manipulating sessions to exactly one resting state.
 */
import { describe, expect, it } from 'vitest';
import {
  applyEvent,
  canTransition,
  createToolSession,
  isToolPressVetoed,
  isToolSelected,
  resolveManipulation,
  transition,
  toolAccessibilityState,
} from './toolLifecycle';

describe('toolLifecycle — transition table', () => {
  it('allows arm only from idle', () => {
    expect(canTransition('idle', 'arm')).toBe(true);
    expect(canTransition('armed', 'arm')).toBe(false);
    expect(canTransition('manipulating', 'arm')).toBe(false);
  });

  it('allows disarm only from armed', () => {
    expect(canTransition('armed', 'disarm')).toBe(true);
    expect(canTransition('idle', 'disarm')).toBe(false);
    expect(canTransition('manipulating', 'disarm')).toBe(false);
  });

  it('allows beginManipulation only from armed', () => {
    expect(canTransition('armed', 'beginManipulation')).toBe(true);
    expect(canTransition('idle', 'beginManipulation')).toBe(false);
    expect(canTransition('manipulating', 'beginManipulation')).toBe(false);
  });

  it('allows commit/discard only from manipulating', () => {
    expect(canTransition('manipulating', 'commit')).toBe(true);
    expect(canTransition('manipulating', 'discard')).toBe(true);
    expect(canTransition('idle', 'commit')).toBe(false);
    expect(canTransition('armed', 'commit')).toBe(false);
  });

  it('transition() returns the target state for legal edges', () => {
    expect(transition('idle', 'arm')).toBe('armed');
    expect(transition('armed', 'disarm')).toBe('idle');
    expect(transition('armed', 'beginManipulation')).toBe('manipulating');
  });

  it('transition() refuses illegal edges by returning the source state', () => {
    expect(transition('idle', 'commit')).toBe('idle');
    expect(transition('armed', 'arm')).toBe('armed');
    expect(transition('manipulating', 'disarm')).toBe('manipulating');
  });
});

describe('toolLifecycle — session application', () => {
  it('starts idle with revision 0', () => {
    const session = createToolSession('crop');
    expect(session.state).toBe('idle');
    expect(session.revision).toBe(0);
  });

  it('applies a legal edge and bumps the revision', () => {
    const session = createToolSession('crop');
    const result = applyEvent(session, 'arm');
    expect(result.applied).toBe(true);
    expect(session.state).toBe('armed');
    expect(session.revision).toBe(1);
  });

  it('refuses an illegal edge with a reason and does not mutate', () => {
    const session = createToolSession('crop');
    const result = applyEvent(session, 'commit');
    expect(result.applied).toBe(false);
    expect(result.refusal).toMatch(/commit is not legal from "idle"/);
    expect(session.state).toBe('idle');
    expect(session.revision).toBe(0);
  });

  it('walks the full one-shot lifecycle idle→armed→manipulating→ended', () => {
    const session = createToolSession('crop');
    applyEvent(session, 'arm');
    applyEvent(session, 'beginManipulation');
    expect(session.state).toBe('manipulating');
    resolveManipulation(session, { kind: 'ended' });
    expect(session.state).toBe('idle');
  });

  it('walks the toggle lifecycle idle→armed→manipulating→disarmed', () => {
    const session = createToolSession('safe-zone');
    applyEvent(session, 'arm');
    applyEvent(session, 'beginManipulation');
    resolveManipulation(session, { kind: 'disarmed' });
    expect(session.state).toBe('armed');
  });

  it('resolveManipulation is a no-op outside manipulating', () => {
    const session = createToolSession('crop');
    applyEvent(session, 'arm');
    const before = session.revision;
    resolveManipulation(session, { kind: 'ended' });
    expect(session.state).toBe('armed');
    expect(session.revision).toBe(before);
  });

  it('a double-commit cannot corrupt the session', () => {
    const session = createToolSession('crop');
    applyEvent(session, 'arm');
    applyEvent(session, 'beginManipulation');
    resolveManipulation(session, { kind: 'ended' });
    // Second commit arrives after the session already ended — refused.
    const result = applyEvent(session, 'commit');
    expect(result.applied).toBe(false);
    expect(session.state).toBe('idle');
  });
});

describe('toolLifecycle — derived UI facts', () => {
  it('selection covers armed and manipulating only', () => {
    expect(isToolSelected('idle')).toBe(false);
    expect(isToolSelected('armed')).toBe(true);
    expect(isToolSelected('manipulating')).toBe(true);
  });

  it('press is vetoed only while manipulating', () => {
    expect(isToolPressVetoed('idle')).toBe(false);
    expect(isToolPressVetoed('armed')).toBe(false);
    expect(isToolPressVetoed('manipulating')).toBe(true);
  });

  it('accessibility state exposes selection, never a false disabled', () => {
    expect(toolAccessibilityState('idle')).toEqual({});
    expect(toolAccessibilityState('armed')).toEqual({ selected: true });
    expect(toolAccessibilityState('manipulating')).toEqual({ selected: true });
  });
});