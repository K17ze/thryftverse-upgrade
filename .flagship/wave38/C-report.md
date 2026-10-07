# Wave-38 Track C — Live-Mode Verification Report

**Date:** 2026-10-07 · **Mode:** `NEXT_PUBLIC_DATA_MODE=live` · **App:** `web/` (Next.js 15.5.26 dev) on `http://localhost:3024` · **Backend:** Docker stack on `http://localhost:4000` (postgres / redis / meilisearch healthy; seed: 17 listings, 41 users, 14 auctions)

Closes the wave-31-B live-verification debt: first full smoke of the web app against the real backend instead of the bundled fixture dataset.

## Setup

- Live server started with `NEXT_PUBLIC_DATA_MODE=live NEXT_PUBLIC_API_BASE_URL=http://localhost:4000 npx next dev -p 3024` (fixture dev server on :3021 left untouched throughout).
- Seeded entities used: listing `seed_l15` (Chanel Classic Flap), user `mariefullery` (`seed_u1`), auction `a_1786501015189_7203` (settled, on `seed_l4`), moodboard `e9998f8c-f616-4247-9f2b-16b19af5b59c` (private, owned by `seed_u1`).
- Auth: no dev-bypass exists; used the real seeded login — `POST /api/v1/auth/login {email: marie@seed.test, password: seed12345}` (all seed users share `seed12345`, per `backend/api/scripts/seed-dev-data.ts:22`). Session injected into `localStorage['thryftverse.auth.session.v1']` (shape per `web/src/lib/api/http.ts:20-32`) before page scripts run.
- Harness: `web/scripts/live-smoke.mjs` (new) — Playwright @1440×900, per-route HTTP status + console/page errors + ≥400 API calls + body-text snippet + screenshot. Two passes: guest, authed. Raw output: `research/audit-views/wave38-live/results.json`, `smoke-output.txt`.

## Per-route results

### Guest pass

| Route | HTTP | Console errs | API failures | Verdict |
|---|---|---|---|---|
| `/` | 200 | 4×401 noise | `/chat/conversations` 401, `/notifications/unread-count` 401 | OK — real feed renders |
| `/browse` | 200 | 4×401 | same 401 pair | OK — real categories/counts ("10 Women 3 Men 7") |
| `/explore` | 200 | 4×401 | same | OK — departments render |
| `/search?q=vintage` | 200 | 6×401 | 401 pair + `/users/search?q=vintage` 401 | OK-ish — member search fires without a session (D8) |
| `/item/seed_l15` | 200 | 5 | 401 pair + `/co-own/assets/by-listing/seed_l15` 404 | OK — real PDP; co-own 404 = honest "no asset" probe |
| `/auctions` | 200 | 4 | 401 pair | OK — real seeded auctions render |
| `/auctions/a_…7203` | 200 | 4 | 401 pair | OK — real auction detail (Stüssy Tee, @mariefullery) |
| `/live` | 200 | 6 | 401 pair | OK — honest "No shows scheduled" (no seeded sessions) |
| `/live/sess_doesnotexist/replay` | 200 | 4 | 401 pair | OK — honest `not-found` ("This page doesn't exist") |
| `/pulse` | 200 | 4 | 401 pair | OK — real social feed rows |
| `/bag` | 200 | 4 | 401 pair | OK — honest "Your bag is empty" |
| `/saved` | 200 | 4 | 401 pair | OK — honest "No favourites yet" |
| `/wallet` | 200 | 4 | 401 pair | OK — honest "Sign in to see your wallet" |
| `/inbox` | 200 | 4 | 401 pair | OK — honest "Sign in to see your messages" |
| `/seller-hub` | 200 | 4 | 401 pair | Partial — renders "Couldn't load analytics… check connection" for a 401 (see G3) |
| `/u/mariefullery` | 200* | 6×401 | 401 pair + `/users/by-username/mariefullery` 401 + `/sellers//reviews` 401 | **BROKEN** — "Couldn't load this profile" for every user (D1); *server log shows a second GET 500'd during compile (D6) |
| `/moodboard/e999…b59c` | **500** | 2 | — (SSR fetch not browser-visible) | Transient dev-compile artifact — warm retry = 200 with honest "Couldn't load this board" (D6) |
| `/notifications` | 200 | 6 | 401 pair | Partial — "Couldn't load your notifications / check connection" for a 401 (G3) |
| `/orders` | 200 | 4 | 401 pair | OK — honest "Sign in to view your orders" |
| `/sell` | 200 | 5 | 401 pair | OK — sell flow shell renders |
| `/settings` | 200 | 4 | 401 pair | OK — settings shell renders |

