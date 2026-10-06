/**
 * Per-lot clip egress seam (W29-F).
 *
 * Scope: when a live-shopping lot goes live, a room-composite egress is
 * started on the session's LiveKit room; when the lot closes (hammer/sold,
 * passed, or cancelled) the egress is stopped. The resulting clip object is
 * confirmed asynchronously — the `egress_ended` webhook in
 * routes/streaming.ts matches `EgressInfo.egressId` back to
 * `live_lots.clip_egress_id` and persists the artifact URL onto
 * `live_lots.clip_url`. GET /orders/:id/sale-receipt (W28-A) then answers
 * 'available' with source 'lot_clip' only for URLs that webhook actually
 * persisted — nothing here fabricates a URL.
 *
 * Honesty contract:
 * - Unconfigured (LIVEKIT_EGRESS_ENABLED unset/false, or missing LiveKit
 *   credentials) → the registered provider is a disabled no-op. Start/stop
 *   are truthful no-ops and `lotEgressConfigured()` reports false so the
 *   receipt can keep 'recording_disabled'/'pending' accurate.
 * - A start failure never breaks the lot lifecycle — the DB glue below is
 *   best-effort and logs, and the lot row keeps clip_egress_status 'none'
 *   (honest: no egress is in flight).
 * - `clip_egress_status` only reaches 'ended'/'failed' from the verified
 *   webhook payload — never assumed at stop time.
 * - Without cloud output (W30-C — LIVEKIT_EGRESS_S3_*, attached to the
 *   EncodedFileOutput as an S3Upload), files land on egress-local storage
 *   and produce no http(s) location; the webhook refuses non-fetchable
 *   URLs, so nothing bogus can reach a receipt.
 *
 * Environment (parsed in config.ts):
 * - LIVEKIT_EGRESS_ENABLED: 'true' to activate (default false)
 * - LIVEKIT_EGRESS_FILE_PREFIX: object-key prefix for clip files
 *   (default 'live-lot-clips'); the per-lot filepath is
 *   `${prefix}/${roomName}/${lotId}.mp4`
 * - LIVEKIT_EGRESS_S3_* (W30-C): bucket/region/access-key/secret — all
 *   four required together — plus endpoint (optional, for S3-compatible
 *   stores like Cloudflare R2 / Backblaze B2 / MinIO) and force-path-style
 *   (optional). Configured → the clip lands in object storage and the
 *   webhook receives a fetchable location; unset → plain local file
 *   output and no fetchable clip_url is ever produced.
 * - Reuses LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET.
 */

import type { Pool } from 'pg';
import { config } from '../../config.js';
import { logger } from '../logger.js';

// ── Types ──────────────────────────────────────────────────────────────

/** Persisted on live_lots.clip_egress_status (migration 353). 'ended' and
 *  'failed' are terminal and are only ever written by the verified
 *  egress_ended webhook. */
export type LotClipEgressStatus = 'none' | 'recording' | 'ended' | 'failed';

export interface LotEgressStartInput {
  /** live_lots.id — embedded in the clip object key. */
  lotId: string;
  /** LiveKit room name — equal to live_shopping_sessions.id. */
  roomName: string;
  /** live_lots.lot_number — carried for observability only. */
  lotNumber: number;
}

/** Cloud output for the per-lot clip egress (W30-C). When present, the
 *  EncodedFileOutput carries an S3Upload so the clip lands in object
 *  storage — the only output that produces a fetchable clip_url. */
export interface LotEgressS3Config {
  bucket: string;
  region: string;
  accessKey: string;
  secret: string;
  /** Custom endpoint for S3-compatible stores (R2/B2/MinIO); '' for AWS S3. */
  endpoint: string;
  forcePathStyle: boolean;
}

/** The subset of livekit-server-sdk classes needed to build the output —
 *  structurally satisfied by the real module so the provider can pass the
 *  result of its lazy dynamic import (and tests can pass the real module
 *  directly). */
interface LivekitEgressSdk {
  EncodedFileOutput: typeof import('livekit-server-sdk').EncodedFileOutput;
  EncodedFileType: typeof import('livekit-server-sdk').EncodedFileType;
  S3Upload: typeof import('livekit-server-sdk').S3Upload;
}

/**
 * Builds the EncodedFileOutput for one lot clip: an S3Upload output when
 * cloud output is configured (the file lands in the bucket and produces a
 * fetchable location), a plain file output otherwise (egress-local file —
 * no fetchable URL, and the webhook honestly refuses to persist one).
 *
 * The SDK classes are passed in rather than imported here so the provider's
 * lazy dynamic import stays the only production load path; tests call this
 * directly with the real module.
 */
