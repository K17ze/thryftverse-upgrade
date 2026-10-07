# Campaign status — web commerce UI upgrade (wave 8)

Date: 2026-10-02 · Surface: `web/` (Next.js) · Authority: repo `Design.md` (mobile) + `web/DESIGN-SYSTEM.md`

## Objective

Raise the shared components and dominant marketplace surfaces to reference quality
(eBay, Depop, Vinted, Vestiaire, Grailed, Etsy, StockX) — visible quality increase,
not isolated rule fixes. Anti-AI policy: composition/hierarchy/restraint over decoration.

## Research artifacts

- `.flagship/research-component-teardown-2026-10.md` — competitor anatomy (eBay item tile,
  Vestiaire card, Depop/Vinted/Grailed grids, Baymard facet + sticky-buy-box evidence,
  badge-fatigue studies).
- `.flagship/primitive-inventory-2026-10.md` — shared primitive census (45 color
  namespaces, 6 radius tokens, ~1,467 radius usages, 10 card implementations,
  ~30 hand-rolled pill/button clones, 12+ bespoke on-media pills).

Direct observation (Playwright): Depop desktop+mobile, Vestiaire, Vinted, Grailed
(partial, login wall). Etsy/eBay PDP blocked headless — inference marked as such.

## Approved design (user-approved)

- Product tile: brand line → title → size·condition → price + struck "Was" +
  quiet "% off" text. No −NN% image badges, no seller rows, no photo-count icons.
  Always-visible bare heart, 44px target. Second-image hover swap where media exists.
- Grids: browse/search/category uniform 3:4; home "For you" keeps masonry.
  Depop-style dense desktop columns (2/3/4/5/6; up to 7 in refined results).
- Rails: first card at page gutter, snap scroll, desktop-only hover/focus arrows
  (opacity + pointer-events gating — Tailwind v4 `hidden` loses to `inline-flex`),
  invisible+inert when disabled, absent on touch.
- Header: seven sections kept; static "Search for anything"; wider search;
  desktop `+` create removed (Sell CTA covers it); Sell as md Button.
- Search/browse: no "Refine" eyebrow; sentence-case facet labels; Size above Brand;
  `h1` = "query" + muted inline count. Sidebar filtering kept (Baymard 2024).
- PDP: struck original price + "% off" text (no filled chip); outline Follow;
  sticky desktop buy box; fixed mobile dock. Sell-flow PDP preview matches.
- Profile/closet: one toolbar row (search + sort + filters); "Price drops" inside
  brand rail; trust as inline meta. ClosetTile percent badge → struck was-price.
- Theme: System / Light / Dark in Settings; pre-paint resolver; follows
  `prefers-color-scheme` in System mode; `thryftverse:theme-mode` event;
  light/dark `theme-color` meta. Neutral media backing in dark mode.
- Buttons: rounded-rect kept (Depop/Vestiaire/Grailed evidence); pills reserved
  for chips/search/filters/selection.

## Shipped

- New primitives: `web/src/components/ui/MediaBadge.tsx`, `SectionHeader.tsx`.
- Contract: `web/scripts/ui-contract.mjs` (12 DOM checks vs spec).
- ~70 files touched across cards, grids, rails, header, search, PDP, closet,
  profile, settings, auctions, live, outfits, moodboards, bundle, sell, poster.

## Verification (final tree, `next start` on :3010, BUILD_DIST_DIR=.next-verify)

- `npx tsc --noEmit` — 0 errors
- `npx eslint --quiet` — 0 errors (5 pre-existing unused-var warnings in
  `MoodboardViewArea.tsx`, untouched)
- `next build` — clean, 112 routes
- Route smoke — 88/88 → 200, 0 bad, 0 console/page errors
- `scripts/journey.mjs` — 6/6 PASS
- `scripts/ui-contract.mjs` — 12/12 PASS
- DOM: closet `−NN%` badges = 0, struck was-prices = 5 (profile)
- Captures reviewed: 72 dark + 12 light shots (`web/qa-shots/`), desktop 1440 +
  mobile 390 — browse grid, home rails, PDP, profile, search, settings verified
  in both themes.

## Incidents resolved this gate

- Stale `next start` (PID 19852, build ONfxksf3…) held :3010 serving HTML whose
  chunks 404/400 → dead hydration → false journey/contract failures. Killed;
  fresh server on build DjWuV4ZX… → all green. Lesson: verify `BUILD_ID` parity
  before blaming the build.
