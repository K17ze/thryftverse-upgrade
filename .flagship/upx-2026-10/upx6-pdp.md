# UPX-6 — PDP module order · gallery dot contract · market-data honesty

Branch: `feat/product-detail-contract-media-device-closure` · Scope owned: `web/src/components/pdp/**`, `web/src/app/item/**`, `web/src/components/cards/ProductTile.tsx` + `TileVideo.tsx` + `TileQuickActions.tsx`
Sources: `docs/research/uiux-parity-2026-10/02-competitor-ebay.md` (§2.10 module order, §2.x SRP dots test), `05-competitor-adjacent-set.md` §2 StockX market data.
Verification: `cd web && npx tsc --noEmit` → **clean (exit 0)**.

---

## 1. PDP module order (eBay) — VIOLATION, fixed

**Finding.** `PdpAbout.tsx` rendered the seller's free-text description **before** the structured specifics ledger — the inverse of eBay's View Item order (`Item Specifics → Item Description`, research 02 §2.10). The `ItemClient.tsx` comment claimed the module was "item specifics + description" without ordering.

**Fix** (`web/src/components/pdp/PdpAbout.tsx`). Section now reads:

1. Condition evidence (grade + plain-English definition + "View all photos" jump) — structured, leads
2. Specifics ledger (identity rows Brand/Size/Category/Type/Colour/Style + category-depth evidence groups + weight) — structured
3. Size-guide link (stays attached to the Size row it explains)
4. Seller description (free text, `Read more` progressive disclosure) — now follows the specifics
5. Listed date stamp

All existing content preserved; nothing deleted. Doc comment and the ledger/description comments updated to state the contract ("free text follows the structured specifics, never leads them").

## 2. Gallery dot contract — audit of all three files

