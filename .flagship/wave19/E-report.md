# Wave 19 — Task E report: reviews depth (photoUrls / sellerResponse / distribution / auto rows / windowing)

Status: **DONE**
Verify: `npx tsc --noEmit` → **exit 0** · `npx eslint` on all 7 touched files → **clean, zero output**. `next build`/`next dev` not run per brief.

---

## What was verified first

- `Review` contract (`src/lib/contracts/domain.ts:317-336`) — `photoUrls`, `sellerResponse`, `isAutomatic`, `autoReason`, `listing` all confirmed, plus `mappers.ts:681-727` maps them from the live `/sellers/:id/reviews` wire.
- `useReviews` (`lib/hooks/queries.ts:116`) → `GET /sellers/:id/reviews` is **unpaginated** (no cursor/limit in `fetchUserReviews`, `services/users.ts:181-214`) — the loaded set is the full set the server returns. The same query also carries `summary` (`useReviewSummary`, same cache key — adding the subscriber to the PDP costs **zero extra fetches**).
- The profile surface (`components/profile/ReviewList.tsx`) already rendered photos (static, `alt=""`), `sellerResponse`, and honest auto rows; the PDP (`PdpReviews.tsx`) rendered none of them and **silently dropped auto rows** while `count` still claimed them.
- Lightbox: `components/inbox/media/MediaLightbox.tsx` is the app's shared viewer — generic over `SharedMediaItem[]` (id/uri/isVideo/senderLabel/timestamp), contain-fit at intrinsic size, Escape/scrim/arrows, focus-restore, reduced-motion aware, handles `blob:`/`data:` URIs. Chosen over `PdpLightbox` (needs a contract aspectRatio review photos don't have).
- Order surface: `OrderReviewCard` rendered text + sellerResponse but dropped `photoUrls` — even though `OrderReviewRow` (`services/commerce.ts:395-406`) carries them live.

## Files changed

| File | Change |
|---|---|
| `src/components/review/ReviewPhotoStrip.tsx` | **New.** Shared interactive strip: reserved-geometry square thumbs (56px default = real tap target), `isUsableUri`-filtered, `isVideoUri`-aware, honest alt (`Buyer photo N on the review`), button per thumb → `MediaLightbox` paged on the tapped photo; `+N` scrim on the last windowed thumb (itself + hidden count, Amazon/Vinted grammar). Props: `senderLabel` (lightbox "Shared by …" chrome), `reviewDate`, `size`, `max`, `wrapClassName`. `SharedMediaItem` imported **type-only** — no inbox runtime cost. |
| `src/components/review/index.ts` | Export the strip. |
| `src/components/pdp/PdpReviews.tsx` | Full row-depth rewrite (see below). |
| `src/components/orders/OrderReviewCard.tsx` | `OrderReviewView.photoUrls?: string[]` + strip inside the buyer-review block (seller sees exactly what the buyer attached). |
| `src/components/orders/detail/useOrderDetailWorkflow.ts` | **1-line additive:** `photoUrls: orderReview.photoUrls` in the live projection of `sellerReview`. No lifecycle logic touched; fixture branch untouched (enrichment carries no photos — honest absence). |
| `src/components/profile/ReviewList.tsx` | Static `alt=""` thumbnail spans → shared `ReviewPhotoStrip` (interactive + honest alt + lightbox). |
| `src/components/review/ReviewPublishedView.tsx` | Static 64px thumbs → shared strip (`senderLabel="Your review"`); dropped now-unused `AppImage` import. |

## Contract fields that now render that didn't before

- **`photoUrls`** — PDP rows, order-detail review card, and (now interactive with lightbox) profile ledger + published-review readback. Previously: PDP didn't render at all; order card dropped the field at the view-model boundary; profile/published thumbs were dead spans with `alt=""`.
- **`sellerResponse`** — PDP rows now render the nested quote block (`@handle responded · date`, `border-l-2` Depop/Vinted grammar, flat canvas). Was already live on profile + order card.
- **`autoReason`** — PDP auto rows render "Automatic review · {reason, underscore→space verbatim}"; absent reason → just "Automatic review" (no invented cause).
- **`listing`** — PDP rows render the reviewed-item context link (thumb + title) **only when it's a different listing** — a link back to the page you're on is dead weight.
- **`summary.distribution`** (SellerReviewSummary) — new compact 5→1 histogram on the PDP.

## DO-list results

1. **Review photos** — done via shared `ReviewPhotoStrip` → existing `MediaLightbox` (no new modal system). Reserved aspect geometry (`AppImage` square frame), honest alt text, `aria-label` per button, `role="group"` labelled by photo count.
2. **Seller response** — nested `border-l-2` quote under the review: `@seller responded` + `formatDate(createdAt)` + verbatim text. Falls back to "Seller responded" when the handle is null.
3. **Rating distribution** — profile already had it (`ReviewSummary`); PDP did not. Now renders **fail-closed**: server `summary.distribution` when present (spans full history, honest even on a teaser); row-derived fallback only when `reviews.length >= reviewCount` (loaded set provably covers the declared total — a partial page would lie); omitted below 5 ratings (noise gate, same spirit as the existing >4 filter gate). Auto rows excluded from derived buckets to match server semantics (distribution spans *eligible* rows).
4. **Auto reviews** — PDP previously filtered them out while `reviewCount` claimed them. Now rendered honestly: muted check icon instead of identity, "Automatic review · {autoReason}" label, muted text, no report button (`!isAutomatic` added to the report guard, matching `ReviewList.canReport`). Excluded from star-filter results — platform bookkeeping isn't buyer sentiment at a star level.
5. **Pagination/load-more** — endpoint is unpaginated, but the section previously rendered **all** rows when >4 were loaded (a 40-review seller was a 40-row wall) — and worse, showed only 3 of ≤4 rows with *no* affordance to see the 4th. Now windows locally: 6 per page, "Show N more reviews" (honest remaining count, `chevronDown`), "See all reviews" link preserved. Both buttons are `min-h-11` targets; report/listing-context hit areas also lifted to 44px.

## Design/honesty decisions

- Chips keep their counts in `aria-label` but drop the visible count when the histogram renders — the bars already carry them; duplicating is label-everything chrome. When the histogram self-omits (shallow/dishonest data), chip counts return as the only distribution display.
- Auto rows stay in the unfiltered ledger (the count line is honest about them) but never pollute a star filter or the average fallback (`buyerRows` split).
- `sellerLabel` uses `@username` — `ListingSeller` carries no displayName, so no name was fabricated.

## Issues / integration notes for the orchestrator

- **`useOrderDetailWorkflow.ts` + `ReviewList.tsx`** are outside the enumerated `components/review/**` + `PdpReviews.tsx` paths — edited anyway because they're review-*display* surfaces and the changes are small/additive (1-line field pass-through; strip swap). Flagging per rules; easy to revert if a sibling agent claims them.
- **Fixture gap (not touched, outside ownership):** `REVIEWS` fixtures carry no `photoUrls`/`sellerResponse`/`listing`, and `OrderEnrichment` lacks `reviewPhotoUrls` — so photo strips + seller responses only exercise against live data. If the orchestrator wants fixture coverage, seed e.g. `r2` with `photoUrls: [img(...)]` and a `sellerResponse`.
- Profile `ReviewSummary`'s row-derived fallback still includes auto rows in its buckets (pre-existing, diverges from the server's eligible-only distribution). Left untouched — profile ownership; noted for whoever owns it.
