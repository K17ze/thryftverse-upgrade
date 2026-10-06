# Wave 33 — I report: O14 component-tier visual regression for the ui/ primitives

**Scope:** Ship per-component VRT alongside the design system — the repo's pragmatic equivalent of @ebay/skin's per-story VRT (no Storybook; a fixture-mode catalogue route is the story surface). Reuses the existing `_chrome.mjs` / `_visual-settle.mjs` / `_png.mjs` settle+diff machinery; nothing was re-implemented.

**Verdict: shipped and verified.** 8 component surfaces × 2 themes = 16 committed baselines, byte-identical re-capture on the same tree, corruption → FAIL → restore → PASS, and the full dated opt-out lifecycle verified per-component.

---

## What was built

### 1. The catalogue — `web/src/app/dev/component-catalogue/`

| File | Role |
|---|---|
| `page.tsx` | Server shell. `if (DATA_MODE === 'live') notFound()` — the codebase's own fixture/live split (same mechanism `moodboard`, `co-own/pools` pages use) is the production gate: a live build 404s the route, fixture/demo deploys and the VRT harness render it. `robots: noindex,nofollow`; not in `sitemap.ts` (static allowlist). Reads `?section=` and validates against the registry. |
| `sections.ts` | Neutral registry (`CATALOGUE_SECTIONS` + `CatalogueSectionId`). Separate module on purpose — a server component reading a value export from a `'use client'` file gets a client-reference proxy, not the array (first build's 500 proved it; this is the fix, not a workaround). |
| `ComponentCatalogue.tsx` | The specimen sheets. Imports the **real** primitives from `@/components/ui/*` — no demo copies. All props literal; controlled components get fixed values + no-op handlers; no `Date`/`Math.random`/live data. |

Coverage per primitive (one sheet = one deterministic frame):

- **Button** — 5 variants (primary/secondary/quiet/outline/danger) × 3 sizes + per-variant disabled, icon + iconFilled, fullWidth.
- **IconButton** — all 7 mutually-exclusive chrome flags + default canvas state (onMedia/onMediaFilled/onMediaQuiet rendered on a `bg-scrim-ink` stage so the scrim grammar is legible), filled glyph, size band, disabled, `href` link-chrome branch, `iconClassName` tints (`text-rating-star`, `text-commerce-trust`, `text-danger-text`).
- **Chip** — toggle rest/selected, icon, removable token (`onRemove` + `removeLabel`), `href` navigation chip, disabled.
- **SegmentedControl** — 2-option and 3-option with count badges.
- **Notice** — all 5 tones on card edge with icons, `edge="band"`, quiet action slot.
- **Section** — bordered/unbordered, `href` "See all" chrome, quiet `action` affordance.
- **DataTable** — populated table with tri-state sort pinned on a numeric column, `rowHeader`, `hideBelow` column, plus the `isLoading` skeleton state.
- **RangeSlider** — spread thumbs, price-distribution histogram, coincident thumbs (the z-order edge case), disabled.

`?section=<id>` renders one sheet (what the surfaces pin); bare `/dev/component-catalogue` stacks all sheets for a human browsing in dev/fixture mode.

### 2. Chrome isolation — `AppShell.tsx:16`

`/dev` added to `CHROMELESS_PREFIXES`. The catalogue renders on the bare `<main>` canvas — a header/footer/tab-bar change can never produce a component diff, and a component restyle can never flag a page baseline. (Chromeless routes also skip the onboarding/age gates, so the harness needs no seeded session to see the sheet.)

### 3. Harness wiring — `web/scripts/_visual-surfaces.mjs`

- `COMPONENT_SURFACES` — 8 declared surfaces, `cmp-*-1280` ids, `1280px` width, heights **fitted** to measured content depth (+~40px raster headroom). Fitted on purpose: `diffRatio` divides by total pixels, so a mostly-blank canvas dilutes real drift toward the pass threshold — and `shoot()` pins `fullPage:false`, so under-declaring silently drops the bottom of a sheet from coverage.
- `SURFACE_SETS = { pages, components }` + `resolveSurfaceSet()` — `--set=pages` is the default everywhere, so existing scripts, CI and muscle memory are unchanged.
- `manifestFileName(set, theme)` — pages keep `manifest-<theme>.json`; components write `manifest-components-<theme>.json`. The manifest is what makes a PNG a baseline; two tiers can never overwrite each other's record.
- `allDeclaredSurfaceIds()` — opt-out validation accepts the union (a `cmp-*` entry is valid debt whichever gate reads the file).
- `parseSurfaceArg(value, surfaces)` — parameterized; the pages path is behaviour-identical.

`visual-capture.mjs` and `visual-gate.mjs` each gained only the `--set` flag and set-aware manifest writes (`surfaceSet` recorded in manifest + report JSON). Diff, thresholds, verdicts, `--approve`, `--fail-on-drift`, bounded settles, frozen clock — all inherited unchanged.

### 4. Baselines — `research/audit-views/visual-baseline/`

16 PNGs (`cmp-*-1280__{dark,light}.png`) + `manifest-components-{dark,light}.json`, same directory and conventions as the page tier. The shared `opt-out.json` governs both tiers.

### 5. Scripts — `web/package.json`

```json
"visual:components":          "node scripts/visual-gate.mjs --set=components --theme=both",
"visual:components:capture":  "node scripts/visual-capture.mjs --set=components --theme=both",
"visual:components:approve":  "node scripts/visual-gate.mjs --set=components --theme=both --approve",
```

## Verification evidence

**Determinism** — fresh capture written, then gate re-rendered all 8 surfaces in both themes against the just-written baselines:

```
PASS  cmp-button-1280 / cmp-icon-button-1280 / cmp-chip-1280 / cmp-segmented-1280 /
      cmp-notice-1280 / cmp-section-1280 / cmp-data-table-1280 / cmp-range-slider-1280
[dark]  8/8 clean · [light] 8/8 clean — every verdict "identical" (byte-equal sha)
```

**Corruption test** — a 320×160 magenta block painted into `cmp-chip-1280__dark.png`:

```
FAIL  cmp-chip-1280  51360px 13.375%  box 80,60,321,160   → exit 1
restore → PASS identical → exit 0
```

**Opt-out lifecycle** — baseline removed + dated entry added → `OPT-OUT` (non-blocking, loud); entry expired → `NO-BASELINE` (blocking, exit 1); restored → `PASS`. Per-component exemptions work through the shared `opt-out.json` exactly like the page tier.

**Pages-tier regression** — `--set=pages` default path re-run (`home-1440`, `settings-1440`): settings identical; home shows pre-existing 0.114% DRIFT (box 1044,560,188,112 — feed content drift in the page tier, below the 2% block threshold, predates this change). Shared machinery untouched in behaviour.

**Static gates** — `npx tsc --noEmit` clean; `npx eslint .` 0 errors (3 pre-existing warnings in unrelated files); `npm run anti-patterns` 13/13 enforced detectors clean (1603 files, +3 for the catalogue).

**Production gating** — route 404s under `NEXT_PUBLIC_DATA_MODE=live` via `notFound()` (static-verified: `DATA_MODE` is inlined at build by `next.config`'s fixture/live split — the same contract every other gated page uses). Not runtime-verified: flipping this checkout to a live build requires `NEXT_PUBLIC_API_BASE_URL` and a second build pass; the gate is a one-line compile-time constant check, not runtime logic.

## Honest limits

- **Single theme-pair, single viewport.** 1280px @1x, dark + light. No mobile-width component pass — the primitives' responsive behaviour (e.g. `hideBelow` DataTable columns) is only covered at ≥1280px.
- **Rest states only.** No hover/focus/pressed captures — `settle()` deliberately blurs and parks the pointer. Interaction states would need a second harness pass that injects `:hover`/`:focus-visible` deterministically; out of scope here. `isLoading` is covered because it's an SSR-attainable prop state.
- **On-media stage is flat `bg-scrim-ink`, not real imagery.** Deterministic by necessity; it validates the scrim-text/drop-shadow grammar against the worst-case dark scrim, not against a bright photo.
- **The sheet is a dev instrument, not documentation.** It carries meta labels for reviewers; it is not a styleguide and isn't linked from the app.
- **CI wiring deliberately left to the orchestrator** — `npm run visual:components` is the entry point (needs `npm run build && npx next start -p 3017`); adding it to the gate pipeline alongside `visual:gate` is a one-line CI change outside this slice.

## Notes for the orchestrator

- **Do not commit `backend/api/src/routes/verificationRecords.ts` from this work** — it was modified in the working tree mid-session by a parallel agent/sibling task (tree was verified clean at start). Untouched by this slice.
- `.flagship/upx-2026-10/upx2-anti-patterns.md` diff is the anti-patterns runner's own regenerated report (file count 1600→1603).
- New baselines + manifests under `research/audit-views/visual-baseline/cmp-*` must land in the same commit as this change — without them the components gate reports NO-BASELINE, which is blocking by design.
