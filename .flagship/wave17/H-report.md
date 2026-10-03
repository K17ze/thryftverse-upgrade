# Wave 17 — Task H: Inbox + live/livehost depth (audit §2.4, §2.8)

Status: **DONE**

Verify: `npx tsc --noEmit` → exit 0 · `npx eslint` on all touched files → clean (0 warnings).

---

## 1. Data-flow finding — the audit's "useEffect vs useQuery" claim is wrong (as predicted)

### Inbox — queries + SSE, not effect-polling

The audit counted literal `useQuery` calls inside `components/inbox/` only — same measurement error the orchestrator already corrected for `coown`. Actual architecture:

- **React Query owns the list.** `useConversations()` (`src/lib/hooks/queries.ts:185`) is a `useQuery` on `['conversations', userKey]` consumed by `useConversationListWorkflow` (`components/inbox/list/useConversationListWorkflow.ts:29`) → `ConversationList`. The badge surfaces (`MobileTabBar`, header pill) observe the SAME query key via `useUnreadConversationCount` (`queries.ts:306`) — one fetch, one 45s baseline poll (`queries.ts:153`), N subscribers.
- **SSE is the live path.** `useInboxRealtime(openId)` is mounted in `InboxSplitView.tsx:91` — subscribes `chat.user:{viewerId}` + up to 40 `chat.conversation:{id}` topics (`chat-realtime.ts:854-1011`), merges `chat.message.created/deleted/edited/read` into the `['conversations']` cache in place (`mergeIncomingIntoRow`, `chat-realtime.ts:196`), invalidates on structural events.
- **Open thread:** `useConversationRealtime` via `useChatPresence` (`components/inbox/panel/useChatPresence.ts:56`) handles the full emitted vocabulary — message CRUD, reactions, saves, pins, read receipts, polls, typing — patching `['conversation', id]` cache + paged history.
- **Transport:** one module-level multiplexed stream (`chat-realtime.ts:248-456`) with per-topic seq watermarks, seq-gap → resync, capped exponential backoff, 401/403 terminal. The REST `refetchInterval` is explicitly the fallback baseline, not the mechanism.
- The ~60 `useEffect` in `components/inbox` are legitimate: scroll/focus management, typing-signal debounce, draft sync, URL-tab sync — none is a data fetch.

**Verdict: audit item §2.8(D)(2) is stale — no fix required or made.**

### Live / livehost — SSE existed but bypassed the shared seq layer

- **Bid/lot state was already SSE-driven in shape:** `useLiveRealtimeChannel` and `useHostChatModeration` each ran a *hand-rolled copy* of the SSE pump (own `fetch` stream, own reconnect backoff, own resnapshot) subscribing `live.session:{id}` and invalidating `['live-current-lot']`/`['live-lots']`/`['live-sessions']` on `live.bid.placed` / `live.current_lot.update` / `lot.*` frames. `useLiveLots` (2.5s/5s) and `useHostLotBoardWorkflow` (15s) ride the same React Query keys — the polls are guest/stream-down baseline, same grammar as inbox's 45s.
- **Real gap:** two duplicated pumps each opened a SECOND SSE connection alongside the app stream and lacked per-topic seq-gap detection (reconnect-resnapshot only). Fixed — both now subscribe through `useChatRealtime`, gaining the single-connection multiplex, seq watermarks, and `onResync`. See §3.

## 2. Inbox fixes