- `route-smoke.mjs` reads `BASE_URL` (default :3000); `ui-contract.mjs` reads
  `BASE` (default :3011 — the old dev port). Both must be set explicitly.

## Findings fixed in final pass

- `ClosetTile` still rendered `MediaBadge −NN%` → removed; discount now reads as
  struck was-price in the meta line.
- `SellPreview` price row rendered old green `−NN%` pill → `N% off` text to match PDP.
- Unused `Icon` imports left by the sweep (`auctions/my-bids`, `profile/page`) → removed.

## Continuation pass (same day)

- `SellPreviewCard` rendered the **old tile anatomy** (multi-photo icon, seller
  avatar row, text-label brand) while claiming "this is the tile buyers see" —
  an honest-representation violation introduced by the tile change. Rewrote it
  to project the draft through `draftToPreviewListing` +
  `mapListingToDiscoverySummary` and render the **real `TileMetadata`**, so the
  mock is structurally incapable of drifting. Static heart glyph marks the
  save affordance (aria-hidden); empty drafts no longer show a fake `£0`.
  PDP mock brand line aligned to `PdpPriceBlock` grammar.
- `ui-contract.mjs` extended with the coverage gap it exposed:
  `closet-discount-grammar` (profile tiles), `rail-arrows-touch-hidden` (390px),
  `no-percent-badge-anywhere` across `/browse`, `/saved`, `/search` — 5/5 pass.
- Full gate re-run on final source: build clean (112 routes), 88/88 smoke,
  6/6 journeys, 17/17 contract checks total.

## Wave 9 — second-tier surface audit (2026-10-03)

Full-surface audit pass over the domains earlier waves hadn't deeply
covered — checkout/bag/orders, auth/onboarding, PDP below-fold + item
states, inbox/messaging, utility/marketing/error pages, search
subsurfaces + editorial, seller-hub. 29 fresh captures + DOM probes on
the production build. Most surfaces verified at reference quality
(seller-grouped bag with bundle progress, per-parcel checkout with
escrow disclosure, rich PDP below-fold with price history + similar-sold
comps + Q&A, mobile thread grammar, support resolution centre, earnings
ledger with honest demo disclosures, category index, collections).

Findings fixed:

- `OrderReceipt` postage label printed `carrierName + serviceName` even
  when serviceName already carries the carrier → "Royal Mail Royal Mail
  Tracked 48". Deduped (prefix-match) — verified live:
  `Postage · Royal Mail Tracked 48`.
- `AppShell` rendered the marketing `<Footer>` under immersive app
  surfaces (inbox thread, poster, look) — a half-height conversation
  ending in a 30-link footer reads as a webpage, not an app. Footer now
  gated to browsable surfaces.
- Checkout was not enclosed — full footer + mobile tab bar under the
  Place-order bar (Baymard enclosed-checkout pattern). `/checkout` now
  drops footer + tab bar (+ compensating padding).
- `OrderTrackingSection` edge — when `carrier` is absent the join could
  double-print (`serviceName` + short `service`); service now only
  appends under a real carrier.

Ruled non-defects during audit: explore/home "dead space" below the feed
was a `content-visibility:auto` capture artifact (feed renders correctly
in-viewport — verified); `/auth/login` redirect is AuthShell's correct
signed-in bounce; draft-listing grey thumbs carry AppImage's honest
empty state; convsearch's prompt anchors near the composer by design.

Verification on final source: `tsc` 0 errors, `eslint` 0 errors, build
clean (112 routes), 17/17 contract, 6/6 journeys; DOM-verified receipt
label + footer absence on `/inbox/c1` and `/checkout`.

## Wave 10 — unified-backend contract wave (research → hardening → live wiring)

Next research wave compared the backend against competitor unified-API
patterns (Stripe/Shopify-style error envelopes, cursor pagination,
idempotent writes, refresh-token rotation with reuse detection,
transactional outbox, rate-limit contracts). Three parallel audit agents
reviewed backend contract quality, mobile↔backend parity, and
web↔backend wiring gaps. Fixes that shipped:

### Backend hardening

- **Refresh-token rotation** — short leeway window for legitimate
  concurrent refreshes (mobile + web refreshing the same family), and
  refresh-token *family* reuse detection: a presented token whose family
  was already rotated beyond leeway revokes the whole family. Independent
  device sessions preserved; `tokenRefresh.ts` dead module removed.
  `authRefreshRotation.test.ts` covers leeway, reuse, revocation.
