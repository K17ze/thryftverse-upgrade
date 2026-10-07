# Wave 37 Research — Live-Commerce UX (Whatnot / TikTok Shop / eBay Live / NTWRK)

**Conducted:** 2026-10-07 (all sources fetched live this date)
**Scope:** ThryftVerse live surfaces — web `/live` hub, `LiveViewerOverlay`, `LiveLotDock`, `LiveProductRail`, `LiveChatRail`, host console (`livehost/**`), mobile `frontend/src/components/livestream/**`.
**Method:** Web research against platform help centers, press rooms, engineering blogs, seller docs, and secondary teardowns. Every claim carries a source ID from the Sources table.

---

## Market context (why this matters now)

| Stat | Source |
|---|---|
| US livestream shopping ≈ **$14.64B in 2025 (+~50% YoY)**, forecast **~$19.8–20B in 2026** (~1.5% of US ecommerce) | S17 |
| **~58M+ US buyers** purchase via livestream in 2026; only **21.7%** of US digital buyers bought via livestream in 2025; **43%** of US adults uninterested → UX must convert skeptics, not just fans | S17, S18 |
| Live-commerce conversion **9–30%** vs 2–3% standard ecommerce | S17 |
| Whatnot: **$8B global GMV 2025** (vs $3B in 2024), **$20B valuation**, **175K+ livestream hrs/week**, 140+ categories | S19, S20 |
| **65% of Whatnot GMV comes from feeds; 50% from the For You Feed alone** — discovery surface IS the revenue surface | S20 |
| TikTok Shop US: **8M+ hrs of LIVE shopping in 2024**; H1-2026 live sales **>2x YoY**, sessions +60%, live hours +80%; 76% of engaged TikTok Shop consumers bought from a livestream | S21, S17 |
| Whatnot 2026 Live Selling Report: daily streamers earn **100–250x** monthly streamers; weekly vs monthly ≈ 10–20x; avg watch ~5 min but buyers watch ~80% more | S22 (secondary) |
| eBay Live launched AU Dec 2025; their research: **48% of shoppers driven by FOMO** | S23 |
| NTWRK shut down **Nov 20, 2024** (folded into Complex Shop) — celebrity-drop-only model + low US conversion killed it; lesson: drops alone aren't a business, cadence + seller tools are | S24, S25 |
| Instagram **discontinued native live product-tagging Mar 16, 2023**; live shopping there = comment/DM workarounds; Meta revived affiliate tagging (30 products/Reel) only in Mar 2026 | S26 |

---

## Sources table

