# Parity matrix — ThryftVerse webapp UI/UX vs eBay / Depop / Pinterest (+ adjacent set)

**Built from:** `.flagship/uiux-parity-2026-10/rubric.md` axes; evidence files 01–05 in this directory; five-agent code audit + deterministic token sweep dated 2026-10-05 (ledger: `.flagship/uiux-parity-2026-10/parity-audit-2026-10-05.md`); wave-25/26/27 implementation results (`.flagship/wave25/`, `.flagship/wave26/`, `.flagship/wave27/`).

**Scoring:** 0 absent · 1 ad-hoc · 2 defined · 3 managed (tooling/CI-enforced) · 4 flagship (beats best competitor, field evidence). 3+ requires evidence, not intent.

**Headline:** parity is **not** 100%. ~178 requirements audited: ~98 DONE, ~128 PARTIAL, ~55 MISSING as of the audit. Wave 25 closed the highest-leverage subset (see "Wave-25 deltas" below). Most remaining PARTIALs are deliberate documented divergences, not defects.

| # | Axis | Us | Best | Gap | Capability that closes it | Evidence | Confidence |
|---|---|---|---|---|---|---|---|
| A | Discovery & IA | 3 | 4 (Pinterest) | Masonry solver is grid-flow+ResizeObserver, not DAG; minCols 2 vs 3; authored-band composition exists | DAG placement + whitespace instrumentation; per-grid-size span map | 04, `useMasonryColumns.ts`, `MasonryBand.tsx` | high |
| B | Visual craft & anti-AI | 3 | 4 | Now CI-enforced: 11 detectors (radius/shadow/motion/hex/aspect/blur/tabindex/title). Field visual evidence thin | Percy-class visual regression | 01, `anti-patterns.mjs`, ci-gates web job (W25-F) | high |
| C | PDP & buy box | 3 | 4 (eBay) | Buy panel, signal rows, gallery a11y, streaming done; per-listing bid/ask/sale book shipped (W27-B — no SKU entities, aggregate book honestly scoped down); no size-scoped history | Size-scoped sale history needs variant entities | 02, `ItemClient.tsx`, `PdpMarket.tsx`, `listingMarket.ts` | high |
| D | Search & facets | 3 | 4 (eBay) | Meili+FTS+cache+promoted quarantine+honest counts+on-sale facet (W25-D); bookmarkable `?page=N` pager (W26-F); MIND chips-combobox (W26-D); dual-thumb price slider (W28-B) + real histogram buckets (W29-B: `GET /search/price-histogram`, integer-pence ≤30 buckets, same filter grammar, SWR cache, honest empty domain) | — | 02, `RangeSlider.tsx`, `PriceRangeField.tsx`, `priceHistogram.ts` | high |
| E | Personalization | 3 | 4 (Pinterest) | Multi-source retrieval + decision service + reason codes DONE; `/feed/discover` now consumed by web (W25-G); no diversity rolling-window metric | DPP/soft-spacing + holdout guard | 04, `recommendations.ts`, `feed.ts` | high |
| F | Social / creator / editorial | 2 | 4 (Depop/Grailed) | Galleria editorial+moodboards+collab exist; no cutouts, no franchise Selection object, no reshare loops | Cutout pipeline + Selection entity + community share | 03, 04, 05 | high |
| G | Live & auctions | 3 | 4 (Whatnot) | Proxy book, anti-snipe budget, extension display + BidContractLegend (W25-A); PreBid (W27-A); VideoReceipt seam (W28-A) + real per-lot egress wired (W29-F: `LiveKitLotEgressProvider` starts room-composite egress at lot-open COMMIT, stops at close/cancel, `egress_ended` webhook is the sole `clip_url` writer; env-gated `LIVEKIT_EGRESS_*`, disabled provider when unconfigured — migration 353) | Egress cloud-upload deploy config so clips yield fetchable URLs | 05, `lotEgress.ts`, `orderSaleReceipt.ts` | high |
| H | Bag→checkout→orders | 3 | 4 (Baymard bar) | Collapse-to-summary steps, enclosed checkout, escrow, labels; server-priced bundle discounts end-to-end (W26-B); truthful per-item postage display (W27-D); QR drop-off + parcel-size recommendation shipped (W28-C: `GET /orders/:id/dropoff-code` + `/parcel-recommendation`, carrier QR only when shipment metadata proves it — else clearly-labelled platform reference, estimates marked as estimates); postage model v2 (W30-A, migration 354: `shipping_payer` honoured — seller-covered bills buyer £0; seller-opt-in combined postage groups same-seller items at max-quote with audit snapshot + pay-path `POSTAGE_REPRICED` guard; web+mobile) | — | 02, `orderPricing.ts`, `orderDropoff.ts`, `DropoffCodeSheet.tsx` | high |
| I | Trust & authenticity | 3 | 4 (GOAT/Vestiaire) | 4-stage pipeline + certificates + honest verdict copy + `/help/verification` (W25-B); missing itemised QC artefact, 3-state verdict, per-path SLA | VerificationRecord + published SLA per path | 05, `authenticationPipeline.ts` | high |
| J | Seller experience | 3 | 4 (eBay/Etsy) | Hub rail, bulk table, batch commands, AI autofill, promotions live; MIND DataTable primitive + both seller tables migrated (W26-C); listing templates end-to-end (W26-H); Top Seller programme wired (W26-A); Boost Shop shipped web+mobile (W28-D + W29-A: migration 350, whole-shop per-day boost, durable auto-enrolment, opt-outs, same-day dedup 351; mobile ShopBoostSection with honest cost/402/409 handling) | Remaining: deeper seller analytics | 02, 05, `sellerHub.ts`, `promotionServing.ts`, `ShopBoostSection.tsx` | high |
| K | Media & imagery | 3 | 4 | AppImage: LQIP, focal points, reserved geometry, rung grammar now enforced (0 literals); no per-image natural dims contract | naturalWidth/Height in media records | 01, `AppImage.tsx`, `aspect-off-rung` CI | high |
| L | Performance | 3 | 4 | Real CWV beacons + per-surface budgets (W28-G); field read path shipped (W29-C: `GET /admin/metrics/vitals` p50/p75/p95 via percentile_cont, migration 352 lifts `platform` — the PII scrub was silently dropping it; `npm run vitals:report` annotates vs budgets); W28-I3 lab gate | Blocking CI budget gate on field data | 04, `vitalsReport.ts`, `perf-budgets.json` | medium |
| M | Accessibility | 3 | 4 (eBay MIND) | Skip link, landmarks, live regions enforced (busy-without-live-region detector); MIND combobox + chips-combobox + semantic DataTable (W26-C/D); `:visited` prose links; automated axe triage (W28-F); W28-I blocking CI gate + `/accessibility` statement; heading-order moderates eliminated (W29-D: tiles-in-lists are not headings — h3→p at identical classes); advisory detector 14 visible-text vs aria-label (W29-E); mobile statement link (W29-E); remaining = manual AT (OATMEAL) pass + 28 needs-review | Manual AT triage pass on incomplete findings | 02, `a11y-triage.mjs`, `anti-patterns.mjs` | high |
| N | Design tokens | 3 | 4 | `@thryft/tokens` is now a real package (W29-G: `packages/tokens/` — source, compiler bin, byte-identical dist copies; drift gate actually green after restoring lost globals.css markers + UPX-1 vars + unitless `tracking-label` utility semantics) | Published registry release + component tier | 01, `packages/tokens/` | high |
| O | Quality gates | 3 | 4 | anti-patterns + ui-contract + eslint + tsc now CI-gated on web (W25-F); mobile fully gated; no visual regression | Percy/Chromatic-class VRT | workflows, `anti-patterns.mjs` | high |
| P | Platform & data | 3 | 4 | Next.js+Turbopack, RQ, SSR splits, sequenced replayable realtime, idempotent money paths | — | 05 §4 audit rows | high |
| Q | Measurement | 3 | 4 | Vitals beacons + experiments + guardrail engine; judged search-eval harness shipped (W28-H: deterministic fixture corpus, precision@k/recall@k/hit-rate/zero-result metrics, baseline diff tolerances, `--live` Postgres mode, fixture metrics labelled as approximations); no rolling diversity metric | Rolling diversity metric + field vitals reporting | 04, `backend/api/eval/` | medium |
| R | Localization | 3 | 4 | locale/dir/RTL + text-size/density/accent/high-contrast in boot path; sync-locales script | per-script line-height files | layout.tsx boot script | medium |

