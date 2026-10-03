# Wave 16 — F-inbox report (/inbox audit)

Scope: `web/src/app/inbox/**`, `web/src/components/inbox/**`. Research basis: Vinted messaging-UX critique (filter/sort conversations, labels, deals-vs-chatter, unread-first triage) + WhatsApp/Telegram list conventions (All/Unread filters, pin, context actions, archive).

## Audit result — what already existed (verified REAL)

The rail was already much further along than the brief assumed:

- **Conversation-list triage** — `list/inboxListTypes.ts` + `list/ConversationListTabs.tsx` + `list/useConversationListWorkflow.ts`: primary segment rail **All / Buying / Selling / Requests** (unread-count badges) plus a secondary chip rail **Unread / Groups / Muted / Archived** behind a funnel `IconButton`. Buying/Selling is backed by a real role linkage — `inboxModel.ts` `conversationRole()` resolves `c.listing.id`/`marketplace.itemId`/`listingId` for the marketplace signal and `marketplace.listingSellerId`/`ownerId` (live) or `listingById().sellerId` (fixture) for the seller seat; non-marketplace DMs correctly stay "general" and never claim a side.
- **Muted tab is real** — `useConversationPrefs.isMuted` resolves hydrated `inboxPrefs.muted` override → live `isMuted`; live writes POST/DELETE `/chat/conversations/:id/mute`, persisted in `chat_conversation_user_state.is_muted` (backend `routes/chat.ts` ~L1809, L1976). The shared `useConversations` reader (`lib/hooks/queries.ts` `applyMuteOverrides`) suppresses unread on muted threads while the row keeps the raw dimmed badge — the Muted tab filters the persisted state, not a session flag.
- **List-level actions exist and are all wired to real endpoints** — `ConversationRowMenu.tsx` (hover kebab + right-click context menu anchored at the pointer, full keyboard grammar, focus parking before row-unmounting actions): Pin ↔ `PATCH /pin` (chat.ts L6793), Mute ↔ `/mute` POST/DELETE (L6717/6736), Mark read/unread ↔ `POST /read` + `PATCH /unread` (L6816) with optimistic cache + revert, Archive ↔ `/archive` POST/DELETE (L6755/6774), Delete ↔ `DELETE /chat/conversations/:id?scope=me` via `useConversationAdmin`. All writes go through `useConversationPrefs`/`liveConversationApi` with optimistic apply + revert-on-failure + toast.
- **Request rows** already show listing context (`RequestRow.tsx` L62-66, `c.listing.title`) with Accept/Decline/Block, wired to `/accept` + `/decline` (L6867/6886) live.
- **Long-list performance** — no defects found. `ConversationRowItem`/`RequestRow` are `memo`'d with field-level comparators (realtime merges keep untouched row references); every row carries `content-visibility: auto` + `containIntrinsicSize` (72px rows / 148px requests) as cheap windowing; stable `key={c.id}`; the hover kebab is absolutely positioned `opacity` only — zero reflow on hover; roving-arrow keyboard nav on the list (`onListKeyDown`) queries rows, no per-row handlers.

## Changes made

### 1. Filter state ↔ URL two-way sync — `ConversationList.tsx`

`TabFromUrl` (read-only `?tab=` deep link) → `TabUrlSync`. The surface already used the `searchParams` pattern one way; now a tab change `router.replace`s `?tab=` back into the URL (`scroll: false`), so an Unread/Buying/Muted view survives reload, share, and Back. `all` stays param-free. Implementation detail: a `lastParam` ref makes the param authoritative only on the transition where *it* changed — deep links can't be clobbered by the write-back effect in the same commit, and a user-initiated tab change is never reverted by the stale param it's replacing. Still isolated under `<Suspense>` so the read never deopts the pane. Works on `/inbox`, `/inbox/[id]`, and `/inbox/[id]/info` (all mount `ConversationListPane`; `usePathname` keeps the write on the current route).

### 2. Deal visibility chip — `ConversationRow.tsx`

Compact listing-context chip on the preview line (the slot mobile gives `commerceStatusLabel`, between preview and unread badge): `{title}` clamped + `· {price}` — or `· Sold` when `c.listing.isSold` (a sold listing's price is stale). `h-[18px]` matches the unread badge so the row height never shifts; `max-w-[8rem]` + clamp keeps the preview dominant. Reads only the `Conversation.listing` contract field — absent on non-marketplace threads, nothing fabricated. Row `aria-label` gains "about {title}".

## Verified

- `npx tsc --noEmit` (from `web/`): clean, no output.
- `npx eslint src/components/inbox/ConversationList.tsx src/components/inbox/ConversationRow.tsx`: clean.

## Honest limitations

- **Live mode drops the listing context at the mapper.** `mapApiConversationToWeb` (`web/src/lib/api/mappers.ts` L948) does not map `context`, and `attachMarketplaceMeta` (`web/src/lib/api/services/chat.ts` L53) keeps only `itemId/ownerId/listingId/listingSellerId`. The backend serializes a rich per-conversation `context` block — `listing {id,title,price,currency,imageUrl,status,condition,sellerId}` + `offer {status,amount,expiresAt}` + `order {status,totalAmount}` + `protection` (chat.ts L333-388, L1988). Result: in live mode `c.listing` is undefined → the new chip, the 40px context thumb, and listing-title search all silently no-op; fixture mode demonstrates the full behavior. See Integration requests.
- **No commerce-status badge.** Mobile derives "Offer pending"/"Paid"/"Shipped" from `context.offer`/`context.order` (`deriveInboxCommerceBadge`, `frontend/src/utils/conversationClassification.ts` L149). The web `Conversation` contract has no offer/order thread state and fixtures don't carry one — fabricating it would violate honest-data. Once `context` is mapped (below), porting that badge grammar into the same chip slot is a ~20-line change.
- No listing-scoped inbox filter (`?listingId=`) — mobile supports it (ManageListing → Questions); web has no entry point that links it, so nothing was wired.

## Integration requests (shared/out-of-scope files — not edited)

1. `web/src/lib/api/services/chat.ts` + `web/src/lib/api/mappers.ts`: in `attachMarketplaceMeta` (or `mapApiConversationToWeb`), map the live `context.listing` projection onto `Conversation.listing` — `{id, title, price, image: imageUrl, isSold: status === 'sold', sellerId}` — and optionally expose `context.offer.status`/`context.order.status` (e.g. on the `marketplace` meta bag) for the mobile-parity commerce badge. Unlocks the row chip, thumb, and listing-title search in live mode with zero UI changes.
