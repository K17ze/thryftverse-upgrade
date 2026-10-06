# W29-T1 — Dead aspect-rung classes — REPORT

## Status: COMPLETE (with reported findings for other tracks)

## What was wrong
`aspect-product` (62), `aspect-portrait` (20), `aspect-landscape` (19),
`aspect-hero` (8) — plus `aspect-story` (4), found during the hunt — were
applied across the tree but emitted zero CSS. The `--aspect-*` theme keys
were never declared in globals.css, so Tailwind had nothing to generate
from. Bare `<Skeleton className="aspect-portrait">` collapsed to 0 height —
the skeleton/final geometry mismatch the DESIGN-SYSTEM media contract bans.

## Changes (owned files only)

### web/src/app/globals.css
- Added five `--aspect-*` keys to the literal-value `@theme` block
  (alongside `--container-*`, lines ~193-211). Mechanism used: **`@theme`
  theme keys** — verified against the built bundle: Tailwind v4.1.13 emits
  `.aspect-<name>{aspect-ratio:var(--aspect-<name>)}` from `--aspect-*`
  keys (same mechanism as the built-in `aspect-video`). `@utility` was NOT
  needed. Values recovered from `git diff HEAD` — each rung replaced these
  literals: product <- 4/5 & 0.8, portrait <- 3/4 & 0.75, landscape <- 4/3,
  hero <- 16/10, story <- 9/16 (in-flight poster/archive rename).
- Added `--text-body-strong` (15/21/600/0) — faithful port of mobile
  `TypographyV2.bodyStrong`; the class was applied in SmartSellCard.tsx but
  the rung was never declared (same defect family). Verified emitting.
- Added `.clamp-3` beside `.clamp-1`/`.clamp-2` — used by
  CollectionHeader.tsx, previously dead. Verified emitting.
- No `@thryft-tokens:begin/end` marker regions touched.

### web/scripts/css-coverage.mjs
- Added `--strict` flag: exit 1 when any applied token has no rule
  (previously always exited 0 — report-only). Exit codes documented in the
  header comment.
- Added component-local `<style>` selector detection (`.name {` rules in
  template literals) — classes like `checkout-progress-fill`,
  `live-heart-float`, `ge-*` resolve at runtime and are now reported in a
  separate "component-local" bucket instead of missing.
- Added CSS keywords (`transparent`, `auto`, `none`, `black`, `white`, …)
  to NON_UTILITY — kills arbitrary-value fragment false positives.

### web/package.json
- `"css:coverage": "node scripts/css-coverage.mjs"`.

### .github/workflows/ci-gates.yml
- `web` job, after "Anti-pattern register": added
  `Build (CSS coverage input)` (`npm run build`) +
  `CSS coverage` (`npm run css:coverage -- --strict`).
- The script requires `.next/static/css` — the build step is therefore part
  of the gate, not optional; this is stated in the step comments.
- `continue-on-error: true` on the coverage step: --strict currently fails
  on known debt outside this track's ownership (see below). Promote to
  blocking by dropping the flag once resolved — same burn-in convention as
  web-perf-budget.

### web/DESIGN-SYSTEM.md
- One line added under the token grammar (after Radius): the five aspect
  rungs with their ratios and the skeleton-geometry contract.

## Verification

- `node scripts/anti-patterns.mjs` → 12/12 enforced detectors clean,
  0 violations (aspect-off-rung PASS).
- Built CSS (`.next/static/css/*.css`, 137,845 bytes): all five rungs emit
  (`.aspect-product/portrait/landscape/hero/story` + `--aspect-*` vars);
  `.text-body-strong` and `.clamp-3` also emit.
- `node scripts/css-coverage.mjs --strict` → 757 tokens, 741 found,
  5 component-local, 11 missing, exit 1.
- `npx tsc --noEmit` → 3 errors, ALL in foreign in-flight files
  (src/components/ui/Chip.tsx:61, src/components/search/RefinedResults.tsx:461/466
  — another track's Chip refactor, +119/+138 uncommitted lines). None in
  owned files. The concurrent edits also broke `next build` type-check;
  CSS is emitted before type-checking so coverage ran on a fresh bundle.

## Remaining findings — NOT fixed (outside ownership, reported)

Real dead classes (component-layer misuse, owner tracks should fix):
- `bg-canvas` — src/components/pulse/PulseFeed.tsx:280 (token is
  `bg-background`; no `canvas` in the color grammar).
- `border-border-default` — src/app/auctions/my-bids/page.tsx:287; sibling
  `hover:border-border-strong` on the same element is ALSO dead but
  invisible to the scanner (variant-prefixed tokens containing `:` are
  skipped by the TOKEN regex — scanner limitation, documented).
  Grammar only defines `--color-border`/`--color-border-subtle`.

Scanner false positives (prose, not classes) — counted in the 11:
- `Pre-bid`, `Bid`, `could`, `not`, `be`, `placed` — BidPanel.tsx, picked
  up from toast strings assigned to `const base` (CLASS_VARIABLE over-match).
- `Bids`, `the` — auctionTiming.ts; `about` — usePublicProfileWorkflow.ts.
  Same mechanism: prose in variables named base/action/etc.

Component-local rules (correctly resolved, no longer counted missing):
`checkout-progress-fill`, `live-heart-float`, `ge-body`, `ge-retry`,
`ge-title`.

## Concerns
- The `web` CI job now runs `next build`; it fits the 15-min budget
  (~2 min observed) but the foreign Chip.tsx/RefinedResults.tsx type errors
  currently break the build — the coverage step will fail until that track
  lands its fix. The coverage step is continue-on-error so the job itself
  still gates on tsc/eslint/anti-patterns as before.
- Foreign edits in flight: Chip.tsx, RefinedResults.tsx were modified
  mid-task by another agent (type errors are theirs; not reverted).
