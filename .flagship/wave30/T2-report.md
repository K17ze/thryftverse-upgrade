# W30-T2 — Display typography grammar for module/section headers

## What changed

Every home-feed rail, the entry band, and the auctions discovery tail
headers now render in a dedicated display register instead of the quiet
utility label they shared with checkout/verification screens.

## Files changed

- `web/src/app/globals.css` — added one type rung, `--text-module-title`
  (20px / 28px line-height / -0.5px tracking / 600 weight), placed between
  `item-title` and `price-list` in the scale block. No colors, no other
  tokens touched; the generated `@thryft-tokens:*` blocks were left alone.
- `web/src/components/home/modules/ModuleSection.tsx` — the module chrome
  now renders its own header markup: `<h2 class="text-module-title
  font-semibold text-text-primary">` plus the same quiet "See all" link
  (identical classes to `SectionHeader`'s affordance, `forward` icon 16px).
  The `SectionHeader` import was replaced with `next/link`. The
  `aria-label={title}` on the `<section>`, the dismiss affordance, the
  fatigue channel, and the `action` button are unchanged.
- `web/DESIGN-SYSTEM.md` — documented `text-module-title` in the type
  scale list and added a sentence defining the role (merchandising
  headers via `ModuleSection`; heavier than tile titles, quieter than
  the page h1; sentence case, no eyebrow).

## Rationale for the rung

- `text-section-title` (17/600/−0.4) is the quiet utility label — it is
  used by `SectionHeader`, `EmptyState`, checkout/verification/live-host
  surfaces where a label register is correct. Reusing it would keep the
  one-register problem; bumping it globally would inflate every utility
  screen.
- `text-item-title` (18/600) is the tile's own title — a module header
  must sit above it, not equal it.
- `text-module-title` at 20/600/−0.5 lands between tile titles (18/600)
  and the page h1 `screen-title` (24/700): +2px over tile titles, −4px
  and a full weight step under the h1. Tracking −0.5px (−0.025em)
  matches the tightening gradient into display roles (`screen-title` is
  −0.025em relative) — the "tight caps" grip without letter-spaced
  eyebrows, which the codebase deliberately avoids (sentence case
  preserved).
- `price-list` exists at 20px but is a 700 tabular numeric role —
  wrong semantics for a heading.

## Why ModuleSection no longer composes `SectionHeader`

`SectionHeader` hardcodes `text-section-title` on its `<h2>` and its
`className` prop lands on the wrapper, not the heading — so the rung
cannot be overridden without touching `ui/SectionHeader.tsx` (outside
this task's ownership, shared by ~15 non-module consumers) or relying on
a `[&_h2]:` descendant override whose win over the h2's own
`text-section-title` class depends on Tailwind's internal emit order.
Inlining ~15 lines of header markup in `ModuleSection` is deterministic
and keeps module chrome self-contained; the quiet "See all" affordance
was copied verbatim (noted in a comment) so link weight/gutter stay
identical.

## Consumers lifted automatically (zero edits)

`FreshDropsRail` ("Fresh drops"), `LooksRail` ("Looks to shop"),
`MemberEditsRail` ("Member edits"), `FeaturedSellersRail`
("Featured sellers"), `RecentlyViewedRail` ("Recently viewed"),
`EntryBand` ("Start here"), and `AuctionsDiscoveryTail` ("Categories",
"Results") — all pass a plain sentence-case `title` prop; no renames
needed.

## Other section-header patterns audited

- `src/components/home/` — no hardcoded `<h*>` outside ModuleSection;
  every module already routes through it.
- `src/components/auctions/hub/` — no heading elements at all; the
  "Categories"/"Results" headers are ModuleSection instances and pick up
  the rung automatically. No auctions-hub redesign touched.

## Constraints honored

No new colors, no eyebrows/badges, no letter-spaced caps; headings stay
`<h2>` inside `<section aria-label>`; dismiss/action affordances
untouched; forbidden files (EntryBand, HomeFeed, page.tsx, ProductTile,
MasonryGrid, pdp/*) unmodified.

## Verification

- `npx tsc --noEmit` — exit 0, no errors.
- `npx eslint src/components/home/modules/ModuleSection.tsx` — exit 0,
  no warnings.
