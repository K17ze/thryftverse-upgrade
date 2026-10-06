# W27-C — @thryft/tokens compiled package — report

## Status: COMPLETE

A minimal real compiler now owns the highest-drift-risk token set. Single
JSON source → generated web CSS vars + generated mobile TS constants, with
drift gates that fail CI on hand-edits. No call sites were migrated.

## Design (least invasive honest option — recorded per brief)

- **Source of truth:** `tokens/tokens.json` (`@thryft/tokens`, name-only
  package — root has no npm workspaces and adding one would change install
  behaviour for every package, so the dir is deliberately not wired as a
  workspace dependency).
- **Compiler:** `scripts/tokens/compile.mjs` — zero-dependency Node script,
  deterministic (pure function of the JSON; re-run is idempotent).
- **Web output:** generated regions spliced *inside* `web/src/app/globals.css`
  between `/* @thryft-tokens:begin|end <id> */` markers — 9 regions:
  `theme-dark`, `theme-light` (all theme vars + elevation), `color-aliases`
  (the `--color-*` Tailwind alias map — new tokens get aliases automatically),
  `radius-bare`, `radius`, `ease-standard`, `upx1` (frame-locked motion
  durations, named easings, opacity-state washes, tracking ratios),
  `accents`, `density`. Output is **byte-compatible**: `git diff` of the file
  shows only the 18 marker comments added — every var, comment, and even the
  file's mixed 4/5-space comment continuations are reproduced.
- **Mobile output:** `frontend/src/theme/coreTokens.generated.ts` —
  `CORE_TOKENS` mirror with `TOKEN_CONTENT_HASH` (sha256 of the source).
- **Drift model (two independent gates):**
  1. `node scripts/tokens/compile.mjs --check` — new `token-drift` job in
     `ci-gates.yml` (no `npm ci` needed). Byte-diffs every generated region
     and the generated TS file, **and** value-checks the hand-authored
     mirrors it does not overwrite: `web/src/lib/motion/tokens.ts`,
     `constants/colors.ts`, `designTokens.ts`, `motionTokens.ts`,
     `accentPreference.ts`, `density.ts` (literal extraction, comment-safe).
  2. `frontend/src/__tests__/tokenSourceParity.test.ts` — vitest, runs in the
     existing `unit-tests` job; deep-asserts the mobile hand tables against
     the compiled source natively in TS.

  This is the "explicit drift-check comparing source vs hand file" option the
  brief allows for mobile — the generated module is the importable parity
  oracle; migrating `colors.ts`/`designTokens.ts` to consume it is a safe
  follow-up now that equality is machine-verified.
- **CI wiring:** `token-drift` job added; `tokens/**` and `scripts/tokens/**`
  added to the workflow path triggers. Root scripts: `npm run tokens:compile`
  / `tokens:check`.

## Files

| File | Change |
| --- | --- |
| `tokens/tokens.json` | NEW — source of truth (colors×2 themes, elevation, radius, spacing, motion incl. CSS scale, opacity state, tracking, 5 accent presets, density) |
| `tokens/package.json`, `tokens/README.md` | NEW — package + docs incl. intentional deltas |
| `scripts/tokens/compile.mjs` | NEW — compiler + `--check` drift gate |
| `web/src/app/globals.css` | +18 marker comment lines only; all content byte-identical |
| `frontend/src/theme/coreTokens.generated.ts` | NEW — generated (do not edit) |
| `frontend/src/__tests__/tokenSourceParity.test.ts` | NEW — 10 parity tests |
| `.github/workflows/ci-gates.yml` | `token-drift` job + path triggers |
| `package.json` (root) | `tokens:compile`, `tokens:check` scripts |

## Verification

- `node scripts/tokens/compile.mjs` — compiles; second run byte-identical (idempotent).
- `node scripts/tokens/compile.mjs --check` — **passes** (all 9 regions + generated TS + both platforms' hand mirrors in sync).
- **Drift proof (web):** hand-edit `--surface: #141414` → `#151515` inside a region → `--check` exits 1 with the exact expected/actual line. Reverted.
- **Drift proof (mobile):** hand-edit `DARK_COLORS.background` → `#0B0B0B` → `--check` exits 1 **and** vitest parity fails (9/10 pass). Reverted.
- `npx vitest run tokenSourceParity` — **10/10 pass**.
- `npx tsc --noEmit` — **web 0 · frontend 0 · backend/api 0**.
- `node scripts/anti-patterns.mjs` — 11/11 detectors clean.
- `npx eslint` on both new frontend files — clean.

## Intentional deltas documented (tokens/README.md)

- **Pre-existing drift found:** light-theme `overlay` is `rgba(0,0,0,0.6)` on
  web but `rgba(0,0,0,0.44)` on mobile (web lifted for WCAG AA). Encoded
  explicitly as `mobileLight` + flagged as parity debt for a future wave.
- Platform renderings kept honest: compact vs spaced `rgba()`, hex case in
  accent presets, web-only rungs (`cssScale`, easings, tracking, opacity
  state, `--media-outline` has no alias), mobile-only rungs (`space`,
  `Elevation.none`, `Radius.none`, pinch gestures, editor durations).
- Out of scope: `--text-*`/TypographyV2 scale, mobile-only color keys with no
  web consumer, exchange/editor/scrim/gradient tokens.

## Concerns

- The checker's TS-literal extraction is regex/brace-based (repo convention
  for check scripts). If a hand file's *shape* changes (e.g. colors move to a
  computed builder), `--check` reports "not found" — loud failure, not silent
  pass. The vitest parity is the TS-native backstop.
- `tokens/package.json` is name-only; `@thryft/tokens` is not an installable
  dependency. Wiring real workspaces is a separate decision touching every
  package's install graph — deliberately not done in this wave.
- globals.css sits in a heavily modified working tree (other waves); the
  byte-compat claim is verified against the pre-edit worktree content, not
  HEAD.
