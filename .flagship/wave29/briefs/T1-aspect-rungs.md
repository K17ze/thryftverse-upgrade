# W29-T1 — Dead aspect-rung classes (P0 systemic defect)

## Problem (verified)
~109 sites use `aspect-product` (×62), `aspect-portrait` (×20), `aspect-landscape` (×19), `aspect-hero` (×8). These emit ZERO CSS — the tokens were never defined in `web/src/app/globals.css` (0 `--aspect-*` keys; 0 occurrences in built `.next/static/css`). Bare `<Skeleton className="aspect-portrait">` collapses to 0 height — skeleton/final geometry mismatch, an explicit Pinterest-gate failure in DESIGN-SYSTEM.md. Media frames survive only because child `AppImage` carries its own `aspectRatio` prop.

## Root cause
Prior waves replaced literal `aspect-[x]` / `aspectRatio={x}` values with named rungs but never added the definitions. `web/scripts/anti-patterns.mjs` detector `aspect-off-rung` bans literals — it cannot see dead named classes.

## Required changes
1. In `web/src/app/globals.css`, add to an appropriate `@theme` block (follow the file's existing structure — tokens are declared as `--radius-*`, `--text-*` etc.):
   ```
   --aspect-product: 4 / 5;
   --aspect-portrait: 3 / 4;
   --aspect-landscape: 4 / 3;
   --aspect-hero: 16 / 10;
   ```
   These exact values are recovered from `git diff` — each rung directly replaced these literals (product←4/5 & 0.8, portrait←3/4 & 0.75, landscape←4/3, hero←16/10). Tailwind v4 generates `aspect-<name>` utilities from `--aspect-*` theme keys — verify this project's tailwind version emits them (check a built CSS artifact or the Tailwind docs for v4).
   If `@theme` does not emit `aspect-*` utilities in this setup, use `@utility aspect-product { aspect-ratio: 4 / 5; }` etc. instead — pick whichever actually emits CSS, and state which you used in the report.
2. Hunt for OTHER dead utility classes the same way: `web/scripts/css-coverage.mjs` exists and proves classes resolve in built CSS — run it (`node scripts/css-coverage.mjs`; read it first for invocation/build requirements). Fix or report any other dead classes it finds.
3. Wire css-coverage into enforcement: add an npm script (`"css:coverage"`) in web/package.json and a step in `.github/workflows/ci-gates.yml` `web` job after `node scripts/anti-patterns.mjs` (line ~90). If css-coverage requires a build artifact, document the requirement honestly in the step (name the script, don't fake a run).
4. One line in web/DESIGN-SYSTEM.md documenting the four aspect rungs under the geometry/media section.

## Ownership
`web/src/app/globals.css`, `web/scripts/css-coverage.mjs`, `web/package.json`, `.github/workflows/ci-gates.yml`, `web/DESIGN-SYSTEM.md`. Nothing else.

## Verify
`cd web && npx tsc --noEmit` clean; `node scripts/anti-patterns.mjs` still 0 violations; run css-coverage per its own contract and report the result honestly.

## Report
Write `.flagship/wave29/T1-report.md` via `cat > file <<'EOF'` heredoc (the write tool refuses gitignored paths). Return ≤10 lines: status, what you changed, verification output, concerns.
