# @thryft/tokens

Compiled design-token package — the single source of truth for the
highest-drift-risk token families shared by web and native:

**colors · elevation · radius · spacing · motion · opacity state layers ·
tracking · accent presets · density**

## Architecture

```
packages/tokens/tokens.json             ← SOURCE OF TRUTH (edit here)
        │
        ▼  node packages/tokens/bin/compile.mjs   (npm run tokens:compile)
web/src/app/globals.css                 ← 9 generated regions between
                                          /* @thryft-tokens:begin <id> */
                                          markers (byte-stable output)
frontend/src/theme/coreTokens.generated.ts
                                        ← generated mobile TS mirror
packages/tokens/dist/{globals.css,coreTokens.generated.ts}
                                        ← byte-copies shipped by the package
```

The repo is **not** a single npm workspace — `frontend/`, `web/`, and
`backend/api` each carry a standalone `package.json` + lockfile installed via
`npm --prefix`/`npm ci` in the subdirectory. This package is therefore
self-contained: consumers invoke the compiler by relative path
(`node packages/tokens/bin/compile.mjs`, or `npm run tokens:compile` at the
root) rather than through a workspace `devDependency`. The `exports` map is
written publish-ready so the wiring does not change if the repo later adopts
npm workspaces.

The mobile tables stay hand-authored (call sites are not migrated):
`constants/colors.ts`, `theme/designTokens.ts`, `theme/motionTokens.ts`,
`theme/accentPreference.ts`, `theme/density.ts`, and the web JS mirror
`web/src/lib/motion/tokens.ts`. Drift between the source and those mirrors
is caught mechanically — never by eyeball:

| Gate | Runs | Catches |
| --- | --- | --- |
| `node packages/tokens/bin/compile.mjs --check` | CI `token-drift` job (no deps) | hand-edits inside globals.css generated regions, stale `coreTokens.generated.ts`, stale `dist/` copies, value drift in **both** web and mobile hand token tables |
| `frontend` vitest `tokenSourceParity.test.ts` | existing `unit-tests` job | mobile hand-table drift, asserted natively in TS |

**To change a token:** edit `packages/tokens/tokens.json`, run
`node packages/tokens/bin/compile.mjs` (or `npm run tokens:compile`), commit
the regenerated outputs together — including the `dist/` copies.

**To add a token:** add it to the matching family in `tokens.json` (follow the
existing entry shape), recompile. New color tokens automatically get a
`--color-*` Tailwind alias; set `"alias": false` to opt out.

## Intentional platform deltas (not drift)

Recorded here so nobody "fixes" them by accident:

- **Light `--overlay`**: web `rgba(0,0,0,0.6)` vs mobile `rgba(0,0,0,0.44)`.
  Web was lifted to 0.6 for WCAG AA under scrim text over bright imagery;
  mobile still ships 0.44. Parity debt — the mobile value should follow the
  web token in a future wave. Encoded explicitly as `mobileLight` in the source.
- **rgba formatting**: web renders `rgba(r, g, b, a)` (spaced, two-decimal
  alpha); mobile renders compact `rgba(r,g,b,a)`. Same values, different
  renderings — stored per-platform (`mobileDark`/`mobileLight`).
- **Hex case in accent presets**: web CSS emits lowercase (`#8b9d83`), mobile
  constants are uppercase (`#8B9D83`). Same color.
- **`motion.cssScale` / `easing` / `tracking` / `opacityState`**: web-only.
  The frame-locked `--motion-duration-*` scale is a CSS rendering concern
  (60fps snapping); mobile easings are Reanimated functions, not beziers;
  mobile tracking is px-based per type role; the state-layer opacities are
  consumed by CSS hover fills only.
- **`space`**: mobile-only by design. Web deliberately declares no named
  `--spacing-*` tokens — they shadow Tailwind's named max-w/container scale;
  numeric utilities on the same 4px grid are the web grammar.
- **`Elevation.none` / `Radius.none` / pinch gestures / editor motion
  durations**: platform-specific rungs that exist on one side only; flagged
  `css:false`/`web:false` in the source.
- **`media-outline`**: the only theme var without a `--color-*` alias
  (consumed via `.appimg::after` box-shadow, not bg/text/border utilities).

## Out of scope (not compiled — yet)

- Web `--text-*` type scale + mobile `TypographyV2` (typography family is
  wave-28+ scope; the scale is large and stable).
- Mobile-only color keys with no web consumer (`social`, `discovery`,
  `scrimDelta*`, `tabBar`, `glass*`, `outfitBackgrounds`, `MARKET_COLORS`,
  `DIRECTION_COLORS`, `DEPTH_COLORS`, `mediaOverlayText*`,
  `mediaOverlayShadow`).
- `MARKET_COLORS`/exchange semantics, `EditorMaterial`, `Scrim`, gradients.
- `web/src/lib/motion/tokens.ts` **is** drift-checked but stays hand-authored
  (its easings are documented approximations of Reanimated curves — checked
  for the numeric tables it shares).
