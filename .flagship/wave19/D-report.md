# Wave 19 — Task D report: platform-level residuals (waves 17–18 deferrals)

Status: **DONE**
Verify: `npx tsc --noEmit` → **exit 0** (covers `next.config.ts` — it's inside
the `**/*.ts` include; `images.formats: ImageFormat[]` type-checks).
`npx eslint` on all 16 touched files → **clean, zero output**. `next build`
not run per brief (additive config; also the known `.next` corruption).

---

## 1. `images.formats` — DONE

`web/next.config.ts:97` — added `formats: ['image/avif', 'image/webp']` to
`images`. Next negotiates on the request `Accept` header, first-listed wins:
avif-capable clients (Chrome/FF/Safari 16.4+) get avif, the rest get webp —
never a larger asset than today (default was `['image/webp']`).

Downstream-assumption audit (confirmed safe):

- `components/ui/AppImage.tsx` — remote URIs go through `next/image` (the
  optimizer picks the negotiated format); `blob:`/`data:` picks bypass it
  entirely via the `local` branch — unaffected.
- Canvas/decode paths never touch `/_next/image` URLs:
  `visualsearch/engine/imageDecode.ts` (`createImageBitmap` on the user's
  `File`), `lib/utils/media.ts` (`createImageBitmap`/`img.decode` on
  `Blob`), `lib/media/imageEdit.ts`, `useEditProfileMedia.ts`, and the
  `drawImage(video, …)` frames in `VisualSearchCamera`/`media.ts` all
  operate on File/Blob/getUserMedia sources, not optimizer output.
- `qualities: [75, 80, 90]` already covers every `quality` prop passed.

## 2. Sheet `maxWidth` — DONE (default → token)

Audited all 92 `<Sheet` call sites:

- **~80 pass explicit `maxWidth`:** 400×8, 420×12, 440×26, 480×19, 500×1,
  520×2, 560×9, 640×4, 720×1, 760×1, 900×1 — deliberate per-content
  choices (report flows/command palette at 560, camera/import pickers at
  640, photo editor 720, moodboard compare 760, collection rail 900).
  Left untouched.
- **12 inherit the default** — every one is form/confirm/filter content,
  none authored around 560px: `SendComposer` (Review transfer),
  `SizeGuideSheet`, quick-replies page ×2 (delete confirm + editor),
  `AddPaymentSheets` ×3 (delivery address + 2 card forms),
  `BeneficiariesSection` (New recipient), `OrdersFilterSheet`,
  `AddLotSheet`, `TagSheet`, `StorefrontRollbackSheet`.

Change: `Sheet.tsx` now defaults `maxWidth` to **`Container.sheet` (520)**
imported from `@/theme/tokens` — the literal constant `globals.css`'s
`--container-sheet` is generated from, so the default and the token share
one source and can't drift. Prop JSDoc documents the default and the
non-token overrides. The 12 inheriting sites narrow 560→520 on `sm+`
only (mobile is full-bleed either way); nothing in them measured against
560. Deliberate 560 call sites keep 560 — the split is real (token for
unopinionated sheets, explicit px where content needs it) and now
documented at the prop.

## 3. `INBOX_TOPIC_CAP` — DONE (single source)

- `chat-realtime.ts:850` — `const INBOX_TOPIC_CAP` → `export const`,
  comment updated to state it owns the cap for both consumers.
- `inbox-typing.ts` — local copy deleted; imports it alongside
  `useChatRealtime`. The mirror-drift risk is gone: if the cap moves,
  the typing subscription's topic set stays identical to the inbox's
  (which is what makes it free on the shared stream union).

## 4. Cross-tab sync — DONE

New **`src/lib/store/crossTabSync.ts`** — the useStore storage-event
grammar extracted into `syncStoreAcrossTabs({ store, key?, onCleared? })`
so ~10 stores share one implementation instead of drifting on
key-matching/reset semantics. Semantics preserved: match on the persist
key (or `key === null` for `localStorage.clear()`), `newValue == null` →
reset (default: `setState(getInitialState(), true)` — the exact snapshot
a cold load after the wipe would produce; rehydrate alone is a no-op on a
missing key), else `persist.rehydrate()` which merges only partialized
slices (runtime flags like `syncError`/`stale`/hydration guards survive).