## Wave-25 deltas (2026-10-05, branch `feat/product-detail-contract-media-device-closure`, uncommitted)

| Task | Landed |
|---|---|
| A | `BidContractLegend` (web static+live) publishing clock mode, next bid, private-max/proxy promise, tie-break, `ext n/5` budget, retraction; mobile LiveLotDock renders extensionCount |
| B | `/help/ranking` `/help/promotion` `/help/verification` `/help/fees` generated from enforced constants; migration 345 supersedes fee/claim-window lies in support articles |
| C | backdrop-blur → opaque+hairline on all 4 chrome sites; desktop header 64→72px with all masthead-anchored offsets swept; PDP hashtag linkify |
| D | /saved Members segment; Offers chip in inbox; on-sale facet end-to-end; offers-to-likers bulk action (single-selection) |
| E | mobile LiveLotDock `ext n/5`; long-press "Search image" → VisualSearch seeded |
| F | web CI job (tsc+eslint+anti-patterns); detectors `primitive-token-reference` `raw-hex-in-component` `aspect-off-rung` `backdrop-blur-chrome`; 66 aspect literals → rungs |
| G | web feeds consume `/feed/discover` (SlateOptimizer); backend `storyId` + `decorateFeedIdentity` closed at source |
| H | `GET /moodboards/:id/related` + RelatedMoodboards/RelatedCollections self-omitting rails |
| Orchestrator | terms-page fee truth fixed; detectors made strict (transition allowlists removed); 2 auction aspect literals migrated |

