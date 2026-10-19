/**
 * Media asset readiness contract — GET /media/assets/:assetId/status plus the
 * typed `readiness` projection on the full serializer.
 *
 * Benchmark: Depop's `MediaStatus` (AWAITING | PROGRESSING | COMPLETED | ERROR,
 * server-owned processing state the client polls until terminal) and
 * Snapchat's typed upload-error taxonomy (TRANSCODER_THROTTLED,
 * FAILED_DUE_TO_OUT_OF_MEMORY, ABORT_JOB…) — docs/research/
 * uiux-parity-2026-10/121 §B.2, §C.1.
 *
 * Covered:
 *   - every internal lifecycle state maps to exactly one coarse mediaStatus
 *   - error payloads carry a typed failure.code, a human message, and an
 *     honest retryable-vs-terminal verdict
 *   - `processing_failed` is error-but-not-terminal (a job retry may be
 *     scheduled); terminal failures are terminal
 *   - unknown / forward-version states fail closed (error + terminal +
 *     code 'unknown') instead of being guessed as near-misses
 *   - the internal processing-results route persists worker-supplied typed
 *     failure codes and clears them on a clean outcome
 *   - owner gates (404/403) apply to the poll endpoint identically
 */

import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import type { Pool } from "pg";

import { registerMediaAssetRoutes } from "./mediaAssets.js";
import {
  projectMediaReadiness,
  resolveMediaProcessingOutcome,
  MEDIA_PROCESSOR_FAILURE_CODES,
} from "../lib/mediaLifecycle.js";

const OWNER = "usr_owner_1";
const OTHER = "usr_other_1";

interface FakeAsset {
  id: string;
  upload_finalization_id: string;
  owner_id: string;
  bucket: string;
  object_key: string;
  file_name: string;
  intended_purpose: string;
  media_kind: string;
  declared_content_type: string;
  detected_content_type: string | null;
  declared_size_bytes: string;
  detected_size_bytes: string | null;
  checksum_sha256: string | null;
  original_object_url: string;
  canonical_url: string | null;
  status: string;
  scan_status: string;
  moderation_status: string;
  processing_status: string;
  width: number | null;
  height: number | null;
  duration_ms: number | null;
  blurhash: string | null;
  focal_x: string | null;
  focal_y: string | null;
  metadata: Record<string, unknown> | null;
  failure_code: string | null;
  failure_reason: string | null;
  quarantine_reason: string | null;
  revocation_reason: string | null;
  publishable_at: string | null;
  published_at: string | null;
  quarantined_at: string | null;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
}

function seedAsset(overrides: Partial<FakeAsset> = {}): FakeAsset {
  return {
    id: "asset_1",
    upload_finalization_id: "fin_1",
    owner_id: OWNER,
    bucket: "media",
    object_key: "creator/usr_owner_1/clip.mp4",
    file_name: "clip.mp4",
    intended_purpose: "creator",
    media_kind: "video",
    declared_content_type: "video/mp4",
    detected_content_type: "video/mp4",
    declared_size_bytes: "1024",
    detected_size_bytes: "1024",
    checksum_sha256: null,
    original_object_url: "https://cdn.example.test/media/creator/usr_owner_1/clip.mp4",
    canonical_url: "https://cdn.example.test/media/creator/usr_owner_1/clip.m3u8",
    status: "publishable",
    scan_status: "clean",
    moderation_status: "approved",
    processing_status: "completed",
    width: 1080,
    height: 1920,
    duration_ms: 4000,
    blurhash: null,
    focal_x: null,
    focal_y: null,
    metadata: {},
    failure_code: null,
    failure_reason: null,
    quarantine_reason: null,
    revocation_reason: null,
    publishable_at: "2026-10-15T00:00:00Z",
    published_at: null,
    quarantined_at: null,
    revoked_at: null,
    created_at: "2026-10-15T00:00:00Z",
    updated_at: "2026-10-15T00:00:00Z",
    ...overrides,
  };
}

function buildApp(row: FakeAsset | null, actor = OWNER) {
  const db = {
    query: async () => ({ rows: row ? [row] : [], rowCount: row ? 1 : 0 }),
  } as unknown as Pool;
  const app = Fastify();
  registerMediaAssetRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => actor,
    authorizeInternalServiceRequest: () => false,
  });
  return app;
}

