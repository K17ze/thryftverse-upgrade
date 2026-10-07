# Wave-38 Track R1 — Backend Defect Repair Report

**Date:** 2026-10-07 · **Scope:** D1 (by-username unreachable), D2 (SSE CORS), D3 (analytics 42846) from `C-report.md` · **Files changed:** `backend/api/src/index.ts`, `backend/api/src/routes/realtime.ts`, `backend/api/src/routes/sellers.ts` · **No commits made.**

All three defects were reproduced live against the `:4000` Docker stack before fixing, then re-verified against a `tsx` dev instance (`node --import tsx src/index.ts`, `PORT=4200`, `DATABASE_URL` → `localhost:5432` postgres, `REDIS_URL` → `localhost:6379`, `NODE_ENV=development`). The `:4000` container still serves old `dist` — the orchestrator rebuilds it.

## D1 — `GET /users/by-username/:username` unreachable — FIXED

**Root cause.** The handler (`routes/users.ts:1620`) is written public but the global `preHandler` gate in `index.ts` 401'd guests (route absent from `isPublicRoute`, `:1468`) and 403'd authed non-admins (`resolveActorUserId`, `:1786`, captured the literal segment `by-username` as a userId and `isUserTargetRoute` didn't exempt it).

**Fix.** Added one branch to `isPublicRoute` (index.ts, inserted after the `/users/:id/profile` public entry, ~`:1597`):

```ts
if (method === 'GET' && /^\/users\/by-username\/[^/]+$/.test(path)) {
  return true;
}
```

Because public routes return early after `optionalAuthenticate`, the actor-context check never runs for this path — the 403 disappears with the same change. Privacy/block semantics stay downstream where they belong (`GET /users/:userId/profile` applies `private_profile` and block predicates after the id resolves). No change to `resolveActorUserId`/`isUserTargetRoute` — real `:userId` params are untouched.

**Evidence (tsx :4200):**
```
guest  GET /api/v1/users/by-username/mariefullery  → 200 {"ok":true,"user":{"id":"seed_u1"}}
authed (seed_u1) same                              → 200
authed (scott/seed_u2 → mariefullery)              → 200
unknown handle                                     → 404 {"ok":false,"error":"User not found"}
regression: authed seed_u1 GET /users/seed_u2/wallet/balances → 403 FORBIDDEN_USER_CONTEXT (auth semantics preserved)
```

## D2 — SSE `GET /api/v1/realtime/stream` missing CORS headers — FIXED

**Root cause.** `registerSseClient` (`lib/realtime.ts:537`) calls `reply.hijack()`, which exits the Fastify lifecycle before the `onSend` hook where `@fastify/cors` (v11, registered at `index.ts:678`) stamps `Access-Control-Allow-Origin`, `-Credentials`, `-Expose-Headers` and `Vary: Origin`. Verified on :4000: `200 text/event-stream` with zero CORS headers → every web fetch-reader (`web/src/lib/hooks/chat-realtime.ts:338` et al.) is blocked. The web client uses `fetch` with a Bearer header (not EventSource/`withCredentials`), but `credentials: true` is configured plugin-side and mirrored regardless — reflected ACAO (never `*`) keeps that combination valid.

**Fix.** New `sseCorsHeaders()` helper in `routes/realtime.ts` (~`:210`) that mirrors the plugin's `addCorsHeaders`/`getAccessControlAllowOriginHeader`/`isRequestOriginAllowed` logic exactly against `config.corsAllowedOrigins` + `config.nodeEnv`:

- allowlist set → ACAO only when the request origin string-equals an entry (`'*'` entry collapses to literal `*`, same as `normalizeCorsOptions`)
- allowlist empty + `NODE_ENV=development` → reflect request origin (plugin `origin: true`)
- allowlist empty + non-dev → emit nothing (plugin `origin: false` early-returns without any CORS headers)
- `Vary: Origin` for every non-static origin option; `Access-Control-Allow-Credentials: true` and `Access-Control-Expose-Headers: X-Request-Id` whenever CORS is enabled — identical to the plugin

Headers are set on `reply.raw` before `registerSseClient` runs (~`:299`). Preflight (`OPTIONS`) is answered by the plugin's wildcard route and never hijacked, so no preflight work was needed. `lib/realtime.ts` untouched — the transport lib stays free of CORS policy.

**Evidence.** Mirror verified byte-for-byte against the plugin on the same instance (reflect branch, `CORS_ALLOWED_ORIGINS=""`):

```
SSE  GET /realtime/stream  Origin: http://localhost:3024 →
  Vary: Origin
  Access-Control-Allow-Origin: http://localhost:3024
  Access-Control-Allow-Credentials: true
  Access-Control-Expose-Headers: X-Request-Id
REST GET /listings (plugin-stamped, same origin) → identical four headers
```

Allowlist branch (instance loaded repo `.env`: `CORS_ALLOWED_ORIGINS=localhost:8083,8082,19006,19000`):

```
Origin: http://localhost:19006       → ACAO: http://localhost:19006 (+ credentials/expose/vary)
Origin: http://evil.example.com      → no ACAO (plugin-parity: disallowed origins get none)
no Origin (non-browser)              → no ACAO, stream still works
stream body                          → real `connected` SSE frame delivered
```

Note: the `:4000` container has **no** `CORS_ALLOWED_ORIGINS` (compose sets only `NODE_ENV=development`) → it runs the reflect branch, which is what the smoke needs for `localhost:3024`.

## D3 — `/sellers/:id/analytics` + `/analytics/daily` 500 (42846) — FIXED

**Root cause.** Postgres `42846`: `cannot cast type interval to date`, raised at `sellers.ts:825` (current-period trend) and `:1220` (daily endpoint). Both did `generate_series($2::date, ($3 - '1 second'::interval)::date, '1 day')` where `$3` is a bound `Date` sent as an **untyped** parameter. In `param - interval`, Postgres resolves the unknown operand by preferring the *known* operand's type → `$3` becomes `interval`, `interval - interval` yields `interval`, and `interval::date` has no cast → 42846. Deterministic parse-time failure on every request, not data-dependent (the smoke's "seeded data" framing was a red herring — it fails on empty data too).

