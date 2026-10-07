# Wave 35-F — Filled-chip vocabulary → thin-outline grammar (primitive fix + remaining consumers)

**Status:** done · **Finding:** audit P0-3 (filled grey `rounded-full` chip rows as the
universal filter vocabulary) · **Scope:** `ui/Chip` primitive + every remaining
consumer/bespoke filled-chip site outside the already-migrated dirs.

## Decision: restyle at the primitive (option a)

The audit's fix direction says "Apply at the `Chip` primitive or introduce the
text-row variant beside it." The evidence (P0-3): Depop/Vinted listing filters are
**outlined pills** (stroke, no fill); no reference ships a solid-grey resting pill;
fill is reserved for the *applied* token — and even applied tokens in the migrated
grammar are hairline-only (`ActiveFilterChips` renders `OutlineChip` unselected).
Wave-35's `search/OutlineChip` already proved the grammar and migrated 8 surfaces.
Making the root primitive match it converts all 46 `Chip` consumers in one stroke.

**Selected grammar — matched `outlineChipClass` exactly:** `border-text-primary
text-text-primary` (stronger stroke, *no* inverted fill). The audit allows an
inverted-dark active per Depop's black-active-chip convention, but the instruction
to match the already-migrated primitive wins — the two chips now emit the
identical class string so `Chip`/`OutlineChip` are interchangeable.

### `web/src/components/ui/Chip.tsx` (rewritten grammar, ~L59-66)
- rest: `bg-surface-alt … hover:bg-surface-raised` → `border border-border …
  hover:border-text-muted` (1px hairline, transparent fill)
