# Wave 34 — H-2 report: Seller UX hardening (live-seller P1s)

**Scope:** three P1 gaps from `.flagship/wave33/H-report.md` — one-tap
end-stream, missing host chat composer, palette-only "Go live" entry.
No backend changes; no new endpoints; only verified contracts reused.
Nothing committed.

---

## 1. End-stream confirmation

**What changed**
- `LiveSellerLivePhase` — the header "End" no longer ends directly; it
  calls the new `onRequestEndStream` prop (`LiveSellerLivePhase.tsx:220`).
- `LiveSellerLotPanel` — its `onEndStream` prop is renamed `onRequestEnd`
  (the all-done "End stream" button) so the contract states what it does.
- `LiveStreamSellerScreen` — owns `endConfirmVisible` + renders the shared
  `ConfirmationSheet` (`variant="danger"`, `busy={broadcast.endingStream}`)
  as a sibling of the live phase inside a `flex:1` wrapper (the engine is
  `BottomSheet` — `absoluteFill`, so the parent must fill the screen).
  Every end affordance routes through `requestEndStream`; the confirm
  action closes the sheet and calls `broadcast.handleEndStream` — the
  in-flight state then lives where it already did (header spinner +
  `endError` on failure).

**Reuse vs new:** reused `components/ConfirmationSheet.tsx` — the
codebase's existing destructive-confirm primitive (`transaction` sheet
variant, danger AppButton, busy-lock semantics). No new sheet.

**Copy + why it's true** (`liveEnd.*` keys in `i18n/index.ts`):
- Title: *"End stream?"*
- Body: *"Viewers will be told the stream has ended. Lots that haven't
  sold stay unsold — no more bids can be placed."*
- Confirm: *"End stream"* · Cancel: *"Keep streaming"*

Verified against `backend/api/src/routes/streaming.ts` (read-only):
- `POST /streaming/sessions/:roomId/end` (`:852`) ends the provider room
  and publishes `live.session.ended` on the session topic (`:887`) — the
  viewer session hook transitions to `connectionState === 'ended'`, so
  "viewers will be told" is real, not aspirational.
- The route never mutates `live_lots`/listings — no sale, no state flip;
  any post-end bid is rejected with `STREAM_NOT_LIVE` 409 (`:1793`), so
  "lots that haven't sold stay unsold" is exact. Nothing was promised
  about listing state because nothing changes it.

## 2. Host chat composer

**What changed**
- `LiveSellerLivePhase` renders `LiveChatComposer` under the chat list
  (`:313`), driven by the shared `useLiveChatComposer` hook — the exact
  viewer send path: `sendStreamChatMessage(sessionId, text)` →
  `POST /streaming/sessions/:id/chat`. Host messages land in the list via
  the existing `subscribeToChat` subscription (no local append).
- Seller identity: verified server-side — the chat route sets
  `is_seller = isHost` (`streaming.ts:1296`), and the viewer's
  `LiveChatList` already renders the "Seller ·" mark for `isSeller`
  rows. Nothing fabricated.
- `FlagshipScreen keyboardAvoiding` is now set on the live phase so the
  composer lifts with the keyboard (`KeyboardStickyView`).

**Reuse vs new:**
- `LiveChatComposer` gained two props instead of being forked:
  `surface: 'scrim' | 'canvas'` (default `'scrim'` — unchanged viewer
  palette) and `placeholder?: string`. `'canvas'` maps the field text,
  underline, placeholder and send glyph onto the standard canvas tokens —
  the host console is a light surface, not the dark stage overlay.
- `useLiveChatComposer` unchanged in shape; one honesty fix that benefits
  both sides: the backend wrapper resolves `{ success: false }` rather
  than throwing, so a rejected send previously vanished silently — it now
  shows the `toast.couldNotSend` error.
- New i18n key: `liveChat.hostPlaceholder` = *"Message your viewers"*.

## 3. "Go live" discoverability

**What changed**
- `LiveShoppingHomeScreen` header gained a `rightAction`: a text "Go
  live" — transparent 44pt hit area, `TypographyV2.bodyStrong`, brand
  colour (same grammar as the seller phase's header text actions).
  Pressing navigates `LiveStreamSeller` (route params `{ sessionId:
  undefined }` — setup phase, not resume).
- **Role gate:** `useStore(s => s.currentUser?.role)` — renders only for
  `seller`/`admin`. This is the cheap real gate, not cosmetic:
  `POST /streaming/sessions` returns 403 "seller role required" for other
  roles (`streaming.ts:754`), so showing it to a 'user' would land them on
  a setup screen that fails at go-live. `currentUser.role` is populated
  from auth + `fetchMyProfile` (`useStore.ts:871`).
- i18n: `liveShopping.header.goLive` / `goLiveA11y` added to `en.json`
  (non-English locales fall back via `fallbackLng: 'en'`).

---

## Files touched (frontend only)

| File | Change |
|---|---|
| `components/livestream/LiveSellerLivePhase.tsx` | `onRequestEndStream` prop; composer + `keyboardAvoiding` |
| `components/livestream/LiveSellerLotPanel.tsx` | prop `onEndStream` → `onRequestEnd` |
| `components/livestream/LiveChatComposer.tsx` | `surface` + `placeholder` props |
| `hooks/livestream/useLiveChatComposer.ts` | error toast on `success:false` |
| `screens/LiveStreamSellerScreen.tsx` | owns `ConfirmationSheet`; wires both request paths |
| `screens/LiveShoppingHomeScreen.tsx` | role-gated "Go live" header action |
| `i18n/index.ts` | `liveEnd.*`, `liveChat.hostPlaceholder` keys |
| `i18n/locales/en.json` | `liveShopping.header.goLive`, `goLiveA11y` |
| `__tests__/sellerLiveUxHardening.test.tsx` | **new** — 12 tests |
| `__tests__/sellerBroadcastBidTelemetry.test.tsx` | prop rename only |

## Verification

- `npx tsc --noEmit` — **clean** (exit 0, full project).
- `npx eslint` on all touched files — **0 errors**; warnings are the
  codebase's standing `i18next/no-literal-string` / a11y-hint noise, same
  density as untouched neighbours.
- `npx vitest run` on livestream suites — **30/30 pass**
  (`sellerLiveUxHardening` 12, `sellerBroadcastBidTelemetry` 11,
  `liveStreamReplayRace` 4, `liveStreamSessionResnapshot` 3).
- Test coverage pins: first-tap End does not end (header + lot panel
  paths), confirm is the only end path, cancel keeps streaming, composer
  renders on canvas surface and sends via the shared hook,
  `useLiveChatComposer` posts `sendStreamChatMessage(sessionId, text)`,
  `success:false` toasts, scrim palette unchanged, "Go live" visible for
  seller/admin → navigates, hidden for `user`.

## Gaps left / notes

- The moderation actions on viewer rows still use `Alert.alert`
  (pre-existing pattern in this file — only the destructive end action
  moved to the sheet grammar per scope).
- The seller chat list doesn't render the "Seller" mark on the host's own
  rows (viewers see it — the mark exists for the audience, not the host).
- `role === 'user'` accounts can't reach the console at all now — correct
  per the backend 403, but there's no "become a seller" path surfaced; if
  product wants one, that needs a real seller-onboarding route, not a
  link into a 403.
- Composer `muted` prop unused on host (hosts can't be muted).
- No simulator run — visual/interaction verification is tsc + eslint +
  renderer tests only.
