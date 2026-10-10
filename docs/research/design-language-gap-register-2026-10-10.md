# Why the web app still reads "generated" — design-language gap register, 2026‑10‑10

Follows [web-external-benchmark-gap-2026-10-09.md](web-external-benchmark-gap-2026-10-09.md) (feature/contract gaps G1–G13). This document is about **the visual language and component composition** — the layer the previous register deliberately left out. It is measurement-first: every claim about our own surface is a count from this checkout, and every benchmark number is re-used from the live CSS harvest already in this repo ([01-live-design-token-harvest.md](uiux-parity-2026-10/01-live-design-token-harvest.md), captured 2026‑10 from eBay, Depop, Pinterest, Vinted, Etsy, StockX, Grailed) rather than restated from memory.

Evidence grades: **[A]** measured in this checkout · **[B]** measured on a competitor's live surface (this repo's harvest) · **[C]** published source · **[D]** inference.

---

## 1. The actual diagnosis (and it is not the usual one)

The published 2026 vocabulary for this problem is "AI slop": *purple‑to‑blue gradients, gray‑bordered cards, the same left sidebar, Inter for everything*, and the mechanism — "generative tools return the statistical average of their training data whenever no design system constrains them" [C, designpixil 2026, updated Sep 2026]. Their 832‑site study reports 40 % of Lovable‑built apps carrying at least three of five default markers against 8 % of funded YC startups [C, self‑published].

**Most of that list does not describe this app.** There are no gradients (0 `backdrop-blur`, 25 `shadow-` sites total), no glass, no hero blob, no three‑card feature row, no all‑caps eyebrow above every heading (15 `uppercase` sites in 1,614 files), and the copy is unusually specific — "One only · 320 views", "or Best Offer", "covered by seller". The charter, the token compiler and 17 anti‑pattern detectors are constraints of exactly the kind that literature says prevent the generic look.

So the generic read is not coming from decoration. Measured here [A], it comes from four different failures:

