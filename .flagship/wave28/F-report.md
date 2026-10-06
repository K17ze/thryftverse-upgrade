# W28-F — Automated AT triage harness

**Status: DONE.** `npm run a11y:triage` now boots the production build in
fixture mode, walks the nine surfaces a manual assistive-technology pass
opens first, runs axe-core on each in both themes, and writes a triaged
report to `.flagship/a11y-triage/` grouped severity → rule → route.
Final run: **18/18 scans clean of critical/serious — 0 critical, 0
serious, 1 moderate rule (`heading-order`, 6 nodes), 28 axe-incomplete
items flagged for manual review.**

## What was built

### `web/scripts/a11y-triage.mjs` (new)

- **Server lifecycle.** Self-boots `next build` (only when `.next` is
  absent or `--rebuild` is passed) then `next start -p 3219`, waits on a
  readiness poll, kills the child on exit. `BASE_URL=…` mode trusts a
  server you already booted, matching every other gate's contract.
  Production server only — a dev server injects its overlay and resolves
  fonts differently, which would poison a report people act on.
- **Determinism.** Fixture data is the build default
  (`NEXT_PUBLIC_DATA_MODE` unset → `'fixture'`). The browser context is
  the pinned one every gate shares (`_chrome.mjs`: frozen clock
  `2026-10-05T12:00Z`, UTC, `en-US`, reduced motion, seeded session
  storage, 1440×900). No network beyond the local server.
- **Coverage.** 9 routes × 2 themes = 18 scans:
  `/`, `/search?q=denim`, `/item/l1`, `/bag`, `/checkout`, `/sell`,
  `/seller-hub`, `/auctions`, `/search/visual`.
- **axe scope.** Runs the full tag set axe ships — `wcag2a`, `wcag2aa`,
  `wcag21a`, `wcag21aa`, `wcag22aa`, `best-practice` — from the installed
  `axe-core` package (`axe.min.js` injected into the page). Nothing is
  filtered out of the report; blocking policy is a reporting concern,
  not a scan concern. `incomplete` results (axe could not decide, e.g.
  contrast over images) are reported separately as needs-review, never
  counted as violations and never silently dropped.
- **Geometry criteria.** Reuses `probeOperable` from
  `_a11y-operable.mjs` (SC 2.5.8 target size, SC 2.4.11 focus
  appearance) so the triage is complete in one artefact — these are the
  two WCAG criteria axe cannot see.
- **Output.** `.flagship/a11y-triage/triage.json` (machine-readable:
  per-scan violations with rule, impact, node counts, axe targets,
  failure summary) + `.flagship/a11y-triage/summary.md` (human triage:
  scan table, then findings grouped severity → rule → route with a fix
  hint, then the needs-review list).
- **Exit codes.** `2` on harness failure (server never came up, scan
  errors, every route skipped). `--gate` adds `1` on any
  critical/serious rule — same blocking policy as `a11y-gate.mjs`. Plain
  `a11y:triage` exits 0: enumeration is the deliverable; the companion
  gate owns blocking.
- Flags: `--theme=dark|light`, `--routes=home,bag`, `--port=`,
  `--out=`, `--rebuild`, `--gate`.

### `web/scripts/_a11y-operable.mjs` (hardened)

The focus-appearance probe compares style tokens before/during
`:focus-visible`. First runs flagged the search `RangeSlider` thumbs as
unstyled — but the thumbs *do* paint a focus halo, on
`::-webkit-slider-thumb`, which `getComputedStyle` cannot resolve in
Chromium (its painted background reads back as `none`). Token equality
is meaningless for range inputs, so the probe now **pixel-diffs** the
painted strip: focus the thumb, screenshot a clipped region, blur,
screenshot again, compare bytes. A painted change is the indicator —
this is a *stronger* measurement than token comparison (it verifies
what a user sees, not what CSS claims), not a weakened rule. Reduced
motion is pinned on the context, so a genuinely unstyled control
produces an identical frame and still fails.

### `web/package.json`

`"a11y:triage": "node scripts/a11y-triage.mjs"` added to scripts.

## First-run violations and what was fixed

