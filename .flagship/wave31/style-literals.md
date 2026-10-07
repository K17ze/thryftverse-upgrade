# wave31 — style-literals gate run (2026-10-07)

Scope: `web/src/**/*.{ts,tsx}` (1604 files) minus wave31 exclusions · detector: `web/scripts/_style-literals.mjs` · allowlist: `.flagship/wave31/style-triage.json` class-a entries
Triage authority: `.flagship/wave31/style-triage.json` — every style={{ site is classified a (computed geometry, kept) · b (token-replaceable, fixed) · c (defect, fixed).

## style-literals — 21 violations · FAIL

_inline style={{ site not recorded as a class-a exemption_

| # | Location | Match |
|---|---|---|
| 1 | `web/src/components/auctions/AuctionCard.tsx:252` | `style={{ width: `${Math.round(auction.progress * 100)}%` }}` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 2 | `web/src/components/coown/MarketRow.tsx:30` | `<span className="block h-full rounded-full bg-text-primary" style={{ width: `${pct}%` }} />` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 3 | `web/src/components/coown/MarketRow.tsx:87` | `return <span className="inline-block" style={{ width, height }} aria-hidden="true" />;` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 4 | `web/src/components/create/LookTagCanvas.tsx:222` | `style={{ left: `${tag.x * 100}%`, top: `${tag.y * 100}%` }}` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 5 | `web/src/components/feed/masonry/MasonryBand.tsx:127` | `style={{` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 6 | `web/src/components/feed/masonry/MasonryBand.tsx:137` | `style={{` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 7 | `web/src/components/feed/masonry/MasonryBand.tsx:323` | `style={{` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 8 | `web/src/components/feed/masonry/MasonryBand.tsx:358` | `style={{` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 9 | `web/src/components/feed/masonry/MasonryBand.tsx:366` | `<div key={seg.lead.id} role="listitem" style={{ gridColumn: `span ${seg.span}` }}>` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 10 | `web/src/components/feed/masonry/MasonryBand.tsx:379` | `style={{ gridTemplateColumns: gridTemplate }}` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 11 | `web/src/components/feed/masonry/MasonryBand.tsx:389` | `style={{` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 12 | `web/src/components/home/HomeFeed.tsx:304` | `style={{` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 13 | `web/src/components/home/modules/EndingSoonRail.tsx:118` | `style={{ width: `${Math.round(auction.progress * 100)}%` }}` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 14 | `web/src/components/live/LiveReactions.tsx:102` | `style={{ '--dx': `${h.dx}px`, '--sc': h.sc } as CSSProperties}` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 15 | `web/src/components/pdp/PdpGallery.tsx:423` | `<div className="relative w-full" style={{ aspectRatio: String(aspectRatio) }}>` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 16 | `web/src/components/pdp/PdpLightbox.tsx:131` | `style={{` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 17 | `web/src/components/pdp/PdpLightbox.tsx:157` | `style={{ aspectRatio: String(aspectRatio) }}` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 18 | `web/src/components/pdp/PdpLightbox.tsx:161` | `style={{` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 19 | `web/src/components/pdp/PdpReviews.tsx:332` | `style={{` — triage it in style-triage.json (class-a reason) or convert to a token/class |
| 20 | `web/src/components/ui/AppImage.tsx:126` | `style={{` — triage it in style-triage.json (class-a reason) or convert to a token/class |

_…1 further hits omitted — the count in the heading is the complete total._

## Refinement notes

- 133 in-scope style={{ sites scanned; 134 class-a exemptions on record; 21 sites lacked an exemption.
- Scope exclusions applied before the allowlist check: `components/layout/**`, DepartmentNav/pager/tab/breadcrumb component basenames, feed-bar (ControlBar/Pill) files under `components/home/**`. Those files are owned by another agent.
- A site passes only when an exact `file:line` class-a entry exists. Fixed class-b/c sites pass vacuously — the inline style is gone, so nothing is scanned.
