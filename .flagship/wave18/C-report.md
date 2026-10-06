# Wave 18 — Task C: Container-token migration (wave-17 deferred work)

**Status: DONE**

## What shipped

### 1. Semantic container grammar — `web/src/app/globals.css`

The wave-17 compat block (10 re-declared t-shirt keys `--container-xs`…`--container-6xl`)
is replaced by **14 role-named tokens** whose values were measured from the live
surfaces. All keys live in the plain `@theme` block (literal px values; `@theme
inline` is only for `:root` var references):

| token | value | role (measured usage) |
|---|---|---|
| `--container-bubble` | 320px | media/chat bubble; tightest copy cap |
| `--container-copy` | 384px | short copy measure — empty states, sheet copy |
| `--container-dialog` | 448px | centered gate/state column; search-bar cap |
| `--container-sheet` | 520px | sheet / centered-stage column |
| `--container-compact` | 576px | compact page column; wide dek measure |
| `--container-column` | 672px | base-tier page column; long dek measure |
| `--container-narrow` | 720px | single-column flows — forms, legal, verification |
| `--container-page` | 768px | standard page column (<lg tier) |
| `--container-board` | 1024px | data-board mid tier (co-own, demand list) |
| `--container-measure` | 1100px | working column — bag, order detail, bundle, look |
| `--container-replay` | 1152px | live-replay stage width |
| `--container-content` | 1200px | content column — boards, saved, sell, profile |
| `--container-wide` | 1280px | dense index surfaces — auctions, offers, orders, PDP |
| `--container-shell` | 1440px | app shell — the flagship outer cap |

Parity const `Container` added to `web/src/theme/tokens.ts` (the file header
documents globals.css is generated from these values; mobile has no web-layout
equivalent, so this is a web-only section).

### 2. Migration map (named utilities → tokens)

`xs→bubble (23)` · `sm→copy (38)` · `md→dialog (20)` · `lg→sheet (3)` ·
`xl→compact (52)` · `2xl→column (67)` · `3xl→page (50)` · `5xl→board (17)` ·
`6xl→replay (2)` · `4xl→max-w-[896px] arbitrary (2)` — **274 named sites**.
All map at identical px except `lg→sheet` (+8px, 3 copy-measure sites) and
`4xl` which had no token fit (ConvSearch xl cap, wallet base tier — kept as
honest arbitrary geometry).

**Numeric spacing-scale magic → tokens (43):** `360→shell (24)` · `300→content
(4)` · `275→measure (6)` · `180→narrow (4)` · `110→dialog (3)` · `115→dialog
(2)`. Component-geometry numerics (`max-w-0/2/16/40/44`, `max-w-full/none/prose`)
left alone.

**Arbitrary `max-w-[Npx]` → tokens (210):** `1440→shell (77)` · `1280→wide (11)` ·
`1200→content (28)` · `1152→replay (7)` · `1100→measure (16)` · `720→narrow (37)` ·
`560→compact (16)` · `520→sheet (8)` · `440→dialog (7)` · folds within ~24px:
`1080→measure`, `1024→board`, `1000→board (3, +24 — checkout column)`,
`760→page`, `330→bubble`, `320→bubble (2, MediaAttachment)`, `340→bubble (4,
report-sheet captions)`, `300→bubble (2, caption measures)`.

**Kept arbitrary (honest one-off/component geometry):** `[896px]`(2, migrated),
`[860px]`(5, sell/galleria editorial column), `[820px]`(6, mid tier of wide
surfaces), `[640px]`(6, receipt/media stage), `[1392px]`, `[430px]`(2, PulseFeed
phone-frame column), `[420px]`(2), `[400px]`(2), `[380px]`(2, galleria rail
card), `[360px]`(dock), `[320px]`(2, galleria rail cards), `[340px]`(1, PulseFeed
card), `[300px]`(5, inbox/sell cards+buttons), `[280/220/200/180/96/90px]`,
percent/calc/`var(--sheet-max-w)` caps — all component-level geometry, not
column/measure caps.

### 3. `tracking-[0.08em]` idiom → `--tracking-label`

Chose the standalone tracking token (`--tracking-label: 0.08em` → `tracking-label`)
over folding into `--text-label--letter-spacing`: the idiom applies to **both**
`text-label` and `text-micro` elements (it is a chrome-label treatment, not a
property of the label role — the role's own 0.5px tracking mirrors mobile
TypographyV2 and stays). **83 of 84 sites migrated** — pure rename, zero visual
delta. Remaining 1 site is `tracking-[0.08em]` in the protected
`components/profile/edit/ShopSection.tsx` (file left byte-identical to HEAD).
Other trackings (`tracking-wide` ×77, `tracking-tight` ×21, assorted one-offs)
untouched.

## Verify

- `npx tsc --noEmit` → **exit 0**.
- `npx eslint` on all 272 touched files (271 token-bearing files + tokens.ts)
  → **clean, zero warnings/errors**.
- Tailwind compile proof (PostCSS pipeline run standalone on globals.css):
  all 15 new utilities emit (`.max-w-shell { max-width: var(--container-shell) }`,
  `.tracking-label { letter-spacing: 0.08em }`); every legacy t-shirt
  `max-w-*` utility emits nothing.
- Grep proof: zero `--container-(xs|sm|md|…|6xl)` declarations remain (only the
  14 role keys + the `--container-*: initial` wipe); zero named `max-w-*`
  t-shirt utilities in source outside the globals.css doc comments; no
  `@`-variant container queries or bare `w-*`/`min-w-*` t-shirt utilities
  exist to be affected by the rename.

## Numbers

- ~622 className substitutions across ~270 .tsx files (script-assisted exact
  token replacement; named 274 + numeric 43 + arbitrary 210 + tracking 83 +
  comment fix-ups).
- Geometry drift: none on all named→token mappings except +8px on 3 `lg→sheet`
  copy measures; arbitrary folds all within the ~24px tolerance (max +24px on
  the 1000→board checkout column).

## Coordination notes for orchestrator

- `ShopSection.tsx` untouched (diff vs HEAD is empty; one `tracking-[0.08em]`
  remains there by design — user file).
- Files edited overlap other agents' in-flight paths (the sweep is textual
  className replacement only — no structural/logic changes anywhere).
- `Sheet.tsx`'s `--sheet-max-w` CSS var + `maxWidth` prop (400–640px range) is
  prop-driven, intentionally out of scope; note the sheet prop cluster
  (400/420/440/480/560) does not match the 520 `sheet` token — flag if a
  follow-up wants to rationalize sheet widths.
- Sub-clusters deliberately left arbitrary (would each justify a token if
  wanted): `[820px]` ×6, `[860px]` ×5, `[640px]` ×6.
