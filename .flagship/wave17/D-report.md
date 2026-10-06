# Wave 17 — Task D report: design-token enforcement (audit §1.1, §1.8 partial)

Scope owned: `web/src/app/globals.css`, `web/src/components/layout/**`,
`web/src/components/auth/**`, `web/src/components/media/UploadProgressRing.tsx`,
`web/src/components/pdp/PdpBuyDock.tsx`, plus repo-wide grep sweeps with the
published no-edit list. Status: **DONE_WITH_CONCERNS** — one deliberate
deviation from the audit's prescription, verified and justified below.

---

## 1. Default-namespace wipe (audit §1.1) — applied, with two verified survivors

Added to `globals.css` before the existing `@theme inline` map:

```css
@theme {
  --radius-*: initial;
  --text-*: initial;
  --container-*: initial;
}
```

### Deviation: re-declared survivor keys (second `@theme` block, `globals.css:141`)

The mandate says "re-grep after your edit to prove nothing silently unstyled."
I compiled the real `globals.css` through the local `tailwindcss` package's
`compile()` API (v4.3.3, `node_modules`) before and after the wipe. Measured:

- **Bare `rounded`** (~30 real class call sites repo-wide — *not* the 1,521
  `\brounded\b` matches, which are mostly `rounded-sm/md/…` prefixed) would
  emit **zero CSS** after the wipe. It rendered `0.25rem` = exactly the token
  `--radius-sm` (4px). I re-declared `--radius: 4px` so the deprecated key now
  resolves to our grammar explicitly instead of a coincidental Tailwind
  default. **Visual delta: zero.** Additionally, the 20 bare-`rounded` sites
  outside the no-edit list were converted to `rounded-sm` (§4); the compat
  key is the safety net for the 6 sites inside it + `ShopSection.tsx`.
- **`--container-*` namespace**: wiping it kills every named `max-w-xs…7xl`
  utility — **256 call sites repo-wide**, no token equivalent exists, and the
  no-edit list covers most of them. I re-declared **only the keys measured in
  use** (`xs,sm,md,lg,xl,2xl,3xl,4xl,5xl,6xl` = default rem values). Unused
  defaults `3xs/2xs/7xl` stay removed, so the enforcement is real at the
  edges. **Visual delta: zero.** Full removal of the named max-w grammar is a
  repo-wide migration — flagged as an integration note for a future wave.
- **`--text-*` wipe is 100% clean**: zero usages of `text-xs/sm/base/lg/xl`
  and `text-2xl…9xl` anywhere in `src` (verified before and after).

### Radius additions to `@theme inline` (`globals.css:213–217`)

`--radius-rail: 18px`, `--radius-xxl: 24px`, `--radius-full: 999px` —
completing the `Radius` map from `tokens.ts` (`rail`, `xxl`, `full` existed
in TS but were never mapped). Compile-verified: `rounded-rail`→18px,
`rounded-xxl`→24px, `rounded-full`→999px emit correctly; `rounded-xs`/
`rounded-2xl`/`rounded-3xl` now emit nothing (0 usages — intended).

## 2. Off-token type fixes (all confirmed sites)

- New **wordmark role** in `@theme inline` (`globals.css:299–308`), mirroring
  the mobile screens' `wordmark` style — one role, two measured sizes:
  - `--text-wordmark`: 22/28, ls −0.8px, w800 — chrome size
  - `--text-wordmark-lg`: 26/32, ls −0.8px, w800 — hero size
  The task suggested a `text-display-*` name; `text-wordmark` was chosen
  because the mark is a brand role, not display copy, and the name matches
  the mobile style it mirrors. Two sizes were required — 22px and 26px are
  distinct measured values, neither collapses onto the existing display
  scale (24/28/32/40).
  - `layout/Logo.tsx:8` — `text-[22px] font-extrabold tracking-[-0.8px]` → `text-wordmark`
  - `layout/AppShell.tsx:115` — same → `text-wordmark`
  - `auth/AuthShell.tsx:92` — `text-[26px] font-extrabold tracking-[-0.8px]` → `text-wordmark-lg`
