# Wave 37 — Track D: Offers, Profile, Outfits, Moodboard (Implementation Report)

**Scope:** offer expiry countdowns + negotiation-window grammar,
offer-to-likers discount floor, honest accept/checkout copy, "N sold"
lead stat + sold wall, board→outfit seed + sold-swap honesty, like→board
bridge, moodboard recirculation strip + persisted density toggle.
**Benchmarks:** `.flagship/wave37/research/resale-set.md` (F13 binding
discipline, F28 timing grammar), `depop.md` (F2 sold wall, F4/F14 offer
expiry, F6 outfit entry + sold substitution, F13 like→collection),
`pinterest.md` (F10 boards-as-retrieval, board recirculation + density).
**Status:** Implemented, gates green, captured on the fixture dev server
(:3021). Not committed (orchestrator commits).

## Changed files

| File | Change |
|---|---|
| `web/src/components/offers/OfferExpiryText.tsx` | **New.** Shared quiet offer countdown: `Nh Nm left`/`Nd Nh left`/`Expired` — an exact mirror of `orders/OfferRow.formatTimeLeft` + `expiryToneClass` thresholds (muted → warning ≤12h → danger ≤1h). Self-ticks at 30s via `useNowTick`, or takes a parent `nowMs`. A11y mirrors `AuctionCountdownClock`: visible tick `aria-hidden`, polite `role="timer"` announcer at minute granularity (no per-tick spam), hydration-safe `defer` default. |
| `web/src/components/inbox/OfferCard.tsx` | Standing-offer countdown under the amount row (L193–199); tick-gated expiry honesty — when `expiresAt` passes between the thread's ~15s polls, `displayStatus` flips to `expired`, the status label re-tones, and the Accept/Counter/Withdraw buttons drop instead of leaving an answerable control on a dead offer (L105–116). |
| `web/src/components/pdp/OfferSheet.tsx` | Negotiation-window grammar at both commit points (L201–209, L383–390): respond window + what acceptance actually does. Live copy states the real contract — accept creates the order + a 30-minute payment hold (`OFFER_CHECKOUT_RESERVATION_MINUTES`, `backend/api/src/lib/offerAcceptance.ts:5`), payment inside the hold; fixture copy stays honest to fixture's capture-on-accept. Removed the old "charged if they accept" compose line, which overclaimed against the live contract. |
| `web/src/components/offers/OfferConfirmSheet.tsx` | Accept consequence copy made mode-honest (L57–77): live reads "order created, item held, buyer pays within 30 minutes" for both roles; fixture keeps the captured-on-accept phrasing it actually does. Offer's own `expiresAt` now renders as the countdown above the consequence body (L124–130). |
| `web/src/components/pdp/OfferToLikersSheet.tsx` | `MIN_LIKER_DISCOUNT_PCT = 10` UI floor (L27): presets already start at 10; the custom-price path is now floored too — `belowFloor` gate on `valid`, quiet stated-once hint ("Liker offers are at least 10% off — £X or less"), `aria-invalid` on the input. Documented as a UI floor: the endpoint accepts `discountPercent` 1–95 and treats `offerPriceGbp` as canonical, so no server-enforced claim is made (L27–33, L33–37 doc). |
| `web/src/components/profile/hero/ProfileStatsStrip.tsx` | "N sold" promoted to lead-stat weight beside the rating (Depop F2 pairing: reputation ★ then throughput): `<Stat value={soldCount} label="sold">` in the StatPress seam right after the rating, before the demoted "N for sale" meta (L122–136). Hidden at zero — noise, not reputation. Public profile already wires `soldCount={soldTotal}` from the real aggregate (`ProfileClient.tsx:91`, `profile-queries.ts:84` derives it from `closet.filter(isSold)`); the change needs no caller work. |
| `web/src/components/profile/boardPrefs.ts` | `moodboardDensity: 'comfortable' \| 'compact'` + setter, persisted in `thryftverse.web.boardPrefs` (partialize L121–127). Deliberately separate from the global compact/regular/editorial density store — a per-surface reading preference, not a platform cascade. |
| `web/src/components/moodboard/detail/MoodboardFindMore.tsx` | **New.** "Find more for this board" — Pinterest's more-ideas strip recirculating the member's own saved ∪ wishlist minus on-board ids, resolved via `useListingIds` (live-safe; never fabricates a catalogue). Ranked by honest overlap vs board contents (category +2, subcategory +1, brand +1). Tiles link to PDP; owner/editor gets a bare drop-scrim "+" overlay (44px transparent hit — TileQuickActions grammar) that adds via `useMoodboardActions.addItems` (optimistic overlay + live write, revert + error toast on failure). Self-omits when empty, quiet skeleton band while live ids resolve. |
| `web/src/components/moodboard/detail/MoodboardViewArea.tsx` | Controls row (L120–199): view switch left; right cluster carries owner-only "New outfit" (≥2 items → `queueOutfitSeed(itemIds)` → `/outfits/builder`) and the Comfortable/Compact density toggle (OfferSheet text-toggle grammar, `aria-pressed`, hairline separator — visible only in items view where it has an effect). Compact = `columns + 1` (cap 8) on both `MasonryGrid` and `EditableMoodboardGrid`. Mounts `PostSaveBoardBridge` (no chrome of its own) and `MoodboardFindMore` below the view body when not editing. |
| `web/src/components/moodboard/detail/useMoodboardDetailWorkflow.ts` | `candidates` now resolve via `useListingIds` (L164–177) — `listingsForIds` only knew fixture ids, so the import sheet's pool silently emptied in live mode. Live: per-id fetches; fixture: catalogue. Same fix benefits the existing import sheet. |
| `web/src/components/saved/PostSaveBoardBridge.tsx` | **New.** Depop F13's like→collection hand-off inside scope: the heart lives in `TileQuickActions` (out of scope), so the bridge subscribes at the store boundary — a wishlist/saved addition schedules a follow-up toast ~3.4s after the "Added to wishlist" pill clears ("File it to a board?" → "Choose board" → real `SaveToBoardSheet`). Undo/rollback cancels the pending bridge; nothing renders while closed. Mounted once by `MoodboardViewArea`. |
| `web/src/components/saved/SaveToBoardSheet.tsx` | Item→outfit entry as the in-scope scissors analogue (L166–189): "Start an outfit with this" footer row queues `queueOutfitSeed([itemId])` and routes to `/outfits/builder`. |
| `web/src/lib/store/moodboards.ts` | `outfitSeed` runtime channel + `queueOutfitSeed`/`takeOutfitSeed` (L39–43, 71–77). One-shot navigation handoff; explicitly **not** persisted — a stale seed across reloads would replay an old board. |
| `web/src/components/outfits/OutfitBuilder.tsx` | Seed drain (L53–61): after hydration, `takeOutfitSeed` merges seed ids into the `useListingIds` resolution pool (board items don't need to be wishlisted first); once resolved, first-come-first-slotted placement without polluting the undo trail, quiet toast "Started from your board — N pieces placed", honest error toast if nothing resolves (L119–145). Sold-swap caption under the canvas when a placed piece is sold (L270–277). |
| `web/src/components/outfits/OutfitCanvas.tsx` | `MediaBadge` "Sold" on filled sold cells in both modes (L87–92); view-mode link aria-label gains "— sold, opens listing for similar items" so the PDP's similar rail carries the swap path (L105). |
| `web/src/components/outfits/OutfitTray.tsx` | Sold pieces stay pickable but flagged: `MediaBadge` "Sold" on the tile (L121–125) + "sold" in the toggle's aria-label (L103). |

## Deliberately not built (contract/scope honesty)

- **PDP active-offer countdown.** `ActiveListingOffer.expiresAt` already
  flows through `useMyListingOffer` (`pdp-queries.ts:198,232,248`), but the
  render sites — `PdpActions.tsx` (narrows the prop to `{id, amount,
  status}`) and `PdpBuyDock.tsx` — are 37-C scope and carry that track's
  uncommitted edits. The one-line extension is `expiresAt?: string` on the
  `PdpActions` prop + `<OfferExpiryText expiresAt={activeOffer.expiresAt}/>`
  under the "Your offer" row; same single line in `PdpBuyDock`'s chip.
  `OfferExpiryText` is ready for it.
- **Binding pay-on-accept copy.** The contract doesn't bind payment at
  accept — live creates `status:'created'` + `payment.required` + a 30-min
  reservation; the buyer pays on the order page (`/orders/:id` shows the
  reservation countdown). All copy now states this; nothing claims
  "charged on accept" in live mode. Fixture does capture on accept, so
  copy is mode-branched rather than uniformly weakened.
- **Static outfit export.** No export path exists (no image-composite
  dependency, no share contract — `app/outfits/[id]` already states
  outfits are device-local). No affordance added; inventing one would be
  a dead button.
- **Offers-list row countdown.** Already present (`OfferRow` time-left +
  tone thresholds, `OffersListContent` 30s `nowMs`) — verified live, no
  duplicate added.
- **Self-profile `soldCount`.** The own-profile hero doesn't pass it
  (page is out of scope); the "N sold" stat lands on public profiles,
  which is where the trust pairing matters (Depop F2).

## Verification

```
cd web && npx tsc --noEmit           → exit 0, no output
npx eslint <15 touched files>        → exit 0, no output
```

Fixture dev server on :3021 (pre-existing instance; edits hot-reloaded):

| Route | Result |
|---|---|
| `/offers` | countdown column ticking — `47h 59m left`, polite live region present |
| `/inbox/c1` | standing countered offer card — `4d 23h left` visible + sr-only "Offer expires in 120 hours"; flip-to-expired gate on the tick |
| `/moodboard/mb1` | "New outfit" (owner, ≥2 items), density toggle, "Find more for this board" with 12 ranked candidates + "+" quick-add for editors; toggle persists `moodboardDensity: "compact"` to boardPrefs; heart on a tile → "Added to wishlist" → ~3.4s → "File it to a board?" → "Choose board" opens the real sheet |
| `/moodboard/mb1 → New outfit` | `/outfits/builder` seeded — "Started from your board — N pieces placed", slots pre-filled |
| `/u/ellawears` | "1 sold" lead stat beside ★ rating (bold number + quiet label); Sold tab renders sold wall with `SoldOverlay` |
| `/item/*` OfferSheet | "The seller has 48 hours to respond" + live-mode accept-window grammar |

Screenshots → `research/audit-views/wave37-live/w37d-*` (1440 + 390);
capture scripts `web/_w37d-shots.mjs`, `web/_w37d-verify.mjs`.

## Deferred follow-ups

- `PdpActions`/`PdpBuyDock` countdown prop extension (owner: 37-C).
- Server-side liker-discount floor — currently UI-only guidance by design
  (the endpoint accepts 1–95%).
- `fixtureAggregate` sold count for the member's own profile hero — the
  self page would need to pass `soldCount` the way `ProfileClient` does.