## Deferred with ruling (not defects)

Offer windows 48h–168h vs Depop 14d (documented `published-only`); first-accept-wins offers; hover=bg-mutation mechanism (tokens identical to eBay's model); own closed type/radius/height vocabularies; mobile bottom tab bar (deliberate 1:1 native port — doc 04 even specs its elevation); masonry grid-flow vs DAG (equivalent outcome).

## Wave-26/27 deltas (2026-10-05, same branch, uncommitted)

| Task | Landed |
|---|---|
| W26-A | Seller programme: `GET /seller-hub/programme`, evaluator wired into recompute, member-facing criteria surface, `top_rated`/`fast_dispatch` evidence badges (≤3d expiry, zero-dispatch guard), cache-first read |
| W26-B | Server-priced bundle discounts: migration 346, shared `orderPricing.ts`, evidence = real sibling orders only (quote-as-intent exploit closed), pay-path repricing, web projector parity, 21/21 tests |
| W26-C | `ui/DataTable` primitive (scope-linked headers, tri-state aria-sort, measured scroll region, column folding) + both seller tables migrated, Playwright-verified |
| W26-D | MIND combobox attrs (roledescription/aria-owns/autoComplete=off) on all 3 comboboxes; ENTER-only tag commit; chips-combobox markup; role="main"; `:visited` prose links |
| W26-E | Wallet auction-fee lie fixed (3% never posted); promotion attribution honest; composed-serve "Strong match" → placement labels |
| W26-F | `?page=N` deep links + numbered pager on /search /browse /category; `/listings` OFFSET anchor |
| W26-G | Multi-object visual search (`regions[]`, max 4, union facets); server `refinementGuides`; embedding leg wired-but-dormant (no request-time encoder — honest disclosure); 29/29 tests |
| W26-H | Listing templates: migration 347, owner-scoped CRUD+apply, sell-composer save/apply, fixture-local fallback |
| W27-A | PreBid end-to-end: migration 348, `auctionPreBids.ts`, 3 routes, fold-on-go-live, web (BidPanel/Composer/ConfirmSheet) + mobile (PreBidSheet, dock, panel counts); 19/19 tests |
| W27-B | `GET /listings/:id/market` public per-listing bid/ask/sale book (privacy-gated); PdpMarket ledger rows; 5/5 tests |
| W27-C | Token compiler: `tokens/tokens.json` → generated globals.css regions + mobile constants; `compile --check` CI + 10 vitest parity tests; byte-compatible |
| W27-D | Per-item postage truth everywhere (L14 fixed, worse than reported: shipping_payer was never read); combined-parcel pricing documented as product decision |
| W27-E | Mobile composed-score fix + fabricated "Moderate match" removed; promotion attribution; first-photo hint |

## Wave-28 deltas — Track I (accessibility, quality gates, build boundary)

Same branch, uncommitted, 2026-10-05. Full benchmark evidence in
[96-research-refresh-2026-10.md](96-research-refresh-2026-10.md); the campaign roll-up is in
`.flagship/wave28/campaign-status.md`.

| Task | Landed |
|---|---|
| W28-I1 | **Accessibility gate as a blocking CI job** (`web-accessibility`): axe-core 4.14.0, blocking tags only (critical/serious), dark + light pass over the declared surface list, report uploaded as an artifact. `web/scripts/a11y-gate.mjs` + `web/scripts/_visual-surfaces.mjs` as the single surface definition both gates read. |
| W28-I2 | **Visual regression as a blocking CI job** (`web-visual-regression`): baselines cached per runner OS keyed on `web/src/**` + `globals.css`, first run records, later runs block. Benchmark: `@ebay/skin` runs `percy storybook:start` from the design-system package itself. |
| W28-I3 | **Runtime performance gate** (`web-runtime-performance`, `continue-on-error` until a baseline is committed): `web/scripts/perf-gate.mjs` — per-surface asset/layout budgets, ">5% growth fails", plus absolute lab ceilings (TTFB 800 / FCP 1800 / LCP 2500 / CLS 0.1). Lab-only: the field claim stays with `lib/vitals.ts`. |
| W28-I4 | **Public accessibility statement** `/accessibility` built to W3C WAI structure (commitment, standard applied, measures, known limits, contact, review date), linked from the footer + sitemap + route-smoke, added as visual surface `statement-1440`. Written in user language; live selling streams listed as an unmet limit. |
| W28-I5 | **SC 2.5.6 / axe 4.14.0 `label-content-name-mismatch` closed**: 9 findings over 2 surfaces → 0. Fix grammar is name-from-content with context appended after the visible text (`profile/hero/ProfileStatsStrip.tsx`, `profile/ShopRail.tsx`, `inbox/panel/ChatHeader.tsx`), matching six earlier fixes already in the tree. |
| W28-I6 | **SC 2.5.8 measured at the 24 px floor**: `target-size` fired on two 96.5×21 px inline text links on the profile stats strip; both raised to `min-h-6` (24 px) so the target passes outright instead of relying on axe's neighbour-spacing exemption. |
| W28-I7 | **Declared CSS source boundary**: `@import "tailwindcss" source(none)` + `@source "../"`. A prose example inside `scripts/anti-patterns.mjs` was being compiled into an invalid rule and warned on every build; the emitted stylesheet dropped 137 533 B → 128 690 B (−6.4 %) and the warning is gone. |
| W28-I8 | **Rulings recorded instead of code**: `aria-busy` stays on the 15 submit buttons (probe-proven legal); `scrollable-region-focusable` returned zero nodes over 15 surfaces, so keyboard-scroll work is closed rather than pre-emptively "fixed" with `tabIndex={0}` on every rail. Detector 13 (`busy-without-live-region`, advisory) is the guard. |

Gate state measured in this wave, before → after: anti-patterns 12/12 enforced clean (13th advisory);
accessibility 16 blocking findings over 12 surfaces → 3 over 2 surfaces → 0 after I5/I6; route smoke
89/89 · 0 errors (11 public routes, `/accessibility` included).

Track I remaining: statement linkage from the **mobile** app (W3C expects footer/help/about on both
platforms); manual AT pass beyond `a11y:triage`'s automated scans; component-level visual snapshots
rather than page screenshots; field-data performance budgets; a 14th (advisory) detector for
visible-text vs `aria-label` mismatch.

## Wave-28 deltas — Track II (feature parity tracks, same branch, uncommitted)

| Task | Landed |
|---|---|
| W28-A | VideoReceipt: migration 349 `order_sale_receipts`, order→lot→session link, buyer/seller/admin gating, 60-day retention, sanitized sale timeline, 5 honest states; web+native order sections. Per-lot clip egress is the documented follow-up — only whole-show recording URLs exist today |
| W28-B | Dual-thumb `RangeSlider` + `PriceRangeField` (keyboard, PageUp/Home/End, 44px targets, committed `?min`/`?max`, paired numeric fields, hidden on degenerate domain); `RefinementRail`/`FilterSheet` migrated; superseded `PriceFacetGroup` deleted |
| W28-C | `GET /orders/:id/dropoff-code` + `/parcel-recommendation` (seller-gated); `qrcode`-backed `QrCode.tsx`; fulfilment-queue + label surfaces; `carrier_issued` only with persisted metadata, else labelled `platform_reference`; estimates marked as estimates. 13/13 tests |
| W28-D | Boost Shop: migration 350 `shop_boosts`, seller enable/end APIs, per-listing per-day billing, durable auto-enrol sweep + create-hook, opt-outs honoured; web `ShopBoostSection`. Post-review repairs: resume→409 on active-slot race, migration 351 `(listing_id, charge_day)` same-day dedup, `ON CONFLICT` enrolment, mobile null-`endsAt` rendering. 30/30 tests |
| W28-E | Encoder seam: registered encoder interface + optional HTTP adapter (`mediaEmbeddings.ts`), request-time path in `visualQueryEmbeddings.ts`, dimension/vector validation, fail-closed fallback, status/coverage metadata, placeholder-vector generation removed from workers. 19/19 vitest |
| W28-F | `npm run a11y:triage`: fixture-mode prod server, 18 routes × dark/light, axe + operable-geometry probe, `.flagship/a11y-triage/` reports; real fixes landed (masonry `role="list"`, label-content mismatches, focus-appearance pixel-diff probe). Final: 0 critical / 0 serious / 1 moderate / 28 needs-review |
| W28-G | `web/perf-budgets.json` + `check-perf-budgets.mjs` build-manifest gate (140 routes, 14 surfaces); vitals tagged by product surface; non-blocking CI job until field reporting exists |
| W28-H | Search-eval harness: deterministic fixture corpus + judged queries, P@k/R@k/hit-rate/zero-result metrics, baseline tolerances, `--live` Postgres mode, loud failure on SQL-shape drift; 16/16 judged queries pass |

## Wave-29 deltas (2026-10-06, same branch, uncommitted)

| Task | Landed |
|---|---|
| W29-A | Boost Shop on mobile: `promotionsApi` shop-boost contract + `ShopBoostSection` (off/on/enable/end states, honest `N listings · £X/day each · up to £Y/day`, 402/409 handling) mounted on both panel hosts; 9/9 tests |
| W29-B | `GET /search/price-histogram` (integer-pence ≤30 buckets, same filter grammar, trgm fallback disclosure, SWR cache) + histogram bars under the slider track; 15/15 tests |
| W29-C | `GET /admin/metrics/vitals` p50/p75/p95 via `percentile_cont`; migration 352 lifts `platform` (PII scrub was dropping it on the 'lat' substring); `npm run vitals:report` prints budget-annotated table; 6/6 tests |
| W29-D | Heading-order moderates 6→0: tile/card titles in list contexts converted h3→p (identical classes, no selector deps); triage re-run green |
| W29-E | Detector 14 `aria-label-text-mismatch` (advisory); mobile Help → `/accessibility` link |
| W29-F | Per-lot LiveKit egress: `LotEgressProvider` (real room-composite egress at lot boundaries, `egress_ended` webhook sole `clip_url` writer, env-gated disabled no-op); migration 353; 6/6 + receipt tests |
| W29-G | `packages/tokens/` real package (@thryft/tokens@0.1.0, exports+bin, byte-identical outputs, CI path update); self-contained (repo isn't a single workspace) |
| Orchestrator | **globals.css regression found+fixed**: the file had silently reverted to pre-W27-C state (all 9 token markers + entire UPX-1 block — motion durations, opacity states, tracking ratios — missing). Markers restored, `tokens:compile` re-spliced, drift gate green for the first time; `--tracking-label` made a custom `@utility` (unitless ratio × 1em) so `tracking-label` class stays valid |
| Orchestrator | W28-D residual fixed: `searchExtended.test.ts` promoted-slot selector hit the boost sweep INSERT → discriminated on `spend_day = CURRENT_DATE`, 7/7 |
| Orchestrator | W27-A residual fixed: `auction_prebid` emitted but undeclared in `NOTIFICATION_EVENT_TYPES` → contract test 7/7 |
| Orchestrator | `Chip` polymorphic-props type fix (button attrs spread onto Link surfaced by a types bump) |

## Wave-30 deltas (2026-10-06, same branch, uncommitted)

| Task | Landed |
|---|---|
| W30-A | Postage model v2 — `shipping_payer` honoured end-to-end (seller-covered → buyer £0, honest label only when the order honours it); seller-opt-in combined postage (migration 354, same-seller group bills max-quote, audit snapshot on order, multi-seller independent, `POSTAGE_REPRICED` pay-path guard); web+mobile. 26/26 + 12/12 + 43/43 |
| W30-B | `vitals:gate` field-perf gate (p75 vs budgets, fail-open, non-blocking CI); detector-14 hit fixed; **detector-13 latent stack-pop bug fixed** — surfaced + fixed a masked real violation (PdpRails aria-busy on hidden skeleton) |
| W30-C | Egress cloud output: `LIVEKIT_EGRESS_S3_*` → S3Upload output, webhook egressId→lot attribution + fetchable-location gating; signed-webhook tests. Also implemented lot-attribution code W29-F's doc claimed but never wrote |
| W30-E | Staging reference encoder (`scripts/reference-encoder-server.mjs` + smoke): deterministic 512-dim hash+histogram vector satisfying the real contract — embedding leg exercisable end-to-end; labelled non-production |
| W30-F | a11y needs-review **28→8**: dangling combobox idrefs, masonry `aria-required-children` virtualization bug, WCAG 2.5.3 label-content violations (incl. a latent serious the baseline missed); remaining 8 = contrast-over-media → pixel judgment queue |
| W30-G | Bundle settings: existing PATCH/UI discovered (W26-B); added route validation tests (8/8) + mobile parallel control; fixed "on postage" copy dishonesty |
| W30-H | Boost Shop `enrolments[]` additive payload + honest rollup rows web+mobile; 31/31 tests |
| Orchestrator | Detector-13-surfaced violation fix; CRLF line-ending drift in globals.css normalized (gate green); duplicate matrix section merged |
| W31-A | Waves 19–30 committed as 6 reviewable slices; October research ledger + `.flagship/` reports now tracked; `.gitattributes` pins LF; token drift gate made newline-insensitive; all 8 contrast findings judged → promoted a real fix: `scrim-warning`/`scrim-danger` tokens + `on-media-status-token` detector (13/13 enforced clean) |
| W31-D | `lib/chrome/budget.ts` + `chrome:budget` detector wired into CI (5/5 clean); `scroll-padding-top` WCAG 2.4.11 fix; `aria-current` on breadcrumb/account-menu; six divergent Co-Own navs → shared `CoOwnNav` with pathname-aware `aria-current="page"` |
| W31-E | **Durable dual-theme VRT**: 16 surfaces × {dark,light} committed baselines; `visual:gate --theme=both`; NO-BASELINE now blocking; dated `opt-out.json`; `--approve` re-baseline path; runner-cache hole removed from CI. Fresh-build gate run: exit 0 |
| W31-F | `style:triage` detector wired into CI: 136 `style={{` sites classified — 134 legitimate computed-geometry exemptions (named in `style-triage.json`), 2 fixed, 0 defects |
| Merch | Seller identity on every tile (opt-in `showSeller`); BrowseCategoryRail + BrandFacetChips on /browse+/search; EndingSoon + TrendingBrands home bands; auctions FeaturedLot + shared AuctionLead |
| W32-C | `a11y:statement` rot gate (4 promises: WCAG level, report route, fresh review date, footer link) blocking in CI; `web-a11y-triage` job wired — blocks on harness failure, findings advisory |
| W32-D | O23 closed as stale (files never existed in history); DESIGN-SYSTEM.md spec debt filled (IconButton/Chip/SegmentedControl/Notice/Section/DataTable/RangeSlider documented from real implementations); unpromoted-gate inventory recorded |
| W32-A | View Transitions seam (`lib/transitions.ts`): crossfade-only, reduced-motion triple-gated, 8 opt-in nav sites; prefetch audit → deliberate zero (per-listing SSR amplification) |
| W32-B | `naturalWidth/Height` contract threaded feed→PDP; authored aspect rungs still win; no fabricated fixture dims; report-only detector |
| W32-E | rgba literal audit: 67 sites, all legitimate → detector ships report-only, 0 backlog |
| W32-F | Mobile a11y measurement floor (O30): deterministic RN audit — target dims, hitSlop, contrast pairs; surfaced real AA failures → 33-A |
| W32-G | Search-eval corpus 22→35 listings / 16→58 queries, blocking in CI; surfaced `men`→women + `tote`→Toteme overmatches → 33-C |
| W33-A | Mobile contrast repairs: 204 measured pairs 0-below-bar; per-pair thresholds encoded in the gate; `a11y:audit --strict-contrast` blocking in CI |
| W33-B | **`VerificationRecord` (O3) landed**: migration 355, lib + 1614-line routes (party read, buyer accept/refund, ops claim/checks/verdict/queue/sla-sweep), dispatch+escrow gates, pre-verified handoff coupling, web `OrderVerificationReport` + checkout `verification` block, notifications + chat cards; 19/19 tests. Ops-console UI blocked on JWT plane split (documented) |
| W33-C | Search categorical word-boundary matching: escaped boundary regex kills substring overmatches; p@10 1.000; 1874/1874 tests |
| W33-D | Mobile long-press visual search (O8 mobile half): PDP/live/feed wired end-to-end, `VisualSearch` re-seed bug fixed, gesture-race skips documented |
| W33-E | Rolling discovery-diversity metric (O12): `feedDiversity()` + real-mixer eval gate (floors + drift + canary); per-serve diagnostics stamped into `recommendation_serves` |
| W33-F | O27 closed: per-candidate `matchMethod` (`media_embedding`/`heuristic_color_features`/`filter_only`) + `candidateCount` denominator; singular-facet pool narrowing documented as product intent |
| W33-G | O19 closed: 16 interactive icon-button clones — 9 converted, 7 documented structural skips; IconButton → 7-flag chrome union + `iconClassName` (Tailwind 4 cascade-dead `text-*` className finding) |
| — | `listing_events` migration 356 — `/feed/trending` was 500ing on the missing ledger (salvaged dead-agent work) |

## Next-wave candidates (remaining)

Production CLIP-class encoder service + embedding backfill (staging encoder exists for pipeline verification); egress S3 deploy values (code live, needs infra config); **Docker daemon up → apply migrations 346–356 + live-mode route smoke (31-B)**; Next 16.3 verdict issued → **HOLD, staying on 15.5.26** (universal JS regression measured); OATMEAL manual AT pass; size-scoped sale history (needs variant entities, O13); multi-item order write path / order line items (O7); cutout pipeline / Selection entity / reshare loop (O5); component-tier VRT published with the design system (O14 — in flight); ops-console inspector plane decision (JWT audience split); `@thryft/tokens` registry publish; promote `vitals:gate`/`perf:*`/`css:coverage` to blocking once their signals burn in; mobile live-seller UX + visual-search audit output (O17 — in flight); web/mobile per-candidate `matchMethod` badge (optional honesty affordance).
