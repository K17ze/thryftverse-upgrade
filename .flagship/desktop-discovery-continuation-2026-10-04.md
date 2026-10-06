# Desktop discovery continuation — 4 October 2026

Workspace: C:/Users/User/Desktop/thryftverse-upgrade
Starting branch: feat/product-detail-contract-media-device-closure
Starting HEAD: 05fddc78cc369d75fa9749e6dea24c4ad6e84562
Final branch: unchanged
Final HEAD: unchanged; no commits created by this pass
Execution mode: desktop web implementation and browser verification. Mobile sizing deferred by explicit user direction.

## Visible implementation

- Explore now has one department selector in the left rail. Selection is URL-backed, survives reload and item-to-Back navigation, and has an explicit catalogue destination.
- The desktop masonry grid keeps featured media in the same measured grid as other cards, filling previously abandoned space. Wide listings request appropriately sized images. The container observer reconnects when its element changes and scheduled measurement work is cancelled on teardown.
- Home completes its opening desktop selection before inserting the next editorial module: ten items at five columns, twelve at six. Existing item order and module capabilities remain.
- Cached Explore results remain visible during refresh failure with a retry action. Invalid category URLs have an actionable empty state.
- Department counts were removed because catalogue totals do not describe the locally filtered discovery selection. Covers render only after taxonomy resolution; unresolved seed imagery is withheld in this rail.
- Poster identity text has a restrained top scrim, fixing white-on-pale-image/loading-background contrast.

Production files changed in this continuation: web/src/app/explore/page.tsx; web/src/components/explore/ExploreRail.tsx; web/src/components/explore/ExploreFeedCanvas.tsx; web/src/components/feed/masonry/MasonryBand.tsx; web/src/components/feed/FeedUnits.tsx; web/src/components/home/HomeFeed.tsx; web/src/components/search/useCategoryDirectory.ts. Existing shared dirty changes were preserved; the total Git diff is not exclusively this pass.
Regression script: web/scripts/desktop-discovery.mjs. Existing journey script gained a configurable BASE_URL.

## Rendered evidence

Local captures: web/qa-shots/oct4-desktop (not committed).

| Measurement | Before | After |
|---|---:|---:|
| Explore first useful media top, 1440px | 230px | 186px |
| Explore occupied opening columns, 1440px | 4 of 5 | 5 of 5 |
| Home opening items before module, 1440px | 8 | 10 |
| Home first useful media top | 191px | 191px |

After captures were visually inspected at normal size and with enlarged text. Product media dominates; utility navigation remains flat. No page overflow or overlapping measured cards occurred in twelve Home/Explore checks across 1280/1440/1920px and light/dark themes. Same-window resizing at 1920/1024/1440px passed. This is a scoped visual improvement, not proof of superiority to competitors.

## Verification

- Final production rebuild: 112 pages generated; compilation, lint and type validation passed after the caption/observer corrections. Output is retained in desktop-build-oct4.log.
- Final source: scoped ESLint and full TypeScript passed.
- Desktop discovery regression: all twelve geometry/theme cases, resize, URL selection, reload, item Back, clear and invalid-category recovery passed after the corrections.
- Keyboard: Enter activates department selection and aria-pressed exposes selection.
- Automated axe WCAG 2 A/AA and 2.2 AA tags: no violations across Home, Explore and selected-department Explore in both themes after the caption correction. This is not a full screen-reader certification.
- Enlarged text (125% root type size): no horizontal overflow in either theme; selected-department capture inspected.
- Search journey: direct URL, edit, Back/Forward passed; existing compact-keyboard regression also passed, without mobile design work.
- Production route smoke: 88/88 HTTP 200; zero recorded console/page errors. These checks preceded the final caption/observer correction and are not mutation or backend correctness proof.
- Diff whitespace checks passed for edited tracked production files.

## Research and remaining boundaries

The source ledger is research-marketplace-benchmarks-2026-10-02.md: official eBay filtering/tile guidance, public Evo and Pinterest Gestalt source, Depop documentation, dated firsthand Reddit reports, and a Stack Overflow restoration case checked against official Next/TanStack guidance. Public component code is not the competitors' private application source. Community reports are test scenarios, not prevalence evidence.

