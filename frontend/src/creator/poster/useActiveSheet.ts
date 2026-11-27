/**
 * useActiveSheet — consolidates mutually exclusive sheet/overlay visibility
 * states into a single discriminated union.
 *
 * Why this exists:
 *   PosterComposerScreen had ~20 independent `useState(false)` booleans for
 *   sheet visibility. Each keystroke or gesture that touched any state caused
 *   the entire 3387-line component to re-render. Most sheets are mutually
 *   exclusive (confirmed by the cascading Escape/back handlers), so a single
 *   discriminated union state replaces 13 booleans with 1 useReducer.
 *
 * Benefits:
 *   - 13 useState → 1 useReducer (fewer state slots, fewer re-renders)
 *   - Mutual exclusivity is enforced by the type system, not by discipline
 *   - Escape/back handler simplifies to `if (activeSheet) { close(); return; }`
 *   - Opening a sheet automatically closes the previous one
 *
 * Usage:
 *   const { activeSheet, open, close } = useActiveSheet();
 *   if (activeSheet === 'layers') { return <LayersSheet onClose={close} /> }
 *   open('publish'); // closes any previously open sheet
 */
import { useReducer, useCallback, useRef } from 'react';

export type ActiveSheet =
  | 'layers'
  | 'captions'
  | 'publish'
  | 'settings'
  | 'overflow'
  | 'help'
  | 'a11yMove'
  | 'a11yZOrder'
  | 'a11yTransform'
  | 'transitions'
  | 'keyframes'
  | 'speedCurve'
  | 'reverse'
  | 'freezeFrame'
  | 'audioFade'
  | 'motion'
  | null;

type SheetAction =
  | { type: 'open'; sheet: Exclude<ActiveSheet, null> }
  | { type: 'close' };

function sheetReducer(_state: ActiveSheet, action: SheetAction): ActiveSheet {
  switch (action.type) {
    case 'open':
      return action.sheet;
    case 'close':
      return null;
  }
}

export function useActiveSheet() {
  const [activeSheet, dispatch] = useReducer(sheetReducer, null);
  // The reducer describes a *sequence*, not an intent: two dispatches batched
  // into one event handler collapse to the last one. That made every
  // "open a sheet, then close the one I am in" row a dead control — the poster
  // overflow's Move precisely / Arrange precisely / Resize·rotate / Help rows
  // dispatched open('a11yMove') and then close(), so the queue ended at null and
  // nothing opened. `open` now records that an open is in flight for the current
  // interaction and `close` declines to cancel it.
  const openInFlight = useRef(false);

  const open = useCallback(
    (sheet: Exclude<ActiveSheet, null>) => {
      openInFlight.current = true;
      // Released a macrotask later: the guard only has to survive the dispatches
      // React batches inside this handler, never a real dismissal the user makes
      // afterwards.
      setTimeout(() => { openInFlight.current = false; }, 0);
      dispatch({ type: 'open', sheet });
    },
    [],
  );

  const close = useCallback(() => {
    if (openInFlight.current) return;
    dispatch({ type: 'close' });
  }, []);

  return { activeSheet, open, close } as const;
}
