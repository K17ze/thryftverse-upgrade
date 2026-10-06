# wave32 · Task E — O4 rgba()/hsla()/rgb() literal detector + triage

Scope: finding O4 — 63 `rgba(` literals in `web/src` outside the
`raw-hex-in-component` detector's reach. Detector + classification only;
NO fixes, NO web/src edits, NO package.json wiring.

## Raw inventory

67 functional-colour occurrences across 7 files (`rgba(` ×63, `rgb(` ×4;
`hsla(`/`hsl(` ×0 — the detector covers them anyway for completeness):

| Location | Occurrences | Disposition |
|---|---|---|
| `web/src/theme/tokens.ts` | 40 | **Scope-excluded** — design-token definitions; the rgba → CSS-var source of truth (globals.css mirrors these) |
| `web/src/lib/accent/accent.ts` | 20 | **Scope-excluded** — accent palette, token-tier data; the same exemption `raw-hex-in-component` grants it in `anti-patterns.mjs:233` |
| `web/src/components/pulse/PulseFeedSkeleton.tsx:25` | 3 | class-a — see below |
| `web/src/components/visualsearch/VisualSearchRefinementBar.tsx:129` | 1 | class-a |
| `web/src/components/visualsearch/VisualSearchFilterPanel.tsx:233` | 1 | class-a |
| `web/src/components/search/facetCounts.ts:224` | 1 | class-a |
| `web/src/components/search/useResultsChips.ts:16` | 1 | class-a |

## Classification — counts by class

**a = 5 sites (7 occurrences) · b = 0 · c = 0.** No fix backlog exists —
O4 closes as an audit, not a fix wave. Full reasons in
`.flagship/wave32/rgba-triage.json`; summary:

- **`PulseFeedSkeleton.tsx:25` (3× `rgba(255,255,255,*)`)** — on-media
  sheen: a 3-stop white-alpha shimmer ramp over the opaque `bg-scrim-ink`
  stage. The `.skeleton` pair (`globals.css:642-651`) is opaque theme
  surfaces and the scrim tokens (`--media-overlay-scrim`, `--overlay`,
  `--scrim-text-*`) are single dark fills — no token expresses an
  on-media sheen *gradient*. Legitimate alpha-on-the-fly; the only
  cleaner expression would be a `skeleton-scrim` `@utility` in
  globals.css, which is out of scope.
- **The four `rgb(${…})` swatch sites** — data-driven colour, same
  class-a convention the wave31 style-triage used for facet swatches
  ("colour comes from the record, not the design system"). The tuple is a
  `COLOR_VOCAB` anchor (`visualSearchTypes.ts:115-135`) or a
  photo-detected `attr.rgb` from the attribute engine — a colour chip
  must render the item's *actual* colour, which is domain data.

## Class-b/c backlog — files for the next fix wave

**None.** Every in-scope literal is class-a. If a later wave wants zero
functional-colour literals on principle, the only candidate is a
`skeleton-scrim`/`@utility` extraction for PulseFeedSkeleton — polish,
not a defect.

## Deliverables

- `web/scripts/_rgba-literals.mjs` — report-only sibling detector
  (same harness/strip/report conventions as `anti-patterns.mjs` +
  `_style-literals.mjs`). Walks `web/src/**/*.{ts,tsx,jsx}`, strips
  comments length-preservingly, matches `(?<![\w-])(rgba|hsla|rgb|hsl)\(`
  case-insensitively, excludes the token tier / satori / manifest files
  listed in its header, and consults `rgba-triage.json` by `file:line`.
  Class-a entries exempt; class-b/c and un-triaged sites print as WARN
  table rows. **Always exits 0** — promotion to blocking lands with the
  fix wave.
- `.flagship/wave32/rgba-triage.json` — the classification authority,
  same shape as `wave31/style-triage.json` (`sites[]` of
  `{file, line, class, property, action, reason}` + `counts` + `scope`).
- `.flagship/wave32/rgba-literals.md` — generated report (rewritten on
  every run; `--report <path>` overrides the output location).

## Verification

- `node --check web/scripts/_rgba-literals.mjs` → clean.
- `node web/scripts/_rgba-literals.mjs` → `WARN rgba-literals 0
  (report-only)` · `7/7 occurrences exempt by triage` · exit 0;
  report written to `.flagship/wave32/rgba-literals.md`.
- Exclusion sanity: 1593 of 1599 files in scope — the 6 excluded are
  `theme/tokens.ts`, `lib/motion/tokens.ts`, `lib/accent/accent.ts`,
  `app/icon.tsx`, `app/apple-icon.tsx`, `app/manifest.ts`.
- Negative check: renaming a triage entry off `file:line` re-lists the
  site as un-triaged (allowlist is exact-key, same as _style-literals).

## Intended wiring (not applied — package.json/workflows are shared)

1. `web/package.json` scripts, next to `style:triage`:
   `"rgba:triage": "node scripts/_rgba-literals.mjs"`.
2. Long-term home: fold into `anti-patterns.mjs` as a register check
   beside `raw-hex-in-component` — first as `reportOnly: true` for a
   burn-in wave, then enforced once the triage file is proven stable.
   The standalone script stays useful for the `--report` override.
3. CI: add `npm run rgba:triage` to the `web` job in
   `.github/workflows/ci-gates.yml` only after step 2 promotes it to
   enforced — report-only steps add noise without blocking value.

## Notes for the orchestrator

- O4's "some are token-replaceable defects" hypothesis did **not** hold —
  the literal population is concentrated exactly where it belongs (the
  token tier itself holds 60/67 occurrences) and the remainder is all
  legitimately dynamic. Recommend closing O4 with this triage as
  evidence; the detector keeps it at zero drift from here on.
- `counts` in `rgba-triage.json` is site-count (5), not
  occurrence-count (7) — PulseFeedSkeleton's three stops share one
  `file:line` key, matching the wave31 allowlist granularity.
