# W25-H — RelatedContinuation on moodboard + collection detail — report

Status: DONE.

## What existed already

- `GET /looks/:lookId/related` (`backend/api/src/routes/looks.ts:1180`) — tag-overlap
  ranked continuation for looks; web renders it via `RelatedLooks`.
- Moodboards (`routes/moodboards.ts`) had **no** related endpoint — only list,
  `/me/moodboards`, detail, and collab CRUD.
- Galleria collections (`routes/galleria.ts`) had **no** sibling-issue/related
  navigation — only `GET /galleria/collections` (list) and
  `GET /galleria/collections/:id` (detail). Per the brief's reuse-first rule, the
  collection continuation reuses the existing authored list endpoint; no new
  galleria route was added.
- The audit's "Back to explore" footers have since drifted: it survives only as
  the not-found `EmptyState` action (`CuratedCollectionClient.tsx:174`). Both
  populated views simply dead-ended after the content grid — the modules now sit
  at the foot of the populated view, which is the intent of "before the footer".

## Backend changes — `backend/api/src/routes/moodboards.ts`

- New schema `relatedMoodboardsQuerySchema` (limit 1–24, default 12; offset) next
  to `listMoodboardsQuerySchema`.
- New route `GET /moodboards/:moodboardId/related`, inserted directly after the
  `GET /moodboards/:moodboardId` detail read:
  - Same visibility gate as the detail read — a private source board 404s for
    anyone who isn't the creator or an active member, so the related set never
    leaks a private board's existence.
  - Related = **public, non-deleted** boards that share real `moodboard_items`
    `listing_id` overlap OR share the source curator — nothing else qualifies,
    so no fabricated "similar" boards.
  - Ordering: `overlap_count DESC`, then same-curator, then `updated_at DESC`.
  - Same `{ items, hasMore, nextOffset }` contract as `/moodboards` and
    `/me/moodboards` (limit+1 fetch, truthful `hasMore` without a COUNT), and
    each returned board carries its `moodboard_items` rows mapped through
    `mapItem` — the web rail collages real item media from them.
  - Auth matches sibling GETs: the global preHandler governs it (`/moodboards/*`
    is not public); `request.authUser?.userId ?? null` preserves the file's
    optional-viewer pattern for tests.

## Backend test — `routes/__tests__/moodboardRelated.test.ts` (new)

Follows the neighbouring `moodboardItemSources.test.ts` pattern (real registrar
on minimal Fastify + stateful fake `pg.Pool`, `x-test-user` for actors):

- overlap-first then same-curator ranking; source board, private boards and
  trashed boards excluded; returned boards carry their items.
- limit+1 pagination stays truthful (`hasMore`/`nextOffset` walk).
- private source board 404s for a stranger, answers for an active member.

`node --import tsx --test src/routes/__tests__/moodboardRelated.test.ts` — 3/3 pass.

## Web changes

- `web/src/lib/api/services/social.ts` — `fetchMoodboardList` path widened to
  `string`; added `fetchRelatedMoodboards(moodboardId, params, signal)` →
  `GET /moodboards/:id/related`, same `MoodboardsPage` contract.
- `web/src/components/moodboard/detail/RelatedMoodboards.tsx` (new) — the
  continuation rail under the board view area. Live mode reads the new endpoint;
  fixture mode runs the identical ranker (overlap ∪ same owner, overlap →
  curator → recency) over `PUBLIC_MOODBOARDS`, so both modes exercise the same
  module. Fixture itemIds are keyed into the query so board edits re-derive the
  set. PdpRails composition grammar: `border-t border-border-subtle` section,
  section-title heading + honest count, `ui/Rail` of `OwnedBoardCard` collage
  tiles (real item media; `thumbs` live, `itemIds → listingById` fixture),
  board-shaped skeletons while loading, self-omits on empty/error — never a
  header over an empty rail.
- `web/src/app/moodboard/[id]/MoodboardClient.tsx` — renders
  `<RelatedMoodboards boardId ownerId itemIds>` after `MoodboardViewArea`,
  before the sheets group.
- `web/src/components/discovery/CuratedEditsRail.tsx` — exported
  `CuratedEditCard`, `CuratedEditCardData`, and `fixtureCard` (renamed
  `fixtureCuratedEditCard`) so the collection detail reuses the exact card
  grammar instead of cloning it.
- `web/src/components/collections/RelatedCollections.tsx` (new) — continuation
  rail for `/explore/collection/[id]`. Reuses `fetchGalleriaCollections`
  (live, auth-gated same as CuratedEditsRail — guests get no module) and
  `CURATED_COLLECTIONS` (fixture). Ranking uses only real signals: same curator,
  shared theme kicker, plus subcategory overlap across the catalogue in fixture
  mode (live list rows carry item-row ids, not listing ids — the ranker stops
  at curator + theme rather than fabricating overlap); recency breaks ties.
  `Rail` + `CuratedEditCard`, skeleton band while loading, self-omits on
  empty/error/guest.
- `web/src/app/explore/collection/[id]/CuratedCollectionClient.tsx` — renders
  `<RelatedCollections id theme curatorName>` at the foot of the populated view.

i18n: sibling continuation modules (`RelatedLooks`, `PdpRails`,
`CuratedEditsRail`) use literal en copy — same convention followed (screen-level
copy is en-only until a surface adopts `t()`).

## Verification

- `cd web && npx tsc --noEmit` — clean (exit 0).
- `cd backend/api && npx tsc --noEmit` — clean (exit 0).
- `node --import tsx --test src/routes/__tests__/moodboardRelated.test.ts` —
  3/3 pass.
- `cd web && node scripts/anti-patterns.mjs` — 11/11 detectors clean.
- `npx eslint` on all touched/new web files — clean.

## Concerns / notes for parent

- `/moodboards/*` is not in `isPublicRoute`, so the new related GET is auth-gated
  in production exactly like every sibling moodboards route. Guests in live mode
  self-omit the rail rather than seeing a fabricated set — same posture as the
  detail surface, whose live read already requires auth.
- The related module deliberately does NOT paginate on the client — one 12-item
  page is the rail's scope; `nextOffset` is available if a "see all" ever lands.
- Moodboard related cards reuse `OwnedBoardCard` (square collage, no curator row)
  rather than `PublicBoardCard` (masonry card, variable aspect — wrong geometry
  for a snap rail). The collage derives from real item media, which is also the
  honest treatment when a board has no cover image.
- Collection rail heading is "More curated edits" (continuation of the authored
  pool, RelatedLooks-style unfiltered ranking) vs the moodboard heading "More
  boards like this" (filtered related set) — the copy matches each contract's
  actual semantics.
- No commits made; all changes in the working tree.
