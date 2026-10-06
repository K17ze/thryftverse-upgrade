# W30-H — Boost Shop listing-level breakdown

## Payload shape

`GET /seller/shop-boost` → `{ ok, shopBoost }` — `shopBoost` is unchanged
and now additionally carries:

```ts
enrolments: Array<{
  listingId: string;          // enrolment's listing
  title: string | null;       // listings.title via LEFT JOIN (null = row gone)
  thumb: string | null;       // listings.image_url via LEFT JOIN
  dailyBudgetMinor: number;   // boost's per-listing flat daily fee
  spendTodayMinor: number;    // daily_spend_minor when spend_day = today, else 0
  totalSpendMinor: number;    // SUM(promotion_charges.amount_minor) status='charged'
  status: 'active' | 'paused' | 'exhausted' | 'ended';
}>
```

- Owner-scoped: `WHERE p.shop_boost_id = $1` over the caller's own active
  boost row (loaded via `seller_id = $1`) — same scope as every other
  rollup figure.
- Live enrolments only (`p.status <> 'ended'`): an ended row is boost
  history, not a currently-boosted listing, and it would sit falsely next
  to "N listings boosted". Status remains on the row so paused/exhausted
  enrolments can say so.
- Bounded: `LIMIT 500` in SQL.
- Ordered: `ORDER BY total_spend DESC, p.id` (numeric, via a LATERAL sum —
  never a lexical sort on a text alias).
- Additive: every pre-existing field, endpoint, and behaviour is
  untouched. `promotionServing.ts` not modified (billing/sweep frozen;
  read for payload shape only).

## Files changed

| File | Change |
|---|---|
| `backend/api/src/routes/promotions.ts` | 4th query in `shopBoostPayload`'s `Promise.all` → `enrolments[]`; payload doc updated. No other route/query touched. |
| `backend/api/src/routes/promotions.test.ts` | Fake-DB branch for the enrolments SELECT (dispatched before the serving-query branch, which shares the `FROM listing_promotions p JOIN listings l` prefix); new payload-shape test. |
| `frontend/src/services/promotionsApi.ts` | New `ShopBoostEnrolment` interface; `enrolments?: ShopBoostEnrolment[]` added to `ShopBoostStatus` (optional — pre-breakdown payloads still parse). |
| `frontend/src/components/promotions/ShopBoostSection.tsx` | When the boost is on: `enrolments === 0` → "No live listings enrolled"; otherwise a "Listings {count} ⌄" disclosure (`AnimatedPressable`, `aria`/`accessibilityState.expanded`, chevron-up/down swap) inside the existing body column. Expanded rows reuse the panel's row family — `CachedImage` thumb (`Space.xxl`, `Radius.md`, `surfaceAlt` + image-icon fallback), 1-line title, muted spend meta (`Spent £X · £Y today · Paused/Stopped — balance ran out`), hairline separators. Top 5 rows + `+N more`. |
| `web/src/lib/api/services/sellerHub.ts` | Same `ShopBoostEnrolment` type + optional `enrolments` on `ShopBoostStatus`. |
| `web/src/lib/data/fixtures-seller.ts` | `SellerShopBoostFixture.enrolments` — derived in `sellerShopBoost()` from the real demo enrolment rows (title/thumb resolved against `MY_LISTINGS`); spend honestly 0 — nothing is debited in demo. Without it the demo boost would falsely read "No live listings enrolled". |
| `web/src/components/seller/promotions/ShopBoostSection.tsx` | Same rollup semantics behind a "Listings" disclosure (`aria-expanded`/`aria-controls`, chevronDown/Up, `pressable` grammar). Rows mirror `PromotionListRow`: 40px `AppImage` thumb (`bg-surface-alt`, `rounded-md`), title linked to `/item/:id`, `tnum` muted spend meta, `divide-y` hairlines. Top 5 + `+N more`. Demo and live share the same code path. |

Not touched: `promotionServing.ts`, `orderPricing`, other routes,
other components, `seller-queries.ts` (no change needed — the field flows
through `ShopBoostStatus`).

## Honest states

- `enrolments: []` → "No live listings enrolled" (never a fake list).
- `enrolments` absent (older backend) → nothing rendered — no fabricated
  empty state.
- `title`/`thumb` null → "Listing" copy / icon-fallback thumb, same as the
  existing promotion rows.
- Non-active enrolment → status words appended in the quiet meta line
  ("Paused" / "Stopped — balance ran out"), matching existing copy.

## Tests / verification

- `node --import tsx --test src/routes/promotions.test.ts` — **31/31 pass**
  including the new test: field contract on every row, owner-scope
  (a second seller's live boost + enrolment does not leak), `LIMIT 500`
  and `ORDER BY … DESC, p.id` asserted in SQL, spend-desc ordering proved
  functionally (a prior-day charge reorders the top row), and an ended
  enrolment drops out without being re-enrolled by the sweep.
- `tsc --noEmit` — backend/api, web, frontend: **all clean**.

## Notes

- The task listed `web/src/components/ShopBoostSection.tsx`; the real web
  surface is `web/src/components/seller/promotions/ShopBoostSection.tsx`
  (the file the mobile docstring names as its web mirror) — implemented
  there.
- `enrolments` is present on the demo fixture path too, so the web demo
  boost renders the same disclosure with honest zero spend.
