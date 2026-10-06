# Wave 21 — Agent C report: interaction-state + divider grammar

Scope: `hover:bg-*` fill choices and `border`/`divide` classes tree-wide in `web/src/`
(excluding `components/agents/`, `components/ui/Icon.tsx`, `components/ui/Button.tsx`,
`components/ui/Chip.tsx`). Focus styles untouched throughout.

## The rule (landed in `src/app/globals.css`, top-of-file comment block)

| Fill / stroke | Role |
|---|---|
| `hover:bg-row` | List rows / nav items on the page canvas (`bg-background`, `bg-header`) |
| `hover:bg-surface-alt` | Interactive surfaces — ghost buttons, icon buttons, option chips, cards — **and** rows inside `bg-surface`+ containers (sheets/menus/panels), where `bg-row` is invisible |
| `hover:bg-surface-raised` | Chips / secondary fills already painted `bg-surface-alt` — hover lifts one step |
| `hover:bg-brand-subtle` | Accent-adjacent actions only — entries into brand-primary flows (compose, search/camera shortcuts) and controls already painted `text-brand` / `bg-brand-subtle` |
| `hover:bg-brand-pressed` | Primary `bg-brand` fills pressing darker |
| `hover:bg-danger-subtle` | Destructive ghost actions (`text-danger-text`) |
| `hover:bg-row-pressed` | **Press state only** — `active:bg-row-pressed`, never under `:hover` |
| `hover:bg-scrim-text-primary/10` | On-media chrome (scrim surfaces — theme-constant) |
| `border-border-subtle` | Separators — `divide-*`, `border-b`, `border-t` between rows/sections |
| `border-border` | Containment — 1px outlines with a job: fields, dropdowns/menus, cards whose boundary does the grouping, selectable outlines |
| `border-2` / `border-b-2` | Selection or focus only |

Key token fact that drove several fixes: **`--row` == `--surface` in both themes**
(`#141414` dark / `#F5F5F5` light). So `hover:bg-row` only reads on the base canvas;
inside `Sheet` (`bg-surface`) and surface menus it is literally invisible — those
rows take `hover:bg-surface-alt`. Raw `hover:bg-black/*` / `hover:bg-white/*` is
banned (breaks light theme); scrim fills use `scrim-text-primary/*` tints.

## Sites normalized — 63 hover + 73 border = 136 total

### Hover fills (63)

- **`hover:bg-row-pressed` misused on `:hover` → split by canvas** (17):
  - On page canvas → `hover:bg-row active:bg-row-pressed` (the pressed tint survives
    as the press state): `search/CategoryIndex` ×4, `notifications/NotificationRow`,
    `orders/OrderRow`, `inbox/ConversationRow`, `inbox/InfoSection` ×2.
  - Inside `bg-surface` sheets/menus → `hover:bg-surface-alt`: `inbox/AddMembersSheet`,
    `inbox/ForwardSheet`, `inbox/bubble/MessageActionsMenu`, `inbox/ConversationRowMenu`,
    `inbox/MemberRow`, `inbox/newMessage/{ContactsStage,MembersStage,Primitives}`.
- **Rows on canvas using `hover:bg-surface-alt` → `hover:bg-row`** (5):
  `live/hub/LiveDock`, `live/hub/YourShowRow`, `appeal/AppealView`,
  `checkout/SelectionList` ×2 (also killed ad-hoc `/30` and `/60` opacities).
- **Invisible `hover:bg-row` inside `bg-surface` sheets → `hover:bg-surface-alt`** (5):
  `saved/SaveToBoardSheet`, `saved/BoardRow` (shared row — must read in both its sheet
  and collections-page homes), `livehost/HostPinnedRail`, `coown/asset/AssetActionsMenu`,
  `profile/ShopRail`.
