# Wave 29 — campaign status

Date: 2026-10-06 · Branch: feat/product-detail-contract-media-device-closure · All uncommitted

## Results (7/7 tracks DONE)

| Track | Outcome |
|---|---|
| A mobile Boost Shop | DONE — mobile ShopBoostSection, all states, 9/9 tests |
| B price histogram | DONE — GET /search/price-histogram + slider bars, 15/15 |
| C vitals reporting | DONE — /admin/metrics/vitals + migration 352 (platform PII-scrub bug fixed), 6/6 |
| D heading order | DONE — 6→0 moderates, tiles aren't headings, triage re-verified |
| E small residuals | DONE — advisory detector 14 + mobile /accessibility link |
| F LiveKit egress | DONE — real LotEgressProvider at lot boundaries, webhook sole clip_url writer, migration 353, 6/6 |
| G tokens package | DONE — packages/tokens self-contained package, byte-identical outputs, CI updated |

## Orchestrator findings + repairs during merge
- globals.css had silently reverted to pre-W27-C state (markers + whole UPX-1
  block gone — app was running without --motion-duration-*/--opacity-state-*/
  --tracking-ratio-*). Restored markers, regenerated regions, drift gate now
  passes for the first time. tracking-label fixed via @utility calc(×1em).
- searchExtended.test.ts promoted-slot selector matched the W28-D boost
  sweep INSERT — fixed discriminator; 7/7.
- auction_prebid emitted but missing from NOTIFICATION_EVENT_TYPES — fixed; 7/7.
- Chip polymorphic spread type error (types bump) — fixed at Link branch.
- B-agent stash/pop incident: stash list verified unchanged, tree intact.
- Detector-13 latent bug noted (stack never pops; advisory only) — deferred.

## Verification (merged tree)
- tsc: backend 0 · web 0 · frontend 0
- anti-patterns: 12/12 enforced clean + advisory-14 live (1 legit hit,
  GroupInfoHero — reported not gated)
- tokens --check: PASS (9 regions + mobile mirror + dist in sync)
- Tests: histogram 15/15 (12+9 across lib/route runs) · vitals 6/6 ·
  egress 6/6 · mobile boost 9/9 · promotions 30/30 · searchExtended 7/7 ·
  notificationContract 7/7
- Migrations pending staging: 346–353 (deploy ordering noted per migration)

## Still open
Egress cloud-upload config (clips need S3-style output for fetchable URLs);
production encoder service + backfill; OATMEAL manual AT pass; combined-
parcel quote model (product decision); size-scoped sale history (variants);
blocking field-perf gate; tokens registry publish.

## R4 hydration-repair closure (this session)

- Route smoke `/auctions/a1` React #418 (SSR↔hydration countdown drift) — **fixed**. Root: `useNowTick` seeds `Date.now()`; every leaf rendering now-derived text was latently mismatched. Applied house `ClientTime` contract (`suppressHydrationWarning`) across ~26 tick-derived text/aria leaves in auctions, livehost, pdp, pulse, poster, replay, look, fulfilment-label, seller-programme, verification. Pinned two unpinned-TZ formatters to UTC (`PdpMarket.soldDate`, `PdpShippingInfo` staleness check). Independent review confirmed strategy + placements, flagged the second pass of missed leaves — all closed.
- Two stale ui-contract assertions repaired (search placeholder copy, touch rail-arrow visibility measurement). Both were contract-side staleness, not product defects.
- Foreign blocker fixed: `checkoutViewModel.sellerCombinedOptIn` `ReadonlyMap|Record` narrowing (parallel session's file, was breaking `tsc`).

**Final gate matrix (this build):** tsc 0 · eslint 0 errors · anti-patterns 12/12 · css-coverage strict 0 missing · build 117 routes · route smoke **89/89, 0 console/page errors** · ui-contract **22/22** · journey all PASS.

Wave 29 tracks T1–T6: complete, reviewed, repaired, verified.
