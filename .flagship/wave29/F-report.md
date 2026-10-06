# W29-F — LiveKit per-lot clip egress — Report

## What LiveKit infrastructure exists

Investigated `backend/` for livekit / egress / roomComposite / recording:

- **SDK present**: `livekit-server-sdk@^2.18.0` in `backend/api/package.json`.
  `EgressClient`, `EncodedFileOutput`, `EncodedFileType`, `RoomServiceClient`,
  `AccessToken`, `WebhookReceiver` all available from the package.
- **Room provider**: `src/lib/streaming/streamProvider.ts` —
  `LiveKitStreamProvider` (RoomServiceClient createRoom/listRooms/
  updateRoomMetadata/deleteRoom + AccessToken grants) with a `MockStreamProvider`
  fallback, gated by `LIVE_STREAM_PROVIDER` + `LIVEKIT_URL` /
  `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` in `src/config.ts`.
- **Webhook receiver**: `POST /webhooks/livekit` in `src/routes/streaming.ts`
  verifies signatures and handles `egress_ended`, persisting a fetchable
  recording URL onto `live_shopping_sessions.recording_url` keyed by
  `egressInfo.roomName` (== session row id). Only http(s) locations persist.
- **Recording columns**: `live_shopping_sessions.recording_url` /
  `recording_enabled` (migration 113).
- **Sale-receipt seam (W28-A)**: `order_sale_receipts` (migration 349) with a
  reserved `clip_url` column; `GET /orders/:id/sale-receipt` in
  `src/routes/orderSaleReceipt.ts` serving clip verdicts + segment bounds,
  60d retention via `SALE_RECEIPT_RETENTION_DAYS`.
- **NO EgressClient integration existed**: nothing ever *started* an egress —
  the webhook only *receives* egress results. Per-lot clip infrastructure was
  absent (no `live_lots` clip columns, no start/stop path).

## Approach taken

Brief's "no egress infra" branch + real provider implementation, since the
SDK and webhook receiver are already in the tree — the seam is honest either
way (env-gated, fail-closed, URL only ever persisted by the verified webhook):

- `src/lib/streaming/lotEgress.ts` (new): `LotEgressProvider` interface with
  `startLotEgress`/`stopLotEgress`; `LiveKitLotEgressProvider` (lazy-imported
  `EgressClient`, `startRoomCompositeEgress` with `EncodedFileOutput` MP4 at
  `${LIVEKIT_EGRESS_FILE_PREFIX}/{roomName}/{lotId}.mp4`, layout 'speaker');
  `DisabledLotEgressProvider` no-op; `getLotEgressProvider()` factory gated on
  `LIVEKIT_EGRESS_ENABLED` + LiveKit creds (`lotEgressConfigured()`);
  `__setLotEgressProviderForTests()` seam; `startLotClipEgress`/
  `stopLotClipEgress` DB glue — best-effort, never throws into the lot
  lifecycle.
- `src/config.ts`: `livekitEgressEnabled` (LIVEKIT_EGRESS_ENABLED, default
  false) + `livekitEgressFilePrefix` (LIVEKIT_EGRESS_FILE_PREFIX, default
  'live-lot-clips'). Documented in `backend/api/.env.example`.
- `src/db/migrations/353_live_lot_clip_egress.sql` (+down): `live_lots` gains
  `clip_egress_id` (webhook attribution key — roomName alone cannot tell a
  lot clip from the show recording), `clip_egress_status`
  ('none'|'recording'|'ended'|'failed', CHECK), `clip_url`, partial index.
- `src/routes/liveLotEngine.ts`: `startLotClipEgress` after the /open COMMIT
  (lot-live boundary); `stopLotClipEgress` inside `closeLiveLot` after COMMIT
  (covers host close AND the auto-close sweep — one shared close path) and
  after /cancel COMMIT. On start, `clip_egress_id` persists + status
  'recording' + clip_url reset (re-open-safe).
- `src/routes/streaming.ts` webhook: `egress_ended` first tries
  `UPDATE live_lots ... WHERE clip_egress_id = info.egressId` — a matched lot
  clip writes `clip_url` (only when fetchable) + terminal status
  ('ended'/'failed' on `info.error`) and does NOT touch the session's
  `recording_url`; unmatched egresses keep the existing roomName→session
  path. Lot update is try/catch-tolerant of pre-353 schemas.
- `src/routes/orderSaleReceipt.ts`: lot query gains `lot_clip_url` /
  `clip_egress_status` behind an information_schema probe (pre-353 schemas
  project NULLs). Verdict prefers the persisted per-lot clip
  (`source: 'lot_clip'`), falls back to the session recording
  (`source: 'session_recording'`); 'recording_disabled' only when neither
  recording path is configured; 'pending' while a lot egress is in flight
  (`clip_egress_status='recording'`) or the show is live; 'no_recording'
  otherwise; 'expired' still wins. Response gains
  `clip.egress = { configured, status }`. The durable upsert now writes
  `clip_url` ONLY for a real persisted per-lot artifact — the session URL is
  never stored (re-derived live, survives rotation/revocation).

## Files changed

- `backend/api/src/lib/streaming/lotEgress.ts` (new)
- `backend/api/src/lib/streaming/index.ts` (re-exports)
- `backend/api/src/config.ts` (LIVEKIT_EGRESS_* config)
- `backend/api/.env.example` (LiveKit + egress docs)
- `backend/api/src/db/migrations/353_live_lot_clip_egress.sql` (new)
- `backend/api/src/db/migrations/353_live_lot_clip_egress_down.sql` (new)
- `backend/api/src/routes/liveLotEngine.ts` (open/close/cancel boundaries)
- `backend/api/src/routes/streaming.ts` (egress_ended lot attribution)
- `backend/api/src/routes/orderSaleReceipt.ts` (clip verdict + upsert +
  egress metadata)
- `backend/api/src/routes/orderSaleReceipt.test.ts` (updated + 4 new cases)
- `backend/api/src/__tests__/liveLotEgress.test.ts` (new, 6 cases)

## Tests

- `src/__tests__/liveLotEgress.test.ts` — 6/6 pass:
  unconfigured → disabled provider verdict + zero DB work; mocked provider →
  start at /open boundary with egressId persisted on the lot row; stop at
  closeLiveLot (sold) and /cancel boundaries; no stop call when no egressId
  persisted.
- `src/routes/orderSaleReceipt.test.ts` — 16/16 pass, incl. new: persisted
  lot clip → 'available'/'lot_clip' + stored on the durable row;
  non-fetchable lot clip URL is never served (falls back to session
  recording); in-flight egress → 'pending'; unmigrated clip columns →
  graceful session-recording fallback.
- `src/__tests__/liveLotTiming.test.ts` + `streamingHardening.test.ts` +
  `streamingDiscovery.test.ts` — 42/42 pass (no regressions).
- `npx tsc --noEmit` — clean.

## Truthfulness guarantees

- No clip URL is ever fabricated: 'available' requires an http(s) URL that
  the verified `egress_ended` webhook persisted (`live_lots.clip_url`) or
  that already sat on the session row (`recording_url`).
- Without cloud-upload output on the LiveKit egress deployment, clip files
  land on egress-local storage and produce no fetchable location — the
  webhook refuses them, receipts stay 'pending'/'no_recording'.
- Egress start/stop is best-effort: provider/DB failures log and never
  break the lot lifecycle; terminal status is written only by the webhook.
- Retention unchanged: `SALE_RECEIPT_RETENTION_DAYS` (60d default) still
  gates clip serving at read time.