### Authed pass (as `seed_u1` / mariefullery)

| Route | HTTP | Console errs | API failures | Verdict |
|---|---|---|---|---|
| `/` | 200 | 5 (SSE CORS) | — | Partial — feed renders; **realtime stream CORS-blocked (D2)** |
| `/browse` | 200 | 6 | 1 | Partial — renders; SSE CORS |
| `/explore` | 200 | 6 | — | Partial — renders; SSE CORS |
| `/search?q=vintage` | 200 | 6 | — | OK — real search; SSE CORS noise |
| `/item/seed_l15` | 200 | 6 | 1 | OK — PDP renders; SSE CORS noise |
| `/auctions` | 200 | 6 | — | OK; SSE CORS noise |
| `/auctions/a_…7203` | 200 | 6 | — | OK — real detail; `auction:a_…` topic also CORS-blocked (D2) |
| `/live` | 200 | 6 | — | OK — honest empty; SSE CORS noise |
| `/live/sess_doesnotexist/replay` | 200 | 6 | — | OK — honest not-found |
| `/pulse` | 200 | 6 | — | OK — real rows; SSE CORS noise |
| `/bag` | 200 | 4 | — | OK — honest empty |
| `/saved` | 200 | 4 | — | OK |
| `/wallet` | 200 | 6 | `/wallets/seed_u1/snapshot` 404; `/users/seed_u1/payout-accounts` 429, `payout-requests` 429, `currency-balances` 429 | Partial — **real £744.80 balance renders** via `/users/:id/wallet/balances`; snapshot row unseeded (gap G4); payout reads rate-limited under parallel load (D5) |
| `/inbox` | 200 | 6 | — | Partial — real conversations render; `chat.user`/`chat.conversation:*` SSE topics CORS-blocked (D2) |
| `/seller-hub` | 200 | 6 | `/users//profile` 400 (empty id, D4); `/sellers/seed_u1/analytics?period=30d` **500 code 42846**, `/analytics/daily` **500 42846**, `/analytics/top-performers` **400 missing `period`** | Partial — shell renders, analytics wall dead (D3a/b/c) |
| `/u/mariefullery` | 200 | 6 | `/users/by-username/mariefullery` **403 FORBIDDEN_USER_CONTEXT**; `/sellers//reviews` 400; seller analytics 500/400 | **BROKEN** — "Couldn't load this profile" even for self (D1 + D3) |
| `/moodboard/e999…b59c` | 200 | 5 | `/users//profile` 400 (empty id, D4) | OK — real private board renders for owner ("Untitled moodboard · Private · 0 items") |
| `/notifications` | 200 | 6 | — | OK — real data ("2 unread · All 48") |
| `/orders` | 200 | 4 | — | OK — real data ("All 3") |
| `/sell` | 200 | 5 | — | OK — sell flow renders |
| `/settings` | 200 | 6 | `/wallets/seed_u1/snapshot` 404 | OK — renders; snapshot gap (G4) |

No hydration errors observed in either pass. No CORS failure on plain REST — only on the SSE endpoint.

## Defects (ranked)

### D1 — `GET /users/by-username/:username` is unreachable → every `/u/*` profile page fails in live mode — **SEVERE**

The route handler exists and is written as public (`backend/api/src/routes/users.ts:1616-1634`), but two global guards in `backend/api/src/index.ts` make it unreachable for everyone except admins:

