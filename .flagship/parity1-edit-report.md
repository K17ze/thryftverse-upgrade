# Parity-1 — /profile/edit rebuild (web ↔ native EditProfileScreen)

**Status:** Done. `tsc --noEmit` clean, `eslint --quiet` clean on all touched files.

## What shipped

`web/src/app/profile/edit/page.tsx` was rewritten from the old 318-line
data-URL page (which the live backend rejected with 422 MEDIA_NOT_OWNED)
into the mobile-parity editor, orchestrating the prior agent's components
plus four new slice-local pieces.

### Section/field coverage (mobile checklist)

| Mobile | Web |
|---|---|
| Name ≤120 required | `pf-name`, SellField `required`+done-check, `Enter your name.` |
| Username ≤32 + live availability | `useUsernameAvailability` — 400ms debounce, sane-format gate (`^[a-z0-9_.]{3,32}$`), skip-when-unchanged, abort+seq latest-wins; checking/available/taken hint+error; PATCH 409 `USERNAME_TAKEN` → forceTaken + inline error + focus |
| Pronouns ≤60 | ✓ |
| Bio ≤500 + counter | counter inside field surface, `tabular-nums`, danger ≥90% (was 160) |
| Location ≤120 | ✓ |
| Website ≤255 URL-validated | mobile `validateWebsite` ported verbatim, blur + save |
| Gender picker | `GenderPicker` (Sheet) — 5 presets, Custom reveals ≤80 free-text; blank custom blocks save with `saveError` |
| isAiCreator toggle | `Switch` (role=switch) under Creator disclosure |
| Avatar 1:1 + cover ~3:1 | `MediaSection` — camera badges, real byte progress via XHR (`uploadMediaFile` presign→PUT→finalize), indeterminate when total null, failed-row Retry/Discard, Remove → `avatar:null`/`coverPhoto:null` PATCH |
| Storefront section | live-only `ShopSection` + `useStorefrontFields`: skeletons while loading, error+Retry, disabled while saving, whole-policies-bag PUT under `If-Match`; 409 `STALE_REVISION` → reload + "reloaded, save again" |
| Unsaved-changes guard | `UnsavedChangesSheet` (discard/stay) on back, View-profile, Cancel; `beforeunload` for hard nav; saving/uploading → "wait" toast |
| `?focus=avatar\|cover` | auto-clicks the matching hidden input after seed |
| Save order | `commitMedia()` → `updateMyProfile` (only-changed fields + `avatarAssetId`/`coverAssetId`/null) → `updateMyStorefront` (only when shop dirty) → `refreshSession()` |

Save disabled until dirty (mobile header-save greys the same way). Fixture
mode keeps the persisted-overlay write; removed photos persist as a 1px
transparent data-URL since the overlay has no PATCH-null channel.

## Files touched

**Owned slice:**
- `web/src/app/profile/edit/page.tsx` — full rewrite (orchestrator, ~560 lines incl. skeleton/Suspense wrapper)
- `web/src/components/profile/edit/useUsernameAvailability.ts` — new
- `web/src/components/profile/edit/useStorefrontFields.ts` — new
- `web/src/components/profile/edit/ShopSection.tsx` — new
- `web/src/components/profile/edit/UnsavedChangesSheet.tsx` — new
- Prior agent's `useEditProfileMedia.ts`, `MediaSection.tsx`, `GenderPicker.tsx` — used as-is, unmodified

**Additive contract plumbing (outside owned slice — see concerns):**
- `web/src/lib/contracts/domain.ts` — `User` += optional `gender`, `isAiCreator` (`displayName` already existed)
- `web/src/lib/api/mappers.ts` — `ProfileUserApi` += `gender?`, `isAiCreator?`; `PublicProfileAggregateApi.user` += `isAiCreator?`; `mapProfileUserToUser` now maps `displayName`/`gender`/`isAiCreator`, `mapPublicProfileToUser` maps `isAiCreator` (backend emits all of these; the mapper was dropping them)
- `web/src/lib/store/profileEdit.ts` — `ProfileOverlay` += `displayName`, `gender`, `isAiCreator` (flows through the existing spread merge; `saveOverlay` unchanged)

## Verify

- `npx tsc --noEmit` — clean (0 errors)
- `npx eslint --quiet` on page.tsx, components/profile/edit/**, mappers.ts, domain.ts, profileEdit.ts — clean (1 `react/no-unescaped-entities` fixed during dev)

## Concerns / notes for parent

1. **Shared-file edits.** The task said services/** is read-only and didn't
   forbid other lib files; the read side genuinely lacked
   displayName/gender/isAiCreator (fetchMe's mapper dropped them), so the
   three additive field additions above were the source-of-truth fix. All
   optional/additive — no existing surface reads them. If the parent wants
   strict slice isolation, the alternative is a page-local GET /users/me
   seed; the mapper path is cleaner (no extra request, refreshSession
   re-seeds correctly).
2. **Browser-back guard.** In-page exits (back, View profile, Cancel) +
   `beforeunload` are covered. A raw SPA browser-back while dirty is not
   intercepted (App Router has no preventRemove equivalent; a
   history-trap would fight the router). Mobile parity gap, documented.
3. **Fixture media removal** uses a transparent-pixel sentinel — the
   overlay store can't express "cleared". Visually honest (blank avatar),
   not a real field null.
4. **Mobile-only extras intentionally omitted:** Security/Account nav
   rows (live under /settings on web), Email/Email-verification are
   read-only rows (account contact edits live in settings → Personal
   info), cover-video picking (not supported end-to-end on mobile either).
5. `saveProfileLive`/`ProfileLivePatch` in profileEdit.ts is now unused
   by this page (it can't carry asset ids); left in place — small dead
   helper, removal optional.