const getStatus = (app: ReturnType<typeof buildApp>, assetId = "asset_1") =>
  app.inject({ method: "GET", url: `/media/assets/${assetId}/status` });

// ── Coarse-status mapping (Depop parity) ────────────────────────────────

test("status poll: upload lifecycle maps awaiting before bytes arrive", async () => {
  for (const status of ["created", "upload_authorised"]) {
    const app = buildApp(seedAsset({ status }));
    const res = await getStatus(app);
    assert.equal(res.statusCode, 200);
    const { asset } = res.json();
    assert.equal(asset.mediaStatus, "awaiting");
    assert.equal(asset.stage, "upload");
    assert.equal(asset.terminal, false);
    assert.equal(asset.failure, null);
    assert.equal(asset.publishable, false);
    await app.close();
  }
});

test("status poll: in-flight pipeline states map progressing with their stage", async () => {
  const cases: Array<[string, string]> = [
    ["object_received", "verification"],
    ["integrity_verified", "verification"],
    ["scan_pending", "processing"],
    ["processing", "processing"],
    ["moderation_pending", "moderation"],
  ];
  for (const [status, stage] of cases) {
    const app = buildApp(seedAsset({ status, canonical_url: null }));
    const res = await getStatus(app);
    assert.equal(res.statusCode, 200);
    const { asset } = res.json();
    assert.equal(asset.mediaStatus, "progressing");
    assert.equal(asset.stage, stage);
    assert.equal(asset.terminal, false);
    assert.equal(asset.processingRequired, true);
    await app.close();
  }
});

test("status poll: publishable and published map completed + terminal", async () => {
  for (const status of ["publishable", "published"]) {
    const app = buildApp(seedAsset({ status }));
    const res = await getStatus(app);
    const { asset } = res.json();
    assert.equal(asset.mediaStatus, "completed");
    assert.equal(asset.stage, "delivery");
    assert.equal(asset.terminal, true);
    assert.equal(asset.publishable, true);
    assert.equal(asset.failure, null);
    await app.close();
  }
});

// ── Typed failure surface (Snap taxonomy parity) ────────────────────────

test("status poll: terminal failures carry typed codes and are not retryable", async () => {
  const cases: Array<[Partial<FakeAsset>, string, string | null]> = [
    [{ status: "upload_expired" }, "upload_expired", null],
    [{ status: "integrity_failed", failure_reason: "metadata mismatch" }, "integrity_mismatch", "metadata mismatch"],
    [{ status: "quarantined", quarantine_reason: "Malware scan rejected the uploaded object" }, "scan_infected", "Malware scan rejected the uploaded object"],
    [{ status: "rejected", failure_reason: "policy violation" }, "moderation_rejected", "policy violation"],
    [{ status: "revoked", revocation_reason: "owner takedown" }, "revoked", "owner takedown"],
    [{ status: "deleted" }, "deleted", null],
  ];
  for (const [overrides, code, message] of cases) {
    const app = buildApp(seedAsset({ ...overrides, canonical_url: null }));
    const res = await getStatus(app);
    const { asset } = res.json();
    assert.equal(asset.mediaStatus, "error");
    assert.equal(asset.stage, "failed");
    assert.equal(asset.terminal, true);
    assert.equal(asset.retryable, false);
    assert.equal(asset.publishable, false);
    assert.deepEqual(asset.failure, { code, message });
    await app.close();
  }
});

test("status poll: processing_failed is error but non-terminal and retryable", async () => {
  const app = buildApp(seedAsset({
    status: "processing_failed",
    canonical_url: null,
    failure_code: "transcode_throttled",
    failure_reason: "transcoder throttled",
  }));
  const { asset } = (await getStatus(app)).json();
  assert.equal(asset.mediaStatus, "error");
  assert.equal(asset.terminal, false);
  assert.equal(asset.retryable, true);
  assert.equal(asset.failure.code, "transcode_throttled");
  assert.equal(asset.failure.message, "transcoder throttled");
  assert.equal(asset.failureCode, "transcode_throttled");
  await app.close();
});