- **Error envelopes** — 429 bodies, pre-handler error codes and the
  `statusCodeForApiError` default normalised; `/listings` validation
  errors now use the shared envelope.
- **Webhook rate-limit exemption** — via `normalizedRoutePath` allowList
  rather than raw-URL prefix matching.
- **Moodboard pagination** — list endpoints fetch `limit + 1` and emit
  truthful `hasMore` (previously `{items}` only).
- **Notification contract** — `coown_verification_demanded` added to
  `NOTIFICATION_EVENT_TYPES` + semantic registry (route emitted it
  unregistered); contract suite 14/14.
- **Search filters** — organic + sponsored queries now share the
  taxonomy-aware `LOWER(l.category) = ANY($n)` alias semantics;
  `searchExtended.test.ts` expectations updated to the real contract.
- **Storefront leak closed** — `GET /users/:userId/listings` had no
  non-owner status gate: `?status=draft` (or an unfiltered fetch) emitted
  drafts/paused/deleted/risk-held rows to any viewer. Non-owners are now
  scoped to `active`/`reserved`/`sold`; owner reads unchanged.

### Web live-mode honesty

- **Checkout** — live parcels no longer display the fixture
  `£3.49 Royal Mail Tracked 48` quote before the real quote resolves;
  totals stop counting unresolved parcels, OrderSummary/BreakdownSheet/
  CTA show "Calculating…"/`—`, and the rail warning only fires on actual
  failure (picker rows carry "resolving quote…" during the window).
  `liveQuotesReady` already blocked payment — this was presentation.
- **`?draft=` sell hydration** — fixture lookup gated on `DATA_MODE`.
- **Wallet** — no fixture balance fallback when live without a userId.
- **Bundle suggestions** — same-seller rail now fetches real
  `/listings?sellerId=` rows in live.
- **Moodboard collaboration** — comments (GET/POST/resolve/DELETE),
  collaborators (members + owner-only invites, one-time link token),
  versions (pin/restore via dedicated endpoint; compare stays
  fixture-only because the list wire carries no snapshot content), and
  item membership writes with the listing-id/row-id duality resolved.
