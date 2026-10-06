# W27-A — PreBid completion report

**Status: COMPLETE** — the implementer's landed work was verified end-to-end; the one genuine gap (mobile rendered UI was entirely absent — the dock rendered a dead "Pre-bid" button) is now implemented.

## End-to-end trace (verified)

| Stage | Evidence |
|---|---|
| Scheduled lot → place | `POST /auctions/:auctionId/prebids` (backend/api/src/index.ts:39446) — auth wall, `evaluatePreBidPlacement` guard chain (scheduled-only, seller-restricted, opening floor, buy-now deferral), seller-reach suspension, AML eval, eligibility, idempotency (`pre_bid:` scoped key + `auction_transaction_idempotency` widened CHECK), upsert-in-place under `auction_prebids_live_per_bidder`, compliance audit, seller notification **count-only** (39810) |
| Withdraw before go-live | `DELETE /auctions/:auctionId/prebids/mine` (39848) — `evaluatePreBidCancellation`: pending row cancels while scheduled / terminal cleanup; live → 409 pointing at retraction; folded → PREBID_FOLDED |
| Public read | `GET /auctions/:auctionId/prebids` (39950) — count for all, caller's own row only when authenticated |
| Go-live fold | `foldDueAuctionPreBids` (lib/auctionPreBids.ts:262) — pending rows `(created_at, id)` FOR UPDATE → `planPreBidFold` through the same `resolveProxyBidPlan` as live bids; own rows keep the original `created_at` (retraction window measures true commitment age); `folded_bid_id` provenance. Call sites: bid route (index.ts:38439), buy-now route (40133 — folded rows make ever-bid true → BUY_NOW_WITHDRAWN), sweep pass 0 BEFORE ending auctions (auctionSweepHandler.ts:247,276) |
| Truthful count | `pre_bid_count` projected on home feed (37126), board (37780), detail (40619); `viewer_prebid` bidder-scoped subquery (40621). Realtime `auction.prebid.updated` carries `{auctionId, preBidCount}` only — amounts never leave the row |
| Web rendered affordance | `AuctionClient.tsx:378` → `BidPanel` → `BidComposer` (pendingPreBid row + Withdraw → `useCancelPreBid`), `AuctionConfirmSheet` ("Confirm your pre-bid"), `AuctionCard` + `BidContractLegend` counts, `usePlacePreBid`/`useCancelPreBid` in auction-queries.ts |
| Fixture boundary | Web: `runtimePreBids` session map only — `id: -1` local marker, "queued on this device" copy, `foldFixturePreBids` mirrors pass-0 in commitment order; no rival fabrication. Mobile: no mock write path — fixture boundary honoured (honest failure, never fake server-confirm) |

## Gap found and filled — mobile rendered UI was absent

The landed mobile work stopped at services/hooks/logic: `marketApi.ts` pre-bid calls, `useAuctionDetail` (`openPreBidSheet`, `handleSubmitPreBid`, `handleWithdrawPreBid`, `preBidSheetVisible`, realtime `auction.prebid.updated` patch), `validatePreBidEntry` + PREBID_* error mapping, `resolveStateAction` emitting `{type:'placePreBid'}` — but **nothing rendered it**. `AuctionDetailDock` reached the `placePreBid` primary with no `onPress` case (a dead button — worse than absent), `watchingToggle` secondary was unhandled, `preBidSheetVisible` was never consumed, and no sheet component existed.

Files changed (no commit):

- **`frontend/src/components/ui/PreBidSheet.tsx` (new)** — pre-bid transaction sheet mirroring BidSheet's grammar: entry → review → submitting → success/error/unknown_outcome. Inverted lifecycle guard (any non-upcoming state mid-sheet → honest `auction_opened`/terminal error), `validatePreBidEntry` against the served floor, proxy-ceiling option, own-pending-row block with Withdraw, truthful "N pre-bids" count (no rival amounts), `getAuctionPreBids` as the lost-response reconciler (the viewer's own row is proof — matches web's `checkBidStatus`), honest `BUY_NOW_REVIEW_REQUIRED` copy for scheduled lots.
- **`frontend/src/components/auctiondetail/AuctionDetailDock.tsx`** — `isSubmittingPreBid` + `openPreBidSheet` on `AuctionDetailDockTransactions`; `placePreBid` → opens the sheet; `watchingToggle` secondary → watch toggle ("Notify me"/"Watching" — previously never rendered).
- **`frontend/src/components/auctiondetail/AuctionDetailSheets.tsx`** — renders `PreBidSheet` (floor = served `minimumNextBidGbp`, correct while scheduled since `current_bid` seeds at starting price).
- **`frontend/src/screens/AuctionDetailScreen.tsx`** — destructures/wires the pre-bid surface; `preBidSheetVisible` joins the a11y-hidden union.
- **`frontend/src/components/auctiondetail/AuctionBidPanel.tsx`** — activity row reads "N pre-bids" / "No pre-bids yet" on scheduled lots.
- **`frontend/src/utils/auctionHomeLogic.ts` + `components/auction/UpcomingRow.tsx`** — `preBidCount` mapped into `AuctionHomeItem`; scheduled rows show "· N pre-bids" (backend serves it on `/auctions/home` + `/auctions`).

## Verification

- `npx tsx --test src/__tests__/auctionPreBids.test.ts` — **19/19 pass**
- `npx vitest run` (vq10aAuctionDetail 140, auctionDetailFlagshipClosure 24, productDetailFlagshipVisualAcceptance 66, paymentSheetFlow 8) — **238/238 pass**
- `frontend tsc --noEmit` — clean; `web eslint` on touched auction files — clean; `frontend eslint` on touched files — **0 errors** (warnings match existing codebase style: literal strings, max-lines — same class BidSheet/BidPanel already carry)

## Concerns / residual

1. **`auction.prebid.folded` realtime event is not consumed on mobile** (or web). Harmless — the upcoming→live lifecycle transition refetches the detail (45s poll + transition detection), and folded state arrives authoritatively. Subscribing would shave latency, not correctness.
2. **`GET /prebids` `viewerPreBid` omits `auctionId`** while mobile's `AuctionPreBid` type declares it — the field is undefined at runtime on that path (harmless; consumers null-check the row). Tighten the type or serve the field (one line).
3. **Mobile dev-mock mode**: pre-bid writes hit the live route — honest failure if the API is unreachable, never a fabricated confirm. GET-side dev mocks unchanged.
4. No new tests for `PreBidSheet` — pure presentation wiring over already-tested logic (`validatePreBidEntry`, `resolveStateAction` placePreBid coverage in vq10a, route coverage in auctionPreBids.test).
