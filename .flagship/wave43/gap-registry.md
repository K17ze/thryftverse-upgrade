# Wave 43 — gap registry (REA capture + audit subagent + pingfusi baseline)

Evidence: REA CDP capture of localhost:3022 home (ev_e18878e8, sha 6e0ff140);
eBay/Depop headless captures gated (error page / 403) — competitor grammar from
prior research docs. Pingfusi human review round pending (ee5f12ab).

## Track A — ScopedSearchField primitive (P1)
Eight hand-rolled compact search fields diverge: 3 radii, 4 heights, 3 fills.
Canonical SearchField = h-12 rounded-full border bg-surface.
Divergent: inbox ConversationListHeader (h-9 rounded-md bg-surface-alt),
moodboards hub page.tsx:218 (h-10 rounded-md), orders OrdersSearchBar (h-11 rounded-lg
bg-input), help page.tsx:151 (h-11 rounded-md), settings SettingsSearch (h-10),
wallet HistoryControls (h-10 rounded-md bg-input), auctions toolbars (h-9 rounded-md).
Target: ui/ScopedSearchField primitive (compact pill), adopted at all sites.

## Track B — Explore skeleton + moodboards rail (P2/P3)
- app/explore/loading.tsx: field skeleton h-11 rounded-xl vs real h-12 rounded-full.
- moodboards: RailSkeleton tiles + dashed create tile rounded-lg vs OwnedBoardCard rounded-xl.
- moodboards hub: "Your moodboards" has no visible heading; "New board" ~15px target
  (below 44px); "Discover" uses text-body font-semibold not text-section-title rung.

## Track C — Onboarding authorship (P2)
- OnboardingView: wordmark uses text-body font-bold instead of text-wordmark rung;
  redundant font-bold tracking-tight overrides on every heading; intro step has zero
  product media; desktop wraps flow in muted bordered card (surface-budget violation).

## Track D — Visual harness coverage (P2)
- _visual-surfaces.mjs covers 15 surfaces; missing explore/live/moodboards/seller-hub/
  orders/notifications/offers/onboarding/categories/help/pulse/outfits/u-[username].
- /item/l1 fixture id validity must be verified for item-1440.

## Parked
- SearchField brand submit disc (P3): deliberate authored accent; keep. Ruled.

## Status (wave-43 implementation)
- Track A DONE: ui/ScopedSearchField.tsx created (h-9 rounded-full border bg-input,
  search icon, clear button with 44px inset-bleed); adopted at 8 call sites
  (inbox, moodboards, orders, help, settings, wallet, auctions toolbar+sortbar).
- Track B DONE: explore loading skeleton → h-12 rounded-full; moodboards rail
  skeleton/create/error/guest tiles → rounded-xl; "Your moodboards" + "Discover"
  headings → text-section-title rung; "New board" 44px hit via inset bleed.
- Track C DONE: onboarding wordmark → text-wordmark rung; redundant heading
  overrides removed; fixture media strip (4-up stagger, rounded-xl, aspect-product);
  desktop bordered card removed → flat canvas.
- Track D DONE: _visual-surfaces.mjs 15→30 surfaces (explore/pulse/live/categories/
  help/moodboards x2/moodboard-mb1/outfits/orders/offers/notifications/seller-hub);
  onboarding skipped (redirects when seeded); fixture session = signed-in member.
- Extra fix: SavedSearchesPanel aria-busy on <li> removed (busy-without-live-region).

