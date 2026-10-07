# Wave 36 — anti-AI grammar extended to the rest of the app

Continuation of wave 35's live cross-comparison method. Wave 35 covered
discovery (cards, search, home, auctions, PDP, feed); wave 36 covers
everything else. 36 live captures taken (18 surfaces × {1440,390}) →
`research/audit-views/wave36-live/`, on `next dev :3021` (clean `.next`).

## Pre-dispatch eyeball (controller)

- **settings/** — already the in-app gold standard: flat rows, hairlines,
  type hierarchy. Used as the reference grammar for other tracks.
- **inbox** — mostly clean; tells: grey "Countered" status pill in offer
  card, grey filled Counter/Cancel buttons, grey rounded item-context
  card, filled black Accept (Accept=primary is fine).
- **galleria** — serif cover-story overlay on full-bleed media is real
  editorial art direction (kept by rule — same carve-out as
  EditorialTile). Collections bands below still card-heavy.
- **sell** — already close; stepper circles/dropzone/preview honest.
- **pulse** — the densest remaining overlay stack: FOLLOW white pill on
  media, LIVE pill + attached item bar bottom-left, duplicate black
  Follow buttons in right rail, grey "Open the auction" fill, red LIVE
  pills in up-next rows.
- **checkout** — honest empty state; needs the flow-level audit (fills,
  cards, field radii) not just the empty render.

## Tracks (parallel, file-disjoint)

| Track | Owns | Focus |
|---|---|---|
| 36-A | bag, checkout, orders, offers, trading, saved, filters | commerce flow chrome |
| 36-B | inbox, notifications, convsearch, appeal, report, support, review | comms rows, status pills, buttons |
| 36-C | settings, profile, auth, closet, wallet, agents | card-grid dashboards → hairline groups |
| 36-D | sell, create, creatorAnalytics, seller, catalogimport, livehost, live, poster | form/live/host surfaces |
| 36-E | galleria, coown, pulse, outfits, look, pools, verification, visualsearch, media | community + pulse overlay stack |
| 36-F | ui/, layout/, flagship/, charts/ + search/OutlineChip.tsx | chip collapse, primitive audit, drift reports |

## Constraints (all tracks)

Bare media default · containment for meaning only · media=xl /
utility=8-12px · hairlines, 1px fields, 2px selection · no new
pills/gradients/glass/shadows · honest data · a11y + behavior preserved ·
`ui/Chip` for chips (F is collapsing OutlineChip into it).

## Status — CLOSED

All six tracks landed, union-verified (whole-tree `tsc --noEmit` = 0;
`anti-patterns.mjs` 13/13 enforced = 0 violations):

- `fe90efbe` — 36-F: single `ui/Chip` primitive (OutlineChip → 18-line
  re-export alias, zero call-site churn); `chipClass()` exported; Button
  secondary → hairline; SegmentedControl → bordered capsule; Rail arrows
  → quiet chevrons; Toast/chart shadows off. Radius-drift (~70 lg sites)
  + verified-icon (61 sites) inventories in F-report.
- `f6212d85` — 36-D: live hero → bare media + flat lockup panel; host/
  seller status pills → quiet text; sort groups → text toggles; sell
  stepper verified honest. Poster audited clean.
- `587e4d2e` — 36-A: bag/checkout/orders flattened; "Auth included"
  re-gated to real verified status (honesty fix); selection by RadioMark
  not fill.
- `449e7cae` — 36-B: inbox/support status pills → quiet ink; tinted
  cards → flat rows; convsearch trust card → hairline group.
- `fb9a7034` — 36-C: wallet/settings/profile card grids → hairline
  bands; shared STATUS_TEXT_CLASS map; 25+ secondary → outline; closet
  media lg→xl.
- `fd567e0e` — 36-E: pulse FOLLOW pill → text cue; LIVE+item overlay →
  one segmented strip; galleria cards → bare cover + caption; outfit
  builder badges gated to edit mode.

## Verified visually

`post-{a..e}-*.png` + `final-{pulse,live,inbox}-1440.png` in
`research/audit-views/wave36-live/` — pulse now text-weight follow +
single segmented strip; live hero bare media + flat panel; sell stepper
one filled dot + numerals.

## Residuals (next wave)

- ~70 `rounded-lg` media-frame sites (F-report inventory) — the lg→xl
  drift sweep.
- 61 verified-icon sites — needs the density policy from F-report
  applied, not a blind sweep.
- Populated commerce states (bag with items, checkout mid-flow) not
  pixel-verified — no seeded session; class-level evidence only.
- `LiveProductRail` on-media item plates kept deliberately
  (media-contrast containment) — candidate for a single scrim shelf.
- `MovePill` is now a misnomer (text, not pill) — cosmetic rename deferred.
