# Wave 16 — adversarial review (agent 053d15a3) + fix resolution

Reviewed: full 52-file wave-16 diff (`.flagship/wave16/review-diff.patch`)
plus untracked `PdpSignalRow.tsx`, `ClosetFilterControls.tsx`,
`auctionTiming.ts`, `SearchAuctionRail.tsx`. Inbox pipeline traced
end-to-end: backend `chat.ts` → `offerChatCards.ts`/`orderChatCards.ts` →
`services/chat.ts` → `inboxModel.ts` → `ConversationRow.tsx`.

## Verdicts (pre-fix)

| Surface | Verdict |
|---|---|
| PDP signals | PASS-WITH-MINORS |
| Checkout | PASS-WITH-MINORS |
| Closet & bundle filters | PASS-WITH-MINORS |
| Auction timing | PASS-WITH-MINORS |
| Inbox | FAIL |
| Search | PASS |
| Co-own (light) | PASS |
| Sell (light) | PASS |

## Findings & resolution

### Important — all 3 fixed by orchestrator

**I1. Legal order statuses collapsed to "Order placed"** — FIXED
`ORDER_STATUS_MAP` (backend `chat.ts`) now maps `delivery_failed`,
`returned`, `refunding` to truthful wire statuses (union extended); the
`?? 'pending'` fallback is gone — an unmapped status omits the order
context rather than mislabelling it. Web `orderStatus` union +
`deriveInboxCommerceBadge` gained "Delivery issue"/"Returned"/"Refunding".

**I2. Offer/order context dropped when listing unresolvable** — FIXED
`resolveConversationsContextBatch` no longer `continue`s on a missing
listing row — offer/order/protection emit independently (covers offers
negotiated in generic DMs via `resolveOfferConversationId` fallback and
orders on deleted listings). `ConversationRow` renders the commerce badge
chip without a listing title when needed.

**I3. `risk_pending`/`draft` listings presented as active** — FIXED
`mapListingStatus` + wire union + web union extended; badges read
"Unavailable"/"Under review" (neutral) instead of a normal price chip.

### Minor — all 5 fixed by orchestrator

- **M1** PDP signal caps: `demand.slice(0,3)` → `(0,2)`; `PdpSignalRow`
  renders ≤2 (postage + strongest policy; protection stays in
  PdpShippingInfo).
- **M2** Mobile commit bar "Total" renders `formatIze(onezeRequired) 1ZE`
  when `useOneze` — one bar, one currency.
- **M3** PaymentPicker Done gated on the same `selectedChargeable ||
  walletComplete` predicate as collapse — no more no-op Done → focus lost
  to `<body>`; dead `hasSelection` removed.
- **M4** Closet chips row gains a removable "Price drops" chip — the
  rail-selected constraint is no longer invisible in the overview.
- **M5** Fixture `placeBid` tracks `runtimeExtCount` and stops extending
  at the server default (10); rollback restores the counter.

## Verified-as-correct (reviewer-confirmed, no findings)

PDP urgency slot honesty (self-nulling deadline chip, 'No returns' never
a benefit); checkout summary collapse + adjacent edit + payment
encapsulation + error focus/scroll + roving tabindex; closet facet
derivation from unfiltered pool + honest bundle counts + sticky offsets;
auction close-policy modes (extends/fixed/default) + server-side cap;
search URL-canonical filters + chip order + aria + focus handoff +
distinct empty states + saved-search guard; inbox badge precedence +
`?tab=` two-way sync via `lastParam`; co-own prefill/flash/spread; sell
count-only photo guidance + honest comps + real autosave latch.

## Post-fix verification

- `npx tsc --noEmit` — clean in `backend/api` AND `web/`
- `npx eslint` — clean on all touched files
- No backend test covers `resolveConversationsContextBatch` (honest
  limitation — the change is type-verified, not test-verified)