1. **Role collapse** — the type scale has 16 authored roles, but commerce identity is rendered with *reading* roles. `text-body` (15px/400), `text-caption` (13px) and `text-meta` (11px) are used **3,873 times across the source tree**, while the roles that exist to carry a product's identity are barely used: `item-title` **42 uses / 30 files**, `price-list` **23 / 23 files**, `numeric-meta` 3, `display-large` 5. A tile's title is literally `text-body`: the same role as a paragraph. The scale has a hierarchy; the composition does not use it. **This is the single strongest "generated" signal in the product**, because on a commerce surface the price is supposed to be the loudest type in the card — StockX renders its price at **20px against a 14px title** [B], Grailed at 13px/700 tracking −0.52 against a 12px/400 title [B], Depop at 14px/700 as the only emphasised line on the tile [B].
2. **Ink flattening** — `text-text-muted` **2,182 uses / 678 files** plus `text-text-secondary` **1,352 / 523**. There is no emphasis ladder, so size, condition, "or Best Offer", seller handle, like count, delivery claim and disclosure all render in the same grey at 13px. When every secondary line is the same colour and size, a viewer reads a template rather than a set of decisions. (The published tell "gray‑bordered cards … so nothing has hierarchy" [C] is the same failure seen from the chrome side: 232 `border border-border` sites and 335 `bg-surface-alt` fills, against benchmark listing pages that ship **zero** card chrome on a product grid — Vinted 0 shadows, Depop 0 on `/search`, Grailed's only shadow is its cookie banner [B].)
3. **Uniform block repetition** — the tile is a fixed six‑line stack on every surface at every breakpoint (documented in [TileMetadata.tsx](web/src/components/cards/TileMetadata.tsx) as a deliberate no‑tier rule), the PDP's information column is a stack of hairline‑separated grey rows (426 `divide-` sites / 161 files), the empty state is one component used in 136 files, and the skeleton is one grey block used in 181 files. Repetition without variation is what the eye actually detects as generated. The benchmark compositions are not uniform: Depop's tile is **three lines with no title at all** (brand / size / price) [B]; Vinted fuses size and condition into one line with a `·` and puts the strike line *above* the price [B]; StockX floats the product on the card uncropped and puts a 24px chip as the fourth element [B]; Pinterest's feed has **no captions at all** [B].
4. **Un‑curated data presentation** — the catalogue's raw shape is shown to users instead of designed. The size facet lists `M · L · S · UK 8 · 40R · UK 10` in wire order, mixing alphabetic, UK and numeric systems with no grouping [A]. The search page's "shop by category" tiles render arbitrary crops at three different aspect ratios, one letterboxed on a grey field [A, screenshot]. The PDP renders `Category: Knitwear` in its spec table, restating the breadcrumb [A]. The gallery's thumbnail rail renders ragged, unmatched aspect ratios [A]. Data fidelity is a genuine strength of this product — presenting it un‑edited is what makes it look un‑designed.

A caution for the next reader of the screenshots: the small circle with "N" in the bottom‑left of every dev‑mode capture is Next.js's own `nextjs-portal` dev indicator, verified via `document.elementFromPoint` at (36, 865) [A]. It is not a product control and it is not in a production build. Do not chase it as a defect.

---

## 2. The composition rules the benchmarks actually hold [B]

Only the rules that are numbers, because numbers are what a code change can be checked against.

| Rule | Measured benchmark value |
|---|---|
| Tile caption anatomy | **3–4 lines, never more than 6.** Line 1 brand (12px/700, negative tracking), line 2 size · condition fused, line 3 **price 14–20px/700, typographically dominant**, line 4 optional chip. Depop: 3 lines, no title. StockX: 4 elements, price largest. Vinted: 6 lines with fusion and strike ordering. |
| Tile media ratio | Pick **one** of 2:3 (0.667), 5:6 (0.833), 3:4 (0.75) and hold it. Never mix. Declared `aspect-ratio` must equal the rendered box (Grailed's does not — dead code, do not copy). |
| Grid at 1440 | **4 tiles/row** on search/category with 16–24px gutter; 6‑up is reserved for curated editorial rails (Depop, Etsy); 5‑up masonry is Pinterest's *discovery* surface, not a commerce one. At 390: 2/row, 167–189px tiles. |
| Shadows on a product grid | **0.** eBay ships 2 shadow tokens for the entire product; Vinted 0 in use; StockX 0 product shadows. |
| Radius vocabulary | 2, 4, 6, 8, 12, 16, 24, 9999 px, each **owned by a named component** (Vinted: 6px tile image, 24px panel, 3996px pill. Depop: 10000px search input/pills, 16px editorial cards, 2px result tiles). No 3/5/10/14/18. |
| Buttons | Heights 32/40/48, `min-width: 88px`, **radius = half the height**, hover/press as an `::after` state layer at 4 %/8 % opacity rather than a background swap, press `scale(0.97)`. |
| Line height | Body 1.4–1.5, headings 1.1–1.2. Depop's ratios are exactly 1.5 and 1.2. |
| Tracking | Stored as a **unitless ratio** so it scales with size (Etsy: 19 steps −0.05 → +0.02; 24px × −0.02 = −0.48px). Uppercase micro‑labels get negative tracking. |
| Header | 71–98px desktop, 50–59px mobile, flat, separated by a **1px hairline** — never a shadow or blur. **Zero of the seven shipped a mobile bottom tab bar.** |
| States | Skeletons per tile (Etsy: 22 animated skeleton elements on its home page), never a spinner or a blank. |

Why this matters at all, in the sources' own terms: credibility of an interface is judged in ~50 ms (Lindgaard et al. 2006 [C]), and design‑led companies outperformed peers on shareholder return by 56 % in McKinsey's tracking [C]. The judgement a reviewer is making when they say "this looks AI‑made" is a claim about *undecidedness*, not about taste.

---

## 3. The gap register (design language, ranked by how many pixels it changes)

**D1 — Tile hierarchy inversion [A][B].** Identity at `text-body` 15/400; price at `price-list` 16/700; five further lines in the same 13px grey. Benchmark: identity 12–14px, price 14–20px and dominant, 3–4 lines. *Closure:* identity → `item-title` (the role exists for exactly this), price one rung larger and heavier than identity, `or Best Offer` merged **into the price line** (it is a price fact, not a footnote), facts line kept, seller/demand footer merged into one line with the facts rather than stacked. Net: 6 stacked lines → 4, zero data removed.
**D2 — No ink ladder [A].** Two muted colours used everywhere; no defined emphasis order. *Closure:* one documented rule — primary ink for anything the buyer decides on (price, size, condition), secondary for qualification (delivery, offerability), tertiary for social proof — enforced by one token trio and one detector.
**D3 — Media ratio band 0.75 → 2.1 with per‑tile variance [A].** `FEED_MEDIA_RATIO_MIN/MAX` in [media.ts](web/src/lib/utils/media.ts) allow any shape; benchmark holds one ratio per surface. *Closure:* one ratio for catalogue tiles, the natural shape preserved on editorial and PDP surfaces, and the declared ratio made equal to the rendered box.
**D4 — Hairline row‑stack as the default composition idiom [A].** 426 `divide-` sites: PDP utility column, seller card, settings, wallet. *Closure:* grouped modules with a real heading and internal spacing (eBay's item‑page module order is the reference in [02-competitor-ebay.md](uiux-parity-2026-10/02-competitor-ebay.md)); hairlines only where a list of like items is genuinely being listed. **In progress — the PDP decision column's facts band became a named "Item details" module in Wave B3‑a (§7.3). The seller card, the quiet action row, and the settings/wallet surfaces are still open, and several `divide-y` lists are legitimately lists.**
**D5 — Category/discovery rail media [A], re-scoped by measurement (§7.2).** The original claim — "different crops, letterboxing" — is wrong: the rails hold one 4:3 box through the compiled `--aspect-*` rungs. What is actually there is photography attribution: department covers repeat the product tiles below them, and one cover belongs to the wrong department.
**D6 — Raw data presentation in facets [A].** Mixed size systems in wire order; no grouping; no counts discipline between "0" and "unknown". *Closure:* order by size system, sort inside it, keep the honest absence rule. **Closed by Wave B2-b (§7.1); the labelled sub-sections were deliberately not added — see the non-changes there.**
**D7 — Radius has no owner [A].** 672 `rounded-md`, 300 `rounded-full`, 154 `rounded-lg`, 60 `rounded-sm` with no component rule. *Closure:* a per‑component radius contract in the token layer (tile image, control, panel, pill) restricted to the benchmark vocabulary.
**D8 — Control chrome off the benchmark grammar [A][B].** Buttons at 36/44/52px with a fixed 6px corner; benchmark 32/40/48 with radius = height/2 and state layers instead of background swaps. *Closure:* adopt the height triple and radius rule; keep the 44px floor where WCAG requires it (that is a stricter rule than the benchmark, and stays).
**D9 — One mobile bottom tab bar where zero benchmarks ship one [A][B].** [MobileTabBar.tsx](web/src/components/layout/MobileTabBar.tsx) exists; all seven measured surfaces push mobile users to a native app or a single‑purpose trust strip. *Decision needed from the product owner, not from me: this is a product choice, and the benchmark is one input to it.*
**D10 — Second typographic voice authored but unused [A].** The serif register (`editorial-title` 9, `editorial-display` 23, `editorial-hero` 1 use) and the wordmark (2/1 uses) exist and are almost never deployed; published fix #2 is "break the type monoculture" [C]. *Closure:* deploy the editorial register where the product has an editorial claim (Galleria, collections, category intro), not everywhere.
**D11 — Uniform density: one column target for every surface [A].** `TILE_COLUMN_TARGET_PX = 250` yields 5–6 columns at 1440 on browse and home alike; benchmark separates commerce grids (4‑up) from curated rails (6‑up). *Closure:* make the target a per‑surface constant with a written reason, not a single global number.
**D12 — Generic surfaces at the edges [A].** Footer collides visually with dev chrome, sparse pages end mid‑viewport (search empty state leaves ~200px of nothing), the "Standard" control is unnamed in its own label. *Closure:* design the last 200px of each page — the published tell list ends with exactly this ("design the states you skipped") [C].

---

## 4. What not to do (the anti‑AI policy cuts both ways)

Correcting "generic" by adding decoration is how these upgrades fail: a new accent, a new card style, a gradient, a "premium" treatment, and a component library. Every one of D1–D12 is a **removal of an indecision**, not an addition of an effect. Two of them (D9, D6's counts policy) are product decisions that need the owner's call. And one warning, stated as a rule: the benchmark numbers are targets for *composition*, not permission to copy Depop's brand or StockX's grid — the memory in this repo is already 30+ competitor teardowns, and the failure mode at this point is a pastiche, which is a different kind of generated.

## 5. Sequencing

Wave B1 (D1 + D2) — the tile: every grid, every surface, the most repeated component in the product. Verified by before/after capture because `visual:gate` is currently un-runnable in this tree for unrelated reasons (49 pre‑existing modified files; see §7 of the previous register). Wave B2 (D4 + D5) — PDP composition and rail media. Wave B3 (D3 + D11) — media geometry and density, which needs the visual gate back. Wave B4 (D6 + D7 + D8) — facet data, radius ownership, control chrome. Wave B5 (D10 + D12) — the editorial voice and the last 200px. D9 is a question, not a wave.

## 6. Wave B1 record — the tile (D1), 2026‑10‑10

**One correction to §3 first, because it changes what the fix was.** D1 as written implies the type scale needs a larger price. Reading the scale's own annotations in [globals.css](web/src/app/globals.css) (lines 388‑404) says otherwise: an earlier wave *removed* a 20px `price-list` from the tile with a written reason — "a price larger than the brand it belongs to reads as dashboard chrome, not as an item" — and authored the commerce rung as a **size-equal, weight-differentiated pair**: `item-title` 16/21/‑0.3/600 and `price-list` 16/21/‑0.3/700, citing Depop 16/16 bold and Vinted 15/15 bold. That is a defensible reading of the same benchmark data I cited, and this product should keep it.

The defect is therefore narrower and more interesting: **the tile does not use the role the scale authored for it.** [TileMetadata.tsx](web/src/components/cards/TileMetadata.tsx) rendered the identity at `text-body` (15px/400) while the price held `price-list` (16px/700) — so the 600/700 pairing that the scale comments describe exists in the tokens and not on the product's most repeated surface. That is also why `item-title` census-reads as 30 files: it is used everywhere *except* where it was made.

Changed, additively, in one component:

- identity → `text-item-title` (16/21/600), the authored commerce rung. No token, no new role, no size invented — the composition now matches the design the scale already states.
- offerability moved off the price line and onto the facts line (`M · Very good · or Best Offer`): size, condition and "can this be negotiated" are three qualifications of one offer, and the price line carries only the price. It first went onto the price line and that was measurably worse — the same phrase repeated across half the wall sitting beside the one element that has to dominate — so it was moved again. That iteration is recorded here rather than hidden.
- `flex-wrap` on the facts line is the narrow-tile path: where the joined line would clamp, the phrase moves to its own row instead of truncating the facts it joins. Verified rather than assumed.

Measured on the running app (fixture mode, `browse`, computed styles + row geometry from the live DOM):

```text
1440 · 214px tile     before: 6 text rows — 15px/400 identity, price, facts, offer, footer
                      after:  5 text rows — 16px/600 identity, price alone, "UK 10 · Very good · or Best Offer", footer
390 · 185px tile      after:  identity 16/600 · price alone · facts wrap → offer on its own row, no truncation of size or condition
gates                 tsc clean · eslint 0 errors · anti-patterns 17/17 (incl. type-role-orphan / -signature / -cluster)
```

Visual evidence: [b1-tile-before-after.png](../audit-views/wave43/b1-tile-before-after.png) — same crop, same feed, before and after. The identity line is visibly the loudest text object on the tile and the cost line is uncontested.

Not done in B1, still open: **D2 (the ink ladder)** — the facts line and the footer line are still two adjacent greys (`#a3a3a3` and `#8c8c8c` measured), which is why the last two rows still read as one block. That is the next change, and it is a rule about colour, not another size.

## 7. Wave B2 record — the ink ladder (D2), 2026‑10‑10

**New benchmark measurement first.** D2 was the one claim in §3 that this repo had not measured: [01-live-design-token-harvest.md](uiux-parity-2026-10/01-live-design-token-harvest.md) records tile line *structure* and type tuples, but no per-line colour. So the tile captions were re-measured live today ([_w43-ink-harvest.mjs](../../web/_w43-ink-harvest.mjs), Playwright `getComputedStyle` on Vinted, Depop and Grailed search results at 1440; eBay returned nothing to the probe):

| Site | Measured caption ink and size |
|---|---|
| **Vinted** | Every fact line — `M · Very good`, quantity, struck original — is **one colour `rgb(90,101,102)` = #5A6566 at 12px/375**. The live price is emphasised by **both hue and size**: `rgb(0,119,130)` = #007782 at 14px. |
| **Depop** | Two inks, deliberately far apart: sale price **#262626 at 16px/700**, struck original **#747474 at 14px/400**, and the size token "XL" at **#43484D 16px/400** — near-black, not grey. A Δ of 78 units between the two rungs. |
| **Grailed** | A single ink `#000000` everywhere; hierarchy from size alone (10/12/14px). Included because it shows the ladder is a choice, not a law. |

Two conclusions. First, the benchmarks do not build a ladder out of three adjacent greys — they use **two rungs with a large step**, and they put the emphasized rung on the decision data (price, size). Second, size · condition is *not* treated as disposable chrome by either of the two resale sites that render it.

**What was actually wrong here [A].** In the web's light theme, `--text-secondary: #666666` and `--text-muted: #6A6A6A` are **four units apart in every channel** — a two-rung ladder with one rung, which is the direct cause of the tile's last two rows reading as one block in light mode. `text-muted` is not sloppiness: [colors.ts](frontend/src/constants/colors.ts) documents it as deliberately pinned at the AA floor ("4.97:1 on #F5F5F5, 4.70:1 on #EFEFEF … was #6C6C6C at 4.40:1, failed AA"). Since the lower rung is pinned by WCAG, the ladder can only be fixed **upward** — darken secondary, leave muted alone.

Changed in the token source, [tokens.json](packages/tokens/tokens.json) `text-secondary.light`: `#666666 → #595959`, with the reasoning emitted into the generated CSS as `cssDocLight`. Measured after: 6.42:1 on `surface` #F5F5F5, 6.09:1 on `surface-alt` #EFEFEF, against muted's documented 4.96 / 4.70 — a real step where there was none. Its lightness is within a few units of Vinted's measured live tile grey (#5A6566); Depop's lower #747474 is reachable only because their surfaces are pure white, which widens the legal band — ours are #F5F5F5/#EFEFEF, and that is the constraint, stated rather than worked around.

**A latent defect the change uncovered [A].** Compiling the new value failed the token check on the mobile mirror, which led to a comparison of the web's hand-written JS palette [tokens.ts](web/src/theme/tokens.ts) against the token source. It had drifted on five hex values: `LIGHT_COLORS.textMuted #6C6C6C` (the exact value the mobile side rejected as failing AA), `DARK_COLORS.textMuted #888888`, `LIGHT_COLORS.antiqueGold #C9A46A` — the **dark** half of the gold rung used in the light theme, where it cannot hold 4.5:1 as text — plus `DARK_COLORS.commerceTrust` and the new secondary. That file's own header also claimed the wrong pipeline ("the CSS custom properties in globals.css are generated from these values"; they are generated from `tokens.json`). The drift was invisible only because no component currently reads those keys from JS — a trap, not a symptom.

Fixes: all five values corrected to the source, the header corrected, a fourth copy of the old value found and corrected in the global error boundary's inlined stylesheet ([global-error.tsx](web/src/app/global-error.tsx), which hand-copies four tokens because it must render when the app's own stylesheet is what failed), and a `checkWebColorParity()` leg added to [compile.mjs](packages/tokens/bin/compile.mjs) so `npm run tokens:check` now compares every hex value in the web JS mirror against the token source (hex only: the mirror writes `rgba()` in its own spacing, and formatting is not colour). The mobile half of this check already existed; the web half did not.

**Verified.**

```text
tokens:check            passed — "all compiled regions and platform mirrors in sync" (incl. the new web colour leg)
frontend:lint:design-tokens  passed (5 pre-existing hardcoded-radius warnings, unchanged)
tsc (web) clean · eslint 0 errors · anti-patterns 17/17 · tsc (frontend) clean
a11y:gate, both themes  13/16 surfaces clean; 3 blocking findings, all `label-content-name-mismatch` on
                        auctions/home chrome (the in-flight wave's territory) · **zero `color-contrast`
                        findings in either theme**, which is the regression this change could have caused
rendered, /browse       light: facts/qualifications rgb(89,89,89) = #595959, footer rgb(106,106,106) = #6A6A6A
                        dark:  facts #A3A3A3, footer #8C8C8C (unchanged)
```

Visual evidence: [b2-ink-ladder-before-after.png](../audit-views/wave43/b2-ink-ladder-before-after.png) — same light-theme crop of the live feed; the facts line and the social line are now visibly different rungs.

**Deliberate non-changes, recorded as decisions.** (1) `text-muted` stays: it is pinned at the WCAG floor on our own surfaces, and darkening it further would fail 4.5:1 on `surface-alt`. (2) **Dark secondary stays at #A3A3A3.** The dark theme has a real but narrow step (7.30:1 → 5.48:1 on the feed surface). Widening it means brightening secondary to about #B4B4B4 (8.89:1), which touches 1,352 sites at once — and no measured dark-theme ink exists in the harvest to justify that direction. It is queued, not guessed. (3) The tile's own class usage was left alone: after the token fix it already walks primary → secondary → muted as designed. Promoting size · condition to primary ink (which Depop's #43484D does) is the next candidate and will be decided against a render, not against a document.

Also checked before shipping the change: the settings **high-contrast mode** ([AccessibilityPrefs.tsx](web/src/components/settings/AccessibilityPrefs.tsx)) overrides secondary to #404040 and muted to #545454 in light. The base ladder now sits below it in the right direction — base #595959/#6A6A6A, high-contrast #404040/#545454 — so the feature still means more contrast, not less. (Side note for a future parity pass: the web's high-contrast rungs and the native app's differ, #404040/#545454 vs #4A4A4A/#5A5A5A.)

## 7.1 Wave B2‑b record — the size facet (D6), 2026‑10‑10

**Measured before anything was written [A].** The /browse refinement rail rendered `M 7 · L 4 · S 3 · UK 8 2 · 40R 1 · UK 10 1`: three size systems interleaved, ordered by how many fixtures carry each value. The rule was in [facetCounts.ts](web/src/components/search/facetCounts.ts) — `sizeFacets` sorted `b.count - a.count || label.localeCompare(...)`, documented in its own comment as "busiest first".

Two things made that the right thing to change rather than a style preference. First, the same file already does the opposite for the facet that has a vocabulary: `conditionFacets` renders `CONDITION_OPTIONS` in canonical order and drops the zero-count entries, and the header comment says so. Size was the only facet left with no order of its own — free text on the wire, so nobody had ever given it one. Second, the benchmarks [B] treat a size rail as a lookup, not a ranking: Grailed's is fixed-order and grouped (`XXS/40`, `S/44-46`, `34R`), Vinted lists one sizing table at a time. Ordering by sales is a merchandising rule, and it belongs on a merchandising surface; on a facet it produces a list a shopper cannot scan for their own size.

**Implementation — one pure rule, three consumers.** New [sizeOrdering.ts](web/src/components/filters/sizeOrdering.ts) classifies a value as `alpha`, `numeric` (with its national prefix kept, so `UK 8` groups with `UK 10` and not with `40R`), or `other`, ranks the alphabetic ladder through a written rung list, sorts numerics ascending with a waist/inseam pair as the secondary key, and puts one-size spellings last. Nothing is converted and nothing is dropped: a label is displayed exactly as the listing carries it, and a value outside the known ladder stays inside its own system in alphabetical order rather than vanishing. Applied in `sizeFacets`, and again in `optionsWithSelected` after URL-seeded values are appended so a seeded value cannot break the sequence — which covers the desktop rail ([RefinementRail.tsx](web/src/components/search/RefinementRail.tsx)) and the mobile sheet ([useFilterSheetWorkflow.ts](web/src/components/filters/useFilterSheetWorkflow.ts)) through the same two calls. [closetFilters.ts](web/src/components/closet/closetFilters.ts) had a third rule for the same dimension (`localeCompare(..., { numeric: true })`); it now calls the same helper, because one dimension sorted two ways in one app is how a catalogue starts to look assembled rather than run.

**Two defects the first version of the rule had [A].** With no test harness in `web/`, the module was exercised directly (Node 24 type-stripping over the source file, 16 ordering expectations). It caught that `"M"` fell into `other` — the alphabetic pattern only recognised S/L/X combinations — and that `"2XL"` was read as the number 2 and sorted before a 38. Both are fixed by testing the letter ladder before the numeric branch. Result: 16/16 hold, producing `XS S M M/L L XL XXL 2XL · W32 L32 38 40R UK 8 UK 10 · One Size OS`.

**Verified.**

```text
rendered, /browse rail   before  M 7 | L 4 | S 3 | UK 8 2 | 40R 1 | UK 10 1
                         after   S 3 | M 7 | L 4 | W32 L32 1 | W34 1 | 40R 1
                         (read from the live DOM, [_w43-facet-order.mjs](../../web/_w43-facet-order.mjs))
tsc clean · eslint 13 warnings / 0 errors — the pre-existing set · anti-patterns 17/17
```

Visual evidence: [b2-size-facet-before-after.png](../audit-views/wave43/b2-size-facet-before-after.png) — the same crop of the rail, dark theme, before and after.

**Not verified, and said so.** The closet, bundle builder and bundle upsell inherit the rule through `extractClosetFacets`, but `/profile` renders no size control in fixture mode at all — `facetHasChoice` requires two or more options and the fixture seller does not yield two sizes. That wiring is type-checked; its appearance was not observed.

**Deliberate non-change.** The register's first phrasing of D6 said "labelled sub-sections (UK / EU / alphabetic)". They were not added. Ordered-and-grouped values already read as grouped; three extra labels inside a facet that is itself inside a collapsible group adds a second level of chrome to a rail that is five sections deep at 1440. If one department ever carries enough UK *and* EU rows to make the boundary ambiguous, the labels are the next step, decided against a render.

## 7.2 Two register claims corrected by measurement, one new item, and the traps that caused them

**D5 as written is wrong [A].** The claim was "different crops, letterboxing, unrelated photography". Measured on the live pages: the aspect rungs are compiled theme keys (`--aspect-product 4/5`, `--aspect-portrait 3/4`, `--aspect-landscape 4/3`, `--aspect-hero 16/10`, `--aspect-story 9/16` — [globals.css](web/src/app/globals.css) lines 218–233, with a written history of why they exist) and the built CSS emits `.aspect-landscape{aspect-ratio:var(--aspect-landscape)}`. Every tile in the /browse department rail, the search-landing cards and the recovery rail measures the same 4:3 box with `object-fit: cover`, including the honest flat-text tile a department with no real cover gets. The rails already hold one shape. What is actually wrong there is attribution: the department covers are the same photographs that appear as product tiles a few hundred pixels below them, so the rail reads as the grid repeating itself, and the "Men" cover shows a dress. That is a data-layer decision about which row represents a department — the register line now says so, and the fix belongs with the directory, not with CSS.

**D2's dark half has no benchmark anchor [A].** The harvest was re-run with `prefers-color-scheme: dark` emulated: Vinted serves `rgb(237,242,242)` and Depop serves `rgb(255,255,255)` — neither has a dark web theme to take caption ink from — and Grailed switches its background but its sampled price text was still `#000000` on a transparent body, which is inconclusive rather than a data point. The deferral recorded in §7 stands, now justified by the measurement being impossible rather than by convenience.

**New item D13 — a count that does not add up on one screen [A].** At /browse the rail's "All categories" option reads 28 while the results header on the same page reads "27 items", and the department options sum to 28. Two candidate causes, neither verified: a listing counted in two departments, or the navigation group computing its total on a different base than the results header. Renumbering would hide which base is wrong, so this is held for the owner's surfaces review under the repo's own rule — a count that is not backed by one base should not be rendered.

**Method notes, because these traps will recur [A].** (1) A Playwright probe that does not seed `thryftverse.web.settings-prefs → ageConfirmedAt` gets the rail's honest cold-load skeleton, which reads as "no facets exist": the results rail is behind the age confirmation on purpose. (2) A long-running dev server stopped applying edits to the page it served while still answering 200 — the tell is that the log stops printing recompile lines — and the page captured as a blank shell; restarting with `.next` cleared fixed it. Both produced false findings this wave before they were caught, and both were the instrument, not the app.

## 7.3 Wave B3‑a record — the PDP decision column, first module (D4), 2026‑10‑10

**What was measured on the live page [A].** The buy column above the fold was a stack of ruled rows: the price block, then a three‑cell facts band (Condition · Size · Category) bounded top and bottom by `border-y border-border-subtle` with **nothing naming it**, then the size‑guide control as its own row under the band's bottom rule, then the seller card, then the CTAs. Two hairlines, no heading, and a control separated from the value it explains. The column's *other* module — "Delivery and returns" in [PdpShippingInfo.tsx](web/src/components/pdp/PdpShippingInfo.tsx) — already has a heading and internal spacing, so the page held two different composition idioms in the same 400px column.

**Why this one and not the rest of D4.** eBay's item page is a module stream whose order is documented in [02-competitor-ebay.md §2.10](uiux-parity-2026-10/02-competitor-ebay.md): images + title + seller panel + buy actions → **Item Specifics** → Item Description → About the Seller → ratings. The specifics block is a *named module* in every benchmark measured here (eBay "Item specifics", Vinted "Details"), and this app's own lower‑page ledger already follows that ("Item specifics → Item Description" order is written into [PdpAbout.tsx](web/src/components/pdp/PdpAbout.tsx) line 294). The buy column's condensed copy was the part with no name.

**Change — [PdpPriceBlock.tsx](web/src/components/pdp/PdpPriceBlock.tsx).** The band became `<section aria-labelledby="pdp-item-details">` with an `h2` "Item details" in the same heading role the column's other module uses (`text-item-title font-semibold text-text-primary`), the two outer hairlines removed, and the size‑guide control moved **into the Size cell it describes** (the position Vinted uses) instead of floating below the block. The condition disclosure expansion — the canonical grade definition plus the seller's own notes, both contract fields — dropped its `border-t` and took the panel treatment this same column already uses for the Buyer Protection expansion (`rounded-lg bg-surface-alt p-3.5`): the house handling of an in‑place expansion, applied consistently rather than invented here. No fact was removed, renamed, or reordered; the three values, their `dt` labels, the disclosure affordance and its `aria-expanded` wiring are unchanged.

**Verified.**

```text
rendered, /item/l1        section found · heading "Item details" · dt = [Condition, Size, Category]
                          elements inside the module with a top border: 0   (was: 2 rules + 1 ruled expansion)
                          expansion open: panel rgb(28,28,28) = surface-alt, radius 12px,
                          text "No visible flaws; minimal signs of wear." — the listing's own condition text
                          (verified on the dev server and again on `next build` + `next start -p 3017`)
tsc clean · eslint 13 warnings / 0 errors (the pre-existing set) · anti-patterns 17/17
a11y:gate (production build)  13/16 surfaces clean, item-1440 and item-390 PASS, 3 blocking findings —
                          all `label-content-name-mismatch` on a[href$="sa1"] in the home/auctions promo
                          tile, which is the pre-existing set this register already records
probe: [_w43-pdp-module.mjs](../../web/_w43-pdp-module.mjs)
```

**The gate caught a defect the first version introduced [A], and it is worth recording as one.** Putting the size-guide control inside the cell wrapper — `<dl><div><dt/><dd/><button/></div></dl>` — failed axe's `definition-list` rule on both item surfaces ("`<dl>` elements must only directly contain properly-ordered `<dt>` and `<dd>`"): a `dl`'s wrapper div holds a term and its description, and a control is not either. The control moved *inside the `<dd>`*, which is both the correct markup and the more honest semantics — the guide is part of the Size term, not a sibling of it — and the value's own `clamp-1` moved with it so the control can never be clipped by the line clamp. Re-verified after the rebuild: the rendered module is byte-identical to the pre-fix capture, and both item surfaces pass. `next build` was needed to see it at all — the first gate invocation reported `NAV-FAIL` on all 16 surfaces because nothing was listening on 3017, which is the shape of a false "0 blocking violations" result.

Visual evidence: [b3-pdp-item-details-before-after.png](../audit-views/wave43/b3-pdp-item-details-before-after.png) — the same 455×750 crop of the decision column, dark theme, before and after. The column now reads as named modules in benchmark order: price → item details → seller → buy actions → delivery and returns.

**Left open, deliberately.** D4 is not closed by this. The idiom survives in the seller card's `border-b` ([PdpSellerCard.tsx](web/src/components/pdp/PdpSellerCard.tsx) line 44), the quiet action row ([BuyPanel.tsx](web/src/components/pdp/BuyPanel.tsx) line 149), the settings and wallet surfaces, and in `ListingReportMenu`/`OfferSheet`'s `divide-y` lists — several of which are genuinely *lists of like items*, where the register says a hairline is correct. The next pass decides those one surface at a time against a render, not by sweeping 426 sites.

## 8. Sources

- [01-live-design-token-harvest.md](uiux-parity-2026-10/01-live-design-token-harvest.md) — live `getComputedStyle`/DOM harvest across eBay, Depop, Pinterest, Vinted, Etsy, StockX, Grailed: type tuples, radius histograms, shadow counts, grid geometry, tile caption anatomy verbatim, button/chip heights, header heights, plus §3 benchmark spec. Every [B] figure in §1–§5 comes from here except the caption **colours** in §7, which were measured on 2026‑10‑10 by [_w43-ink-harvest.mjs](../../web/_w43-ink-harvest.mjs) because the original harvest recorded line structure and type but not ink.
- https://designpixil.com/blog/ai-slop-design — "AI Slop: Why Everything Designed With AI Looks the Same", updated September 2026: the statistical‑average mechanism, the named visual tells, the 832‑website study (40 % vs 8 %), the 50 ms credibility citation (Lindgaard et al. 2006), the McKinsey 56 % figure, and the seven‑step fix order. [C]
- https://noqta.tn/en/blog/ai-design-slop-overused-ui-patterns-fix-2026 — the four overused AI UI patterns (June 2026), corroborating the gradient/over‑radius/badge‑pill tells. [C]
- https://www.925studios.co/blog/ai-slop-web-design-guide — a second 2026 catalogue of generic AI web patterns, used to check the tell list rather than to source new ones. [C]
- Local: [web-external-benchmark-gap-2026-10-09.md](web-external-benchmark-gap-2026-10-09.md) (G1–G13, and §7 for why the visual gate cannot be run on this tree today), [02-competitor-ebay.md](uiux-parity-2026-10/02-competitor-ebay.md) (item‑page module order, SRP facet contract), [03-competitor-depop.md](uiux-parity-2026-10/03-competitor-depop.md), [04-competitor-pinterest.md](uiux-parity-2026-10/04-competitor-pinterest.md), [95-parity-matrix.md](uiux-parity-2026-10/95-parity-matrix.md).
- **Method limits, stated.** `web_search` is unavailable in this session (no search API key), so discovery ran through DuckDuckGo HTML endpoints and direct fetches. The competitor numbers are this repo's own earlier live harvest, not a re‑measurement today; two of the seven sites (eBay, Etsy) were not loadable then, and this document inherits that gap rather than papering over it. Our own counts are static source counts — they measure what the code declares, and a rendered page may not exercise every branch. The screenshots used for the composition read were taken from a dev‑mode server at 1440×900 and 390×844 in both themes; they are a design read, not a visual baseline.
