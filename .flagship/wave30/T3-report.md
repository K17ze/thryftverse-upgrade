# W30-T3 — Desktop chrome compression on home

## Goal
Compress home's 3 stacked desktop chrome bands (masthead → dept nav → feed control bar)
toward ~140px without removing any control. Mobile (<lg) untouched.

## Band map (rendered source)
| Band | Component | Sticky? | Before (lg+) | After (lg+) |
|------|-----------|---------|--------------|-------------|
| 1. Masthead (logo / search / utilities) | `src/components/layout/Header.tsx` inner row `h-14 md:h-18` | yes, `top-0 z-sticky` | 72px + 1px border = 73px | **73px — unchanged, out of scope** |
| 2. Department nav (Home/Explore/Pulse/Co-Own/Auctions/Live/Galleria) | `src/components/layout/DepartmentNav.tsx` inside `Header.tsx:70` rail wrapper | no — scrolls away | `h-11` 44px + border = 45px | `h-9` 36px + border = **37px** |
| 3. Feed control bar (For-you/Following tablist + signal chips + new-drops + refresh) | `src/components/home/HomeControlBar.tsx` (`CollapsibleChrome`, sticky `md:top-18`) | yes, collapsible on scroll-down | `py-2` + 44px `IconButton` driver = 60px + border = 61px | `lg:py-1`, all contents ≤36px, refresh negative-margined = 44px + border = **45px** |
| **Total (lg+)** | | | **~179px** | **~155px (−24px / −13%)** |

At md–lg (tablet rail): `HeaderDepartmentRail` links `py-2.5 → py-2` — band 2 ~42px → ~38px;
band 3 keeps the roomier sub-lg rhythm per "mobile unchanged" (bar compression is lg-scoped).

## Changes
- `src/components/layout/DepartmentNav.tsx`
  - `nav` `h-11 → h-9` (row 44 → 36px).
  - Links gained `after:absolute after:-inset-y-1 after:content-[""]` — the same hit-bleed
    grammar `ui/Chip` uses — so each link's press area stays a nominal 44px while the rail
    reads 36px. Doc comment updated.
- `src/components/layout/header/HeaderDepartmentRail.tsx`
  - Link `py-2.5 → py-2` (row ~41 → ~37px). No bleed added: the rail is `overflow-x-auto`,
    which clips any `::after` vertically — padding is the only lever there. Effective
    target ~37px, matching the effective ~36px chips already have inside their scroller.
- `src/components/home/HomeControlBar.tsx` (all compression `lg:`-scoped; <lg unchanged)
  - Bar `py-2` → `lg:py-1`.
  - Mode tabs `lg:h-9 → lg:h-8` + `lg:after:-inset-y-1` bleed → press area 40px (was 36).
  - "N new drops" dock `h-9 → h-8` + `relative` + `after:-inset-y-1` bleed → 40px (was 36).
  - Refresh `IconButton` `lg:-my-1` — the 44×44 target now fills the bar's own padding
    edge-to-edge instead of driving bar height (margin-box 36px ≤ content 36px).
  - Doc comment documents the compressed lg toolbar contract.

## Accessibility preserved
- tab/tabpanel wiring untouched — same single DOM tablist, `tabId`/`tabPanelId`/`idBase`
  props, `aria-selected`, `aria-controls`, roving `tabIndex`, automatic-activation keymap.
- Global `:focus-visible` 2px brand ring unchanged; no element removed or reordered.
- Hit targets at lg: nav links 44px nominal (bleed), refresh 44px (unchanged), chips 36px
  effective (unchanged — their `::after` bleed was already clipped by `overflow-x-auto`),
  mode tabs 40px (was 36), new-drops 40px (was 36). No control lost target size.
- No stickiness added — nav row still scrolls away; control bar still `CollapsibleChrome`.

## Why not ~140px
The remaining 15px gap lives entirely in band 1: the 72px masthead token (`md:h-18`) is
coupled to `md:top-18`, `h-[calc(100dvh-4.5rem)]` and `CollapsibleChrome.headerHeight()`
across ~15 files (inbox/pulse/poster viewport math, every pinned toolbar). That change is
outside this task's ownership (masthead is not "the nav row") — flagged for the orchestrator.
Merging bands 2+3 was rejected: the nav row is non-sticky global chrome while the control
bar is page-owned sticky/collapsible chrome — merging would remove its sticky behaviour
(a product decision) and crowd 7 links + flyouts + tabs + ~10 chips + refresh at 1024px.

## Risks / notes
- Nav-link `::after` bleed extends 4px above/below the 36px rail. The top 4px overlaps the
  sticky masthead's bottom border (z-sticky > z-elevated → masthead wins hit-testing, so
  ~40px of the 44 is effective); the bottom 4px overlaps the control bar's top padding —
  dead space, contested with chip bleed only at scrollY≈0 (nav scrolls away after 36px).
  Pointer entering that 4px top sliver counts as nav-link hover and can open a flyout —
  same grammar Chip already ships.
- `lg:-my-1` on `IconButton` relies on margin (not class-overridden height) — safe vs
  Tailwind's cascade ordering; the button still paints/hits 44px, flush inside the bar.
- Verified: `npx tsc --noEmit` clean; `npx eslint` clean on all three touched files.
