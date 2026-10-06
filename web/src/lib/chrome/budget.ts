/**
 * CHROME_BUDGET — the single source of truth for how much of the
 * viewport pinned chrome may occupy, per surface per breakpoint.
 *
 * Consumed by `web/scripts/_chrome-budget.mjs`, which resolves the
 * declared utilities against the real component source and fails when
 * a surface's occupied chrome exceeds its ceiling. The declaration is
 * deliberately dual:
 *
 *   - a breakpoint value written as a STRING is a utility the detector
 *     resolves (`'h-14'` → 56, `'md:h-18'` → 72, `'lg:hidden'` → 0,
 *     `'bottom-[calc(68px…'` → 68) and requires verbatim in `file`;
 *   - a NUMBER is a measured composed height (padding + line box +
 *     hairline) whose `evidence` utilities are the drift guard — a
 *     geometry edit that doesn't revisit this file fails the gate.
 *
 * Occupied-chrome accounting per breakpoint:
 *   rest     = every piece that can occupy the first viewport — pinned
 *              bars (including collapsible ones, which sit expanded at
 *              scrollY=0) + in-flow chrome + the bottom-dock union;
 *   scrolled = the persistent pinned set — collapsible bars have
 *              retreated and in-flow chrome has scrolled away.
 *
 * `collapses` marks a bar driven by CollapsibleChrome (translate, never
 * unmount — geometry stays put); `inFlow` marks chrome that renders in
 * normal flow and scrolls away with the page (the department rail row).
 * Bottom pieces union by interval so a dock stacked above the tab bar
 * counts once — `offset` is how far above the viewport edge it floats.
 *
 * Out of scope by design: transient affordances that are not structural
 * chrome — NewDropsPill (conditional w-fit badge), OfflineBanner,
 * toasts, the checkout progress pill, BackToTop.
 */

export type ChromeBreakpoint = 'base' | 'md' | 'lg';
export type ChromeEdge = 'top' | 'bottom';

export interface ChromePiece {
  /** Stable id used in detector output. */
  id: string;
  /** Component file under web/src/ that renders the piece. */
  file: string;
  edge: ChromeEdge;
  px: Record<ChromeBreakpoint, number | string>;
  /** Bottom pieces: px the piece floats above the viewport edge. */
  offset?: Record<ChromeBreakpoint, number | string>;
  /** Class fragment that proves the pin — required verbatim in `file`. */
  pin?: string;
  /** In-flow chrome: occupies the first viewport, scrolls away. */
  inFlow?: boolean;
  /** Retreats on committed scroll-down via CollapsibleChrome. */
  collapses?: boolean;
  /** Utility fragments required verbatim in `file` (drift guard). */
  evidence?: string[];
}

export interface ChromeSurface {
  /** What the surface is — annotation for the detector report. */
  label: string;
  /** Shared piece ids this surface does not carry (enclosed checkout). */
  dropsShared?: string[];
  pieces: ChromePiece[];
  /** Occupied-chrome ceilings in px, per breakpoint. */
  budget: Record<ChromeBreakpoint, { rest: number; scrolled: number }>;
}

