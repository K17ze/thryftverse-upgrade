# Wave 35 — live cross-comparison + de-AI card/containment grammar

Trigger: user — "the cards, shape, the design language are still so AI bloated
looking in webapp! … do a live cross comparison and design upgradation."

## Method (what makes this wave different)

Not a doc review — a **live render comparison**. `next dev` on :3023 serving the
current tree (incl. salvaged wave-32/33 pass, committed `0d4fb0d8`); Playwright
captured 16 shots (8 surfaces × {1440,390}) → `research/audit-views/wave35-live/`.
Compared pixel-for-pixel against the harvested corpus
`research/raw-2026-10/shots/` (40 competitor shots, 7 references).

## Confirmed tells (evidence: tv-*.png vs ref-*.png)

1. **Dark seller chip on every product tile** — `bg-overlay` pill with
   avatar+@handle+✓ on media bottom-left (`ProductTile.tsx` ~191–204).
   Vinted/Grailed: bare media. Depop 390: heart icon only. Loudest tell.
2. **Scrim-label shortcut cards** — "Start here" (EntryBand) + /browse category
   rail: identical rounded rects, dark scrim, white label + "N items".
   Vinted: plain text links. Depop: flat. Repeated-card-silhouette tell.
3. **Filled grey chip rows** — TrendingBrandsRail + /browse brand chips.
   Vinted: thin OUTLINE dropdown chips. Depop 390: outlined pills. Filled≠right.
4. **Contained rounded hero + gradient scrim + overlay copy** — home + auctions
   hero ("Oversized Cotton Shirt · Ends in 34:54 · Place a bid ›"). Vinted:
   full-bleed media + flat white panel. Depop: flat colour block.
5. **Stray floating chrome** — unexplained ✕ (right of "Start here") and
   circular "N" prev-arrow bottom-left on home. Under C's investigation.
6. **Pill/badged auction cards** — OUTBID grey card + black "Bid again" pill,
   red LIVE pills + eye icons on every auction card.

## Tracks (parallel, file-disjoint)

| Track | Owns | Target |
|---|---|---|
| 35-A | `cards/**`, `feed/**` | bare-media tile grammar, seller-chip fix |
| 35-B | `search/**`, `collections/**`, `moodboard/**`, ClosetFilterControls, LiveItemStep | scrim-label cards, chip rows |
| 35-C | `home/**`, `discovery/CuratedEditsRail`, `explore/**` | hero, rails, chip grammar, stray chrome |
| 35-D | `auctions/**`, `pdp/**`, poster, look, profile/LooksGrid, bundle, orders receipt, coown/EducationBand | auction/PDP card grammar |
| 35-E | — (read-only) | forensic audit → `audit.md`, long-tail ledger |

## Constraints handed to every implementer

Bare media default · containment only for meaning (selection/primary/input/
status/grouping) · radius: media xl, utility 8–12px, no new sizes · hairline
strokes, 1px fields, 2px selection only · NO new pills/gradients/glass/shadows ·
typography+hairlines over filled chrome · honest data only (fabricated rail
dies rather than gets styled) · a11y + behavior preserved · gates: tsc +
eslint + anti-patterns + re-capture eyeball.

## Status

- `0d4fb0d8` — salvaged wave-32/33 pass committed (flat text rails, text sort,
  rounded-full search fields, xl media radius, dev-login footnote).
- All five tracks in flight.
