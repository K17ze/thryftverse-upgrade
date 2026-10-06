# W29-T2 — IconButton API holes + circular-button clone migration (P1)

## Problem
~28 hand-rolled `pressable … h-11 w-11 rounded-full` circular icon buttons bypass `ui/IconButton` (`web/src/components/ui/IconButton.tsx`). The API holes that drive the clones: (a) no `href`/Link rendering, (b) no filled on-media variant (clones use `bg-overlay` filled circles on bare media).

Current IconButton props: `name`, `filled` (glyph fill), `size`, `onMedia` (transparent + `drop-scrim`), `contained` (bg-surface-alt), standard button attrs. 44px hit / 20-24px glyph / transparent default is the locked grammar.

## Required changes
1. Extend `IconButton`:
   - `href?: string` → render `next/link` (`<Link>`) with identical className/aria contract; keep `type="button"` only on the button branch.
   - `variant="media"` (name it honestly — e.g. `onMediaFilled` or a `variant` prop; pick a name that reads as one axis with `onMedia`/`contained` — do NOT create three booleans that conflict): filled `bg-overlay` circle for controls sitting on bare media (media-contrast fill is an allowed grammar per DESIGN-SYSTEM.md "media contrast"). Guard conflicting props (`onMedia` + filled variant) by making them mutually exclusive states, not independent flags.
   - Preserve: 44px target, `disabled` opacity, `pressable`, `aria-label` contract, forwardRef (or equivalent for Link — anchor ref).
2. Migrate the clone sites to IconButton, choosing the right variant per surface:
   - `web/src/app/explore/page.tsx:210`
   - `web/src/app/notifications/page.tsx:233`
   - `web/src/app/poster/[id]/PosterClient.tsx:61,71`
   - `web/src/app/poster/highlight/[id]/page.tsx:209,219`
   - `web/src/components/create/MediaField.tsx:218`
   - `web/src/components/livehost/HostLiveRoom.tsx:94`, `HostScheduledRoom.tsx:34`, `HostBroadcastRoom.tsx:157`, `room/HostBroadcastBackstage.tsx:34,82`
   - `web/src/components/profile/hero/ProfileCoverBand.tsx:36,113,175`
   - `web/src/components/inbox/list/RequestRow.tsx:74`
   - `web/src/components/search/client/SearchHeaderBar.tsx:83`
   - `web/src/components/layout/header/HeaderSearchForm.tsx:207`
   - Find any others (`grep -rn "h-11 w-11\|h-10 w-10" web/src/components web/src/app` — circular icon-sized button clones; migrate only icon-only circular controls, not legitimate bespoke UI).
3. Send-grammar convergence (audit finding F3): `components/poster/viewer/PosterBottomScrim.tsx:~74` uses a filled `bg-overlay` send circle inside a bottom scrim; `components/live/LiveChatRail.tsx:~112` uses a transparent target. RULING: inside a scrim region the control is transparent + `drop-scrim` (onMedia grammar) — convert PosterBottomScrim's send to match LiveChatRail. Filled `bg-overlay` circles are only for controls directly on bare media.
4. Do NOT touch `components/wallet/exchange/ExchangeFormSection.tsx` — owned by another track.

## Ownership
`ui/IconButton.tsx` + the listed clone files only.

## Verify
`cd web && npx tsc --noEmit` clean; `npx eslint` on touched files clean; `node scripts/anti-patterns.mjs` 0 violations. Keyboard: Link-rendered IconButton is focusable/activatable identically.

## Report
Write `.flagship/wave29/T2-report.md` via heredoc. Return ≤10 lines.
