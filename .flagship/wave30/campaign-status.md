# Wave 30 — First-viewport composition (visible flagship delta)

Trigger: user feedback — 29 waves of correctness work (tokens, honesty, hydration, primitives) produced no visible pixel delta vs competitors. Evidence: fresh captures of /, /browse, /item/l1, /auctions, /u/mariefullery, /collections, /wallet showed competent-but-flat composition: uniform masonry wall from px ~200, no dominant object, one quiet type register.

## Diagnosis (screenshot-verified)

- Home first viewport = chrome (~179px) + uniform wall. Editorial module system exists (EntryBand, FreshDropsRail, LooksRail, MemberEditsRail, FeaturedSellersRail, GalleriaBanner) but every band fired BELOW the fold (MODULE_BANDS positions 8→48).
- PDP is already the strongest surface (Vinted-style all-in price decomposition, honest labels) — left alone.
- Profile/collections/wallet already read authored — left alone.

## Tracks (3 parallel implementers, disjoint ownership)

- **T1 LeadSpotlight** — new module: soonest-ending LIVE auction as dominant hero (`useAuctionBoard('live',{sort:'endingSoon'})`, wire order preserved, ticks via skew-corrected clock, suppressed hydration leaves), Galleria cover fallback with the GalleriaBanner live/fixture truth split, hide-entirely when live has no cover. `HomeFeed` gained a `lead` prop rendered above chunk 0 in populated/empty/error + matching skeleton silhouette (CLS-0). `page.tsx` wires `lead={<LeadSpotlight/><EntryBand/>}` — EntryBand now above the wall, rendered exactly once.
- **T2 Display grammar** — new `text-module-title` rung (20px/600/−0.5em) in globals.css `@theme`; ModuleSection inlines its own h2 (identical See-all chrome). One change lifted every rail incl. auctions hub tail. DESIGN-SYSTEM.md documented.
- **T3 Chrome compression** — 179→155px at lg+: DepartmentNav h-11→h-9 + hit-bleed, HomeControlBar lg-scoped tightening, refresh IconButton margin fix. Mobile untouched. Masthead (72px token, ~15-file coupling) flagged as separate change.

## Review repairs (independent reviewer)

- HeaderDepartmentRail md–lg links at ~37px, no bleed → added `after:-inset-y-1` (~45px effective).
- `useGalleriaCover` now exposes `isLoading`; LeadSpotlight holds skeleton until both auction board AND cover settle (live-mode CLS pop closed).
- LeadSpotlight fatigue key `galleria` → `galleria-lead` (double-impression would suppress both Galleria surfaces in ~4 visits).
- headline `.replace('\n',' ')` → `/\n+/g` (multi-newline alt text).

## Gates

tsc 0 · eslint 0 errors · anti-patterns 12/12 · build 117 routes · route smoke 89/89 0 errors · ui-contract 22/22 · visual re-capture verified (home desktop + mobile: hero → Start here entries → wall).

## First-viewport result

Before: chrome → uniform wall. After: LIVE auction spotlight (real countdown/bid) → "Start here" curated facet entries (real covers/counts, honest routes) → masonry. Reading order exists; the dominant object is real urgency, not a marketing banner.

## Known residuals

- Masthead 72px token compression is a ~15-file coordinated change (deferred).
- `/browse` remains a utility grid by design (matches eBay left-facet grammar).
- Tile media radius stays on the two-rung grammar — no change.
