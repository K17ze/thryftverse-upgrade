# W29-G — @thryft/tokens workspace package — implementation report

## Layout chosen

Self-contained package at `packages/tokens/` — **not** wired as an npm
workspace dependency.

```
packages/tokens/
  package.json                      name @thryft/tokens, version 0.1.0, private
  tokens.json                       moved from tokens/tokens.json (unchanged)
  bin/compile.mjs                   moved from scripts/tokens/compile.mjs
  dist/
    globals.css                     byte-copy of web/src/app/globals.css output
    coreTokens.generated.ts         byte-copy of the mobile TS mirror
  README.md                         moved from tokens/README.md, paths updated
```

`package.json` exports map (publish-ready):

```json
"exports": {
  "./tokens.json": "./tokens.json",
  "./dist/globals.css": "./dist/globals.css",
  "./dist/coreTokens.generated.ts": "./dist/coreTokens.generated.ts",
  "./dist/*": "./dist/*",
  "./bin/compile.mjs": "./bin/compile.mjs",
  "./package.json": "./package.json"
},
"bin": { "thryft-tokens-compile": "./bin/compile.mjs" }
```

### Why self-contained (brief's fallback clause)

The repo root `package.json` has **no `workspaces` field**. `frontend/`,
`web/`, `backend/api`, `backend/key-service` are standalone npm projects, each
with its own `package-lock.json`, installed per-directory via `npm --prefix
... install` / `npm ci --working-directory`. Adding a root `workspaces` entry
would hoist/rewrite the root lockfile and change install behaviour for every
app — out of scope and unsafe mid-wave. So the package is invoked by relative
path (`node packages/tokens/bin/compile.mjs`, root scripts `tokens:compile` /
`tokens:check`), zero dependencies, and no `devDependency` wiring was added to
web/ or frontend/. The exports map means nothing needs to change if the repo
later adopts npm workspaces.

## Baseline (BEFORE the move — recorded first, nothing moved yet)

`node scripts/tokens/compile.mjs --check` → **exit 1, 9 violations**, all of
the form `globals.css: marker pair for region "<id>" not found or inverted`
(theme-dark, theme-light, color-aliases, radius-bare, radius, ease-standard,
upx1, accents, density).

Pre-existing condition, not caused by this change: `web/src/app/globals.css`
(at HEAD and in the working tree) contains **no `@thryft-tokens` markers**, so
the compiler can neither splice (write mode exits 1 before writing) nor verify
regions. W27-C shipped compiler + source but the marker anchors were never
landed in globals.css. Write mode was also run before the move: same 9 errors,
exit 1, **no files written** (verified — hashes unchanged).

### Baseline hashes (sha256)

| file | before |
|---|---|
| web/src/app/globals.css | `8922d3a5cb6b3270e48869010e6b4d6c73e0bdba4526a7a5d0981c1f6b2c8651` |
| frontend/src/theme/coreTokens.generated.ts | `22c3ed47da4eec929f6224fe873470c1ff6cadaa6a39aeb480d576c61432a1a7` |
| tokens/tokens.json (source) | `b6087dbdf600e28c92df8d6accb0e3ba04f11f935200d208b88a4a67867e0e4d` |

## After the move — hashes (sha256)

| file | after | verdict |
|---|---|---|
| web/src/app/globals.css | `8922d3a5cb6b3270e48869010e6b4d6c73e0bdba4526a7a5d0981c1f6b2c8651` | byte-identical |
| frontend/src/theme/coreTokens.generated.ts | `22c3ed47da4eec929f6224fe873470c1ff6cadaa6a39aeb480d576c61432a1a7` | byte-identical |
| packages/tokens/tokens.json | `b6087dbdf600e28c92df8d6accb0e3ba04f11f935200d208b88a4a67867e0e4d` | byte-identical (moved, not edited) |
| packages/tokens/dist/globals.css | `8922d3a5...` (same as canonical) | byte-copy |
| packages/tokens/dist/coreTokens.generated.ts | `22c3ed47...` (same as canonical) | byte-copy |

## Check output after the move

