# Wave 16 — D-auctions report

Scope audited: `web/src/app/auctions/**`, `web/src/app/live/**`, `web/src/components/auctions/**`, `web/src/components/live/**`. `web/src/components/pulse/PulseFeed.tsx` shares no auction mechanics (one marketing copy mention) — read-only, untouched.

## Contract audit (task 1)

**Timer-type / bid-extension fields — partially present, one plumbing gap.**

- The backend fully supports per-auction timing policy: `POST /auctions` accepts `antiSniping {enabled, windowSeconds, extensionSeconds, maxExtensions}` and **defaults it on** (`backend/api/src/index.ts:37414–37421`); the bid route applies it transactionally (`index.ts:38115–38144`); the **detail serve emits `antiSniping` + `extensionCount`** on the auction payload (`index.ts:39114–39122`).
- The **board list serve does not emit either field** (`index.ts:37220–37292`) — per-card per-auction indicators cannot be honest yet.
- The web mapper **drops both fields**: `MarketAuctionDetailApi` declares `extensionCount` but `mapAuction` (`web/src/lib/api/services/auctions.ts:62`) never copies it or `antiSniping` onto `AuctionMarketItem` (`web/src/lib/contracts/auction.ts` has neither field). These files are outside my edit scope — see Integration requests.
- What IS honest today: the fixture runtime genuinely extends `endsAt` on late bids (`web/src/lib/hooks/auction-queries.ts:956`, `runtimeEnds`), and the contract's `ANTI_SNIPING_WINDOW_MS`/`EXTENSION_MS` constants match the server's defaults.

**What I implemented (in scope):** new module `web/src/components/auctions/auctionTiming.ts` — `resolveClosePolicy`/`bidExtendsClose`/`closePolicyCopy` read `antiSniping` + `extensionCount` **defensively** off the item (structural optional read, so they light up the moment the mapper carries them — no further UI work needed). Resolution: `enabled:false` → `fixed` (sudden-death grammar: "Ends exactly on time — bids can't extend the close" — plain copy, no 💀 equivalent exists in the `Icon` set); `enabled:true` → real wire window/step/cap; absent → the platform-default constants (true in fixture, default-on in live). A spent `maxExtensions` cap switches copy to "The extension limit is reached — this auction ends on time." instead of promising time that won't come.

Wired into:
- `BidPanel.tsx` — the close-policy meta line now renders `closePolicyCopy(auction)` (per-auction numbers when present); the success toast claims "end extended" **only when `bidExtendsClose` returns true**, using the resolved step and the skew-corrected `auction.msToEnd` (was: unconditional claim whenever inside the constant window, which would lie on opted-out or cap-exhausted auctions).
- `AuctionConfirmSheet.tsx` — the "your bid extends the close" line is gated the same way; a `fixed` close gets the honest "ends exactly on time" line instead.

## Task 2 — next-bid clarity

Already strong, verified: `BidPanel` shows `Next bid £X` in the price lockup (server `minimumNextBidGbp` wins over the local +5% rule via `minNextBid`), the submit reads `Place bid · £X`/`Bid £X`, the ladder offers quick increments, and "Set maximum bid" is the real proxy path (sent as `maxBidGbp` to the second-price resolver; honest "automatic bidding up to your max" copy; the ledger tags `isAuto` rows "Automatic"). Touched: `BidComposer.tsx` — placeholders now render grouped amounts ("1,250") instead of raw `String(minimum)`, and the bid input's `aria-label` states the minimum so the next valid amount is known before commit for SR users.

## Task 3 — pre-bid on upcoming lots

**Not supported — skipped.** The bid route hard-409s `AUCTION_NOT_STARTED` (`index.ts:37882`) and the fixture runtime throws the same rejection (`auction-queries.ts:916`). No affordance added; the existing honest grammar stands — upcoming lots show "Bidding opens when the auction goes live" + the watch toggle as the pre-commitment path.

## Task 4 — endgame UX

- Final-seconds urgency already exists and is restrained: `AuctionCountdownClock` escalates weight+color only (warning <1h, danger+bold <5m), chips share `countdownUrgency`, `MyBidRow` mirrors the same ramp, `role="timer"` + minute-granularity `aria-live` are in place. No flashing chrome added.
- Outbid re-bid paths verified: composer status banner ("You've been outbid"), hub `AuctionAttentionStrip` (kind `outbid` → "Bid again" deep-link to `#bid`), `MyBidRow` "Bid again" CTA.

