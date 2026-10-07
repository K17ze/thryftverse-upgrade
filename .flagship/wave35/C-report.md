# Wave 35 — Agent C report: home/explore design-language upgrade

Scope owned: `web/src/components/home/**`, `web/src/components/discovery/CuratedEditsRail.tsx`,
`web/src/components/explore/**`, plus the home hero renderer
(`web/src/components/auctions/AuctionLead.tsx` — `AuctionLeadHero`, granted by the brief).

## What the surface was doing wrong

1. **Hero = contained rounded media card + full gradient scrim + stacked overlay lockup**
   (title / gold countdown / bid / "Place a bid ›" on `media-overlay-scrim`). The AI hero tell.
2. **"Start here" (EntryBand)** — identical rounded cards, dark scrim, white label + "N items".
3. **Scrim-label tiles repeated** across CategoryShelf, LooksRail, LooksMoodboards,
   CuratedEditsRail, GalleriaBanner — same silhouette everywhere.
4. **TrendingBrandsRail** — scrim media cards (the filled-pill tell from the shot had already
   been partially migrated; the rail still carried the scrim-card grammar).
5. **Rest-state ✕ on every ModuleSection header** — real component (module-fatigue dismiss),
   but permanently visible chrome noise. The circular "N" arrow bottom-left is the **Next.js
   dev-tools indicator** (dev-only portal, not product code — nothing to remove).

## What changed

### Hero — `auctions/AuctionLead.tsx` + `home/modules/LeadSpotlight.tsx`
- `AuctionLeadHero` rewritten to Vinted grammar: **full-bleed media** (feed rung bleeds to the
  shell edge; section rung keeps the auctions column's own gutters), **no scrim**, copy on a
  **flat bordered panel** (`rounded-lg border border-border-subtle bg-surface-elevated`) that
  floats on the media's leading edge at sm+ and runs in flow under the media below sm.
- Countdown stays — quiet ink on canvas: `text-text-primary` → `text-warning-text` (<1h) →
  `text-danger-text` (final five). Same escalation thresholds, no gold-on-scrim. The
  minute-granularity polite live region + hydration suppression contract is preserved.
- "Place a bid" is now a real primary-action face (`bg-brand` filled rounded-md span inside the
  single owning Link — one navigation, no nested controls). `LiveBadge` stays (status = legal
  containment).
- LeadSpotlight's Galleria fallback takes the identical composition (media + flat panel:
  issue kicker, Playfair headline, dek, "Read the issue" text affordance). On-media dismiss
  IconButton retained (`onMedia` chrome is built for bare media).
- `LeadSpotlightSkeleton` + `HomeFeedSkeleton` + `FeaturedLotSkeleton` updated so skeletons
  paint the media box AND the in-flow mobile copy rows (sm:hidden) — CLS-0 swap preserved.
  (FeaturedLot.tsx also got parallel worker D's copy-bar skeleton; wrapped it `sm:hidden` +
  added the CTA bar.)

### Rails — media + label below, or outline chips
- `EntryBand` — bare media (same h-24→sm:h-28 geometry) + label/count on canvas. No scrim.
- `TrendingBrandsRail` — media cards deleted entirely; now a snap row of `OutlineChip` links
  (thin-stroke `border-border`, `::after` 44px hit-bleed), real `/browse?brand=` destinations,
  fixture-only counts kept quiet. Cover-fetch logic dropped — a text facet needs no photo.
- `LooksRail` — bare portrait media + avatar/@creator/tagged-count caption below.
- `CategoryShelf` — bare media + name/count below (media normalised to `rounded-xl`).
- `LooksMoodboards` — serif title + meta (creator / "Moodboard · N pieces") under media.
- `CuratedEditsRail` (`CuratedEditCard`, also consumed by RelatedCollections/RelatedMoodboards) —
  bare portrait cover + title + curator-or-theme meta below; aria-label dropped (content names
  the link — label-content-name-mismatch safe when the curator line is absent).
- `EndingSoonRail` — the on-media countdown chip moved to a quiet ticking `Ends in …` text line
  under the bid meta (eBay time-left grammar), same shared now-clock, urgency tone on canvas
  tokens.
- `GalleriaBanner` — Depop color-block split: flat `bg-surface-alt` copy panel + cover media,
  `sm:grid-cols-2`, media-first stacking on mobile. No gradient.
- `ModuleSection` — the ✕ dismiss is now hover/focus-within-gated on hover-capable pointers
  (`opacity-0 → group-hover/module:opacity-100`, mirrors Rail's chevron gating); touch keeps it
  visible. Functionality (dismiss + Undo toast + fatigue counting) untouched.
- `FeedCategoryPills` — migrated `Chip` → `OutlineChip` (the new shared stroke grammar from
  worker D's search pass) so the explore filter row matches the trending chips above it.

### Not touched (honesty)
No data seams changed: live/fixture splits, counts, sort orders, omit-on-empty rules all intact.
No fabricated rails added; none removed (all sources are real).
`FeedCategoryPills`/`HomeControlBar` signal chips were already flat text; kept.

## Gates

- `npx tsc --noEmit` — **clean** (0 errors)
- `npx eslint` on all touched files — **clean**
- `node scripts/anti-patterns.mjs` — **0 violations** (13/13 enforced detectors pass;
  `media-overlay-scrim`/`scrim-text` no longer referenced anywhere in owned scope)
- Shots: `research/audit-views/wave35-live/post-c-{home,explore}-{1440,390}.png` +
  `post-c-home-full.png`, `post-c-explore-full.png`, `post-c-auctions-1440.png`.

## Issues / notes for the orchestrator

1. **Dev server crashed mid-run** (PID 18952 wedged — every route returned plain-text 500,
   not a page error). I killed it and restarted `npx next dev -p 3023` in a background shell
   (shell_id `devserver`, still running — parent may want to take ownership or leave it).
2. **Scope overlap**: `auctions/AuctionLead.tsx` sits in worker D's claimed `auctions/**` but was
   granted to me as "the home hero component". My rewrite landed inside D's commit `a9b1ad7c`
   (HEAD already contains it). `FeaturedLot.tsx` has my `sm:hidden` skeleton wrap on top of D's
   earlier edit — no conflicts, but the parent should be aware.
3. **Deeper home rails unverifiable by screenshot** — the fixture feed (~10 units) never reaches
   the module breakpoints (>16 units), so EndingSoonRail/TrendingBrandsRail/LooksRail/
   MemberEditsRail/GalleriaBanner omit by design in fixture mode. Verified via tsc/eslint and
   identical grammar to the rendered EntryBand/CuratedEdits bands. The /auctions `section` rung
   of the hero IS rendered and verified (post-c-auctions-1440.png).
4. The bottom-left circular "N" control is the Next.js dev indicator — dev-only, correctly absent
   from production builds.
