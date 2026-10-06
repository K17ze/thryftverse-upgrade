# Wave 16 — orchestrator integration notes

## F-inbox integration request — RESOLVED (orchestrator, 2026-10-02)

F report asked for: map the live `context.listing` projection onto
`Conversation.listing` and expose `context.offer.status`/`context.order.status`
for the mobile-parity commerce badge.

Landed:

- `web/src/lib/api/services/chat.ts` — `ApiConversationPayloadFull.context`
  widened to the real wire shape (listing {id,title,price,imageUrl,status,
  sellerId} + offer {status} + order {status}). `attachMarketplaceMeta` now
  hydrates `conversation.listing = {id,title,price,image:imageUrl,
  isSold: status==='sold', sellerId}` in live mode and carries
  `listingStatus`/`offerStatus`/`orderStatus` on the marketplace meta bag
  (statuses are literal-checked against the backend's OFFER/ORDER/LISTING
  status maps — unknown values stay absent, never fabricated).
- `web/src/components/inbox/inboxModel.ts` — `deriveInboxCommerceBadge(c)`
  ported verbatim from mobile `conversationClassification.ts` (order >
  offer > listing terminal; same labels + tones).
- `web/src/components/inbox/ConversationRow.tsx` — the deal chip's suffix
  slot renders the commerce badge label in its tone ("Offer pending",
  "Paid", "Shipped", …); falls back to `Sold`/price exactly as before.
  Badge label added to the row aria-label.

Unlocks in live mode: deal chip, 40px listing thumb, listing-title search,
seller-seat role resolution, and the commerce badge — zero fixture-only
behaviour left on the row.

Verified: `npx tsc --noEmit` exit 0 · `npx eslint` clean on all 3 files.

## Wave-16 task status (orchestrator audit, 2026-10-02)

| Task | Scope | State |
|---|---|---|
| A PDP signals | `components/pdp`, `app/item` | Landed (PdpSignalRow, PdpGallery urgency slot) — no report file |
| B checkout | `components/checkout`, `app/checkout` | Dispatched this wave (agent 2dede4d5) |
| C Vinted filters | closet/bundle/profile | Landed — no report file |
| D Whatnot mechanics | auctions detail | Landed (auctionTiming.ts close-policy) — no report file |
| E co-own | orderbook | Landed + report |
| F inbox | inbox rail | Landed + report; integration resolved above |
| G search | search surface | Dispatched this wave (agent c5f12c01) |
| H sell | sell flow | Landed + report |

A/C/D diffs go through the same adversarial review pass as B/G — they
landed without report files, so review evidence substitutes.

## Close-out (2026-10-02)

- B (checkout) + G (search) dispatched and landed; reports at
  `B-checkout-report.md` / `G-search-report.md`. No blocking integration
  requests (3 optional notes filed).
- F integration resolved above — context.listing + commerce badge wired.
- Verification: `tsc` clean (web + backend) · `eslint` clean · `next build`
  112 routes · route smoke 88/88 · journeys 6/6 · ui-contract 17/17.
- Adversarial review (`adversarial-review.md`): inbox FAIL + 7 other
  findings — ALL 8 fixed and re-verified (I1 order-status honesty,
  I2 listing-less offer/order context, I3 non-public listing statuses,
  M1–M5 signal caps / 1ZE total / Done gating / price-drops chip /
  fixture extension cap).
- Fresh build serving on :3010 — all touched routes 200.

### Residual honest notes

- `resolveConversationsContextBatch` has no test coverage — the rework is
  type-verified only; a serializer test would be a good follow-up.
- B's optional notes: SellField could inject aria-invalid/describedby;
  checkout could go immersive (no tab bar) as a product decision.
- Live mode for the inbox badge needs a real backend to exercise the new
  wire statuses — fixture mode can't produce delivery_failed/returned.