| ID | URL | Publisher | Date | Type |
|---|---|---|---|---|
| S1 | https://help.whatnot.com/hc/en-us/articles/14932924544141-Bid-on-an-item-during-a-show | Whatnot Help Center | accessed 2026-10-07 | Primary docs |
| S2 | https://help.whatnot.com/hc/en-us/articles/360061194792-How-to-buy-on-Whatnot | Whatnot Help Center | updated 2026-09-29 | Primary docs |
| S3 | https://help.whatnot.com/hc/en-us/articles/9779931101837-Start-an-auction-during-your-show | Whatnot Help Center | accessed 2026-10-07 | Primary docs |
| S4 | https://help.whatnot.com/hc/en-us/articles/47956550101645-Pinning-a-product-during-a-live-show | Whatnot Help Center | accessed 2026-10-07 | Primary docs |
| S5 | https://help.whatnot.com/hc/en-us/articles/11329417780365-About-Giveaways-on-Whatnot | Whatnot Help Center | accessed 2026-10-07 | Primary docs |
| S6 | https://help.whatnot.com/hc/en-us/articles/9779149424269-How-to-list-products-on-Whatnot | Whatnot Help Center | accessed 2026-10-07 | Primary docs |
| S7 | https://help.whatnot.com/hc/en-us/articles/14933026908301-Pre-bid-on-an-item-before-a-show | Whatnot Help Center | accessed 2026-10-07 | Primary docs |
| S8 | https://help.whatnot.com/hc/en-us/articles/12165139226893 | Whatnot Help Center (VODs + video receipts) | accessed 2026-10-07 | Primary docs |
| S9 | https://help.whatnot.com/hc/en-us/articles/9535512469773 (clips) + https://medium.com/whatnot-engineering/total-e-clips-of-the-heart... | Whatnot Help / Engineering blog | accessed 2026-10-07 | Primary + eng blog |
| S10 | https://help.whatnot.com/hc/en-us/articles/34107485220237 (Card Breaks policy) + https://help.whatnot.com/hc/en-us/articles/26596362677389 (Breaks feature) | Whatnot Help Center | accessed 2026-10-07 | Primary docs |
| S11 | https://help.whatnot.com/hc/en-us/articles/49111645661325-Find-shows-sellers-and-items-on-Whatnot | Whatnot Help Center | accessed 2026-10-07 | Primary docs |
| S12 | https://blog.teamwhatnot.com/unitedstates/new-tools-to-understand-and-engage-your-audience | Whatnot (official blog) | 2026 | Product announcement |
| S13 | https://blog.teamwhatnot.com/unitedstates/letter-from-ceo-2026 | Whatnot (official blog) | 2026 | Product announcement |
| S14 | https://blog.teamwhatnot.com/unitedstates/built-for-live-listings | Whatnot (official blog) | ~Jun 2026 | Product announcement |
| S15 | https://help.whatnot.com/hc/en-us/articles/31084236928909-Premier-Shop-Program | Whatnot Help Center | updated 2026-10-01 | Primary docs |
| S16 | https://help.whatnot.com/hc/en-us/articles/27689721056909-Set-up-your-Rewards-Club | Whatnot Help Center | updated 2026-08-12 | Primary docs |
| S17 | https://christopholivierconsulting.com/live-shopping-statistics/ + https://www.techechelon.com/post/u-s-livestream-shopping-market-forecast-to-hit-20-billion-in-2026... + https://cardanocapital.substack.com/p/live-shopping-2026-us-sales-near | CO Consulting / TechEchelon / Substack (citing eMarketer, Coresight) | 2026 | Secondary (aggregated analyst data) |
| S18 | https://www.statista.com/topics/8752/livestream-commerce/ | Statista | 2025 | Secondary data |
| S19 | https://medium.com/whatnot-engineering/evolving-feed-ranking-at-whatnot-25adb116aeb6 | Whatnot Engineering | accessed 2026-10-07 | Eng blog |
| S20 | same as S19 (GMV split claims) + TechEchelon S17 | — | — | — |
| S21 | https://newsroom.tiktok.com/tiktok-shop-is-where-shoppers-come-to-discover?lang=en | TikTok Newsroom | 2025 | Primary press |
| S22 | https://liveshopfront.com/whatnot-live-stream + https://closo.co/blogs/inventory-liquidation/are-whatnot-auctions-legit | LiveShopFront / Closo | 2026 | Secondary (community) |
| S23 | https://www.ebayinc.com/stories/press-room/au/ebay-live-launches-in-australia... | eBay Inc. press | Dec 2025 | Primary press |
| S24 | https://thentwrk.zendesk.com/hc/en-us/articles/30881800333716 | NTWRK (official) | Nov 2024 | Primary announcement |
| S25 | https://unicornburn.com/autopsy/ntwrk-live-shopping-media-usa + https://www.axios.com/2024/03/05/ntwrk-folds-into-complex... | UnicornBurn / Axios | 2024 | Secondary |
| S26 | https://www.makeinfluence.com/en/academy/live-shopping-beyond-tiktok... + TikTok-vs-IG comparison | MakeInfluence academy | 2026 | Secondary |
| S27 | https://seller-us.tiktok.com/university/essay?knowledge_id=8427133325330222 (LIVE Auction) + https://seller-us.tiktok.com/university/essay?knowledge_id=6110392477746958 (requirements) | TikTok Seller University | 2026 | Primary seller docs |
| S28 | https://business.tiktokshop.com/us/blog/detail/10023597/countdown-bidding... | TikTok Shop official blog | 2025 | Product announcement |
| S29 | https://seller-br.tiktok.com/university/essay?knowledge_id=6821109446412048 (LIVE Manager) + https://seller-br.tiktok.com/university/essay?knowledge_id=5696139560355601 (Flash Sale changelog) | TikTok Seller University | 2026 (changelog entries 2026-02, 2026-06) | Primary seller docs |
| S30 | https://www.zorillamarketing.com/articles/tiktok-live-product-list-pin-explained + .../tiktok-live-highlights-repurpose-streams... | Zorilla Marketing | 2025-26 | Secondary (agency teardown) |
| S31 | https://dev.to/getstreamhq/deconstructing-tiktoks-live-shopping-ux-1a31 | GetStream (DEV) | accessed 2026-10-07 | Secondary teardown |
| S32 | https://www.ebay.co.uk/help/selling/ebay-live/livestream-selling-ebay-live?id=5762 + https://www.ebay.co.uk/help/buying/ebay-live/livestream-shopping-ebay-live?id=5421 | eBay Help | accessed 2026-10-07 | Primary docs |
| S33 | https://pages.ebay.com.au/ebaylive-faq/ + https://pages.ebay.ca/ebaylive-faq/ + https://pages.ebay.co.uk/ebaylive-faq | eBay Live FAQ (AU/CA/UK) | accessed 2026-10-07 | Primary docs |
| S34 | https://www.ebayinc.com/stories/news/ebay-unwraps-its-biggest-ever-lineup-of-live-holiday-shopping-events/ | eBay Inc. press | 2025-11-28 | Primary press |
| S35 | https://about.fanatics.live/post/fanatics-live-v1-3-product-update + https://apps.apple.com/us/app/fanatics-live.../id6450561371 | Fanatics Live official / App Store | 2023-25 | Primary changelog + listing |
| S36 | https://khaleldumaz.com/case-studies/fanatics-live | Fanatics Live lead designer portfolio | accessed 2026-10-07 | Design case study |
| S37 | https://help.whatnot.com/hc/en-us/articles/360061194552-Whatnot-Buyer-Protection + https://help.whatnot.com/hc/en-us/articles/360061195412 (Seller Protection) | Whatnot Help Center | accessed 2026-10-07 | Primary docs |
| S38 | https://www.marvel.com/articles/comics/daredevil-comic-trading-packs-drop-exclusively-on-whatnot + https://coinweek.com/whatnot-drops-rare-collectibles-at-special-prices/ | Marvel / CoinWeek | 2025 / 2023 | Primary event + secondary explainer |
| S39 | https://www.tkdami.com/blog/8268/ + https://bemomentiq.com/blog/tiktok-shop-live-shopping-strategy + .../tiktok-shop-live-replay-strategy... + .../how-convert-tiktok-shop-live-viewers-repeat-customers-post-live | Agency guides | 2025-26 | Secondary |
| S40 | https://www.extremecouponing.co.uk/how-does-whatnot-work/ | ExtremeCouponing UK | accessed 2026-10-07 | Secondary (user walkthrough) |
| S41 | https://www.atlasmktg.us/blog/whatnot-seller-conference-2026-takeaways-brands | Atlas Marketing | 2026 | Secondary (event recap) |
| S42 | https://mobbin.com/explore/screens/95267dc7... + https://pageflows.com/post/ios/bidding/whatnot/ | Mobbin / Pageflows | accessed 2026-10-07 | UI capture archives |