- `pdp/PdpBuyDock.tsx:137,148` — `text-[11px] font-medium` ×2 → `text-meta`
  (11/14, w500 — the token already carries the weight; `font-medium` dropped).
- `media/UploadProgressRing.tsx` — `stroke="#ffffff"` → `stroke="currentColor"`
  with `text-scrim-text-primary` on the `<svg>` (scrim white is correct over
  media in both themes; plain `currentColor` alone would inherit page text
  colour). The track ring `stroke="rgba(255,255,255,0.45)"` →
  `stroke="currentColor" strokeOpacity={0.45}` — same rendered value, one
  colour grammar for the whole glyph.
- `theme/tokens.ts` — added `wordmark`/`wordmarkLg` to `Type` so the TS
  token table stays in sync with globals.css (the file's JSDoc mandates it).

Repo-wide `text-[Npx]` count after edits: **0** (the `GalleriaHero` 56px site
the audit measured is already gone — no `text-[` arbitrary remains in `src`).

## 3. Sweep results — `tracking-[` and other magic values

`tracking-[-0.8px]`: **0 remaining** (absorbed by the wordmark role).

`tracking-[…]` sites where **no token fits — reported, not fixed**:

- `auth/SignupView.tsx:108` — `tracking-[0.1em]` (in scope). em-tracking on a
  `<code>` referral-code element; no em-tracking token role exists.
- `pdp/PdpGallery.tsx:184` — `tracking-[2px]` (uppercase scrim overlay label).
- `profile/SharePassportSheet.tsx:189` — `tracking-[-0.4px]`.
- `ui/SoldOverlay.tsx:16` — `tracking-[1.2px]` (uppercase scrim label).
- `app/invite/InviteView.tsx:187` — `tracking-[0.2em]`; `app/invite/[code]/page.tsx:51` — `tracking-[0.15em]` (code displays).
- **`tracking-[0.08em]` — 125 occurrences repo-wide** (concentration:
  coown 36 files, wallet 12, inbox 4, agents 4). It is the de-facto
  uppercase-micro-label grammar; no token expresses em-based tracking roles.
  Recommendation: a future wave could mint e.g. `--tracking-caps-label` or
  bake it into a caps-label variant; conversion is cross-owner and was not
  done here.

## 4. `w-[Npx]`/`max-w-[Npx]` mass-rewrite — deliberately skipped per task

Owned-scope one-off geometry kept as-is (no container/max-w token exists in
globals for any of these): `max-w-[1440px]` ×3 (`Header.tsx:46,71`,
`Footer.tsx:90` — *this is a real pattern*, the shell content width; a
`--container-shell`-style token is a candidate for a future wave),
`max-w-[720px]` (`PdpBuyDock.tsx:129`), `min-w-[130px]` (`PdpBuyDock.tsx:213`),
`max-w-[calc(100vw-2rem)]` (`DepartmentNav.tsx:159`), `h-[68px]`
(`MobileTabBar.tsx:79` — documented in the scroll-padding comment),
`pb-[76px]` (`AppShell.tsx:133`), `max-h-[50dvh]`/`max-h-[420px]`
(CommandPalette/SearchSuggestions), `min-w-[148px]` (`DepartmentNav.tsx:165`),
`max-w-[220px]` (`Footer.tsx:94`), `h-[52px] w-[52px]` (`MobileTabBar.tsx:99`).

## 5. Bare-`rounded` → `rounded-sm` conversions (sweep fix, 20 sites)

All rendered 4px; `rounded-sm` = `--radius-sm` = 4px, so conversion is 1:1:

- `components/layout/CommandPalette.tsx:206` (owned)
- `app/auctions/create/page.tsx:77,78` · `app/seller-hub/settings/page.tsx:60,61`
- `components/auctions/AuctionRows.tsx:144`
- `components/bag/BagSellerGroup.tsx:137,143`
- `components/create/CreateFlow.tsx:247,248`
- `components/profile/edit/MediaSection.tsx:86,93,177,186,233,242`
- `components/profile/ReviewList.tsx:165`
- `components/seller/hub/SellerListingsPerformance.tsx:48`
- `components/seller/ListingManagementToolbar.tsx:67`
- `components/seller/table/RowCheckbox.tsx:30`

## 6. Verification

- `npx tsc --noEmit` → exit 0 (re-run after `tokens.ts` edit: exit 0).
- `npx eslint` on all 16 edited files → clean, no output.
- `globals.css` compiled via `tailwindcss` `compile()` API → no errors;
  utility emission audited per-candidate (script run, removed after).
- Re-grep after edits: `rounded-(2xl|3xl|4xl)`, `rounded-xs`,
  `text-(xs|sm|base|lg|xl)`, `text-(2xl…9xl)` → **0 usages** in `src`
  (the only residual is the comment in `globals.css` itself).
  `text-[Npx]` → 0. `stroke="#hex"`/`stroke="rgba(…)"` in owned scope → 0.

## 7. Integration notes for the orchestrator

1. **`--container-*: initial` cannot be fully enforced yet.** 256 named
   `max-w-*` call sites repo-wide have no token replacement; the used subset
   was re-declared (unused `3xs/2xs/7xl` are now dead). If the system wants
   container-width tokens, a wave should mint `--container-*` names in the
   inline map and migrate the 256 sites — mostly inside other agents'
   directories.
2. **Bare `rounded` is kept alive** by the `--radius: 4px` compat key for
   the sites I could not touch: `coown/asset/MarketHeader.tsx:136`,
   `coown/asset/trading/TradeFormComposer.tsx:152`,
   `moodboard/MoodboardCompareSheet.tsx:70`,
   `wallet/ConvertFormSection.tsx:114`,
   `wallet/exchange/ExchangeFormSection.tsx:162`, and
   `profile/edit/ShopSection.tsx:65` (user-authored, do-not-edit). Owners
   should swap to `rounded-sm`; only then can the compat key be deleted.
3. `tracking-[0.08em]` ×125 is an un-tokened emergent convention — decide
   whether it becomes a token or stays an idiom.
4. `max-w-[1440px]` ×3 in `Header`/`Footer` is the shell content width —
   candidate for a real container token.
5. `ui/SoldOverlay.tsx:16` (`tracking-[1.2px]`), `pdp/PdpGallery.tsx:184`
   (`tracking-[2px]`), `profile/SharePassportSheet.tsx:189` (`tracking-[-0.4px]`)
   have no token equivalent — left for their owners.

## Files changed (16)

- `web/src/app/globals.css` — namespace wipe + survivor re-declarations +
  3 radius tokens + wordmark role.
- `web/src/theme/tokens.ts` — `Type.wordmark`, `Type.wordmarkLg` (sync).
- `web/src/components/layout/{Logo,AppShell,CommandPalette}.tsx`
- `web/src/components/auth/AuthShell.tsx`
- `web/src/components/pdp/PdpBuyDock.tsx`
- `web/src/components/media/UploadProgressRing.tsx`
- `web/src/app/auctions/create/page.tsx`
- `web/src/app/seller-hub/settings/page.tsx`
- `web/src/components/auctions/AuctionRows.tsx`
- `web/src/components/bag/BagSellerGroup.tsx`
- `web/src/components/create/CreateFlow.tsx`
- `web/src/components/profile/edit/MediaSection.tsx`
- `web/src/components/profile/ReviewList.tsx`
- `web/src/components/seller/{hub/SellerListingsPerformance,ListingManagementToolbar,table/RowCheckbox}.tsx`