## Gates: tsc 0 · eslint clean per-file · anti-patterns 17/17 · build 118 routes
##   route-smoke 89/89 routes 200, 0 console/page errors (fixture :3022)
##   visual-gate: 30/30 dark baselines re-approved post-wave (stale pre-w31 refs)
## Incident: stale pre-rebuild next server on :3022 (PID 29916) served dead
##   chunk names → ChunkLoadError → identical blurred captures (sha b6ac30a8,
##   180713B ×3). Resolved by killing stale PID + clean restart; recapture
##   produced distinct renders (home 943980B / explore 813240B / help 86475B /
##   moodboards 645953B). Lesson: never overwrite .next under a live next start.
## REA evidence: capture ev_e18878e8 (home, sha 6e0ff140); bundle analysis
##   ev_399d1783 (93 scripts, 633K AST nodes, 0 parse failures, Next.js fingerprint).
##   Static JS-chunk analysis attempted via CLI — provider-unavailable on win32
##   (Ghidra imports executables only; Hopper unsupported host; IDA unconfigured).
##   Documented platform limitation, not required for design evidence.
## Ghidra: no native target exists in a Next.js design task — N/A by design.
## Pingfusi: round 1 c81ce79a pending on tunnel
##   https://74ozjm-ip-82-0-169-16.tunnelmole.net (fixture build via tunnelmole);
##   round 2 fd1153cf pending on published capture sheet
##   https://pingfusi.com/d/qtYRU8gLsQvp (8 surfaces, static, sandbox-safe).

## Reopened — interaction-first continuation, 2026-10-10

Screenshot baselines above were mechanically promoted, not independently approved. They are not evidence of scrolling correctness or competitor parity. Wave 43 is not closed.

### Confirmed auction defect (P1)

On the running fixture build at 1440×900 with the real browser clock, the sticky transaction wrapper is 846px tall and pins at y=80. The independent following history section remains in normal flow in the SAME column. At scrollY 250 / 500 / 750 / 1000, the first history row center is in the visible viewport but elementFromPoint does not hit that row. The sticky wrapper paints over and intercepts the ledger. At scrollY=500 the wrapper is y80–926 and the first history row is y593.5–636.5. This is a structural overlap, not a light-theme hypothesis or a ChunkLoadError.

REA controlled auction scroll: ev_b969c1ff6bd590b039580443b8cfe5b69f870a77ec6900504968dbdfedf0d565 (PageDown twice; 1440×900). Raw: local temp overflow bacdbab5/content.txt. Browser recordings: web/qa-scratch/scroll-capture/. FrozenDate caused hydration error 418 and changed lifecycle on this route; do not use that clock for the regression below. Preserve the recording distinction; no claim of unrelated routes being fixed.

### Reference evidence and limitations

Accessed 2026-10-10 (host clock):
- DIRECT BROWSER OBSERVATION: Pinterest landing page after PageDown, REA ev_1e4fcc7fc254f40cff894f43b072be38ee1e529f557e8b00190728aa081596b8. Logged-out experience, not proof of authenticated feed/save states.
- PRIMARY DOCUMENTATION: https://github.com/pinterest/gestalt/blob/master/packages/gestalt/src/Masonry/README.md — fetch verified the measured-height/cache/virtualization contract. Stable item geometry is the reference mechanism; not a demand to copy its pixels.
- PRIMARY DOCUMENTATION + REA browser scenario ev_1307ea9e765794a21cf73941ce01b619c2153af03e53f8c748c063c2d0e39a46: https://www.ebay.co.uk/help/buying/bidding/automatic-bidding?id=4014 — maximum amount, private ceiling, immediate outbid feedback, postage and binding commitment. Help is accessible; live item-page layout not yet observed.
- DESIGNER CASE STUDY, not current shipped-layout proof: https://erictalkar.com/work/ebay-view-item-2 — fetched full text and REA ev_f141a82a70352686b31f4f2199ee853f921eb892a1ad9db2fe2856c08085eb8b. Photo/pricing/action grouping, seller handshake, enlarged inspection gallery, category flexibility. Current render claims must remain limited.
- UX RESEARCH (2019-11-24): https://www.nngroup.com/articles/ecommerce-product-pages/ — full article fetch: descriptive identity, enlarged images, price/charges and clear actions are must-haves; no decorative feature replaces them.
- HISTORICAL PRIMARY ENGINEERING (2019-07-24): https://innovation.ebayinc.com/stories/item-fast-light-service/ — accurate incremental bid/status updates without refreshing whole page. Existing auction polling/realtime stays intact.
- BLOCKED: Depop live site/blog REA ev_a927165f5718ca3c9f38b7755b7533f5724327b7d0f0b84987ac5071480d4ef7 returned Forbidden. Depop Help fetch also 403. Search snippets are secondary access, not a live journey observation.
- Ghidra MCP get_current_function: localhost:8477 connection refused. Installation exists but bridge listener is absent. No competitor-native binary supplied. Cannot claim Ghidra-derived design findings.
- Correction to earlier static-analysis note: the failed generic native `rea analyze` provider selection is NOT proof that all REA JavaScript capabilities are unavailable. Only that command/provider attempt failed.

