# W29-T5 — Primitive promotion: SegmentedControl → ui/, Chip extension, TradeFormComposer radius

## Changes

1. **SegmentedControl promoted** — `git mv` `web/src/components/feed/SegmentedControl.tsx` →
   `web/src/components/ui/SegmentedControl.tsx` (implementation intact). All 11 importers updated to
   `@/components/ui/SegmentedControl`: `app/poster/archive/page.tsx`, `catalogimport/ReviewStep.tsx`,
   `coown/asset/diligence/VerificationDemandForm.tsx`, `coown/asset/PricePanel.tsx`,
   `coown/asset/trading/TradeFormComposer.tsx`, `coown/LeaderboardView.tsx`, `coown/MarketTapeView.tsx`,
   `moodboard/detail/MoodboardViewArea.tsx`, `poster/activity/PosterActivityList.tsx`,
   `seller/hub/SellerRevenueSection.tsx`, `seller/ListingManagementToolbar.tsx`. No feed/ barrel
   exists; no stragglers. Added to DESIGN-SYSTEM.md §Primitives.

2. **Chip extension** — `ui/Chip.tsx` gained `onRemove` (+ `removeLabel`, defaults "Remove") and
   `href`. Remove mode renders a span shell (nested button inside button is invalid) with the label
   in a `useId()`-id'd, `max-w-72 truncate` node the remove button's `aria-describedby` reads —
   the chips-combobox pattern. `href` renders `next/link` with identical chip styling. Ref widened to
   `HTMLButtonElement | HTMLAnchorElement | HTMLSpanElement` (no callers pass refs). Clone migrations:
   - `ClosetFilterControls.tsx` — local `RemovableChip` now delegates to `<Chip onRemove>` (whole-chip
     click-to-remove → dedicated × affordance, matching the active-filters pattern).
   - `ActiveFilterChips.tsx` — hand-rolled span container/textId/describedby markup replaced by
     `<Chip onRemove>`; swatch kept aria-hidden inside the label node (`inline-block` to survive the
     inline text context); focus handoff via `pendingFocus` + `querySelectorAll('button')` unchanged.
   - `RefinedResults.tsx` — related-searches chip-styled `Link` → `<Chip href>`; dead `next/link`
     import removed, `Chip` imported.

3. **TradeFormComposer radius audit** — 4 rungs → 2: shell `md`→`lg` (field rung, same as inputs) and
   thumbs `sm`→`md`, % presets `rounded`(4)→`md`, steppers stay `md`, inputs stay `lg`. Concentric:
   12px shell − 4px `p-1` gutter = 8px thumb.

4. Import-path-only touches on PricePanel/LeaderboardView/MarketTapeView — zero behavioural edits.

## Verification

- `npx tsc --noEmit` — clean (0 errors).
- `npx eslint` on all 16 touched files — clean.
- `node scripts/anti-patterns.mjs` — 12/12 enforced detectors clean, 0 violations
  (1 report-only `aria-label-text-mismatch` is pre-existing in `inbox/GroupInfoHero.tsx`, not this track).
- `grep -rn "feed/SegmentedControl" web/src` — 0 remaining imports/references.

## Notes

- `ui/Chip.tsx` received a mid-flight concurrent edit (AnchorHTMLAttributes interface merge →
  intersection cast on the Link spread). Worked around it per campaign rules; the landed form typechecks.
- No commits made.