export function buildLotClipOutput(
  sdk: LivekitEgressSdk,
  input: { filepath: string; s3: LotEgressS3Config | null },
): import('livekit-server-sdk').EncodedFileOutput {
  const output = new sdk.EncodedFileOutput({
    fileType: sdk.EncodedFileType.MP4,
    filepath: input.filepath,
  });
  if (input.s3) {
    output.output = {
      case: 's3',
      value: new sdk.S3Upload({
        accessKey: input.s3.accessKey,
        secret: input.s3.secret,
        region: input.s3.region,
        endpoint: input.s3.endpoint,
        bucket: input.s3.bucket,
        forcePathStyle: input.s3.forcePathStyle,
      }),
    };
  }
  return output;
}

export type LotEgressStartResult =
  | { started: true; egressId: string }
  | { started: false; reason: 'disabled' | 'provider_error'; detail?: string };

export type LotEgressStopResult =
  | { stopped: true }
  | { stopped: false; reason: 'disabled' | 'provider_error'; detail?: string };

export interface LotEgressProvider {
  readonly name: string;
  /** Whether this provider will actually drive a real egress. */
  readonly enabled: boolean;
  startLotEgress(input: LotEgressStartInput): Promise<LotEgressStartResult>;
  stopLotEgress(egressId: string): Promise<LotEgressStopResult>;
}

// ── Disabled provider (unconfigured installs) ─────────────────────────

export class DisabledLotEgressProvider implements LotEgressProvider {
  readonly name = 'disabled';
  readonly enabled = false;

  async startLotEgress(): Promise<LotEgressStartResult> {
    return { started: false, reason: 'disabled' };
  }

  async stopLotEgress(): Promise<LotEgressStopResult> {
    return { stopped: false, reason: 'disabled' };
  }
}

// ── LiveKit provider ──────────────────────────────────────────────────

/**
 * Real per-lot clip capture via the LiveKit Egress API
 * (`EgressClient.startRoomCompositeEgress` / `stopEgress` from
 * livekit-server-sdk, already a dependency). The egress is scoped to the
 * lot window: it starts when the lot opens and stops at the hammer, so the
 * produced file covers exactly the lot's on-air segment.
 */
export class LiveKitLotEgressProvider implements LotEgressProvider {
  readonly name = 'livekit';
  readonly enabled = true;
  private readonly apiUrl: string;
  private readonly apiKey: string;
  private readonly apiSecret: string;
  private readonly filePrefix: string;
  private readonly s3: LotEgressS3Config | null;
  private egressClient: import('livekit-server-sdk').EgressClient | null = null;

  constructor(cfg: {
    apiUrl: string;
    apiKey: string;
    apiSecret: string;
    filePrefix: string;
    s3?: LotEgressS3Config | null;
  }) {
    this.apiUrl = cfg.apiUrl.replace(/^ws/, 'http').replace(/^wss/, 'https');
    this.apiKey = cfg.apiKey;
    this.apiSecret = cfg.apiSecret;
    this.filePrefix = cfg.filePrefix;
    this.s3 = cfg.s3 ?? null;
  }

  /** Lazily create the EgressClient — same lazy-import pattern as
   *  LiveKitStreamProvider's RoomServiceClient so mock/test installs never
   *  pay the SDK load. */
  private async getEgressClient(): Promise<import('livekit-server-sdk').EgressClient> {
    if (this.egressClient) return this.egressClient;
    const { EgressClient } = await import('livekit-server-sdk');
    this.egressClient = new EgressClient(this.apiUrl, this.apiKey, this.apiSecret);
    return this.egressClient;
  }