- **Contract fix** — `unblockUser` called `DELETE /users/:id/block`
  (doesn't exist) → `POST /users/:id/unblock` (mobile parity).
- **Fixture-leak sweep** — Header search suggestions now search the real
  catalogue + member directory in live; auction cards render the
  payload's embedded seller; live rails/host console resolve sellers via
  `liveSellerOf`; bundle upsell resolves real bag items; feed
  explanation names real pieces; chat thread/counter listings resolve
  live; privacy settings use `GET /users/me/blocked-users` + real
  block/mute writes; sustainability counts real delivered orders and the
  hero reads the verified impact-ledger endpoint.
- **Seller-hub listings** — `fetchMyListings` now calls the real
  `GET /users/:me/listings` (the service had invented `/listings/mine`);
  mark-sold → `PATCH /listings/:id` (server enforces transitions); bulk
  delete → durable batch command; bump/relist honestly absent in live
  (no endpoint / terminal state); `risk_pending`/`reserved` rows render
  "On hold", view-only.

### Catalog import — real backend pipeline (mobile parity)

Full port of `catalogImportApi` → `web/src/lib/api/services/catalogImport.ts`
(25 endpoints, typed DTOs, `CatalogImportError`). New `useLiveImport`
hook drives the real lifecycle in live mode:

  presign package → PUT bytes → finalize → create batch → start
  → poll to `awaiting_seller` → review real items → PATCH exclusions
  → `selectAll` approve → publication saga → receipt.

- `LiveReviewStep` renders real `ImportItemDTO`s — only server-`ready`
  items are importable, `needs_input` rows must be resolved (fixed or
  skipped) before the CTA unlocks (mobile parity: approve is blocked
  while undecided items remain).
- `LiveItemStep` — per-item field editor (mobile `CatalogImportItemScreen`
  parity): media rail, imported→resolved field diffs with confidence
  bands, inline field edits PATCHed with `If-Match: field_revision`,
  blocking issues with recovery hints, include/skip via
  `sellerDecision`. Stale-revision failures resync by refetching.
- `useExtractionCandidates` — web port of the extraction-run hook:
  seller-triggered only, 3s poll while queued/running/retry_wait
  (~2min cap), top-ranked non-abstained candidates per field.
  `LiveItemStep` surfaces them as suggested-value rows with Use /
  Edit / Dismiss; accepts and edits ride the field-decision path
  (provenance preserved), rejects dismiss. Honest outcomes:
  unavailable_no_model hides the affordance, no-photo disables it,
  empty runs say so.
- Exclusions persist server-side (`sellerDecision='excluded'`), then
  `approve({selectAll:true, attestation})` — the sanctioned semantic;
  attestation values are accurate because ConsentStep's gate requires
  all three.
- Approve auto-enqueues the Bull publication job — the client polls to
  `completed` and never calls publish while the worker owns the saga
  (`jobId`-deduped enqueue would race it). If the batch is still
  `approved` after 9s the enqueue dropped → sync `publish` is the
  sanctioned idempotent resume. Stuck `publishing` past 2min surfaces an
  honest "taking longer" error rather than polling forever.
- `retry` is stage-aware: post-approval failures replay `confirmRun`
  (re-entrant — never re-approves), mid-pipeline failures hit `/retry`,
  pre-batch failures re-upload.
- Drafts shelf reads real `status:'draft'` rows via `?status=draft`
  (server filter, cursor-followed); deletes go through
  `DELETE /listings/:id`; published imports invalidate the shelf +
  `my-listings`.
- Summary maps the receipt to the honest outcome — skipped rows label
  real items with real reasons (seller-skipped / needs input /
  duplicate / publish failure), not a fabricated list.
- Fixture mode unchanged: local parse → simulated progress → cache
  drafts.

## Backlog (carried, not silently dropped)

- LQIP wiring — needs backend support.
- Shared Switch geometry nit.
- Composer fixture write-through; poster/look composer epics.
- Contract coverage gap: `ui-contract.mjs` checks `/browse` `article` tiles only —
  non-ProductTile grids (ClosetTile, auction cards) need their own checks.
- Catalog import: OAuth-connection sources (eBay/Depop/Vinted) beyond
  `seller_package`; batch history list UI; bulk field decisions
  (`applyBulkFieldDecisions` is ported but unwired).
- Live-mode browser QA pass over seller-hub + import flows.

## Git state

Large uncommitted working set (150+ entries) incl. earlier waves and
parallel sessions. No commit, push, or PR — lifecycle decision pending user.

## Wave UPX — UI/UX parity upgrade from docs/research/uiux-parity-2026-10 (2026-10-05)

Input: fresh research corpus `docs/research/uiux-parity-2026-10/` (live token harvest +
eBay/Depop/Pinterest/adjacent-set teardowns, all evidence-graded). Six workstreams,
disjoint file ownership, dispatched in parallel:

| WS | Scope | Source directive |
|---|---|---|
| UPX-1 | globals.css only | Frame-locked motion durations (17/50/83/167/250/333/500/667ms, 167 default, 300ms browse ceiling), 8 named easings, unitless --tracking-* ratios, --opacity-state-* tokens, global reduced-motion |
| UPX-2 | ui-contract.mjs + DESIGN-SYSTEM.md | Anti-pattern register as CI detectors: radius vocabulary, tile shadows, transition:all, <11px fonts, hover-lift/scale, positive tabindex, title-tooltips |
| UPX-3 | lib/commerce, fixtures-commerce, bag, offers | Backend-aligned marketplace timing constants (14d/48h/30d class), day-scale offer fixtures, bundle-discount advertising honesty (live mode), trust-copy canon |
| UPX-4 | search/, filters/ | eBay facet contract (live-count CTA, single-filter reset rule, "(2)" chip counters, chips never navigate) + Pinterest query-appending SearchGuide rail |
| UPX-5 | feed/ | Gestalt masonry: identity-keyed measurement caches (no re-measure on PDP back-nav), 300ms resize debounce + rAF, ratchet height, list semantics, CLS-0 skeleton parity, virtualization assessment |
| UPX-6 | pdp/, item/, cards tile files | Specifics-before-description verify, gallery dot contract (max 4, clear of informative area, video reachable), market-data as-of stamps, data-module-origin rail attribution |

Calibration at dispatch: 319 custom props (target ≥400 tiered), 1 easing token, ad-hoc
durations, 1 tracking token, shadows already disciplined (floating/modal only, 0 on tiles),
tile grammar already wave-8 compliant, header contract compliant (sticky/hairline/64px).
Documented exceptions: MobileTabBar (1:1 native port — charter native-parity overrides
web-only benchmark), caps-label positive tracking (established grammar, not flipped for
Grailed's negative-tracking fingerprint).

Reports: `.flagship/upx-2026-10/upx{1..6}-*.md`

## Wave UPX — verification (2026-10-05, fresh runs)

- `npx tsc --noEmit` — 0 errors
- `npx eslint src` — 0 problems
- `node scripts/anti-patterns.mjs` — 7/7 enforced detectors clean, 0 violations (was 114 at first run)
- `next build` — clean, 112 routes, CSS warning fixed (Tailwind was compiling doc examples
  in DESIGN-SYSTEM.md + anti-patterns.mjs → `@source not` exclusions added in globals.css)
- Route smoke — 88/88 → 200, 0 console/page errors
- Journey — 6/6 PASS at 1440×900 (BASE_URL=:3000)
- Rendered shots verified: search (guide rail live, facet counts, true H1 count),
  PDP (specifics before description, 14-day returns copy, protection math, delivery truth),
  home masonry (5-up, cache/virtualization intact), browse (6-up uniform 3:4)
  in `.flagship/upx-2026-10/shots/`

### Wave totals
- 8 workstreams (UPX-1..8), ~40 files, all disjoint ownership, zero collisions
- Tokens: 319 → 342 custom properties; motion now frame-locked (17/50/83/167/250/333/500/667ms)
- Truth: marketplace timing constants backend-aligned + published-only marked; offer fixtures
  day-scale; bundle-discount live suppression verified correct; trust copy single canon
  ("Buyer Protection"); return-window copy bound to enforced 14 days on help/buyer-protection/terms
- Search: live-count CTA ("See N results"), single-filter reset rule, "(N)" chip counters,
  query-appending SearchGuides rail (truthful, facet-derived)
- Feed: identity-keyed measurement cache (no re-measure on PDP back-nav), 300ms+rAF resize
  discipline, height ratchet, list semantics, CLS-0 skeleton parity (HomeFeed + VisualSearch
  aligned), cell-level virtualization (IO ±70% buffer)
- PDP: specifics-before-description reorder, video-in-gallery fix (was broken img fallback),
  as-of stamps on market data, data-module-origin attribution on 6 rails
- A11y/anti-pattern: 17 title-tooltips removed (aria-labels verified), 3 transition-all →
  explicit properties (2 now transform-based), 3 hover-scales → flat wash/opacity

### Documented exceptions (evidence-backed, not changed)
- MobileTabBar: 1:1 native TabNavigator port — charter native-parity overrides the
  web-only "no bottom tab bar" benchmark
- Caps-label positive tracking kept (established grammar; Grailed's negative-tracking
  fingerprint not adopted app-wide)
- Header 64px desktop (benchmark band 71-98px — descriptive, wave-8 header kept)
- Home editorial `data-module-origin` stamps: home/ not in UPX scope — follow-up

## Wave 32-33 — chrome de-pill + shape grammar (2026-10-07)

Competitor benchmark: Depop flat text rails, eBay text sort, Vinted compact CTA,
Pinterest DESIGN.md discipline (16px media, flat surfaces, 8px gutters, pill search).

### Wave 32 — control grammar
- HomeControlBar feed signals: pill+dot chips → flat text rail (semibold active)
- Auction sort (BoardToolbar + FilterSortBar): icon chips → `Sort: A | B` text toggle
- EducationBand: numbered SaaS cards → editorial left/right + hairline rows
- Header: Sell now h-11→sm; DepartmentNav flyout shadow-floating→subtle, border-subtle
- LoginView: dev sign-in footnote (`marie@seed.test`), gate `NODE_ENV=dev || NEXT_PUBLIC_DEV_LOGIN=1`

### Wave 33 — shape grammar + social texture
- Search fields → rounded-full (HeaderSearchForm, SearchField, AuctionsBoardToolbar, ClosetFilterControls)
- Media radius grammar: discovery/product media `rounded-lg`→`rounded-xl` across ~45 files
  (ProductTile, FeedUnits, all home rails, browse/search/category tiles, AuctionCard, PDP lightbox/rails,
  receipts media, sell-form preview, all skeletons for parity; menus/sheets/row-thumbs keep smaller radii)
- TileMetadata: quiet `♥ N` meta row gated on `likes != null && likes > 0` (live-safe)
- REVERTED: hover translate-y lift — `hover-lift-scale-glow` is an enforced detector; media-zoom remains the hover language

### Gates
tsc 0 · eslint clean · anti-patterns 13/13 (0 violations) · build 118 routes ·
visual-capture verified on live :3021 (home/browse/auctions/search; item-1440 404 = fixture id, honest)
