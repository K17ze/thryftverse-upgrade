# Wave 38 — CLOSED

Docker-unblocked wave: backend contracts + live-mode verification +
defect repair + container rebuild. 31-B debt fully paid.

## Commits

| Commit | What |
|---|---|
| `eaf2ff5d` | Live contracts: real proxy/max-bid engine on lots (mig 358), host rating/tier on rooms, lot postage frozen at schedule (mig 359). 69+56 tests |
| `a72bfd9c` | Live smoke: 21 routes × guest+authed against real backend — found D1/D2 severe + D3/D4 + honesty gaps |
| `aa044bc6` | Listing projections: bidCount/currentBidGbp/auctionEndsAt/shippingPayer on every list payload; ending_soon + seller_id ambiguity bugfixes |
| `470b566f` | Web hygiene: id-gated+session-gated queries, top-performers period, guest sign-in walls, honest 401/403 states |
| `dc4df272` | Backend repairs: by-username public route, SSE CORS on hijack, analytics 42846 cast |

## Verified on rebuilt container (:4000, new image)

- `GET /listings` emits bidCount/currentBidGbp/auctionEndsAt/shippingPayer — real values (seed_l8: 4 bids £340)
- `GET /users/by-username/thryftverse_user` → 200 guest (`{"id":"u1"}`) — **every /u/<user> page now works live**
- `GET /realtime/stream` returns `access-control-allow-origin` + credentials on the hijacked SSE response — **web realtime unblocked**
- Analytics 30d/7d/custom + /daily → 200 (verified on tsx pre-rebuild)

## Previously closed debt now discharged

- 31-B migrations 346–357: all applied (verified in schema_migrations)
- 31-B live-mode smoke: 21 routes, evidence in `.flagship/wave38/C-report.md`
- Wave-37 contract-gated items now unblocked: max-bid UI, host trust badge, lot postage line — the web components 37-E built read these fields

## Residuals

- `domain_outbox_drain` fails `42P18` on tsx instance (lib/domainOutbox.ts:109) — latent, needs a look
- Masked bidder handle (name join on bid rows)
- `live_outbid` push notification (event carries outbidUserId; queueUserNotification injected — small wire-up)
- Bid-history route absent — `is_auto` rows not surfaced to clients
- Same-bidder ceiling-only re-arm (eBay affordance — contract decision)
- Docker stack restarted once mid-run (recovered, no data loss)
