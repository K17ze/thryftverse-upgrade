# W30-E — Staging reference encoder — report

## Contract found (byte-for-byte, src/lib/mediaEmbeddings.ts)

`HttpImageEmbeddingEncoder.embedImage` (mediaEmbeddings.ts:736-769) POSTs:

    POST <VISUAL_EMBEDDING_SERVICE_URL>
    headers: content-type: application/json
             authorization: Bearer <VISUAL_EMBEDDING_SERVICE_TOKEN>  (if set)
    body: { image_base64, model_id, model_version, preprocessing_version }

Response contract: `200 { "embedding": number[], "dimensions"?: number }`.
Validation (mediaEmbeddings.ts:754-768 + validateEncoderEmbedding:628):
non-2xx throws `EMBEDDING_SERVICE_HTTP_<status>`; `dimensions` when present
must equal declared dims; `embedding` must be an array of finite numbers
whose length equals `VISUAL_EMBEDDING_DIMENSIONS` (512 = pgvector
vector(512), EMBEDDING_VECTOR_DIMENSIONS:46). Lineage rules
(isValidEncoderLineage:606): model_id trimmed >= 2 chars, model_version /
preprocessing_version non-empty, dimensions positive integer. Activation env
vars: VISUAL_EMBEDDING_SERVICE_URL / _SERVICE_TOKEN / _MODEL_ID /
_MODEL_VERSION / _PREPROCESSING_VERSION / _DIMENSIONS / _TIMEOUT_MS
(mediaEmbeddings.ts:691-697).

## Files

- `backend/api/scripts/reference-encoder-server.mjs` (new) — zero-dep
  node:http server. Deterministic 512-dim vector from raw image bytes:
  leg A = 16x16 block means over a 32x32 evenly-sampled byte grid
  (perceptual-hash surrogate, deviation from global mean), leg B = 256-bin
  byte histogram minus uniform baseline; packed to `dimensions` then
  L2-normalised. Honestly labelled NON-PRODUCTION weak baseline in header,
  health response and listen log. POST any path embeds; GET /health; 400 on
  invalid JSON / missing or empty image_base64; 401 when
  REFERENCE_ENCODER_TOKEN is set and mismatched; 413 over 100 MB body.
  Env: REFERENCE_ENCODER_PORT (4700), _HOST (127.0.0.1), _TOKEN,
  _DIMENSIONS (512).
- `backend/api/scripts/smoke-reference-encoder.mjs` (new) — spawns the
  server on an ephemeral port (or REFERENCE_ENCODER_URL for external),
  validates 200 shape / dims=512 / all-finite / L2 norm ≈ 1 / determinism /
  input sensitivity / 401 auth / 400 fail-closed paths / health.
- `backend/api/package.json` — one script line:
  `"encoder:reference": "node scripts/reference-encoder-server.mjs"`.
- `backend/api/.env.example` — comment block documenting all seven
  VISUAL_EMBEDDING_* vars pointed at http://localhost:4700/embed, labelled
  non-production, noting lineage must equal the worker's write lineage.

## Verification

- `node scripts/smoke-reference-encoder.mjs` → PASS (output below)
- `npx vitest run src/__tests__/mediaEmbeddingEncoderSeam.test.ts` → 19/19
- `npm test` (node:test, 130 files) → 1821 pass / 0 fail (pre-existing
  ioredis ECONNREFUSED noise to :6379 — no local Redis; unrelated)
- `npm run typecheck` (tsc --noEmit) → clean; mjs files are outside the tsc
  surface.

## Smoke output

    REFERENCE_ENCODER_SMOKE_START
    SERVER_SPAWNED http://127.0.0.1:52316
    AUTH_REJECT_OK
    EMBED_OK { dims: 512, l2Norm: 1.000000000000001 }
    DETERMINISM_OK
    SENSITIVITY_OK
    LINEAGE_TOLERANT_OK
    FAIL_CLOSED_OK
    HEALTH_OK
    REFERENCE_ENCODER_SMOKE_PASS