---

## Findings

Each finding: **WHAT** (the observed pattern) · **WHY** (the psychology/business logic) · **WHERE divergent** (ThryftVerse files) · **SEVERITY** · **ACCEPTANCE** (how we'd know a transfer is done right).

### F1 — Discovery cards sell the *merchandise*, not just the stream

**WHAT.** Whatnot's home feed is tabbed (For You / Following / category feeds) and its cards are live-first: feed tiles show the actual live video (Mobbin capture S42), and since mid-2026 **live listing tiles** surface the item currently on the table — name, price, brand, status — *without entering the show* (S14). Adding brand data to those tiles lifted new-buyer conversion 12%+ (S14). Premier Shop badges render *on show thumbnails* (S15). TikTok surfaces live rooms inline in the For You page with zero ceremony (S31). eBay Live hubs lead with schedule + reminder + QR code (S33).
**WHY.** 50% of Whatnot GMV flows through the For You Feed (S19). The lot currently on the table is a stronger hook than the seller's face — buyers enter on intent, not curiosity. Trust badging at discovery reduces pre-entry risk assessment.
**WHERE divergent.** `web/src/components/live/LiveNowCard.tsx` — hero shows cover + "On the table" pin/first-pin lockup + `currentBid` in live mode (lines 79–113). Already strong, but: (a) cover is static media, no live preview signal beyond the LIVE badge; (b) no seller-trust signal (rating / verified-equivalent tier badge) on the card; (c) the on-table lot only renders for fixture heroes — live-mode hero shows `currentItemTitle`/`currentBid` text but no lot thumbnail. `LiveDock` rows are compact but carry no lot context. `LiveView.tsx` has no Following/personalized segment — only category chips.
**SEVERITY.** MEDIUM-HIGH — this is the revenue surface.
**ACCEPTANCE.** Live-now cards expose the current lot (thumb + price + "N bids") from the session contract in live mode, not fixture-only; a seller trust mark (rating or tier) renders on hero + dock rows when the backend supplies it; no decorative additions beyond status chrome (anti-AI rule holds).

### F2 — Pinned item is a bid terminal, and the giveaway lives at the *top*

**WHAT.** Whatnot pins exactly one product at the bottom of the viewer — title, image, price; bid or buy direct from the pinned view; starting an auction auto-pins; you can't re-pin mid-auction (S4). Giveaways render an **Enter Giveaway box at the top of the screen** — a deliberately separate zone from commerce at the bottom (S4, S5). TikTok: one pinned product card at a time, re-pin ≈ every 30 s; Product List Pin compresses 3 items + total count into one card when >2 products; the shopping-bag icon bottom-left opens the full grid (S30, S39, S27). Pinning discipline is taught as the #1 operational lever — "a mismatched card is a silent sale killer" (S39).
**WHY.** Single pinned object = zero ambiguity about what's being sold *right now*. Top-of-screen giveaway separates a free/engagement action from a spend action — different psychological frames.
**WHERE divergent.** `LiveLotDock.tsx` (lot card bottom, one-tap bid — aligned) + `LiveProductRail.tsx` (horizontal rail of all queued/sold items — a superset of Whatnot's single pin, closer to eBay's carousel, which is fine). **Missing entirely:** giveaway/entry surface (no giveaway concept in the codebase), flash-sale treatment (no discounted-BIN state on the rail — sold state only, line 141), and the "list pin" compression for long queues (rail scrolls forever).
**SEVERITY.** HIGH for giveaways (universal live-retention mechanic); LOW for list-pin (rail already solves it differently).
**ACCEPTANCE.** If/when giveaways ship: entry affordance occupies top chrome zone (near LIVE badge), distinct grammar from the lot dock; entry state readable at a glance; followers-only / buyer-only variants honored.

### F3 — Bid button anatomy: swipe/commitment gestures, custom + max-bid, pre-bid

**WHAT.** Whatnot: **swipe the Bid button** on mobile (click on web); shows the *next valid bid amount* before committing; `Custom` opens amount entry with **Max Bid ON by default** = proxy auto-bidding up to a ceiling; shipping cost renders under the item title *before* you bid (S1, S2). eBay Live: **swipe the blue Bid slider right**; requires payment + shipping details *before the first bid*; bids final/non-retractable; winner auto-charged (S33). Both support pre-bid: Whatnot pre-bid lives on upcoming-show → shop → Auction tab, and notifies you when your item pins mid-show (S7).
**WHY.** Swipe-to-bid is a deliberate-friction gesture: fast but impossible to fat-finger — it's a purchase commit. Max-bid captures willingness-to-pay without babysitting. Pre-bid converts scheduled shows into guaranteed GMV and fills the opening seconds of every auction. Showing shipping before the bid kills the #1 post-win regret.
**WHERE divergent.** `LiveLotDock.tsx:211-221` — single "Bid £X" button (honest, minimal — aligned with click-to-bid web grammar). `frontend/.../LiveBidSheet.tsx` — fixed increment ladder only; **no custom amount, no max-bid/proxy, no pre-bid** anywhere in the stack. No shipping line on the lot dock (`LiveLotDock.tsx:164-209` shows lot number/title/price/bid-count only). Bid-increment laddering exists (`nextBid`, `minIncrement`) but there's no tiered schedule like Fanatics' $1→$5→$10→$20→$50 bands (S35) — whether the backend's `minIncrement` is flat or tiered should be verified.
**SEVERITY.** HIGH — custom/max bid is table stakes in 2026 live auctions; both leaders shipped it.
**ACCEPTANCE.** Bid sheet offers: next-increment primary action + custom amount + optional max-bid ceiling (labeled "we'll bid up to X for you"); shipping estimate rendered on the lot dock before first bid; pre-bid on queued lots for scheduled/live shows with a notification when the lot pins.

### F4 — Auction clocks: three honest grammars (standard/popcorn, counter-bid reset, sudden death)

**WHAT.** Three shipped models:
- **Whatnot standard:** seller sets duration + *counter-bid time* — a bid inside the final <10 s resets the clock to that counter time (S3). Top sellers run ≤15 s auctions with 5 s counter-bid (Seller Academy).
- **Whatnot/TikTok Sudden Death:** no extension; ends at 00:00/00:01 to the last bidder; **skull 💀 icon next to the clock** (S1, S2, S27).
- **eBay "popcorn" extended:** bid in last 5 s → timer resets to 10 s, looping until silence (S33). TikTok's equivalent: "Extend Auction" resets to preset time on last-second bids (S27).
All three display the current high bid + (eBay) the winning bidder's username above chat (S33). Auctions can't be canceled once started on Whatnot (S3).
**WHY.** Extension mechanics balance urgency vs fairness; sudden-death is the adrenaline variant (higher bid velocity per minute, used for hype moments). Displaying the leader's name converts bidding into public competition — status game, not transaction.
**WHERE divergent.** `LiveLotDock.tsx:37-98` — honest countdown gated on server `closesAt`, anti-snipe documented (30 s window / +30 s / 5-ext cap, mirroring popcorn), "ext N/5" and "final" states, red under the snipe window — **already flagship-grade and ahead of eBay's opacity**. **Missing:** sudden-death variant (no skull/no-ext mode in `liveLotEngine`), leader identity (high-bidder name/handle on the dock — only "You're winning" self-state exists, line 198-202), and a sold/hammer moment celebration.
**SEVERITY.** MEDIUM — core loop is right; sudden-death + leader display are the social-competition layer.
**ACCEPTANCE.** Lot contract supports `suddenDeath` flag → countdown renders distinct icon + "no extensions" copy; high bidder's masked identity shows beside the standing bid; sold state emits a brief hammer/sold treatment in the dock + a chat system line ("sold to @u for £X").

### F5 — Social-proof commerce events in chat

**WHAT.** TikTok renders **"XX is placing an order"** bullet comments on *both* buyer and seller screens during checkout (S39 via ShopLiveX), plus "Someone Just Bought" notifications (S31). eBay shows the high bidder's username above comments continuously (S33). Whatnot injects seller-only buyer-context badges (first-time buyer / repeat buyer — host sees them, viewers don't) (S12).
**WHY.** Visible purchases are the strongest live conversion signal — they convert observers into participants (the "mall effect"). Seller-only buyer badges let hosts reward loyalty publicly without exposing data.
**WHERE divergent.** `LiveChatRail.tsx` renders `kind === 'system'` italic lines (line 77-81) — the channel exists but no purchase/order event types flow to it. `liveRoomTypes.ts` envelope is generic — order events would ride it cleanly. No seller-only badge concept on host side (`HostChatPanel.tsx`, `useHostChatModeration.ts`).
**SEVERITY.** MEDIUM-HIGH — cheapest conversion lever available; pure telemetry + a message kind.
**ACCEPTANCE.** `live.order.placed`-style events render as distinct system lines in `LiveChatRail` (e.g., "🔖 sam bought Lot 4") throttled to avoid spam; host chat optionally carries private buyer-tier badges gated to the host view.

