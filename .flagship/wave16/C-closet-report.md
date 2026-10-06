# Wave 16 — C: closet filters, bundle filters, collapsed profile header

## Status: done (with two flagged scope-edge edits — see below)

## Task 1 — /u/[username] closet filtering

**Already existed; hardened via extraction, not duplication.** `ClosetListingsSection` already shipped real client-side filtering: search + sort + price-drop chip + brand rail + a `ClosetFilterSheet` with size / condition / category / brand facets, all derived from the seller's loaded listings via `extractClosetFacets` (honest per-option counts, dead facets hidden by `facetHasChoice`, applied filters render as removable chips). All facet fields (`size`, `condition`, `category`, `brand`, `originalPrice`) are real `Listing` contract fields — verified at `web/src/lib/contracts/domain.ts:57-127`. This already beats Vinted's seller page (newest/price/category sort only, no size/condition).

What I changed: extracted the toolbar + chip rail + applied-chips + sheet into a shared `ClosetFilterControls` component so the bundle builder consumes the identical grammar — one filter grammar across surfaces instead of a second hand-rolled copy. `ClosetListingsSection` now owns only state + the grid; rendered output is unchanged (same classes, same sticky offsets, same empty states). Masonry (`ClosetGrid`) and the mosaic hero untouched.

## Task 2 — /u/[username]/bundle filtering

`BundleBuilder` now renders `ClosetFilterControls` above the pick grid once the buyable inventory exceeds a glance (`eligible.length > BUNDLE_MIN_ITEMS` — at ≤2 items the whole parcel is on screen and the chrome is noise). Facets derive from `eligible` — the `listingCapabilities().isAvailable` subset — so counts never promise items that can't enter a parcel. Filtering narrows the grid only; selection state is untouched (a filtered-out pick stays in the tray). `bundleProgressFor`/`checkoutTotals`/`BUNDLE_RULE` math not touched. Scoped empty state ("No items match" → clear) added. Toolbar sticks under the site header (`top-14 md:top-16`, `sticky="header"`) for deep inventories.

## Task 3 — compact sticky header on scroll

Web lacked it; mobile's `UserProfileCollapsedHeader` (frontend/src/components/userprofile/UserProfileCollapsedHeader.tsx) fades in avatar + name + Follow + share once the cover scrolls past `COVER_HEIGHT - 60`.

Web implementation (adapted to web chrome rather than photocopied): the identity condenses **into the sticky tab rail** — avatar (24px) + display name (or @handle) + verified glyph on the left, one primary action on the right. This keeps one sticky band, preserves the rail height (~48px), and keeps every dependent sticky offset (`top-[104px]`/`md:top-28` closet toolbar) valid — a separate fixed bar would have collided with the existing `sticky top-14` tab rail.

- `useHeroScrolledOut` hook — callback-ref + passive scroll/resize listener; fires when the hero's bottom edge crosses the site header (56px <md, 64px ≥md). Callback ref so listeners attach when the hero mounts after async resolve. "Hero fully out" (not "cover out") so the compact name never duplicates a still-visible hero.
- `ProfileTabs` accepts optional `identity`/`identityVisible`; hidden state collapses via `max-w-0 + invisible` (removed from layout, a11y tree and tab order) with a 200ms width/opacity/visibility transition — globally squashed by `html.reduce-motion` per existing convention.
- Wired: `/u/[username]` → `FollowButton` (mobile's collapsed primary action); `/profile` → Edit button → `/profile/edit`.
- Other `ProfileTabs` consumers (`/saved`, `ConnectionsView`) unaffected — identity is opt-in.

## Task 4 — owner savings / wardrobe value meta

**Skipped per instruction.** The `User` contract (domain.ts:284-315) has no savings/wardrobe-value fields. Mobile's `ClosetIdentityStrip` derives totals client-side from saved+wishlist items (`computeClosetStats`, frontend/src/domain/closet.ts:145-165) — i.e., it's a closet derivation, not a profile-contract field. Honest option if wanted later: web could derive the same from `savedListings` on /profile (price/originalPrice are real fields). Left out per the letter of the task.

## Files

**Created (in scope):**
- `web/src/components/closet/ClosetFilterControls.tsx` — shared filter chrome (toolbar + chip rail + applied chips + sheet)
- `web/src/components/profile/useHeroScrolledOut.ts` — hero-out signal

**Edited (in scope):**
- `web/src/components/closet/ClosetListingsSection.tsx` — consumes shared controls; rendered output identical
- `web/src/components/closet/ClosetBrandRail.tsx` — additive `padded` prop (default preserves callers)
- `web/src/components/closet/index.ts` — export
- `web/src/components/profile/ProfileTabs.tsx` — opt-in condensed identity (hairline moved to wrapper; visually identical when absent)
- `web/src/app/u/[username]/ProfileClient.tsx` — hero ref + identity wiring (in-flight file; additive only)

**Edited (task-directed, outside stated file ownership — flagged):**
- `web/src/components/bundle/BundleBuilder.tsx` — the task explicitly assigned the bundle builder (`/u/[username]/bundle` delegates here); there is no in-scope seam to inject filtering otherwise
- `web/src/app/profile/page.tsx` — task explicitly required the collapsed header on /profile; two additive hunks only (hook + identity props on existing ProfileTabs)

## Verification

- `npx tsc --noEmit` (from web/): clean, exit 0
- `npx eslint` on all 9 touched files: clean, exit 0

## Honest limitations

- No visual render check (dev server prohibited by brief) — layout reviewed against existing sticky offsets and mobile source of truth.
- Condensed-rail identity shows on all viewports once the hero scrolls out; on very narrow viewports the tab rail scrolls horizontally (pre-existing `overflow-x-auto`) around the identity — same trade-off mobile makes.
- Bundle filtering operates on the loaded `eligible` page(s) — same constraint as the closet (filters see what the paged query has loaded, per the existing "honest counts from loaded listings" contract).

## Integration requests

None — no shared/ui/lib changes needed.