## Task 5 — touch targets

- `AuctionWatchButton` already `h-11 w-11` on all variants (card media, rows, detail rail) — compliant.
- Fixed: `LiveLotDock` bid button `h-9` → `h-11` (was 36px; space allows — dock row is 56px media).
- Fixed: `AuctionAttentionStrip` CTA `py-2` (~36px) → `min-h-11` inline-flex.
- Fixed: `AuctionResultRow` "Complete order" link gets `after:-inset-1.5` expansion (~44px effective, same grammar as `MyBidRow`).

## Live surfaces

`LiveLotDock.tsx`: lot countdown now takes the mapped `extensionCount` — visible `· ext n×` once extensions land and `· final` at the engine cap; `role="timer"` + `aria-label` declare the fixed engine policy (30s window / +30s / ×5 — `backend/api/src/routes/liveLotEngine.ts:126–128`, not per-show configurable, so stating it is honest). The post-bid `result.lot` (which carries the pushed-out `closesAt`) now patches the `live-current-lot` cache for same-frame countdown resync instead of waiting on the 2.5s poll.

## Preserved user work

`liveSort` ('ending'|'bids') state and sort controls in `useAuctionsHubWorkflow.ts:77,107` / `AuctionsFilterSortBar.tsx` / `auctions/page.tsx` — untouched and still wired verbatim.

## Verification

- `cd web && npx tsc --noEmit` — exit 0, no output (run twice, incl. after final edits).
- `npx eslint` on all touched files — exit 0, clean.

## Honest limitations

- `antiSniping`/`extensionCount` never reach components today (mapper drops them; board doesn't emit them), so until Integration request #1 lands, every auction resolves `mode:'default'` — correct for fixtures and for default-on live auctions, but a seller opt-out created via another client would still read as extending. Once mapped, the same components go per-auction precise with no further changes.
- Per-card sudden-death/extension markers were deliberately not added: the board serve carries no timing fields, so any card-level indicator would be fabricated.
- Live lot countdown extension copy relies on the engine's documented fixed constants (mirrored locally in LiveLotDock); if the engine policy changes, the web copy must be updated — the wire has no per-lot policy field.

## Integration requests (shared/out-of-scope files — do not edit myself)

1. **`web/src/lib/contracts/auction.ts`** — add to `AuctionMarketItem`:
   ```ts
   /** Server anti-sniping config — detail serve only (index.ts:39117). */
   antiSniping?: { enabled: boolean; windowSeconds?: number | null; extensionSeconds?: number | null; maxExtensions?: number | null } | null;
   /** Anti-sniping extensions applied so far — detail serve only. */
   extensionCount?: number;
   ```
   **`web/src/lib/api/services/auctions.ts`** — declare `antiSniping?: {enabled?: boolean; windowSeconds?: number|null; extensionSeconds?: number|null; maxExtensions?: number|null} | null` on `MarketAuctionDetailApi` and map both fields in `mapAuction` (normalise `enabled` via `=== true` or a null→undefined pass-through consistent with existing conventions). This activates the per-auction copy in `auctionTiming.ts` automatically.
2. **Backend (optional, not blocking):** board list (`GET /auctions`, index.ts:37220+) could emit `antiSniping.enabled` cheaply — would enable an honest per-card sudden-death marker; currently omitted by design.

## Files changed

- `web/src/components/auctions/auctionTiming.ts` — NEW (close-policy resolver + copy).
- `web/src/components/auctions/BidPanel.tsx` — policy line + gated extension toast.
- `web/src/components/auctions/AuctionConfirmSheet.tsx` — gated extension copy + fixed-close line.
- `web/src/components/auctions/BidComposer.tsx` — formatted next-bid placeholder + min-bid aria-label.
- `web/src/components/auctions/AuctionAttentionStrip.tsx` — 44px CTA.
- `web/src/components/auctions/AuctionRows.tsx` — 44px effective "Complete order" target.
- `web/src/components/live/LiveLotDock.tsx` — extension-aware countdown (aria + marker), instant closesAt resync, 44px bid button.
