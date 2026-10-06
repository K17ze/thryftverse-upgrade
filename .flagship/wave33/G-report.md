# wave33 · Task G — O19 icon-button clone closure (web)

Scope: finding O19 — `h-11 w-11 rounded-full` icon-button clones in
`web/src` outside the design-system primitive
(`web/src/components/ui/IconButton.tsx`). Constraint held throughout:
touch nothing under `lib/contracts/`, `components/orders/`, `checkout/`,
or any `verification` path/content. No commits.

## Re-measurement (the "29" number)

`grep -rn "rounded-full" web/src --include="*.tsx" | grep -E "h-11|h-10|size-11|w-11|w-10"`
yields **53 same-line hits**, decomposing as:

| Bucket | Count | Verdict |
|---|---|---|
| `<Skeleton>` placeholders | 26 | not buttons — untouched |
| decorative spans / avatars / handles | 10 | not buttons — untouched |
| `IconButton`'s own base classes | 1 | the primitive itself |
| interactive icon-button clones | **16** | 9 converted, 7 skipped |

A ±8-line proximity pass (split template literals / joined strings)
found no additional h-11/w-11 rounded-full clones — every off-line hit
was a smaller element (h-3…h-8) sitting near an unrelated h-11.

## IconButton API extension (minimal, documented)

`web/src/components/ui/IconButton.tsx` + `web/DESIGN-SYSTEM.md`:

