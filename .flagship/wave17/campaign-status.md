# Wave 17 — enforcement-gap wave (audit-driven)

Source: `research/uiux-quality-gap-audit-web-2026-10-02.md` (code-measured audit).
Verification of audit claims done by orchestrator before dispatch — 4 headline claims rebutted (coown useQuery=0, masonry CLS, 1-metadata, namespace-wipe-mechanism). Dispatched 8 parallel agents on the *verified* gaps only.

## Landed

| Agent | Scope | Result |
|---|---|---|
| A | Route boundaries + StateGate | error.tsx 5→**28**, loading.tsx 17→**28**, not-found.tsx 2→**6**; StateGate adopted on ~20 route bodies; **global-error.tsx self-themed** (dark/light, inline critical CSS — Next global-error renders no global styles) |
| B | Money truth | New `flagship/UnknownOutcomeState` + `useTimeoutRef`; **'unknown' outcome wired into 9 money workflows** (checkout payment, send, withdraw, convert, exchange, trade, bid, buy-panel, auction-create) — distinguishing signal `isOutcomeAmbiguous` (network/5xx = ambiguous; 4xx/offline-gate = definitive); offers a11y 0→wired; wallet timers converted to tracked refs |
| C | Propagation | Per-family `refetchOnWindowFocus` via `setQueryDefaults` (listings/orders/inbox/coown/wallet families); coupled-invalidation audit → **12 fixes** (sell publish had zero; order-detail prefix-match bug); `useFollows`→QueryClient bridge; `web-vitals@6.2.2` wired (dev console / honest prod no-op — no ingestion contract exists) |
| D | Token grammar | Tailwind default namespaces wiped (`--radius-*/--text-*/--container-*: initial`) + compile-verified kill audit; `--radius-rail/xxl/full` mapped; `text-wordmark` tokens; all `text-[Npx]` px literals = **0 repo-wide**; `stroke="#fff"` literal killed; zero real default-ns utility usages remain |
| E | Media + alt | `listingTileAlt()` generator (Vinted pattern: title·brand·condition·size·price) feeding tile img alt + aria-labels; 8 raw `<img>` → AppImage (create/verification/orders/review/report); reduced-motion on TileVideo autoplay + home rails |
| F | Creator surfaces | Galleria proven live (audit wrong — page-level useQuery; archive honestly omitted live, no endpoint); poster hold-timer leaks fixed; moodboard 5 eslint warnings→0 + real error/retry states on 3 sheets; ~13 sub-44px targets → 44px; editorial-hero token for 56px galleria title |
| G | Settings + agents | Settings arbitrary values **48→3** via extended SettingsRow (icon/subtitle-wrap/static-row); agents audit claim stale — all 7 routes already real contract data with state matrices; profile page 352→280 orchestrator (OwnerBoardsPanel extracted); pulse/creator-analytics/charts verified clean |
| H | Comms + live | Inbox proven Query+SSE (audit's effect-polling claim wrong); live/livehost duplicate hand-rolled SSE pumps → shared `useChatRealtime` (single conn, seq watermarks, onResync); `AVATAR_PALETTE` system-owned in tokens.ts (mobile hue-ramp port); badge spec §35.6 on ConversationRow+MobileTabBar; role=log aria-live explicit; livehost timer leaks + reduced-motion gates |

## Orchestrator integration fixes

- `useChatOfferActions` accept path now invalidates the coupled families `/offers` already did (`listing`, `listings`, `feed`, `my-listings`, `listing-offer`) — accepted offer = sold listing propagates to PDP/search/inventory.
- `CountBadge` cap `9+` → `99+` (spec parity).
- D deferred: `--container-*` partial wipe (256 `max-w-*` sites need a migration wave — compat keys re-declared for used sizes only); `tracking-[0.08em]`×125 is the emergent label convention — left as-is, consistent idiom.

## Gates

- `npx tsc --noEmit` — 0
- `npx eslint src --quiet` — 0 errors, 0 warnings (MoodboardViewArea pre-existing warnings also cleared by F)
- `next build` — clean, all routes generated
- Route smoke — 30/30 → 200
- Functional QA (`.flagship/wave17/w17-verify.js`) — 10/10 pass, 0 console errors

## Deferred (honest)

- `cacheComponents`/PPR — Next 16 feature; pinned 15.5.26. Revisit on version bump.
- Fixture remotePatterns + in-component DATA_MODE branches — sanctioned dual-mode architecture, not removed by design.
- Per-row typing dots in inbox list (needs conversation-keyed typing store — real parity gap, future wave).
- `--container-*` full wipe — 256-site migration, separate wave.
- Spam tier in Requests — no contract field; not fabricated.
- Vitals ingestion endpoint — dev-console only until a telemetry contract exists.

Branch: feat/product-detail-contract-media-device-closure · BASE 7aa4e527 · all work uncommitted per campaign convention.