| Item | Verdict / change |
|---|---|
| 8 raw `<img>` sites | **All 8 already correct.** Every site renders raw `<img>` only for `blob:`/`data:` URIs (the sanctioned `isLocalUri`/`isLocalMediaUri` guard AppImage applies internally) — remote URLs go through `AppImage`/`next/image` with reserved dimensions. Sites: `media/MediaLightbox.tsx:108`, `SharedMediaGrid.tsx:141`, `bubble/MediaAttachment.tsx:52,85`, `GroupAvatarMosaic.tsx:91`, `composer/StagedAttachmentPreview.tsx:46` (staged pick — always a `blob:` preview), `GroupInfoHero.tsx:75`, `EditGroupSheet.tsx:164`. No change needed; audit finding stale. |
| GroupAvatarMosaic 8 hexes | **Fixed.** `AVATAR_PALETTE` moved to `web/src/theme/tokens.ts:218` (system token file — already the sanctioned 1:1 port of mobile `designTokens.ts`). The hexes are preserved verbatim: they ARE the approved hue ramp (mobile `designTokens.ts:813` — curated 8-fill ramp, ~45° spread, ≥3:1 vs white initials), and the same id must hash to the same colour cross-platform. What changed is ownership: token file, not component hardcode. `GroupAvatarMosaic.tsx` now imports it. |
| Typing indicator | **Already compliant.** `panel/ChatComposerSlot.tsx:60-74` renders the three-dot phase-offset indicator (`animate-pulse`, 150ms stagger, `aria-live="polite"`, sr-only announcement) fed by realtime `peerTyping` with 4s auto-expiry (`chat-realtime.ts:554-571`). The header subtitle's `'typing…'` string (`panel/chatSubtitle.tsx:33`) is exact mobile parity — `useChatHeaderData.ts:167` emits the same string. No change. |
| Unread badge spec | **Fixed (two conflicts).** `MobileTabBar.tsx:115-121`: was always a numbered `h-4/min-w-4 rounded-md` pill — now single unread = bare 8px dot, multiple = `min-w-[18px] h-[18px] rounded-full` pill with "99+" cap. `ConversationRow.tsx:229-249`: single unread rendered an empty 18px pill — now a bare 8px dot (brand; `bg-text-muted` when muted), multiple keeps the spec pill. Count semantics unchanged (unread *threads*, mobile `TabNavigator` grammar). |
| `role="log"` + `aria-live="polite"` | **Confirmed + hardened.** The message scroller already carried `role="log"` (`ChatPanel.tsx:153`); added explicit `aria-live="polite"` so the contract survives role refactors. `arrivalAnnouncement` sr-only live region at `ChatPanel.tsx:250` already covers polite arrival announcements. |
| Requests/Spam two-tier | **Requests exists; Spam genuinely absent — not faked.** Requests tier is real: `requests` tab (`list/inboxListTypes.ts`), `RequestRow` with Accept/Decline wired to `liveConversationApi.acceptRequest/declineRequest` (backend `chat.ts:6892/6914`), focus-parking on row departure. **Backend exposes no spam tier** — `chat_conversation_user_state.request_status` is `pending|accepted|declined` only (`backend/api/src/routes/chat.ts` passim); 'spam' appears solely as a report reason. Per instructions: reported, not fabricated. |

## 3. Live / livehost fixes