- The disjoint chrome union grew from 3 flags to 7 via a mapped union
  (`IconButtonChromeFlag`) — the `never`-exclusivity contract is
  preserved identically, and the type now scales without a 7-armed
  hand-written union:
  - `quiet` — `text-text-muted hover:text-text-primary` (muted glyph
    lifting to primary, no fill — the "secondary affordance" grammar
    three clones already used).
  - `onMediaQuiet` — `text-scrim-text-secondary hover:text-scrim-text-primary`
    — controls nested *inside* a scrim surface (the surface carries the
    scrim; no drop-shadow, no wash).
  - `danger` — `text-danger-text hover:bg-danger-subtle` (destructive
    grammar, mirroring `Button`'s `danger` variant).
  - `elevated` — `border border-border bg-surface-elevated
    text-text-primary shadow-floating` (floating controls over scrolling
    canvas).
- `iconClassName?: string` — forwarded to the glyph svg. **This is load-
  bearing, not decorative**: Tailwind v4 emits `text-*` utilities sorted
  alphabetically, so `.text-text-primary` lands *after* `.text-brand`,
  `.text-text-muted`, `.text-rating-star`, `.text-danger-text` in the
  stylesheet — a `text-*` passed via `className` silently loses the
  cascade to the chrome's own colour. A colour declared on the svg
  itself (`color: …` → `currentColor`) cannot be re-tinted by the
  button's text or hover colour. Used for selected-state tints.

## Converted (9 clones)

| File:line | Was | Now |
|---|---|---|
| `components/live/LiveReactions.tsx:111` | exact `onMedia` clone | `onMedia` — **pixel-identical** |
| `components/home/modules/GalleriaBanner.tsx:81` | scrim dismiss, no hover | `onMedia` — rest state identical; gains canonical scrim hover wash (see deviations) |
| `components/home/modules/LeadSpotlight.tsx:130` | same | `onMedia` — same note |
| `components/home/modules/ModuleSection.tsx:188` | muted dismiss | `quiet` — identical |
| `components/coown/alerts/AlertRow.tsx:135` | danger delete | `danger` — identical |
| `components/home/BackToTop.tsx:34` | floating elevated chip | `elevated` + layout classes — identical |
| `components/create/LookTagCanvas.tsx:299` | scrim-quiet remove in tag callout | `onMediaQuiet` + `transition-colors` — identical |
| `components/coown/MarketRow.tsx:57` (WatchStar) | muted→primary, amber when watched | `quiet` + `iconClassName={watched && 'text-rating-star'}` — see deviations |
| `components/auctions/AuctionWatchButton.tsx:75` | media/plain dual chrome | `{onMedia \| quiet}` spread (the disjoint union forbids `flag={cond}` pairs) + `iconClassName` for watched-brand |

All keep `pressable`, `h-11 w-11`, `rounded-full`, `aria-label`/
`aria-pressed`, `data-module-dismiss`, positioning, and hit-target ↔
visible-shape separation (44px target, 14–24px glyph) intact.

## Deliberate deviations from byte-exact render (documented, reviewable)

1. **`onMedia` clones gain the canonical scrim-hover wash**
   (`hover:bg-scrim-text-primary/10`) — GalleriaBanner, LeadSpotlight,
   AuctionWatchButton-media. The clone authors wrote "no chrome circle"
   — that contract is about *rest-state* chrome, which remains chrome-
   free. The wash is the documented `onMedia` grammar and already ships
   in-app on LiveReactions; this is grammar unification, not new design.
2. **MarketRow WatchStar watched-hover now holds amber.** The hand-
   rolled clone carried `hover:text-text-primary` + `hover:
   text-rating-star` together — the cascade (`text-text-primary` sorts
   later) made the star turn white on hover, defeating the author's
   `hover:text-rating-star`. With `iconClassName` the svg owns the tint
   and stays amber — the intended render.

## Skipped — with reason (7 residual clones)

| File:line | Reason |
|---|---|
| `components/create/LookTagCanvas.tsx:253` | **Not an icon button** — pointer-drag pin handle (`onPointerDown/Move/Up`, `touch-none`, grab cursors, compound pin-mark child). |
| `components/inbox/composer/ComposerInputBar.tsx:159` | Responsive **dual-face** control — mobile filled `bg-brand` disc + md-up quiet glyph are two children of one button; IconButton is glyph-only by contract. Splitting changes DOM/tab semantics. |
| `components/inbox/composer/VoiceRecordingBar.tsx:97` | Same dual-face structure (stop affordance). |
| `components/layout/AccountMenu.tsx:87` | **Avatar trigger**, not an icon button — child is `<Avatar>`, ring state on open. |
| `components/profile/hero/ProfileHeroIdentity.tsx:178` | `Link` wrapping a nested 28px `border bg-surface` badge — compound visible shape, no `children` slot on IconButton. |
| `components/search/SearchLanding.tsx:266` | Corner-aligned compound: 20px `bg-surface-elevated` disc held at `items-start justify-end` + hover-reveal opacity — IconButton centres a bare glyph; converting changes the visible shape. |
| `components/wallet/ConvertFormSection.tsx:133` | **`h-10 w-10` (40px) contract** — IconButton's hit is fixed at 44px; shrinking via className loses the utility cascade (`h-11` sorts after `h-10`). Would need a hit-size axis — deferred. |

## Out of scope for O19 (other size contracts, flagged)

- `h-9 w-9` (36px) icon buttons: `inbox/GroupInfoHero.tsx:85`,
  `live/ReplaysGrid.tsx:83`, `inbox/bubble/MessageActionsMenu.tsx:222,255`,
  `wallet/WalletBalanceHero.tsx:70`,
  `moodboard/CreateMoodboardSheet.tsx:134`. Converting to a 44px hit
  would visibly reflow their containers — a compact-size axis is a
  separate finding.
- `components/orders/OrderCounterpartyCard.tsx:43` (Skeleton, anyway)
  and `app/orders/loading.tsx:16` — orders surface, excluded by brief.
- `components/checkout/CheckoutStates.tsx:30` — Skeleton; checkout
  excluded by brief.
- `components/verification/response/DemandResponseReceipt.tsx` —
  verification excluded by brief.

## Residual count

- **Interactive `h-11 w-11 rounded-full` clones: 9 → 6 remaining**
  (all structurally unmappable today: dual-face, children-bearing,
  non-icon content, or non-44px contract).
- Decorative/placeholder `rounded-full` hits unchanged (skeletons,
  avatar media, scrim discs, sheet handle, toggle tracks — none are
  icon buttons).

## Adjacent finding worth a follow-up (not fixed here — off-surface)

`app/seller-hub/quick-replies/page.tsx:87` passes
`className="text-text-muted hover:text-danger-text"` to IconButton —
per the cascade finding above, `text-text-primary` on the base chrome
wins, so the muted rest state is silently inert (the `hover:` classes
happen to survive). Should be migrated to `danger`-family chrome or
`iconClassName` when that surface is next touched.

## Gates

- `npx tsc --noEmit` — **clean** (0 errors; `data-*` passthrough, union
  spread, and `iconClassName` all typecheck).
- `npx eslint` on all 10 touched files — **clean**.
- `npm run anti-patterns` — **0 violations** (13/13 enforced detectors;
  report-only warnings unchanged at baseline).

## Files touched

`web/DESIGN-SYSTEM.md`, `web/src/components/ui/IconButton.tsx`,
`web/src/components/auctions/AuctionWatchButton.tsx`,
`web/src/components/coown/MarketRow.tsx`,
`web/src/components/coown/alerts/AlertRow.tsx`,
`web/src/components/create/LookTagCanvas.tsx`,
`web/src/components/home/BackToTop.tsx`,
`web/src/components/home/modules/GalleriaBanner.tsx`,
`web/src/components/home/modules/LeadSpotlight.tsx`,
`web/src/components/home/modules/ModuleSection.tsx`,
`web/src/components/live/LiveReactions.tsx`.
