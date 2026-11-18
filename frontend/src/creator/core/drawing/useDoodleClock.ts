/**
 * useDoodleClock — one animation clock per canvas for the animated-doodle
 * brush family.
 *
 * Animated doodles are pure functions of a `timeSec` clock (see
 * `animated` in the shared brush graph). The clock is a tiny external
 * store — not React state — because a setState at doodle cadence in the
 * workspace would re-render the whole CreatorCanvas subtree every frame.
 * Instead the canvas owner creates ONE clock and gates it on "a doodle is
 * present"; each animated stroke subscribes via useSyncExternalStore and
 * re-renders only when the snapshot moves. Still brushes subscribe to a
 * constant snapshot and never see the clock.
 *
 * An idle clock reports t = 0 — the frame every still renderer (export,
 * server) draws — so a stopped canvas renders the export frame exactly.
 */
import { createContext, useContext, useEffect, useRef, useSyncExternalStore } from 'react';

/** Canvas doodle tick rate — the IG doodle grammar animates at ~7–12 fps. */
export const DOODLE_CLOCK_FPS = 12;

export interface DoodleClock {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => number;
  setActive: (active: boolean) => void;
}

export function createDoodleClock(): DoodleClock {
  let timeSec = 0;
  let start: number | null = null;
  let interval: ReturnType<typeof setInterval> | null = null;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((listener) => listener());
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => timeSec,
    setActive: (active) => {
      if (active) {
        if (interval) return;
        interval = setInterval(() => {
          if (start === null) start = Date.now();
          const next = (Date.now() - start) / 1000;
          if (next !== timeSec) {
            timeSec = next;
            emit();
          }
        }, 1000 / DOODLE_CLOCK_FPS);
      } else {
        if (interval) {
          clearInterval(interval);
          interval = null;
        }
        start = null;
        if (timeSec !== 0) {
          timeSec = 0;
          emit();
        }
      }
    },
  };
}

/** Canvas-scoped clock — strokes subscribe through this context. */
export const DoodleClockContext = createContext<DoodleClock | null>(null);

/**
 * Create and own the canvas clock. The interval runs only while `active`
 * (a doodle stroke exists or an animated brush is selected); stopping
 * resets the clock to t = 0 so subscribers paint the export frame.
 */
export function useCanvasDoodleClock(active: boolean): DoodleClock {
  const ref = useRef<DoodleClock | null>(null);
  if (!ref.current) ref.current = createDoodleClock();
  useEffect(() => {
    const clock = ref.current!;
    clock.setActive(active);
    return () => clock.setActive(false);
  }, [active]);
  return ref.current;
}

const subscribeNone = (): (() => void) => () => {};
const snapshotZero = (): number => 0;

/**
 * Subscribe a stroke to the canvas doodle clock. `animated = false`
 * reads a constant snapshot — still brushes never re-render on tick. No
 * clock above renders t = 0 (the still frame, same as export).
 */
export function useDoodleTimeSec(animated: boolean): number {
  const clock = useContext(DoodleClockContext);
  return useSyncExternalStore(
    animated && clock ? clock.subscribe : subscribeNone,
    animated && clock ? clock.getSnapshot : snapshotZero,
  );
}