### F6 — Host cockpit = metrics + products + activity, as one instrument panel

**WHAT.** TikTok LIVE Manager (desktop): **metrics panel** (viewers + GMV realtime), **product panel** (bag management, pin, giveaways, flash sales, scripts), **live feed**, **activity panel** (comments + gifts + orders + *performance suggestions* + violations) (S29). Whatnot's 2026 **Live Analytics** (web-only): sales/hour, orders/hour, avg watch time, live-vs-shop revenue split, new-vs-returning viewer mix, viewer historical spend, live charts with 5-min focus, **pop-out to 4-panel** (S12). Whatnot explicitly endorses two-device setups (phone = camera, laptop = controller) and ships **Rehearsal Mode** to practice simulated auctions + pinning (S3).
**WHY.** Hosts make pricing/pacing decisions in seconds; a numbers panel converts "how's it going" into "run another flash sale now." Rehearsal reduces first-show failure — the biggest seller-activation cliff.
**WHERE divergent.** `HostBroadcastConsole/Room` + `HostLotBoard` + `HostChatPanel` cover lots/chat/lifecycle. **Missing:** any live metrics/analytics surface — `HostSummary.tsx` only shows post-show stats and is labeled simulated; `HostViewerPanel` exists but grep shows no GMV/sales/earnings figures; no orders feed; no buyer badges; no rehearsal mode (fixture console's "Simulated" chat is honest but not a rehearsal loop). Mobile `LiveSellerLivePhase` has viewer count + like count + lot panel — closer to TikTok's mobile console than web.
**SEVERITY.** HIGH for seller retention (the side that supplies shows); MEDIUM for launch-readiness.
**ACCEPTANCE.** Host console gains an honest metrics strip (viewers now, orders this show, running sales total — all from real SSE/REST, no fabricated charts); post-show summary reads real totals (the `LiveRoomEndSummary` contract already carries totalViewers/lotsSold/totalSales — wire it into `HostSummary`/`HostBroadcastEnded`); buyer-context badges in host chat if backend supplies them.

### F7 — Moderation: mute/kick/block with restore, plus violation surfacing

**WHAT.** eBay Live sellers can block/remove chats and mute users so their chat isn't visible to others (S33). TikTok's activity panel surfaces violations alongside comments (S29). Whatnot: seller pins products (mods can't pin — authority separation, S4) and co-hosts exist.
**WHERE divergent.** Web `HostChatPanel.tsx` has pin + hide-with-restore (simulated mode) — good grammar. Mobile `LiveSellerLivePhase` has long-press moderation with **mute/unmute/kick enforced server-side** (per header doc). Web live-mode has `useHostChatModeration.ts` but the panel itself lacks mute/kick affordances parity with mobile — divergence between platforms.
**SEVERITY.** MEDIUM.
**ACCEPTANCE.** Web host chat gains mute/kick parity (same server endpoints mobile uses); hidden-message restore already exists — keep it; never expose mod tools to non-hosts.

### F8 — Trust inside the stream: payment gating, finality, protection messaging

**WHAT.** eBay requires payment + shipping details *before* the first live bid and states "all bids are final"; winners are auto-charged (S33). TikTok Countdown Bidding requires **pre-qualification**: accept bidding terms + valid payment on file before entering a bidding LIVE; high-return-rate shoppers can be excluded; auction listings labeled "auction only" so add-to-cart is disabled (S28). Whatnot Buyer Protection is messaged at platform level ("doesn't arrive / damaged / not as described") (S37). Fanatics leads with "industry-leading seller verification" in marketing (S35).
**WHY.** Bids-are-final + pre-qualified payment is what makes instant win → instant charge credible; it's also what makes sellers trust the channel. In-stream reassurance ("You're covered by Buyer Protection") lowers first-bid hesitation for the 43% of live-shopping skeptics (S17).
**WHERE divergent.** `LiveLotDock` has the excellent "How bidding works" contract legend (lines 256-276) — anti-snipe figures stated honestly. **Missing:** any buyer-protection chip/line inside the live surface; bid binding-ness isn't stated at point of action ("Bid £X" commits silently); unknown whether backend gates bids on a stored payment method — verify `placeStreamBid` contract.
**SEVERITY.** MEDIUM-HIGH.
**ACCEPTANCE.** Lot dock carries a one-line trust mark ("Bids are final · covered by Buyer Protection") linking to policy; if backend supports it, first-bid prompts payment-method confirmation once per account; copy states bindingness at the bid button's first use, not in a wall of text.

### F9 — Post-live: replays that still sell, video receipts, clips, missed-show recovery

**WHAT.** eBay: **Video Receipt** — each purchased item links to the exact livestream moment it sold; buyer replays from the order page (S32). Whatnot: sellers get full VODs for 60 days + **video receipts** per sold item; anyone can cut 60-s clips (iOS) that publish to profiles (S8, S9). TikTok: **LIVE Highlights** auto-generates ≤60-s product clips within ~10 min of ending (≥300-view streams), editable, shoppable via product anchors; replays keep the shopping bag live and **pin order determines replay shelf order**; post-live follow-up content within 72 h captures up to 40% of live-attributed revenue; live viewers are 2x likelier to buy within 24 h (S30, S39). Missed-show recovery on Whatnot = follow seller → notified next live; pre-bid notifies when your item pins (S7, S11).
**WHY.** The stream is a 30-min asset; the receipt/highlight system compounds it into weeks of shoppable proof. Receipts are also *dispute-resolution* UX — "here's the moment it was described" preempts "not as described" claims.
**WHERE divergent.** `ReplaysGrid.tsx` + replay mode in `LiveViewerOverlay` (chat read-only, "Replay · N min" badge) — honest baseline exists. **Missing:** video receipts (order → timestamped moment), clip creation, shoppable replay rail (rail could stay interactive in replay — currently replays pass `send=null` but product rail presumably still renders; verify `LiveProductRail` behavior when `status==='ended'` — it reads `useLiveLots(session.id, false)` so likely renders fixture pins only), and "missed it?" recovery (seller's next scheduled show CTA on the ended screen — `LivePlayer` endSummary exists; check whether it surfaces the seller's next show).
**SEVERITY.** MEDIUM.
**ACCEPTANCE.** Replay rail renders purchasable items where unsold (sold states persist); order pages link to replay timestamp when contract supports it; ended screen offers "follow seller / next show / browse replays" recovery path instead of a dead end.

### F10 — Scarcity formats beyond auctions: flash sales, drops, giveaways, breaks

**WHAT.** Whatnot's format stack: Auction / Buy It Now / **Flash Sale** (time-boxed discount, sometimes seconds) / **Giveaway** (free-entry, random winner announced on-stream; variants: followers-only, buyer-appreciation) / **Breaks** (group purchase of sealed product splits; batch spot tools, randomization formats, on-camera-visibility *policy* requirements) (S2, S5, S6, S10). Whatnot **Drops**: marketplace-tab entry drawing — verify phone/payment/address at entry, random entrants win *the right to buy* at a special price, shares earn extra entries (S38). eBay's holiday programming: **$1-start auctions**, "Spin the Wheel", surprise curated drops (S34). TikTok: pre-set Flash Sales with one-click Duplicate mid-stream (S29).
**WHY.** Each format attacks a different hesitation: flash = price-anchored urgency; giveaway = retention/sessions length; drops = lottery-grade FOMO + social distribution mechanics; breaks = community pooling. $1-starts maximize early bid density, which feeds the social-proof loop (F5).
**WHERE divergent.** ThryftVerse live stack = lots (auction) + buy-now pins. No flash-sale state, no giveaway, no drops, no breaks equivalent (not needed for general resale, but the *draw-to-buy* pattern could power hyped drops). `CreateStreamFlow`/schedule exists — scheduled-show → pre-bid/notify chain (F3) is the cheap adjacent win.
**SEVERITY.** MEDIUM — sequencing matters more than breadth; giveaway + flash sale beat breaks for a resale marketplace.
**ACCEPTANCE.** If picked up: flash sale = lot/rail card gets struck price + countdown inheriting the existing `LotCountdown` grammar; giveaway = top-chrome entry (F2) with entry state and public winner announcement as a chat system line.

### F11 — Seller-side loyalty mechanics leak into viewer UX

**WHAT.** Whatnot **Rewards Club** (Aug 2026): seller-configured 5-tier loyalty (Bronze→Diamond), achievements → rewards (coupons, tier-only shows, member badges) (S16). **Premier Shop** badge renders on profiles *and show thumbnails* + boosted discovery (S15). **Points**: 1-in-5 active buyers opens the Points page daily; challenges drive engagement actions (S12). Seller bonuses (Rising/Power/Super) pay cash for cadence (S22).
**WHY.** Loyalty converts single-show buyers into show *habit* — the 100–250x daily-vs-monthly earnings gap (S22) is funded by viewer habit formation. Thumbnail-level trust badging moves trust assessment *before* entry.
**WHERE divergent.** No loyalty/badge system in ThryftVerse live components; `LiveNowCard` has verified-icon support already (line 58-60) — a tier badge could ride the same slot. `YourShowRow` exists for host's own shows.
**SEVERITY.** LOW-MEDIUM — later wave; but badge-on-card is nearly free once a seller-tier field exists.
**ACCEPTANCE.** When seller tier exists on session contract: render badge on live cards + viewer overlay header; no fabricated tiers.

### F12 — Thumbnail/hero grammar: video-forward, status-only chrome

**WHAT.** Whatnot feed tiles = live video preview (S42, S11); TikTok rooms appear as raw feed video (S31). Chrome is minimal: LIVE pill, viewer count, seller @handle + follow. eBay overlays scheduled-time badges on hub cards (S33).
**WHY.** Live commerce sells presence; every pixel of non-video chrome subtracts. Verified: TikTok's teardown praises "clear, single-purpose UI elements" despite density (S31).
**WHERE divergent.** `LiveNowCard.tsx` is already disciplined — badge + viewer count only on media (lines 155-164), copy in flow. `LiveViewerOverlay` top chrome matches mobile grammar. **Note for maintenance:** the temptation to add category chips/badges *on* media will regress this — keep overlay chrome to status only.
**SEVERITY.** LOW (already compliant) — document as a guardrail.
**ACCEPTANCE.** Any future card fields render in the lockup, never on media except live-status.

### F13 — Entry friction and first-60-seconds onboarding

**WHAT.** TikTok pushes live rooms to cold audiences — "the first 30–60 s decide reach" (S39). Whatnot drops require phone + payment + address at entry (S38); eBay requires payment+shipping before first bid (S33); TikTok Countdown Bidding pre-qualifies (S28). eBay notes your username is visible to the room on join (S33) — a transparency/social-pressure cue. Whatnot buyer guidance recommends "watch a few minutes before bidding" — pacing literacy matters (S40).
**WHY.** Requiring payment before participation removes the biggest winner-non-payment failure mode in live auctions and is now industry-standard, not friction.
**WHERE divergent.** ThryftVerse gates chat/follow/bag behind `SignupWall` and bids behind `requireAuth('place_bid')` — aligned at auth layer. Unknown: payment-method gate before bid (see F8). Viewer join = anonymous-allowed (good for lurk-to-fan funnel — TikTok proves cold traffic converts).
**SEVERITY.** MEDIUM (depends on F8 backend check).
**ACCEPTANCE.** Guests can watch + lurk (keep); first bid triggers one-time payment/address completeness check with honest copy; no dark-pattern blocking of the stage itself.

### F14 — Two-device host workflow and web/desktop parity

**WHAT.** Whatnot explicitly documents phone-camera + laptop-controller workflows; auction/breaks management requires desktop (S3, S10). TikTok LIVE Manager is desktop-first (S29). eBay Live Studio + Stream Manager are desktop-only consoles (S32).
**WHY.** Producing (camera) and operating (lots/chat/metrics) are different postures; collapsing them degrades both.
**WHERE divergent.** ThryftVerse already splits correctly — mobile `LiveSellerLivePhase` (broadcast) vs web `HostBroadcastConsole` (operation). Reinforces F6: the web console is the natural home for the metrics panel.
**SEVERITY.** LOW (architecture already right).
**ACCEPTANCE.** Keep split; metrics/orders live on web console; mobile keeps minimal on-air controls.

---

## Prioritized transfer list (max 15)

Ordered by (impact × feasibility × contract-readiness). Items marked **[contract]** need backend work; **[UI]** is frontend-only.

1. **[UI] Custom + max-bid in the bid sheet** (`LiveBidSheet.tsx`, `LiveLotDock.tsx` — needs `placeStreamBid` to accept explicit amounts + optional ceiling; likely contract). Next-increment primary stays; Custom/Max as secondary. *F3*
2. **[contract+UI] Sudden-death lot variant** — engine flag → skull-style marker + "no extensions" copy in `LotCountdown`. *F4*
3. **[contract+UI] Purchase/sold social-proof chat lines** — order events → system lines in `LiveChatRail` + "sold to @u for £X" on the dock; leader handle on standing bid. *F4, F5*
4. **[UI] Shipping + finality line on the lot dock** — shipping estimate under lot title before first bid; "bids are final · Buyer Protection" trust line. *F3, F8*
5. **[UI] High-bidder identity + winner announcement** — masked handle beside standing bid (eBay grammar); winning confirmation state distinct from plain "sold". *F4*
6. **[contract+UI] Host live metrics strip** — viewers/orders/sales-this-show on `HostBroadcastRoom`; wire `LiveRoomEndSummary` into `HostSummary`/`HostBroadcastEnded` (contract fields already exist in `liveRoomTypes.ts:19-23`). *F6*
7. **[UI] Web host moderation parity** — mute/kick on `HostChatPanel` via existing `useHostChatModeration`. *F7*
8. **[contract+UI] Pre-bid on queued lots** — bid-before-run on scheduled-show lots + notification when the lot pins (Whatnot's highest-leverage scheduled-show mechanic). *F3*
9. **[UI] Seller trust badge on live cards** — tier/rating mark on `LiveNowCard` + overlay header when contract supplies it (Premier-Shop-on-thumbnail pattern). *F1, F11*
10. **[contract+UI] Giveaway surface** — top-chrome entry box (separate zone from lot dock), entry states, public winner line. Highest-engagement missing format. *F2, F10*
11. **[contract+UI] Flash-sale state on rail/dock** — struck price + countdown reusing `LotCountdown` grammar. *F10*
12. **[contract+UI] Video receipts** — order → replay timestamp deep-link (both eBay and Whatnot ship this; doubles as dispute defense). *F9*
13. **[UI] Shoppable replay rail** — keep `LiveProductRail` interactive in replay mode for unsold items; ended-screen recovery (next show / follow / replays CTA). *F9*
14. **[UI] Seller-only buyer badges in host chat** — first-time/repeat-buyer marks visible only to host (`HostChatPanel`/`useHostChatModeration` payload). *F5, F6*
15. **[UI] "Remind me" → live-open deep link already exists** — extend to *pre-bid item pinned* notification and "your show is starting" host nudge (reuses `liveReminders` + `?watch=` deep-link infrastructure). *F3, F9*

---

## Watch-outs / non-transfers

- **Do not copy Whatnot's trade dress** (yellow swipe bar, skull emoji styling, specific layouts). Transfer the *mechanics* (gesture-commit bids, no-extension mode, top-zone giveaway), not the visuals.
- **Breaks** are trading-card-specific; skip unless ThryftVerse enters sealed-product categories.
- **NTWRK's failure** warns against celebrity-drop-only programming — keep discovery merchant-led (S24, S25).
- **Instagram** proves platform-native checkout is the moat; in-live purchases must never leave the app/web surface (S26).
- TikTok recommends re-pinning every ~30 s — that's a *host-behavior* norm, not a UI requirement; our "lot on the table" model makes it automatic.
