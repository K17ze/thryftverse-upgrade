# W28-E — Visual-search encoder seam activation

**Status: DONE (honest-substrate branch).** No real image→vector encoder
exists anywhere in the repo, so per the brief I delivered the
registered-encoder seam + honest telemetry instead of fabricating
embeddings. The pipeline is now one config surface away from live: the
moment a compliant encoder registers, backfill writes real `ready` rows
and request-time embedding activates with zero further code changes.

## Investigation findings (Req 1 — is there ANY real encoder?)

Exhaustive search (`CLIP|SigLIP|replicate|openai|vertex|sagemaker|vision|
embed|encoder` across src, config, docker-compose, ml-service):

- **`backend/ml-service/`** exists (FastAPI decision-baseline service:
  recommendations, fraud shadow scoring, price forecast). Its only
  image-adjacent endpoint, `POST /classify-image`, is an **explicit 501
  stub** — "not available in the decision baseline service". No embedding
  endpoint, no image model artifacts, no CLIP/SigLIP dependency in
  `requirements*.txt`. ml-service is not even in `docker-compose.yml`
  (only postgres/redis/pgbouncer/meilisearch); `DECISION_SERVICE_URL`
  defaults to `localhost:8000`.
- **`lib/mediaEnhancementProvider.ts`** — a real provider seam
  (Photoroom), but Photoroom's API is edit/segment, not embeddings.
- **OpenAI config** (`OPENAI_API_KEY` etc.) exists for the support-agent
  (`botRuntime/openaiAgent`) — text/chat only; OpenAI has no image
  embedding endpoint suitable as a visual-search encoder.
