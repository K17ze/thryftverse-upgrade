# Web profile surface — capability inventory (pre-upgrade)

Scope: `web/` (Next.js 15). Surfaces:
- Own profile: `web/src/app/profile/page.tsx` (guest → redirect /auth)
- Public profile: `web/src/app/u/[username]/page.tsx` → `ProfileClient.tsx`
- Edit: `web/src/app/profile/edit/page.tsx`
- Subroutes: `/u/[username]/followers`, `/u/[username]/following`, `/u/[username]/bundle`

## 1. Own profile — /profile (present before this wave)

- ProfileHero variant="self": cover photo + cover VIDEO render, closet-mosaic
  fallback cover, 96/150px avatar, display name w/ username fallback, verified
  tick + tier/badges, linkified bio (@mentions → /u/<name>), meta line
  (location · lastSeen · joined), website link.
- Stats strip: followers/following → connection routes; rating+count → reviews
  tab (when >0); "N items" → shop tab.
- Actions: Edit → /profile/edit · Share shop → SharePassportSheet
  (navigator.share/copy) · Manage listings → /seller-hub/listings ·
  Collections · Settings.
- ShopRail featured rail, owner-editable pin sheet ≤8 → PUT
  /storefronts/me/featured-listings (read GET /storefronts/:sellerId).
- Tabs: Shop (GET /users/:id/listings, search/sort/filter, per-tile Manage,
  empty CTA → /sell) | Looks (GET /looks?creatorId) | Boards (GET /collections
  + GET /me/moodboards + overlays; New board → POST /collections or POST
  /moodboards; persisted sort) | Saved (GET /users/me/saved + per-id
  GET /listings/:id; unsave POST /users/me/saved; file-to-board via
  collections/moodboards items endpoints) | About | Reviews
  (GET /sellers/:id/reviews; respond → POST /reviews/:id/response; report →
  POST /reviews/:id/report).

## 2. Public profile — /u/[username]

- Server resolve GET /users/by-username/:username → GET /users/:id/profile
  (aggregate: viewer relations, away, trader, storefront, soldListingCount);
  OG metadata; self-visit → /profile; skeleton/error/soft-404/blocked gates;
  unblock button on blocked view.
- Hero adds Message (DM create → /inbox/:id, canMessage-gated), Follow
  (optimistic POST/DELETE /users/:id/follow), share icon, options menu
  (share/copy-link/mute/restrict/block/report).
- ProfileInfoBanners: away banner, storefront announcement, DSA trader
  disclosure, public ShopRail, "browse full closet" (≥10 items).
- Tabs: For sale | Sold (paged, cursor) | Looks | Boards (public) | About |
  Reviews.
- /followers + /following: search, per-row FollowButton, cursor pagination.
- /bundle exists — UNLINKED from the profile surface.

## 3. Edit page — /profile/edit (pre-upgrade state)

- Cover picker (1280px canvas downscale) + avatar picker (320px) — JPEG data
  URLs written VERBATIM into avatar/coverPhoto on PATCH /users/me. uploads.ts
  presign/finalize pipeline exists but was unused → LIVE-MODE MEDIA SAVE
  REJECTED (422 MEDIA_NOT_OWNED).
- Fields: username (format-validated only), pronouns, location, website,
  bio (160 cap). Save → PATCH /users/me + refreshSession; fixture →
  localStorage overlay.

## 4. Absent on web pre-upgrade (mobile parity gaps)

- displayName editing (endpoint accepts; hero renders; no field)
- remove photo/cover affordance (PATCH supports null)
- username live availability check (GET /users/me/username-availability
  existed, unwired)
- bio cap 160 vs backend 500
- gender picker, isAiCreator toggle, storefront policies editing
  (GET/PUT /storefronts/me existed in storefront.ts, unwired)
- unsaved-changes guard; ?focus= deep param
- own-profile: no away/trader banner, no utility rail
  (Seller Hub/Auctions/Co-Own), no completion nudge, no quick-edit media
  affordances on hero
- pronouns write-only (never rendered)
- non-owner live boards don't resolve (useOwnerBoards owner-scoped)
- no multi social links, no passport PNG export, no mutuals row