**Fix.** Both sites changed to `($3::date - '1 day'::interval)::date` — the explicit cast pins `$3` to `date` before the subtraction, and the expression is semantically identical to the old intent: `$3` is the exclusive end bound (tomorrow 00:00 UTC), so `end::date − 1 day` = last included calendar day. This is exactly the form the sibling previous-period trend query (`:855`) already used — which is why only two of the three `generate_series` sites failed.

**Evidence:**
```
GET /sellers/seed_u1/analytics?period=30d   → 200, real data
  (totalListings:5, totalViews:105, revenueGbpMinor:19000, completeness:"complete",
   31-row zero-filled trend, funnel, comparison all populated)
GET /sellers/seed_u1/analytics/daily?period=30d → 200, 31 zero-filled day rows
GET ...?period=7d                           → 200
GET ...?startDate=2026-10-01&endDate=2026-10-07 → 200
psql direct run of corrected trend query    → 31 rows returned
```

## Verification summary

- `npx tsc --noEmit` — clean.
- `node --import tsx --test --test-force-exit` on `routes/users.username.test.ts`, `routes/routeRegistration.smoke.test.ts`, `routes/users.postage.test.ts`, `routes/reportSafetyBridge.test.ts`, `__tests__/realtimeAuthorization.test.ts` — **49 tests, 0 fail**.
- Live curls above prove all three endpoints on the patched source.

## Not done / handoff notes

- **Out of scope (web-side):** D3c — `fetchSellerTopPerformers` sends no `period` param → 400 "Either period or both startDate and endDate are required". Confirmed backend behaves per contract (`top-performers?period=30d` would 200); fix belongs in `web/src/lib/api/services/sellerHub.ts:174`.
- **Noise on the tsx instance:** `domain_outbox_drain` background jobs failed with `42P18 could not determine data type of parameter $1` (`lib/domainOutbox.ts:109`) — appears when connected to raw postgres instead of pgbouncer (or a latent separate defect); unrelated to this track, flag for the orchestrator. `search.backend.degraded` logged because meilisearch creds/index prefix differ — cosmetic for this verification.
- **Env quirk:** `tsx`/`esbuild` on this host needed a writable `TMP/TEMP` (`backend/api/.tmp` used, then deleted). Windows %TEMP% writes were being denied.
- `:4000` container still serves the old `dist` — do not curl it for fix confirmation; rebuild via the orchestrator.
