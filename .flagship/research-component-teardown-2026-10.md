# Component-level teardown — marketplace/discovery web apps (2026-10)

Sources: Gestalt tokens (designsystems.one/gestalt, cdn.jsdelivr gestalt-design-tokens), eBay evo-web repo + ebayui-core PRs (#2474 item-tile anatomy, #768, #770 state-layer wash), Depop Design Medium, Vestiaire Connected Medium, Etsy listing-card case studies, Grailed balaam.design, StockX help/screens, Mobbin/Page Flows. Direct observation: Playwright captures of Depop SRP (desktop+mobile), Vestiaire SRP, Vinted catalogue, Grailed SRP (partial, login modal) — `Temp/flagship-review/comp/*`. eBay/Etsy blocked automated access (bot protection).

## Product tile

| | Pinterest | eBay | Depop (observed) | Vinted | Vestiaire (obs.) | Etsy | StockX |
|---|---|---|---|---|---|---|---|
| Aspect | natural masonry | ~1:1-4:3 | ~3:4 | 4:5 | portrait | 1:1 d/4:5 app | 1:1 |
| Radius | 16 | 8-16 | ~0 | 4-8 | 4-8 | 8 | 8-12 |
| Metadata | title, owner, saves | price, title, cond, ship, seller, watchers | brand→size→price+strike (NO seller) | brand,size,price (like count removed) | brand→title→price+strike | title→price→rating→seller→ship badge | brand→lowest ask→last sale |
| Heart | top-right bare | top-right (hover) | top-right ALWAYS, bare glyph | corner, repositioned | — | top-right hover fade | top-right |
| Hover | none | image swap, quick-look | — | none | none | carousel arrows+dots | image swap |
| Cols @1440 | 6-8 | 5-6 | ~6 | 4-5 | 4-5 | 5-6 | 5 |
| Gutters | 8px (tightest) | 16 | 2-4 | 4-8 | 8 | 16 | 12-16 |

eBay item-tile anatomy (ebayui-core PR #2474): heart action → supertitle signal ("Time Sensitive") → title → subtitle → description (price + `<s>` "Was" list-price).
Deliberately omitted across the class: long descriptions, seller bios, shipping breakdowns, stacked badges. Vestiaire removed seller badge + like counter + shipping from tiles (4 items/screen). Etsy removed "sale-ends-in" (+0.84% GMS).

## Header/search
56-64px tall; search is pill (all references); ~40-50% width desktop centered, full-width mobile; sticky; category row below or mega-menu; plain "Search for…" placeholder.

## Filter chips / bar
36-40px pill; selected = solid brand/inverse fill; sort dropdown right; count inline; bottom-sheet mobile, side panel desktop for many-facet catalogues (Baymard 2024: prefer sidebar >6-8 filter types; Size near top expanded — 90% then filter by size). Grailed sidebar (observed) / card-sorted optimal order: Designer→Category→Size→Price→Off→Color→Material.

## Buttons
48/40/32px (lg/md/sm); font 700; hover darker; press = 6-10% dark overlay. Shape split: pill (Gestalt, eBay Evo, Etsy, Vinted, StockX) vs rounded-rect (Depop, Vestiaire, Grailed observed; Toyota DS secondary-pill guidance; Schibsted pills=chips not CTAs). Rounded-rect 8-12px for primary CTA is the safest, most-evidenced shape; pill reserved for chips/search/filters.

## PDP buy box
Price 24-28px bold; CTA stack Buy→Offer→Watch/Save; seller row avatar+name+rating; shipping + protection line; sticky CTA (desktop aside or bottom bar; mobile bottom). StockX: dual Buy/Bid. A/B evidence for sticky: +7.9% orders (desktop, GrowthRock), +25.95% CR (Blend), +6.2% CR (mobile, AFTCO/cleancommit).

## Rails
Title 20-28px bold + "See all" chevron; horizontal snap; 2-4 cards peek; Baymard: visible controls (arrows), peek, left-aligned start, no autoplay, never sole route to content.

## Type / color / icons / motion
System sans or proprietary; scale 12/14/16/20/24/28/36; weights 400/700 only (Gestalt, Market Sans) or 400/500/700; negative tracking on display. Neutral ramp + ONE reserved accent for CTAs/active. Icons: custom 1.5-2px stroke, 16/20/24, outline default + filled active. Motion 200-250ms ease; press = darkening overlay; skeletons; blur-up images; no decorative mount animation.

## Top-10 transferable principles
1. Two-radius grammar max. 2. Single reserved accent. 3. 8px spacing base. 4. Two weights. 5. Text-light cards — image is the hero. 6. Commerce CTAs 48px. 7. Heart = transparent 44pt target on media. 8. Sticky buy box mobile+desktop. 9. Pill filter chips, solid-fill selected. 10. Rare, meaningful motion with overlay press.

## Evidence on the contested calls (2nd pass)
- Discount: strikethrough + "% off" text near price beats permanent corner % badge (badge overuse: −8.7% AOV median / 47 Shopify stores; −ARPU/CR when sitewide). Corner badge only during real sale events.
- Grid: uniform beats masonry for comparison shopping (Christie's: 16s vs 20s); masonry for inspiration only.
- Heart: always visible on mobile; hover-reveal acceptable desktop; top-right on image. (We shipped always-visible both — Depop observed behavior.)
- Theme: small-N studies lean light for trust/WTB; follow-system + toggle is best practice; photos on neutral backing in dark.
