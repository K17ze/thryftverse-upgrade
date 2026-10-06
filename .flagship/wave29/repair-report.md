# W29 repair — implementer report

Scope: web/. Files touched: scripts/css-coverage.mjs, src/components/pulse/PulseFeed.tsx,
src/app/auctions/my-bids/page.tsx, src/components/agents/AgentsHub.tsx,
src/components/ui/IconButton.tsx, DESIGN-SYSTEM.md.

## 1. css-coverage gate — variant blind spot (R1 LIMIT)
- `splitClassToken()` splits `variant:…:base` on ':' outside brackets (stacked +
  arbitrary `[&_…]:`/`[@media(…)]:`/`group-[…]:`/`min-[400px]:` all handled);
  leading empty segment (`::`) rejects the token.
- `TOKEN` applied to the BASE as before — prose still rejected — extended only
  for real utility chars: leading `-` (`-mx-2`) and `.` in rungs (`mt-1.5`,
  `max-w-107.5`), both previously skipped silently.
- Checked name is the FULL escaped token (`xl:border-b-0` → `.xl\:border-b-0`)
  — variant-only usages no longer false-report against a missing bare rule.
- `cssEscape` now escapes the whole non-ident set and hex-escapes a leading
  digit per CSSOM (`2xl:grid-cols-3` emits `.\32 xl\:grid-cols-3`) — verified
  against built CSS.
- `CLASS_VARIABLE` tightened from noun-PREFIX to the evidenced carrier-SUFFIX
  (`*Class/*Classes/*Cls/*Cn/*Grammar/*Style(s)/*Action(s)/*Row(s)/*Tile(s)/
  *Chip(s)`, `class*`, UPPER_SNAKE). The old prefix list swept `const base =
  'Pre-bid could not be placed'`-style prose into class positions (the 9 word
  tokens in the old missing list) while missing real holders like `inputClass`,
  `labelClass`, `cellClass`, `shownCls` — now collected.
- Result on fresh build: 1400 tokens checked (508 variant-prefixed), 1395 rules
  found, 5 component-local, **0 missing**; `--strict` exits 0. Previously 757
  tokens / 11 missing. No real dead variant-utilities found — the three dead
  tokens (items 2/3) were the only true misses and are fixed.

## 2. PulseFeed.tsx:280 — dead `bg-canvas`
→ `bg-background`. The rail "sits on the page canvas" per the component
docstring and PulseContextPanel uses canvas-rated text tones — the page-canvas
token, not a scrim tone.

## 3. my-bids/page.tsx:287 — dead border rungs
`border-border-default` → `border-border`; `hover:border-border-strong` →
`hover:border-text-muted`. Matches the house outline-button grammar
(Button `outline` variant, AuctionWatchButton:60 `border-border` +
`hover:border-text-muted`).

## 4. AgentsHub.tsx — doubled hairline at xl
Container bottom border now drops at xl (`xl:border-b-0` on both grid
containers, L175/L214) so the last row's per-cell `xl:border-b` is the single
hairline — the MemberResults grammar (cells carry hairlines, container
doesn't). Chosen over `xl:last:border-b-0` because it is correct for both odd
and even cell counts; empty-state cells get `xl:border-b` to keep the section
edge. Comment updated.

## 5. DESIGN-SYSTEM.md drift
- L156 IconButton API rewritten: `href` (link mode), mutually exclusive
  `onMedia`/`onMediaFilled`/`contained` documented, `size` = glyph px.
- L184 `feed/SegmentedControl` → `ui/` (already documented under Primitives).
- Type scale: added `text-body-strong`(15/600/0) matching globals.css
  `--text-body-strong` (15px/21px/600/0).

## 6. IconButton.tsx — `disabled` silently dropped on anchor branch
`href`+`disabled` now renders an inert `<a>` — no href (nothing navigates),
`role="link"`, `aria-disabled="true"`, `tabIndex={-1}`,
`pointer-events-none opacity-40`. Enforced attrs sit after the spread so a
caller can't re-arm focus/navigation. No existing convention (Button has no
href; Chip shares the same latent gap — out of scope).

## Verify
- `npx tsc --noEmit` — clean (exit 0)
- `npx eslint` on all touched files — clean
- `node scripts/anti-patterns.mjs` — 12/12 enforced, 0 violations (2 pre-existing
  report-only WARNs, both in foreign files)
- `npm run build` — clean (rebuilt so new classes resolve)
- `node scripts/css-coverage.mjs` — 1400 tokens, **0 missing**; `--strict` exit 0

## R4 — SSR/hydration: tick-derived text (route smoke #418)

**Defect:** `useNowTick` (`auction-queries.ts`) seeds `useState(Date.now())` — SSR and hydration land ≥1s apart, so every leaf rendering now-derived text was a latent hydration mismatch. Observed as React #418 on `/auctions/a1` (`Ends in 4:29:59` vs `4:29:58`).

**Fix (house `ClientTime` contract):** `suppressHydrationWarning` on each text leaf — SSR value is a best-effort fallback, hydration patches the text node without remounting the subtree. No mounted-gate (would cause layout shift); no frozen `now` (fixtures are authored to tick).

**Leaves patched (2 passes):**
- auctions: `AuctionCountdown.tsx` (clock ×3 spans + chip label), `AuctionBidDock`, `AuctionAttentionStrip`, `SellerAuctionRow` ×2, `AuctionEndedState`, `MyBidRow`
- livehost: `HostLiveRoom`, `HostBroadcastRoom` (elapsed MediaBadges)
- pdp: `PdpGallery` (Ends-in span + auction Link aria-label), `PdpMarket` (priceAsOf, comp `· date`, row `dd`+Link), `BuyPanel` (listed timeAgo), `PdpActions` (Sold badge)
- pulse: `PulseCard` ×2, `PulseContextPanel` ×2
- other: `ReplayClient` metaLine, `LookClient` creator meta, `EmptyState` subtitle `<p>` (covers `ReplayEmptyStates` "Goes live" + `CuratedCollection` "Curated …"), `poster/ArchiveCards` (Link aria-label, `hoursLeft` span, `relativeDate` span, delete-btn aria-label), `seller-hub/fulfilment/label` "Ship by", `SellerProgrammeCriteria` "Measured", `verification/StatusView` ×2
- TZ/clock pins (not suppression): `PdpMarket.soldDate` → `timeZone:'UTC'`; `PdpShippingInfo` staleness check local-midnight → `Date.UTC` (matches UTC-pinned `formatEtaDay`; was a structural line-present/absent flip risk)
- `useNowTick` doc comment corrected (claimed fixture-NOW agreement; impl is `Date.now()`)

**Contract repairs (not product bugs):**
- `ui-contract.mjs` `header-search-placeholder`: stale wave-17 expectation `'Search for anything'` → authored i18n copy `'Search items, brands, members'`
- `ui-contract.mjs` `rail-arrows-touch-hidden`: leaf `display` check can't see ancestor `hidden` — walks ancestor chain now (product behavior was already correct under `hover:none`)

**Foreign fix (parallel session's in-flight file, blocking gate):** `checkoutViewModel.sellerCombinedOptIn` — `instanceof Map` doesn't narrow `ReadonlyMap|Record` → `typeof .get === 'function'`.

**Evidence:** route smoke 89/89 · 0 errors (was 1 #418); ui-contract 22/22; journey all pass; tsc 0; eslint 0 errors (4 script warnings, foreign); anti-patterns 12/12; css-coverage strict 0 missing; build 117 routes clean.
