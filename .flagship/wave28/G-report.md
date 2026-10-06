# W28-G — Performance budgets + gate — report

Status: **delivered** (static gate green; beacon tagging shipped; field-side enforcement honestly documented as sink-present/query-absent).

Note: the brief file `briefs/G-perf-budgets.md` truncates mid-sentence at
requirement (c) ("…tags beacons with the surface and a query/repor"). Read as:
surface-tagged beacons plus a reporting path. Interpretation and findings below.

## Investigation findings

- **`web/src/lib/vitals.ts`** — already the single telemetry seam: `onLCP/onINP/
  onCLS/onFCP/onTTFB`, beacon → `POST /analytics/events/batch` in live mode,
  console in dev, deliberate no-op in fixture production. Payload carried
  `surface: 'web'` (hardcoded platform label) and `route` (pathname) — **surface
  was tagged, but only as the platform, not the product surface**.
- **Sink (`backend/api/src/routes/analytics.ts:80`)** — real and durable:
  Redis list (`analytics:<event>`, capped 1000) plus Postgres
  `analytics_events` insert, and `payload.surface` is already lifted into a
  queryable `surface` column (`analytics.ts:124`). So beacons ARE stored.
  **What does not exist: any query/reporting endpoint that reads
  `analytics_events` for vitals** (only GDPR delete + retention sweep/policy).
  Field-side budget enforcement therefore has nowhere to run yet; this wave
  ships the taxonomy + tagging that makes such a query meaningful, and the
  per-surface LCP/INP/CLS targets live in the config ready for it.
- **Build manifest** — `.next/app-build-manifest.json` `pages` map lists every
  JS/CSS file per entrypoint, already including shared framework chunks
  (`webpack-*`, `main-app-*`, `4bd1b696-*`, `1255-*`). Route first-load JS =
  byte sum of the `.js` union per `/page` entry. `BUILD_DIST_DIR` env /
  `distDir` redirect is supported by both `next.config.ts` and the script.
- **Existing perf infra** — `web/scripts/perf-gate.mjs` is a *lab* gate
  (Playwright + live server, baseline drift vs CWV absolutes). The new script
  is complementary and much cheaper: static bytes, no browser, no server —
  suitable as a hard CI gate.
- **Existing CI** — `ci-gates.yml` has a `web` job (tsc/eslint/anti-patterns)
  but no build step; warn-only precedent exists (`surface-density`,
  `continue-on-error: true`).

## Files

| File | Change |
|---|---|
| `web/perf-budgets.json` | **New.** Single source of truth: `segmentToSurface` (first URL segment → product surface, 14 surfaces), `defaultSurface`, `defaults`, and per-surface `{jsBytes, lcpMs, inpMs, cls}`. `jsBytes` = raw on-disk first-load JS budget, calibrated ~20% above wave-28 measured maxima (e.g. messaging worst 1282.5 KB → 1500000). |
| `web/scripts/check-perf-budgets.mjs` | **New.** Static gate. Reads `<dist>/app-build-manifest.json`, sums `.js` bytes per `/page` route, maps route → surface via the config, fails (exit 1) on any route over its surface budget; `--warn` exits 0, `--verbose` prints all 140 routes, `--dist`/`BUILD_DIST_DIR` select the build dir. Exit 2 + guidance on missing manifest. |
| `web/src/lib/perf-surfaces.ts` | **New.** `surfaceForPathname()` — applies the config's `segmentToSurface` at runtime so beacon attribution and the static budget share one taxonomy. |
| `web/src/lib/vitals.ts` | **Edit.** Beacon payload: `surface` now carries the product surface (was hardcoded `'web'`), new `platform: 'web'` preserves the old column semantics, `route` unchanged. Dev-doc comment updated. No behaviour change to observer wiring or sink posture. |
| `web/package.json` | **Edit.** `+"perf:budget": "node scripts/check-perf-budgets.mjs"`. |
| `.github/workflows/ci-gates.yml` | **Edit.** New `web-perf-budget` job: npm ci → `npm run build` → `npm run perf:budget`, `continue-on-error: true` (report-only until burned in; the script itself is a real gate — drop the flag to promote). |

## Verification

- `node scripts/check-perf-budgets.mjs --dist=.next-verify` — **exit 0**;
  140 routes, 14 surfaces, all under budget (worst: `/inbox/[id]/info`
  1282.5 KB / 1464.8 KB).
- Failure path proven: config with `home.jsBytes=100000` → `/` flagged OVER,
  **exit 1**; same with `--warn` → **exit 0**; missing manifest → **exit 2**
  with "run npm run build" guidance.
- `npm run perf:budget` (default `.next`) runs and even warns on the stale
  manifest/file mismatch present in this workspace (see concerns).
- `npx eslint src/lib/vitals.ts src/lib/perf-surfaces.ts` — clean.
- `npx tsc --noEmit` — **no errors in any file this wave touched**. The run
  exits 2 only on `src/components/orders/OrderSaleReceiptSection.tsx`, an
  untracked in-flight file from sibling wave A (`useOrderSaleReceipt` not yet
  exported from `order-queries`). Not this wave's scope.

## Concerns for the parent agent

1. **Workspace is mid-flight multi-wave.** A fresh `npm run build` currently
   fails before budgets can be measured end-to-end on `.next`: wave A's
   `OrderSaleReceiptSection.tsx` has type errors, and an earlier run hit a
   stale-`tsbuildinfo` "root file" error for wave B's deleted
   `PriceFacetGroup.tsx`. The gate was verified against `.next-verify` (a real
   238-entry build). Once sibling waves land, `npm run build && npm run
   perf:budget` is the documented sequence.
2. **`web/.next` is stale/partial** (9 entries, seller-hub only, Oct 5) — the
   gate correctly flags it, but anyone running `perf:budget` without a fresh
   build will see that; the script emits a manifest/file-mismatch warning.
3. **Field side is tagged, not enforced.** Beacons land in `analytics_events`
   with per-surface `surface` values, but no reporting query exists — that's
   a follow-up (e.g. p75 rollup per surface vs `lcpMs/inpMs/cls` in
   `perf-budgets.json`).
4. **Budgets are raw bytes, not gzip** — intentionally self-consistent for
   drift; absolute values look ~3–4× wire size. Calibrated ~20% above current;
   tighten as bundles diet.
5. **CI job is non-blocking** (`continue-on-error: true`) per the brief's
   allowance — promote to blocking by removing one line once it proves stable
   on CI hardware (first run will also validate fixture-mode `next build` in
   CI, which the web job doesn't otherwise exercise).
6. No commit made, per instructions.