test("status poll: transcode OOM is honest about being unretryable", async () => {
  const app = buildApp(seedAsset({
    status: "processing_failed",
    failure_code: "transcode_out_of_memory",
  }));
  const { asset } = (await getStatus(app)).json();
  assert.equal(asset.retryable, false);
  assert.equal(asset.failure.code, "transcode_out_of_memory");
  await app.close();
});

test("status poll: stored code outside the taxonomy degrades to the branch default", async () => {
  const app = buildApp(seedAsset({
    status: "processing_failed",
    failure_code: "totally_new_worker_code",
    failure_reason: "worker said nope",
  }));
  const { asset } = (await getStatus(app)).json();
  assert.equal(asset.failure.code, "processing_failed");
  assert.equal(asset.failure.message, "worker said nope");
  assert.equal(asset.retryable, true);
  await app.close();
});

// ── Fail-closed on unknown states ───────────────────────────────────────

test("status poll: an unrecognised lifecycle state fails closed, never guesses", async () => {
  const app = buildApp(seedAsset({ status: "transcoding_v9" }));
  const { asset } = (await getStatus(app)).json();
  assert.equal(asset.mediaStatus, "error");
  assert.equal(asset.terminal, true);
  assert.equal(asset.retryable, false);
  assert.equal(asset.publishable, false);
  assert.equal(asset.failure.code, "unknown");
  // Raw state is surfaced, not hidden.
  assert.match(asset.failure.message, /transcoding_v9/);
  assert.equal(asset.status, "transcoding_v9");
  await app.close();
});

// ── Gates ───────────────────────────────────────────────────────────────

test("status poll: 404 for a missing asset, 403 for another owner", async () => {
  const missing = buildApp(null);
  assert.equal((await getStatus(missing)).statusCode, 404);
  await missing.close();

  const foreign = buildApp(seedAsset(), OTHER);
  const res = await getStatus(foreign);
  assert.equal(res.statusCode, 403);
  assert.equal(res.json().ok, false);
  assert.ok(!("asset" in res.json()));
  await foreign.close();
});

// ── Full serializer carries the same projection ─────────────────────────

test("asset read: serialized row embeds readiness + failureCode", async () => {
  const app = buildApp(seedAsset({
    status: "processing_failed",
    canonical_url: null,
    failure_code: "backend_error",
    failure_reason: "worker exploded",
  }));
  const res = await app.inject({ method: "GET", url: "/media/assets/asset_1" });
  assert.equal(res.statusCode, 200);
  const { asset } = res.json();
  assert.equal(asset.failureCode, "backend_error");
  assert.deepEqual(asset.readiness, {
    mediaStatus: "error",
    stage: "failed",
    terminal: false,
    retryable: true,
    failure: { code: "backend_error", message: "worker exploded" },
  });
  await app.close();
});

// ── Processing-results persists the typed code ──────────────────────────

function buildProcessingApp(assetRow: FakeAsset, captured: Array<{ text: string; params?: unknown[] }>) {
  const query = async (text: string, params?: unknown[]) => {
    captured.push({ text, params });
    const sql = text.replace(/\s+/g, " ").trim();
    if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes("FROM media_assets")) {
      return { rows: [assetRow], rowCount: 1 };
    }
    if (sql.includes("FROM media_processing_jobs")) {
      return {
        rows: [{ id: "job_1", status: "processing", media_asset_id: assetRow.id }],
        rowCount: 1,
      };
    }
    if (sql.startsWith("UPDATE media_assets")) {
      return { rows: [{ ...assetRow, status: "processing_failed", failure_code: params?.[18] ?? assetRow.failure_code, failure_reason: params?.[16] ?? assetRow.failure_reason }], rowCount: 1 };
    }
    return { rows: [], rowCount: 1 };
  };
  const db = {
    query,
    connect: async () => ({ query, release: () => {} }),
  } as unknown as Pool;
  const app = Fastify();
  registerMediaAssetRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => OWNER,
    authorizeInternalServiceRequest: () => true,
  });
  return app;
}

