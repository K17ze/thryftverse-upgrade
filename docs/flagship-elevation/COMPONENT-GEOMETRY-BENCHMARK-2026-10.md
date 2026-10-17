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

## Text pairing: a size from a role with a leading from nowhere

Added after Round 76, measured the same way as the shape work, from
`.flagship/w99/measure-leading-per-block.mjs` and `.flagship/w99/type-pairing-codemod.json`.

### Why this was measured per style block

An earlier count over the app found 138 occurrences of a numeric `lineHeight`, which is
useless on its own. Widening the scan to every `lineHeight` produced 1,936 usages, and that
number is mostly good news - it says the type scale is well adopted. But a window of ten lines
around a declaration can blame a role that belongs to the neighbouring style key, so the real
measurement reads **a style block as a unit**: the font size that block renders with, and the
leading that block declares.

1,885 style blocks declare a leading. Their distribution:

| what the block does | count |
| --- | --- |
| takes both size and leading from the same published role | 1,725 |
| writes a leading as an explicit adjustment (`metaCopy.lineHeight + 2`) | 45 |
| **takes a size from a published role and writes its own number for the leading** | **87** |
| pairs a literal size with a literal leading | 1 |
| declares a leading with no size in the block | 16 |

So 91.5 per cent of the app's text already comes from the design system. The defect is a
specific one, and it is worth being exact about it: a component borrowed a role's size and then
invented the leading. Inside that class of 87:

- 25 wrote a leading tighter than the role publishes. A 32-point display title at 34 - 1.06
  times its own size. 12-point product-card metadata at 14 - 1.17. An unread badge at 12 - 1.00,
  where the lines of a two-word label touch each other. Card titles at 15 drawn with 19 or 20
  where `bodyStrong` publishes 21.
- 37 wrote a leading wider than the role they borrowed, almost all of them 12-point text at 18
  or 14-point text at 22.
- 25 happened to write exactly what the role already publishes, which is harmless visually and
  still a bypass.

The uncomfortable part is that **the comfortable pairings already existed as named roles.**
`meta` publishes 12/16 for single-line chrome, `metaCopy` publishes 12/18 for running copy,
`body` 14/20 and `bodyCopy` 14/22. The components were rebuilding those pairs by hand, mixing
one role's size with another role's leading, and 25 of them landed below anything the design
system publishes.

### The standard applied

[WCAG 2.2 SC 1.4.12 Text Spacing](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html)
sets line height to
at least 1.5 times the font size as the value a **user may set**, and its Note 1 is explicit
that authors are not required to author those values - the requirement is that content survives
the override. So this is not a claim that every line must be 1.5×. It is the readable target a
design system should be able to absorb, and it is why the theme's own body pairings sit at
1.43-1.57 while its chrome pairings sit at 1.33. A title authored at 1.06 is below both the
design system and the range a reader can adjust into without the layout breaking.

### What shipped

A codemod defined against HEAD, then applied identically to the working tree, sorted every
block into three outcomes:

- **Name the pair that already exists** - 48 sites across 34 files. A block drawing 12-point
  text at 18 leading was rewritten as `TypographyV2.metaCopy.size` and
  `TypographyV2.metaCopy.lineHeight`. Rendering does not change; the intent becomes named.
- **Take the leading of the role whose size is being used** - 39 sites. 24 of them were tighter
  than the design system and now are not: card titles at 15 go to 21, the display title at 32
  goes to 38, product-card metadata at 12 goes to 16, the unread badge goes from 12 to 16, the
  poster reaction emoji goes from 24 to 32. 15 were wider than the role they borrowed and come
  down to that role's published pairing.
- **No published pair exists** - 1 site, and it is a test fixture for the image-export path
  that writes `lineHeight: 1.4` as a ratio while every style in the app writes leading in
  points. Left alone. It is registered as an open item on the export surface rather than
  silently converted, because the export renderer's unit is not yet known.

`frontend/src/__tests__/textPairingContract.test.ts` is the gate: it reads the pairs the theme
publishes, reads the pairings the components actually draw, and fails with the file, the line
and the style key for any pairing the design system does not publish and no register entry
explains. It also refuses to pass if the roles the mapping depends on (`meta`, `metaCopy`,
`body`, `bodyCopy`, `display`, `screenTitle`, `bodyStrong`) disappear from the theme - a
codemod that renames into a scale is only safe while that scale exists.

Four tests pass, the shape contract from the previous round still passes, and `tsc --noEmit`
exits 0, which independently proves that every role name the rewrite wrote is real.

### Limits, stated plainly

Changing a leading changes vertical layout, and there is no device here. Titles in fixed-height
rows are the places where a raised leading could cause truncation, and nothing in this
repository proves it does or does not. The direction is defensible - each resulting value is one
the design system publishes for that exact size - but the visual result is unverified, and the
campaign still has no device validation. The single literal-size-with-literal-leading block and
the 16 blocks that declare a leading with no size in the same block are unexamined; the second
group is probably a shared style spread across a parent and child block, which the per-block
method cannot see.

### What the repository's own contract caught

