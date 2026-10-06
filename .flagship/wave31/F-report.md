# wave31 · Task F — `style={{` triage & gate

Scope: `web/src/**/*.tsx/.ts` `style={{` sites (138 raw hits − 2 in excluded `components/layout/**` = **136 in-scope**).
Excluded (another agent owns): `components/layout/**`, DepartmentNav/pager/tab/breadcrumb components, feed-bar components under `components/home/**`, `app/globals.css`.

## Counts

| class | count | meaning |
|---|---|---|
| a — kept (named exemption) | **134** | computed geometry / legitimately dynamic / platform constraint |
| b — token-replaceable → **fixed** | **2** | static values now expressed as Tailwind arbitrary-value classes (pixel-identical) |
| c — defect → fixed | **0** | no dead/redundant/wrong sites found |

Class-b count after fixes: **0** remaining.

## Fixed sites (b)

| file:line | fix |
|---|---|
| `web/src/components/coown/asset/AssetMobileTradeDock.tsx:30` | `style={{ bottom: 'calc(68px + env(safe-area-inset-bottom))' }}` → `bottom-[calc(68px+env(safe-area-inset-bottom))]` — identical arbitrary class already used by `CheckoutAside.tsx:244`, `TicketThreadMessagePane.tsx:170`, `StickyFooter.tsx:45` |
| `web/src/components/flagship/StickyFooter.tsx:48` | `paddingInline/paddingBlock` CSS-var literals → `px-[var(--density-gutter)] py-[var(--density-row-py,12px)]` — the codebase's var() arbitrary-class convention (`saved/page.tsx:318`, `ConversationRow.tsx:124`, `ConversationListSkeleton.tsx:9`) |

Both are pixel-identical (same computed values via class, zero visual change).

## Exemption summary (class a — 134 kept)

Reason groups (full list in `style-triage.json`):

- **percent-fill geometry** (~24) — `width: ${pct}%` progress/meter bars: auctions, order book, polls, meters, distribution bars.
- **data-driven colour** (~15) — facet swatches, palette/theme colours, allocation segments (`backgroundColor: option.swatch`, `theme.backgroundColor`, `ALLOCATION_COLORS[i]`). Values come from records, not the design system.
- **computed region/crop/pin geometry** (~9) — `VisualSearchRegionPicker` pct() rects; plus CropOverlay, moodboard canvas/CompareSheet drag+rotate transforms, PosterHotspots/LookTagCanvas tag % coordinates.
- **containment hints** (9) — `contentVisibility: 'auto'` + `containIntrinsicSize` on feed/row virtualization. No Tailwind utility or token covers content-visibility; a `@utility` would belong in globals.css (out of scope) — recorded as named exemptions.
- **masonry grid** (9) — `gridTemplateColumns`/`span`/`gridAutoRows`/`columnGap: max(4px, var(--density-row-gap))` in MasonryBand/MasonryGrid/EditableMoodboardGrid/moodboards page.
- **skeleton variety** (12) — per-index `width`/`maxWidth`/`aspectRatio` shimmer bars (agents, coown, wallet, support skeletons + `aspectRatio: String(skeletonTileRatio(i))`, `aspectRatio: r`).
- **sized primitives** (13) — `width/height/fontSize` from a `size` prop (Avatar, GroupAvatarMosaic, Spinner, AnimatedCheck, ReviewPhotoStrip, MarketRow sparkline, ReadReceipt overlap).
- **drag/pan/zoom transforms** (4) — Sheet dragY, PdpLightbox pan/zoom + stage width; `scaleX` progress transforms (BagSellerGroup, ProgressStep); RangeSlider lo/hi fill + conditional `zIndex`.
- **chart canvas** (5) — `height: H` where H also drives the `viewBox` coordinate space; clamped tooltip `left` (ChartTooltip, PriceChart, RevenueChart).
- **aspect-ratio media frames** (4) — `aspectRatio: String(aspectRatio)` data-driven (TileVideo, PdpGallery, PdpLightbox) — explicitly allowed by the `aspect-off-rung` register.
- **stagger delays** (3) — `animationDelay: ${i * N}ms` typing/shimmer staggers.
- **CSS-var injection** (2) — `--sheet-max-w` (Sheet), `--dx`/`--sc` (LiveReactions).
- **media-fit props** (2) — `objectFit`/`objectPosition` passthrough on AppImage.
- **measured menu positions** (2) — FeedItemMenu `coords`, MessageActionsMenu `{left, top, width}`.
- **misc singletons** — story-frame progress width ternaries (PosterTopChrome, poster/highlight page); waveform/histogram/activity bar heights; `fontSize: option.sample` a11y preview; shared `TILE_INFO_ESTIMATE_PX` constant; scoped `checkout-progress-slide` keyframe shorthand (co-located `<style>` block, no utility); `PulseFeedSkeleton` documented on-media shimmer override (scrim alphas vs the light `.skeleton` gradient).
- **platform constraints** (3) — `app/icon.tsx`/`app/apple-icon.tsx` (ImageResponse/satori: className unsupported, style objects are the mechanism) and `app/global-error.tsx` (renders its own `<html>/<body>`; Tailwind bundle not guaranteed on the failure path — self-contained critical CSS is the point).

## Out-of-scope notes

- `components/layout/CollapsibleChrome.tsx:130` (transform/visibility chrome slide — looks dynamic) and `components/layout/MobileTabBar.tsx:79` (`paddingBottom: env(safe-area-inset-bottom)` — likely class-b → `pb-[env(safe-area-inset-bottom)]`): **recorded in `outOfScope`, not edited** — layout/** is owned by another agent.
- `components/coown/asset/OwnershipTab.tsx:118` sits in a `*Tab.tsx` file ("tab components" exclusion). I classified it anyway (class-a, data-driven colour) so the gate passes regardless of which agent claims it; no edit made.
- Feed-bar components under `components/home/**` (`HomeControlBar`, `NewDropsPill`) contain no `style={{` sites. `HomeFeed.tsx:303` and `modules/EndingSoonRail.tsx:111` are in-scope and classified (a).
- **Concurrent-agent tsc noise**: `npx tsc --noEmit` reports 6 errors, all inside `src/components/home/modules/LeadSpotlight.tsx` — another agent's mid-refactor (removed imports still referenced by a dead local `AuctionLead`). Not touched; orchestrator should let that agent finish. All other files compile clean.

## Verification

- `npx tsc --noEmit` — clean except the 6 concurrent-agent LeadSpotlight errors noted above; **0 errors in any file this task touched**.
- `node scripts/_style-literals.mjs` → `PASS style-literals 0` / `1/1 enforced detectors clean` (134 scanned sites all covered by class-a exemptions; report → `.flagship/wave31/style-literals.md`).
- `node scripts/anti-patterns.mjs` → **12/12 enforced detectors clean, 0 violations**.

## Deliverables

- `.flagship/wave31/style-triage.json` — 136 sites `{file, line, class, property, action, reason}` + counts + out-of-scope list.
- `web/scripts/_style-literals.mjs` — standalone detector in the anti-patterns.mjs report format; fails on any in-scope `style={{` lacking a class-a entry. Mirrors the scope exclusions (`layout/**`, nav/pager/tab/breadcrumb basenames, home feed-bar files). `anti-patterns.mjs` untouched — orchestrator wires it.
- Edits: `web/src/components/flagship/StickyFooter.tsx`, `web/src/components/coown/asset/AssetMobileTradeDock.tsx`.
