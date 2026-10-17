# Component geometry, measured against the references

Date of measurement: 2026-10-17 (Europe/London). Inputs: the decoded resource trees and
`resources.arsc` tables already extracted into `.flagship/oct13-rea` by the REA passes, the
`.flagship/w89` dimension tables those passes produced, and `frontend/src` at HEAD
(`723eca03`) plus the working tree. No device was used, so nothing here is a claim about what
someone saw on a screen.

## 1. What was compared, and how

Both sides were measured the same way: take the numbers a product actually ships, and look at
their distribution.

- **Reference side.** Depop's `res/**/*.xml` files are compiled Android binary XML (magic
  `03 00 08 00`), not text, so a text search over them finds nothing. The usable sources are
  the AXML decoder from the earlier REA pass (`.flagship/w94/depop-decoded-visual.txt`,
  1,558 files, 39,189 attribute items across 2,570 files) and the `dimen` table read out of
  `resources.arsc` (`.flagship/w89/reference-dimension-tables.txt`).
- **Our side.** A histogram over `frontend/src` (2,685 `.ts`/`.tsx` files) of the numbers
  written into stylesheets and animation calls: border radii, hit-target insets, font sizes,
  line heights, padding and gap values, animation durations.

The script is `.flagship/w98/measure-component-geometry.mjs`; its output is
`.flagship/w98/component-geometry-measured.json`.

## 2. The reference numbers

Depop ships **1,337 decoded `dimen` values** in its default (unqualified) configuration block.
The distribution clusters on a four-point grid:

```
4dp x99  16dp x85  8dp x80  24dp x66  12dp x66  48dp x52  0dp x50  2dp x50
1dp x47  20dp x36  6dp x35  32dp x34  10dp x30  64dp x29  56dp x28  40dp x22
```

eBay's table shows the same discipline with **1,619 values**:

```
16dp x106  8dp x86  4dp x83  24dp x81  0dp x70  48dp x58  12dp x54  1dp x52
32dp x51  2dp x49  20dp x43  64dp x40  6dp x34  40dp x32  56dp x27
```

Motion in the decoded animator XML is mostly *referenced* rather than written per site; the
literal durations that are written are 300 ms (x6), 100 ms and 500 ms, with
`android:interpolator` pointing at framework curves 36 times.

**Limits on these numbers.** Both tables include library resources (`abc_*`, `exo_*`,
`design_library_*`), so they describe the whole shipped package, not only the product's own
chrome. The earlier tooling's *name-to-value* pairing is unreliable - it reports
`abc_dialog_corner_radius_material = 720dp` and `abc_list_item_height_material = 7dp`, which
are not the framework's values - so this document uses the value **distributions** and refuses
to quote named pairs. The `@dimen` references inside the decoded XML (for example
`duration="@0x7f0b0011"`) cannot be resolved from what was extracted, so a count of referenced
durations is not available; only literals are.

## 3. Our numbers

| Axis | Uses in `frontend/src` | Distinct values | What the distribution looks like |
| --- | --- | --- | --- |
| `borderRadius` literals | 59 | 19 | `2 ×9, 1 ×8, 3 ×7, 4 ×5, 8 ×5, 2.5 ×4, 0 ×3, 9 ×3, 22 ×3, 6 ×2 …` median 7, range 0–52 |
| padding / gap literals | 1,100 | 27 | `2 ×360, 6 ×157, 4 ×130, 1 ×78, 10 ×68, 3 ×59, 8 ×53, 12 ×52, 5 ×41, 14 ×38` |
| animation durations | 85 | 23 | `200 ×13, 180 ×10, 120 ×9, 150 ×7, 220 ×7, 140 ×5, 600 ×5, 800 ×3` range 80–3000 ms |
| `lineHeight` literals | 138 | 20 | `18 ×30, 16 ×22, 20 ×16, 24 ×12, 17 ×10, 32 ×7` |
| `fontSize` literals | 25 | 15 | low, because the type scale is used |
| `hitSlop` insets | 343 | 9 | `12 ×148, 8 ×109, 10 ×38, 4 ×22, 6 ×12, 16 ×7` |

Read against our own theme, this is not a missing-design-system problem:

- `theme/designTokens.ts` publishes a 4px `Space` scale and a `Radius` scale
  (`0, 4, 8, 12, 16, 18, 20, 20, 24, 999`), `Control.hit = 44`, and role-specific type styles.
- `theme/surfaceRadiusRules.ts` publishes a radius role contract, a **"no more than two
  non-avatar radius sizes in one viewport"** budget, a surface-justification test, and a stroke
  grammar that explicitly says *"never mix arbitrary 0.5, 1, 1.5 and 2pt outlines"*.
- `theme/motionTokens.ts`, `theme/coreTokens.generated.ts` and `theme/density.ts` publish
  motion, elevation and per-density card radii.