- **`hover:bg-surface-raised` on a transparent row → `hover:bg-row`** (1): `pdp/PdpCoOwn`.
- **`hover:bg-brand-subtle` on generic ghosts → `hover:bg-surface-alt`** (30):
  `app/auctions`, `app/collections`, `app/notifications`; `ui/IconButton` ghost variant
  (tree-wide fix — every non-contained icon button); `catalogimport/DraftsView`,
  `report/DsaReportSheet`, `report/ReportDetailsSection`, `seller/bulk/BulkDraftGrid`,
  `seller/detail/ListingManageActionMenu` ×2, `seller/promotions/PromotionListRow` ×2,
  `seller/table/BulkActionBar` ×3, `seller/table/ListingManagementRow` ×7,
  `settings/privacy/MemberManager`, `livehost/HostGate`, `livehost/HostBroadcastRoom` ×3,
  `HostLiveRoom`, `HostScheduledRoom`, `room/HostBroadcastBackstage`,
  `livehost/lots/AddLotSheet`, `livehost/lots/LotQueueList`,
  `verification/response/DemandEvidenceForm`.
- **One-offs killed** (4):
  - `livehost/lots/LotQueueList:66` — `text-brand-foreground` + `hover:bg-brand-hover`
    were **dead classes** (no such tokens — the button had no hover state at all).
    Now `text-text-inverse` + `hover:bg-brand-pressed`, the canonical brand grammar.
  - `wallet/LedgerList` — bespoke `hover:bg-surface-raised/70 active:bg-surface-raised
    focus:bg-surface-raised/50` → `hover:bg-row active:bg-row-pressed` (focus fill left
    — frozen focus style).
- **Scrim literals → token** (3): `live/LiveReactions` `white/10`,
  `live/ReplaysGrid` `black/80`, `profile/hero/ProfileCoverBand` `black/25`
  → all `hover:bg-scrim-text-primary/10` (one documented scrim-hover tint).

### Deliberately kept (verified, not churn)

- **`hover:bg-brand-subtle` ×4** — the only correct sites: `auctions/AuctionRows` and
  `catalogimport/ReviewStep` (`text-brand` actions), `app/explore` and
  `search/client/SearchHeaderBar` camera → visual-search shortcuts.
- `hover:bg-danger-subtle` ×12, `hover:bg-brand-pressed` ×9 — already the grammar.
- `hover:bg-surface-raised` ×26 — all `bg-surface-alt` → raised lifts (chip grammar).
- `inbox/bubble/PollBlock` `hover:bg-text-inverse/10` + `hover:bg-border-subtle/60` —
  token-legal, coherent in-bubble grammar (inverse-tint on the brand bubble).
- `feed/FeedItemMenu`, `closet/ClosetSortControl`, `profile/BoardSortControl`
  `hover:bg-surface-alt` on `bg-surface-elevated` menus — correct per the raised-surface
  rule, and paired with frozen `focus-visible:bg-surface-alt`.
- `layout/AccountMenu`, `SearchSuggestions`, `DepartmentNav` `hover:bg-row` on elevated
  menus — kept because each is paired `hover:bg-row focus:bg-row` and focus styles are
  frozen; documented as the focus-paired exception.

### Borders / dividers (73)

- **Separators**: all 180 `divide-*` sites already carried `divide-border-subtle` — zero
  work. Of ~480 `border-b`/`border-t` lines, 443 already subtle. Fixed:
  - `coown/CoOwnOrdersView:226` — bare `border-t` (rendered `--border`, containment tone)
    → `border-t border-border-subtle`.
  - `live/LiveChatRail:84,110` — scrim literals `border-white/10`, `border-white/15` →
    `border-scrim-text-primary/*` (same values, token-legal).
  - `media/photoEdit/CropOverlay:171` — `border-2 border-white/80` →
    `border-2 border-scrim-text-primary/80` (selection stroke on media).
- **Containment `border border-border-subtle` → `border-border`**: 69 sites across 58
  files — fields, dropdowns/menus, option chips, list boxes, status strips, cards whose
  border does the grouping. This matches the established peer grammar
  (`border-border bg-surface-alt` on inputs/options).
- **Dead classes removed** (2): `coown/asset/trading/TradeFormComposer:152` and
  `wallet/exchange/ExchangeFormSection:162` had `hover:border-border` on a now-`border`
  base — dropped (hover affordance lives on `hover:text-*`).
