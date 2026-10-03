# Wave 17 — G report: Utility-surface depth (audit §2.12, §2.9 partial)

Scope owned: `web/src/components/{settings,agents,pulse,creatorAnalytics,charts}/**` + page bodies under `web/src/app/{settings,agents,pulse,creator-analytics}/**`, plus `web/src/app/profile/page.tsx` and `web/src/app/u/[username]/**` page bodies. `profile/edit/**` untouched per constraint.

Verification: `npx tsc --noEmit` exit 0; scoped `npx eslint` on every touched file exit 0 (no warnings).

---

## 1. Settings geometry — 48 → 3 arbitrary values

### Finding

The audit's "45 arbitrary values across 45 files = per-page hand-placed geometry" was accurate in count but the fix already half-existed: `SettingsRow.tsx` + `SettingsSection.tsx` were the defined row/section grammar, and 13 files already consumed them. The drift was ~15 files re-implementing the identical row by hand — the repeated signature `flex min-h-[52px] items-center gap-3 px-4 py-2.5 sm:px-5` + `<Icon 18px>` + `text-body-emphasis` label + `text-caption` sub + trailing `Switch` — plus skeleton mirrors at `h-[52px]`, `h-[56px]`, `h-[64px]`, `h-[72px]`, `h-[76px]`, `h-[88px]`.

### What changed

