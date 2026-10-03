# Wave 16 research ledger — 2026-10-02

Fresh live research driving this wave. Prior corpus: `.flagship/research-marketplace-benchmarks-2026-10-02.md`, `.flagship/research-component-teardown-2026-10.md`.

## Sources and claims

| Source (retrieved 2026-10-02) | Class | Claim used |
|---|---|---|
| arxiv.org/pdf/2510.01198 — eBay VI signal assignment (A/B tested) | PRIMARY/research | Urgency signal sits OVER image panel; Conversational signals sit BELOW engagement buttons; 1–2 signals per placement; lift in purchase rate/GMB |
| innovation.ebayinc.com VI modernization story | PRIMARY | VI page = 250M views/day; content organized by buyer-importance hierarchy |
| help.whatnot.com bidding + auctions articles | PRIMARY docs | Two clock types (Standard extends on late bid / Sudden Death 💀); next-valid-bid shown before commit; Custom→Max Bid default auto-bids up to cap; Pre-Bid on upcoming items; outbid/win notifications |
| medium.com/@matilda.lamberts Vinted case study (Jul 2025) | SECONDARY (guerrilla tests + Reddit) | Seller pages lack size/condition filters; bundle creation has ZERO filters — our edge opportunity |
| rebeccafitzer.com Vinted Profile vision | SECONDARY (ex-Vinted designer) | Profile became catch-all; seller actions must stay above fold; buyers landing on empty wardrobe need their own path |
| ixd.prattsi.org Depop web critique | SECONDARY | Depop desktop leads with My Likes/Suggested/Recently-viewed/Shop-by-style rows |
| medium.com/depop-design search redesign | PRIMARY (Depop design blog) | Bigger imagery in results; save/like ease prioritized; seller photography spotlighted |
| github.com/getia-md Depop IA | SECONDARY | Depop web IA map: Explore tabs (For You/Trending/Edits/Top sellers), filter bar grammar |
| baymard.com perceived-security + accordion + review-order articles | PRIMARY research | Payment-field visual encapsulation ↑ perceived security (distinct style used only there); 68% of sites force back-nav to edit at review — collapse to VALUE summaries instead; review ≠ confirmation |
| polymarket docs (orderbook) + poks.trade market anatomy + avark teardown | PRIMARY + SECONDARY | Book row click → autofill limit price + LIMIT mode; yellow flash on level size change; open orders below book w/ cancel; bid/ask spread + midpoint; depth bars; card-first discovery for novices |
| help.etsy.com create listing + sellercentre.ebay listing guidance | PRIMARY docs | Photo count guidance (eBay 3–12), resolution/framing feedback at upload, category-from-title suggestion, comparable-pricing guidance, save-draft |
| medium.com/design-bootcamp Vinted messaging critique | SECONDARY (power-user) | Inbox failure modes: no filter/sort, no labels, no deal separation, no unread triage |
| pinterest-eng module relevance blog | PRIMARY eng blog | Module fatiguing (already implemented wave 15) |

## Implementation mapping

| Research | Agent | Acceptance |
|---|---|---|
| eBay VI signal placements | A | Urgency over media + conversational below CTAs, real fields only |
| Baymard review/payment | B | Completed steps show value summaries + inline edit; distinct payment encapsulation; review ≠ confirmation |
| Vinted seller-page filter gap | C | Size/condition/category filters on /u/[username] closet AND bundle builder w/ honest counts; sticky collapsed header |
| Whatnot clock/bid mechanics | D | Honest timer-type indication (contract-driven), next-bid clarity, pre-bid if supported, endgame urgency |
| Polymarket order book | E | Row click → limit autofill; size-change flash (reduced-motion off); spread/midpoint; open orders + cancel |
| Vinted inbox critique | F | Unread filter, role segments if contract allows, list-level actions on real endpoints only |
| eBay/Baymard search integrity | G | Three distinct empty states; removable applied-filter chips; aria-pressed; race guard; saved-search round-trip |
| Etsy/eBay listing guidance | H | Photo guidance at upload, category suggestion, comparable pricing hint, honest autosave state |

## Exclusions (user vetoes / prior decisions)

- No Lottie/confetti/decorative animation primitives (user veto).
- No fabricated signals: contract-missing data means no signal rendered.
- Standalone poster highlight/archive feature retained (separate product surface).