Interaction capabilities preserved: product opening, saves, editorial/story routes, category catalogue navigation, pagination and retries. Removed controls: duplicate desktop department pills only; equivalent selection remains in the rail. Loading/empty/error/refresh treatments are retained; no new fabricated backend state.

Remaining visual weaknesses: fixture photos sometimes mismatch titles; a six-column discovery layout on a capped widescreen canvas still warrants a density decision using real inventory. No competitor-side controlled usability or performance study establishes a superiority claim.
Remaining interaction/backend validation: live GET /feed/home pagination, GET /taxonomy/category-directory, signed-in GET /recommendations/:userId, and existing save/feedback writes were not exercised in this fixture-mode pass. Filtered empty results describe loaded discovery content, not an exhaustive catalogue query. Live fail/retry/offline and authenticated mutation behavior remain to be verified against a running backend.
Native validation: not applicable to this desktop-only scope; no native quality claim.
Commits: none. Screenshots, logs and this report remain local.
Status: IMPLEMENTED — LIVE ENDPOINT VALIDATION PENDING. The broader competitive-quality goal remains active.

## Self-evaluation

Accuracy 4/5: measured browser evidence and research boundaries are recorded; live contracts were traced but not exercised here.
Completeness 2/5 against the full competitive-quality request: this advances discovery, but authenticated/live journeys and a controlled competitor comparison remain unfinished.
Clarity 4/5: visible deltas and test limits are explicit; the repository-wide dirty diff still requires ownership care.
Actionability 4/5: canonical production components are edited and the desktop regression is runnable; deployment and real inventory verification remain.
Conciseness 4/5: detail is retained in this local report with a short user-facing update.


## Product photo inspection follow-up

Same workspace, branch and HEAD. Changed AppImage, PdpLightbox and PdpGallery; preserved existing dirty edits. Full-size photos now use contain instead of cover, with centered source placement. Desktop lightbox uses an opaque black stage to remove background-page distraction. Empty-image galleries disable the viewer opener. Other image consumers retain cover by default.

Evidence: rendered desktop viewer inspected; computed object-fit contain and black backdrop verified; zoom, next image load, Escape reset/close and focus restoration exercised. Scoped lint and TypeScript passed. Added web/scripts/pdp-photo-journey.mjs as a fixture-mode interaction regression. Current dev preview: http://localhost:3012/item/l1. The earlier 3013 production build predates this follow-up.

Research input: Depop's official seller photography guide stresses listing photography (https://sellers.depop.com/Depop_Seller_Photography_Guide.pdf); firsthand July 2026 cropped-condition complaint (https://www.reddit.com/r/Depop/comments/1uj17s0/good_or_fair_condition_cropped_from_photos_do_i/) provided a failure scenario, not prevalence evidence. The actual defect was independently found in AppImage: both local and optimized images forced object-cover inside a listing-level aspect-ratio frame.

Interactions preserved: existing zoom/pan/page/close. Navigation unchanged. No backend changes or fabricated data. Empty-photo disabled behavior inspected in source, not exercised against live missing-media inventory. Native sizing unchanged. Live endpoint and comprehensive product-state validation remain pending. No commits created. Overall competitive-quality goal remains active.
Regression detail: the initial immediate-click automation intermittently missed the viewer during development-page initialization. The persisted regression waits one second after network idle for hydration/detail-query settling and then passed. This does not prove immediate pre-hydration click reliability; verify that separately on the next production rebuild.

## Gallery readiness follow-up

Workspace/branch/HEAD unchanged. PdpGallery now uses the existing hydration hook to keep its thumbnail, paging and viewer buttons disabled until the mounted component can respond. No fixed-time product delay was introduced. The photo regression's one-second sleep was removed: it clicks after DOMContentLoaded with normal actionability waiting. Two consecutive immediate journeys passed, then the extended no-JavaScript/interactive journey passed. Pre-JavaScript output can be a loading skeleton or a seeded gallery depending on render state; the test accepts either while requiring no enabled viewer opener. This supersedes the earlier report's settling-delay workaround, but does not claim all app hydration paths are audited.

Scoped ESLint, TypeScript and diff checks passed. Production rebuild and production journey are being checked in this continuation. No new navigation, backend writes or mobile-sizing changes. Existing zoom, full-image containment, photo paging, keyboard close and focus return remain covered.