Contract (eBay's shipped SRP-dots defects to pre-empt): max 4 dots · never overlay the product's informative area · never skip video entries.

| Surface | Dot indicator? | Verdict |
|---|---|---|
| `PdpGallery.tsx` | None — desktop thumbnail column + mobile thumb rail + `n / m` counter + hover arrows | No dots can overlay the garment (defect 1 pre-empted structurally); thumbs are uncounted so no 4-dot cap applies (counter states the true total). **Video: VIOLATION — fixed.** `listing.images` can carry video URIs (`isUsableUri` passes them; `ProductTile`'s `coverIsVideo`/`hasVideo` prove the payload shape), and the stage/thumbs fed them to `AppImage` → next/image cannot render video → broken-fallback icon. Video was in the paging set but silently unrenderable. |
| `PdpLightbox.tsx` (+ `LightboxBottomBar.tsx`, `useLightboxWorkflow.ts`) | None — synced thumbnail rail + counter + arrows/keys/swipe | Same video defect inherited via the shared `images` array — **fixed**. |
| `ProductTile.tsx` (+ `TileVideo.tsx`, `TileQuickActions.tsx`) | None — second-image hover crossfade | Compliant, no change: no dots exist; video cover renders through `TileVideo` (primary, reachable); non-cover video is signposted with the play badge (not silent); hover swap deliberately excludes video (`!isVideoUri`) — correct, a hover-triggered autoplay across a masonry grid is the wrong grammar, and the badge + PDP carry the video. |

**Fix applied (video is first-class in the PDP gallery):**
- Stage: a live video entry renders through `TileVideo` (the shared muted/loop/pause/IntersectionObserver grammar — one video system across tile + PDP, no duplicated player logic). Because the stage can't wrap it in the lightbox `<button>` (button-in-button is invalid), the video branch carries its own real expand button (visible on touch too). Sold listings render the video's first frame via a local `GalleryVideoPoster` (no autoplay under the scrim).
- Thumbnails (desktop rail, mobile rail, lightbox bottom bar): video entries render their first frame (`preload="metadata"`) + `MediaBadge icon="play"`, labelled `Video N` (`Photo N` for stills) — reachable via thumbs, arrows, ←/→/Home/End, swipe.
- Sustainability chip drops below the video pause control (`top-3` → `top-12`) only on a video stage so the two on-media badges never stack; stage badges moved out of the lightbox button as `pointer-events-none` inert overlays so both branches share one chrome.
- Lightbox: video entries play through the native player (controls, muted, loop); zoom is photo-only — `useLightboxWorkflow` now computes `currentIsVideo` and no-ops every zoom path (+/=/Z keys, wheel, double-click, click-toggle) while paging stays live; zoom button hidden for video; dialog/alt labels say "video".

## 3. Market-data as-of honesty (StockX) — labels added

Rule (research 05 §2, transfer table row "Market-data lag honesty"): no unlabelled live-looking numbers; use the data's real timestamps, never fabricate freshness.

`web/src/components/pdp/PdpMarket.tsx`:
- **Price ledger** ("Listed at" / "Reduced" / "No reductions recorded"): new quiet as-of stamp under the section title — `Updated 2h ago` from the newest real `changedAt` in the event list (events arrive newest-first; first timestamped row = latest known change), or **`Shown as at load`** when the payload carries no timestamps (the fixture single-event record doesn't). Unparseable timestamps degrade to the fetch-time label, never a fake "Updated".
- **Sold-comps range row** ("N similar sold £X–£Y"): new `note` line under the value carrying the payload's real window — `Past N months` / `Past N days` when the window reaches the present (within 14 days of now), otherwise the explicit `d MMM – d MMM` range; bounds the source didn't state → `Shown as at load`.
- **Comp cards** (fixture strip): already honest — each card prints its own real `soldAt` date; unchanged.
- **Time on market**: left unlabelled deliberately — it is a duration computed at render from `createdAt`, the anchor date PdpAbout prints ("Listed {date}"); it cannot read as stale. Documented here as the reasoned exception.
- Buy-panel demand line (`useBuyPanelWorkflow.signalLine`, "N similar sold" clause): left as-is — it is a demand pulse with no price points; the fully-labelled evidence sits in PdpMarket directly below. Flagged for a future round if the panel should carry periods too.

Supporting additive change: `web/src/lib/hooks/pdp-market-queries.ts` now carries `dateFrom`/`dateTo` through `SoldCompsEvidence` (live: the endpoint's own fields, previously dropped by the normaliser; fixture: min/max of the comps' real `soldAt` stamps). Optional fields — the buy panel's existing consumer is unaffected. This is the data-owner layer for the labels; the file is outside the owned set but not in the forbidden list, and both its consumers are PDP components.

## 4. Rail attribution (Depop moduleOrigin) — coverage

`data-module-origin` stamped link-level (no URL changes), via a new optional `moduleOrigin` prop on `ProductTile` applied to its stretched link (spread literal — `data-*` isn't in `Link`'s typed surface):

| Rail | Attribute |
|---|---|
| PdpRails — seller closet tiles | `pdp-more-from-seller` |
| PdpRails — "Visit shop" link | `pdp-seller-shop` |
| PdpRails — similar band tiles | `pdp-similar` |
| `PdpRecentlyViewed` tiles | `pdp-recently-viewed` |
| `CuratedCollectionsRail` cards | `pdp-collections` |
| `SeenInLooksRail` look cards | `pdp-seen-in-looks` |

**Home editorial modules: skipped, reported.** `web/src/app/home` + `web/src/components/home/**` are outside this task's ownership; a grep confirmed no `data-module-origin` exists anywhere in `web/src` prior to this round, so attribution there needs its own pass by the home owner.

## 5. Buy box as fixed slot — read-only verification, no dead CTAs found

`BuyPanel` → `PdpActions` and `PdpBuyDock` both resolve through the single capability chain (`lib/commerce/capabilities.ts`, read-only):

- **buy-now**: purchasable → primary `Buy now` (+ Offer/Bag/Message); dock mirrors with the same dual action.
- **offer**: no standing offer → `Make an offer` composer; standing offer → the honest "Your offer · £X" read + route to Offers + Withdraw — the dead second-offer write is structurally unreachable in both panel and dock.
- **auction**: deadline lives on-media (`AuctionDeadlineChip`, real `auctionEndsAt`/board linkage only — urgency never fabricated) linking to `/auctions/[id]`; the panel keeps the BIN grammar (Buy-now + auction coexistence, the eBay model). Reserved/paused suppress the chip and swap CTAs for state copy + `Browse similar`.
- **pool/co-own**: `PdpCoOwn` self-omits when no asset binds the listing; the fractional market deep-links to the dossier instead of an inline dead CTA.
- **Gate states**: owner → Manage listing; sold → Browse similar (real category href via `useSimilarBrowseHref`, never a `/explore` dead end); live seller-trust unresolved → skeleton / "Checking availability…" inert button (never a CTA that would 409); away/suspended/reserved/paused/blocked → factual state copy + Browse similar. No mode renders a dead or wrong CTA — no fix required.

## Changed files

- `web/src/components/pdp/PdpAbout.tsx` — specifics-before-description reorder + comments
- `web/src/components/pdp/PdpGallery.tsx` — video-first-class stage/thumbs, badge chrome un-nested, labels
- `web/src/components/pdp/PdpLightbox.tsx` — native video stage, zoom suppressed for video
- `web/src/components/pdp/useLightboxWorkflow.ts` — `currentIsVideo` gesture policy
- `web/src/components/pdp/LightboxBottomBar.tsx` — video thumbs + labels
- `web/src/components/pdp/PdpMarket.tsx` — as-of/period labels
- `web/src/lib/hooks/pdp-market-queries.ts` — carry real comps window (additive)
- `web/src/components/cards/ProductTile.tsx` — `moduleOrigin` → stretched link
- `web/src/components/pdp/PdpRails.tsx`, `PdpRecentlyViewed.tsx`, `CuratedCollectionsRail.tsx`, `SeenInLooksRail.tsx` — attribution stamps

Not touched (per constraints): globals.css, search/, feed/, bag/, lib/commerce/ (read only), scripts/, DESIGN-SYSTEM.md, home/.
