# Wave 29 · Track C — Product-Truth Audit (web/, Next.js 15.5)

Scope: `web/src` only. Data layer: `lib/api/*` (live), `lib/data/fixtures-*` + `lib/fixtures-*` (demo).
Fixture gating convention: `DATA_MODE` (`lib/api/client.ts:56`), default `fixture`.

**Verdict up front:** the codebase is unusually clean — most surfaces are DATA_MODE-gated,
fixture writes are session-scoped and labelled ("Demo mode — ..." on sell/bulk/earnings/
fulfilment/promotions/storefront, "Fixture mode — conversions are simulated" on wallet,
"Demo" badge on convsearch answers, sign-in walls instead of fake empty lists). The
findings below are the residual edge cases, mostly fixture-leak, not live fabrication.

## 1. Fabrication table

| sev | what it fakes | file:line | user impact |
|---|---|---|---|
| MED | Live-mode autocomplete fallback serves fixture data: on `GET /search/autocomplete` error, pushes `TRENDING_SEARCHES` (hardcoded list 'Adidas Samba', "Levi's", … `components/search/taxonomy.ts:98`) and `POPULAR_BRANDS` (derived from fixture `LISTINGS`, `taxonomy.ts:108`) as `suggestion` rows | `components/layout/useSuggestionOptions.ts:180-186` (rendered unmarked at `components/layout/SearchSuggestions.tsx:134-136`) | In production, a failed autocomplete shows demo-authored terms as if the server suggested them — fixture leak into live |
| MED | Hardcoded price "units from around £54" on the Co-Own education band — a number not traced to any market/asset data | `components/coown/EducationBand.tsx:8` | Static copy asserts a real entry price on a live-capable financial surface; wrong whenever cheapest unit ≠ £54 |
| LOW-MED | Fixture followers/following are fabricated pools — deterministic rotation of unrelated fixture users sized to the profile's advertised count | `components/profile/ConnectionsView.tsx:39-50`, tabs claim real counts at `:195,:201` | Fixture-mode social graph presented as real with no demo marker; "1.2k followers" resolves to arbitrary members |
| LOW-MED | Hardcoded `isOnline: true` presence on fixture conversations renders "Active now" / online dot | `lib/data/fixtures.ts:865`; rendered at `components/inbox/panel/chatSubtitle.tsx:35,46`, `components/inbox/info/DmInfoSection.tsx:83-84`, `components/inbox/ConversationRow.tsx:140` | Presence implies a realtime signal; in fixture mode it's a constant. Live mode is honest (`chat-realtime.ts:607-613`) |
| LOW | Fixture installs show "Running — every action lands in the ledger" for agents that never execute; ledger entries are locally authored (`run-local-*`, `lib/hooks/agents-queries.ts:218-226`) | `components/agents/detail/BotStateRail.tsx:107-117` | Bot builder says "Session agent" (`BotBuilder.tsx:323`) but the detail rail presents an active-automation claim with no demo label |
| LOW | `emailVerified` hardcoded `true` in fixture mode → renders "Verified" against fixture email | `app/profile/edit/page.tsx:361-362,612-616` | Displays a verified-contact claim that was never verified; footer only discloses save scope (`:641`) |
| LOW | `Order #${order.id.slice(-8).toUpperCase()}` — a truncated internal id dressed as an order number | `app/review/[orderId]/page.tsx:289` | slice(-8) artifact presented as a reference number; derived from a real id so recoverable, but reads as an official ref |
| LOW (consistent) | "Luxury items over £150 undergo mandatory multi-point physical verification" — hardcoded ops claim | `components/bag/BagTrustBadges.tsx:53` | Threshold matches `AUTHENTICATION_THRESHOLD_GBP = 150` (`fixtures-commerce.ts:676`) — internally consistent, but the claim is unconditional regardless of whether a verification pipeline backs it |
| LOW | `authenticity.label ?? 'Authenticity Guaranteed'` — invented label fallback when a listing is flagged verified without a label | `components/pdp/PdpPriceBlock.tsx:106-110` | Only renders when `status==='verified'` (data-gated); fallback wording is the platform's strongest claim attached to no evidence |

## 2. Dead-affordance table

| sev | affordance | file:line | what should happen |
|---|---|---|---|
| LOW | No dead links: every static `href="/..."` resolves to an existing `app/` route (≈90 audited incl. `/wallet/*`, `/settings/*`, `/co-own/*`, `/agents/*`) | — | — |
| LOW | No no-op handlers found: feed menus (`FeedItemMenu.tsx:142-162`), PDP overflow (`ListingReportMenu.tsx`), share (`useShare.ts`), offers accept/decline/counter, moodboard share, profile actions all wired | — | — |
| LOW | Wallet Top-up / Convert buttons exist only in fixture mode (`TOP_UP_AVAILABLE = DATA_MODE !== 'live'`) | `components/wallet/WalletView.tsx:38-39,202,223` | Live users silently lose the affordance; acceptable per no-dead-UI policy but worth a "not yet on web" row |
| LOW | Checkout has no explicit guest wall: `useCheckoutWorkflow` reads `user` but never gates; a guest bag can reach `/checkout` and only fails at order-write | `components/checkout/useCheckoutWorkflow.ts:47` | Gate guests before payment-instrument selection, like ConvertView does (`ConvertView.tsx:66-73`) |