Primary guidance: https://playwright.dev/docs/next/navigations#hydration . It recommends gating controls on readiness, not adding arbitrary waits. Five instrumented dev runs opened successfully before this change; the intermittent earlier failure was not reproduced under instrumentation, so its exact event ordering remains unproven.

Live environment preflight: no local listeners on 4000/5432/6379/9000; Docker CLI is installed but its Linux-engine pipe is absent. No live endpoint verification was claimed. This is not a global blocker: desktop visual/interaction work can continue.

## Saved-section and search-retrieval follow-up

Same workspace, branch and HEAD. Files changed: web/src/app/saved/page.tsx and web/src/components/search/useSaveSearch.ts; regression web/scripts/saved-section-journey.mjs. Saved section is now canonical URL state (section=saved|boards|searches, default favourites). The existing tab grammar and content remain; unknown values fall back to Favourites. Changing sections preserves unrelated query parameters and does not force scroll-to-top. Reload, board open/return and browser Back retain the selected section.

Confirmed search-save notifications and duplicate-save notices now expose a View searches action leading to /saved?section=searches. The action is emitted on the existing confirmation callback; pending/error notifications are unchanged and fixture copy still says on this device. No persistence contract, auth or backend mutation behavior changed.

Verification: scoped ESLint and full TypeScript passed; URL/reload/board return/Back/invalid-value and confirmed-save-to-visible-saved-row browser regression passed in fixture mode on the dev server. Production rebuild pending at time of this entry. This implements the research report's durable intent and retrievable save recommendations. Production photo journey passed against the preceding production build without the former fixed settling delay.

Remaining: authenticated live search save/retrieval, offline behavior and server-confirmation failure paths require a running backend. The screenshot/layout work remains desktop-focused; no mobile sizing redesign. No controls removed; existing loading/error/empty states preserved. No commits created. Overall goal remains active.
Final Saved verification: the corrected regression selected an actual /collection/ or /moodboard/ card and passed on the final production build at :3013, including reload, item return, browser Back, invalid-section fallback and confirmed save → Searches → saved query row. Production build generated all 112 pages with compilation/lint/types successful. Automatically added verification-only tsconfig entries were removed. Preview process :3013 remains available; owned dev server :3012 was stopped to release resources.

## Shared switch geometry — 4 October

Workspace, branch, HEAD unchanged. Files: web/src/components/settings/Switch.tsx and web/src/components/ui/CheckMark.tsx (existing dirty/untracked work preserved). Both switch renderers now derive the on-position from track width minus thumb width and the off-state inset. Before: the on thumb had 1px right clearance versus the off thumb's 4px left clearance. After: both are 4px at 16px root type and 4.75px at 20px root type. Visible track size and hit-area expansion remain unchanged.

Browser geometry and Space-key toggling passed in light/dark at both sizes. Scoped ESLint, TypeScript and diff checks passed. Regression: web/scripts/switch-geometry.mjs. No backend or navigation changes; disabled and aria-checked semantics preserved. No new data or success claims. This two-component geometry change has not yet been included in the :3013 production build; :3012 is the current source preview.

Docker Desktop startup was requested through its installed CLI to enable live verification; startup command returned successfully, but the engine was not yet reachable at the first subsequent check. No containers, volumes or database records have been changed in this attempt.
Docker startup follow-up: Desktop/backend processes exist, but the engine named pipe remains unavailable and the backend log reports the local Linux engines stopping. The CLI status request did not complete and was cancelled. No reset, WSL shutdown, volume operation, container recreation or database migration was attempted. Live verification remains pending; further OS-level repair is not being silently folded into the desktop-design task.

## Desktop department controls — 5 October

Workspace/branch/HEAD unchanged. Expanded automated commerce audit covered /browse, /item/l1, /saved?section=boards and /bag in both themes. Browse exposed nine invalid list-item relationships inside a radiogroup in each theme; the other sampled pages had no automated violations.

RefinementRail now renders native radio inputs with the existing RadioMark styling, label hit areas and visible keyboard focus. Selection handlers and counts are retained. BrowseClient no longer remounts RefinedResults on each category change; CategoryClient keys only by department slug, preserving focus and density across subcategory changes. A native-keyboard regression first caught the focus loss caused by the old key, then passed after the owner-layer fix.

