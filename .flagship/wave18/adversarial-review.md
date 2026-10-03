# Wave 18 — adversarial review

Fresh-context review of the wave-18 carousel/metadata/ledger grammar work
after commit `2fcb2917`. Reviewer lacked shell/write access in its sandbox;
its checklist was executed against the tree by the orchestrator.

## Findings

### P1 — link-role suppression in shared Rail callers (FIXED)

`home/modules/Rail.tsx` clones each child with
`aria-roledescription="slide"` onto its root. Callers that put
`role="listitem"` directly on an interactive `<Link>` replaced the
anchor's implicit `link` role — assistive tech no longer announces the
element as navigable, and keyboard/AT affordance degrades. Affected:

- `feed/StoryRail.tsx` — story links carried `role="listitem"` + `slide`
- `home/modules/LooksRail.tsx` — same pattern
- `explore/CategoryShelf.tsx` — same pattern
- `discovery/CuratedEditsRail.tsx` — `CuratedEditCard` root link carried
  `role="listitem"` (and the `slide` roledescription injected by
  cloneElement was silently swallowed by the composite, which does not
  forward unknown props)

Correct pattern already in tree: `home/modules/EntryBand.tsx` —
`<div role="listitem">` wrapping the link.

**Fix:** all four callers now wrap each tile in a non-interactive
`<div role="listitem" aria-roledescription="slide">` carrying the
snap/shrink geometry; the links keep their implicit role and their
accessible names.

### P1 — three more offenders found by repo-wide DOM sweep (FIXED)

A Playwright probe of the production build found the same defect in
surfaces the reviewer did not list:

- `explore/LooksMoodboards.tsx` — LookCard + MoodboardCard links
- `explore/TrendingTopics.tsx` — 6 theme links
- `pdp/CuratedCollectionsRail.tsx` — featured-collection links
- `pdp/SeenInLooksRail.tsx` — look links
- `search/CategoryTile.tsx` — category links (used by /categories and
  search recovery, both inside `role="list"` grids)

All repaired with the same wrapper pattern. Post-fix DOM probe:
`/`, `/explore`, `/collections`, `/search`, `/categories`, `/item/l1`,
`/collection/col1`, `/wallet/send`, `/bag`, `/poster/archive`, `/inbox`
— **0 interactive elements carrying `listitem`/`slide` roles**, every
interactive child sits inside a non-interactive `listitem` wrapper.

### P2 — filter chips inside a `<nav>` landmark (FIXED)

`closet/ClosetBrandRail.tsx` rendered the brand/price-drop filter strip
as `<nav>`. Filter buttons do not navigate; a navigation landmark is
misleading (same defect class wave 18 fixed in the bundle filter chips).

**Fix:** `<nav>` → `<div role="group">` keeping the carousel
roledescription + count label; chips keep native button + `aria-pressed`.

### P3 — count/label grammar (FIXED)

- `"N items"` hardcoded plural in `Rail.tsx`, `StoryRail.tsx`,
  `collections/CuratedRail.tsx`, `search/SearchAuctionRail.tsx`,
  `bundle/BundleUpsellRow.tsx` → singularized conditionals.
- Triple announcement (module section → carousel group → list all
  repeating the same label) → inner `role="list"` scroller in
  `Rail.tsx` no longer repeats the name; the group labels the region.
- `CuratedEditsRail` rendered 4 `aria-hidden` skeletons inside the
  list while the region announced "4 items" → during live load the
  region announces the rail name alone (`count={0}`).
- `SearchAuctionRail` heading used `text-label` → `text-section-title
  font-semibold` per house heading grammar.
- `wallet/send/BeneficiariesSection` region named "Recipients" while
  the visible heading is "To" → `aria-labelledby` on the heading.
- `bag/BagBundleSuggestions` heading `font-bold` → `font-semibold`.
- `inbox/SharedMediaGrid` `role="list"` with bare button children →
  `role="group"` (grid cells must remain buttons; group has no
  required-children constraint).

### Not fixed (documented)

- Heading-level skips inside tab panels — pre-existing, not wave-18
  introduced; tracked as P3 backlog.
- `MediaAttachment` 4:3 frame on local portrait media crops content
  that previously rendered intrinsically — matches remote-media
  behavior; flagged for a deliberate product decision later.

## Residual risk

`Rail.tsx` still uses `cloneElement` to inject `slide` onto children.
That works for callers passing plain elements (EntryBand wrapper divs)
but silently no-ops on composites that don't forward props — the same
trap that produced this P1. Mitigated today because all four offenders
now mark up their own `slide` wrappers explicitly; a future hardening
could type the children contract instead of relying on injection.
