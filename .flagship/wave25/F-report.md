# W25-F — Enforcement report

**Status:** COMPLETE — all four detectors wired, all in-scope aspect literals migrated to role rungs, web CI job added.

## 1. CI — `web` job in `.github/workflows/ci-gates.yml`

- Added `web/**` to both `pull_request` and `push` `paths` filters (previously web changes didn't trigger the workflow at all).
- Added `web` job matching existing job style: checkout → setup-node 22 (`cache-dependency-path: web/package-lock.json`) → `npm ci` (web has its **own lockfile** — verified `npm ci --dry-run` resolves clean, no `--legacy-peer-deps` needed) → `npx tsc --noEmit` → `npx eslint src/` → `node scripts/anti-patterns.mjs`, all `working-directory: web`, 15-min timeout.

## 2. New detectors in `web/scripts/anti-patterns.mjs`

All use the existing `check(id, title, reportOnly)` harness and report `file:line` + snippet.

| id | state | scope |
|---|---|---|
| `primitive-token-reference` | enforced, 0 hits | any `var(--primitive-*)` in src — §5.2 pre-guard |
| `raw-hex-in-component` | enforced, 0 hits | `#[0-9a-fA-F]{3,8}` outside an 11-entry allowlist, each entry commented (token tier `theme/tokens.ts`, accent palette, fixture theme data, two @media print stylesheets, theme-less `global-error.tsx`, high-contrast overrides in `AccessibilityPrefs.tsx`, generated icons/manifest, `themeColor` meta in `layout.tsx`). Zero unexpected hits — no report-only fallback needed. |
| `aspect-off-rung` | enforced, 0 hits | JSX literals `aspectRatio={0.8}` / `{16 / 10}` / `{'0.8'}` / `="0.8"`, `aspectRatio:` literals inside `style={{…}}` objects (numeric or quoted), `aspect-[…]`/`aspect-N` classes. Dynamic usage (`{var}`, `x ?? fallback`, `String(aspectRatio)`) and `aspectRatio: <num>` **data fields** in fixtures/API projections pass by construction — those are intrinsic media metadata per the media pipeline contract, not frame geometry. |
| `backdrop-blur-chrome` | enforced, 0 hits | any `backdrop-blur*` utility outside a 4-entry transition list |

## 3. Aspect-literal migration

The audit's "~10 literals" undercounted — the tree had **66 literal sites across ~54 files**. All were migrated except the two W25-A-owned files (see deferred list below).

- `0.8` / `4 / 5` → `aspect-product` (exact 4/5)
- `0.75` → `aspect-portrait` (exact 3/4)
- `0.85` (BoardGrid, OutfitCard) → `aspect-product` — nearest rung, per brief's prefer-mapping directive
- `0.9` (AuthShell collage) → `aspect-square` — 1:1 reads as the honest collage grammar; equidistant from product
- `1` → `aspect-square` — **no custom rung added**: Tailwind v4 ships `aspect-square` natively and it was already in use (`moodboards/page.tsx`); documented in the globals.css rungs comment so the vocabulary stays explicit
- `4 / 3` / `'4 / 3'` → `aspect-landscape`
- `16 / 9` → `aspect-video`; `16 / 10` / `1.6` → `aspect-hero` (exact)
- `11 / 14` (CreateFlow thumb) → prop dropped; the `h-14 w-11` box already fixes 11:14 — a rung class would be dead code
- `2.4` (ReviewStep doc preview) → `aspect-video` (nearest rung; wide-document strip, slight crop change)
- `3 / 4` / `1` in `components/auctions/*` → **not touched (W25-A)**

Mechanics: `aspectRatio={N}` props were removed and the rung class merged onto the same wrapper (`AppImage` applies `className` to the div that previously carried the inline `aspect-ratio` style — identical geometry). `style={{ aspectRatio: '…' }}` sites (Skeletons, gallery `<video>` thumbs, BoardGrid/OutfitCard/VisualSearchCamera frames) became `aspect-*` classes.

## 4. Verification

- `node scripts/anti-patterns.mjs` → **exit 0** — 11/11 enforced detectors clean, 0 violations (run report: `.flagship/wave25/F-antipatterns-run.md`)
- `npx tsc --noEmit` → clean
- `npx eslint` on all 53 changed files → clean
- `npm ci --dry-run` (web) → resolves clean — confirms CI install command

## Deferred / transition entries (note for the wave)

- `backdrop-blur-chrome` transition list: the 4 sticky-chrome sites still present at verification time are all **W25-C-owned** (`MobileTabBar.tsx:75`, `ProfileTabs.tsx:67`, `RefinedResults.tsx:242`, `AssetMobileTradeDock.tsx:29`). Their removal hadn't landed in this tree; the detector is enforced and the entries should be dropped once W25-C's edit lands (any *new* blur site still fails immediately).
- `aspect-off-rung` deferred list: `components/auctions/AuctionCard.tsx:183` (`{3 / 4}` → portrait) and `components/auctions/create/AuctionItemPicker.tsx:46` (`{1}` → square) — W25-A do-not-touch; entries in `ASPECT_DEFERRED_FILES` pending their migration.
- Not flagged by design: data-driven fallbacks (`unit.aspectRatio ?? 0.75` in FeedUnits/MasonryTypes/LooksMoodboards/etc., `aspectRatio: <num>` fixture/API fields) — intrinsic ratios are legitimately numeric per DESIGN-SYSTEM.md media contract.
