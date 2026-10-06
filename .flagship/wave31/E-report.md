# Wave 31 — E-report: visual regression, durable and double-theme

Scope owned: `web/scripts/visual-capture.mjs`, `web/scripts/visual-gate.mjs`,
`web/scripts/_visual-surfaces.mjs`, new `web/scripts/_visual-settle.mjs`,
`research/audit-views/visual-baseline/**`, `.github/workflows/ci-gates.yml`
(web-visual-regression job only), `web/package.json` (script wiring only).

All baselines captured in fixture mode (`NEXT_PUBLIC_DATA_MODE` unset →
`'fixture'`, the default per `web/next.config.ts`) against a production build
(`next start -p 3020`). Fixture mode is legitimate for baselines: the gate
compares the pinned fixture render, not live data.

## Baseline inventory (surface × theme)

16 declared surfaces × 2 themes = 32 PNG baselines committed under
`research/audit-views/visual-baseline/` plus `manifest-dark.json`,
`manifest-light.json`, and `opt-out.json`.

| surface | dark | light |
|---|---|---|
| home-1440 | ✓ | ✓ |
| home-390 | ✓ | ✓ |
| browse-1440 | ✓ | ✓ |
| browse-390 | ✓ | ✓ |
| search-1440 | ✓ | ✓ |
| item-1440 | ✓ | ✓ |
| item-390 | ✓ | ✓ |
| creator-1440 | ✓ | ✓ |
| auctions-1440 | ✓ | ✓ |
| collections-1440 | ✓ | ✓ |
| saved-1440 | ✓ | ✓ |
| sell-1440 | ✓ | ✓ |
| wallet-1440 | ✓ | ✓ |
| inbox-1440 | ✓ | ✓ |
| settings-1440 | ✓ | ✓ |
| statement-1440 | ✓ | ✓ |

Theme flip verified mechanically: `home-1440` dark bg pixel = `(10,10,10)`,
light = `(255,255,255)`, 24.7% of pixels differ. Theme comes from Playwright
`colorScheme` emulation → `prefers-color-scheme` → `data-theme` attribute
(`layout.tsx` inline script; no stored `thryftverse.theme` key in the pinned
fixture session, so the media query wins).

Total baseline dir: ~11 MB. No light-mode flag needed — `--theme=light`
already existed; `--theme=both` was added for one-command double-theme runs.

## Gate behaviour changes (`visual-gate.mjs`)

- **`--theme=both`**: one run evaluates both themes, writes
  `visual-report-dark.json` and `visual-report-light.json`, aggregates the
  exit code.
- **NO-BASELINE now blocks for declared surfaces** (it already counted toward
  exit 1; the verdict is now loud — `NOBASE` line, note names the missing file,
  summary says "no-baseline surfaces are not coverage"). The surface is still
  opened and screenshotted so the current frame lands in `visual-current/`
  as evidence.
- **Opt-out via dated manifest only**: `visual-baseline/opt-out.json` —
  `{ "entries": [{ "id", "theme": dark|light|both, "expires": "YYYY-MM-DD",
  "reason", "by" }] }`. An active entry yields verdict `OPT-OUT` (reported,
  non-blocking). Entries that are undated, reasonless, for undeclared ids, or
  stale (baseline exists) produce warnings and are ignored; **expired entries
  revert to NO-BASELINE** with an explicit note.
- **Approve path**: `--approve` flag or `VISUAL_APPROVE=1` (also
  `npm run visual:approve` = `--theme=both --approve`). Promotes the current
  capture to the baseline for every surface that moved (FAIL, DRIFT,
  NO-BASELINE, OPT-OUT — http failures and run errors are never approvable),
  marks verdict `APPROVED`, and rewrites `manifest-<theme>.json` entries
  (sha256, bytes, `approvedAt`) so the manifest stays truthful. Commit the
  baseline dir to land an intentional change.
- `HARNESS_VERSION` moved to `_visual-surfaces.mjs` so capture and the gate's
  approve path share the constant.

## Capture fixes (`visual-capture.mjs`)

- **Bug fix**: manifest `bytes` field serialised the raw Buffer → the
  committed `manifest-dark.json` was **78 MB**. Now stores `bytes.length`;
  manifest is ~9 KB.
- `--theme=both` added (loops themes on one browser, writes both manifests).
- A run that captures nothing or has failures now exits 1.

## Durability fix: `_visual-settle.mjs` (new)

Root cause found while proving the gate: renders **flip-flopped between runs**
(statement-1440 swung 97%, auctions ~19%, browse ~7%). Cause: `next/image`
optimises on demand; on a cold `.next/cache` (every CI run) an in-frame image
fetch exceeds the 2 s `decode()` race in `_chrome.mjs#settle`, so the shot
sometimes contains the image, sometimes not. `_visual-settle.mjs` waits
(bounded, 12 s) until every in/near-viewport image has finished loading —
off-viewport lazy images are correctly not awaited. Called before every shot
in both capture and gate. After the fix: two consecutive full gate runs are
byte-identical or sub-threshold on 31/32 baselines; the one recurring
`browse-1440` light drift (~0.2–0.35%, moving horizontal band ~112 px tall —
a rail settling at a slightly different offset) sits under the 2% drift
threshold and is non-blocking.

## CI (`ci-gates.yml` web-visual-regression)

- Removed the per-runner `actions/cache` baseline step — the committed
  `research/audit-views/visual-baseline/` is restored by checkout, so **every
  run blocks on drift from the first run**; no "first run records baselines"
  hole remains.
- Single step: `npm run visual:gate -- --theme=both` against the committed
  baseline dir; `next start` is killed even on failure and the gate's exit
  code is preserved.
- Artifact upload of `visual-current/` (captures, diffs, both reports) kept.

## Verification evidence (all locally, server `next start -p 3020`, fixture mode)

| Proof | Result |
|---|---|
| `visual:capture --theme=both` | 16/16 dark + 16/16 light, 0 failures |
| `visual:gate --theme=both` on committed baselines | exit 0 — dark 16/16 clean, light 15/16 + 1 drift (0.34% < 2%) |
| Corrupted baseline (light PNG over dark) | FAIL 99.9% diff, exit 1 |
| Baseline deleted | NO-BASELINE, exit 1 (blocking) |
| opt-out entry, future `expires` | OPT-OUT, exit 0 |
| opt-out entry, past `expires` | NO-BASELINE again + warning, exit 1 |
| `--approve` with missing baseline | APPROVED — PNG copied, manifest updated with `approvedAt`, exit 0; next run PASS identical |
| Repeat full gate ×2 | identical/stable, exit 0 |

Residual known issues for follow-up (outside this slice — needs `web/src`
or shared `_chrome.mjs`):
- `/accessibility` intermittently logs `400 Bad Request` resource failures and
  rendered one run with a textured background that later runs did not show;
  the committed baseline matches the stable (flat) render. Worth tracing which
  asset 400s.
- `browse-1440` light shows a recurring sub-threshold drift band (~0.2–0.35%);
  candidate source is a horizontally scrolling rail not fully pinned.
- `_chrome.mjs#settle`'s 2 s decode cap remains for non-visual probes by
  design; `_visual-settle.mjs` covers the pixel path.
