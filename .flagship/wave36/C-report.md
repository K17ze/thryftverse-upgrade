# Wave 36 — Agent C report: account / finance / utility surfaces

Scope owned: `web/src/components/settings/**`, `profile/**`, `auth/**`,
`closet/**`, `wallet/**`, `agents/**`.

## The change — quiet text for state, hairlines for grouping, strokes for actions

The audit found the lane split cleanly in two. `/settings`, the wallet
hero + funds-allocation + activity hub, and auth were already on the Wave
35 grammar (flat rows, `divide-y` hairlines, `bg-input` + 1px fields,
`rounded-md` bare inputs, inline `role="alert"` errors, `ui/Chip` rails).
What remained was a consistent set of tells in the account/finance
sub-flows — the same five shapes repeated:

- **Status pills on rows that already carry the state** — pending
  `Badge`s on every ledger/history row, payout-status pills on
  destination and request rows, "Default"/"holdings" count chips, the
  "Current" session tag. The row + semantic ink is the containment.
- **Filled chips doing selection** — currency-pocket and beneficiary
  chips (`bg-text-primary text-surface`), preset-amount radios
  (`bg-brand`/`bg-surface-alt`), sort triggers on the deprecated
  `search/OutlineChip` path.
- **Rounded grey cards inside flat flows** — `rounded-lg bg-surface-alt`
  info/quote/error panels in convert/exchange/send, destination error
  and gate cards, dashed "add bank account" boxes, the away/completion
  banners on profile, the honesty notices in settings + agents.
- **`variant="secondary"` grey fills** — every receded action across the
  six directories (follow/share/cancel/add/export/retry/done).
- **Radius drift** — `rounded-lg` bare text fields in agents/settings/
  wallet sheets vs the `rounded-md` field family; `rounded-lg` catalogue
  media vs the `xl` media grammar; a `rounded-full` closet search field;
  bare `rounded` (off-vocabulary) on quick-pick buttons.

## What changed (file)

### Statuses → quiet text (no pill)
- `wallet/LedgerList.tsx` — pending `Badge` → pulse-dot + `text-warning-text`
  meta in the compact row, plain `text-warning-text` in the lg Status column.
- `wallet/TransactionList.tsx` — pending `Badge` → clock glyph + caption text.
- `wallet/TransactionDetailDrawer.tsx` — Pending/Posted `Badge` → icon +
  semibold caption in semantic ink.
- `wallet/withdraw/PayoutsView.tsx` — destination status, "Default", and
  request-status badges → quiet text via `STATUS_TEXT_CLASS`.
- `wallet/withdraw/WithdrawDestinationsSection.tsx` — non-selectable
  destination status badge → quiet text (selectable rows keep `RadioMark`).
- `wallet/withdraw/WithdrawRecentRequests.tsx` — request badge → quiet text.
- `wallet/withdraw/withdrawViewModel.ts` — added `STATUS_TEXT_CLASS`
  (badge-variant → semantic text tone) so the ink mapping has one source.
- `wallet/AddMoneySheet.tsx` — "Instant & free" method badge → meta text.
- `wallet/WalletCoOwnPortfolio.tsx` — "N holdings"/"2 syndicates" badges →
  meta text beside the section title.
- `wallet/ConvertFormSection.tsx` — quote countdown `Badge` → `tnum` meta.
- `settings/security/SessionsSection.tsx` — "Current" `bg-success-subtle`
  tag → plain `text-success-text` (same row position, same meaning).

### Cards/panels → hairline bands
- `profile/OwnerAwayBanner.tsx`, `ProfileInfoBanners.tsx`,
  `ProfileCompletionNudge.tsx`, `profile/edit/MediaSection.tsx` — the
  `rounded-lg border bg-surface-alt` banners → `border-y
  border-border-subtle` bands, same content.
- `settings/RecommendationsView.tsx`, `settings/SustainabilityView.tsx` —
  grey notice/impact blocks → hairline bands (the impact strip stays the
  one dominant panel by content, not by fill).
- `agents/algorithm/FixtureAlgorithmView.tsx`, `LiveAlgorithmView.tsx` —
  device-local honesty notes → hairline bands.
- `wallet/ConvertFormSection.tsx` — pocket-unavailable info card → band;
  both `bg-danger-subtle` error panels → inline danger text (the file's
  own error grammar).
- `wallet/exchange/ExchangeFormSection.tsx`, `send/SendComposer.tsx` —
  live-quote preview `rounded-lg border bg-surface-alt` → `border-y`
  band; loading/error/summary rows render inside it unchanged.
- `wallet/withdraw/PayoutsView.tsx`, `WithdrawDestinationsSection.tsx` —
  load-error cards, the country-unsupported gate card, and the dashed
  "add bank account" box → hairline bands/rows.
- `wallet/ExchangeView.tsx`, `send/SendMoneyView.tsx` — offline banners
  drop `bg-danger-subtle`; hairline + danger icon + danger text remain.

### Chips → `ui/Chip` / outline selection
- `wallet/exchange/ExchangeFormSection.tsx` — `CurrencyChipRow` bespoke
  buttons (selected = `bg-text-primary text-surface`) → `ui/Chip
  selected` (stroke emphasis, `aria-pressed` preserved).
- `wallet/send/SendComposer.tsx` — funded-pocket chips → `ui/Chip`.
- `wallet/AddMoneySheet.tsx`, `wallet/WalletSheets.tsx` (TopUpSheet) —
  preset-amount radios: `bg-brand`/`bg-surface-alt` fills → 1px outline
  selection (`border-text-primary`), `role="radio"`/`aria-checked`
  unchanged.