The pairing pass broke something the new test could not see. Rewriting a block's size and
leading onto the role that owns the pair left the block's **other** typography reference -
`fontFamily` - pointing at the role the block used before. Fifteen blocks ended up half-migrated:

```
errorText: {
  fontSize: TypographyV2.metaCopy.size,
  fontFamily: TypographyV2.meta.fontFamily,      // left behind
  lineHeight: TypographyV2.metaCopy.lineHeight,
}
```

`src/__tests__/typeFloorContract.test.ts`, a contract that predates this campaign's work and was
passing before it, has a rule for exactly this: *uses one role per style block, never a base
role beside its copy variant*. It went red immediately. That is the value of an existing gate:
the new test only looked for numeric leadings, so a correct-looking half-migration passed it.

The repair moved each of the fifteen blocks fully onto the role its size and leading already
use. It is value-preserving by construction: the theme states that a copy variant is "identical
to its base in every respect except the line box", so `meta.fontFamily` and
`metaCopy.fontFamily` resolve to the same font - and each rename was applied only after checking
that the block really does draw with the target role's size and leading. `RetryState.subtext`,
`AppInput.label`, `BidSheet.errorText`, `BuyNowSheet.errorText` and `ambiguousHint`,
`PreBidSheet.errorText`, `CoOwnOrderBook.emptyHint/rfqSubtitle/haltedSubtitle`,
`CoOwnFirstTradeGuide.stepBody/takeawayText`, `CoOwnEducationCard.topicText`,
`OrderTrackingTimeline.subtitle`, `ListingQA.answerText` and `AppErrorBoundary.devMessage` are now
single-role blocks.

After it: `typeFloorContract` (9 tests), `textPairingContract` (4) and `shapeCircleRuleContract`
(4) all pass, 17 tests in total, and `tsc --noEmit` is clean - which is also the proof that every
role name this pass wrote exists in the theme.

The lesson recorded in the campaign log: after a mechanical pass, run the repository's whole set of
existing contracts, not only the contract you just wrote.


## Reference shapes: what a compiled resource table will and will not tell you

Everything in this section was read from the reference applications as they ship, from the
`resources.arsc` files extracted by REA under `.flagship/oct13-rea/` for Depop, Pinterest, eBay and
Snapchat, together with Depop's extracted resource tree (1,558 decoded drawables and colour
selectors) and its 819 layout files. The earlier REA summaries in that folder - `arsc-com.depop.json`
and its siblings - carry only header metadata (`arscBytes`, `packageCount`, `blocks`, `locales`,
`densities`, `apiLevels`, `strings`): no name and no value. The values are in the binary table, so
that is what was parsed, against the authoritative structure in AOSP's
`libs/androidfw/include/androidfw/ResourceTypes.h` (`Res_value { uint16 size; uint8 res0; uint8
dataType; uint32 data; }`, fetched HTTP 200 from the aosp-mirror on 2026-10-17).

**What the structure now is, established rather than assumed.** Depop's table is 1,779,408 bytes: a
global string pool of 285,924 bytes, then one package chunk (`0x0200`, id `0x7f`, name `com.depop`)
whose header puts its own type-name pool at +288 and its entry-name pool at +748 - 23 type names and
17,158 entry names - followed by 21 spec chunks and 83 type chunks. A dimen type chunk is 84 bytes of
header, then one 16-byte record per entry, then its config descriptors: the chunk at offset 1,023,448
declares 30,036 bytes and `84 + 1508*16 + 91*64 = 30,036` exactly. The 23 further dimen chunks, each
6,180 bytes, are config-specific blocks in the compact encoding - `84 + 1508*4 + 64 = 6,180` - which
is why a parser that assumes one record size finds "no entries" in them.

**What decodes reliably.** Value types, across all four applications. Typing the `dataType` byte at
its documented offset (three bytes into the record, not one) yields dimensions with their unit,
ARGB colours, and references:

| app | string | color | dimen | drawable | id |
| --- | --- | --- | --- | --- | --- |
| com.depop | 4,563 / 4,563 | 958 / 1,278 | 1,131 / 1,508 | 1,753 / 1,753 | 3,001 / 3,001 |
| com.pinterest | 6,685 / 6,685 | 13,839 / 13,839 | 7,108 / 9,478 | 3,007 / 4,010 | 4,707 / 6,276 |
| com.ebay.mobile | 11,113 / 11,113 | 1,042 / 1,390 | 1,585 / 2,114 | 2,042 / 2,042 | 4,033 / 5,378 |
| snapchat | 18,821 / 18,821 | 2,489 / 2,489 | 5,516 / 5,516 | 3,864 / 3,864 | 7,994 / 7,994 |

**What does not decode: which name a value belongs to.** Three indexing models were tried - a dense
walk over the entry array, cumulative entry counts across specs, and reading a name index out of each
16-byte record - and all three produce values that type correctly while attaching names that cannot
belong to those values (a `radius` attribute labelled `motionEasingEmphasizedInterpolator`, a
`fillColor` labelled `abc_slide_out_bottom`). The four self-checks this reader was supposed to pass
against values Android is defined to ship (`abc_action_bar_elevation_material = 16dp`,
`abc_alert_dialog_button_bar_height = 48dp`, `abc_button_inset_horizontal_material = 4dp`,
`abc_dialog_title_divider_material = 8dp`) all report "not found". The honest statement is therefore:
**no named reference dimension is quotable from these files with the tooling available here**, and
this is recorded as an open gap rather than worked around by quoting a plausible number.

