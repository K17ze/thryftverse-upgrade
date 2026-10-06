# UPX-7 — Anti-pattern violation fixes + detector refinements (2026-10-05)

Scope: owned files only (`web/scripts/anti-patterns.mjs`, DESIGN-SYSTEM.md §"Anti-pattern register", and the violation files listed in UPX-2). `globals.css`, `search/`, `feed/`, `pdp/`, `item/`, `lib/commerce` untouched.
Verification: `npx tsc --noEmit` clean · `node scripts/anti-patterns.mjs` re-run (counts below).

## 1 · transition-all ×3 → explicit property transitions

| File | Was | Now | Rationale |
|---|---|---|---|
| `web/src/components/bag/BagSellerGroup.tsx:292` | `transition-all` + `width: N%` | `origin-left transition-[transform,background-color] duration-300` + `transform: scaleX(pct/100)` | Bundle-progress fill is a plain rectangle clipped by the rounded track — scaleX is visually identical and GPU-composited; background-color flip (brand → success-text on unlock) kept explicit. |
| `web/src/components/catalogimport/ProgressStep.tsx:108` | `transition-all` + `width: N%` | `origin-left bg-brand transition-transform duration-500` + `transform: scaleX(fraction)` | Same fill grammar; only transform changes (bg is static). |
| `web/src/components/coown/CoOwnOnboardingGate.tsx:189` | `transition-all` | `transition-[width,background-color]` | Carousel dots morph `w-1.5 ↔ w-6` + bg. scaleX would distort the pill's clamped 3px radius (elliptical ends), so the honest explicit transition is width + background-color — exactly the two properties that change. |

## 2 · hover:scale-110 ×3 → state-layer grammar (flat wash / opacity shift)

| File | Was | Now | Rationale |
|---|---|---|---|
| `web/src/app/live/[id]/replay/ReplayMoreRail.tsx:30` | `transition-transform group-hover:scale-110` | `transition-colors duration-150 group-hover:bg-scrim-text-primary/10` | Flat wash on hover, matching the sibling quick-view chip's hover wash in the same poster grammar. |
| `web/src/components/live/ReplaysGrid.tsx:62` | `transition-transform group-hover:scale-110` | `transition-colors duration-150 group-hover:bg-scrim-text-primary/10` | Same wash as the in-file quick-view chip (`hover:bg-scrim-text-primary/10`). |
| `web/src/components/poster/viewer/PosterHotspots.tsx:26` | `transition-transform group-hover:scale-110` | `transition-opacity duration-150 group-hover:opacity-80` | Solid brand dot — a wash doesn't apply; opacity shift is the sanctioned flat feedback. |

No `active:scale` press feedback existed on these spans (the wrapping `pressable` links own press motion), so nothing to preserve there.

## 3 · title= tooltips — 17 removed (of 18), all with verified accessible names

Every removal was gated on an existing accessible name; no icon-only control left unnamed.

| File:line (pre-fix) | Accessible name verified | Note |
|---|---|---|
| `coown/asset/trading/TradeFormComposer.tsx:100` | visible text "Buy"/"Sell" | Conditional disabled-reason title dropped — the form already renders the blocking `reason` visibly (`role="status"` paragraph). |
| `create/LookTagCanvas.tsx:230` | `aria-label="{label} pin"` | "Drag to reposition" already carried by `aria-describedby="look-pin-hint"` (sr-only). |
| `livehost/HostChatPanel.tsx:153` | `aria-label="Pin/Unpin message from {user}"` | — |
| `livehost/HostChatPanel.tsx:162` | `aria-label="Hide message from {user}"` | — |
| `livehost/HostLiveChat.tsx:155` | `aria-label="Mute/Unmute {user}"` | — |
| `livehost/HostLiveChat.tsx:176` | `aria-label="Remove {user} from the stream"` | — |
| `livehost/HostViewerPanel.tsx:159` | `aria-label="Mute/Unmute {name}"` | — |
| `livehost/HostViewerPanel.tsx:175` | `aria-label="Remove {name} from the stream"` | — |
| `livehost/HostViewerPanel.tsx:209` | `aria-label="Unmute {name}"` | — |
| `moodboard/CreateMoodboardSheet.tsx:127` | `aria-label={t.label}` | Theme radio. |
| `moodboard/detail/MoodboardEditToolbar.tsx:102` | `aria-label="{label} theme"` | Theme radio. |
| `moodboard/MoodboardCanvas.tsx:336` | `aria-label={label}` | ToolButton. |
| `notifications/NotificationRow.tsx:136` | `aria-label="Mark as read"` | — |
| `notifications/NotificationRow.tsx:163` | `aria-label="Dismiss notification"` | — |
| `seller/FulfilmentRow.tsx:183` | `aria-label="Copy tracking number {n}"` | — |
| `visualsearch/VisualSearchResultsGrid.tsx:79` | `aria-label="File {title} to a board"` | — |
| `wallet/WalletBalanceHero.tsx:71` | `aria-label="Show/Hide balance"` | — |