`node packages/tokens/bin/compile.mjs --check` and `npm run tokens:check` →
**exit 1, the identical 9 marker violations** (same text, same order; footer
now reads `packages/tokens/tokens.json`). Identical failure signature proves
the moved compiler resolves every path correctly: it found the source, both
canonical outputs, both dist copies, the web motion mirror, and all five
mobile tables — the only failures are the pre-existing missing markers. The
dist drift legs pass (dist seeded from the byte-identical outputs), and the
web/mobile hand-mirror parity legs pass.

## Changes made

| file | change |
|---|---|
| `tokens/tokens.json` | moved → `packages/tokens/tokens.json` |
| `tokens/README.md` | moved → `packages/tokens/README.md`; all path refs updated; self-contained-layout rationale documented |
| `tokens/package.json` | removed (superseded by `packages/tokens/package.json`) |
| `scripts/tokens/compile.mjs` | moved → `packages/tokens/bin/compile.mjs`; `ROOT` now `../../..`; `SRC_FILE` → `packages/tokens/tokens.json`; added `DIST_DIR/DIST_CSS/DIST_TS`; write mode also emits both dist copies (`mkdirSync` recursive); check mode gains two dist drift legs; `spliceRegions(css, reportErrors)` gained a quiet mode so the dist leg doesn't double-report marker violations; runtime error/log strings updated to the new path |
| `packages/tokens/package.json` | new — name/version/private, `type: module`, exports map above, `bin`, `files`, `compile`/`check` scripts |
| `packages/tokens/dist/*` | new — seeded byte-copies of the canonical outputs |
| root `package.json` | `tokens:compile` → `node packages/tokens/bin/compile.mjs`; `tokens:check` → `node packages/tokens/bin/compile.mjs --check` |
| `.github/workflows/ci-gates.yml` | PR + push path filters: `"tokens/**"` + `"scripts/tokens/**"` → `"packages/tokens/**"`; `token-drift` job run line → `node packages/tokens/bin/compile.mjs --check`; comment path updated |
| `.gitignore` | added `!packages/tokens/dist/` negation — bare `dist/` (Expo rule, line 8) would otherwise ignore the committed dist artifacts |

## Byte-identity notes (deliberate non-edits)

To keep generated output byte-identical these were **not** touched:

- `emitMobileTs()` header strings in compile.mjs still read
  `Compiled by scripts/tokens/compile.mjs from tokens/tokens.json` — they are
  part of the generated file's bytes; changing them breaks byte-identity.
- `tokens.json` `meta.description` / `meta.driftCheck` strings — editing the
  source changes the content hash embedded in generated output.
- `frontend/src/__tests__/tokenSourceParity.test.ts` doc comments — app source,
  out of scope; comments only, no path imports (test imports the in-place
  generated module, which did not move).
- `docs/research/uiux-parity-2026-10/*.md` — historical research docs, not
  scripts/CI; left as the record of the W27-C layout.

## Verification

- `node packages/tokens/bin/compile.mjs --check` → exit 1, identical
  9-violation signature as baseline (pre-existing; needs the globals.css
  marker anchors landed — flagged below).
- `npm run tokens:check` / `npm run tokens:compile` → same behaviour from root.
- `ci-gates.yml` parses clean (`yaml.safe_load` OK); both `package.json`s
  parse clean.
- `npx tsc --noEmit`: **frontend exit 0 · web exit 0 · backend/api exit 0**.

## Handoff / pre-existing issues (not caused by this change)

1. **`compile --check` fails on main today** — globals.css lacks all nine
   `@thryft-tokens` marker pairs, so the `token-drift` CI job is red (and was
   red before this task). Fix: wrap the corresponding hand-authored blocks in
   `/* @thryft-tokens:begin <id> */ … /* @thryft-tokens:end <id> */` markers
   (region ids: theme-dark, theme-light, color-aliases, radius-bare, radius,
   ease-standard, upx1, accents, density), then run `npm run tokens:compile`.
   That edit was deliberately **not** made here — globals.css is both app
   source and a generated-output location under the byte-identity freeze.
2. Generated-file header text and `tokens.json` meta still reference the old
   paths (see above) — update them together with a token-source version bump
   so the stale-string fix rides a real regeneration, not a hash-breaking
   no-op edit.
