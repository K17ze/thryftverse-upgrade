# Wave 21 — B Report: Checkable Control Chrome

Scope: `Switch.tsx`, auctions rail marks, `FacetOptionRow`, `RefinementRail`, `filters/`, `inbox/` selection marks, and every hand-rolled `aria-checked` / `role="checkbox|radio|switch"` visual mark in `src/components/` (agents/ untouched).

## Landed — shared grammar

**New: `src/components/ui/CheckMark.tsx`** — one mark file, three marks, one 18px geometry:

- `CheckMark` — multi-select: `size-4.5 rounded-sm border` → `border-brand bg-brand` with `text-text-inverse` check (12px). `indeterminate` prop renders the mixed-selection dash (pairs with `aria-checked="mixed"` upstream).
- `RadioMark` — single-select: `size-4.5 rounded-full` ring, `border-brand` + `size-2 bg-brand` dot when on. Rendered always (unselected = empty ring) so the affordance is perceivable before selection.
- `SwitchMark` — toggle: `h-7 w-12` track + 20px knob. Track `border-border bg-surface-alt` off → `border-brand bg-brand` on; knob is `bg-surface-elevated shadow-subtle` in BOTH states (white knob light theme / lifted knob dark theme — reads as a handle, not a grey pebble).

All marks are `aria-hidden` visuals; the owning control keeps role + `aria-checked` + hit area. `className` passthrough covers `mt-*` alignment and `peer-focus-visible:*` ring classes.

## Landed — `Switch.tsx` polish

- Button **is** the 28px track now (`h-7 w-12 rounded-full`), so the global `:focus-visible` 2px outline traces the pill instead of an invisible 44px square.
- 44px hit area preserved via `after:absolute after:-inset-2` bleed (the Chip/RowCheckbox pad-out idiom).
- Off state: `border-border bg-surface-alt` track + `bg-surface-elevated` knob (was `bg-text-muted` pebble). On state: `border-brand bg-brand` + same elevated knob. Geometry shared verbatim with `SwitchMark`.

## Landed — checkbox migrations (CheckMark)

`search/FacetOptionRow.tsx` (was `h-4.5`), `filters/FilterPrimitives.tsx` CheckRow (`h-5`), `auctions/hub/AuctionsBoardRail.tsx` categories (`size-4`), `verification/Dac7Section.tsx`, `report/DsaReportSheet.tsx`, `auctions/BidComposer.tsx`, `catalogimport/ConsentStep.tsx` (`h-5.5 rounded-md`), `closet/ClosetFilterSheet.tsx`, `coown/create/controls.tsx` CheckRow, `seller/table/RowCheckbox.tsx` (dash → `indeterminate`), `auth/SignupView.tsx` (peer input kept; mark driven by state + `peer-focus-visible` outline preserved), `coown/asset/trading/TradeReviewCard.tsx` + `catalogimport/ReviewStep.tsx` (visible `accent-brand` natives → `peer sr-only` input + CheckMark; ReviewStep wrapped in a `<label>` so the mark stays clickable), `auctions/create/AuctionPricingFields.tsx` (buy-now + reserve), `profile/ShopRail.tsx`, `saved/BoardRow.tsx`, `inbox/AddMembersSheet.tsx`, `inbox/newMessage/NewMessageMembersStage.tsx` (entity-pick circles → box grammar).

## Landed — radio migrations (RadioMark)

