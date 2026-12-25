/**
 * useToolLifecycle — the React binding for {@link ./toolLifecycle}.
 *
 * One hook per tool session. The screen owns the hook; the tool's rail
 * item reads `state` to render, and the tool's handlers call the transition
 * functions. Illegal edges are refused (never thrown) so a stray double-tap
 * or a commit-after-discard cannot crash the editor — it logs in dev and
 * no-ops in production, which is the honest behavior for a UI that should
 * never reach those edges.
 *
 * Pattern: the session instance lives in a ref (stable across renders);
 * `revision` is mirrored into state so consumers re-render on every legal
 * transition without comparing object identity.
 */
import { useCallback, useRef, useState } from 'react';

import {
  applyEvent,
  createToolSession,
  isToolPressVetoed,
  isToolSelected,
  resolveManipulation,
  type ToolSession,
  type ToolSessionResolution,
  type ToolSessionState,
} from './toolLifecycle';

export interface UseToolLifecycleResult {
  /** Current resting state: idle | armed | manipulating. */
  state: ToolSessionState;
  /** Bumped on every legal transition — a stable change signal. */
  revision: number;
  /** idle → armed. No-op (refused) from any other state. */
  arm: () => void;
  /** armed → idle. No-op from any other state. */
  disarm: () => void;
  /** armed → manipulating. No-op from any other state. */
  beginManipulation: () => void;
  /** manipulating → ended (idle) or disarmed (armed), per `resolution`.
   *  No-op when not manipulating. */
  commit: (resolution?: ToolSessionResolution) => void;
  /** Same edge as commit, spelled for cancellation paths. */
  discard: (resolution?: ToolSessionResolution) => void;
  /** True while armed or manipulating — the rail's selected plate. */
  selected: boolean;
  /** True while manipulating — a second press must be vetoed. */
  pressVetoed: boolean;
}

export function useToolLifecycle(toolId: string): UseToolLifecycleResult {
  const sessionRef = useRef<ToolSession | null>(null);
  if (sessionRef.current === null || sessionRef.current.toolId !== toolId) {
    sessionRef.current = createToolSession(toolId);
  }
  const [revision, setRevision] = useState(sessionRef.current.revision);

  const apply = useCallback(
    (event: Parameters<typeof applyEvent>[1]) => {
      const session = sessionRef.current!;
      const result = applyEvent(session, event);
      if (!result.applied) {
        if (__DEV__) {
          // A refused edge is a contract violation somewhere upstream —
          // surface it in dev, never crash the editor over it.
          console.warn(`[toolLifecycle] ${result.refusal}`);
        }
        return;
      }
      setRevision(session.revision);
    },
    [],
  );

  const resolve = useCallback((resolution: ToolSessionResolution) => {
    const session = sessionRef.current!;
    const before = session.revision;
    resolveManipulation(session, resolution);
    if (session.revision !== before) setRevision(session.revision);
  }, []);

  const state = sessionRef.current.state;

  return {
    state,
    revision,
    arm: useCallback(() => apply('arm'), [apply]),
    disarm: useCallback(() => apply('disarm'), [apply]),
    beginManipulation: useCallback(() => apply('beginManipulation'), [apply]),
    commit: useCallback((resolution?: ToolSessionResolution) => resolve(resolution ?? { kind: 'ended' }), [resolve]),
    discard: useCallback((resolution?: ToolSessionResolution) => resolve(resolution ?? { kind: 'ended' }), [resolve]),
    selected: isToolSelected(state),
    pressVetoed: isToolPressVetoed(state),
  };
}