**`SettingsRow.tsx` extended (one primitive, not a second):**
- `icon` is now optional — text-first control rows (the dominant hand-rolled shape) no longer fake an icon column.
- `subtitle` widened to `ReactNode` and no longer `clamp-1`-truncated — a description wraps instead of cutting mid-sentence (this also silently fixes real truncation in MessagingSettingsView's long subtitles).
- New static variant: a row with no `href`/`onClick`/`trailing` renders a plain `<div>` — previously it rendered a dead `<button>`; chevron only renders for interactive rows (a status row never carries a chevron it can't honour).
- New `disabled` prop dims icon+label block for master-gated rows (RecommendationsView's feature rows keep their dimmed-when-off behaviour).
- Internal geometry normalized: `min-h-[52px]`→`min-h-13`, `max-w-[40%]`→`max-w-2/5`.

**Adopted across every hand-rolled copy** (all now `<SettingsRow … trailing={<Switch/>} />` or static rows):
- `AccessibilityView` (2 toggle groups + "Works with your device" status row — wave 13/14 AccessibilityPrefs integration kept intact, store untouched)
- `ConnectedAccountsView` (email/password status row + empty-in-list row)
- `data/DataConsentSection` (3-toggle map)
- `notifications/NotificationDeliverySection` (MasterRow now wraps SettingsRow)
- `notifications/QuietHoursSection` (Do Not Disturb row)
- `PaymentMethodsView` ("Use wallet balance first")
- `PostageView` (ToggleRow now wraps SettingsRow)
- `privacy/PrivacySwitchesSection` (3-toggle map)
- `RecommendationsView` (master control + 6 feature rows via new `disabled` prop)
- `SustainabilityView` (3 toggle rows across 2 sections)
- `agents/AgentsHub` LinkRow — the oversight rail was a third copy of the same grammar; now delegates to SettingsRow (min-h 56px→52px, grammar normalization).

**Skeleton mirrors normalized to numeric spacing** (`h-[52px]`→`h-13`, `h-[56px]`→`h-14`, `h-[64px]`→`h-16`, `h-[72px]`→`h-18`, `h-[76px]`→`h-19`, `h-[88px]`→`h-22`): AddressesView, ConnectedAccountsView, DataConsentSection, NotificationPrefsView, PaymentMethodsView, PersonalInfoView, PersonalisationView, PrivacyView ×3, PrivacySwitchesSection, RecoveryCodesView, security/{SessionsSection,PasskeysSection,TwoFactorSection}, SustainabilityView, AccessibilityView, MessagingSettingsView.

**Other conversions:** `SettingsIdentityRow` `min-h-[64px]`→`min-h-16`; `MemberManager` `lg:max-w-[440px]`→`lg:max-w-110`; `Switch` knob offsets `left-[3px]`/`left-[26px]`→`left-0.75`/`left-6.5`; `NotificationMatrixSection` (two-Switch row, legitimately non-SettingsRow) `min-h-[52px]`→`min-h-13`; MessagingSettingsView radio rows `min-h-[52px]`→`min-h-13`.

### Result

`components/settings`: **48 → 3** arbitrary values. The three survivors are legitimate: `transition-[width]` (progress bar), `transition-[left,background-color]` (switch knob), `max-h-[calc(100dvh-7rem)]` (sticky rail). `app/settings`: **4 → 2** — the two in `layout.tsx` (`max-w-[1440px]`, `grid-cols-[248px_minmax(0,720px)]`) are boundary geometry owned by agent A; flagged, not touched.

Visual delta: none beyond ±4px row-height normalization to the 52px grammar and subtitles wrapping instead of truncating — identical or better, per the mandate.

## 2. Agents — audit finding was stale; all 7 routes already at ledger depth

The audit's "0 loading/0 empty/0 error, 11-line shells" measured route files only, and predates the agents-queries wiring. Verified per route:

| Route | Verdict |
|---|---|
| `/agents` (AgentsHub) | Real contract (`useAgentBots`, `useAgentActions`) — HubSkeleton, error EmptyState+retry, sign-in wall, populated directory + "Your agents" with real enable toggles, honest empties. |
| `/agents/ledger` | Real contract (`useAgentLedger`, `useAgentBots`) — Suspense fallback + LedgerSkeleton, error/empty EmptyStates, filter chips via real `?bot=` param, sign-in wall. |
| `/agents/memory` | Real contract (`useAgentMemory`) — MemorySkeleton, error+retry, empty-list state, sign-in wall; forget/clear writes with failure toasts. |
| `/agents/algorithm` | Real contract — LiveAlgorithmView wires `GET /recommendations/intent/:userId/profile` + mutate; skeleton, error EmptyState, honest unavailable state (never renders seed topics as user signals). Fixture branch is labelled "Saved on this device". |
| `/agents/[id]` (BotDetail) | Real contract (`useAgentBot`, `useAgentLedger`) — DetailSkeleton, sign-in wall, not-found EmptyState, every field contract-derived. |
| `/agents/builder` (BotBuilder) | Creation form — sign-in wall, access skeleton, server errors verbatim via toast. "Empty" doesn't apply to a form; coverage is correct for its type. |
| `/agents/studio` (AgentStudioView) | Deepest of the seven — per-resource state machine (loading/stale/error/ok) over three live queries, sign-in wall, device keys honestly device-local. |

No stub shells remain; nothing needed wiring to `lib/api/services` (services `agents.ts`/`security.ts` hooks all live in `lib/hooks/agents-queries.ts` + `studio-queries.ts`). No fabricated data added. Segment `loading.tsx`/`error.tsx` exist and render ledger-grammar skeletons. Focus rings are global (`:focus-visible` 2px brand ring in globals.css) — the audit's "0 focus-ring" counted explicit per-file classes, coverage is real.

**Changed anyway:** route shells' `lg:max-w-[1440px]`→`lg:max-w-360` ×5 + `[id]`, `lg:max-w-[1100px]`→`lg:max-w-275` (ledger page + loading.tsx); component scale values (`min-h-[56px]`→`min-h-14`, `h-[56px]`→`h-14`, `min-h-[52px]`→`min-h-13`, `min-h-[68px]`→`min-h-17`, `max-w-[440px]`→`max-w-110`, `max-w-[460px]`→`max-w-115`, `max-w-[720px]`→`max-w-180`). Agents arbitrary count ~28 → 17; survivors are asymmetric `grid-cols-[…]` templates and `tracking-[0.08em]` (the dept's consistent micro-caps convention — a de facto token, deliberately kept).

## 3. Profile split — done, modest real win

`app/profile/page.tsx` was 352 lines; already a clean orchestrator (every section was a domain component). The one real smell: the Boards tab duplicated its controls row across two branches and carried an inline `ProfileBoardCard`. Extracted to **`components/profile/OwnerBoardsPanel.tsx`** (mirrors the public profile's `ProfileTabPanels.tsx` convention; `ProfileBoardCard`→`OwnerBoardCard` moved with it). Page is now **280 lines**, pure orchestration. `profile/edit/**` untouched. `max-w-[1200px]`→`max-w-300` in `profile/page.tsx`, `profile/loading.tsx`, `u/[username]/ProfileClient.tsx`.

`u/[username]` family verified healthy: `u/error.tsx` boundary, `loading.tsx`, `not-found.tsx`, ProfileClient orchestrating `ProfileTabPanels` + `usePublicProfileWorkflow`. The audit's "0 error on u" is resolved — the boundary exists one level up at `app/u/error.tsx`.

## 4. Pulse / creator-analytics / charts — verified clean, audit confirmed

- **Pulse** (`app/pulse/page.tsx`): `StateGate` with loading skeleton (PulseFeedSkeleton mirrors card silhouette), error+retry, labelled empty+action, last-good-wins on failed refetch, offline-safe. ✓
- **Creator analytics**: `StateGate` + session-loading tier + `liveUnavailable` honesty + sign-in wall + per-section `partialError`/stale-period + offline-aware earnings CTA. Full matrix. ✓
- **Charts**: 8 deterministic SVG primitives (data-in/render-out) — loading/empty/error correctly owned by consumers (coown, creatorAnalytics, seller analytics). 1 arbitrary value. Clean as reported. ✓

## Files changed

Settings: SettingsRow.tsx, AccessibilityView.tsx, ConnectedAccountsView.tsx, AddressesView.tsx, NotificationPrefsView.tsx, PaymentMethodsView.tsx, PersonalInfoView.tsx, PersonalisationView.tsx, PostageView.tsx, PrivacyView.tsx, RecommendationsView.tsx, RecoveryCodesView.tsx, SettingsIdentityRow.tsx, SustainabilityView.tsx, Switch.tsx, data/DataConsentSection.tsx, notifications/{NotificationDeliverySection,NotificationMatrixSection,QuietHoursSection}.tsx, privacy/{PrivacySwitchesSection,MemberManager}.tsx, security/{PasskeysSection,SessionsSection,TwoFactorSection}.tsx, app/settings/messaging/MessagingSettingsView.tsx.

Agents: app/agents/{page,ledger/page,loading,memory/page,algorithm/page,builder/page,studio/page,[id]/page}.tsx, components/agents/{AgentsHub,AgentMemoryView,BotRows,BotBuilder}.tsx, algorithm/{FixtureAlgorithmView,LiveAlgorithmView}.tsx, studio/StudioConnectionsSection.tsx.

Profile: app/profile/page.tsx, app/profile/loading.tsx, app/u/[username]/ProfileClient.tsx, **new** components/profile/OwnerBoardsPanel.tsx.

## Integration notes for orchestrator

- `app/settings/layout.tsx` holds the last 2 settings arbitrary values (page-width + rail grid template) — boundary file, agent A's call.
- `SettingsRow` API is backward-compatible (icon optional, `disabled`, static variant, unclamped `ReactNode` subtitle); other departments using it (agents, auth, wallet) verified unaffected by tsc+eslint.
