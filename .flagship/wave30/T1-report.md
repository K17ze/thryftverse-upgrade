# W30-T1 — Home feed first-viewport composition

## What shipped

The home feed now opens with a composed lead zone instead of the
uniform masonry wall: **dominant object → curated entries → grid**
(eBay hero+deals / Depop editorial lead grammar), all inside the first
viewport.

- **`lead` prop on `HomeFeed`** — caller-owned ReactNode rendered above
  chunk 0 in the populated path, and kept at the top of the error and
  empty paths (the lead owns its data, so a failed/empty feed still
  opens composed). Not mounted during `isLoading`; the skeleton paints
  a matching silhouette instead (see below). `discoveryBreak`/`storyRail`
  contracts unchanged — the prop still works and nothing renders twice.
- **`LeadSpotlight`** (`src/components/home/modules/LeadSpotlight.tsx`,
  new) — the dominant object. Truth order:
  1. Soonest-ending **live auction** via `useAuctionBoard('live',
     { sort: 'endingSoon' })` — wire order preserved (no client
     re-sort); the board ticks view models every second so the
     countdown digits are real. Renders: full-bleed media (h-44 →
     sm:h-60 → lg:h-80, rounded-xl, `media-zoom`), `LiveBadge`,
     bottom-anchored lockup — title (clamp-2, `text-item-title` →
     `sm:text-display-small`), `Ends in m:ss / h:mm:ss` ticking clock
     (`formatClock`; d/h horizon past a day, detail-clock grammar),
     `£X · N bids` / `Opening bid £X` when no bids, `Place a bid →`
     affordance. Urgency escalation mirrors `AuctionCountdownClock`
     tones (plain → warning under the hour → `text-price-list` danger
     in the final five). Whole panel is a `Link` to `/auctions/{id}`
     with an explicit aria-label (`title, bid, countdown` — AuctionCard
     grammar; media stays `alt=""` decorative).
  2. **Galleria editorial cover** fallback — identical live/fixture
     truth split as `GalleriaBanner`: fixture reads `GALLERIA_HERO`,
     live reads `useGalleriaCover()` and **hides entirely** when no
     cover (guests/empty issue). Same module-fatigue channel
     (`useModuleFatigue('galleria')`) — dismissal suppresses the lead
     too, and the banner keeps working. Headline + issue kicker +
     published dek (sm+) + `Read the issue →`; focal-point crop via
     `AppImage`.
  - Hydration: countdown digits and the sr-only minute-granularity
    live region both carry `suppressHydrationWarning` (ClientTime
    contract; visible digits `aria-hidden`, `role="timer"` wrapper).
- **Skeleton contract** — `HomeFeedSkeleton({ hasLead })` paints
  `LeadSpotlightSkeleton` (exported, the resolved hero's exact rungs)
  plus an entry-rail silhouette (section padding, title bar, tile
  geometry h-24 w-40 → sm:h-28 sm:w-48, gap-3, px-4 sm:px-6) before the
  masonry twin → CLS-0 swap into the composed surface.
- **`page.tsx`** — `discoveryBreak={<EntryBand />}` replaced with
  `lead={<><LeadSpotlight /><EntryBand /></>}`. EntryBand renders once,
  directly under the spotlight, before the wall.

## Files touched

- `web/src/components/home/modules/LeadSpotlight.tsx` — **new** (230 lines)
- `web/src/components/home/HomeFeed.tsx` — `lead` prop, skeleton
  silhouette, lead wiring in all render paths, doc updates
- `web/src/app/page.tsx` — lead composition wiring

Not touched: ModuleSection, globals.css, HomeControlBar, MasonryGrid,
ProductTile, EntryBand internals — zero files outside the owned list.
No new tokens (h-* rungs, scrim/scrim-text, media-zoom, pressable,
rounded-xl, aspect rungs all existing).

## Verify

- `npx tsc --noEmit` — **0 errors**
- `npx eslint src/app/page.tsx src/components/home/` — **clean**
- `npm run build` — **passes** (117/117 static; one pre-existing
  exhaustive-deps warning in `useCheckoutWorkflow.ts`, unrelated)

## Screenshot-worthy deltas

- Desktop: full-bleed auction hero (LiveBadge + title + ticking
  h:mm:ss + standing bid) → "Start here" entry rail → masonry wall.
  Reading order exists where every tile used to be equal weight.
- Mobile: compact h-44 spotlight band + entry rail keeps the first tile
  at ~60% viewport.
- Fixture mode: hero is a live fixture lot (e.g. the soonest-ending
  seeded `sa*` auction); live mode with no running auction shows the
  Galleria cover hero; live+guest shows neither (no fabricated promo).
- Loading: lead silhouette + tile-rail silhouette + masonry twin —
  composed first paint, not a spinner page.

## Deviations / notes

- **Composition choice**: spanning media tile (option B) rather than a
  40–45% split panel — the Rail-based EntryBand can't pack beside a
  hero cleanly, and the full-bleed hero + rail under is the stronger
  eBay/Depop read. Spotlight then entries then wall.
- `LeadSpotlight` is not rendered during `isLoading` per the spec's
  skeleton contract; its own queries start when the feed resolves. Its
  internal `LeadSpotlightSkeleton` covers the board query's in-flight
  window (~120 ms fixture) at identical geometry.
- Live-mode edge: if the board resolves empty and the Galleria cover
  query is still in flight, the hero pops in on resolve — same pattern
  `GalleriaBanner` already uses at position 48; the silhouette can't
  distinguish "loading" from "no cover" because `useGalleriaCover`
  exposes only `{ cover }`.
- Priority budget untouched: the single preloaded image stays the first
  masonry cell; the hero uses normal `next/image` loading (in-viewport,
  loads immediately). Flag if the hero should own the preload budget
  instead.
- `role="timer"` + minute-granularity `aria-live` region mirrors the
  detail clock — the per-second digits never announce.
