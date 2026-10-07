# Wave 35 — Agent B report: browse / search / collection / moodboard chrome

Scope owned: `web/src/components/search/**`, `web/src/components/collections/**`,
`web/src/components/moodboard/**`, `web/src/components/closet/ClosetFilterControls.tsx`,
`web/src/components/catalogimport/LiveItemStep.tsx`.

## The change — one editorial grammar: media, then text below

The verified "AI-assembled" tell on browse/search was two stacked habits:
rounded-rectangle shortcut tiles with a dark gradient scrim carrying a white
label + count on the image, and every interactive control rendered as a filled
grey (`bg-surface-alt`) pill. Vinted/Depop/eBay run the opposite: bare media
with the label underneath, and discovery/filter chrome as thin 1px outlines.

One grammar was picked and applied consistently — **bare media + label text
below the frame**, the same reading order the product tile grid already runs.
Departments with no real cover keep an honest flat text tile (the second
allowed grammar, already the search-landing `CategoryCard` fallback) — no
third pattern was invented.

## What changed (file:line)

### New primitive — `web/src/components/search/OutlineChip.tsx` (new file)
- Thin-stroke chip replacing the shared filled `Chip` on owned surfaces:
  1px `border-border`, no fill, `rounded-full`, h-9 (L47–58). Selection is a
  stronger stroke (`border-text-primary`), never a fill — an applied scope
  reads as the same control at higher emphasis, not a different object.
- Modes mirror the shared `Chip` 1:1 so call sites swap without behaviour
  change: toggle (`<button aria-pressed>`, L128–140), removable token —
  inert label span + nested named remove button, `aria-describedby` reads
  the label (L101–126), and `href` renders a real `next/link` (L81–99).
- `outlineChipClass` exported (L45–46) so neighbouring triggers match the
  grammar exactly. `::after` pad-out stretches the hit area to 44px (L52) —
  visible shape stays a hairline, hit target stays honest.
- Deliberately *not* added to `components/ui/` — out of scope; this is the
  local grammar for the owned chrome.

### Shortcut tiles — scrim-label-overlay removed
- `search/BrowseCategoryRail.tsx` — rail tiles now render bare 4:3 media with
  name + live count in a text block *below* (L58–86); the scoped department's
  marker is a `ring-2 ring-brand` on the media frame + `aria-current`
  (L63–66), not white scrim text. No-cover departments keep the flat
  `bg-surface-alt` text tile (L91–104). `Rail` region/roles unchanged.
- `search/CategoryTile.tsx` — same conversion (L54–79); the caller's aspect
  rung still owns the silhouette (media frame flexes inside the card box),
  so the /categories grid didn't reshape — only the label moved off the
  image (L12–14). Flat text fallback retained (L83–92).

### Filled `Chip` → `OutlineChip` across search chrome
- `search/BrowseClient.tsx` — department scope chips (L181–191), including
  the "Trending brands" row the brief named.
- `search/CategoryClient.tsx` — subcategory scope chips (L202–212).
- `search/BrandFacetChips.tsx` — brand facet chips (L88–100).
- `search/ActiveFilterChips.tsx` — applied-filter tokens in removable-token
  mode (L98–115); remove affordance stays a named button.
- `search/RefinedResults.tsx` — toolbar + related searches: density toggle
  and "Filters · N" sheet trigger are `OutlineChip`s (L323–348); related
  terms render as link chips (L460–465). **Fix found in verification:**
  the density toggle's `hidden sm:inline-flex` lost to the chip's base
  `inline-flex` at 390px, so the gate moved to a wrapper div
  (`hidden sm:block`, L327–336).
- `search/SortDropdown.tsx` — trigger restyled to the chip grammar:
  `rounded-full border border-border`, no fill, chevron carries the
  dropdown meaning (L141–148); `aria-haspopup`/`aria-expanded` untouched.
- `search/SearchGuides.tsx` (L100–106), `search/SearchRecovery.tsx`
  (L83–85), `search/SearchLanding.tsx` recent searches (L259–261),
  `search/TrendingShortcuts.tsx` (L61–68) — filled pills swapped to
  `OutlineChip`.
- `search/client/SearchResultsContainer.tsx` — audited; no chip/scrim
  usage, unchanged.

