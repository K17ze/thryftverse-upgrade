# W30-C — Egress cloud output (fetchable clip URLs) — report

## What changed

When `LIVEKIT_EGRESS_S3_*` is configured, the per-lot room-composite egress
now carries an `EncodedFileOutput` with an `S3Upload` output, so clip files
land in object storage and produce real http(s) locations. Unconfigured →
plain local file output (W29-F behaviour unchanged).

`clip_url` is persisted ONLY by the verified `/webhooks/livekit`
`egress_ended` path, which now also attributes the result back to a lot via
`egressInfo.egressId` → `live_lots.clip_egress_id`:

- fetchable `fileResults[].location` (http/https) + no error →
  `clip_egress_status='ended'`, `clip_url=<location>`
- `info.error` present, or no fetchable file location →
  `clip_egress_status='failed'`, `clip_url=NULL`
- attribution is best-effort (pre-353 schema failure logs, never 401s the
  verified webhook); forged/mismatching signatures still 401 before any
  DB write.

## Config shape (src/config.ts)

```
livekitEgressS3Bucket          LIVEKIT_EGRESS_S3_BUCKET            '' required*
livekitEgressS3Region          LIVEKIT_EGRESS_S3_REGION            '' required*
livekitEgressS3AccessKey       LIVEKIT_EGRESS_S3_ACCESS_KEY        '' required*
livekitEgressS3Secret          LIVEKIT_EGRESS_S3_SECRET            '' required*
livekitEgressS3Endpoint        LIVEKIT_EGRESS_S3_ENDPOINT          '' optional (R2/B2/MinIO)
livekitEgressS3ForcePathStyle  LIVEKIT_EGRESS_S3_FORCE_PATH_STYLE  false optional (MinIO needs true)
```

* `lotEgressS3Configured()` (lotEgress.ts) is true only when all four
  required fields are non-empty; a partial config resolves to the plain
  local file output — no half-aimed upload.

## SDK shapes used (livekit-server-sdk@2.18.0, verified in node_modules)

- `EncodedFileOutput.output` oneof: `{ case:'s3', value:S3Upload } |
  { case:'gcp' } | { case:'azure' } | { case:'aliOSS' } | { case: undefined }`
- `S3Upload` fields: accessKey, secret, sessionToken, assumeRoleArn,
  region, endpoint, bucket, forcePathStyle, metadata, tagging,
  contentDisposition, proxy.

## Files

- `backend/api/src/config.ts` — `livekitEgressS3*` parsing (+20)
- `backend/api/src/lib/streaming/lotEgress.ts` — `LotEgressS3Config`,
  `buildLotClipOutput()` (exported, SDK-module-injected for lazy import +
  tests), `lotEgressS3Configured()`, provider `s3` field, factory wiring
- `backend/api/src/routes/streaming.ts` — egress_ended webhook per-lot
  attribution only (session-recording path untouched)
- `backend/api/.env.example` — the six new vars + cloud-output comment
- `backend/api/src/__tests__/liveLotEgress.test.ts` — +6 tests, fakeDb
  branch for the webhook UPDATE
- `backend/api/src/__tests__/livekitEgressTestEnv.ts` — new: seeds
  LIVEKIT_API_KEY/SECRET before config.ts evaluates (webhook signing)

## Tests (node:test)

12/12 in liveLotEgress.test.ts; 26/26 in orderSaleReceipt.test.ts +
routeRegistration.smoke.test.ts; `npx tsc --noEmit` clean.

New coverage:
- S3-configured → `output.case === 's3'` with bucket/region/keys/endpoint/
  forcePathStyle asserted on the real S3Upload message
- unconfigured → `output.case === undefined` (plain file output)
- verified egress_ended + fetchable fileResults location →
  `['eg_lot_1','ended','https://…']` persisted, lot.clip_url set
- egress_ended + error → `['eg_lot_1','failed',null]`, clip_url NULL
- non-fetchable location (`/tmp/…`) → `['eg_lot_1','failed',null]`
- forged signature → 401, zero lot-row writes

Webhook signing in tests uses the real `AccessToken` + `sha256` claim —
the same mechanism `WebhookReceiver.receive` verifies.

## Notes for the parent agent

- Webhook attribution UPDATE is a no-op for session-level egresses
  (egressId won't match clip_egress_id) — harmless by design.
- Importing routes/streaming.ts in the test file pulls worker-runtime
  redis clients → harmless ETIMEDOUT log noise under --test-force-exit.
- Not committed per instructions.