| Item | Change |
|---|---|
| Duplicated SSE pumps | **`useLiveRealtimeChannel.ts`** — deleted the ~170-line hand-rolled pump; `live.session:{id}` now rides `useChatRealtime` (`topics` + `enabled` + `onEvent`/`onResync`). All event handling preserved verbatim (chat append, viewer count, session.ended → `setPlayback('ended')` + summary, kicked/muted/unmuted, lot invalidations). The old pump's `disposed` flag became a `sessionIdRef` guard so a resnapshot resolving after a session switch can't land on the wrong console. **`useHostChatModeration.ts`** — identical migration; `phaseRef` live-gate inside resnapshot preserved; backstage still subscribes (host admits pre-live). |
| Retry parity | The viewer's `attempt` bump previously force-reconnected its pump. The shared stream no-ops a same-topic re-subscribe, so a `resyncKey = attempt:myId` effect now fires `resnapshot()` on retry/identity transitions — same observable behaviour, less machinery. Mount pass skipped (history effect covers it). `useHostChatModeration`'s pump never depended on `attempt` — parity kept, no shim needed. |
| Uncleared timers | **`useCreateStreamWorkflow.ts:174`** — the fixture-path `window.setTimeout(…, 550)` (submit beat → setState + `router.push`) had no cleanup; now `scheduleTimeout` via the shared `useTimeoutRef` helper (unmount clears it). **`HostConsole.tsx:94`** — same fix for the 500ms go-live beat. Verified all other livehost timers already clear: `HostLiveRoom.tsx:79` (endTimer unmount cleanup), `HostChatPanel.tsx:67` (timers array), `ElapsedClock.tsx:16`, both intervals in `HostLiveRoom`, `useHostChatModeration` retry/poll (now gone/kept-clean), `LiveLotDock.tsx:55`, `useLivePresence.ts:59`, `useLiveChat.ts:118`, `LiveReactions` ambient tick. |
| Focus-ring | **Verified covered, no change.** The app convention is the global `:focus-visible` 2px brand ring (`app/globals.css:403-422`), which every livehost control inherits — all interactive elements are native `<button>`/`<Link>` (37 onClick sites audited). The only `outline-none`s are text inputs (re-covered by the explicit input rule at globals.css:415) and programmatic-focus overlay roots (intentional). The audit's "0 focus-ring" counted class strings, not realized behaviour. |
| Reduced-motion | **`LiveReactions.tsx`** — `useReducedMotion` gates the glyph spawn (tap still registers `sent` count) and skips the ambient interval; covers the in-app `reduce-motion` class the CSS media query can't reach. **`LiveBadge.tsx`** — ping span dropped under the same hook (now `'use client'`). |
| Stale comment | `useLiveLots.ts` header claimed "the web viewer has no realtime channel" — rewrote to document SSE-invalidation + poll-baseline split. |

## 4. Visualsearch — verdicts (no changes; all are sanctioned exclusions)

| Site | Verdict |
|---|---|
| `engine/imageDecode.ts:30` | `new Image()` constructor — canvas pixel source for feature extraction, not a rendered element. N/A. |
| `VisualSearchRegionPicker.tsx:155` | `imageUrl` is the upload's `blob:` object URL (`visual-search-queries.ts:424`); next/image can't take it, and the region overlay maps pointer fractions 1:1 onto the natural-aspect render. **Keep.** |
| `VisualSearchQueryPanel.tsx:57` | Same `blob:` `previewUrl` — display surface but an object-URL source. **Keep.** |

## 5. Noted, out of scope (for the orchestrator)

- **`header/CountBadge.tsx`** (layout, outside my badge-area ownership) always shows a numeral including "1" and caps at **"9+"** — conflicts with both the §35.6 spec and MobileTabBar's "99+". If the spec is meant to be chrome-wide, CountBadge needs the same single→dot + cap fix.
- **Inbox-row typing dots:** mobile `InboxConversationRow.tsx:269` shows TypingDots in a row while the peer types; web's `useInboxRealtime` drops `chat.typing.update` and rows never show it. Real parity gap, would need a typing-state store keyed by conversation id — flag if a future wave wants it.
- **Offers a11y / auctions error boundaries** (§2.8(D)(1), §2.4(D)(2)) — other owners in this wave.

## Files changed

- `web/src/theme/tokens.ts` — added `AVATAR_PALETTE` (mobile-approved hue ramp, system-owned)
- `web/src/components/inbox/GroupAvatarMosaic.tsx` — palette imported from tokens
- `web/src/components/inbox/ConversationRow.tsx` — single unread = bare dot
- `web/src/components/inbox/ChatPanel.tsx` — explicit `aria-live="polite"` on `role="log"`
- `web/src/components/layout/MobileTabBar.tsx` — badge spec (dot / 18px full-radius "99+" pill)
- `web/src/components/live/useLiveRealtimeChannel.ts` — pump → `useChatRealtime`
- `web/src/components/livehost/broadcast/useHostChatModeration.ts` — pump → `useChatRealtime`
- `web/src/components/live/useLiveLots.ts` — header comment correction
- `web/src/components/live/LiveReactions.tsx` — `useReducedMotion` spawn/ambient gate
- `web/src/components/live/LiveBadge.tsx` — ping gated by `useReducedMotion`
- `web/src/components/livehost/create/useCreateStreamWorkflow.ts` — `useTimeoutRef`
- `web/src/components/livehost/HostConsole.tsx` — `useTimeoutRef`
