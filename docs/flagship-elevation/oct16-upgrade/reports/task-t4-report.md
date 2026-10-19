# Task T4 — R7 (P1): Seller Hub resource requests can commit stale results

## Finding (verified)

Pre-fix `SellerHubScreen.tsx` wrote five resources (selling orders, own
listings, daily breakdown, seller standards, hub overview + import batches)
through independent `useState` setters while mount/focus/refresh loads could
overlap. The only guard was a `mounted` flag wrapping `setIsLoading` — every
result commit was unprotected, so an earlier-issued response could overwrite a
newer one, and an account-A response could commit after the account switched
to B. A failed refresh also blanked its rail instead of retaining last-good
data.

## What changed

### `frontend/src/hooks/useSellerHubResources.ts` (new — owns every hub load)

- `useGuardedResource<T>` — one per rail (orders, listings, daily, standards).
  Every issued load stamps `{key, seq}` where `key` is the account identity
  (`currentUser.id`) read live from the stamp ref and `seq` is a monotonic
  per-resource sequence. A response commits only while
  `mounted && ref.key === key && ref.seq === seq`, so:
  - an earlier-issued response resolving after a newer load is discarded;
  - an account-A response can never commit after the identity moved to B;
  - writes landing after unmount are dropped.
  This is the same identity-epoch discipline as `useForYouFeed` (FRESH-02),
  applied per-resource instead of per-page.
- Identity-change effect is the ONLY place committed data is cleared: it
  bumps the sequence (retiring all in-flight stamps) and resets
  data/status. It is declared inside the hook so it runs before the screen's
  load effect on an identity render.
- Failure semantics: `issue()` never rejects — a rejection flips only the
  status to `'failed'` and retains `data`, so a failed refresh degrades to an
  inline `SyncRetryBanner` over the stale rail instead of blanking it. Status
  (`'loading' | 'ready' | 'failed'`) replaces the overloaded `data === null`
  signal so "empty because failed" and "empty because still loading" are
  distinguishable in the modules.
- The overview channel commits `overview` + `importBatches` + `importError` +
  `loadError` together, so it carries its own `hubReqRef` stamp with the same
  `{key, seq}` rule. `fetchImportBatches` failures degrade to `importError`
  (inline banner), never a hub error.
- Exposes `loadAll` plus per-resource `loadOrders` / `loadOwnListings` /
  `loadDailyPoints` / `loadStandards` so each retry banner is scoped to the
  failed resource — no hub reload fan-out.

### `frontend/src/screens/SellerHubScreen.tsx` (orchestrator only)

- All resource state consumed from `useSellerHubResources()`. Audit of every
  remaining setter: only `setIsLoading` / `setIsRefreshing` (pure UI flags)
  exist — no resource data commits outside the guard.
- Retry paths (`retryInitialLoad`, `onRefresh`, focus revalidation via
  `loadRef.current()`, every `SyncRetryBanner.onRetry`) call the hook's
  loaders, which stamp against the live identity — a retry after an account
  switch issues under the new `userId`.
- Gate contract preserved: `isLoading` → loading phase; `loadError && !overview`
  → error phase; `!overview` → empty. With a retained overview, `loadError`
  renders as an inline banner instead.
- Per-rail banners render only on `status === 'failed'`; modules show their
  skeleton/empty-fail states via `status === 'loading'/'failed' && data === null`.

### Fixes applied on top of the inherited implementation

- **`mountedRef` resurrection** (`useSellerHubResources.ts`): the inherited
  cleanup-only effect (`useEffect(() => () => { mounted.current = false }, [])`)
  never re-armed the flag — under a StrictMode replay or any remount the
  guard stayed `false` and every subsequent commit was silently dropped.
  Both guards now set `mountedRef.current = true` inside the effect body.
- **`submitAppeal` signature** — `Promise<unknown>` widened past the
  `SellerStandardsModule.onSubmitAppeal` contract; now declared
  `Promise<{ appealId: string }>` (concurrent session applied the same fix;
  verified present at line 130).

## Tests — `frontend/src/__tests__/sellerHubResourceEpochs.test.tsx` (new)

8 tests, `react-test-renderer` + hoisted service/store mocks (same harness
convention as `forYouFeedRefreshResilience.test.tsx`):

1. Delayed old-refresh response resolving after a newer load is dropped
   (data + status untouched).
2. A stale *failure* cannot flip status to `'failed'` after a newer load
   committed.
3. Account-A orders response never commits after switch to B; B's retry
   issues with `user-b`; A's data is cleared on the identity render.
4. Account-A overview response never commits after switch to B (hub channel).
5. Failed refresh retains last-good orders behind `'failed'`; scoped retry
   fires only `listUserOrders` (listings/daily/standards/overview call counts
   unchanged) and recovers.
6. Failed hub refresh retains the committed overview behind `loadError`;
   retry clears the flag and commits the new overview.
7. Import-batch failure degrades to `importError` without failing the hub.
8. Commits landing after unmount are dropped without throwing.

## Verification

- `cd frontend && npx vitest run src/__tests__/sellerHubResourceEpochs.test.tsx
  src/__tests__/forYouFeedRefreshResilience.test.tsx` — **14/14 pass**
  (8 new + 6 existing FRESH-02).
- `npx tsc --noEmit` — **zero errors in owned files**. Two repo-wide errors
  remain, both outside ownership and pre-existing/other-session:
  `src/screens/AIPhotoEnhancementScreen.tsx:564` (TS2769) and
  `src/services/liveShoppingApi.ts:2156` (TS2345).

## Residuals / follow-ups

- `onRefresh` / `retryInitialLoad` call `setIsRefreshing`/`setIsLoading`
  without a mounted guard after `await loadAll()` — UI-flag only, harmless on
  React 18+ (no unmounted-setState warning); noted, not changed.
- `useFocusEffect` initial-focus skip uses a ref that resets per mount —
  correct for this navigator lifetime; if the screen is ever kept mounted
  across account switches the identity effect already covers revalidation.
- The two unrelated tsc errors above belong to files owned by other
  in-flight tasks.
