# Auction flagship audit — gap registry (2026-10-02)

Scope: auctions end-to-end — `backend/api`, `frontend/` (native), `web/` (Next.js).
Evidence: three parallel archaeology/research passes + orchestrator source verification.
Benchmarks: eBay auctions (primary help docs + observed bid-box grammar), Depop
(media-first density), Pinterest/Gestalt (radius + single-accent grammar).

## Verified state (not gaps)

- Backend: locked-tx bids, atomic idempotency claims, reserve, anti-sniping
  (120s/120s, max 10), second-chance offers, payment intents, lifecycle sweep,
  masked bid history, outbid notifications with `openBidSheet` deep links.
- Web: skew-corrected countdowns, lifecycle-keyed polling (10s/45s/post-end),
  confirm-sheet commit flow, honest disabled affordances, 5-outcome ended state.
- Mobile: authored zone architecture, sticky dock, haptics, offline gating,
  payment-intent replay.

## Gap registry

| # | Sev | Layer | Gap | Evidence |
|---|-----|-------|-----|----------|
| G1 | P0 | backend+mobile | **Proxy/max-bid is dead plumbing.** Mobile BidSheet submits `maxBidGbp`; bid route schema `additionalProperties:false` rejects it with 400 every time. `lookup-by-key` returns `isProxy`/`maxBidGbp` fields nothing populates. THE core eBay mechanic is missing server-side. | index.ts:37729; marketApi.ts:1230; BidSheet.tsx:115 |
| G2 | P0 | backend+mobile+web | **Realtime channel dead.** Backend publishes `auction:{id}` / `auction.bid.created` w/ envelope `seq`; mobile subscribes `auction.{id}` / `bid.created` / reads `payload.auctionSequence` — triple mismatch. And contiguous seq events never trigger a refetch (only gaps do). Web has no auction subscription at all. | index.ts:38136; useAuctionDetail.ts:171; chat-realtime.ts stream manager exists unused for auctions |
| G3 | P0 | web | **Fixture buy-now checks out listing price**, not `buyNowPrice` — wrong-amount order in demo mode. | BidPanel.tsx:252 |
| G4 | P1 | web | Board reads single 60-row page; `nextCursor` returned, never consumed. No load-more. | auctions.ts:137; auction-queries.ts:200 |
| G5 | P1 | web | Wire supports `query`, `priceMin/Max`, `categories` — only categories have UI. Facet `price` spectrum fetched and discarded. | index.ts:37049; AuctionsFilterSortBar |
| G6 | P1 | web | Live create drops `reservePriceGbp` (Zod schema) though backend accepts it; reserve toggle disabled. Same for mobile create (no reserve/increment/anti-snipe sent... verify reserve). | services/auctions.ts:896; index.ts:37410 |
| G7 | P1 | web | Auctions absent from `/search` — listings-only results. eBay's "Buying format: Auction" parity gap. | search results data path |
| G8 | P1 | mobile | MyBids `active` merges leading+outbid queries but keeps one cursor → silently drops/duplicates pages. | MyBidsScreen.tsx:148–163 |
| G9 | P1 | mobile | `MyBidsScreen` runs countdowns on device clock (`useBucketedServerClock(null)`), unlike detail's server-offset clock. | MyBidsScreen.tsx:126 |
| G10 | P1 | web | `useMyBids` live path fetches unscoped 60-row board purely for skew — wasted request per mount. | auction-queries.ts:386 |
| G11 | P1 | web | Watchlist server-write failure swallowed (`catch(()=>{})`) — local truth diverges silently. | auctionWatchlist.ts:125 |
| G12 | P2 | web | Open bid-confirm sheet doesn't watch the clock — survives auction end; fails server-side instead of pre-empting. | BidPanel.tsx confirming state |
| G13 | P2 | web | No mobile sticky bid dock — eBay app pattern; bid panel scrolls away on <lg. | AuctionClient.tsx layout |
| G14 | P3 | web | Fabricated "Lot #XXXX" eyebrow from `id.slice(-4)` — invented data. | BidPanel.tsx:175 |
| G15 | P3 | web | Static trust copy "Buyer Protection Guarantee" unlinked though `/buyer-protection` route exists. | BidPanel.tsx:312 |
| G16 | P3 | web | "Current bid" eyebrow on runway card restates the number (label-everything tell). | AuctionRunwayCard.tsx:106 |
| G17 | P3 | web | Expired auction deep links hit generic root 404. | missing `auctions/[id]/not-found.tsx` |
| G18 | P3 | mobile | Dead exports: `AuctionStickyBidDock`, never-written `auctionRuntime` store slice read by PulseTab. | auction/index.ts:13; useStore.ts:1142 |
| G19 | P2 | backend | `auction.bid.created` payload lacks `auctionSequence`/`bidId` — clients can't distinguish own echo or dedupe. Add `bidId`, `bidderId`, `auctionSequence` (envelope seq exists). | index.ts:38139 |

## Design-language ruling (locked)

- Rounded-rect CTAs (Depop/Vestiaire evidence); pills only for chips/filters.
- Two-radius grammar; single reserved accent; hairline separators; media-first.
- Urgency grammar: sentence countdown → ticking m:ss inside 1h → danger tone.
- eBay honesty cues to adopt: watcher/bid social proof (only if real data),
  second-price proxy semantics, "commit" copy at confirm, masked bidders,
  second-chance recovery loop.
