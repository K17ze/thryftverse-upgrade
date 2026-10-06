# UX3 — My Bids + Auction Create (web)

## Status: done — verify clean

## Files touched (owned scope only)

| File | Change |
|---|---|
| `web/src/components/auctions/MyBidRow.tsx` | Rewritten. Full status grammar, ticking countdown, honest terminal words, payment-aware won rows, real action buttons. |
| `web/src/app/auctions/my-bids/page.tsx` | Shared 1s clock (`useNowTick`) passed to rows; per-tab empty states (distinct icon + one primary CTA: "Browse auctions" / "Discover live"); column header → Item / Status / Your bid / Time left. |
| `web/src/components/auctions/create/AuctionScheduleFields.tsx` | Honest close-time summary ("Closes Tue 7 Oct · 21:30" when scheduled) + anti-sniping explainer line. |
| `web/src/components/auctions/create/AuctionPricingFields.tsx` | Mode-aware increment copy (5% ladder is fixture-only; live = "each new bid must top the last"); quiet buy-now explainer when toggled. |
| `web/src/components/auctions/create/AuctionItemPicker.tsx` | Selected listing gets a brand check badge on media (was border-only). |

`web/src/app/auctions/create/page.tsx`, `useCreateAuctionWorkflow.ts`, `AuctionCommitSection.tsx`, `CreateAuctionPrimitives.tsx` — read, already correct, unchanged.

## My Bids — what changed

- **Time cell is now honest and ticking.** Live rows count down per second (`Ends in 12:34` under an hour via `formatClock`, `Ends in 2h 14m` above it); upcoming → `Starts in`; terminal rows show the real outcome word — `Cancelled`, `Reserve not met`, `Payment expired`, `No bids`, `Ended` — instead of a blanket "Ended". Urgency ramp mirrors the hub chip (warning <1h, danger <5m).
- **Won rows get a payment-aware action.** `Pay now` (solid brand link → auction detail pay flow) renders only when the row can *prove* the hammer is unpaid: server `awaiting_payment`/`second_chance_offered`/`paymentDeadlineAt`, a live `GET /auctions/:id/payment-status` read (`['auction-payment', id]`, 15s staleTime) reporting unpaid/pending/failed, or a fixture win on an unsold listing. Paid wins read quiet `Paid`. Unknown state renders no CTA rather than a guessed one. `Pay within h:mm:ss` deadline countdown shows when `paymentDeadlineAt` is present.
- **Outbid** keeps the "Bid again" recovery action, upgraded from a text link to a compact outlined button (44px hit via invisible ::after pad, `z-[2]` above the stretched row link).
- **Won-on-cancelled guard:** the wire can crown the viewer on a cancelled run; `unpaid` requires `auctionOutcome === 'sold'` so those rows never offer payment.
- Data model, grouping (outbid → winning → active), collapse logic, sort chip, watching grid — all untouched.

## Create flow — what changed

- Existing capability already covered buy-now, reserve (fixture), scheduling, duration. Added honest surface grammar: close-time summary, anti-sniping explainer (true in both modes — server defaults `enabled:true` at `backend/api/src/index.ts:37414`, fixture runtime extends at `auction-queries.ts:952`), buy-now consequence copy, mode-aware increment copy, and a visible selection mark on the picker.
- Reserve stays gated in live mode — honest, see concerns.

## Verify

- `cd web && npx tsc --noEmit` — clean.
- `npx eslint --quiet` on all touched files — clean.

## Concerns / handoffs (lib-owned, not edited per scope)

1. **Reserve wiring gap.** Backend `POST /auctions` now accepts `reservePriceGbp` and `antiSniping` (`backend/api/src/index.ts:37411–37421`), but the web contract is stale: `CreateAuctionServiceInput` (`web/src/lib/api/services/auctions.ts:912`) omits both and its comment claims the schema drops reserve. `useCreateAuction` (`web/src/lib/hooks/auction-queries.ts:1011`) doesn't forward reserve/minIncrement either. Ungating the reserve toggle in live mode is a ~4-line lib change: add `reservePriceGbp?: number` + `antiSniping?` to the service input and forward `input.reservePrice` in the live branch; then drop the `liveMode` gate in `AuctionPricingFields`.
2. **`minIncrementGbp` control omitted.** The route accepts it but the web hook drops it — no control shipped rather than a fake one.
3. **`antiSniping` toggle omitted** for the same reason; surfaced as an honest always-on explainer instead.
4. **My-bids wire drops `lifecycle`/`terminalReason`.** The backend serve (`index.ts:39510`) returns both, but `MyAuctionBidApi` + the `useMyBids` mapping discard them — so live lost rows can't show "Reserve not met"/"Cancelled" terminal words (fixture rows can). Forwarding them would unlock the full honest grammar.
5. **`#bid` anchor** on the outbid "Bid again" link has no landing target in the detail page (pre-existing; harmless deep-link hint).
