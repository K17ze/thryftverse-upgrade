# Wave 31 — Spike C: Next.js 16.3 adoption gate (web/)

**Worktree:** `thryftverse-next16` · branch `feat/web-flagship-app-feel` · fixture mode only
**Target:** Next `15.5.26` → `16.3.8` (latest 16.3.x per `npm view next@16.3`), `eslint-config-next@16.3.8`, plus `cacheComponents` + `partialPrefetching` and `'use cache'` on `/`, `/search`, `/item/[id]`.

## Verdict: **HOLD — do not adopt**

All functional gates are green on 16.3.8 (build, tsc, anti-patterns — **zero app-code changes needed for the version jump itself**), but the **perf budget gate fails on all 14 surfaces** (77/145 routes over) because first-load JS regresses on every route — +33% raw bytes across the app and up to +240% gzip on lean routes. This is a Next 16 core/chunk-graph regression, **not** a Turbopack artifact: the webpack build on 16.3.8 shows the same magnitude. `cacheComponents`/`'use cache'` do not change client bundles (±0.1%).

## Measured before/after

Method: 15.5.26 numbers come from the printed `next build` table (gzip) and `.next-15/app-build-manifest.json` (raw). 16.3.8 numbers come from `.next/diagnostics/route-bundle-stats.json` (raw bytes + chunk list), gzip-summed — methodology verified: gzip-summing 15.5 manifest files reproduces the printed table exactly (347/385/334 kB), and the served HTML `<script>` set matches the chunk list (e.g. `/search`: 32 scripts ≈ listed chunks; `/about`: 24 scripts served).

| Route | 15.5.26 raw | 15.5.26 gzip | 16.3.8 raw (no flags) | 16.3.8 gzip | 16.3.8 +cacheComponents gzip | Δ gzip |
|---|---|---|---|---|---|---|
| `/` | 1,174,551 B | 347.5 kB | 1,363,337 B | 407.1 kB | 407.5 kB | **+17.3%** |
| `/search` | 1,306,969 B | 385.3 kB | 1,470,440 B | 437.5 kB | 437.7 kB | **+13.6%** |
| `/item/[id]` | 1,141,796 B | 333.9 kB | 1,383,864 B | 408.7 kB | 408.6 kB | **+22.4%** |
| `/about` (floor route) | 353,745 B | 103.7 kB | 1,198,867 B | 353.2 kB | 353.6 kB | **+240.8%** |
| `/profile` | 1,191,135 B | 348.5 kB | — | — | 427.9 kB | **+22.8%** |
| `/agents/ledger` | 1,021,112 B | 288.0 kB | — | — | 385.5 kB | **+33.8%** |
| `/inbox/[id]/info` | 1,339,476 B | 391.2 kB | — | — | 445.4 kB | **+13.8%** |
| **all 145 routes, raw Σ** | 137.5 MB | — | — | — | **183.0 MB** | **+33.1%** |

webpack-16.3.8 spot-check (served-HTML script gzip-sum): `/about` = 379.6 kB gzip (vs Turbopack 353.6, vs 15.5-webpack 103.7) — regression is bundler-independent.

Full per-route data: `baseline15-routes.csv`, `next16-plain-routes.csv`, `next16-cachecomponents-routes.csv`, `compare.csv` in this directory.

## Gates

| Gate | 15.5.26 | 16.3.8 (+flags) | Verdict |
|---|---|---|---|
| `npm run build` | ✓ 117 pages, webpack 73s cold | ✓ 151 entries, Turbopack ~25s compile; `◐` partial-prerender on all dynamic routes; `/`+`/search` show `Revalidate 15m` | green, faster |
| `npx tsc --noEmit` | ✓ 0 errors | ✓ 0 errors | green |
| `node scripts/anti-patterns.mjs` | ✓ 12/12 clean | ✓ 12/12 clean | green |
| `npm run perf:budget` | ✓ 0 violations (worst 1308.1/1464.8 KB) | ✗ **77 routes over, all 14 surfaces OVER** (worst +15% over budget; floor routes +231% raw vs baseline) | **red** |
| `npm run lint` | green under eslint-config-next@15 | ✗ 341 errors / 150 files — eslint-plugin-react-hooks v6 rules newly enabled (`react-hooks/refs` 178, `set-state-in-effect` 126, `purity` 29) | **red** (fixable by pinning rules off, not minimal) |

