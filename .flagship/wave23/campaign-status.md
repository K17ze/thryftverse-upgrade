# Wave 23 — Benchmark convergence (research doc → implementation)

**Source:** `research/uiux-competitor-benchmark-2026-10-04.md` priority list + backend contract deltas from the working tree.
**Status:** shipped — tsc 0 · eslint 0 (entire src/) · clean build 112/112 · visually verified live at :3010.

## Contract fix (orchestrator)

- `NOTIFICATION_FILTER_EVENT_TYPES.orders` now includes `coown_verification_demanded` (notificationTypes.ts:136) — the new action-required seller event was invisible to the Orders filter. `notificationRowKind` already covered it via the `coown_` prefix.

## W23-A — Pill amnesty (87 sites, 69 files)

`rounded-full` enforced to two roles (filter/sort chips · unread/count badges) + true circular geometry:

- **Primitives:** `Badge`, `SustainabilityChip`, `MediaBadge` → `rounded-md` (matches LiveBadge precedent). `Chip`, `CountBadge`, `SegmentedControl` unchanged (chip role).
- **Migrated:** status/label badges, labeled CTAs (Load more, Bid again, Follow, Watch, "New drops" announcement), all pill inputs incl. the header omnibox (`rounded-md`; canonical `SearchField`/`ChatComposer` stay `rounded-xl`), segmented form pickers (`rounded-md` container + `rounded-sm` items), member-token chips, skeletons matched to real silhouettes.
- **Kept (~322):** avatars/dots/rings/knobs/progress geometry, chip family, count badges.

## W23-B — Card/Section grammar

- `src/components/cards/**` audited: already consolidated (ProductTile chrome-free, media-frame `bg-surface-alt` only). Zero edits needed.
- **New shared primitive:** `ui/Section.tsx` — flat section (title row via `SectionHeader`, optional hairline, content slot, zero fill). Documented `ModuleSection`/`SettingsSection` as the two existing specializations.
- **Migrated:** `wallet/history/HistoryMetricsStrip` — boxed mobile stat cells → hairline grid at every breakpoint (`gap-px bg-border-subtle`, `bg-background` cells).
- **Kept-as-bounded:** BuyoutOfferCard, wallet quote previews (async state panels), SellerNote/AuctionEndedState (state notices), CurrentLotCard (active-on-table boundary), menu/overlay/field fills — all carry real interaction/state boundaries per the fill rule.
- **Orchestrator applied:** DemandContextCard aside → flat hairline; CoOwnOnboardingGate checklist → border-y hairline.

## W23-C — Moodboards pagination + Explore mobile

- `social.ts`: `fetchMoodboards`/`fetchMyMoodboards` → `{ items, hasMore, nextOffset }` via shared helper (`?limit=&offset=`, graceful pre-field fallback).
- `hooks/moodboard-queries.ts`: `usePublicMoodboards()` / `useMyMoodboards()` `useInfiniteQuery`; fixture mode slices into identical page shape (`FIXTURE_BOARD_PAGE_SIZE = 6` deliberately tight so the demo exercises load-more).
- `app/moodboards/page.tsx`: rail-end load-more tile (dashed-frame grammar, inline retry) + quiet Discover "Load more" + honest end marker. `useOwnerBoards` shares the same cache.
- **Explore mobile (<lg):** stacked `ModuleSection` bands → home-feed grammar — search header → TrendingQueries → FeedCategoryPills → masonry immediately, with exactly two differing-weight interleaved modules (`CategoryShelf` media after 8 units, new `ThemeRows` text rows after 20), each gated on the feed continuing past its breakpoint. Duplicate h1 fixed (one per viewport). CuratedEditsRail/LooksMoodboards/ClosetsToFollow remain desktop bands only.

## W23-D — Honest copy + empty states

- **"Check back soon" eliminated everywhere** (11 sites): replaced with explain→prime→action grammar ("New listings land here as members post them", "Stories land here as the desk publishes them", retry-state actions).
- **SignupWall:** unverifiable claims removed — "thousands of buyers" → Seller Hub value copy; "pieces everyone is watching" → My Bids reference.
- **Filtered vs truly-empty:** CategoryClient now differentiates scope-empty vs catalogue-empty with real actions; CollectionClient is owner-vs-viewer aware; BrowseClient gained a "List an item" path.
- Kept honest async-retry copy (`IDEMPOTENCY_IN_PROGRESS`, "check again" on a replay gate) — real retry semantics, not reassurance.

## Residual (next wave candidates)

- `TrendingTopics` component now unused in explore mobile path (its `useTopicCover` still feeds ExploreRail) — prune candidate.
- Live-data benchmarking remains the strategic item — fixture sameness is the last "AI feel" driver.
- `SellerNote`/`AuctionEndedState` vs profile banner grammar — verify both use the same `rounded-xl border bg-surface-alt` notice treatment consistently.
