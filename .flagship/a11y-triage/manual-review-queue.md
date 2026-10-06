# W30-F — manual review queue (axe needs-review rulings)

Rulings for the 8 `color-contrast` findings remaining after the code-level
pass. Each entry states why axe could not resolve the pair and what a human
with rendered pixels (or a sighted token check) must confirm.

**W31-A update — written judgments issued (2026-10-06).** All eight findings
resolved by worst-case computation against the effective background a chip
can see over a pure-white image; no rendered-pixel review remains required
for these items. Verdicts inline below.

- `color-contrast` — home `/` + search `/search?q=denim` (dark+light):
  Tile metadata text (`TileMetadata.tsx:70,74,87` — `text-text-primary` /
  `text-text-secondary` / `text-text-muted` on `--background`/`--surface`).
  Token math already passes AA wide (dark: 21:1 / ~7.9:1 / ~5.6:1; light:
  21:1 / ~5.7:1 / ~5.3:1); axe reports "incomplete" because the card's
  stretched `<Link>` (`ProductTile.tsx:161-166`) overlays the text and
  below-fold cells sit under `content-visibility:auto`, so the background
  stack is unresolvable programmatically.
  **VERDICT: PASS.** The overlaying link carries no fill, and
  `content-visibility` changes paint timing, not colours — the effective
  background is the flat canvas the token pairs were computed against.
  No fix; no human review needed.

- `color-contrast` — pdp `/item/l1` (dark+light): on-media chrome —
  `bg-overlay` badge (`PdpGallery` media counter "1 / 2", `MediaBadge` at
  `web/src/components/ui/MediaBadge.tsx` + `PdpGallery.tsx:282`), the
  `after:-inset-2` media action's `.tnum` label (`PdpGallery.tsx:454`),
  and the `bg-overlay` letter badge. Text is `text-scrim-text-primary`
  on `rgba(0,0,0,0.6)`+ scrim over arbitrary listing imagery — contrast
  depends on the rendered pixels under each chip.
  **VERDICT: PASS for `scrim-text-primary` sites.** Worst case = white
  image under the 0.6 scrim → effective bg ≈ `#666` (L≈0.133); `#FFF` on it
  lands ≈5.7:1 ≥ AA 4.5:1. **SPLIT: the `text-warning-text`/`drop-scrim`
  variants share group 3's failure below** — tracked as a fix, not a
  review item.

- `color-contrast` — auctions `/auctions` (dark+light): countdown/viewer
  chips — `AuctionCountdownChip` `text-warning-text` on `bg-overlay`
  (`web/src/components/auctions/AuctionCountdown.tsx:22-47`,
  `MediaBadge`), `.uppercase` live/sold badges over media, plus
  `AuctionRunwayCard.tsx:83` title text under the card's stretched link
  (`AuctionRunwayCard.tsx` tail Link).
  **VERDICT: FAIL (worst case) — promoted to a fix task.**
  `warning-text` is theme-scoped, but `bg-overlay`/`media-overlay-scrim`
  is a dark scrim in *both* themes. Over white imagery: dark theme
  `#D49454` on effective bg ≈`#575757` → ≈2.8:1; light theme `#8F5A10`
  (a light-canvas amber) on the same dark scrim → ≈1.0:1. Neither meets
  AA. Fix: a theme-stable `--scrim-warning` token (must hit ≥4.5:1 on the
  0.6-scrim worst case → ~`#FDE3BC` lightness band) or `scrim-text-primary`
  text + a non-colour status cue. `scrim-text-primary` badges and the
  stretched-link title (text on canvas, transparent overlay) **PASS**.

Queue state after judgments: **0 findings awaiting human review**;
1 promoted fix task (scrim-warning chips).
