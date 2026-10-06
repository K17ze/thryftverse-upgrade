# W29-R3 — Scoped review: T4 (honesty) + T5 (primitives)

Reviewer verdicts per item, verified at file:line. `npx tsc --noEmit` = 0 errors
project-wide; `node scripts/anti-patterns.mjs` = 12/12 enforced clean (1 report-only
aria-label-text-mismatch is pre-existing in `inbox/GroupInfoHero.tsx:117`, foreign);
eslint clean on all 15 spot-checked touched files.

## T4 — CONFIRMED-CORRECT (10/10 verified)

1. **Autocomplete leak** — `components/layout/useSuggestionOptions.ts:180-187`:
   live mode on `autocompleteQuery.isError` emits zero suggestion rows; the
   TRENDING_SEARCHES/POPULAR_BRANDS backfill is gone from the live branch, not
   relocated. Fixture-only constants remain only inside `buildSuggestionOptions`
   (fixture path). Live trending/brand rows are wire-backed
   (`lib/hooks/search-queries.ts:72-92`, `enabled: LIVE`) — no hidden fixture
   channel. CONFIRMED.
2. **EducationBand price** — `components/coown/EducationBand.tsx:14-34`: real
   derivation — shared `useCoOwnAssets()` cache (same `['coown','assets']` key as
   parent `CoOwnHubView.tsx:49`, no extra fetch), min over `coOwnMarkGbp`
   (contracts/coown.ts:145, the documented surface mark) skipping
   `tradingPaused`/`exitUnderway`; figure dropped when null. CONFIRMED.
3. **Fixture presence** — `lib/data/fixtures.ts:867`: `isOnline` removed from c1
   (zero remaining `isOnline` in fixtures); the two `lastSeen` strings that
   regex-map to "Active now" rewritten to '12 minutes ago'/:69 and
   '26 minutes ago'/:158. chatSubtitle "Active now" paths now unreachable from
   fixture data. CONFIRMED.
4. **Order ref** — `app/review/[orderId]/page.tsx:291`: renders `Order ${order.id}`
   in full; Order contract (domain.ts:575-584) has no order-number field — the
   full id is the honest ref. CONFIRMED.
5. **emailVerified** — `app/profile/edit/page.tsx:363`: fixture passes
   `undefined` → tri-state renders 'Not available' (:613-617), no false
   "Verified". CONFIRMED.
6. **Fixture "Running" copy** — `components/agents/detail/BotStateRail.tsx:117`:
   "session-simulated; runs log to this device's demo ledger" — disclosed, and
   correctly scoped: `FixtureInstallState` renders only when `bot.status ===
   undefined` (BotDetail.tsx:162-166); live wire rows keep `WireState`.
   CONFIRMED.
7. **Checkout guest gate** — `components/checkout/useCheckoutWorkflow.ts:53-57`:
   effect mirrors the established `router.replace('/auth')` pattern
   (profile/edit:166-167), additionally guarded on `sessionLoading` and routing
   through the existing `withReturnTo` `?next=` helper consumed by
   AuthLanding/LoginView — sign-in resumes the basket URL. CONFIRMED.
8. **WRAP citation** — `app/sustainability/page.tsx:62-63`: figure now inline-
   attributed ("WRAP estimates that …"). CONFIRMED.
9. **SLA label** — `app/buyer-protection/page.tsx:95-96`: copy bound to
   `SELLER_RESPONSE_WINDOW_LABEL` (lib/commerce/marketplaceWindows.ts:137 =
   "72 hours", backend-enforced window). CONFIRMED.
10. **PdpPriceBlock fallback** — `components/pdp/PdpPriceBlock.tsx:111`:
    `label ?? 'Verified'` — the strong claim now requires the wire label.
    CONFIRMED.

## T5 — CONFIRMED-CORRECT with 1 minor doc defect

1. **SegmentedControl promoted** — `ui/SegmentedControl.tsx` exists,
   implementation intact (aria-pressed option switch, count meta). `feed/`
   original deleted; zero `feed/SegmentedControl` imports anywhere in web/src;
   all 11 listed importers repathed to `@/components/ui/SegmentedControl`; no
   feed barrel exists. CONFIRMED.
2. **Chip extension** — `ui/Chip.tsx`: `onRemove` renders the chips-combobox
   pattern (span shell — avoids nested-button invalidity; label in a
   `useId()`-id'd `max-w-72 truncate` node read via `aria-describedby`; remove
   button has its own `aria-label` + `stopPropagation`); `href` renders
   `next/link` with identical `chipClass`. The mid-flight concurrent edit merged
   correctly — the `AnchorHTMLAttributes` intersection cast (:64-65) typechecks,
   both features coexist, `useId` called unconditionally. No consumer passes a
   ref, so the widened ref union is safe; all ~60 Chip importers typecheck.
   Clone migrations verified: `ClosetFilterControls.tsx:57-68` (RemovableChip
   delegates), `ActiveFilterChips.tsx:97-115` (swatch aria-hidden, sr-only
   context inside described node, `pendingFocus` + `querySelectorAll('button')`
   handoff still lands on the nested remove buttons; "Clear all" outside
   `listRef` correctly excluded), `RefinedResults.tsx:461-466` (`Chip href`).
   CONFIRMED.
3. **TradeFormComposer radius** — exactly 2 non-avatar rungs remain
   (`rounded-lg` shell/inputs, `rounded-md` thumbs/steppers/presets); the bare
   `rounded` + `sm` rungs are gone. CONFIRMED.
4. **DESIGN-SYSTEM.md** — `ui/SegmentedControl` + new Chip props added to
   §Primitives (:160-163). **DEFECT (minor): stale `feed/SegmentedControl`
   reference left in "Shared components" at DESIGN-SYSTEM.md:180** — points at
   the deleted path; should read `ui/SegmentedControl` or drop the second
   mention. Doc-only, no runtime impact.

## Collateral damage — none found

T4/T5-owned files: no unrelated hunks observed in spot-checks; fixture edits
are comment-annotated; Chip's concurrent-edit merge landed clean (tsc 0 errors).
Foreign agents mid-edit elsewhere produced no errors in T4/T5-owned files.

## Defects needing repair

- LOW — `web/DESIGN-SYSTEM.md:180`: stale `feed/SegmentedControl` path in the
  Shared-components listing (T5 cleanup miss).