### Implementation contract — auction structural upgrade

Ruling: work in the existing dirty feature checkout with explicit auction-only file ownership; a fresh HEAD worktree would omit the uncommitted product the user is testing. Preserve unrelated work; no commit/push, baseline rewriting or backend change.

Task A — independent transaction and evidence geometry:
- AuctionClient: one identity block BEFORE the gallery (single h1, real seller/link/message/share preserved); bounded gallery at desktop; transaction is the ONLY child of its right-column rail. History moves to the left evidence column after item details, no same-column flowing sibling beneath sticky content. Mobile DOM order: identity → gallery → bidding → item evidence → history → recommendations.
- Introduce AuctionTransactionRail({children: ReactNode}) in components/auctions. Its ResizeObserver and viewport resize subscription permit lg sticky top-20 only when measured content height + 80 + 16 <= viewport height. Otherwise ordinary document flow. Observe content expansion and collapse; cleanup observer/listener. No nested scrolling or clipping, no scroll-event state updates, no changing financial state.
- BidPanel: keep all business logic unchanged. Its existing How bidding works section becomes semantic details/summary (44px summary target) so rules stay accessible but do not consume the resting buy-box. Expanded rules and maximum-bid fields participate in rail measurement. All auction timing/constants and next-minimum calculations remain owned by existing helpers.
- New focused AuctionGallery props: title:string, images:string[], aspectRatio:number, media?:ListingMediaRecord[]|null, focalPoint?:{x:number,y:number}|null. Stable media frame; desktop height min(720px, 100svh - 180px), mobile authored portrait geometry. AppImage fit=contain for inspection, per-image dimensions from existing getMediaRecordForUri. Image paging + thumbs, real video branch, no fabricated photo. Full-size control reuses dynamic PdpLightbox with matching index, Escape/focus restoration and no new dependency. Missing image remains truthful.
- AuctionBidDock: keep one bidding path, never submit from dock. Hide only when the in-flow primary submit is fully inside the unobscured viewport; show again when it leaves. Observe #bid-form button[type=submit], with header/tab-bar margins and resize-safe breakpoints. Ended/seller still no dock; upcoming watch unchanged. Dock activation scrolls to bid-form and focuses amount input after scrolling, reduced-motion uses instant scroll. Inactive dock releases extra scroll-padding. Add real accessible label via id=auction-bid-amount for the focus target.
- AuctionSkeletons detail geometry must match identity + bounded gallery + transaction. Existing comments retained; no additions/removals. Existing token grammar, real media and single primary CTA; no card-on-card, hover lift or fabricated trust.

Task B — persistent regression in web/scripts/auction-scroll-journey.mjs:
- Use installed Playwright and existing storage/age-gate seeding, but real Date (server/client clocks agree); no FrozenDate. BASE_URL must be explicit/default :3022. Before production edits prove failure against current build: first visible history row at scrollY=500 must be hit by elementFromPoint at its center below header; current build fails.
- At 1440×900 and 1024×768, light/dark, wheel down through all history rows and back. Scroll each row center into the header-safe viewport and assert the hit target is inside THAT row, not sticky rail or header. Assert no transaction/history bounding-box intersection when both are visible. No vacuous pass: ledger must exist and contain rows.
- Initial h1 visible below header; gallery desktop frame <= min(720, viewport height - 180). Open full-size viewer, page photo when multiple images, Escape restores gallery trigger focus and original document scroll.
- Short desktop 1440×600 and expanded rules/max-bid: assert rail computed position static when content does not fit; all controls reached via document scroll. No overflow-y:auto on transaction rail.
- Mobile 390×844 and tablet 768×1024, both themes: dock activation reaches amount input without header/dock occlusion, activeElement is that input; dock hidden when primary submit fully visible and returns after scrolling away. Confirm sheet opens from existing quick-bid or submit path and is dismissed without a mutation; focus and scrolling restored. Ended/seller/upcoming semantics preserved by existing fixtures if accessible; explicitly report coverage unavailable, never fake it.
- Also run typecheck, lint on changed files, anti-patterns and one production build. Stop the exact :3022 listener BEFORE build, restart one clean fixture server after build, check current chunks return 200, leave server running. Record failing/passing output and video/trace paths. Never promote baselines to manufacture a pass.

