# Flagship Gap Analysis — 2026-11-06

Synthesis of five parallel audits (`.flagship/audit-ux-polish.md`, `audit-backend.md`, `audit-security.md`, `audit-human-feel.md`, `audit-robustness.md`) plus waves 1–4 implementation reports. Each audit is evidence-backed with file:line citations.

## Executive verdict

The engineering substrate is **unusually strong** — transactions, idempotency, error boundaries, token systems, contract tests are all real. What keeps it below flagship is **coherence and craft**: the app contains 3–6 parallel implementations of the same grammar (press feedback, skeletons, haptics, durations, empty states), ~40% of screens bypass the design system's interaction layer, i18n is decorative on the highest-traffic surfaces, and copy in places reads generated rather than written.

## P0 — act now

1. **Live Stripe `whsec_` secrets committed** — `backend/api/.env.backup` git-tracked + hardcoded in `scripts/setup-stripe-env.mjs`. Rotate in Stripe dashboard, purge from history, gitignore the file. (security P0 — human action required for rotation)

## P1 — flagship-failing clusters

### A. Interaction grammar fragmentation (ux-polish)
- `AnimatedPressable` 875 uses vs **1,084 raw `<Pressable>`**; creator/ alone has 249 raw vs 1 animated; 422 `({pressed})` instant-opacity snaps; ~160 explicit scale values out-of-band (0.82–0.96 vs token 0.97–0.985).
- **4 shimmer signatures** + ~90 bespoke skeletons; geometry-matched skeletons opt-in only; Co-Own financial screens still use full-screen `ActivityIndicator`.
- **Haptics split-brain**: `useHaptic` (443 files) vs legacy `utils/haptics` (316 sites); `patterns.*` engine used at only 15 sites; `like/purchaseComplete/bidPlaced/outbid/delete/auctionWon` have **zero**; only 5 of 51 RefreshControl screens fire `patterns.refresh()` (violates AGENTS.md contract).
- Shared-element transitions exist but not on browse→PDP money path.

### B. Human-feel / copy (human-feel)
- **Scope incoherence**: marketplace + fractional ownership + 1ZE wallet + ~14 AI-agent screens + CapCut-style editor + live shopping in one app; nav "INVEST"/"TRACK" vs footer "pre-loved fashion".
- **i18n decorative**: 76/181 screens zero `useAppTranslation` (Checkout, Orders, Chat, Verification, Personalisation); non-en locales ~30% key coverage; dead nonsense-MT keys.
- LLM-hype auction copy ("LAUNCH AUCTION DROP", "AUCTION PROTOCOL GUARANTEE"); engineering internals as product copy (raw UUIDs, "this deployment"); demo banners in prod.
- ~~Mojibake~~ — **fixed 2026-11-06** (50 chars in CheckoutScreen + test fixture).

### C. Backend structure (backend)
- `index.ts` = **46,463-line monolith**, ~214 routes + payment/wallet/ledger/checkout state machine.
- **SMS provider fails open**: prod fallback `console.log`s phone+message body (bypasses Pino redaction), returns `success:true`, no Twilio timeout → silent notification loss + PII in logs.
- Contracts cover ~6 domains; ~12/105 mobile services use them; web hand-ports parallel types → 3 drifting type worlds.

### D. Security P1s
- Web tokens in `localStorage`, zero security headers (no CSP/HSTS/XFO at Next layer).
- Rate-limit gaps: password-reset request/confirm, refresh, 2fa/disable, passkey routes (global 140/min only).
- TOTP replayable ±1 window, no attempt counter.

### E. Feature reachability (feature-depth audit)
- CommandPalette unreachable in prod (dev-only trigger, zero i18n); ConversationalSearchScreen orphaned (deep-link only); followers/following search client-side-only (backend lacks `q` param).

## P2 — meaningful quality debt

- No window-size gutter classes (`useBreakpoint` in 7 files vs eBay EBAY-003); web has 3 duration vocabularies; 2 empty-state systems (`EmptyState`×62 vs `FlagshipState`×24).
- Backend: `listing_batch_jobs` idempotency unscoped SELECT→INSERT race; ~89 outbound fetches mostly timeout-less; `/metrics`+`/documentation` fail open without ADMIN_TOKEN; AML trade-limit fields self-editable; OpenAPI covers <1% of routes.
- Robustness: chat sync no request-ordering guard; resilience substrate untested; RealtimeClient gives up after ~50 attempts.
- Creator: page=clip conflation (documented deferred HIGH); side-effects inside setState updaters; god-files (transitionGraph 1679, UploadManager 1629).

## Verified strong — do not regress

Parameterized SQL; SSRF pipeline (DNS pinning); IDOR actor-context preHandler; server-derived pricing; idempotency on all money paths; AppErrorBoundary + ScreenBoundaryLayout on every navigator; unknown-outcome reconciliation; ~95% tokenized spacing/type/motion; icon grammar system; FlagshipState 7-variant contract; geometry-matched skeleton infra; web StateGate/lib-state-copy parity infrastructure; OfflineBanner.

## Prioritized roadmap (impact × effort)

1. **Rotate Stripe secrets + gitignore/purge .env.backup** (P0, human action for rotation)
2. **Press-feedback convergence**: migrate raw Pressable→AnimatedPressable in creator/ + high-traffic surfaces; clamp scale band via token; convert `({pressed})` snaps to springs
3. **Skeleton convergence**: one shimmer signature; migrate ~90 bespoke skeletons to FlagshipState skeleton slots; kill ActivityIndicator on financial screens
4. **Haptics unification**: single vocabulary, wire patterns.* to purchase/bid/like/refresh moments
5. **i18n on money path**: Checkout/Orders/Chat/Verification → useAppTranslation; locale coverage top-up
6. **Copy de-hype**: rewrite auction drop copy, remove dev-changelog/infra-speak, fix plural hacks
7. **Web security headers** (CSP/HSTS/XFO) + token storage review; rate-limit auth endpoints; TOTP attempt counter
8. **SMS fail-open fix**: fail closed or queue+alert; timeout; route through pino
9. **Contract coverage expansion**: extend packages/contracts to orders/offers/chat/profile; delete web hand-ports
10. **index.ts decomposition**: extract route modules incrementally
11. **Shared-element transition on browse→PDP**
12. **Chat sync epoch guard + RealtimeClient never-give-up + substrate tests**

## Method note

Static analysis only — no device/emulator run; all claims file:line-cited. Waves 1–4 already shipped ~3,500+ green tests of feature/token/icon/component work; this audit measures what remains *between* features: coherence, craft, and the last 10% that reads "flagship" vs "generated".
