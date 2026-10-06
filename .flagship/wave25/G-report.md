# W25-G — Wire /feed/discover into web feeds — REPORT

Status: **DONE** (contract-compatible after closing two data-field deltas at the source of truth — no adapter, no fabrication).

## Investigation findings (contract delta, before changes)

`/feed/home` and `/feed/discover` share the same envelope contract —
`{ items: [{ type, rank, data }], nextCursor }` — and the web mapper
(`web/src/lib/api/services/feed.ts` `mapFeedRow`) already unwraps
`data` keyed on `type`, so pagination (opaque cursor both ways) and
unit typing were contract-compatible. Three real deltas existed:

1. **Poster `storyId` missing in discover.** `/feed/home` selects
   `posters.story_id` and emits `storyId` — the id `/poster-stories/:id`
   (and therefore `/poster/[id]`) resolves. `/feed/discover` selected
   only the frame `id`; poster tiles would have dead-ended on tap
   (`fetchPosterStory` → 404 → "poster expired or removed").
2. **No identity decoration in discover.** `/feed/home` batch-decorates
   `data.seller` (listings) and `creatorUsername`/`creatorAvatarUrl`
   (posters/looks). `/feed/discover` emitted none — tiles would have
   rendered anonymous, regressing the people-led discovery grammar.
3. **`moodboard` is a discover-only unit type.** The web mapper had no
   branch for it (units silently dropped); the domain already carries
   `MoodboardFeedUnit` and the fixture emits one.

Plus the intended payload: `decision: { source, score, reasonCodes }`
per unit — previously unmapped, now plumbed to the explanation sheet.

## Changes

### Backend — `backend/api/src/routes/feed.ts` (feed data path, source of truth)

- `PosterSummary` gains `storyId: string` (migration-040 semantics).
- `/feed/discover` posters query now selects `story_id` and emits
  `storyId: row.story_id ?? row.id` — identical contract to /feed/home.
- Extracted `/feed/home`'s inline identity-decoration block into
  `decorateFeedIdentity(readDb, items)` and call it from **both**
  routes (discover applies it after promoted blending so paid units
  carry seller identity too). Fail-open semantics preserved verbatim.

### Web — `web/src/lib/api/services/feed.ts`

- `FeedUnit` gains `kind: 'moodboard'` + `moodboard?: Moodboard`,
  `rank?: number`, `decision?: FeedUnitDecision`.
- `mapFeedRow` parses the `decision` block and adds a `moodboard`
  branch (`MoodboardSummary` → domain `Moodboard`; `aspectRatio` stays
  null — the serve emits a 1.0 placeholder, not measured geometry).
- `fetchFeed` builds `metaByListing` (listingId → `ComposedFeedMeta`:
  real score/rank/reasonCodes; `model: ''` — no ranker ran;
  `policy: 'composed'` — not explore/exploit; empty `componentScores`
  so the sheet renders the real reason codes).
- New `fetchDiscoverFeed()` → `GET /feed/discover` (same `{items,
  nextCursor}` contract; `fetchHomeFeed` retained for other callers).

### Web — `web/src/lib/api/client.ts`

- `fetchFeedLive` now calls `fetchDiscoverFeed` (was `fetchHomeFeed`) —
  the live guest/baseline feed is the constrained-composition serve.
  Moodboard units map to `MoodboardFeedUnit`; `FeedPage` gains
  `metaByListing`. **Fixture path untouched** — `fetchFeedFixture`
  returns the same authored page (no serve ran, no meta).

### Web — `web/src/lib/hooks/feed-queries.ts`

- `ServeItemMeta.policy` widened to `'exploit' | 'explore' | 'composed'`
  (no consumer branches on it — verified by grep).
- `useHomeFeed` guest/fixture path threads `page.metaByListing` into
  `HomeFeedPage` — home keeps the same hook, so the discover decision
  codes reach `FeedControlsProvider` → `FeedExplanationSheet` (`metaFor`
  → `reasonsFromMeta` renders reasonCodes when componentScores empty).
- Comments updated to name `/feed/discover` as the baseline contract.

### Web — `web/src/app/explore/page.tsx` (data-path wiring only)

- `metaByListing` memo merged across pages and passed into both
  `FeedControlsProvider` instances (desktop + compact) so reason codes
  flow on Explore too. No visual/module code touched.

## Preserved guarantees

- **Authored-unit anchoring**: `rankFeedUnits` still rewrites only
  listing slots; look/poster/moodboard units hold server-composed
  positions — SlateOptimizer's composition intent survives the local
  rank pass.
- **Reason-code plumbing**: discover's `decision.reasonCodes` reach
  `FeedExplanationSheet` on home (guest path) and explore.
- **Fixture/mock mode**: `data.feed` fixture path byte-identical;
  `metaByListing` absent → `{}` → same behaviour.
- **Honest failure**: no try/catch or fallback added — a discover error
  propagates to the existing error states; an empty serve renders the
  existing empty states. Signed-in live home still uses the
  recommendations serve (unchanged by design — the discover wire covers
  the shared `data.feed` hook path: home guest + explore).

## Verification

- `cd web && npx tsc --noEmit` — clean (0 errors).
- `cd backend/api && npx tsc --noEmit` — clean (0 errors).

## Concerns / notes for the parent agent

- `FeedExplanationSheet`'s confidence label ("Strong/Moderate match")
  now derives from the discover composition score on guest feeds — the
  score is real but is a freshness+quality composition score, not a
  taste-match score. Reason codes render verbatim via the existing
  `REASON_CODE_LABEL`/humanise fallback; no sheet copy was changed
  (feed chrome, avoided touching — flag if a follow-up wants labels for
  `fresh`/`evergreen`/`type_diversity_boundary`/`paid_placement`).
- Discover emits `mediaAspectRatio: 1.0` placeholders for
  look/poster/moodboard units — intentionally not propagated into web
  unit `aspectRatio` (tiles would reserve wrong geometry). Listings get
  real geometry via `media[]` as before.
- Backend edits are confined to the feed data path (no visual code,
  no other route files). If a parallel agent also touched feed.ts,
  rebase on the extracted `decorateFeedIdentity` helper.