The components bypass them. Half the app's spacing sits **below** the published grid - 1, 2, 3,
5, 6 appear more often than any token value - which is a measurable cause of surfaces reading
cramped and slightly wrong rather than intentional. The same holds for motion (23 different
durations against a published `Motion` scale) and for type (138 ad-hoc line heights against a
scale that defines one per role).

## 4. What was found at component level, and what shipped

The largest single class of off-contract radius values was not taste. It was arithmetic:
**38 stylesheets drew a circle by writing half of the element's own size** - a 104-point group
avatar with `borderRadius: 52`, a 48-point member avatar with `24`, a 44-point forward-sheet
avatar with `22`, an 18-point notification badge with `9`, a 28-point selection tick with `14`,
a 7-point status dot with `7 / 2`, and about two dozen 2-to-10-point status pips with
`1, 1.5, 2, 2.5, 3, 4, 5`.

That renders the right circle today and breaks the moment the size changes, because two numbers
have to be edited together. The theme already calls this shape `Radius.full`, and
`surfaceRadiusRules.ts` already calls it `pillAvatar`, so the arithmetic had no reason to exist.

**Change applied (37 replaced radii across 30 files at HEAD; the same rule applied to 38 sites
across 33 files in the working tree, which differs from HEAD by another lane's uncommitted
work).** Every circular element now takes the pill from the shape system. React Native clamps a
corner radius to half the smaller side, so a pill token on a square element produces the same
circle at the same size; there is no device in this workspace, so that is stated as a
consequence of the documented clamping rule and of the contract test, not as an observed
rendering. `theme/surfaceRadiusRules.ts` now documents the rule ("a circle is a pill") so the
next component does not rediscover it, and
`frontend/src/__tests__/shapeCircleRuleContract.test.ts` fails with the file and line number
whenever a stylesheet reintroduces the arithmetic.

Files touched: `components/…` 24 files (browse, chat, coown, closet, discovery, groupchat,
groupchatinfo, lookdetail, orders, sell, seller/analytics, common/AppIconButton,
SyncStatusBadge, LanguagePickerSheet), `creator/poster`, `creator/shared`,
`creator/studio/draftList`, `creator/surfaces`, `platform/compliance`, `scenes/discovery`,
`screens/CreateAuctionScreen`, `theme/surfaceRadiusRules.ts`.

## 5. The next units, ranked by measured impact

1. **Spacing rhythm.** 1,100 literal padding/gap values, 27 distinct, dominated by 1–6px.
   Adopt the published `Space` scale the same way the shape system was adopted. This is the
   largest single lever on how dense and how intentional the surfaces read.
2. **Motion scale.** 85 duration literals, 23 distinct, 80–3000 ms, against a published
   `Motion` token. A duration scale plus reduced-motion respect; the references keep durations
   in resources rather than at call sites.
3. **Type leading.** 138 `lineHeight` literals, 20 distinct, against `TypographyV2` roles that
   already pair a size with a leading. Fixing leading is what makes the same text size look
   composed rather than pasted.
4. **Target sizing.** 343 `hitSlop` insets (mostly 8–12) compensate undersized boxes instead of
   sizing them; `Control.hit = 44` exists. [W3C WCAG 2.2 SC 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
   sets 24 by 24 CSS pixels as the AA minimum and allows undersized targets only when a 24 CSS
   pixel circle centred on each bounding box does not intersect another target's circle - a
   dense rail of 28-point controls with 12-point slop is exactly the case that exception does
   not rescue.
5. **Resolve the published shape conflict before migrating surfaces.** Our own documents
   disagree: `surfaceRadiusRules.ts` maps sheet/dialog content to 12 while `designTokens.ts`
   defines `Radius.sheet = 20`, and `CollectionSaveTile`'s media cover is drawn at 12 where the
   role table says media takes 0–4 or the 8-point thumbnail radius. A surface migration needs
   one published answer first; changing 20+ surfaces against a contradictory table would just
   move the inconsistency.
6. **Stroke grammar.** The published stroke roles are 0.5 / 1 / 2, and the code already violates
   its own note (for example a 1.5pt badge outline). Small, mechanical, and the same pattern as
   the shape fix.

## 6. Research ledger for this pass

- [Understanding SC 2.5.8: Target Size (Minimum), Level AA](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) — W3C WAI, fetched 2026-10-17, HTTP 200. Used for the target-size minimum and the spacing exception in item 4.
- `https://m3.material.io/styles/shape/geometry-tokens` — fetched 2026-10-17, **HTTP 404**. No Material shape-token citation is claimed in this document; the grid argument rests on the measured reference tables and on the repository's own published contract.

## 7. What this document does not establish

No device was used and no screenshot was taken, so nothing here says the app now looks better.
What is established is numeric: the references ship their control geometry on a four-point grid
through named resources; our app ships nineteen corner radii, twenty-seven spacing values and
twenty-three durations as literals while a token layer that already forbids exactly that sits
unused. The shape half of that gap is now closed and gated by a test. The spacing, motion,
leading and target-size halves are open.