`search/RefinementRail.tsx` nav scope tree (**had no visual mark** — font-weight only; now leading RadioMark), `auctions/hub/AuctionsBoardRail.tsx` price bands, `auctions/RetractBidSheet.tsx`, `checkout/SelectionList.tsx`, `settings/PostageView.tsx` CarrierRow, `checkout/DeliveryPicker.tsx`, `wallet/withdraw/WithdrawDestinationsSection.tsx`, `pools/create/PickTargetAssetStep.tsx`, `coown/create/ListingStep.tsx`, `livehost/create/CreateStreamSchedulePicker.tsx`, `report/ReportReasonList.tsx` (ink ring+dot → brand), `collections/CreateCollectionSheet.tsx`, `verification/DocumentStep.tsx`, `settings/PickerSheet.tsx`, `settings/SettingsSheets.tsx` LanguageSheet, `appeal/AppealView.tsx`, `orders/OrdersFilterSheet.tsx`, `inbox/PermissionsSection.tsx`, `seller/settings/LiveStandardsSection.tsx` (×2 groups), `sell/details/ConditionField.tsx`, `sell/PostageSection.tsx` (trailing `text-success-text` checks → RadioMark on all option cards), `coown/actions/CorporateActionVoteView.tsx` (leading check/`remove` icon pair → RadioMark; the `remove` minus-glyph on unselected rows read as "excluded").

## Landed — switch-mark migrations (SwitchMark)

`collections/EditCollectionSheet.tsx`, `seller/OfferToLikersSheet.tsx` (hand-rolled `h-6 w-11` tracks with `bg-text-muted`/`bg-surface` knobs → canonical grammar), `pdp/BuyPanel.tsx` price-alert (`role="switch"` previously rendered **no track at all** — icon + label + bare check; now trailing SwitchMark).

## Skipped (deliberate)

- **Whole-surface selection idioms** — the control surface IS the selected state, no checkable mark: segmented groups (`wallet/WalletSheets`, `auctions/create/AuctionScheduleFields`, `coown/create/controls.tsx` Segmented, `settings/AccessibilityView`, `moodboard/MoodboardCollaboratorsSheet`), Chips-as-radios/switches (`settings/SustainabilityView`, `sell/details/SustainabilityField`, Dac7 country chips), bordered selection cards (`profile/CreateBoardSheet`), theme swatch rings (moodboard ×2), `review/RatingInput` stars, `inbox/bubble/MessageActionsMenu` (`role="menuitemradio"` emoji — correct semantics already).
- **On-media selection badges** — scrim-aware circular badges over imagery (`inbox/SharedMediaGrid`, `collections/CollectionImportSheet`, `moodboard/MoodboardImportSheet`, `moodboard/EditableMoodboardGrid`, `auctions/create/AuctionItemPicker`, `livehost/create/CreateStreamCoverPicker`). Distinct over-media grammar (unchecked = scrim-backed circle); forcing row chrome onto media would lose the scrim contrast. Recommend a future `MediaSelectBadge` token if these need unifying.
- **Ordered pin badge** — `livehost/create/CreateStreamPinsPicker` renders the pin ORDER (1..N) inside its circle; the number is content, not check chrome.
- **Step indicator** — `catalogimport/CatalogImportFlow` numbered pipeline circles.
- **agents/** — untouched per brief; they consume the shared `Switch`, so the new track/knob grammar lands there automatically (`AgentMemoryView`, `AgentsHub` skeletons already anticipate `h-7 w-12`).
- `FacetOptionRow` colour swatch (`h-3.5`) — a swatch, not a control mark.

## Flags / audit

- **`auctions/BidComposer.tsx:157`** — `role="switch"` on a checkbox-styled toggle ("Set maximum bid"). Visual migrated to CheckMark; the role/visual mismatch remains — recommend `role="checkbox"` or SwitchMark + real switch layout.
- **`auctions/create/AuctionPricingFields.tsx`** — `aria-pressed` toggle buttons wearing checkbox chrome (buy-now / reserve). Visual migrated; semantics flag only.
- **No bare-div `aria-checked` widgets found** outside agents/ — every checkable control is a `<button>`/`<input>` with an explicit role.
- **Integration request**: `src/app/settings/messaging/MessagingSettingsView.tsx` (outside my `src/components/` boundary) — its radio rows already use ring+dot at `size-5`/`size-2.5`; a 3-line swap to `<RadioMark>` would complete geometry unification.

## Verify

- `npx tsc --noEmit` — clean.
- `npx eslint` on all touched dirs/files — clean (3 unused-`Icon` warnings found and fixed).
