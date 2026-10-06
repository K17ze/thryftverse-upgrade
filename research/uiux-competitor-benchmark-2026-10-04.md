# 1:1 Competitor UI/UX Benchmark — web/ surfaces

Date: 2026-10-04. Method: live web research (October 2026) + prior verified research pack (AGENTS.md §33–36, verified Aug 2026) + local code audit of `web/src` (same session). This is a benchmark contract for the §31 convergence loop — observable specs, not adjectives.

Evidence grading:
- [LIVE] = verified against a live source this session.
- [PACK] = verified in the August 2026 research waves recorded in AGENTS.md (re-trusted, not re-fetched).
- [MEMO] = from model knowledge, consistent with verified items; treat as directionally correct, re-verify before hard-coding a number.

---

## 1. Buttons / CTA grammar

What competitors and specs actually ship:

- eBay EVAN token system (open source): radius grammar is SMALL — `border-radius` tokens at 2 / 4 / 8px + a separate `round` (pill) token reserved for specific components. Buttons/cards/fields use the small rungs, not pills. [LIVE] github.com/ebay/evan
- Material 3 (2023→2026 direction): M3 moved buttons to fully-rounded stadium shapes (40dp button → 20dp radius) and moved labels from ALL CAPS to sentence case. Elevation is expressed with *tonal color overlays*, not drop shadows — "Material 3 represents elevation mainly using tonal color overlays." [MEMO for the pill/casing specifics; the tonal-elevation statement is LIVE-verified from developer.android.com/develop/ui/compose/designsystems/material3]
- shadcn/ui (the de-facto web default, and what most AI-built apps copy): global `--radius: 0.625rem` with derived rungs sm = 60%, md = 80%, lg = 100%. This 10px-ish default is the shape every LLM-built app converges on — which is exactly why "8px flat-fill button" alone is NOT the AI tell; the tell is using one radius everywhere with no role grammar. [LIVE] ui.shadcn.com/docs/theming
- M3 shape scale (Android): 4/8/12/16/24dp rungs, role-locked per component (cards: medium 12; FAB: large 16). [LIVE] developer.android.com
- Mobile buy CTAs: sticky bottom buy bar on PDP, one filled primary full-width in thumb reach, secondaries as text/ghost. 44–48px height targets. [PACK §33.3 thumb-zone, MEMO on exact px]

Current web/ state (from local audit): Button.tsx = 8px flat fill, sentence case, 5 variants, 207 call sites, no gradient/uppercase. Verdict: **the button itself is competitor-compliant**. The 8px value actually sits inside eBay's own 2/4/8 grammar. Keep it. Do not chase M3's stadium pill — eBay/Vinted/Depop do not use pill buttons either.

The real CTA defects are elsewhere:
1. `rounded-full` 416× across 252 files — pills are leaking into badges, chips, dots, skeletons, ad-hoc components (MovePill, NewDropsPill). Competitors use pills for *active filter chips only* (M3 filter chips, Pinterest 36–40px chips [PACK §36.2]); badges on cards are flat text over a media scrim, not pills.
2. `SoldOverlay.tsx` uppercase label — one stray all-caps button violates the sentence-case standard every major spec now uses. [local audit]
3. 22 stray `uppercase` usages outside the token auto-upper label role. [local audit]

Target (observable):
- Pill radius permitted in exactly two roles: filter/sort chips (active state) and status counts (unread badge). Everything else uses 4/8/12 role-locked rungs or no containment.
- One shared badge treatment: flat, small-radius (≤8px) or scrim-overlay text — chosen once, used by all 25+ card components.

---

## 2. Cards, tiles, chrome budget

What competitors actually do:

- Pinterest 2026: pins are **image-only with no card chrome** — no border, no shadow, 16px media radius, 8px gutters (tightest in market); chrome appears only on hover actions. Page canvas warm-cream, single accent reserved for CTA. [PACK §36.2, verified Aug 2026]
- Vinted/Depop/Grailed tiles: flat canvas, image + price text beneath; no card fill, no border, no shadow. [MEMO, consistent with §36 codebase-audit findings]
- M3: elevation via tonal surfaces rather than shadows; cards should be *flat by default* and elevation only when a distinct interaction boundary exists; the spec explicitly steers simple layouts to lists + dividers rather than cards. [MEMO direction; tonal-elevation mechanism LIVE-verified above]
- The 2025–26 "AI-generic UI" critique names exactly: uniform card fills, nested card-on-card, pill-everything, radius soup, label-everything. (This is the defect list the repo charter §4 already encodes.) [MEMO — the term is widespread in 2025–26 design commentary; specific essay URLs not fetchable this session]

Current web/ state: ProductTile is correctly chrome-free (media-first, focal points, aspect logic) — competitor-grade. But ~25 bespoke `*Card.tsx` components paint `bg-surface-alt` + radius locally (~346 rounded+surface combos), and module bands use identical hairline+title+"See all" rhythm. [local audit]

