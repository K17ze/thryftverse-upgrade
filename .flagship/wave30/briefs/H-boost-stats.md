# W30-H — Boost Shop listing-level breakdown

W28-D/W29-A show aggregate boost state (enrolled count, daily cap, totals)
but sellers can't see WHICH listings are boosted + per-listing spend.
Check the current GET /seller/shop-boost payload first
(backend/api/src/routes/promotions.ts) — if it doesn't return per-listing
rows, extend it additively: enrolments[] with listingId/title/thumb/
dailyBudgetMinor/spendTodayMinor/totalSpendMinor/status. Owner-scoped,
bounded (cap 500, ORDER BY spend desc then id).
Web: ShopBoostSection — when active, render a compact listing rollup list
(count + top rows, hairline-separated, image thumb + title + spend) behind
a "Listings" disclosure — no new chrome grammar beyond the existing row
family in that file.
Mobile: ShopBoostSection (frontend/src/components/promotions/) — same
rollup semantics using existing row/list patterns.
Honest states: 0 enrolments → "No live listings enrolled" not a fake list.
Verify: payload-shape test (fields, owner-scope, cap); web+frontend tsc.