## 3. State-coverage matrix

✓ = present (route file or equivalent client gate/StateGate/EmptyState) · ~ = partial/no dedicated file · ✗ = missing

| route | loading | error | empty | offline/degraded |
|---|---|---|---|---|
| /browse | ✓ `browse/loading.tsx` + Suspense skeleton | ~ client `isError`→registry retry (`BrowseClient.tsx:108,178`); no route error.tsx | ✓ `BrowseClient.tsx:220` | ✓ via StateGate domain listings |
| /search | ✓ `search/loading.tsx` | ~ client-side via `RefinedResults.tsx:363-370`; no route error.tsx | ✓ SearchRecovery (never fabricates popular terms in live) | ✓ StateGate |
| /item/[id] | ✓ loading.tsx | ✓ error.tsx | ✓ notFound() → not-found.tsx, no fake PDP | ~ inherits gate; no per-surface offline copy |
| /bag | ✓ loading.tsx + BagSkeleton | ✓ error.tsx | ✓ `bag/page.tsx:44` incl. "resolved to nothing" variant | ~ none found |
| /checkout | ~ no loading.tsx; CheckoutSkeleton inline | ✓ error.tsx + `CheckoutEmptyGate` (load-fail retry, stale-order, empty) | ✓ three honest gates | ~ none found |
| /orders | ✓ loading.tsx | ✓ error.tsx + StateGate domain=orders | ✓ | ✓ StateGate |
| /inbox | ✓ loading.tsx | ✓ error.tsx + StateGate domain=conversations | ✓ EmptyState + guest wall | ✓ StateGate |
| /notifications | ~ no loading.tsx; in-page skeleton | ~ no error.tsx; StateGate `domain="notifications"` (`page.tsx:301-307`) | ✓ per-filter empties | ✓ "You're offline" registry copy |
| /saved | ✓ loading.tsx + ClosetGridSkeleton | ✓ error.tsx + StateGate | ✓ + unresolved-count honesty (`saved/page.tsx:95`) | ✓ StateGate |
| /offers | ✓ loading.tsx + RowSkeleton | ✓ error.tsx | ✓ per-tab empties | ~ unverified |
| /auctions | ✓ loading.tsx (+ [id]/loading) | ~ in-page `isError` (`auctions/page.tsx:50-51,162-176`); [id] has not-found but no error.tsx | ✓ scoped empties incl. watching | ~ |
| /live | ✓ loading.tsx | ✓ error.tsx | ✓ inside LiveView | ~ |
| /profile | ✓ loading.tsx | ✓ error.tsx | ✓ EmptyState + review/listings loading split | ~ |
| /u/[handle] | ✓ loading.tsx | ✓ `u/error.tsx` + StateGate domain=profile (`followers/page.tsx:25-31`) | ✓ "Profile not found" + connections empties | ✓ StateGate |
| /sell | ✓ loading.tsx | ~ no error.tsx; inline errors (`SellTemplates.tsx:159-169`, `SmartSellCard.tsx:104`) | ✓ template empty | ~ |
| /settings | ✓ loading.tsx | ✓ error.tsx | ✓ per-section | ~ |
| /seller-hub | ✓ loading.tsx | ✓ error.tsx + StateGate domain=sellerHub | ✓ | ✓ |
| /help | ~ none — static FAQ | ~ none — no data fetch | ✓ `help/page.tsx:169` search-miss empty | n/a (static) |

## 4. Fixture-leak notes

- **No global demo banner exists.** Disclosure is per-surface and confined to *write* flows
  (auth "Demo mode — nothing is emailed", seller-hub "saved on this device", wallet
  "simulated", live create "viewers… generated locally", convsearch "Demo" badge).
  Read surfaces — feed, browse, PDP, profiles, followers, inbox presence — carry no
  marker that the catalogue is authored. Defensible for design review; a first-time
  viewer cannot distinguish demo from production content.
- Confirmed leak into **live** mode: suggestion dropdown fallback (sec.1, row 1).
- `fixtures-social.ts`, `fixtures-conversationAgents.ts`, `fixtures-agents-memory.ts`
  are consumed by look comments, inbox agent rows, and agents memory — all gated by
  `DATA_MODE` or fixture-only surfaces; no live leakage found.
- `OrderSaleReceiptSection` correctly re-marks simulated receipts `isPreview`
  (`lib/hooks/order-queries.ts:118`) — labelled, not passed off.

## 5. Copy violations

- `app/moodboards/page.tsx:338` — "start your own and share it when it's ready" — only
  borderline hit for the "Start your" pattern; imperative, not filler.
- No "Welcome back", "Here you can", "Discover amazing", "Your journey" in user-facing
  strings. Em-dashes are used inside copy but as sentence punctuation, not marketing
  filler. State-copy registry (`lib/state-copy`) keeps tone consistent.