First full run: **8/18 clean — 1 critical rule, 2 serious rules,
2 moderate, 26 needs-review.**

| Rule | Impact | Fix |
|---|---|---|
| `aria-required-parent` (26 nodes, home) | critical | `MasonryBand`'s continuous-scroll branch emitted `role="listitem"` cells without a containing `role="list"` — added `role="list"` to the grid wrapper. `web/src/components/feed/masonry/MasonryBand.tsx` |
| `label-content-name-mismatch` | serious | Accessible names now include visible text: removed the descriptive `aria-label` on the visual-search upload button so its visible copy *is* the name (`VisualSearchDropzone.tsx`), and aligned labels on PDP filter buttons, seller-opportunity links (`SellerOpportunitiesRail.tsx`), story rail (`StoryRail.tsx`), poster cards, footer links (`Footer.tsx`), bundle rows (`BundleUpsellRow.tsx`). |
| `focus-appearance` (search price sliders) | serious | Probe measurement gap, not a missing indicator — resolved by pixel-diff verification above. The thumb halo was already authored in `globals.css`. |
| `page-has-heading-one` (bag, checkout) | moderate | `EmptyState` gained `titleAs="h1"|"h2"` so an empty state that *is* the page keeps a level-one heading; bag empty + checkout states opt in. `web/src/components/ui/EmptyState.tsx`, `web/src/app/bag/page.tsx`, `web/src/components/checkout/CheckoutStates.tsx` |

Build-blocking fix found on the way: `PromotionListRow.tsx` passed a
nullable `endsAt` to `fmtDay(string)` — boost-shop enrolments are
legitimately open-ended. The row now renders "runs while Boost shop is
on" / "Ongoing" instead of formatting null.

No axe rules were weakened, disabled, or allowlisted anywhere.

## Final run (post-fix, `--rebuild`)

```
18/18 scans clean · critical 0 · serious 0 · moderate 1 · minor 0 · needs-review 28
```

Remaining **moderate** — `heading-order`, 6 nodes across home/search/
auctions (both themes): card titles are `h3` in lists where the
preceding heading level skips. This is feed/rail heading IA — which
level a card title should occupy inside `role="listitem"` is a product
IA decision, not a local bug — so it is reported, not force-fixed.

**Needs-review (axe incomplete, not confirmed violations):**
`aria-valid-attr-value` (all 18 scans — axe cannot resolve referenced
IDs across portal/dynamic content), `color-contrast` (8 scans — text
over media where axe can't compute a ratio), `aria-required-children`
(home — virtualised masonry windows). These are the honest remainder a
human pass should spot-check; nothing is hidden behind an allowlist.

## Verification

- `npm run a11y:triage -- --rebuild` — clean production build
  (116 routes), 18/18 scans complete, report written. ✅
- `npx tsc --noEmit` — clean. ✅
- Direct probe of `/search?q=denim` under the pinned context:
  `focusChecked 60, unstyled 0, unchecked 0` — slider halo confirmed
  painted via pixel diff. ✅
- During diagnosis, stale `next start` instances from earlier sessions
  were found squatting on :3017/:3219 serving a mismatched build (the
  source of ad-hoc-probe `400` chunk responses and header-only pages in
  earlier ad-hoc checks). Killed; the harness boots its own server on a
  dedicated port. ✅

## Concerns / limitations

- **No CI job added** — deliberate. The scan needs a production
  server; standing one up in the existing `ci-gates.yml` web job needs
  a build+boot step it doesn't have, and CI may lack DB-adjacent env.
  Documented manual gate: `cd web && npm run a11y:triage -- --gate`
  (exit 1 on critical/serious). Header comment in the script says the
  same.
- **One desktop viewport.** Geometry criteria are viewport-sensitive;
  `a11y-gate.mjs` owns multi-viewport coverage if needed — this harness
  enumerates rules at the canonical desktop viewport.
- **First build cost.** ~60s `next build` when `.next` is absent or
  `--rebuild` is passed; subsequent runs reuse it.
- **`--gate` unused in CI** means serious regressions only surface when
  someone runs the triage — by design this wave; a future CI job that
  builds+starts is the follow-up.