Evidence: web/scripts/department-radio-journey.mjs passes arrow selection, focused selected input, Tab leaving the group, retained compact density and axe WCAG 2 A/AA + 2.2 AA tags on Browse and Women category in both themes. Local focused-radio capture: web/qa-shots/oct4-desktop/browse-radio-focus-oct5.png. Primary guidance: https://www.w3.org/WAI/ARIA/apg/patterns/radio/ . Automated clean results are not a complete screen-reader audit.

Files changed in this pass: RefinementRail.tsx, BrowseClient.tsx, CategoryClient.tsx and the regression script. Existing dirty changes were preserved. Full TypeScript initially found an unrelated JSX comment placed directly inside a ternary in AuctionsLiveScope.tsx; moved that comment before the expression without changing auction behavior. TypeScript recheck is pending in this entry. Scoped lint and diff checks passed for search changes.

Navigation destinations and data contracts unchanged. Loading, empty, error, pagination and filtering preserved. No mobile sizing redesign, fabricated data or new backend mutations. Live backend validation remains pending. No commits created; overall goal remains active.
Final follow-up: full TypeScript passed after the auction comment correction. Visual review found the initial outward radio focus ring clipped at the rail edge; switched to an inset focus ring while retaining a visible 2px indicator. Latest department changes are source/dev verified, not yet part of the older :3013 production build.

## Browse department persistence — 5 October

Workspace/branch/HEAD unchanged. BrowseClient department scope now reads ?department= from the URL, preserving the existing ?category= facet codec. Selection merges with current URL parameters and removes conflicting category facets in the same router write; All removes department while retaining sort and other refinements. No new backend contract or persistence system.

Production build passed (112 pages, compilation/lint/type validation). Production :3013 regression web/scripts/browse-scope-journey.mjs passed department + sort selection, reload, opening an actual item, browser Back and atomic conflicting-category clearing. web/scripts/department-radio-journey.mjs also passed all four Browse/Women light/dark cases on this production build, including native keyboard behavior, retained density/focus and automated accessibility checks. Earlier isolated dev first-click timeout did not recur in this production sequence; do not generalize this into a claim that every hydration path is audited.

This production build also includes the preceding radio and switch geometry changes. No screenshots/logs committed, no commit created. Current preview http://localhost:3013/browse. Remaining state review: externally supplied unknown department values should receive clearer empty-state recovery; live API/auth/offline verification is still pending. The competitive-quality goal is not marked complete.

## Research-to-implementation continuation — 5 October

Workspace: C:\Users\User\Desktop\thryftverse-upgrade
Starting branch: feat/product-detail-contract-media-device-closure
Starting HEAD: 05fddc78cc369d75fa9749e6dea24c4ad6e84562
Execution mode: desktop web only; existing dirty work preserved; no commit/push.

Read the October 5 deep-craft audit and wave-24 implementation plan from the working tree. Checked their claims against the current source and browser: the skip link already lives in app/layout.tsx and correctly focuses main-content, so the audit's missing-link finding is stale. Existing CollapsibleChrome and Rail implementations also mean these requirements must be verified rather than duplicated.

Reproduced a shared toolbar defect: focusing Browse's density button, then scrolling 700px, made its computed visibility hidden and moved focus away from it. CollapsibleChrome now retains visibility while focus is inside, composes caller focus/blur handlers, and resumes scroll retreat after focus leaves. This preserves current motion, geometry and pointer behavior.

Completed the pending unknown-department recovery. Browser confirms Department not found, All departments returns to browse while retaining min=20 and sort=price-asc. Invalid department scopes no longer expose Save search. The shared results engine and API contract remain unchanged.

Validation: desktop-chrome-journey.mjs passed four theme/motion combinations at 1440x900 (light/dark, normal/reduced motion), focus retention, blur retreat and upward-scroll reveal, skip-link target focus and invalid-scope recovery. Screenshots retained locally under web/qa-shots/oct5-desktop and visually inspected. Unknown-department axe scan returned zero WCAG 2 A/AA and 2.2 AA tagged violations; this does not substitute for a screen-reader audit. Scoped lint and full TypeScript passed before final production build. Build outcome recorded below when finished.

Limits: fixture-mode data, no live API/auth/offline validation. These changes close verified interaction gaps; they do not establish that the entire product exceeds competitors. Historical report scripts/captures were absent from the current checkout, so this pass created and ran a new reproducible desktop journey rather than relying on those historical artifacts.