**What the reference applications do establish is a practice, and it is the point of this section.**
190 of Depop's own drawables - `depop_bottom_sheet_background_default`, `bg_bottom_sheet_rounded`,
`bg_see_all_item`, `bg_circle_border`, `bg_carousel_item` and 185 more - do not write a dimension.
They reference one: `depop_bottom_sheet_background_default` sets `topLeftRadius` and `topRightRadius`
to `@0x7f070589`, and `bg_bottom_sheet_rounded` uses that same id for its padding and a different one
(`@0x7f07056b`) for its corners; a further id (`@0x7f070574`) is shared across many surfaces. One
value, many surfaces, one place to change it. The same reading over our own components found the
opposite: 1,498 spacing numbers written per component. That contrast is the reason the next section
was the highest-stakes unit to do.

## The spacing grid: 1,498 numbers onto eight published steps

`frontend/src/theme/designTokens.ts` publishes `Space` with eight steps - 2, 4, 8, 12, 16, 24, 32, 48 -
and says what each one is for. Nothing else is published. Measured across 2,354 component files:

| value | uses | status |
| --- | --- | --- |
| 2 | 363 | on the grid, written as a number |
| 0 | 340 | explicit zero: means "no gap", left alone |
| 6 | 157 | **no such step** |
| 4 | 130 | on the grid, written as a number |
| 1 | 78 | **no such step** |
| 10 | 68 | **no such step** |
| 3 | 60 | **no such step** |
| 12 | 52 | on the grid, written as a number |
| 8 | 49 | on the grid, written as a number |
| 5 | 41 | **no such step** |
| 14 | 38 | **no such step** |
| 20, 40, 100, 120 | 19, 13, 9, 9 | beyond the top of the scale: page clearances, left alone |

595 sites wrote a number for a value the system already publishes; 563 sites invented a step the
system does not have, in 242 files. Adjacent gaps one or two pixels apart are not a rhythm - they are
noise - and a screen assembled from them is one of the clearest tells of an interface that was
generated rather than designed.

**What shipped.** 935 rewrites across 331 files, in two kinds, each recorded per site:
- *name-the-value* (595): the literal equals a published step, so it now reads `Space.xs` instead of
  `4`. Value-preserving; it removes the number that lets the next edit drift to 5.
- *move-to-step* (340): the literal was off the grid, positive, within four units of a published
  step, and not inside a box with a fixed height or width. 6 and 7 become `Space.sm`, 10 becomes
  `Space.smMd`, 14 becomes `Space.md`, 1 and 3 become `Space.xxs`/`Space.xs`. Ties go up, because
  these are gaps between sibling elements and the documented intent of those steps is breathing room.

Left alone, each with its reason recorded by the tool: 340 explicit zeros, 39 negative offsets (they
nudge an element optically; a grid step is the wrong vocabulary), 37 values no published step reaches
(40, 54, 56, 80, 100, 120 - hero and dock clearances, where the right answer is a decision with a
device in hand), and 188 off-grid literals inside a fixed-height or fixed-width box, where a spacing
change can push content out and nothing here can confirm that it would not. After the pass: **zero**
spacing literals in the component tree write a number the scale already publishes; 184 off-grid
numbers remain, all of them in one of the four named categories.

**The gate that keeps it.** `frontend/src/__tests__/spacingGridContract.test.ts` (4 tests) asserts
that the published scale stays a 4px-based scale with distinct steps, that no style block writes a
positive padding, margin or gap literal within four units of a published step without being that step
(exceptions live in one register in that file and each must carry a reason longer than twenty
characters), that values no step reaches are reported rather than silently rounded, and that the
count of on-grid literals stays at zero.

### The failure worth remembering

`spacingGridContract` passed while `tsc --noEmit` failed. The codemod rewrote literals into tokens in
files whose imports it could not read - this repository writes `"double-quoted"` imports beside
`'single-quoted'` ones, writes multi-line imports, and ends lines with CRLF - so a first attempt at
adding the missing imports wrote 41 wrong ones: one inside a file's module comment, several as second
copies of an import the file already had. A contract that reads source text can pass a repository
that does not compile. The type checker is not optional after a mechanical pass, and a tool that
assumes one import style is a tool that silently edits the wrong set of files.

### Limits, stated plainly

340 values moved. None of them has been seen on a screen: there is still no device in this
environment, so the change is verified as "the numbers are now the published ones, and the build and
the test suite are unchanged", not as "the layout looks better". The 188 sized-box cases were
deliberately not touched for the same reason. And the reference comparison behind this decision is a
practice comparison - shared named values versus numbers per component - not a numeric one, because
the names in the reference tables are still not resolvable to their values.
