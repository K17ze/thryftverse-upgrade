# E — Inbox per-row typing parity + conversation-list depth

Status: DONE
Scope owned: `web/src/components/inbox/**`, new `web/src/lib/hooks/inbox-typing.ts`. **Zero changes to `chat-realtime.ts`** — none were required (see event-shape finding).

## Event-shape finding (the contract question)

`chat.typing.update` **does carry `conversationId`** — verified end-to-end:

- Backend publishes on `topic: chat.conversation:{conversationId}` with `payload: { conversationId, userId, isTyping }` and `excludeUserIds: [restricted…, actorUserId]` — `backend/api/src/routes/chat.ts:4181-4192`.
- Mobile contract `ChatTypingUpdatePayload` types all three fields — `frontend/src/services/realtimeClient.ts:196-200`.
- Web envelope carries `topic` + `payload`; `useConversationRealtime` already consumes `payload.conversationId`/`userId`/`isTyping` — `web/src/lib/hooks/chat-realtime.ts:599-602`.

**The stream already multiplexes typing globally.** `useInboxRealtime` subscribes `chat.conversation:{id}` for up to 40 loaded rows (`chat-realtime.ts:844,863-865`), so typing frames for every listed conversation already arrive on the shared connection — they were just dropped by the inbox switch's `default` case (`chat-realtime.ts:992-1001`, regex excludes `chat.typing.*`). Nothing was contract-blocked; per-row typing is fully truthful.

## What shipped

### 1. `web/src/lib/hooks/inbox-typing.ts` (NEW, 185 lines)

Faithful port of the mobile inbox-wide typing map (`realtimeClient.ts:602-725`):

- Module-level `Map<conversationId, Set<userId>>` + listener set + per-`(conversation,user)` 4s auto-expiry timers — the thread's staleness rule, so a missed `isTyping=false` can't stick.
- `useConversationTyping(conversationId)` — `useSyncExternalStore` reader; re-filters self at snapshot time (belt-filter for self-echoes that beat identity hydration); `getServerSnapshot` → `false` (live-only ephemera, hydration-safe).
- `useInboxTypingEvents()` — feeder hook; subscribes the *same* capped topic set (`INBOX_TOPIC_CAP = 40`) via `useChatRealtime`. The shared stream manager dedupes the union, so this second subscriber adds **no connection and no new topics** — exactly how mobile's copy "subscribes its own copy so it works even when mounted alone". Derives the row id from `event.topic` (subscription-scoped truth), drops frames whose `payload.conversationId` disagrees, belt-filters `userId === viewerId`, and clears the whole map on `onResync` + on disable (logout/guest flip).

### 2. `web/src/components/inbox/InboxSplitView.tsx`

Mounts `useInboxTypingEvents()` beside the existing `useInboxRealtime(openId)` — the single mount point covering both `/inbox` and `/inbox/[id]` (mirrors mobile mounting it inside its `useInboxRealtime` composite, `frontend/src/hooks/inbox/useInboxRealtime.ts:98`).

### 3. `web/src/components/inbox/ConversationRow.tsx`

- `useConversationTyping(c.id)` read inside the row — re-renders the row alone through the memoized `ConversationRowItem` boundary (external store, not props).
- When typing: three phase-offset dots (5px, `bg-brand`, 3px gap, 0/200/400ms `animate-pulse` stagger — the mobile `TypingDots` spec, `InboxConversationRow.tsx:70-113,267-270`) replace the preview in the same bottom-line slot — after member count / Draft label / delivery glyph, before commerce chip and unread badge, exactly the mobile order.
- Dots wrap holds `h-5` (20px = `text-body` line-height) so the row never jiggles — mobile gives the wrap the preview's lineHeight for the same reason.
- Aria: row `aria-label` gains `'typing…'` in place of the preview text (mobile puts `'typing...'` in its `accessibilityParts`, line 199); dots are `aria-hidden` since the link label already announces it.
- Reduced motion: global `prefers-reduced-motion` squash (`globals.css:500-515`) renders the pulse static — same net behaviour as mobile's static-dots fallback; no `useReducedMotion` needed for CSS-driven dots (matches the existing thread indicator's approach).

## Row-depth audit (item 3)

- **Unread badge** — live and correct: bare dot for a single unread, 18px pill for ≥2, `99+` cap, muted threads dimmed; suppressed under `Draft` — all mobile parity (`ConversationRow.tsx:248-275`).
- **Preview truncation** — `clamp-1` single-line = mobile `numberOfLines={1}`; per-kind preview grammar in `inboxModel.ts:lastMessagePreview` already mirrors mobile (tombstone / offer / media / sender-handle prefixes).
- **Timestamp** — `formatInboxTimestamp` compact grammar (`now`/`Nm`/`Nh`/`Yesterday`/`Nd`/short date, UTC day math) — verified mirror of mobile's util.
- **Presence dot** — already live on DMs via `c.isOnline` (contract `domain.ts:436`), 12px success dot with background ring; groups correctly omit it (no presence contract for groups).

## Intentional non-changes

- `chat-realtime.ts` untouched — the second-subscriber design needs no core change; `useInboxRealtime`'s `default` case already ignores `chat.typing.update` safely.
- `RequestRow` gets no typing dots — mobile request rows don't show typing either (`InboxRow.tsx` requestRow branch).
- The open conversation's row still shows dots when the peer types — truthful (they are typing), matches mobile where the row reflects real state.

## Verification

- `npx tsc --noEmit` → exit 0
- `npx eslint` on the three touched files → exit 0, clean

## Integration notes for orchestrator

- No backend gap — the SSE contract already carried everything needed.
- If a future wave lifts `INBOX_TOPIC_CAP`, mirror it in `inbox-typing.ts` (local copy, deliberately not exported from chat-realtime.ts).
- Guests/fixture mode show no dots — no fabricated state anywhere.