**Left in place / out of scope:**
- `web/src/components/search/RefinedResults.tsx:278` — `search/` is explicitly out of my ownership. Its button already has `aria-label` (line 277), so the owner can delete the `title=` at line 278 directly. This is the 1 remaining `title-tooltip` violation in the re-run.
- `livehost/HostPinnedRail.tsx:77` and `live/LiveProductRail.tsx:126` — `title=` on **non-interactive** `<span>`s doing real tooltip duty (lot-number / "Pinned now" chips); not detector-scoped, left per instruction.

## 4 · `rounded-0.5` → `rounded-none`

`web/src/components/media/photoEdit/CropOverlay.tsx:171` — the crop marquee already owns a 2pt border (correct: 2pt = selection per the stroke grammar). Off-list `rounded-0.5` normalized to `rounded-none` — square corners fit a crop selection aligning to photo edges, and `none` is now the canonical radius-0 spelling.

## 5 · Detector refinements (`web/scripts/anti-patterns.mjs`)

- **`radius-off-vocabulary`** — `none` added to `RADIUS_NAMED`: radius 0 IS in the vocabulary (eBay ships `none 0`); `none` is the canonical spelling, so off-list spellings (`rounded-0`, `rounded-0.5`) stay flagged. Everything else unchanged. Header comment + report refinement note updated.
- **`font-below-11px`** — rescoped to the tile family: sub-11px type (including `text-micro`, token = 10px) is flagged **only** inside `components/cards/**` ("nothing on a tile below 11px"). Outside tiles `text-micro` is exempt as canonical microtype — eBay itself ships 10px signal type outside tiles (meta rows, badges, timestamps). Check title, header comment and report refinement note updated.
- Verified `components/cards/**` currently contains zero sub-11px usages (grep), so the rescoped check is a true 0.

## 6 · DESIGN-SYSTEM.md register rows updated

- `radius-off-vocabulary`: token grammar now lists `none`(0) with the eBay `none 0` evidence and canonical-spelling rule.
- `font-below-11px`: forbidden pattern rescoped to the tile family (`components/cards/**`), `text-micro` exempt outside tiles, eBay 10px signal-type evidence in the "why" column.

## Final counts (`node scripts/anti-patterns.mjs`, 2026-10-05)

| Check | Before (UPX-2) | After |
|---|---|---|
| `radius-off-vocabulary` | 34 FAIL | **0 PASS** |
| `tile-box-shadow` | 0 PASS | 0 PASS |
| `transition-all` | 3 FAIL | **0 PASS** |
| `font-below-11px` | 56 FAIL | **0 PASS** |
| `hover-lift-scale-glow` | 3 FAIL | **0 PASS** |
| `duplicate-h1-tile-title` | 0 WARN | 0 WARN (report-only) |
| `positive-tabindex` | 0 PASS | 0 PASS |
| `title-tooltip` | 18 FAIL | **1 FAIL** — `search/RefinedResults.tsx:278` (out-of-scope owner: search/) |

**6/7 enforced detectors clean — 1 violation** (down from 114 across 5 failing detectors). The single remaining violation sits in `search/`, which UPX-7 forbids touching; the fix is a one-line `title=` deletion (aria-label already present, see §3).

`npx tsc --noEmit`: clean (exit 0).