| Store | Applied | Notes |
|---|---|---|
| useStore (bag/wishlist/saved/likedLooks) | refactored onto helper | `onCleared` keeps the wave-18 carve-out — `hasSeenOnboarding` (device flag) survives an account wipe |
| follows | ✓ | toggle-follow propagates across tabs |
| settingsPrefs | ✓ | notif matrix/privacy/security/accessibility flags converge |
| recentlyViewed | ✓ | Recently-viewed module reflects views from any tab |
| inboxPrefs | ✓ | mute/archive/pin/request overrides stay mirrored |
| coownWatchlist | ✓ | star toggles propagate; hydration guards survive merge |
| profileEdit (profile-overlay) | ✓ | overlay lands on other tabs' self-facing surfaces |
| savedSearches | ✓ | **account-scoped key** — `key` override resolves `scopedKey(name)` at event time, so two tabs on the same account sync and a different-account tab correctly sees nothing |
| density / accent / locale | ✓ | outside `lib/store` but explicitly listed; PlatformRuntime re-mirrors `data-density`/`data-accent`/`lang`/`dir` on the rehydrate render |

Skipped (session-scoped or write-war risk — honest audit, no change):

- `notificationCursor` — a per-device read cursor; syncing would fight the
  badge-computation cadence, not fix a visible divergence.
- `chatPrefs`, `aiPrefs`, `quickReplies`, `collectionEdits`, `coownVotes`,
  `moodboards`, `moodboardCollab`, `outfits`, `posterArchive`,
  `userPaymentData` — not in the audit list; several are candidates
  (quickReplies/outfits/moodboards are account content), flagged below as
  a follow-up rather than expanded unilaterally (other wave-19 agents own
  adjacent files).

Known ceiling (same as the wave-18 pattern): last-writer-wins — a
rehydrate can land over a sibling tab's in-flight optimistic toggle;
the server-write revert grammar already owns that reconciliation.

## 5. Arbitrary `[820px]`/`[860px]`/`[640px]` clusters — RESOLVED ELSEWHERE, no tokens needed

The wave-18 C report kept these as arbitrary sub-clusters, but **they no
longer exist in source**: an exhaustive `-\[Npx\]` sweep over
`web/src/**/*.{ts,tsx,css}` finds zero arbitrary dimension utilities
except `w-[5px]`/`h-[5px]` (component geometry). The 43 remaining
`640px` hits are all `sizes=` media-query hints (the real `sm`
breakpoint) and unsplash URL params — not layout caps. They were
migrated by the uncommitted wave work already in the tree
(`git log -S` shows the tokenize commit plus later passes). **No new
`--container-*` tokens added** — adding one for a cluster that doesn't
exist would be a lie. `globals.css` untouched.

---

## Files changed

- `web/next.config.ts` — `images.formats` added (+5 lines comment).
- `web/src/components/ui/Sheet.tsx` — `Container` import, default →
  `Container.sheet` (520), prop JSDoc documents the token + overrides.
- `web/src/lib/hooks/chat-realtime.ts` — `INBOX_TOPIC_CAP` exported.
- `web/src/lib/hooks/inbox-typing.ts` — imports the cap; local copy gone.
- `web/src/lib/store/crossTabSync.ts` — **new**, the shared listener.
- `web/src/lib/store/useStore.ts` — inline listener → helper (identical
  semantics via `onCleared`).
- `web/src/lib/store/{follows,recentlyViewed,inboxPrefs,coownWatchlist,profileEdit,savedSearches,settingsPrefs}.ts` — `syncStoreAcrossTabs` wired.
- `web/src/lib/{density/useDensity,accent/useAccent,i18n/useLocale}.ts` — same.

## Integration requests / notes for orchestrator

- **Follow-up candidate:** extend `syncStoreAcrossTabs` to the remaining
  account-owned stores (quickReplies, outfits, moodboards,
  moodboardCollab, collectionEdits, chatPrefs, aiPrefs, coownVotes) once
  their owning agents' work lands — the helper makes each a one-liner.
- `Sheet.tsx` working copy already differed from HEAD before my edits
  (`outline-none` removed from the dialog className by an earlier
  in-flight change) — left as found, not mine to adjudicate.
- Sheet default change is visually additive-safe: only the 12 inheriting
  sites move (560→520, desktop only); every explicit width is untouched.