Self-evaluation: accuracy 4/5 (browser evidence, live-data limits explicit); completeness 2/5 against the whole competitive-quality objective (only this researched slice verified); clarity 4/5 (findings distinguished from stale audit statements); actionability 4/5 (implemented source and executable journey); conciseness 4/5 (cumulative report retains necessary history). Next improvement: verify remaining research gaps against rendered desktop surfaces and separately validate authenticated live behavior when the backend is available.

Final verification: optimized production build passed, including lint/type validation and 116/116 static pages on this current checkout. The complete desktop-chrome journey passed again against the production server at http://localhost:3013. Build-only tsconfig includes were removed. Production preview opened in Codex. Status: IMPLEMENTED — LIVE ENDPOINT VALIDATION PENDING. No commit created.

## Wave-24 rail verification and repair — 5 October

Same workspace, starting branch and HEAD as the preceding entry. Previous goal turn classified as progress: source fixes and production browser evidence. This turn inspected the current wave-24 plan and shared Rail consumers across discovery, collections, PDP, live and seller surfaces.

Reproduction on the production snapshot: four fitted shelves (home Poster stories/Looks to shop; Explore curated collections/Looks and moodboards) exposed two disabled arrows at opacity 1 on hover. This contradicts the shared rail's no-overflow/no-controls contract and adds nonfunctional media chrome. The shared Rail now renders paging controls only while overflow exists. A separate reveal wrapper owns hover/focus opacity, letting IconButton retain its truthful disabled opacity. ResizeObserver also watches the direct card roots and rebinds when React children change, so content expansion/collapse updates overflow even if the viewport width stays fixed. Edge state updates bail out when unchanged.

Desktop regression: web/scripts/desktop-rail-journey.mjs passed normal/reduced motion, Enter/Space paging to both boundaries, disabled-state styling, no controls for a fitted Explore shelf, and a fixture DOM card-size expansion/contraction without viewport resize. Screenshots: web/qa-shots/oct5-desktop/rail-before.png and rail-after-no-preference.png; after image inspected. Full TypeScript and scoped lint passed. Production build/verification follows below.

Current evidence against wave-24 requirements:
- A, skip link: verified in prior production journey; root layout owns it. Current-page semantics exist on DepartmentNav and HeaderDepartmentRail; utility navigation still needs a fuller current-state review.
- B, collapsing chrome: implemented; focus retention now verified. Header source remains 72px plus separator, so the plan's literal <=70px target is not proven/met. Changing that shared geometry requires coordinated sticky offsets, not a cosmetic local override.
- C, raw component color leaks: targeted search for rgba() and bg/text/border black/white alpha classes returned no matches; semantic scrims and CSS mask colors must remain distinguished.
- D, rails: defect reproduced and fixed in shared owner. TrendingTopics is deleted in the working tree. SellerNote, AuctionEndedState and ProfileInfoBanners share rounded-lg/border-border/bg-surface-alt notice grammar (plan's older rounded-xl wording has drifted from current tokens).
- E, sparse boards: production My bids shows two real fixture rows followed by the quiet ListEnd and Browse live auctions action; Notifications also ends explicitly. Screenshots retained locally. Broader sparse-surface coverage remains incomplete.

Follow-up discovered during inspection: My bids' Ending soonest toggle sorts within status groups while outbid rows always lead. Verify whether the selected control's label promises global chronological sorting and repair that mismatch if confirmed. Do not count a presence-only source scan as interaction proof.

Limits unchanged: desktop only, fixture evidence; no live backend verification, no commit/push. Goal remains active. Self-review: accuracy 4/5 with direct reproductions; completeness 2/5 for the entire research programme because requirements above remain unverified; clarity/actionability/conciseness 4/5, with executable regression and explicit outstanding gaps.

Sorting follow-up closed in source: reproduced on production with Ending soonest selected (4h29m outbid row preceding 2h59m winning row). MyBidsPage now applies the selected deadline comparator to the merged active set; default still groups outbid, winning and unresolved bids with newest-first order inside each. No data contracts, money actions or row capabilities changed. web/scripts/my-bids-sort-journey.mjs passed default → selected → restored order in the actual fixture browser. The first rail-only build was deliberately cancelled after compilation so the final build can validate both fixes together; no concurrent build process remained before restarting.