- **`border-2` audit** — all legit: selection (`SharedMediaGrid`,
  `VisualSearchRegionPicker`, `CropOverlay`), avatar/badge halo cut-outs
  (`SellerAuctionRow`, `EditGroupSheet`, `GroupInfoHero`), `Spinner` ring. Field
  underlines keep `border-border` (`livehost/HostLiveChat:198`) — containment, correct.
  Tab underlines `border-b-2 border-text-primary` (`auth/AuthLanding`) — selection, correct.
  `border-l-3` accent + `border-l-2` quote bars — semantic edge grammar, kept.

## Anti-AI flags — decoration borders (no boundary job)

- `components/create/MediaField.tsx:170` — `border border-border-subtle` on a media
  `<figure>` whose `AppImage` already renders the `.appimg` inset media-outline;
  the outer border duplicates the media edge.
- `components/inbox/composer/StagedAttachmentPreview.tsx:45` — same pattern on a
  14px media thumb (appimg outline + redundant `border`).
- `components/inbox/GroupInfoHero.tsx:58` — `border-2.5 border-background` avatar halo
  uses an off-grammar 2.5px width (functional halo, but width isn't in the stroke
  grammar: 1 / 2 / halo-by-surface).

(Left untouched per instructions — flagged for design decision: remove the outer
border and let the media outline do the work, or accept the double edge.)

## Integration requests / notes

- `focus:bg-row-pressed` / `focus-visible:bg-row-pressed` inside menus
  (`MessageActionsMenu`, `ConversationRowMenu`, `ConversationRow`) and
  `focus:bg-surface-raised/50` (`LedgerList`), `focus:border-white/45` (`LiveChatRail`),
  `focus-visible:border-white` (`CropOverlay`) — **frozen focus styles**, untouched;
  they keep the deeper tint deliberately. If a future pass wants hover==focus fills,
  it must own the focus side.
- `--row` == `--surface` is load-bearing for the rule above; if tokens ever diverge,
  re-audit the sheet-row fills.
- `IconButton` ghost variant changed `hover:bg-brand-subtle` → `hover:bg-surface-alt`
  — propagates to every non-contained icon button tree-wide (intended normalization).

## Files changed

`src/app/globals.css` (rule block); 40 component/page files — hover fixes above;
58 files — containment `border-subtle` → `border` normalization (full list via
`git diff --name-only` on the `border border-border-subtle` → `border border-border`
sweep: moodboards, orders/receipt, AuctionAttentionStrip, AuctionEndedState, BidPanel,
SellerNote, BagPromoCodeInput, PriceChart, CheckoutAside, CheckoutProgress,
AITrustSignal, ChatTurns, MarketHeader, PricePanel, TradePanel, TradeFormComposer,
TradeMarketNotices ×3, BuyoutOfferCard, CoOwnOnboardingGate, PreflightStep,
HubMarketControls ×2, ReportIssueView ×2, FilterPrimitives, StateGate, HomeFeed,
ComposerBanners ×2, QuickReplyMenu, ListingShareCard, OfferCard, AddLotSheet,
CurrentLotCard, LotQueueList, NotificationRow, CuratedCollectionsRail ×2, PdpActions,
PoolDetailView, MediaSection (profile/edit), OwnerAwayBanner, ProfileCompletionNudge,
ProfileInfoBanners, ActiveFilterChips, SearchAutocompleteDropdown, FacetOptionRow,
SearchLanding ×2, SortDropdown, SellSuccess, TagField, TwoFactorSection, Dac7Section,
DemandContextCard, DemandEvidenceForm, DemandResponseReceipt, VisualSearchFilterPanel,
ConvertFormSection ×2, ExchangeFormSection ×2, HistoryMetricsStrip, SendComposer,
PayoutsView, WithdrawDestinationsSection ×2).

## Verification

- `npx tsc --noEmit` — **clean** (transient errors from the concurrent CheckMark/RadioMark
  migration resolved by re-run once the other agent landed).
- `npx eslint src/` — **clean** (0 errors, 0 warnings; earlier warnings were other
  agents' in-flight imports).
- Server at :3010 untouched (prod build, per brief).
