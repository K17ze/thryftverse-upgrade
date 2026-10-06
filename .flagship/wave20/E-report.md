# Wave 20 — Surface E report: Profile + closet (two-pane recompose)

Date: 2026-10-03. Surface owned: `web/src/app/profile/`, `web/src/app/u/[username]/`,
`web/src/components/profile/`, `web/src/components/closet/` (read-only this pass).

## What landed

### The core change — `ProfileHero` becomes a two-pane composer at `lg`

`ProfileHero` previously rendered cover → a single wide identity row
(150px avatar | name/bio/stats/actions) and the page stacked everything
below it in one centered column — the "stretched mobile screen" the
brief targeted.

`ProfileHero` now accepts `children` (right-pane content) and `railNav`
(rail extras). Below the untouched full-bleed `ProfileCoverBand` it renders:

- `lg:grid lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-x-10 lg:px-6`
- Col 1 — the **sticky identity rail** (`lg:sticky lg:top-24 lg:self-start`):
  avatar → name+verified → @handle → trust signals → bio →
  response/dispatch evidence → location/last-seen/joined meta → website →
  stats strip (followers/following/rating/items/sold) → action row → `railNav`.
- Col 2 — everything the caller supplies: banners, `ShopRail` (Featured),
  the sticky `ProfileTabs` rail, and the tabpanel.
- Below `lg` the grid collapses and the exact same nodes stack in the
  original mobile order — identical DOM order, zero mobile restructure.

### Sticky-rail correctness detail

The avatar's cover overlap (`lg:-mt-18.75`) was **moved from the avatar
wrapper onto the rail element**. If the overhang stayed above the sticky
box, ~75px of pinned avatar would slide under the 64px site header. With
the pull on the rail itself, the rail's box top is what pins at `top-24`
(96px) — the resting visual is pixel-identical and the pinned rail clears
the header cleanly.

### `ProfileUtilityRail` — quiet rail-nav at `lg`

New `layout` prop. `layout="rail"` renders the same three honest
destinations (Seller Hub / My auctions / Co-Own with its real
positions-derived "N assets" value, never fabricated) as a
hairline-separated nav list — muted 18px glyphs, `text-body` labels,
value as trailing quiet meta — instead of the centered icon tiles.
It renders `hidden lg:block` by contract.

The owner page mounts it twice: `railNav={<ProfileUtilityRail
layout="rail" />}` inside the rail, and the existing tile row in-flow
inside a `lg:hidden` wrapper. Mobile keeps its icon quick-links in the
exact original position (hero → away banner → tile row → Featured);
desktop swaps the icon grid for the rail list. One visible per
breakpoint, `useCoOwnPositions` deduped by React Query.

### Condensed identity on scroll

`useHeroScrolledOut`'s ref now lands on the rail (`identityRef` prop) —
the identity block's bottom edge is the same scroll point the old hero
wrapper marked (cover + identity are contiguous), so the mobile
collapsed-header behavior is unchanged. At `lg` the sticky rail carries
identity persistently, so the condensed strip in `ProfileTabs` is
`lg:hidden` — keeping it would duplicate the rail. `ProfileTabs`' other
consumers (`/saved`, followers/following `ConnectionsView`) never pass
`identity` and are unaffected.

### Supporting tweaks

- `ProfileHeroIdentity`: `lg:flex-col lg:gap-5`, text column `lg:w-full`,
  dropped `lg:pt-5`/`lg:gap-10` row-grammar leftovers.
- `ProfileHeroActions`: `flex-wrap` — the button + icon-button row folds
  to a second line inside 280px instead of overflowing.
- `ProfileSkeleton`: lg geometry mirrors the rail (280px vertical stack,
  seam avatar) so loading doesn't flash the old row and snap.

## Files changed

- `web/src/components/profile/ProfileHero.tsx` — `children`, `railNav`,
  `identityRef` props; two-pane grid; sticky rail with moved cover overlap.
- `web/src/components/profile/hero/ProfileHeroIdentity.tsx` — lg column stack.
- `web/src/components/profile/hero/ProfileHeroActions.tsx` — flex-wrap.
- `web/src/components/profile/ProfileUtilityRail.tsx` — `layout="rail"` variant.
- `web/src/components/profile/ProfileTabs.tsx` — condensed identity `lg:hidden`.
- `web/src/app/profile/page.tsx` — recomposed into hero children + `railNav`;
  tile row wrapped `lg:hidden`.
- `web/src/app/u/[username]/ProfileClient.tsx` — same recompose (no railNav).
- `web/src/components/profile/ProfileSkeleton.tsx` — lg rail geometry.

## Deliberately not done

- **No `max-h`/scroll clamp on the rail.** The codebase's other sticky
  rails use `max-h-[calc(100dvh-7rem)] overflow-y-auto`, but an
  overflow context on the rail would clip the avatar's cover overhang.
  Rail content is bounded (~640px); an extreme bio could push the nav
  below the fold on short viewports until near page end — accepted over
  a clipped avatar.
- **`ClosetMediaMosaic` / `ProfileCoverBand` untouched**, per constraint.
- Rail-nav shows exactly the three owner destinations that existed —
  no fabricated entries, no new chrome, no section eyebrow.
- Visitor profile semantics untouched — `railNav` is only wired on the
  owner page; `ProfileViewerState`/Follow/Message/`canMessage` unchanged.

## Integration requests

None — all changes inside my surface.

## Verification

- `npx tsc --noEmit` — **clean**.
- `npx eslint src/app/profile src/app/u src/components/profile` — **clean**.
- `curl http://localhost:3010/profile` → 200; `/u/ellawears` → 200.

**Caveat:** the :3010 server is a production `next start` serving a
prerendered build (`x-nextjs-cache: HIT`, `s-maxage=31536000`) of the
pre-change code — curl confirms availability but the served HTML still
carries the old classes. I did not rebuild/restart the shared server.
Runtime visual check of the new grid needs a `next build` + restart or
a dev server; DOM-level verification was done by code review and the
SSR composition is a straightforward class swap.
