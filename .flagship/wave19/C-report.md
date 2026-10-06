# Wave 19 — Task C: Optimistic-UI correctness on toggle-class mutations

Status: **DONE**
Verify: `npx tsc --noEmit` → exit 0 · `npx eslint <all touched files>` → clean.

Reference grammar used throughout: snapshot/flag captured pre-write → optimistic
apply → scoped or snapshot revert in the error path → invalidate on settle
(`useMarkPosted` in `seller-queries.ts`, `useConversationPrefs.writePref`,
`useThreadActions.applyMessageUpdate`, `useCoOwnWatchlist.toggleWatch`).

## Per-mutation table

| Mutation | Where | Pattern before | Pattern after | Revert verified |
|---|---|---|---|---|
| Wishlist/saved listing toggle (`toggleWishlist`, `toggleSaved`) | `lib/store/useStore.ts` (`writeThroughSavedList`) | Optimistic + item-scoped revert + latest-write-wins seq + `savedSyncError` channel; `/saved` + `/profile` banner, PDP heart toasts on `false` | Unchanged — already flagship | Yes (code: `useStore.ts:43-74`) |
| Saved/liked look (`toggleSavedLook`, `toggleLikedLook`) | `lib/store/useStore.ts` (`writeThroughLook`) | Optimistic + item-scoped revert + seq; `FeedUnits`/`ClosetGrid`/`PulseCard`/`TileQuickActions` toast on `false`; `LookClient` ignored the result | Same store; `LookClient` now toasts `"Couldn't update the like/save — try again"` on `false` | Yes |
| Follow/unfollow | `lib/store/follows.ts` `toggleFollow` | Optimistic, but revert restored a **whole-array snapshot** (stomps concurrent toggles of other users) and failure was **silent** | Item-scoped revert (only rolls back while the row still holds this toggle's outcome — coownWatchlist grammar) + `Promise<boolean>` durable-outcome contract (same as `toggleSaved`) | Yes — conditional membership check before restore |
| Follow failure toasts | `components/profile/FollowButton.tsx`, `live/LiveViewerOverlay.tsx`, `pulse/PulseFeed.tsx`, `app/look/[id]/LookClient.tsx` | Silent | `ok === false` → `"Couldn't update follow — try again"` error toast | Yes |
| Auction watch/unwatch | `components/auctions/auctionWatchlist.ts` `toggle` | Optimistic local flip + `isWatched` cache echo + error toast — but **explicitly no revert** ("failure is signalled, not rolled back… heals on next visit") | Real revert: conditional set rollback + `echo(!on)` rewrites the `isWatched` cache echo across `['auction',id]`, `['auctions']` list, `['auctions','board']` pages; `onSyncError` still fires | Yes — revert guarded so a newer toggle of the same lot stands |
| Watch toast copy | `components/auctions/AuctionWatchButton.tsx`, `AuctionBidDock.tsx` | `"Couldn't sync your watchlist — will retry on next visit"` (dishonest under a revert — nothing retries) | `"Couldn't update your watchlist — try again"` | Yes |
| Live "Remind me" toggle | `components/live/liveReminders.ts` `toggle` | Optimistic + `catch(() => {})` — no revert, silent (service `finally` re-lands the local flag even on failure) | Conditional set revert (runs after the service's `finally` write, so it wins) + `reminderSet` cache echo reverted + new optional `onSyncError` callback | Yes |
| Reminder failure toast | `components/live/ReminderToggle.tsx` | Silent | `"Couldn't update the reminder — try again"` via `onSyncError` | Yes |
| Notification mark-read / mark-all / dismiss | `lib/store/notificationCursor.ts` | Optimistic overlay + fire-and-forget `catch(() => {})`; comment claimed "re-syncs on next fetch" but the overlay is **persisted** — a failed edge diverged the badge across reloads | Failed edge now removes the id(s) from `clearedIds`/`dismissedIds` — mark-all reverts only the ids it added; row/badge restore honestly | Yes |
| Conversation mark-read | `lib/hooks/queries.ts` `useMarkConversationRead` | Optimistic `setQueriesData` + `catch(() => {})`, healed only by the 15s/45s polls | Scoped revert: per-key prior `{unread, unreadCount}` captured before the write, restored only on that row on failure (never a whole-cache snapshot — realtime merges can't be stomped) + invalidate | Yes |
| Conv mute / archive / pin | `components/inbox/useConversationPrefs.ts` | Optimistic override + prior-entry restore (`null` = follow-server) + honest toast + invalidate | Unchanged — already flagship (also outside edit scope: inbox dir) | Yes (`useConversationPrefs.ts:61-86`) |
| Chat reactions / poll votes / save-in-chat / edit / delete | `lib/hooks/chat-queries.ts` `useThreadActions` | Optimistic + per-message scoped revert + honest toasts + authoritative server converge on poll votes | Unchanged — already flagship | Yes (`chat-queries.ts:271-341`) |
| Agent memory + bot toggles | `lib/hooks/agents-queries.ts` | Optimistic + snapshot revert + rethrow for caller toast | Unchanged | Yes |
| Collections membership/rename/delete | `lib/hooks/collections-queries.ts` | Optimistic + snapshot revert + rethrow | Unchanged | Yes |
| Moodboard writes | `lib/hooks/moodboard-queries.ts` | Optimistic overlay + `restoreOverlay` + `syncIssue` channel + rethrow | Unchanged | Yes |
| Saved search save/remove/alert-toggle | `lib/store/savedSearches.ts` | Optimistic + revert (drop row / reinsert at index / flip back) + `syncError` → toasted in `SearchClient` | Unchanged | Yes |
| Co-Own watchlist star | `lib/store/coownWatchlist.ts` | Optimistic + conditional revert + `syncError` | Unchanged — the reference grammar | Yes |
| Co-Own price-alert toggle / remove | `lib/hooks/coown-queries.ts` `useCoOwnPriceAlertActions` | Optimistic + **invalidate-and-hope** on failure | Snapshot `prev` captured, restored on catch (invalidate retained as the convergence read) | Yes |
| DRIP enrolment toggle | `lib/hooks/coown-queries.ts` `useSetDripEnrollment` | Optimistic + invalidate-on-catch only | Snapshot `prev` restored on catch + invalidate | Yes |
| Seller mark-posted (fulfilment queue) | `lib/hooks/seller-queries.ts` `useMarkPosted` | Textbook `onMutate` snapshot → `onError` restore → `onSettled` invalidate | Unchanged | Yes (`seller-queries.ts:495-555`) |
| Settings notification/privacy toggles | `components/settings/NotificationPrefsView.tsx`, `PrivacyView.tsx` | Optimistic store write + per-flag/channel rollback (`restoreChannelPrefs`, `setPrivacyFlag(key, previous)`) + honest toasts; block/restrict/mute lists are server-driven (pessimistic + invalidate) | Unchanged | Yes |
| PDP price-alert toggle | `components/pdp/useBuyPanelWorkflow.ts` | Optimistic `onMutate` + `onError` restores `!next` + error toast | Unchanged | Yes |
| Feed controls ("Not interested" / "Show less" / "See more" / undo) | `lib/hooks/feed-queries.ts` `useFeedActions` | Local pref write + server edge returning `FeedControlResult{persisted,failure}` honestly | Unchanged — local pref layer is the render truth; failure is reported, not hidden | Acceptable (noted, not a revert violation) |
| Bag add/remove | `lib/store/useStore.ts` bag slice | Local-only, synchronous — **no server bag endpoint exists** (verified: services expose `/checkout` + instrument reads only) | Unchanged — honest local state | n/a (no wire) |
| **Place bid** | `lib/hooks/auction-queries.ts` `usePlaceBid` | **Pessimistic in live** (`onMutate` returns `{}` — server-truth only); fixture commits to the session runtime with `BidSnapshot` restore | Unchanged — correctly non-optimistic | Yes |
| Retract bid / cancel auction / accept-highest-bid | `auction-queries.ts` | Pessimistic post → invalidate | Unchanged | Yes |
| Make offer / accept / decline / counter / withdraw | `components/pdp/useBuyPanelWorkflow.ts`, `components/inbox/useChatOffers.ts`, `lib/hooks/pdp-queries.ts` | Pessimistic + idempotency keys + unknown-outcome recovery (`isOutcomeAmbiguous` → "check status" path) | Unchanged — correctly non-optimistic | Yes |
| Buyout offer create/accept (Co-Own) | `lib/hooks/coown-queries.ts` `useBuyoutActions` | Pessimistic → invalidate | Unchanged | Yes |
| Governance vote cast | `lib/hooks/coown-queries.ts` `useCastCorporateVote` | Pessimistic (post → echo → invalidate, `false` on failure) | Unchanged — a ballot is consequential, not an idempotent toggle | Yes |
| Payout / verification / DAC7 / recourse-signature / issuance / price-adjust / dispatch-extension / handoff-assertion | `payout-queries`, `verification-queries`, `coown-issuance-queries`, `coown-queries`, `seller-queries`, `creator-analytics-queries` | All pessimistic + invalidate; `useSignCoOwnRecourse` explicitly documents "no optimistic flip" | Unchanged — correctly non-optimistic | Yes |
| Upvote | — | **Does not exist** — no upvote mutation in the codebase (grep-verified). Poll votes + chat reactions covered above | — | n/a |

## Files changed

Mutation hooks / stores (core):
- `web/src/lib/store/follows.ts` — item-scoped revert + `Promise<boolean>` contract
- `web/src/lib/store/notificationCursor.ts` — revert `clearedIds`/`dismissedIds` on failed live edges
- `web/src/lib/hooks/queries.ts` — `useMarkConversationRead` scoped revert
- `web/src/lib/hooks/coown-queries.ts` — snapshot revert for `toggleAlert`, `removeAlert`, `useSetDripEnrollment`
- `web/src/components/auctions/auctionWatchlist.ts` — real revert (local set + `isWatched` echo)
- `web/src/components/live/liveReminders.ts` — revert + `onSyncError` callback

Toggle call sites (honest failure toasts — none in the excluded `cards/orders/bag/reviews/inbox` dirs):
- `web/src/components/profile/FollowButton.tsx`, `web/src/components/live/LiveViewerOverlay.tsx`, `web/src/components/pulse/PulseFeed.tsx`, `web/src/app/look/[id]/LookClient.tsx`
- `web/src/components/auctions/AuctionWatchButton.tsx`, `web/src/components/auctions/AuctionBidDock.tsx`
- `web/src/components/live/ReminderToggle.tsx`
- `web/src/components/pdp/useBuyPanelWorkflow.ts`

## Issues / notes for the orchestrator

1. **Ownership interpretation:** "edit only mutation hooks + lib store files" vs. "the toggle call sites in components where the mutation isn't centralized". I treated `auctionWatchlist.ts` and `liveReminders.ts` as store files (they are — module-level Set + localStorage + `useSyncExternalStore`), and edited the minimal call-site toast copy needed for honesty. No excluded dirs touched.
2. **`toggleFollow` signature widened** `void → Promise<boolean>` — backward compatible (all prior callers ignored the return; tsc clean). If other agents have open edits to `follows.ts` call sites, the new contract is additive.
3. **Residual (not fixed, out of edit scope):** none known. `useChatOffers`/`useConversationPrefs` (inbox dir) were audited and are already correct.
4. **Feed controls** deliberately left: `hideListing`/`downweightKey` are local render-truth prefs whose server edge reports `FeedControlResult` honestly — the flag pattern there is "persist intent, report outcome", which matches mobile semantics.
5. No `next build`/`next dev` run per brief constraint; `tsc --noEmit` exits 0, scoped eslint clean.
