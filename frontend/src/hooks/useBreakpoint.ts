import { useWindowDimensions } from 'react-native';
import { Space } from '../theme/designTokens';

/**
 * Window capability classes per Material 3 adaptive guidance.
 * compact:   width < 600  (phones in portrait)
 * medium:    width >= 600 && < 840  (phones in landscape, small tablets)
 * expanded:  width >= 840  (tablets, desktop)
 */
export type WindowClass = 'compact' | 'medium' | 'expanded';

export interface BreakpointState {
  width: number;
  height: number;
  windowClass: WindowClass;
  isCompact: boolean;
  isMedium: boolean;
  isExpanded: boolean;
  /** Commerce detail compact threshold (390px) — screens below this use denser media/layout. */
  isCommerceCompact: boolean;
  /** Very compact threshold (340px) — for very small phones. */
  isVeryCompact: boolean;
}

const COMPACT_THRESHOLD = 600;
const MEDIUM_THRESHOLD = 840;
const COMMERCE_COMPACT_WIDTH = 390;
const VERY_COMPACT_WIDTH = 340;

export function useBreakpoint(): BreakpointState {
  const { width, height } = useWindowDimensions();
  const windowClass: WindowClass =
    width >= MEDIUM_THRESHOLD ? 'expanded' : width >= COMPACT_THRESHOLD ? 'medium' : 'compact';
  return {
    width,
    height,
    windowClass,
    isCompact: windowClass === 'compact',
    isMedium: windowClass === 'medium',
    isExpanded: windowClass === 'expanded',
    isCommerceCompact: width < COMMERCE_COMPACT_WIDTH,
    isVeryCompact: width < VERY_COMPACT_WIDTH,
  };
}

/**
 * Window-size page gutter — the content edge → tile/content rail, keyed to
 * the M3 window-size class. Evidence: eBay EBAY-003 ships
 * `GridDimensions` by window size class — compactDeviceGridDimens margins
 * 0/0 (full-bleed), mediumDeviceGridDimens 32/32, expandedDeviceGridDimens
 * 48/48 (`.flagship/references/evidence/ebay-2026-11-01.md` §EBAY-003):
 * eBay's content gutter *grows* with the window instead of staying pinned
 * at a phone value.
 *
 * Adaptation, stated plainly: eBay's compact margin is 0 because its browse
 * surfaces are deliberately full-bleed; this app's shipped grammar keeps a
 * 16pt keyline on phones (the pinned discovery rail — "16dp keyline is the
 * one true gutter"), so compact keeps `Space.md`. Medium and expanded take
 * eBay's own 32/48 steps verbatim (`Space.xl`/`Space.xxl`), which is the
 * window-size-dependent margin behaviour the audit asks for — wide windows
 * stop reading as a stretched phone app.
 */
export const WINDOW_GUTTER: Record<WindowClass, number> = {
  compact: Space.md,
  medium: Space.xl,
  expanded: Space.xxl,
};

/** Gutter for an already-resolved window class (non-hook call sites). */
export function windowGutterFor(windowClass: WindowClass): number {
  return WINDOW_GUTTER[windowClass];
}

/**
 * The page-level horizontal gutter for the current window. Returns the
 * compact 16pt keyline on phones — identical to every shipped `Space.md`
 * page pad — and widens to 32/48 on medium/expanded windows.
 */
export function useWindowGutter(): number {
  const { windowClass } = useBreakpoint();
  return WINDOW_GUTTER[windowClass];
}