### Collections & moodboard surfaces — label off the media
- `collections/CuratedRail.tsx` — CuratedCard drops the portrait scrim +
  theme-eyebrow + title-over-media stack; bare cover with title + curator
  avatar/handle/verified + `· N pieces` below (L85–117). Accessible name
  still derives from visible content (comment L74–76). Sheet, live/fixture
  resolution, skeletons unchanged.
- `collections/detail/CollectionHeader.tsx` — hero is now a bare 4-cell
  media strip (L47–66) with title + Private/Archived tags + owner/counts/
  meta in the flat block below (L68–113). One header grammar whether or
  not covers exist — seller closets were already flat.
- `moodboard/MoodboardBoardCard.tsx` — `OwnedBoardCard` loses the collage
  scrim + over-media title/count/`MediaBadge`; title + `lock · N items ·
  age` meta line below (L110–124), matching `UserCollectionCard`.
  `PublicBoardCard` already ran label-below — unchanged (L129–159).
- `moodboard/detail/MoodboardCoverHeader.tsx` — cover is a bare media
  band (L59–69); title/inline-edit input, Private tag and owner meta sit
  in the flat block below (L70–127). No scrim — text never sits on the
  image.
- `moodboard/detail/RelatedMoodboards.tsx` — skeleton updated to mirror
  the new card rhythm (media + two text bars, L152–157).

### Closet chrome
- `closet/ClosetFilterControls.tsx` — `RemovableChip` retargeted to
  `OutlineChip` removable-token mode (L55–72); the Filters sheet trigger
  swapped `variant="secondary"` → `variant="outline"` (L155–162). The
  rounded-full `SearchField` is untouched — deliberate grammar per brief.

## Deliberately retained patterns

- **Flat `bg-surface-alt` text tiles** for departments with no real cover
  (`BrowseCategoryRail` L91–104, `CategoryTile` L83–92) — media adds
  nothing; this is the sanctioned second grammar, not a new pattern.
- **`bg-scrim-ink/40` + check on cover-picker thumbs**
  (`collections/detail/CollectionSheetsGroup.tsx` L271–279) — a selected-
  state indicator on a media picker, functional chrome, not a label.
- **On-media status tokens** (badge/dot overlays on tiles elsewhere) — the
  anti-pattern gate counts them as advisory (43), not violations; they
  carry status meaning the references also keep.
- **Filled controls outside owned scope** — `components/profile/
  BoardSortControl.tsx` L28 renders the /collections sort trigger as a
  filled `bg-surface-alt` control (`profile/` is not in this lane's
  ownership; flagged, not edited).
- `SearchField`/`ClosetFilterControls` rounded-full fields — deliberate
  grammar per brief, untouched.
- `catalogimport/LiveItemStep.tsx` — audited; no chip, scrim, or overlay
  pattern present. No change.

## Gates

- `npx tsc --noEmit` — **clean** (exit 0).
- `npx eslint` on all 19 touched owned files — **clean** (no output).
- `node scripts/anti-patterns.mjs` — **13/13 enforced detectors clean —
  0 violations**. Report-only advisories: `on-media-status-token` 43
  (pre-existing), `aria-label-text-mismatch` 0, `duplicate-h1-tile-title` 0.
- grep audit: no `components/ui/Chip` imports, no gradient/scrim utilities
  left in owned files.

## Screenshots (server :3023)

- `research/audit-views/wave35-live/post-b-browse-1440.png`
- `research/audit-views/wave35-live/post-b-browse-390.png`
- `research/audit-views/wave35-live/post-b-search-1440.png`
- `research/audit-views/wave35-live/post-b-search-390.png`
- Extra coverage: `post-b-{categories,moodboards,collections}-{1440,390}.png`
- Eyeballed: category rail reads media-then-label; scope/brand/toolbar
  chips all thin outline at both widths; moodboards hub cards consistent
  with Discover grid; /collections curated rail label-below; mobile
  density toggle hidden at 390 after the wrapper fix.

## Concerns

- `BoardSortControl` (profile/) keeps the old filled `bg-surface-alt`
  trigger on /collections — visible next to my outline grammar; owned by
  another lane. A one-line restyle to the chip grammar is ready if the
  orchestrator wants it.
- The 390px browse shot shows the "2 Issues" red dev badge overlapping
  the bottom nav — pre-existing dev tooling, not this change.
- `_w35b-shots.mjs` / `_w35b-verify.mjs` are untracked capture scripts in
  `web/` — kept for the audit trail; delete if the repo doesn't want
  them committed.
