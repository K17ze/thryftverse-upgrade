# Wave 16 — E-coown report — Co-Own trading surface audit

Scope audited: `web/src/app/co-own/**`, `web/src/components/coown/**` — focused on
`asset/OrderBookPanel.tsx`, `asset/orderbook/BookSide.tsx`, `asset/orderbook/SpreadBand.tsx`,
`asset/TradePanel.tsx` + `trading/useTradeWorkflow.ts`, `asset/TradeLedger.tsx`,
`asset/AssetRestingOrders.tsx`, `asset/useAssetDetailWorkflow.ts`,
`lib/realtime/useCoOwnOrderBookStream.ts` (read-only), `components/trading/useCancelCoOwnOrder.ts` (read-only).

## Audit findings vs. task list

### 1. Row click → autofill limit price + flip to LIMIT — ALREADY WIRED, hardened
Existing chain verified end-to-end: `LevelRow` is a real `<button>`
(`BookSide.tsx:56`) → `onSelect(price, side)` (ask→`buy`, bid→`sell`) →
`OrderBookPanel.onPickLevel` → `useAssetDetailWorkflow.pickLevel` →
`prefill {price, side, seq}` → `useTradeWorkflow` effect
(`useTradeWorkflow.ts:132-139`) sets `side`, `orderType='limit'`,
`limitText=price.toFixed(2)`, `limitTouched=true`. Keyboard parity is native
(Enter/Space on the focused button fires `onClick`); the row aria-label already
announces "Sets limit price".

**Change made:** `pickLevel` no longer opens the composer `Sheet` on viewports
≥768px (`useAssetDetailWorkflow.ts:97-106`). The aside rail is `md:block` — the
panel the pick just filled is already on screen, and popping a duplicate modal
on desktop is the exact behaviour the reference teardowns avoid. Below `md` the
Sheet *is* the composer, so it still opens there. Tailwind default `md`=768px
verified (no custom breakpoints in globals.css).

### 2. Size-change flash on streamed updates — ADDED
`LevelRow` (`BookSide.tsx:40-52,69-79`): a `prevUnits` ref seeded at first
render means the initial snapshot never flashes; any later `units` change on a
persisted row (keyed `${side}-${price}`) triggers a one-shot pulse — instant-on
side-tinted overlay (`bg-coown-up/20` / `bg-coown-down/20`, `pointer-events-none`,
above the depth bar, below the text), held `MOTION.duration.normal` (180ms) then
fading over `MOTION.duration.slower` (400ms) via `transition-opacity`.
- Reduced motion: JS-gated by `useReducedMotion()` (covers OS pref + the app's
  `reduce-motion` class), plus the globals.css `prefers-reduced-motion` squash
  collapses the CSS transition as a backstop. Flash is fully off.
- One `useReducedMotion` subscription hoisted to `BookSide` and passed down —
  not 12 per-row subscriptions.
- Fires on any real size delta reaching the cache (SSE `co-own.book-delta`
  patches via `useCoOwnOrderBookStream.ts:131-157`, guest REST poll, resnapshot).
  React Query structural sharing means unchanged books never re-render → no
  phantom flashes. New levels mount fresh (no flash); removed levels unmount —
  spec only requires size-change flashes.

### 3. Spread + midpoint — ADDED (spread existed, mid was computed but not shown)
`SpreadBand.tsx:63-84`: centre column now renders
`Spread £x · Nbps` / `Mid £y · Last £z` — mid merged onto the last-print line to
keep the band to two meta lines (text budget). Last keeps the tick-rule colour.
aria-label extended with `, mid £y`.

### 4. Open-orders management — VERIFIED, no change needed
`AssetRestingOrders.tsx` renders below the book (`AssetDetailView.tsx:171-177`),
lists `open`/`partially_filled` orders for the asset, and cancels through the
real endpoint: `cancel` → `useCancelCoOwnOrder` → live
`POST /co-own/assets/:assetId/orders/:orderId/cancel` (`coown.ts:689-706`),
which exists in `backend/api/src/routes/coOwn.ts:5297` (owner-checked,
capability-gated, 403s on userId mismatch). Guest/no-user throws
`ApiRequestError` → toasted by the caller. Fixture mode transitions status and
releases book depth/position/1ZE reserve locally. Cancel is two-tap-confirm
("Cancel" → "Cancel order") — kept as-is; it's existing user work and safer for
a destructive action than literal one-click. Live mode invalidates
ORDERS/POSITIONS/BOOK/wallet caches.

### 5. Depth bars / cumulative totals — VERIFIED truthful
`cumulative()` sums units outward from the best price; asks compute on the
ascending (best→worst) array then `cums` is reversed alongside `levels`, so each
displayed row's `cum` is the true cumulative-from-spread. Bar fill =
`cum / maxCum` where `maxCum` is the max of both visible sides — relative depth,
nothing fabricated for missing levels. The "depth capped" marker
(`OrderBookPanel.tsx:108-112`) honestly discloses server-side level limits.

## Files changed
- `web/src/components/coown/asset/orderbook/BookSide.tsx` — flash state per row,
  `useReducedMotion` hoisted to `BookSide`, `reduced` prop on `LevelRow`,
  `MOTION` import, flash overlay span.
- `web/src/components/coown/asset/orderbook/SpreadBand.tsx` — midpoint rendered
  (`Mid £x · Last £y`), aria-label + doc comment updated.
- `web/src/components/coown/asset/useAssetDetailWorkflow.ts` — `pickLevel` opens
  the composer Sheet only below the `md` breakpoint.

## Verification
- `npx tsc --noEmit` (from `web/`) — exit 0, no errors.
- `npx eslint` on all three touched files — clean, no output.

## Honest limitations
- Flash verified statically, not visually — no dev server per brief. The
  mechanics are simple ref/state + CSS transition; the reduced-motion path is
  double-covered (JS gate + global CSS squash).
- `pickLevel` uses `matchMedia('(min-width: 768px)')` — mirrors the `md:block`
  rail; if breakpoints are ever customised this literal must move with them.
- Stale prefill edge: a level picked while the market is paused previews the
  notice panel; if the market unpauses in the same session the stored prefill
  applies on remount. Low-severity, pre-existing semantics of `prefill.seq`.
- Depth flash is per visible row; a level entering/leaving the 6-row window
  remounts and therefore doesn't flash — matches spec (size changes only).

## Integration requests
None — all changes stay inside assigned scope; no shared-file edits needed.