- selected: `bg-brand text-text-inverse` → `border-text-primary text-text-primary`
- token-mode remove button: dropped the `selected`-conditional
  `text-text-inverse/*` branch → unconditional `text-text-muted
  hover:text-text-primary` (exactly OutlineChip's)
- icon: dropped `filled={selected}` → always outline glyph (OutlineChip parity)
- Unchanged: h-9 silhouette, `::after` 44px hit-area pad-out, aria-pressed /
  chips-combobox / link modes, disabled grammar. Docblock updated + notes the two
  files must stay in sync (`ui/` can't import `search/` without a layering
  inversion; `search/` was out of scope to repoint).

## Migrated consumers

`Chip` call sites needing **no** edit (inherit the restyle): all 46 importers —
`closet/` (ClosetBrandRail, ClosetFilterSheet), `filters/` (FilterSheet,
FilterPrimitives), `inbox/` (ConversationListTabs, ChatPanel), `convsearch/`
(ChatTurns starters + refinements), `bundle/` (BundleUpsellRow — inside D-owned
bundle/ but the fix is via the primitive, not the file), `sell/` (DetailsSection,
SizeField, SustainabilityField, CategoryFields, SmartSellAdvancedSection),
`seller/` (4 sheets), `wallet/` (3), `visualsearch/` (2), `settings/` (2),
`orders/` (ReturnRequestSheet, ReturnCaseSellerActions), `coown/` (5),
`agents/` (4), `live/hub`, `pools`, `outfits`, `review`, `verification`,
`media/photoEdit`, `support/CsatPrompt`, `app/auctions/my-bids`,
`app/seller-hub/analytics`, `layout/SearchSuggestions`, dev catalogue. Verified
no consumer passes a fill `className` override.

Explicit edits (bespoke sites the primitive can't cover):

| File | Change |
|---|---|
| `profile/BoardSortControl.tsx` | sort trigger `rounded-md bg-surface-alt` → `outlineChipClass(false)` (Vinted "Sort by ⌄" parity — matches `search/SortDropdown`'s migrated trigger) |
| `closet/ClosetSortControl.tsx` | same — both sort controls now share the exported chip class, same grammar as the rails they sit beside |
| `convsearch/ChatTurns.tsx:126` | `ConstraintChipButton` dropped `bg-surface-alt` → hairline applied token (ActiveFilterChips parity) |
| `layout/SearchSuggestions.tsx:246` | keyboard-active brand chip: `bg-surface-raised ring-1 ring-inset ring-text-muted` → `ring-1 ring-inset ring-text-primary` — stroke emphasis, no fill, no border-color utility conflict |
| `coown/asset/trading/TradeFormComposer.tsx:149` | % quick-amount chips: dropped `bg-surface-alt`, hover → `border-text-muted` |
| `wallet/exchange/ExchangeFormSection.tsx:164` | same % chips |
| `wallet/ConvertFormSection.tsx:114` | same % chips (also dropped `hover:bg-surface-raised`) |
| `checkout/PartialDataBanner.tsx:33` | banner action: dropped `bg-surface-alt`, hover → `border-text-muted` |

Already-migrated sites confirmed, untouched: `explore/FeedCategoryPills`
(OutlineChip + roving tabindex), `search/SearchLanding` recents (OutlineChip +
clock glyph), `search/TrendingShortcuts`, `search/ActiveFilterChips`,
`search/RefinedResults`, `closet/ClosetFilterControls` RemovableChip,
`coown/positions/PositionSortControls` (text-toggle grammar).

## Deliberately NOT touched (non-chip `rounded-full` fills — legit)

Progress bars/meters (`charts/*`, `ui/RangeSlider`, `pools/PoolMeter`,
`coown/*Meter`, `profile/ReviewList`, `app/seller-hub/bulk`, `CheckoutProgress`),
status/count badges (`app/saved` "N new", `NotificationRow`, `ConversationRow`
unread dot), `ui/SegmentedControl` track (distinct control grammar — the audit
cites seller-hub's segmented control as the house baseline), `Switch`/CheckMark
thumbs, avatar/edit-affordance circles, inbox composer send/record buttons
(primary action), `MessageReactionChips` (`bg-brand-subtle` reacted-state —
iMessage convention), `sell/TagField` input tokens (chips-combobox *inside* an
input box — fill distinguishes token from typed text; justified per eBay
guidance), stepper/icon buttons (`TradeFormComposer` ±, `ConvertFormSection`
swap), `seller/hub/SellerListingsPerformance` mobile sort toggles (merchant
surface; quiet `rounded-sm` text-meta toggles, not the flagged pill grammar —
flagged here for a future primitives pass if wanted).

Inputs left for the F10/unowned chrome pass (not chip vocabulary):
`closet/ClosetFilterControls.tsx:142` and `layout/header/HeaderSearchForm.tsx:207`
filled search fields.

## Verification

- `npx tsc --noEmit` — **clean** (exit 0)
- `npx eslint` on all 9 touched files — **clean** (exit 0)
- `node scripts/anti-patterns.mjs` — **13/13 enforced detectors clean, 0
  violations** (3 report-only warnings: 43 pre-existing on-media advisories)
- Grep sweep —
  `grep -rEn "rounded-full[^\"']*bg-(surface|brand)|bg-(surface|brand)[^\"']*rounded-full" web/src`
  minus excluded dirs → 46 lines, **0 remaining filled-CHIP sites** (every hit is
  a progress bar, badge, avatar, switch thumb, send button, or input field —
  classified above)

## Concerns / hand-off notes

- `ui/Chip.tsx` and `search/OutlineChip.tsx` now carry identical class strings by
  duplication (search/ was out of scope this wave). A follow-up could have
  `OutlineChip` re-export from the ui primitive, or fold OutlineChip into
  `ui/Chip` outright — the two components are now functionally identical.
- `SegmentedControl` (`bg-surface-alt` track) is a different grammar and was left;
  if the shared-primitives wave wants strict stroke-everywhere it's the next
  candidate, but the audit praises the pattern on seller-hub.
- Seller-hub `SellerListingsPerformance:186` active sort toggle uses a subtle
  `bg-surface-alt` emphasis — below the flagged severity (rounded-sm meta toggles,
  merchant utility surface), left intact; noted for completeness.
