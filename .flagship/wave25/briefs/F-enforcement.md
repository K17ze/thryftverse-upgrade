# W25-F — Enforcement: web CI job + new detectors + aspect-literal fixes

Source: audits — web/ has zero CI coverage; anti-pattern register runs manually; ~10 hardcoded aspectRatio literals bypass the role rungs.

## Requirements

1. CI: add a `web` job to `.github/workflows/ci-gates.yml` (read it first, match existing job style): `working-directory: web`, `npm ci` (check web has package-lock.json — if the repo uses the root lockfile, use `npm --prefix web ci` or the repo's convention), `npx tsc --noEmit`, `npx eslint src/`, `node scripts/anti-patterns.mjs`. If a web lockfile doesn't exist, note it in the report and use the safest install command consistent with other jobs.
2. New detectors in `web/scripts/anti-patterns.mjs` (match the file's existing check(id,title,reportOnly) harness):
   - `primitive-token-reference`: fail on `var(--primitive-` in component files (there is no primitive tier today — this pre-guards §5.2).
   - `raw-hex-in-component`: fail on `/#[0-9a-fA-F]{3,8}\b/` hex literals in `web/src/**` component/page files EXCEPT documented allowlist (inspect current hits first — known legit sites: print stylesheets OrderReceipt.tsx / fulfilment label page, theme-less global-error.tsx, high-contrast overrides in AccessibilityPrefs.tsx, icons/manifests/fixtures). Encode the allowlist as a small explicit list with a comment per entry; start the check report-only if there are more than ~10 unexpected hits and list them in the report.
   - `aspect-off-rung`: fail on hardcoded aspectRatio literals (`aspectRatio: '0.8'`, `aspectRatio={0.8}`, `aspect-[N/M]` class) outside the @utility rungs — allow dynamic `String(aspectRatio)`/`aspectRatio: variable` data-driven usage and skeleton mirrors.
   - `backdrop-blur-chrome`: fail on `backdrop-blur` in layout/chrome/sticky surfaces (allow media overlays if any remain — check current state; W25-C is removing the 4 chrome sites in parallel, so code the detector and verify against the tree you get; if sites remain because another agent's edit hasn't landed, mark them and note it).
3. Fix the ~10 hardcoded aspectRatio literals to the role rungs (globals.css @utility aspect-*: aspect-product≈0.8, aspect-portrait=3/4, aspect-landscape=4/3, aspect-video, aspect-hero, aspect-story — read the rungs in web/src/app/globals.css first):
   - PdpGallery.tsx:173,369 (`'0.8'`), :178,374 (`0.8`), :415 prop is dynamic — leave
   - BundleBuilder.tsx:82,346 (`'0.8'`), LooksGrid.tsx:59 (`'0.8'`) → aspect-product
   - ClosetGrid.tsx:179 (`'0.75'`) → aspect-portrait
   - BoardGrid.tsx:34, OutfitCard.tsx:37 (`'0.85'`) — no rung: either map to nearest rung with justification or add a sanctioned rung (prefer mapping to aspect-product/portrait; check visual context)
   - VisualSearchCamera.tsx:138 (`'4 / 3'`) → aspect-landscape
   - NotInterestedReasonSheet.tsx:53, FeedExplanationSheet.tsx:264 (`aspectRatio={1}`) — no square rung exists; add `aspect-square` rung only if the @theme already defines square OR map to closest — read globals.css first and pick the sanctioned approach
4. Verify: `cd web && node scripts/anti-patterns.mjs` exits 0 after your changes; `npx tsc --noEmit` clean; `npx eslint src/` clean on changed files.

## Constraints
- Do NOT touch: layout/MobileTabBar.tsx, profile/ProfileTabs.tsx, search/RefinedResults.tsx, AssetMobileTradeDock.tsx (W25-C owns), auctions/live bid components (W25-A).
- Detectors must report file:line per violation like existing checks.
- Report file: `.flagship/wave25/F-report.md`; return status, files changed, test summary, concerns.