Preflight: A/B share no production ownership (B exercises DOM); A gallery uses existing PdpLightbox signature; rail measures actual content and never consumes bid state. Rules keep exact auctionContractRows invocation inside BidPanel. Mobile dock selector is the unique form primary submit; no duplicate mutation path. General discovery work remains open pending recorded-interaction evidence, not speculative edits.

### Auction review checkpoint — changes requested

Core overlap regression produced failing old-build hits and passing post-restructure hits; raw logs are at local temp tv-scroll-review/journey. The first reported 53/53 is NOT accepted as complete coverage: lifecycle entries were unconditional passes, focus was observed but not asserted, and finally/process.exit could override workflow exceptions. Fresh React and TypeScript reviews were initially tooling-blocked; scoped reviews were unblocked with actual source excerpts, not fake filesystem results. Their important findings are being repaired before closure. They are not whole-tree approvals.

Accepted repairs: fully-visible IO ratio; lifecycle-owned focus timers/listeners; thumbnail overflow/fixed targets; bounded contained native video; single-owner modal focus; truthful lifecycle/dialog/focus assertions; fatal browser/workflow failures must exit nonzero. Route remains a focused orchestrator: extract identity and item evidence to dedicated components while preserving their actual callbacks/data.

Ruling: observer uses the viewport AFTER the dock yields (header + measured fixed tab bar), avoiding state-dependent dock-margin oscillation. Retain the dock while the submit is partially visible. No speculative MutationObserver: the owner renders form and dock in the same commit after loading. Cost if wrong: a genuinely later async form mount would require a ref-based target seam; no such path was observed.

Ruling: keep shared PdpLightbox unchanged — its AppImage already uses fit=contain and per-media dimensions, so a common frame ratio does not crop the original image. Add dialog semantics to auction opener without rewriting the shared viewer. Cost if wrong: letterboxing can be less space-efficient for mixed ratios, but the whole source remains inspectable.

Ghidra remains blocked at localhost:8477; no native reference artifact exists in this web-only scope. REA live item attempt https://www.ebay.co.uk/itm/175626133740 (ev_e1be9a1c) was bot-gated, not usable product-render evidence; Depop product attempt ev_853aee71 returned403. Pinterest ideas attempt ev_c290c3b6 reached the logged-out idea page, then login gating; do not infer authenticated feed/save behavior. Eric Talkar's case-study metadata observed via REA ev_d69fd63a dates the design to2022 (Live/Phased Launch), not a new2026 release.

Pingfusi current benchmark research round: b5067228-914a-45a3-b966-f4c213a6db50, pre-upgrade capture sheet plus explicit reference URLs. Awaiting human findings; no quality approval claimed.

### Task C — save feedback without moving the browsed feed

CONFIRMED additional interaction gap: on the existing fixture home at 1440×900, fresh local context with empty wishlist and a real clock, saving the visible /item/l9 left scrollY=100 unchanged but moved its document y from 567 to 175. The opening DOM item sequence changed from l1/l2/l3/l4/l6/l8/l9/... to l2/l3/l8/l9/l15/l17/l18/... . No auth dialog opened. Source path is TileQuickActions.handleHeart → toggleWishlist → useHomeFeedWorkflow likedIds dependency → rankFeedUnits across the already displayed page. This proves an affinity-driven content jump, not a virtualization hypothesis. Preserve the existing ranking algorithm, score weights, feedback payloads, resolver and API policies verbatim; change only presentation continuity.

