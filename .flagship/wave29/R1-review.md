# W29-R1 — Review of T1 (aspect rungs) + T6 (polish batch)

Reviewed against briefs, reports, and live source. Independent verification runs:
`npx tsc --noEmit` clean; `node scripts/anti-patterns.mjs` 12/12 enforced, 0
violations (+1 pre-existing report-only WARN, aria-label-text-mismatch —
matches T6's note); `eslint` on T6 files clean; `css-coverage.mjs --strict`
reproduces T1's exact numbers (757 tokens / 741 found / 5 local / 11 missing /
exit 1).

## T1 — CONFIRMED-CORRECT

- globals.css:203-207 — five `--aspect-*` keys in the literal `@theme` block
  (169-208), OUTSIDE every `@thryft-tokens:begin/end` marker region (nearest
  markers: radius-bare 170-172, color-aliases 211-260). Compiler-safe.
- Built CSS (.next/static/css/64fe03dea7e4a35b.css) emits
  `.aspect-product{aspect-ratio:var(--aspect-product)}` etc. + all five vars —
  the `@theme` mechanism on tailwindcss 4.1.13 is real; `@utility` fallback
  not needed, as reported.
- Bonus fixes verified real: `--text-body-strong` (305-308, outside markers)
  consumed by SmartSellCard.tsx:84; `.clamp-3` (823-828) consumed by
  CollectionHeader.tsx:167. Both emit in built CSS.
- css-coverage.mjs: `--strict` exits 1 on missing / 0 without flag (verified
  by direct run); exit codes documented in header; component-local `<style>`
  bucket (line 163 regex) and NON_UTILITY keywords (56-65) present and sane.
- package.json:12 `css:coverage`; ci-gates.yml web job: `npm run build` +
  `npm run css:coverage -- --strict` after anti-patterns (90-109), honest
  build-requirement comments + `continue-on-error: true` with a stated
  promotion path. Matches brief item 3.
- DESIGN-SYSTEM.md:109-112 documents all five rungs under the token grammar.
- tsc is now clean (the foreign Chip.tsx/RefinedResults.tsx errors T1 reported
  have since been resolved by that track).

### T1 findings

- LIMIT (moderate): css-coverage.mjs:55 TOKEN regex rejects every `:`-
  containing token, so ALL variant-prefixed utilities (sm:/md:/hover:/
  focus-visible:/peer-…) bypass coverage — not just the one
  `hover:border-border-strong` the report cites. The gate only checks bare
  class tokens; it would still have caught the aspect-* bug (bare names), so
  this is a scope limitation, not a correctness defect — but the CI comment
  "proves every class token the component tree applies" overstates coverage.
- NIT (cosmetic): `--text-body-strong` is not listed in the DESIGN-SYSTEM.md
  type-scale line (114-124) — undocumented rung. Outside the brief's stated
  requirement.
- Report honesty: CONFIRMED — every claim reproduced, including exit codes,
  token counts, and the foreign-edit disclaimer.

## T6 — CONFIRMED-CORRECT

1. PulseFeedSkeleton — `bg-scrim-ink` stage + scrim-alpha shimmer via Skeleton
   `style` prop; `.skeleton`'s `animation: shimmer` still applies (keyframes
   animate background-position; inline background+size override only the
   gradient). Correct fix for the light-panel defect.
2. AgentsHub — `xl:divide-y-0` + per-cell `xl:border-b` wrappers (BotRow has
   no className prop; wrapper divs carry keys correctly). Grammar matches
   MemberResults.tsx:55-57.
   NIT (cosmetic): the container keeps `border-y`, so at xl the last grid
   row's cell border-b abuts the container border-b → a doubled hairline at
   the bottom edge (MemberResults has no container border-y). P4 blemish.
3. usePosterWorkflow — `progress` removed from deps; `progressMs` ref banks
   elapsed in cleanup; the `[frame]` reset effect is declared BEFORE the
   ticker so React's destroys-then-creates ordering resets then re-arms —
   verified correct against lines 174-202. Hold-pause resume, next()/prev()
   setProgress(0), fixture `tick`/AbortSignal all preserved.
4. Skeleton convergence — VerificationFlow.tsx:59-68 + PriceAlertsView.tsx:
   hand-rolled `.skeleton` divs → `ui/Skeleton` with matching radii (default
   rounded-md; rounded-sm/rounded-lg passed through).
5. DemandList — filled strip (rounded-md bg-surface-alt/bg-danger-subtle)
   flattened to a flat text-meta line; `text-danger-text` on overdue kept;
   judgment call sound (the row Link is the affordance, strip was a hint).
6. LiveNowCard — SKIPPED per brief Ownership ("Do NOT touch LiveNowCard.tsx");
   file is being concurrently modified by a parallel track (aspect-rung +
   scrim-token adoption visible in its diff). Correct call.
7. Focus idiom — ZERO `outline-text-primary`/focus-outline sites remain in
   src/. All 8 claimed sites converged to `focus-visible:ring-2 ring-brand`;
   peer-checkbox marks use `peer-focus-visible:ring-2 … ring-offset-surface`
   on the CheckMark sibling (input keeps `peer sr-only`, tab-focus intact);
   ClosetMediaMosaic uses `ring-inset` correctly for the full-bleed clip;
   moodboards/page.tsx:218 already on ring grammar. Skipped sites' reasons
   check out (SortablePhotoStrip/PriceChart/SearchLanding already ring-*).
8. Camera stroke — VisualSearchCamera.tsx:202 `border-3`→`border-4` unified
   with CameraSheet.tsx:241. Shutter-ring affordance call is defensible
   (control affordance, not a field/focus stroke — ladder exempt).

## Dead-class reports — REAL, repair needed (foreign files, not T1/T6 scope)

- `bg-canvas` — src/components/pulse/PulseFeed.tsx:280. No `--color-canvas`
  exists (color grammar: background/surface*/scrim*); absent from built CSS.
  The aside's ONLY background class → renders transparent. Should be
  `bg-background` (or `bg-surface`). REAL.
- `border-border-default` + `hover:border-border-strong` —
  src/app/auctions/my-bids/page.tsx:287. Grammar defines `--color-border` and
  `--color-border-subtle` only; neither class emits. Border falls back to
  currentColor (text-text-secondary — darker than the intended hairline) and
  the hover is a silent no-op. REAL. Repair: `border-border` +
  `hover:border-text-muted`-style grammar, or `border-border-subtle`.

## Collateral damage

None in T1-owned files: globals.css diff shows only additions attributed to
T1 (the `-@import "tailwindcss"` / `--tracking-label` edits are a foreign
track's source-boundary work, not deletions of unrelated code). T6 diffs are
minimal and surgical; unrelated hunks in the same files (role="status",
`min-h-6`, icon size 13→16, container max-w token swaps, tracking-wide
removal) are parallel tracks' a11y/grammar edits — benign and consistent
with their own briefs.

## Verdict

T1: CONFIRMED-CORRECT — all claims verified end-to-end; gate wired honestly.
T6: CONFIRMED-CORRECT — 7 items done + 1 correctly skipped per ownership.
Defects: 0 blocking. Noted: (a) css-coverage variant-prefixed-token blind
spot; (b) AgentsHub xl double hairline (P4); (c) body-strong doc gap (P5).
The two reported dead classes are REAL and should be routed to their owner
tracks for repair.