- Not in `isPublicRoute` (index.ts:1468-1667) → guests get **401**.
- `resolveActorUserId` (index.ts:1780-1789) treats the literal path segment `by-username` as an actor userId, and `isUserTargetRoute` (index.ts:1757-1778) doesn't exempt it → authed non-admin gets **403 FORBIDDEN_USER_CONTEXT** (`code` confirmed on the wire).

Effect: `web/src/lib/api/services/users.ts:132` `fetchUserByUsername` and `web/src/lib/hooks/profile-queries.ts:130` `usePublicProfileByUsername` can never resolve → `/u/<anyone>` renders "Couldn't load this profile" for guests **and** for the profile owner. SSR resolver correctly degrades to `unresolvable` (`web/src/lib/api/server.ts:101-107`), so the failure surfaces as an honest error state rather than a crash — but the entire public profile surface is dead in live mode. Fix belongs in the backend guard lists (add to public routes + user-target exemption).

### D2 — SSE realtime stream is CORS-blocked on every authed page — **HIGH (systemic)**

`registerSseClient` (`backend/api/src/lib/realtime.ts:521-537`) calls `reply.hijack()` after writing headers on `reply.raw`. Hijack bypasses Fastify's `onSend` lifecycle where `@fastify/cors` stamps `Access-Control-Allow-Origin`, so `GET /api/v1/realtime/stream?topics=…` returns `200 text/event-stream` **without ACAO** (verified via curl). Web's fetch-based SSE reader (`web/src/lib/hooks/chat-realtime.ts:338`, `useCoOwnOrderBookStream.ts:198`, `useLiveRoom.ts`, `useHostBroadcast.ts`) is blocked on every page — observed CORS errors for `notifications.user:seed_u1`, `chat.user:seed_u1`, `chat.conversation:*`, `auction:a_…` topics. Result: zero realtime on web in live mode (notifications, inbox, auction ticks all silently dead; UI falls back to polling where implemented). Fix: set the CORS headers explicitly before `hijack()`, or don't hijack.

### D3 — Seller analytics endpoints broken — **HIGH for /seller-hub**