  async startLotEgress(input: LotEgressStartInput): Promise<LotEgressStartResult> {
    try {
      const client = await this.getEgressClient();
      const sdk = await import('livekit-server-sdk');
      const output = buildLotClipOutput(sdk, {
        filepath: `${this.filePrefix}/${input.roomName}/${input.lotId}.mp4`,
        s3: this.s3,
      });
      const info = await client.startRoomCompositeEgress(input.roomName, output, {
        layout: 'speaker',
      });
      if (!info.egressId) {
        return {
          started: false,
          reason: 'provider_error',
          detail: 'LiveKit returned no egressId',
        };
      }
      return { started: true, egressId: info.egressId };
    } catch (error) {
      return {
        started: false,
        reason: 'provider_error',
        detail: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async stopLotEgress(egressId: string): Promise<LotEgressStopResult> {
    try {
      const client = await this.getEgressClient();
      await client.stopEgress(egressId);
      return { stopped: true };
    } catch (error) {
      return {
        stopped: false,
        reason: 'provider_error',
        detail: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

// ── Factory ───────────────────────────────────────────────────────────

let cachedProvider: LotEgressProvider | null = null;
let testProvider: LotEgressProvider | null = null;

/**
 * Whether per-lot clip egress is actually configured — the honest gate the
 * sale-receipt metadata reports. True only when the operator opted in AND
 * the LiveKit credentials exist; anything else resolves to the disabled
 * no-op provider.
 */
export function lotEgressConfigured(): boolean {
  return (
    config.livekitEgressEnabled &&
    config.livekitUrl.length > 0 &&
    config.livekitApiKey.length > 0 &&
    config.livekitApiSecret.length > 0
  );
}

/**
 * Whether cloud output is configured for the per-lot clip egress (W30-C) —
 * all four required S3 fields set. Bucket, region, access key and secret
 * must arrive together; endpoint and force-path-style are optional. A
 * partial configuration resolves to the plain local file output rather
 * than a half-aimed upload.
 */
export function lotEgressS3Configured(): boolean {
  return (
    config.livekitEgressS3Bucket.length > 0 &&
    config.livekitEgressS3Region.length > 0 &&
    config.livekitEgressS3AccessKey.length > 0 &&
    config.livekitEgressS3Secret.length > 0
  );
}

export function getLotEgressProvider(): LotEgressProvider {
  if (testProvider) return testProvider;
  if (cachedProvider) return cachedProvider;

  if (!lotEgressConfigured()) {
    cachedProvider = new DisabledLotEgressProvider();
    return cachedProvider;
  }

  cachedProvider = new LiveKitLotEgressProvider({
    apiUrl: config.livekitUrl,
    apiKey: config.livekitApiKey,
    apiSecret: config.livekitApiSecret,
    filePrefix: config.livekitEgressFilePrefix,
    s3: lotEgressS3Configured()
      ? {
          bucket: config.livekitEgressS3Bucket,
          region: config.livekitEgressS3Region,
          accessKey: config.livekitEgressS3AccessKey,
          secret: config.livekitEgressS3Secret,
          endpoint: config.livekitEgressS3Endpoint,
          forcePathStyle: config.livekitEgressS3ForcePathStyle,
        }
      : null,
  });
  return cachedProvider;
}

/** Test seam — inject a mock provider; pass null to restore the factory. */
export function __setLotEgressProviderForTests(provider: LotEgressProvider | null): void {
  testProvider = provider;
}

// ── Lot-lifecycle glue (called at the engine's open/close boundaries) ──

/**
 * Start the per-lot clip egress when a lot goes live. Best-effort by
 * contract: a disabled provider or a provider/DB failure logs and returns —
 * the lot-open response must never fail on recording infra.
 *
 * On a real start the egressId is persisted onto the lot row and
 * clip_egress_status flips to 'recording'. clip_url is reset to NULL so a
 * re-opened lot can never surface a clip from a previous round.
 */
export async function startLotClipEgress(
  db: Pool,
  input: LotEgressStartInput,
): Promise<void> {
  const provider = getLotEgressProvider();
  if (!provider.enabled) return;

  try {
    const result = await provider.startLotEgress(input);
    if (!result.started) {
      logger.warn(
        { lotId: input.lotId, roomName: input.roomName, reason: result.reason, detail: result.detail },
        '[lot-egress] per-lot clip egress did not start',
      );
      return;
    }
    await db.query(
      `UPDATE live_lots
         SET clip_egress_id = $2,
             clip_egress_status = 'recording',
             clip_url = NULL,
             updated_at = NOW()
       WHERE id = $1`,
      [input.lotId, result.egressId],
    );
  } catch (error) {
    logger.warn(
      { err: error, lotId: input.lotId, roomName: input.roomName },
      '[lot-egress] startLotClipEgress failed; lot lifecycle unaffected',
    );
  }
}

/**
 * Stop the per-lot clip egress at the lot-end boundary (sold / passed /
 * cancelled). Best-effort: reads the egressId persisted at start, asks the
 * provider to stop it, and leaves clip_egress_status untouched — the
 * verified egress_ended webhook is the only writer of the terminal
 * 'ended'/'failed' state and of clip_url.
 */
export async function stopLotClipEgress(
  db: Pool,
  input: { lotId: string },
): Promise<void> {
  const provider = getLotEgressProvider();
  if (!provider.enabled) return;

  try {
    const row = await db.query<{ clip_egress_id: string | null }>(
      `SELECT clip_egress_id FROM live_lots WHERE id = $1 LIMIT 1`,
      [input.lotId],
    );
    const egressId = row.rows[0]?.clip_egress_id;
    if (!egressId) return;

    const result = await provider.stopLotEgress(egressId);
    if (!result.stopped) {
      logger.warn(
        { lotId: input.lotId, egressId, detail: result.detail },
        '[lot-egress] per-lot clip egress stop failed',
      );
    }
  } catch (error) {
    logger.warn(
      { err: error, lotId: input.lotId },
      '[lot-egress] stopLotClipEgress failed; lot lifecycle unaffected',
    );
  }
}