- `closet/ClosetSortControl.tsx`, `profile/BoardSortControl.tsx` — sort
  triggers off the deprecated `search/OutlineChip` alias onto
  `ui/Chip` (icon + label + chevron children; `aria-haspopup`,
  `aria-label` pass through). `search/OutlineChip` is now a one-line
  re-export of `ui/Chip`, so this is the canonical import path.
- `closet/ClosetFilterControls.tsx` — removable filter tokens
  `OutlineChip` → `ui/Chip` (`onRemove`/`removeLabel` unchanged).

### Buttons — `variant="secondary"` → `variant="outline"`
- `profile/hero/ProfileHeroActions.tsx` — Share shop + the public
  FollowButton's `idleVariant` → outline; Message stays primary, the
  one filled action.
- `profile/FollowButton.tsx` — the applied "Following" state
  `secondary` → `outline` (stroke marks the toggle, same grammar the
  chips use for selection).
- Profile sheets: `CreateBoardSheet`, `edit/UnsavedChangesSheet`,
  `ProfileGates`, `SharePassportSheet`, `ShopRail` (pin sheet).
- Wallet: `ConvertReceipt`, `exchange/ExchangeReceipt`,
  `history/HistoryControls` (CSV export), `HistoryView` (load more),
  `send/SendComposer` (retry/edit), `send/SendScreens` (send again),
  `withdraw/PayoutSetupSheet`, `WithdrawConfirmCard` (back),
  `WithdrawSuccessReceipt`, `exchange/ExchangeFormSection` error dock.
- Settings: `AddressesView` + `PaymentMethodsView` (add), 
  `data/DataExportSection`, `RecoveryCodesView` (×2).
- Auth: `ForgotPasswordView`, `SignupWall`.
- Agents: `AgentsHub` (create).
- Zero `variant="secondary"` remains in the owned directories.

### Radius drift
- Media `rounded-lg` → `rounded-xl`: `profile/ClosetGrid.tsx` (tiles +
  skeleton), `profile/ShopRail.tsx` (featured cards) — matches
  ProductTile/BoardGrid/LooksGrid `xl` catalogue grammar.
- Bare fields `rounded-lg` → `rounded-md` (the settings/auth field
  family): `agents/algorithm/FixtureAlgorithmView` + `LiveAlgorithmView`
  (add field + stepper), `agents/BotBuilder`, `studio/connections/
  ConnectionForm`, `studio/StudioDeviceKeysSection`,
  `settings/SettingsSheets` (report textarea),
  `wallet/withdraw/AddBankAccountSheet`,
  `profile/CreateBoardSheet` (name field).
- `closet/ClosetFilterControls.tsx` — search field `rounded-full` →
  `rounded-md` (now identical to `SettingsSearch`'s quiet-well grammar).
- Bare `rounded` (off-vocabulary) → `rounded-md`: quick-percentage
  buttons in `ConvertFormSection` + `ExchangeFormSection`.

## Deliberately retained

- **Money composer panels** (`rounded-lg border bg-input p-4`) in
  convert/exchange/send/withdraw — composite amount fields (label +
  hero input + quick picks in one boundary); 12px is the top of the
  utility-field rung, distinct from bare `rounded-md` inputs.
- **Selection fills** — segmented controls (`AccessibilityView`,
  `AlgorithmPrimitives` weight dial), `PersonalisationView` selected
  cards, `BotBuilder`/destination radio circles, `CreateBoardSheet`
  privacy selector: containment carrying selection meaning.
- **`SharePassportSheet`** — the contained `rounded-xl` passport card +
  trust `Badge`: the one place a contained surface is the point (it is
  the artifact being shared, documented in-file).
- **Security data tokens** — 2FA manual-key box, recovery-code
  `font-mono` tokens: honest data objects, not chrome.
- **Receipt icon wells** — `rounded-full bg-success-subtle` success
  glyphs: the lone status object on a receipt screen.
- **Profile cover scrim** — legibility gradient over media (media
  family, not chrome); verified icon + rating kept as the profile's
  trust signals.
- **`MediaBadge`** on `BoardGrid` — on-media count marker.
- **Closet search field fill** — `bg-surface-alt` quiet well, identical
  to `SettingsSearch` (the gold standard's own field grammar).
- **Search rails kept on `search/OutlineChip`** where they already were
  — it re-exports `ui/Chip`, so no visual change; new/migrated call
  sites use `ui/Chip` directly.

## Gates

`npx tsc --noEmit` clean · `npx eslint` on all ~40 touched files clean ·
`node scripts/anti-patterns.mjs` **13/13 enforced detectors clean — 0
violations** (report-only advisories unchanged).

## Screenshots (server :3021, 1440 + 390)

`research/audit-views/wave36-live/post-c-*`:
settings, settings-recommendations, settings-sustainability,
settings-security, settings-payments, profile, profile-edit, wallet,
wallet-history, wallet-exchange, wallet-convert, wallet-send,
wallet-withdraw, wallet-payouts, agents, agents-algorithm, auth-forgot,
saved — 18 surfaces × 2 widths = 36 captures. Capture script:
`web/_w36-postc-shots.mjs` (untracked, audit trail).

## Concerns

- `profile/FollowButton.tsx` keeps `'secondary'` in the `idleVariant`
  union — call sites outside the owned dirs (search/discover rows) still
  pass it; the signature is unchanged on purpose.
- `ui/Badge`, `ui/Button` primitives untouched by design — call sites
  moved to quiet text / outline rather than reshaping the primitives
  (Track F owns the primitive audit).
- The wallet quick-percentage buttons are still bespoke mini-buttons
  (not `ui/Chip`) — they are field-adjacent fraction shortcuts inside
  the composer panel, now correctly `rounded-md`; flagging in case the
  chip grammar later grows a compact variant.
- `settings/SettingsRail` `aria-current` verified unchanged (`page` on
  routes, `location` on anchors) — no edit needed.