- **`config.ts`** has no embedding/encoder env surface.
- The only "encoder" was `generatePlaceholderEmbedding` in the worker —
  a private zero-vector stub; `embeddingServingStatus` correctly forced
  its rows to `status='placeholder'`, so coverage of servable vectors was
  structurally zero (W26-G's documented gap).

**Conclusion: no real encoder can be wired today.** Nothing in infra
config, no provider adapter, no GPU model host. Honest-substrate branch
taken.

## What was delivered (Req: honest substrate)

### (a) Registered-encoder interface — config-change activation

`lib/mediaEmbeddings.ts`, new "W28-E registered image-encoder seam"
section:

- `ImageEmbeddingEncoder` interface — `{ name, lineage:
  {modelId, modelVersion, preprocessingVersion, dimensions},
  embedImage(imageBytes): Promise<number[]> }`. The lineage tuple is the
  storage identity of every produced vector.
- `registerImageEncoder(enc)` — in-process registration (tests, future
  embedded runtime); validates lineage at registration; returns an
  unregister fn.
- `HttpImageEmbeddingEncoder` — generic adapter for any service
  satisfying the documented wire contract
  (`POST {image_base64, model_id, model_version, preprocessing_version}`
  → `{embedding: number[], dimensions?}`; Bearer token optional).
  Activated purely by env: `VISUAL_EMBEDDING_SERVICE_URL` +
  `VISUAL_EMBEDDING_MODEL_ID` + `VISUAL_EMBEDDING_MODEL_VERSION` +
  `VISUAL_EMBEDDING_DIMENSIONS` (optional `..._SERVICE_TOKEN`,
  `..._PREPROCESSING_VERSION` default `v1`, `..._TIMEOUT_MS` default 5s,
  clamped 100ms–30s). Env read follows the codebase's provider precedent
  (`mediaEnhancementProvider.ts` reads `PHOTOROOM_API_KEY` directly) —
  keeps the diff inside the allowed files.
- `resolveImageEncoder()` — registered encoder wins, else env adapter
  (memoised on the env signature so mid-process config changes
  re-resolve), else null. **Fail-closed**: null means "no encoder" — no
  vector is ever synthesized.
- `validateEncoderEmbedding()` — strict output validation (exact
  declared dimensions, all-finite); a malformed provider response throws
  before anything is written or ranked.
- `describeImageEncoder()` — non-throwing `{registered, source, name,
  lineage}` for ops/route disclosure.

### (b) Backfill path goes live on registration

`workers/handlers/mediaEmbeddingHandler.ts` — **placeholder machinery
removed** (Req d): `generatePlaceholderEmbedding` + `PLACEHOLDER_DIMENSIONS`
deleted; step 5 now dispatches through `resolveImageEncoder()`:

- No encoder → job completes as an honest no-op
  (`mediaEmbedding.no_encoder_registered` warn) — **no zero-vector rows
  written**. Previously these padded `media_embeddings` while being
  permanently unservable, which is exactly the obscuring the brief calls
  out.
- Encoder lineage ≠ job tuple → `encoder_lineage_mismatch` skip — a
  vector is never stored under a false model identity.
- Encoder throws / returns malformed vector → propagates → BullMQ
  retry → DLQ (existing attempts:3/backoff/DLQ machinery).
- Real vector → written `status='ready'` with `quality_flags.encoder`
  recorded; `embeddingServingStatus(placeholder, norm)` write-side guard
  retained verbatim (a degenerate encoder output is still parked at
  'placeholder' — pinned by `mediaEmbeddingStatus.test.ts` and a new
  end-to-end test).
- `POST /admin/media-embeddings/queue` response now includes
  `encoderRegistered`, `encoderSource`, `encoderLineage`,
  `encoderLineageMatch` so an operator knows whether queued jobs will
  actually embed.

### (c) Coverage telemetry

`mediaEmbeddingCoverageReport(db)` (lib/mediaEmbeddings.ts) backs
`GET /admin/media-embeddings/status` (routes/mediaEmbeddings.ts):
per-lineage `{embeddingCount, readyCount, placeholderCount,
coveragePct, readyCoveragePct}` — `readyCoverage*` counts only
`status='ready' AND norm>0` rows, so a placeholder corpus honestly reads
0% (the old `coverage` counted them, which obscured the gap; the field is
kept for wire compat). Top-level `servingLineage` (the promotion-governed
election result) and `encoder` (seam state) included.

### Request-time path

`lib/visualQueryEmbeddings.ts` — `rankCandidatesByUploadEmbedding` now
tries the registered encoder **first**: a lineage-matched encoder embeds
the upload directly (`queryVectorSource: 'encoder'`); mismatch →
`encoderStatus: 'lineage_mismatch'` (never called — its space is
incomparable); throw → `'failed'`; absent → `'not_registered'`. All
non-'used' outcomes fall back to the W26-G checksum anchor (byte-identical
reuse remains a truthful derivation). `routes/visualSearch.ts`:
`retrievalMeta.embedderConfigured` is now live
(`resolveImageEncoder() !== null`) and `embeddingRanking` discloses
`queryVectorSource`/`encoderStatus` — all additive wire fields; the
`status` union is unchanged.

## Files changed

- `backend/api/src/lib/mediaEmbeddings.ts` — encoder seam (interface,
  registry, HTTP adapter, resolve/describe/validate) +
  `mediaEmbeddingCoverageReport`; header updated (routes now consume it).
- `backend/api/src/lib/visualQueryEmbeddings.ts` — encoder-first query
  anchor + `queryVectorSource`/`encoderStatus` disclosure fields.
- `backend/api/src/routes/visualSearch.ts` — live `embedderConfigured`,
  new disclosure fields, comments corrected.
- `backend/api/src/routes/mediaEmbeddings.ts` — status endpoint backed
  by the coverage report (additive ready/serving/encoder fields); queue
  endpoint discloses encoder state.
- `backend/api/src/workers/handlers/mediaEmbeddingHandler.ts` —
  placeholder writer removed; encoder dispatch with lineage guard.
- `backend/api/src/__tests__/mediaEmbeddingEncoderSeam.test.ts` — **new,
  19 tests**.

## Verification

- `backend/api`: `npx tsc --noEmit` → **clean**.
- `vitest visualSearchRoute.test.ts` → **29/29 pass** (unchanged).
- `vitest mediaEmbeddingEncoderSeam.test.ts` → **19/19 pass**
  (registry roundtrip, invalid-lineage rejection, HTTP adapter
  request/validation/failure, env activation + partial-config dormancy,
  request-time encoder scored path, lineage_mismatch/failed/
  not_registered fallback disclosure, checksum reuse still works, worker
  no-op/ready/placeholder/mismatch/throw, placeholder-vs-ready coverage
  telemetry, vector validation).
- `node:test mediaEmbeddingStatus + mediaEmbeddingPgvector` → 56/56 pass
  (source-level guard pins still satisfied).
- `web`: untouched; `tsc --noEmit` clean except
  `components/seller/promotions/*` which belongs to parallel agent D.

## Exact activation path

1. Deploy/provide an image-embedding service satisfying the documented
   contract (e.g. a SigLIP-family encoder behind an ml-service route or a
   dedicated sidecar): `POST` accepting `{image_base64, model_id,
   model_version, preprocessing_version}`, returning `{embedding:
   float[], dimensions}`.
2. Set env on the API: `VISUAL_EMBEDDING_SERVICE_URL`,
   `VISUAL_EMBEDDING_MODEL_ID`, `VISUAL_EMBEDDING_MODEL_VERSION`,
   `VISUAL_EMBEDDING_DIMENSIONS` (+ optional token/preprocessing/timeout).
3. Register the model in `model_artifacts` (task='visual_search',
   preprocessing_version matching the env) and promote per governance.
4. `POST /admin/media-embeddings/queue` with the same lineage tuple →
   backfill produces `status='ready'` rows; `GET
   /admin/media-embeddings/status` shows `readyCoverage` climbing and
   `servingLineage` electing once coverage+promotion gates pass.
5. From then on POST /visual-search embeds arbitrary uploads
   (`embeddingRanking.encoderStatus: 'used'`,
   `queryVectorSource: 'encoder'`, `retrievalMeta.embedderConfigured:
   true`), still blended 0.65/0.35 with the histogram leg and honestly
   disclosed.

## Blocked / concerns

- **Blocked capability remains**: no encoder service exists in the repo
  or infra today — the substrate activates on config the moment one
  lands. ml-service is the natural future host (it owns model registries
  and the decision-service token) but currently has no image endpoint.
- Whole-image queries only — region-scoped queries still skip the leg
  (`skipped_region_scope`); a real encoder could later embed crops, but
  that needs a per-region encode call and is deliberately not implied.
- `resolveImageEncoder()` reads env per call (memoised on env
  signature). Cheap, restart-free activation; if env should live in
  config.ts instead, that's a one-line move — kept out to honour the
  file-scope rule.
- Encoder timeout applies to the request path within the route's
  existing concurrency/rate limits — a slow encoder adds ≤ timeoutMs
  before the checksum fallback.
- Existing 'placeholder' rows from the old writer remain in
  `media_embeddings` if any were ever queued — they never serve
  (status='placeholder') and now show honestly under
  `placeholderCount`/`readyCoverage`. Optional cleanup:
  `DELETE FROM media_embeddings WHERE status='placeholder'`.
