# W29-T5 — Primitive promotion: SegmentedControl → ui/, Chip extension, TradeFormComposer radius (P2)

## Problem
`web/src/components/feed/SegmentedControl.tsx` is a de facto shared primitive — 13 importers across 6+ domains — but lives in `components/feed/`, is absent from DESIGN-SYSTEM.md §Primitives, and its location invites re-invention. `ui/Chip` lacks `onRemove` and link rendering → ~6 hand-rolled chip clones (`ActiveFilterChips`, `ClosetFilterControls`, `RefinedResults`). `TradeFormComposer.tsx` exceeds the ≤2-non-avatar-radius budget (4 rungs: sm/md/lg/base-4).

## Required changes
1. **Promote SegmentedControl** → `web/src/components/ui/SegmentedControl.tsx` (git-mv semantics: move the file, keep its implementation intact). Update all importer paths:
   - `src/app/poster/archive/page.tsx`
   - `src/components/catalogimport/ReviewStep.tsx`
   - `src/components/coown/asset/diligence/VerificationDemandForm.tsx`
   - `src/components/coown/asset/PricePanel.tsx`
   - `src/components/coown/asset/trading/TradeFormComposer.tsx`
   - `src/components/coown/LeaderboardView.tsx`
   - `src/components/coown/MarketTapeView.tsx`
   - `src/components/moodboard/detail/MoodboardViewArea.tsx`
   - `src/components/poster/activity/PosterActivityList.tsx`
   - `src/components/seller/hub/SellerRevenueSection.tsx`
   - `src/components/seller/ListingManagementToolbar.tsx`
   - Re-grep `SegmentedControl` after moving; catch stragglers. Check whether feed/ index/barrel re-exports it (update barrels).
   - Add it to DESIGN-SYSTEM.md §Primitives listing (one line, match existing format).
2. **Chip extension** — `web/src/components/ui/Chip.tsx`: add `onRemove?: () => void` (renders a remove affordance inside the chip — check aria/keyboard: remove is a nested button, 44px not required inside a 32-36px chip but the remove glyph needs its own label + stopPropagation) and `href?: string` → render as `next/link` with identical chip styling. Then migrate the clones:
   - `components/closet/ClosetFilterControls.tsx:65` (h-8 border-brand-border pill)
   - `components/search/ActiveFilterChips.tsx:104,108,128`
   - `components/search/RefinedResults.tsx:442` (chip-styled Link)
   Only convert genuine chips — verify each site is a chip role (filter token / removable selection / compact category link).
3. **TradeFormComposer radius audit** — `components/coown/asset/trading/TradeFormComposer.tsx` currently uses 4 radius rungs (sm,md,lg + base). Pin to ≤2 non-avatar radii per DESIGN-SYSTEM.md §Geometry (radius communicates role: 8-12px compact utility, 12-16px media/fields). Keep hierarchy intact — consolidate the incidental ones, don't flatten semantics.
4. While in `MarketTapeView`/`LeaderboardView`/`PricePanel` (import-path touch only): NO behavioral edits — imports only, except TradeFormComposer where you own the radius fix.

## Ownership
The listed files + `ui/SegmentedControl.tsx` (new path), `ui/Chip.tsx`, DESIGN-SYSTEM.md. Do NOT touch VerificationFlow.tsx, DemandList.tsx, PriceAlertsView.tsx, LiveNowCard.tsx (other track), and do NOT touch IconButton.tsx.

## Verify
`cd web && npx tsc --noEmit` clean; `npx eslint` touched files clean; `node scripts/anti-patterns.mjs` 0 violations; grep proves zero remaining `feed/SegmentedControl` imports.

## Report
Write `.flagship/wave29/T5-report.md` via heredoc. Return ≤10 lines.
