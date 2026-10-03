# Parity 2 — Profile surfaces report (own /profile + public /u/[username])

Date: 2026-10 · Scope: `web/` profile surfaces (mobile parity finish).

## Status: COMPLETE — all 5 brief items verified/wired; one regression repaired.

## Verification of prior agent's work

| Brief item | State found | Verdict |
|---|---|---|
| 1. Quick-edit affordances (avatar + cover → `/profile/edit?focus=…`) | Avatar camera badge in `hero/ProfileHeroIdentity.tsx` (44px target, 28px contained chip on the media seam) and cover camera in `hero/ProfileCoverBand.tsx` (44px invisible chrome, `text-scrim-text-primary drop-scrim` glyph over media) — both gated `editable={variant === 'self'}` in `ProfileHero.tsx`. | ✅ Kept. **Gap filled:** the cover affordance previously rendered only when a band existed (cover media or closet mosaic) — a coverless owner had no hero route to `?focus=cover`. Now a zero-height anchor floats the same quiet camera (muted glyph, no scrim needed on flat canvas) top-right when `editable` and no band renders. |
| 2. Marketplace utility rail | `ProfileUtilityRail.tsx` — Seller Hub → `/seller-hub`, My auctions → `/auctions/my-bids`, Co-Own → `/co-own/portfolio` with real holdings count via `useCoOwnPositions()` (live: `fetchCoOwnPortfolio`; fixture: persisted positions). Zero holdings renders a plain tile, never "0 assets". Flat hairline tiles, icon+label. | ✅ Correct and honest. Wired in `app/profile/page.tsx`. |
| 3. Owner away/holiday banner | `OwnerAwayBanner.tsx` reads `useShopAway()` — the same truth the seller-hub `HolidayModeSection` toggle writes (live `GET /users/me/preferences`, fixture device state). Renders only when `holidayMode === true`; links to `/seller-hub/settings` where the toggle lives (PrivacyView's "Holiday mode" row routes there too). | ✅ Honest data only; no fabrication. |
| 4. Profile-completion nudge | `ProfileCompletionNudge.tsx` — first honest gap wins: no avatar → "Add photo" (`/profile/edit?focus=avatar`), no cover → "Add a cover" (`?focus=cover`), no listings → "List your first item" (`/sell`). Dismissal persists per-gap in `localStorage` (`thryftverse.web.profile-nudges`), hydration-gated so no flash; listings gap waits for the query to settle. Sits below tabbed content = mobile `CompletionGrowthPanel` position, flattened to one quiet row. | ✅ Wired in `app/profile/page.tsx`. |
| 5. Public "Build a bundle" | `ProfileInfoBanners.tsx` — quiet hairline row linking `/u/{username}/bundle`, gated `(forSaleCount ?? 0) >= BUNDLE_MIN_ITEMS (2) && closetVisible`, count sourced from the aggregate's `stats.activeListingCount` (same truth as the "For sale" tab count — never the paged window length). Sits beside the "browse full closet" row near the shop rail. | ✅ Previously unreachable route now reachable. |

## Regression found and repaired

- **`HighlightsRail.tsx` had been deleted** and its mount points stripped from both surfaces — mobile parity feature (`PosterHighlightsRail`, `GET /users/:id/poster-highlights`) backed by live `fetchPosterHighlights` + fixture/session truth, all still present in the codebase.
  - Restored `web/src/components/profile/HighlightsRail.tsx`, adding the mobile owner "+New" tile (hairline ring + plus → `/poster/archive`, where the create sheet lives).
  - Rewired in mobile order — own profile: hero → `OwnerAwayBanner` → `HighlightsRail` (isOwner) → `ProfileUtilityRail` → `ShopRail` → tabs (`app/profile/page.tsx`); public: info banners → `HighlightsRail` → `ShopRail` → bundle/closet rows (`ProfileInfoBanners.tsx`). Renders nothing when a member has no highlights.

## Files touched this pass

- `web/src/components/profile/HighlightsRail.tsx` — **restored** (was deleted) + owner "New" tile.
- `web/src/app/profile/page.tsx` — restored `<HighlightsRail ownerId isOwner />` between away banner and utility rail.
- `web/src/components/profile/ProfileInfoBanners.tsx` — restored `<HighlightsRail ownerId />` before ShopRail.
- `web/src/components/profile/hero/ProfileCoverBand.tsx` — coverless editable fallback: quiet camera target → `/profile/edit?focus=cover`.

## Verify

- `cd web && npx tsc --noEmit` → clean (exit 0).
- `npx eslint --quiet` on all owned files → clean (no output).
- All icon names used (`camera`, `pause`, `forward`, `auction`, `store`, `layers`, `plus`, `image`, `bag`, `close`) verified against `components/ui/Icon.tsx` registry.

## Concerns / dependencies for the parent agent

1. **`?focus=` consumer is in the other agent's lane.** `app/profile/edit/page.tsx` (owned elsewhere) does not yet read `?focus=avatar|cover` — the committed version on disk has no `useSearchParams`; `components/profile/edit/` is an untracked in-progress directory (presumably the rewrite that consumes it). All deep links land correctly either way; auto-opening the picker depends on that agent finishing. Mobile contract: `EditProfileScreen` route param `focus:'avatar'|'cover'` auto-opens the picker.
2. **Coverless hero camera** floats at the hero's top-right gutter on flat canvas. It needs no scrim (no media behind it) and never overlaps content on tested widths, but it's worth an eyeball in a visual pass.
3. **Mobile extras not ported (out of brief scope):** story-highlight "New" creation is a destination link (`/poster/archive`), not an inline sheet — no web create route exists outside the archive page; pull-to-refresh and collapsed-scroll headers have no web analogue. No fabrication added anywhere.
4. Fixture mode: `useShopAway`/`useCoOwnPositions`/`PROFILE_HIGHLIGHTS` read persisted/demo truth, so every new surface is exercisable in demo builds.