Ruling: local baseline ranking may rank new material and deliberate refreshes, but an in-place save/un-save/view/follow may not reshuffle the currently browsed selection. Explicit scope/filter/tuning changes still take effect. Server recommendation and live-following order remain untouched.

Ownership: web/src/components/home/useHomeFeedWorkflow.ts; web/src/app/page.tsx; new focused home/useStableFeedOrder.ts; new scripts/feed-save-continuity.mjs. No auction or rankFeed.ts changes. No backend/model/pipeline scoring changes.

Lead-authored pure reconciliation algorithm (use verbatim, generic T extends { id: string }):

```ts
export function reconcileFeedOrder<T extends { id: string }>(
  previousIds: readonly string[],
  incoming: readonly T[],
): { ids: string[]; units: T[] } {
  const byId = new Map<string, T>();
  for (const unit of incoming) {
    if (!byId.has(unit.id)) byId.set(unit.id, unit);
  }
  const ids = [...new Set([...previousIds, ...byId.keys()])];
  const units: T[] = [];
  for (const id of ids) {
    const unit = byId.get(id);
    if (unit) units.push(unit);
  }
  return { ids, units };
}
```

Hook interface: useStableFeedOrder<T extends {id:string}>(incoming:readonly T[], scopeKey:string, enabled:boolean):readonly T[]. Store only committed id order + scope in React state, derive reconciliation with useMemo, commit ids in useLayoutEffect only if scope/order differ. No ref writes during render. If disabled return incoming verbatim and do not interfere with server ordering. Retain ids for absent units inside an epoch so hide/undo can restore their slot, but never render absent units; data objects always come from latest incoming map. Scope changes start with an empty order. Include hydration state, account id, mode, active signal, source, explicit order epoch and explicit downweight/size/ceiling tuning in scopeKey, NOT wishlist/views/For-you follows. Gate on localRank; initial persisted likes must still rank on hydration. No duplicate domain data cache.

Workflow produces refreshFeed():Promise<void> and acceptNewDrops():void. refreshFeed calls activeFeed.refetch and increments order epoch/clears newDrops only on successful result (isError=false), never on failed refresh. acceptNewDrops increments epoch against existing data and clears newDrops. HomePage Refresh/Retry controls use refreshFeed; both new-drop controls use acceptNewDrops. Existing filters/hide/following capabilities stay intact. All telemetry attribution and pagination cursor logic remain unchanged.

Exact tests before implementation:
- Pure reconciliation: incoming b/a/c over previous a/b returns a/b/c; latest data replaces object for a without moving it; absent b is not rendered, retained id b restores its original slot on undo; duplicate incoming id takes first unit; new scope empty order accepts incoming order.
- Browser RED: fixture home, real Date, wishlist empty, 1440×900. Scroll sixth unsaved product into view; capture its /item href and document y + first masonry group's item href order. Wishlist click must set heart aria-pressed true without changing the first group's order or target document y (allow 4px row quantization). Existing build fails. Unlike must reverse heart state without moving cards.
- Run desktop1440/mobile390, light/dark, scroll several screens and back, save another visible card; already browsed unit order/position remains stable. Safe fixture-only actions; no real backend writes.
- Explicit Refresh feed accepts the latest ranked candidate and stays usable; fixture l9 save must affect new candidate only after refresh. A rejected refetch must retain last-good order (a hook-level test or controlled local response failure, not a false offline success).
- Existing scope chips and For-you/Following filters must still change content; hide/undo remains real, not a 'stable order' suppression of user intent.
- Use source-only tests for reconciliation via existing TypeScript compiler if no unit runner; do not add dependency. Retain RED/GREEN and video artifacts. Typecheck, scoped eslint and narrow browser journey; one final shared build after both packages, not simultaneous builds.