Target:
- One shared `Card`-or-`Section` decision, not 25 private ones: flat canvas + hairline is the default; a visible fill requires a distinct interaction/state boundary.
- Media tiles keep the Pinterest model: image dominates, text recedes, actions appear on hover/press, zero persistent containment.
- Break the identical-module rhythm: competitor homes interleave *different-weight* objects (feed, rail, banner) in one continuous scroll — Vinted/eBay home is feed-led, not a stack of equal bands. [MEMO + PACK §36.5 HomeScreen precedent]

---

## 3. Home / feed composition

Competitor standard (Vinted, eBay, Depop, Whatnot):

- Above the fold: search entry + a category entry strip (Vinted icon/text grid; eBay carousel of popular categories), then the feed immediately. No marketing hero, no welcome sentence. [MEMO, corroborated by §36.7 Tier-1 findings]
- Density: 2-column feed, tiles peeking 80–140pt at viewport bottom (your §31.3 already states this — it matches Pinterest's masonry behaviour). [PACK]
- Merchandising rails ("Popular searches", "New in [category]") are *inline, lightweight header + horizontal rail* injected inside the feed — not stacked full-width card bands. [MEMO]
- Home page is personalized feed-first; exploration modules appear as the user scrolls, interleaved. [MEMO]

Current web/ state: Home already matches this (sr-only h1, mid-feed injection, real tiles). Explore mobile breaks it — five identical ModuleSection bands + duplicate `<h1>Explore</h1>`. [local audit]

Target: Explore mobile adopts Home's own grammar — one continuous feed with at most two interleaved modules above the feed; delete the duplicate h1; rails differ in weight/height.

---

## 4. PDP / buy-box

Competitor standard 2025–2026:

- Two-column desktop: media stage left (dominant), buy box right, sticky on scroll; mobile: full-bleed media stage then content, sticky bottom buy dock (price + primary CTA only, secondary actions above). [MEMO, consistent with your existing PdpBuyDock pattern]
- Price: largest type on the page after the title; no decorative strikethroughs unless a real comparison exists; shipping/postage stated separately with its own truthfulness (live vs estimated). Your current branch already enforces exactly this ("Defer live bag postage to checkout; mark catalogue quotes as estimates"). [repo git log]
- Media: ≥5 images with thumbnail strip, pinch-zoom, video where available; aspect honesty over uniform crop. [PACK §36.5 thumbnail-strip precedent]
- Specs/attributes: compact key-value rows or accordion, not prose cards; condition stated as data, not marketing copy. [MEMO]
- Trust: one strong signal per zone (§36.3: rating + review COUNT on the seller row; authenticity badge on PDP/checkout, not smeared across every card). Review count ≥100 with 4.6 beats 5.0 with 12. [PACK §36.3]

Current web/ state: Auction PDP is the strongest surface (flat `<dl>` fact rows, one CTA hierarchy, no eyebrow). Item PDP follows the same grammar. Main risk here is fixture-mode content sameness, not layout. [local audit]

Target: hold the auction grammar as the house pattern; port it to remaining PDP variants rather than authoring new ones.

---

## 5. Trust claims, empty states, loading

- FTC/EU substantiation: "thousands of buyers"-style social proof must be evidenced or removed — an unverifiable aggregate claim in signup UI is a truthfulness defect, not a copy defect (charter §11 fail-closed applies to marketing copy too). [MEMO legal framing; §11 repo rule]
- Signup flows of eBay/Vinted/Depop: near-zero marketing copy — form + minimal value line. [MEMO]
- Empty states: explain → prime → suggest next action; filtered-empty differs from truly-empty; generic "check back soon" reassurance is the flagged anti-pattern. [MEMO, NN/g tradition]
- Loading: skeletons matching final silhouette; spinner-in-a-button for load-more is acceptable as a small inline affordance but end-of-list must be an honest terminal marker (your §34.5 already encodes it). [PACK §34.5]

Current web/ defects: SignupWall "thousands of buyers" claim; "Check back soon for new finds" empties; fixture-data default making every surface content-identical. [local audit]

---

## 6. Priority order for the convergence loop

1. **Pill amnesty revocation** — reduce 416 `rounded-full` sites to the two allowed roles; fix Badge/Chip primitives first, then the ad-hoc pills. (Fix the shared primitive — charter §4.)
2. **One Card/Section grammar** — canonical flat-section primitive + explicit card exception; migrate the 25 bespoke cards.
3. **Re-author Explore mobile** to Home's continuous-feed grammar; delete duplicate h1.
4. **Kill unverified aggregate claims** in SignupWall/empties; write explain/prime/action empty states per surface.
5. **Flip web/ to live data mode** and re-benchmark against real content — layout fixes cannot close the "AI feel" while every surface renders the same fixture catalogue.
6. Micro-violations pass (raw white/black alphas, stray uppercase, arbitrary tracking, sparkles icons) via `check:visual-gates`.

Sources consulted this session: github.com/ebay/evan · ui.shadcn.com/docs/theming · ui.shadcn.com/docs/components/button · developer.android.com/develop/ui/compose/designsystems/material3 · m3.material.io (spec bodies JS-rendered; not machine-fetchable — numbers marked MEMO) · baymard.com (paywalled) · repo research pack AGENTS.md §33–36 (verified Aug 2026).
