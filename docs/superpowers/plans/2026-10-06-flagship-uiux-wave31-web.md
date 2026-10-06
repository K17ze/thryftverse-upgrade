# Flagship UI/UX Upgrade — Web (`web/`) — Wave 31 onward

**Date:** 2026-10-06 · **Scope:** `web/` (Next.js 15.5.26, 144 routes) only, per scope decision
**Authority:** [web/DESIGN-SYSTEM.md](../../web/DESIGN-SYSTEM.md) · [AGENTS.md](../../AGENTS.md) §4 Anti-AI-Made Design ·
[docs/research/uiux-parity-2026-10/95-parity-matrix.md](../research/uiux-parity-2026-10/95-parity-matrix.md) ·
[.flagship/uiux-parity-2026-10/rubric.md](../../.flagship/uiux-parity-2026-10/rubric.md) · `.flagship/wave25..wave30`
**Mode:** plan only; Wave 31 kickoff brief at §8 is ready to execute on approval.

---

## 1. Where we actually stand (measured today, not inherited)

The scoring rubric is the repo's own: `0 absent · 1 ad-hoc · 2 defined · 3 managed (tooling-enforced) · 4 flagship
(beats the best competitor, with field evidence)`. **3+ requires evidence, not intent.**

Today the web app scores **3 on 17 of 18 axes and 2 on one** (F — social/creator/editorial). That is not a polish
problem. Thirty waves have already bought the token grammar, the primitives, the state coverage and the detectors.
What separates 3 from 4 is four specific things, and none of them are styling:

| # | The real gap | Why it caps us at 3 |
|---|---|---|
| 1 | **App-feel at the navigation layer** — 144 routes, **0** View Transitions, **1** explicit `prefetch`, no cache components, no optimistic server-state writes | Competitors feel instant because navigation is prefetched and optimistic. No prior wave touched this axis at all. |
| 2 | **Field evidence** — the performance gate is lab-only, the visual gate's baselines are ephemeral per-runner caches, two CI jobs are `continue-on-error` | "Managed" claims must survive a real deploy and a real user. [perf-budgets.json](../../web/perf-budgets.json) says it outright: *"enforcement awaits a reporting query over the analytics_events sink."* |
| 3 | **Capability gaps competitors actually ship** — an itemised `VerificationRecord` QC artefact with per-path SLA and payout-on-verification; a rolling discovery-diversity metric; a multi-item order write path (the Wave-30 combined-postage *pricing* model landed; the order *line items* did not); size-scoped sale history (blocked on variant/SKU entities); a per-image natural-dimension contract; a production visual-search encoder; a search-eval corpus wide enough to certify relevance | A capability we don't have cannot be polished into parity. Verified today: `grep VerificationRecord` → 0 hits in the repo. |
| 4 | **Axis F sits at 2** — no cutout pipeline, no franchise/Selection object, no reshare loop | This is the only axis where a competitor (Depop/Grailed/Pinterest) is two whole levels ahead. |
| 5 | **Nothing in the October research ledger is committed** | The evidence that justifies every "3" in this program is one `git clean -fdx` away from not existing. |

### 1.1 Environment verification (run today, 2026-10-06)

| Check | Result |
|---|---|
| Node / npm / pnpm / git / Playwright | v24.16.0 · 11.17.0 · 11.10.0 · 2.54.0 · **1.63.0** — all present |
| `web`, `frontend`, `backend/api` node_modules | installed; `web/.next` build present |
| `npx tsc --noEmit` in `web/` | **clean (exit 0)** |
| `node scripts/anti-patterns.mjs` | **12/12 enforced detectors clean, 0 violations** (report: [.flagship/upx-2026-10/upx2-anti-patterns.md](../../.flagship/upx-2026-10/upx2-anti-patterns.md)) |
| CSS coverage (last generated report) | 1,400 tokens checked, **1,395 present, 0 missing**, 5 local — green |
| `node packages/tokens/bin/compile.mjs --check` | **FAILS locally (reproduced 3× today, 10 violations)** — every mirrored region differs by one byte: `expected "…;"` vs `actual "…;\r"`. Byte census: [web/src/app/globals.css](../../web/src/app/globals.css) is 39,552 bytes with **1,120 CRLF line endings**; [packages/tokens/dist/globals.css](../../packages/tokens/dist/globals.css) is 38,808 bytes with **811 CRLF and the rest LF** — the two mandated-identical mirrors have inconsistent line endings and neither is clean, with **no `.gitattributes` in the repo** to pin them. Wave 30 already hit and "fixed" this ([campaign-status.md:19-21](../../.flagship/wave30/campaign-status.md#L19-L21): *"CRLF contamination normalized via tokens:compile rewrite; drift gate green again. NOTE: gate is byte-exact incl. line endings — Windows autocrlf checkouts can false-positive"*) — and it is red again. The same step is a CI job ([ci-gates.yml:338](../../.github/workflows/ci-gates.yml#L338)) where it passes. The gate is real; it is unreadable on this machine, and it will keep re-opening. |
| Docker daemon | **not running** (no pipe); no `.env`, no `web/.env.local`, no `.env.production` |
| Web data mode | therefore **`NEXT_PUBLIC_DATA_MODE=fixture`** is the only runnable mode today |
| Working tree | branch `feat/product-detail-contract-media-device-closure`. `git status --porcelain` reports **1,094 collapsed entries**; `--porcelain -uall` reports **4,951 paths, 4,028 of them untracked** (+22,697 / −6,568 on tracked content). Per area, expanded: `web/src` 886 (61 new files, 825 modified), `backend/api` 88 (53 new), `web/scripts` 33 (26 new), `frontend/src` 50 (7 new). 36 commits exist since 2026-10-01 (HEAD `05fddc78`), so this is a *landing* problem, not an abandoned branch |
| Research ledger | **`docs/research/uiux-parity-2026-10/` is entirely untracked** — all 7 files, including `95-parity-matrix.md` and `96-research-refresh-2026-10.md`, plus 5 earlier plans under `docs/superpowers/plans/` and the whole `research/audit-views/` artifact tree. The documents that justify every "3" in this program exist only on this machine. Highest-priority checkpoint item. |
| Database | migrations **345–354 written, never applied** (no local DB). 352/353/354 gate the vitals sink, egress/receipts, and the Wave-30 postage model — so three shipped features are un-verifiable at runtime today |
| Wave 30 | **7/7 DONE and documented** ([campaign-status.md](../../.flagship/wave30/campaign-status.md), reports A,B,C,E,F,G,H,T1–T3 all present — my earlier read of this row was stale). What is *not* finished: the whole wave is **uncommitted**, migrations **346–354 are pending staging**, and F leaves **8 colour-contrast-over-media findings queued for human rendered-pixel judgment** ([manual-review-queue.md](../../.flagship/a11y-triage/manual-review-queue.md)) |

### 1.2 Drift census I measured first-hand (all `web/src/**/*.tsx`)

```
rgba( 3   rgb( 2   (bg|text|border|from|to)-(white|black)/ 0   aspect-[ 0   text-[N 2
leading-[ 0   tracking-[ 0   duration-[ 0   backdrop-blur 0   transition: 5
style={{ 136   IntersectionObserver 13   content-visibility 3
aria-live 48   aria-current 17   prefers-reduced-motion 10
Skeleton 1,749   EmptyState 419   view-transition 0   prefetch 1
```

Read that carefully: **the token grammar is essentially clean** — the 2026-10-05 deep-craft findings about 27 colour
leaks, dead aspect rungs and a missing skip link are already closed ([layout.tsx:95](../../web/src/app/layout.tsx#L95)
renders the skip link; `TrendingTopics.tsx` no longer exists). Re-opening those would waste a wave. What is
*genuinely* open is the right-hand side of that census: **no View Transitions, effectively no prefetching, 136
`style={{` literals with no triage gate, and 17 `aria-current` sites across 144 routes.**

Two measurement notes, because a plan built on a wrong number re-does the wrong work:

- `rgba(` totals **61** across `web/src/**.{ts,tsx}` — but **all of them are in the token definition layer**
  ([theme/tokens.ts](../../web/src/theme/tokens.ts), [lib/accent/accent.ts](../../web/src/lib/accent/accent.ts)),
  which is exactly where a raw colour is allowed to live. Component-level colour literals are 2 files
  (a `PulseFeedSkeleton` shimmer gradient). There is no colour-leak programme to run; there is a **detector scope
  fix** — the raw-colour detector inspects components and never sees the token files, so "0 violations" does not
  yet mean the token layer itself is reviewed.
- Counts are line counts, not match counts. A matcher counting occurrences reports 137 `style={{` and 18
  `aria-current`; counting lines gives 136 and 17. Use one method in the detector and record it.

### 1.3 What is already strong — do not re-litigate (settled with rulings)

- Focus ring (2px/2px `:focus-visible`), press grammar (`.pressable` scale 0.975 / 120ms), motion capability-gating,
  density system, single icon family, 5-rung radius grammar, two-role pill rule, `ui/Section` composition.
- **Ruled divergences** (from [95-parity-matrix.md](../../docs/research/uiux-parity-2026-10/95-parity-matrix.md) §"Deferred with ruling"): offer windows 48h–168h + 30-min reservation vs Depop 14d; first-accept-wins multi-offer; hover = background mutation; our own closed type/radius/height vocabularies; the mobile bottom tab bar (deliberate 1:1 native port); masonry via grid-flow + ResizeObserver rather than a DAG solver.
- Closed and verified in-wave: BidContractLegend, rulebook surfaces (`/help/ranking|promotion|verification|fees`), PreBid, per-listing market book, server-priced bundle discounts, per-item postage truth, MIND `DataTable` + combobox grammar, `?page=N` deep pagination, dual-thumb price slider + real price histogram, Top Seller programme, Boost Shop, listing templates, QR drop-off, multi-object visual search, skip link, `/accessibility` statement, axe blocking gate.

A plan that ignores this list is a plan that re-does work.

### 1.4 What earlier waves recorded and did not close (consolidated register, verified against the artifacts)

Everything below is a citation, not an invention. It is the working queue Wave 31+ executes against, and it is the
part of the program that a fresh session would otherwise re-discover from scratch.

| Sev | Open item | Where it was opened | Where it lands here |
|---|---|---|---|
| P0 | No `VerificationRecord` (itemised checks, 3-state verdict, per-path SLA, payout-on-verification) | wave-25 audit; still 0 hits in code | Wave 33 |
| P0 | Field CWV enforcement fails open (no traffic, `continue-on-error`) | W28-G → W29-C → W30-B | Wave 34 |
| P0 | No per-image `naturalWidth/Height` in the media contract → no provable CLS for arbitrary imagery | W24/W25 | Wave 32 |
| P0 | Axis F at 2 (cutout pipeline, Selection/franchise object, reshare loop) | never scheduled | Wave 35 |
| P1 | Visual-search encoder is a labelled NON-PRODUCTION reference server; no backfill; region-1 facet still bounds the candidate pool | W26-G → W28-E → W30-E | Wave 33 |
| P1 | No multi-item order write path (one `POST /orders` per listing, no line items) | W26-B | Wave 33 |
| P1 | Search-eval corpus too narrow to certify relevance (22 listings / 16 queries); `eval:search` not in CI | W28-H | Wave 33 + §5 |
| P1 | No rolling discovery-diversity metric | W25 | Wave 33 |
| P1 | Size-scoped sale history blocked on variant/SKU entities | W26+ | Wave 33 |
| P1 | Component-tier visual regression never shipped with the design system | W28-I2 (partial) | Wave 34 |
| P1 | `ui/SegmentedControl` (35 importers) and `Chip` have two-line specs; IconButton/Notice/DataTable/RangeSlider/Section thin; "four aspect ratios" vs five rungs in the docs | W29 G8–G9, R3 review | Wave 33 |
| P1 | Live selling streams uncaptioned — already admitted publicly on `/accessibility` | W26 → W29 axis G | Wave 33 |
| P1 | No manual assistive-technology pass; 8 colour-contrast-over-media findings queued for human judgment | W28-I1 → W30-F | Wave 31-A (judgment) + Wave 34 (pass) |
| P1 | Shipping-path trust taxonomy (verify-then-ship / pre-verified / instant) unpublished | W25 | Wave 33 |
| P2 | `a11y:triage`, `ui-contract`, `journey`, `route-smoke`, `eval:search` exist and are never invoked by any workflow | W28 | §5 |
| P2 | Money-field drift: `platformFeeAmountGbp` literals 0.05/0.70, postage folded into the fee base | W26-F2, W28-M6 | Wave 31-A (truth audit while landing commits) |
| P2 | Copy truth: payout "1–2 working days" vs seed "1–3 business days" left unreconciled | W25 → UPX-8 | Wave 33 (copy must match the real SLA once 346–354 run) |
| P2 | Dead code: `useSearchSubmit.ts` (0 importers), `useStableFrameCallback.ts` (1 internal consumer, comment names a deleted file) | this plan | Wave 31-F |
| P2 | 29 `h-11 w-11 rounded-full` icon-button clones + ~18 `Notice` candidates in foreign-owned files | W29 R2 review | Wave 34 (primitive adoption) |
| P3 | AgentsHub hairline repair and `--text-body-strong` doc fix are code-complete but never visually confirmed | W29 R1 | Wave 31-E (baselines make it checkable) |


---

## 2. What "flagship (4)" means for this repo — three conditions

1. **Field evidence beats lab evidence.** An axis reaches 4 only when a real user path is measured (CWV p75, a committed
   visual baseline, an accessibility statement backed by an assistive-technology pass), not when a detector is green.
2. **Capability parity where the competitor ships the capability and we don't.** Where the difference is a *product
   decision* (combined-parcel pricing) the decision is made explicitly, documented, and then implemented — never
   left as an implicit "partial".
3. **App-feel: instant, continuous, uninterrupted.** Navigation that never blanks, media that never reflows, state
   that updates before the round-trip, and chrome that recedes when content wants the screen.

The anti-AI policy ([AGENTS.md](../../AGENTS.md) §4) stays a hard constraint on every item: no decorative chrome in
place of composition, no label-anything, no duplicate headings, no placeholder media, no symmetric 3-card layouts,
no motion without intent, one grammar per surface. **New mechanisms must arrive with a detector, not an adjective** —
that is the rule that has kept 12 detectors at zero violations for four waves.

---

## 3. Research refresh — 2026-10-06 (live sources)

`web_search` is unavailable in this environment (no search API key), so this refresh used direct fetches of primary
sources. Everything below is dated today.

| Finding | Evidence | Class | What we do with it |
|---|---|---|---|
| **Next.js 16.3 is the current stable line** (16.4.0-canary.63 published today, 2026-10-06); `15.5.26` — the version `web/` runs — is a maintained prior line patched to the same September security fix | [Next.js blog RSS](https://nextjs.org/feed.xml), [GitHub releases](https://github.com/vercel/next.js/releases), [security update notice](https://nextjs.org/blog/upcoming-nextjs-security-release-september-22-2026) | Primary | Adopt 16.3 as a headline workstream (per decision), gated by §4 W31-C. |
| **Instant Navigations = Cache Components + Partial Prefetching**: `'use cache'` + `cacheLife`/`cacheTag` guarantee a route has UI to show immediately; `prefetch={true}` brings a *detail* page's layout prefetch even for dynamic links; mutations revalidate cached views across pages | [Building App-like Experiences with Next.js 16.3](https://nextjs.org/blog/building-app-like-experiences-with-nextjs-16-3) (2026-08-18) | Primary | This is precisely the untouched axis §1 row 1. It is the highest-leverage single move available. |
| Turbopack chunking improvements landed as experimental features in 16.3; `next analyze` ships with a bundle-optimizer agent skill | [Turbopack chunking post](https://nextjs.org/blog/turbopack-chunking-in-nextjs-16-3) (2026-09-03), 16.4 canary notes | Primary | Use `next analyze` as the measurement tool for the JS-budget burn-down (§5 gate G2). |
| Core Web Vitals remain LCP / INP / CLS with Google "good" thresholds; our [perf-budgets.json](../../web/perf-budgets.json) already encodes 2500/200/0.1 per surface | [web.dev/articles/vitals](https://web.dev/articles/vitals) | Primary | Keep the budgets; the work is *field enforcement*, not new numbers. |
| Our own competitor benchmark corpus is **1–4 days old** (docs dated 2026-10-02 / 10-05: eBay Evo/MIND, Pinterest Gestalt, Vinted, Vestiaire, Whatnot, Depop, Grailed + the 96-research-refresh) | repo `docs/research/uiux-parity-2026-10/` | Internal, current | Re-verify only at decision points (flagship-autopilot freshness rule), not as a re-audit wave. |

**Not adopted:** Next 16.4 canaries (unstable), and any claim about React Compiler stability — `frontend/` pins
`babel-plugin-react-compiler@1.0.0` but its stable status was not independently verified today; it is out of web scope.

---

## 4. The wave plan

Each wave is a set of independent tracks with an owner, a bounded file surface, a **machine-checkable** acceptance
gate, and an evidence artifact written under `.flagship/waveNN/`. No track ships without its gate.

### Wave 31 — Foundation, truth, and the platform step (the kickoff, §8)

| Track | Objective | Acceptance gate |
|---|---|---|
| **31-A Checkpoint, migrations, gate integrity** | Land Wave 19–30 as a reviewed commit series on this branch — code, `.flagship/` reports, and **`docs/research/uiux-parity-2026-10/` (currently 0 tracked files)**; apply migrations **346–354** against a real Postgres so the vitals sink, egress receipts and postage v2 are verifiable at runtime; **make the drift gate immune to line endings**: add `.gitattributes` (LF for sources, explicit LF for `packages/tokens/dist/*` and the mirrored `web/src/app/globals.css`) *and* normalise newlines inside `compile.mjs --check` so a Windows checkout can never false-positive again. | `git status --porcelain` empty; `npm run tokens:check` exit 0 **on this Windows machine and in CI**; `migrate` applies 346–354 with no down-revisions; the 8 queued contrast-over-media items each carry a written judgment. |
| **31-B Live data mode, for real** | Docker daemon + `docker compose up` (api/postgres/redis/minio/ml/key), a checked-in `web/.env.local.example` with `NEXT_PUBLIC_DATA_MODE=live`, `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_MEDIA_HOSTNAMES`; a `scripts/live-runtime-check.mjs` smoke that proves the web app renders against the API with real media. | `/health` 200; route-smoke ≥90 routes 200 **in live mode**; zero fixture hosts reachable from a live-mode build (already enforced by [next.config.ts](../../web/next.config.ts) — prove it, don't trust it). |
| **31-C Next.js 16.3 gated adoption** *(headline)* | Isolated spike on a worktree: follow the 16.x upgrade guides, apply codemods, then enable `cacheComponents` + `partialPrefetching` on **three routes only** — `/`, `/search`, `/item/[id]`. Measure with `next analyze` and the existing lab gate before/after. | Diff of first-load JS per surface vs [perf-budgets.json](../../web/perf-budgets.json); INP/TTFB/FCP/LCP deltas recorded; all 12 anti-pattern detectors still 0; route-smoke unchanged; **adopt only if every budget improves or holds**, otherwise record the measured reason and stay on 15.5.x. |
| **31-D Chrome budget & navigation semantics** | Measured pinned chrome today ([globals.css:483-501](../../web/src/app/globals.css#L483-L501)): `h-14` (56px) header + a 68px bottom bar under 768px; `h-16` (64px) + department rail in the md–lg band (the documented `scroll-padding-top: 107px`); 64px at ≥1024px — and on home a **second sticky row** (the 54–61px feed bar) pushes the real occupied band to ~120px, against a Pinterest-class ~70px. Implement collapse-on-scroll-down / reveal-on-scroll-up for that second row (the Linear/eBay pattern), keep hairlines rather than blur, and audit `aria-current` across DepartmentNav, rail navs, tabs, pager and breadcrumbs — 17 sites is thin for 144 routes. | A `chrome-budget` detector: total pinned chrome ≤ a token-declared budget on the declared visual surfaces; `aria-current` coverage report attached to the a11y gate artifact. |
| **31-E Durable visual regression** | The surface list already exists and is good: [_visual-surfaces.mjs](../../web/scripts/_visual-surfaces.mjs) declares **16 surfaces, each with a written `why`**. Measured today: **16 baselines captured, every one `__dark`, 0 tracked in git** — they live in an untracked `research/audit-views/visual-baseline` cache the gate reads by default ([visual-gate.mjs:40](../../web/scripts/visual-gate.mjs#L40)). So half the theme matrix has no baseline and the whole set is one `git clean -fdx` from gone. Commit the declared 16 × {dark, light} set to a tracked store the CI job restores; keep `visual-gate` blocking with an explicit approve path. | `npm run visual:capture && npm run visual:gate` reproduces a pass from **committed** baselines on a fresh clone, with **no `NO-BASELINE` verdicts** across the declared 16 for both themes; a deliberate 2px regression fails it. |
| **31-F `style={{` triage** | 136 inline-style sites with no rule. Classify each as (a) computed geometry that legitimately belongs there, (b) token-replaceable, (c) defect. Fix (b)/(c); encode (a) as an allow-list with reasons in the detector. | Count reported per class in `anti-patterns.mjs`; class-(b) count drops to 0; the classification file becomes the record. |

### Wave 32 — App-feel: the axis nobody has touched

1. **View Transitions across the commerce funnel.** 0 uses today. Tile → PDP, PDP → same-seller PDP, bag → checkout,
   search → refined results. Duration/easing from the existing motion tokens only; `prefers-reduced-motion` backstop
   (10 guard sites today — extend the pattern); no transition may move a media object's geometry.
2. **Partial prefetching as a product decision, not a flag.** `prefetch={true}` on every tile that links to a detail
   route, deliberately (cost-aware: it is a real network budget). Prefetch budget measured against the JS budgets.
3. **Optimistic writes with truthful rollback.** Heart/saved, watch, follow, bid-arm, offer-accept: UI commits
   immediately, server truth reconciles, failure reverts with a visible, non-verbose reason. This is the behaviour
   flagship marketplaces feel like and the behaviour a lab test cannot see.
4. **Media geometry truth end-to-end.** Add `naturalWidth`/`naturalHeight` to the media wire contract so masonry and
   skeletons compute from real data instead of an assumed rung (axis K's only remaining item).
5. **Rails and end-of-list quietness.** Edge-fade + chevron affordances on horizontal rails (desktop, capability-gated);
   audit sparse surfaces (`/my-bids` and board surfaces) so a short list ends quietly instead of in dead whitespace.

**Gate:** the lab gate records a navigation-time budget — a click on a prefetched tile renders a painted frame within
a declared ms on the declared surfaces; the visual gate proves nothing reflowed (CLS-0 skeletons preserved).

### Wave 33 — Capability parity (what a polish wave cannot close)

| Gap | Close it with | Axis |
|---|---|---|
| Itemised QC artefact, 3-state verdict, per-path SLA | A `VerificationRecord` the buyer can actually read on PDP/order: the checks performed, the verdict, what happens if it fails, and the SLA for *that* path. Pair it with the shipping-path trust taxonomy (verify-then-ship / pre-verified / instant) and payout-on-verification, which is the part competitors sell and we don't yet say | I |
| Rolling discovery-diversity metric | DPP / soft-spacing on the `/feed/discover` slate + a published metric in the search-eval harness (axis Q has the harness; this is the missing measure) | E, Q |
| Multi-item order truth | The **combined-postage pricing model already landed** in Wave 30-A (`PRICING_MODEL_VERSION .3`, `354_combined_postage.sql`, `postageModelV2.test.ts`, both clients). What is missing is applying 345–354, writing the missing A-report, and the **order write path itself**: today it is one `POST /orders` per listing with no line items. Quote the parcel truthfully at bag time over real line items | H |
| Production visual-search encoder | Wave 30-E shipped a header-labelled **NON-PRODUCTION** reference encoder plus a smoke. Ship the real encoder + backfill, then lift the region-1 colour/category facet that still bounds the multi-region candidate pool while `similarityMethod` claims `media_embedding` response-wide | Q |
| Search-eval corpus width | 22 listings / 16 judged queries is too narrow to certify marketplace relevance — widen the judged set, put `eval:search` in CI, and measure the mobile long-press visual-search entry that has no parity measurement today | Q |
| Size-scoped sale history | Variant entities for size-scoped market data on PDP; until then the honest scope-down stays and is *labelled* | C |
| Deeper seller analytics | Seller-hub analytics against the same truth rules as the market book — no aggregate without a count | J |
| Live-caption coverage | Public `/accessibility` already admits live selling streams are uncaptioned. An uncaptioned live surface is an unmet AA obligation, not a note — caption or gate the live surfaces | G, M |
| Design-system spec debt | `ui/SegmentedControl` has **35 importers** and a two-line entry ([DESIGN-SYSTEM.md:162-163](../../web/DESIGN-SYSTEM.md#L162-L163)); Chip, IconButton, Notice, DataTable, RangeSlider, Section are similarly thin, and :102 still says "four aspect ratios" beside five rungs. A system other teams must adopt needs per-component state/motion/hit-area specs, not a name | N |
| Per-script line-height files | Locale-specific line-height tables in the boot path (Gestalt comp-web-font pattern) | R |

**Gate:** each item ships with a test that asserts the *user-visible* truth (a rendered QC checklist, a rendered SLA, a
quoted combined-parcel price), not just a DB row.

### Wave 34 — Enforcement & field evidence (this is what makes 4 real)

- Promote `css:coverage` and `web-runtime-performance` from `continue-on-error` to blocking in [ci-gates.yml](../../.github/workflows/ci-gates.yml) once the known findings burn down.
- **Field CWV budget gate**: a CI/nightly job reads `GET /admin/metrics/vitals` (p50/p75/p95, already shipped in W29-C) and fails when a surface exceeds its own budget from [perf-budgets.json](../../web/perf-budgets.json) for two consecutive windows.
- **Manual assistive-technology pass** over the 28 open axe "needs-review" findings + the highest-value flows (NVDA/JAWS + VoiceOver-equivalent), written into `/accessibility` as the "measures" and "known limits" it already promises. This is the only remaining item on axis M.
- **Anti-AI register grows to cover app-feel**: a detector for transitions that move geometry, a detector for un-prefetched primary tiles, a detector for chrome exceeding its budget, a detector for optimistic writes without a revert path.
- Publish `@thryft/tokens` as a real registry release with a component tier (axis N's remaining item), and ship component-tier visual regression with it — the benchmark (`@ebay/skin`) runs its per-component snapshots *inside* the design-system package, which is why its consumers can't drift. Our baselines are page screenshots we own; that is a weaker guarantee than the one the benchmark ships.
- Adopt the primitives we already wrote: 29 `h-11 w-11 rounded-full` icon-button clones and ~18 `Notice` candidates sit in foreign-owned files. A primitive that 35 files import but two lines describe is not a system.

### Wave 35 — Axis F (social/creator/editorial): 2 → 3, with a vertical slice

This is the only axis two levels behind, and it needs a product decision, not a refactor. Slice: **one** editorial
object (franchise/Selection), **one** cutout path (background removal on a media surface that shows it), **one**
reshare loop with a real recipient. Anything larger here is a different programme.

---

## 5. Gate matrix (what must be green, and what to add)

| Gate | Today | Target |
|---|---|---|
| `tsc`, `eslint`, `anti-patterns` (12 detectors) | green, blocking | stays blocking; detectors +4 (app-feel class) |
| `tokens:check` | **red (10 violations, line-ending drift)** | green on this Windows machine **and** CI: `.gitattributes` pins LF for both mirrors, `--check` compares newline-insensitively |
| `css:coverage` | green (0 missing), **report-only** | blocking |
| `perf:budget` (static JS) | **report-only** | blocking, burn-down via `next analyze` |
| `perf:gate` (lab runtime) | `continue-on-error` | blocking with committed baseline |
| `vitals:gate` (field) | beacon + report exists, **no enforcement** | blocking on p75 vs per-surface budgets |
| `visual:gate` | 16 baselines exist, **all dark-only, none tracked**; `NO-BASELINE` is a legal verdict | 16 surfaces × {dark, light} committed to the repo; blocking; zero `NO-BASELINE`; documented approve flow |
| `a11y:gate` (axe, blocking tags, both themes) | green | stays; + manual AT artifact |
| `a11y:triage` (9 routes × 2 themes + geometry probe) | **not in CI at all** | in CI as an artifact-producing job; route list widened from 9 toward the declared 16 |
| `eval:suite` / `eval:search` | suite is a blocking "hard launch gate"; **`eval:search` is not in CI** | `eval:search` in CI with the widened corpus from Wave 33 |
| `ui-contract`, `route-smoke`, journeys | green | extended to live mode, not just fixture mode |
| New: `chrome-budget`, `prefetch-coverage`, `transition-geometry`, `optimistic-revert`, `style-classify` | absent | added in W31/W34 with reasons per exemption |

Gate inventory, verified today, is the honest frame for the last two rows: `ci-gates.yml` runs frontend/backend typecheck, web build + lint + anti-patterns, `css:coverage` (non-blocking), visual regression, `a11y:gate` (blocking), `perf:gate` and `perf:budget` + `vitals:gate` (both `continue-on-error`), and the tokens drift check. `a11y:triage`, `ui-contract`, `journey`, `route-smoke` and `eval:search` exist in `web/package.json` and **are never invoked by any workflow**. A gate nobody runs is documentation, not enforcement.

---

## 6. Convergence gates — when we are allowed to say "flagship"

Per the campaign method, the programme stops only when **all** of these hold, with artifacts:

1. No open P0/P1 anywhere in the merged gap register; every remaining P2/P3 documented with a rationale.
2. All 18 axes at ≥3, and the axes we claim against competitors (**A, C, D, H, I, J, K, L, M, N, O**) at **4 with field evidence attached** — a measured number, a committed baseline diff, or a published statement backed by an AT pass. Claiming 4 on E/F/G/Q/R without evidence is not allowed; those stay 3 and are labelled as such.
3. Field CWV: every surface at p75 within its declared budget for two consecutive measurement windows.
4. Visual regression: a committed baseline set for the declared surfaces, blocking in CI, with zero unapproved diffs.
5. Two consecutive re-audit waves that surface **no new P0/P1**.
6. Every new mechanism ships with a detector, and every detector exemption is a named, dated decision — never a silent allowance.

If a gate cannot be measured, the gate is built first. That is the whole difference between 3 and 4.

---

## 7. Risks and how they are contained

| Risk | Containment |
|---|---|
| Next 16.3 across 144 routes regresses behaviour the fixtures don't cover | Worktree spike first; three-route `cacheComponents` pilot; adopt only on measured improvement; `15.5.x` stays a documented fallback. |
| 4,951 dirty paths (4,028 untracked) underneath a new programme | Wave 31-A lands them first, in reviewable commits, with the October research ledger and `research/audit-views/` artifacts committed in the same pass. Nothing else in this plan is durable until that happens. |
| Fixture mode hides real-data defects and flatters "flagship" claims | W31-B makes live mode the default verification mode; fixture mode stays a legitimate demo mode, labelled as such in every gate artifact. |
| New motion/prefetching becomes the new AI-slop | Each new mechanism arrives with a detector and a reduced-motion/geometry-preserving rule; the anti-AI register is the gate, not taste. |
| Gate proliferation (40 scripts, 37 already in `web/scripts`) | No new script without deletion or consolidation of an equivalent; `_*.mjs` probes are folded into gates or pruned. |
| Product decisions stall Wave 33 | Decisions are written as one-page specs with an owner and a date before implementation starts. |

---

## 8. Wave 31 kickoff — ready to execute

**Branch:** continue `feat/product-detail-contract-media-device-closure` for 31-A only; new `feat/web-flagship-app-feel` (or a worktree) for 31-C onward.
**Order:** 31-A → 31-B → (31-C ∥ 31-D ∥ 31-E ∥ 31-F). 31-C is the long pole; the other three are independent of it.

- **31-A** — commit in reviewable slices by domain (`web/src` 825 modified + 61 new, `backend/api` 35 + 53, `web/scripts` 7 + 26, `frontend/src` 43 + 7), then commit the **evidence**: `docs/research/uiux-parity-2026-10/`, `docs/superpowers/plans/`, `.flagship/`, `research/audit-views/`; apply migrations 346–354 against a real Postgres; add `.gitattributes` (LF pinned for sources and for both generated CSS mirrors) and make `compile.mjs --check` newline-insensitive so this cannot recur. **Done when:** clean tree, `tokens:check` green on this Windows machine *and* in CI, migrations applied, the 8 queued contrast-over-media findings judged in writing.
- **31-B** — `docker compose up -d`, seed, `web/.env.local`, `scripts/live-runtime-check.mjs`, run route-smoke in live mode, record which surfaces behave differently under real data (that list *is* the input to Wave 32). **Done when:** live-mode smoke passes and the fixture-vs-live divergence list is written to `.flagship/wave31/B-report.md`.
- **31-C** — upgrade guides → codemods → build → route-smoke → `next analyze` before/after → `cacheComponents`+`partialPrefetching` on `/`, `/search`, `/item/[id]` → lab-gate deltas table. **Done when:** a measured adopt/hold decision with numbers.
- **31-D** — collapse-on-scroll second chrome row behind a capability-gated token; `aria-current` sweep across DepartmentNav / tabs / pager / rail navs / breadcrumbs; new `chrome-budget` detector wired into `anti-patterns.mjs`. **Done when:** detector green on the declared visual surfaces + a before/after capture pair.
- **31-E** — commit the curated baseline set; make `visual-gate` restore from it; add the CI approve path. **Done when:** a fresh clone reproduces a pass, and a deliberate regression fails.
- **31-F** — classify all 136 `style={{` sites; fix token-replaceable ones; encode legitimate computed geometry as named exemptions. **Done when:** classification report + detector reports class-(b) = 0.

**Estimated shape:** 31-A/31-D/31-F are same-day tracks; 31-B and 31-E are each a day with verification; 31-C is a multi-day spike with a decision at the end. Wave 31 ends with a written `campaign-status.md` and an updated gap register that Wave 32 executes against.

---

## 9. What I explicitly did *not* claim

- I did not re-audit the mobile app in scope (out of scope by decision); `frontend/` is Expo SDK 57 / RN 0.86 / React 19.2.3 and is a maintained, gated workspace with its own visual-parity scripts. Two mobile holes are nonetheless on the record because they are real: **mobile visual search and mobile live-seller UX were never audited by the 2026-10 five-auditor pass** (its scope was web token-grammar plus named gaps), and **the RN app has no axe-class contrast/hit-area/manual measurement at all** — token-mirror parity is gated, accessibility is not. Both belong to a mobile wave, not this one, and both are named so they stop being invisible.
- I did not verify React Compiler stability, and nothing here depends on it.
- No "flagship" claim in this document is presented as achieved. The axes at 3 stay 3 until §6's gates produce field evidence.

### Corrections made during the second pass over the records

This plan was cross-checked against a consolidated reading of the wave artifacts. Where the two disagreed, the
claim was re-tested against the machine rather than the document:

| Claim being carried | Corrected to | How it was settled |
|---|---|---|
| "Wave 30 in flight, briefs A/C/F/G/H have no report" | **Wave 30 is 7/7 DONE**, all reports present | Directory listing + [campaign-status.md](../../.flagship/wave30/campaign-status.md) |
| "Combined-parcel shipping quote is a product decision still to make" | Pricing model **shipped** in W30-A; what's missing is applying 346–354 and the order line-item write path | `orderPricing.ts` `PRICING_MODEL_VERSION .3`, `354_combined_postage.sql`, `postageModelV2.test.ts` |
| "61–64 colour literals leak into the web source" | 61 live **only** in the token definition layer; 2 component sites | grep with file attribution |
| "the tokens drift gate now passes" | **Fails on this machine** (exit 1, 10 violations), reproduced three times, with a byte-level CRLF census | Direct re-run + byte scan |
| "waves 19–30 are untracked" | Most of it is **tracked and modified** (`web/src`: 825 modified, 61 new); what is genuinely untracked is the **research ledger and audit artifacts** | `git ls-files` vs `git status --porcelain -uall` |
| 136 `style={{`, 17 `aria-current` | Line counts, not match counts (137 / 18 by occurrences) — method now stated | Measurement note in §1.2 |

The pattern in that table is the argument for §6: **documents drift, gates don't.** Half of what this session
initially believed about its own repo was already stale, and the only thing that corrected it was re-running a
command.