// Keep this literal pure — _chrome-budget.mjs brace-extracts and
// evaluates it; expressions would defeat the static read.
export const CHROME_BUDGET: {
  /** min-width of each breakpoint band (base is < md). */
  breakpoints: { md: number; lg: number };
  /** Chrome every shell route carries; surfaces extend this set. */
  shared: ChromePiece[];
  surfaces: Record<string, ChromeSurface>;
} = {
  breakpoints: { md: 768, lg: 1024 },

  shared: [
    {
      // The pinned masthead — never moves (h-14 <md, h-18 ≥md).
      id: 'masthead',
      file: 'components/layout/Header.tsx',
      edge: 'top',
      px: { base: 'h-14', md: 'md:h-18', lg: 'md:h-18' },
      pin: 'sticky top-0',
    },
    {
      // 68px fixed tab bar below md (h-17 row + top hairline).
      id: 'mobile-tab-bar',
      file: 'components/layout/MobileTabBar.tsx',
      edge: 'bottom',
      px: { base: 'h-17', md: 'md:hidden', lg: 'md:hidden' },
      pin: 'fixed inset-x-0 bottom-0',
    },
    {
      // Department nav row (DepartmentNav at lg, HeaderDepartmentRail in
      // the md–lg gap): renders in flow under the masthead and scrolls
      // away — occupied first viewport, zero once scrolled.
      id: 'department-rail',
      file: 'components/layout/Header.tsx',
      edge: 'top',
      inFlow: true,
      px: { base: 0, md: 36, lg: 36 },
      evidence: ['hidden border-b', 'md:block', 'DepartmentNav', 'HeaderDepartmentRail'],
    },
  ],

  surfaces: {
    'app-shell': {
      label: 'baseline — every chromed route',
      pieces: [],
      budget: {
        base: { rest: 124, scrolled: 124 },
        md: { rest: 108, scrolled: 72 },
        lg: { rest: 108, scrolled: 72 },
      },
    },

    home: {
      label: '/ — feed with the composed control bar',
      pieces: [
        {
          // text-body-emphasis tab (21px + py-3×2) drives the row: 45 +
          // py-2×2 + hairline = 62; at lg the bar compresses — h-9 chips
          // (36) + py-1×2 + hairline = 45.
          id: 'feed-control-bar',
          file: 'components/home/HomeControlBar.tsx',
          edge: 'top',
          collapses: true,
          px: { base: 62, md: 62, lg: 45 },
          pin: 'sticky top-14',
          evidence: ['md:top-18', 'border-b', 'py-2', 'lg:py-1'],
        },
      ],
      budget: {
        base: { rest: 186, scrolled: 124 },
        md: { rest: 170, scrolled: 72 },
        lg: { rest: 153, scrolled: 72 },
      },
    },

    profile: {
      label: '/u/[username] — identity + sticky section rail',
      pieces: [
        {
          // ui/Tabs buttons (21px + py-3×2 = 45) + the rail hairline.
          id: 'profile-tab-rail',
          file: 'components/profile/ProfileTabs.tsx',
          edge: 'top',
          collapses: true,
          px: { base: 46, md: 46, lg: 46 },
          pin: 'sticky top-14',
          evidence: ['md:top-18', 'border-b'],
        },
      ],
      budget: {
        base: { rest: 170, scrolled: 124 },
        md: { rest: 154, scrolled: 72 },
        lg: { rest: 154, scrolled: 72 },
      },
    },

    search: {
      label: '/search · /browse · /category — results toolbar',
      pieces: [
        {
          // Toolbar row: pt-2 + h-9 filter button (36) + pb-2.5 +
          // hairline = 55; at lg the tall controls drop out (h-8 sort)
          // → 51. A live ActiveFilterChips row adds height but is a
          // facet state, not resting chrome.
          id: 'results-toolbar',
          file: 'components/search/RefinedResults.tsx',
          edge: 'top',
          collapses: true,
          px: { base: 55, md: 55, lg: 51 },
          pin: 'sticky top-14',
          evidence: ['md:top-18', 'border-b', 'pt-2', 'pb-2.5'],
        },
      ],
      budget: {
        base: { rest: 179, scrolled: 124 },
        md: { rest: 163, scrolled: 72 },
        lg: { rest: 159, scrolled: 72 },
      },
    },

    closet: {
      label: '/closet — filter toolbar',
      pieces: [
        {
          // pt-2.5 + h-9 input row (36) + pb-2.5 = 56, hairline-free.
          id: 'closet-toolbar',
          file: 'components/closet/ClosetFilterControls.tsx',
          edge: 'top',
          collapses: true,
          px: { base: 56, md: 56, lg: 56 },
          pin: 'sticky top-14',
          evidence: ['md:top-18', 'pt-2.5', 'pb-2.5', 'h-9'],
        },
      ],
      budget: {
        base: { rest: 180, scrolled: 124 },
        md: { rest: 164, scrolled: 72 },
        lg: { rest: 164, scrolled: 72 },
      },
    },

    pdp: {
      label: '/item/[id] — buy dock over the tab bar',
      pieces: [
        {
          // Price stack (24 + meta 14 ×2 = 52 worst) + pt-2.5 + pb-3 +
          // hairline = 75; floats on the 68px tab bar below md.
          // useDockScrollPad(75) raises the shared pad to the 143px union.
          id: 'buy-dock',
          file: 'components/pdp/PdpBuyDock.tsx',
          edge: 'bottom',
          px: { base: 75, md: 75, lg: 'lg:hidden' },
          offset: { base: 'bottom-17', md: 'md:bottom-0', lg: 'lg:hidden' },
          pin: 'fixed inset-x-0',
          evidence: ['pb-3', 'pt-2.5', 'border-t', 'useDockScrollPad(75'],
        },
      ],
      budget: {
        base: { rest: 199, scrolled: 199 },
        md: { rest: 183, scrolled: 147 },
        lg: { rest: 108, scrolled: 72 },
      },
    },

    'auction-detail': {
      label: '/auctions/[id] — bid dock over the tab bar',
      pieces: [
        {
          // Bid stack (38) vs lg button (52) → 52 + pt-2.5 + pb-3 +
          // hairline = 75; same bottom-17 grammar as the buy dock.
          // useDockScrollPad(75) raises the shared pad to the 143px union.
          id: 'bid-dock',
          file: 'components/auctions/AuctionBidDock.tsx',
          edge: 'bottom',
          px: { base: 75, md: 75, lg: 'lg:hidden' },
          offset: {
            base: 'bottom-[calc(68px',
            md: 'md:bottom-0',
            lg: 'lg:hidden',
          },
          pin: 'fixed inset-x-0',
          evidence: ['pb-3', 'pt-2.5', 'border-t', 'useDockScrollPad(75'],
        },
      ],
      budget: {
        base: { rest: 199, scrolled: 199 },
        md: { rest: 183, scrolled: 147 },
        lg: { rest: 108, scrolled: 72 },
      },
    },

    checkout: {
      label: '/checkout — enclosed flow, commit bar (no tab bar)',
      dropsShared: ['mobile-tab-bar'],
      pieces: [
        {
          // py-3 + lg button (52) + hairline = 77. Enclosed flow drops
          // the tab bar, so the bar pins at the viewport edge (safe-area
          // only); useDockScrollPad(9) covers the 77px-vs-68px pad gap.
          id: 'commit-bar',
          file: 'components/checkout/CheckoutAside.tsx',
          edge: 'bottom',
          px: { base: 77, md: 77, lg: 'lg:hidden' },
          offset: {
            // Same env() class at base and md — safe-area inset resolves
            // to 0 where absent, so no breakpoint split is needed.
            base: 'bottom-[env(safe-area-inset-bottom',
            md: 'bottom-[env(safe-area-inset-bottom',
            lg: 'lg:hidden',
          },
          pin: 'fixed inset-x-0',
          evidence: ['py-3', 'border-t', 'useDockScrollPad'],
        },
      ],
      budget: {
        base: { rest: 133, scrolled: 133 },
        md: { rest: 185, scrolled: 149 },
        lg: { rest: 108, scrolled: 72 },
      },
    },
  },
};