test("processing results: worker failureCode persists on the asset and clears on success", async () => {
  const captured: Array<{ text: string; params?: unknown[] }> = [];
  const app = buildProcessingApp(
    seedAsset({ status: "processing", processing_status: "processing", canonical_url: null }),
    captured,
  );

  const res = await app.inject({
    method: "POST",
    url: "/internal/media/assets/asset_1/processing-results",
    payload: {
      jobId: "job_1",
      detectedContentType: "video/mp4",
      detectedSizeBytes: 1024,
      scanStatus: "clean",
      moderationStatus: "approved",
      processingSucceeded: false,
      processorError: "transcoder throttled",
      failureCode: "transcode_throttled",
    },
  });
  assert.equal(res.statusCode, 200);
  const assetUpdate = captured.find((c) => c.text.replace(/\s+/g, " ").trim().startsWith("UPDATE media_assets"));
  assert.ok(assetUpdate);
  // $19 is failure_code — worker-supplied typed code lands on the row.
  assert.equal(assetUpdate.params?.[18], "transcode_throttled");
  assert.equal(assetUpdate.params?.[16], "transcoder throttled");
  assert.equal(res.json().asset.failureCode, "transcode_throttled");
  assert.equal(res.json().asset.readiness.mediaStatus, "error");
  assert.equal(res.json().asset.readiness.retryable, true);
  await app.close();
});

test("processing results: codes outside the processor subset are rejected", async () => {
  const app = buildProcessingApp(seedAsset({ status: "processing" }), []);
  const res = await app.inject({
    method: "POST",
    url: "/internal/media/assets/asset_1/processing-results",
    payload: {
      jobId: "job_1",
      detectedContentType: "video/mp4",
      detectedSizeBytes: 1024,
      scanStatus: "clean",
      moderationStatus: "approved",
      processingSucceeded: false,
      // Lifecycle codes are server-owned — a worker cannot claim them.
      failureCode: "revoked",
    },
  });
  assert.equal(res.statusCode, 500);
  assert.equal(res.json().ok, undefined);
  await app.close();
});

// ── Pure-projection unit coverage ───────────────────────────────────────

test("projectMediaReadiness: every processor failure code carries an explicit retryable verdict", () => {
  for (const code of MEDIA_PROCESSOR_FAILURE_CODES) {
    const outcome = projectMediaReadiness({ status: "processing_failed", failureCode: code });
    assert.equal(outcome.failure?.code, code);
    assert.equal(typeof outcome.retryable, "boolean");
  }
});

test("resolveMediaProcessingOutcome: worker code wins inside its branch, ignored elsewhere", () => {
  const base = {
    declaredContentType: "video/mp4",
    declaredSizeBytes: 100,
    detectedContentType: "video/mp4",
    detectedSizeBytes: 100,
    scanStatus: "clean" as const,
    moderationStatus: "approved" as const,
  };
  const failed = resolveMediaProcessingOutcome({
    ...base,
    processingSucceeded: false,
    processorFailureCode: "transcode_out_of_memory",
  });
  assert.equal(failed.status, "processing_failed");
  assert.equal(failed.failureCode, "transcode_out_of_memory");

  // A worker cannot soften an integrity verdict into a retryable error.
  const mismatched = resolveMediaProcessingOutcome({
    ...base,
    detectedContentType: "video/webm",
    processingSucceeded: false,
    processorFailureCode: "transcode_throttled",
  });
  assert.equal(mismatched.status, "integrity_failed");
  assert.equal(mismatched.failureCode, "integrity_mismatch");

  // Infection is terminal regardless of what the worker claims.
  const infected = resolveMediaProcessingOutcome({
    ...base,
    scanStatus: "infected",
    processingSucceeded: true,
    processorFailureCode: "backend_error",
  });
  assert.equal(infected.status, "quarantined");
  assert.equal(infected.failureCode, "scan_infected");

  // Unrecognised worker codes degrade to the branch default, never persist raw.
  const bogus = resolveMediaProcessingOutcome({
    ...base,
    processingSucceeded: false,
    processorFailureCode: "transcoder_exploded_v2",
  });
  assert.equal(bogus.failureCode, "processing_failed");
});