- `GET /api/v1/sellers/seed_u1/analytics?period=30d` → **500, body `{"code":"42846"}`** = Postgres *cannot-cast* error. Same for `/analytics/daily?period=30d`. Backend query bug on seeded data (needs backend log/root-cause — a SQL cast on this seller's rows fails).
- `GET /api/v1/sellers/seed_u1/analytics/top-performers` → **400 "Either period or both startDate and endDate are required"** — `fetchSellerTopPerformers` (`web/src/lib/api/services/sellerHub.ts:174-184`) sends **no `period` param** → wire contract mismatch (web bug).

These errors also leak onto `/u/[username]` (seller trust strip) — compounding D1's damage there.

### D4 — Unguarded empty-id API calls — **MEDIUM (live-mode-only bug class)**

Hooks taking `id: string` with no `enabled` guard fire real requests with an empty path segment when the entity hasn't resolved:

- `/api/v1/users//profile` → 400, on `/moodboard/[id]` (`useMoodboardDetailWorkflow.ts:66` → `useUser(board?.ownerId ?? '')`; `useUser` at `web/src/lib/hooks/queries.ts:180-185` has no `enabled` guard) and on `/seller-hub` (same `useUser('')` pattern — session-id pre-hydration).
- `/api/v1/sellers//reviews` → 401/400 on every `/u/[username]` visit — `useReviews`/`useReviewSummary` (`queries.ts:194-214`, no `enabled` guard) called with `user?.id ?? ''` (`usePublicProfileWorkflow.ts:55-56`).
- Also `useChatPanelWorkflow.tsx:60` (`useUser(conversation?.participantId ?? '')`) and `useCollectionWorkflow.ts:68` share the pattern.

Invisible in fixture mode (local lookups with `''` just return empty) — leaks only in live. Fix: add `enabled: Boolean(id)` to `useUser`, `useReviews`, `useReviewSummary`.

### D5 — Per-user rate limiter trips under normal page load — **MEDIUM/LOW**

Authed `/wallet` logged 429s on `payout-accounts`, `payout-requests`, `currency-balances` — the wallet page's parallel queries exceed `userRateLimitHook` budget (index.ts:1957). Transient (retries succeed — direct curl now returns 200), but a single page view shouldn't trigger 429s. Dev-environment tuning issue; flag for review.

### D6 — Transient SSR 500 during dev compile — **LOW (likely dev-mode artifact, not app bug)**

Guest `GET /moodboard/e999…b59c` returned **HTTP 500** with `SyntaxError: Unexpected end of JSON input` (server log + browser PAGEERR); a second `GET /u/mariefullery` also 500'd. Both occurred exactly while `/moodboard/[id]` and `/_error` were compiling — a first-hit dev-compile interaction, not deterministic: the same URLs returned 200 on every subsequent hit (guest + authed, warm, and even with the API fully down — resolver degrades to `unresolvable` → honest "Couldn't load this board"). `fromLive` (`web/src/lib/api/server.ts:79-89`) swallows all fetch errors, so the throw is outside the resolver — most consistent with the Next dev overlay/manifest read racing a compile. Recommend one `next build && next start` live pass to definitively classify; do not fix code on this evidence.

### D7 — Missing i18n key — **LOW**

Every SSR'd page logs `[i18n] missing key "chrome.header.create" (locale en, en fallback absent)`. Dead key reference in header chrome.

## Live-mode honesty gaps (fixture assumptions leaking)

- **G1 — Guest chrome fires authed queries on every page.** `/chat/conversations` and `/notifications/unread-count` → 401 on all 21 guest routes, plus a 45s poll (`queries.ts:216-232` has no session gate). Harmless but noisy; in fixture mode these return seeded data — live mode should skip when there's no session.
- **G2 — Guest search fires member search.** `/users/search?q=vintage` → 401 (endpoint is auth-only by design). Gate the member-search facet on session presence.
- **G3 — 401 surfaces as "check your connection."** Guest `/seller-hub` → "Couldn't load analytics / We couldn't reach your seller data"; guest `/notifications` → "Couldn't load your notifications. Check your connection and try again."; guest `/moodboard/<private>` → "Couldn't load this board" instead of the private-wall state. These are auth walls misreported as connectivity errors — the states are honest (nothing fabricated) but the *reason* is wrong; an auth-aware branch would render the sign-in gate instead.
- **G4 — Seeded-data gaps (document, not defects):** no live streaming sessions (`/live` correctly renders "No shows scheduled"); no wallet snapshot rows (`/wallets/:id/snapshot` → 404 — wallet page still honest via `/users/:id/wallet/balances` which returned the real £744.80 + £190 pending); no public moodboards (`/moodboards` → `items: []` — the only boards are private); 0 co-own assets on listings (404 probe on PDP is the honest "no asset" answer).
- **G5 — Verified honest where it mattered:** feed, browse counts, explore, PDP, auctions list+detail, pulse, inbox conversations, notifications (48), orders (3), wallet ledger balances, private moodboard for owner — all render real seeded data. `/live/<bad-id>/replay` → proper 404. Auth-gated surfaces gate correctly (`/wallet`, `/inbox`, `/orders` guest → sign-in walls).

## Environment notes

- **The Docker backend went down mid-verification** (~19:50Z, connection refused; `docker ps` couldn't reach the daemon) and auto-recovered ~8 min later (all 8 containers "Up 8 minutes (healthy)" at 19:57Z). Both smoke passes had already completed; no data was lost. The parent should be aware the stack restarted once.
- A pre-existing **wedged `next dev -p 3022`** (PIDs 3644/17976/26964) was already hung before this run (30s+ curl timeouts) — not touched, not mine. Recommend killing it.
- Fixture server on :3021 left running throughout (verified 200 before and after).
- The :3024 live server was killed after the run.

## Screenshots — `research/audit-views/wave38-live/` (42 PNG)

`{guest|authed}-*.png` for every route above, plus `guest-_moodboard_recheck.png` / `authed-_moodboard_recheck.png` (warm re-verification shots after the transient 500). Machine-readable: `results.json`; console log: `smoke-output.txt`.