## What was required to get here (minimal diffs, all left in worktree)

- `web/package.json` + lockfile: `next@15.5.26→16.3.8`, `eslint-config-next@15.5.26→16.3.8`.
- `@next/codemod`: `upgrade` short-circuited (already at target); `next-async-request-api` ran over 1634 files → **0 changes** (app was already fully async).
- `web/eslint.config.mjs`: rewritten to flat config — `eslint-config-next@16` no longer works through `FlatCompat.extends` ("Converting circular structure to JSON").
- `web/next.config.ts`: `+ cacheComponents: true, partialPrefetching: true` (both are **top-level stable flags** in 16.3.8, not `experimental.*`).
- `web/src/components/layout/AppShell.tsx`: split into `AppShell` (Suspense boundary) + `AppShellInner` — `usePathname()` is a prerender blocker under cacheComponents and sits above every route. **One boundary fixed all 144 routes.**
- `web/src/app/page.tsx` → `src/app/HomeClient.tsx`: `/` was a `'use client'` page (can't take `'use cache'`); split into a cached async server shell + existing client body.
- `web/src/app/search/page.tsx`, `web/src/app/item/[id]/page.tsx`: `'use cache'` in the page component.
- `web/scripts/check-perf-budgets.mjs`: Next 16 emits **no `app-build-manifest.json`** (webpack or Turbopack); gate now falls back to `diagnostics/route-bundle-stats.json` (`firstLoadUncompressedJsBytes` = same raw-byte metric).
- `web/tsconfig.json`: Next auto-edited (`jsx: react-jsx`, `.next/dev/types` include); pruned stale distDir includes.

## Blockers / caveats for adoption

1. **First-load JS regression (hard blocker vs the decision rule).** Every route carries ~+845 KiB raw / ~+250 kB gzip more first-load JS on 16.3.8 — 23–31 `<script>` tags even on near-empty routes vs 15.5's ~10. Verified on both bundlers; unaffected by cacheComponents. Root cause candidates: Next 16 hoists the full layout/providers client-module graph (incl. react-query/zustand/fixture-adjacent modules — chunks literally containing fixture strings are first-load on `/about`) into every entrypoint, plus ~+27% larger framework shared set (345→439 KiB raw). Needs upstream investigation or a webpack-style chunking strategy knob before budgets can hold.
2. **Lint gate.** 341 new errors are eslint-plugin-react-hooks v6 strictness (`refs`, `set-state-in-effect`, `purity`) — real code smells but a separate cleanup wave, not a spike fix.
3. **cacheComponents value is currently neutered.** The single AppShell Suspense boundary puts the entire app below the fallback → prerendered shells are ~25–65 KB of head+skip-link, no chrome. Real "app-shell" benefit needs pathname logic moved into per-route-group layouts (auth/onboarding routes vs chromed routes) — a restructure, not a spike diff.
4. Dev-loop notes: Turbopack FS cache made rebuilds fast (~7.6s warm). npx/npm cache hit transient Windows EBUSY locks; retry sufficed. Node v24.16.0 satisfies the 20.9+ floor.

## Bottom line

The version upgrade is mechanically trivial for this codebase (0 app-code changes to build clean). It fails the adopt rule on **perf budgets** alone — recommend HOLD pending a Next 16.4+ re-spike or an upstream answer on the first-load chunk-graph inflation. If leadership wants it anyway, the escape hatches are: raise `perf-budgets.json` jsBytes ~15–35% per surface (accepts a real wire-cost regression on every surface), and/or ship `next build --webpack` (equally affected), and gate lint with the new rules disabled — none recommended.

Nothing committed; spike diff left in worktree for review. To revert cleanly: `git checkout web/package.json web/package-lock.json web/next.config.ts web/eslint.config.mjs web/tsconfig.json web/scripts/check-perf-budgets.mjs web/src` (plus `rm web/src/app/HomeClient.tsx`) and `cd web && npm install` to restore 15.5.26 node_modules.
