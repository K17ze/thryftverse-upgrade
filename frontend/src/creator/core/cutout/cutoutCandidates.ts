/**
 * cutoutCandidates — automatic cutout candidates via the server
 * media-enhancement provider.
 *
 * Benchmark (`snap_editor_scissor_tool`, research doc 121 §A.7): Snap's
 * scissor tool calls `cutoutsProvider.getCutouts(mediaListId)` and shows
 * N candidate cutouts with per-candidate load states ("Finding
 * Stickers…"). This module is our `cutoutsProvider` seam.
 *
 * PROVIDER TRUTH (AGENTS.md §11 — never fake a capability):
 *   - There is NO on-device subject segmentation in this build. The
 *     installed `react-native-vision-camera-mlkit` module exposes barcode
 *     scanning and text recognition only — no subject-lift API.
 *   - The one real provider contract is the server-side
 *     `/media-enhancement` job pipeline (`services/aiPhotoEnhancementApi`),
 *     which advertises a `background_removal` operation when — and only
 *     when — the backend has a provider configured. Its capability probe
 *     is fail-closed: unreachable backend → `available: false`.
 *   - The provider returns ONE subject cutout per job, not N. The UI
 *     honestly renders the candidates the provider yields; it never
 *     pads the rail with fabricated candidates.
 *   - When the probe reports unavailable, callers must render nothing —
 *     no rail, no disabled teaser. A capability that does not exist is
 *     not a UI element.
 *
 * Failure attribution: provider errors surface as `CutoutProviderError`
 * with `source: 'media-enhancement'` and the server's reason code, so
 * the sheet can say *which* system failed — the equivalent of Snap's
 * attributed `[ScissorActivatorPlugin] Couldn't create custom sticker`.
 */
import {
  applyEnhancement,
  fetchEnhancementCapability,
  EnhancementCapabilityError,
  type EnhancementOption,
  type EnhancementProvenance,
} from '../../../services/aiPhotoEnhancementApi';

// ── Public types ────────────────────────────────────────────────────

/** Per-candidate load state, mirroring Snap's `cutoutLoadStates`. */
export type CutoutCandidateState = 'loading' | 'ready' | 'error';

/** A single candidate the user can tap to adopt as the mask seed. */
export interface CutoutCandidate {
  id: string;
  /** i18n-independent identity; the UI renders its own label. */
  kind: 'subject';
  state: CutoutCandidateState;
  /** The provider-attributed image URI once ready (transparent PNG). */
  uri?: string;
  /** Error code for honest attribution when state === 'error'. */
  errorCode?: CutoutErrorCode;
}

export type CutoutErrorCode =
  | 'unavailable' // backend reports no provider / op not allowed
  | 'rejected' // job failed / policy_rejected / cancelled / expired
  | 'network'; // transport failure reaching the job API

/** Attributed provider failure — carries which system failed and why. */
export class CutoutProviderError extends Error {
  readonly code: CutoutErrorCode;
  /** The subsystem that produced the failure, for honest attribution. */
  readonly source: 'media-enhancement';
  readonly reason: string;

  constructor(code: CutoutErrorCode, reason: string) {
    super(`Cutout provider (${'media-enhancement'}): ${reason}`);
    this.name = 'CutoutProviderError';
    this.code = code;
    this.source = 'media-enhancement';
    this.reason = reason;
  }
}

/** What the sheet needs to know about provider availability. */
export interface CutoutProviderProbe {
  available: boolean;
  /** Server operation id to submit, when available. */
  operationId: string | null;
  /** Backend-supplied reason when unavailable (e.g. 'no_provider_configured'). */
  reason: string | null;
}

// ── Pure selection (unit-tested without network) ────────────────────

/**
 * Pick the operation that can produce a subject cutout. The capability
 * payload is the contract: only `background_removal` operations are
 * eligible, and only ids the server actually advertised.
 */
export function selectCutoutOperation(
  operations: EnhancementOption[],
): EnhancementOption | null {
  return operations.find((op) => op.type === 'background_removal') ?? null;
}

/**
 * Map an arbitrary provider failure to an attributed CutoutErrorCode.
 * Pure — exported for tests and for the sheet's error rendering.
 */
export function cutoutErrorCode(err: unknown): CutoutErrorCode {
  if (err instanceof CutoutProviderError) return err.code;
  if (err instanceof EnhancementCapabilityError) return 'unavailable';
  const message = err instanceof Error ? err.message : String(err);
  return /timed out|network|fetch|failed|rejected|cancelled|expired/i.test(message)
    ? 'rejected'
    : 'network';
}

// ── Provider glue (fail-closed) ─────────────────────────────────────

/**
 * Probe whether an automatic cutout provider is reachable and
 * authorised. Fail-closed: any fetch failure resolves to unavailable
 * (the enhancement API already swallows transport errors into
 * `available: false`; this adds the operation check).
 */
export async function probeCutoutProvider(): Promise<CutoutProviderProbe> {
  try {
    const capability = await fetchEnhancementCapability();
    if (!capability.available) {
      return {
        available: false,
        operationId: null,
        reason: capability.reason ?? 'capability_unavailable',
      };
    }
    const op = selectCutoutOperation(capability.operations);
    if (!op) {
      return {
        available: false,
        operationId: null,
        reason: 'no_cutout_operation',
      };
    }
    return { available: true, operationId: op.id, reason: null };
  } catch {
    return { available: false, operationId: null, reason: 'probe_failed' };
  }
}

export interface CutoutCandidateResult {
  /** Local/remote URI of the transparent-PNG candidate. */
  uri: string;
  /** Provenance carried onto the MaskRef audit metadata. */
  provenance: EnhancementProvenance;
}

/**
 * Request one automatic cutout candidate for the given image.
 *
 * Submits the server-advertised background-removal operation through the
 * real `/media-enhancement` job pipeline (submit → poll → result) — no
 * fabricated result. Throws `CutoutProviderError` with an attributed
 * code; it never resolves to a fake success.
 */
export async function requestCutoutCandidate(
  imageUri: string,
  operationId: string,
): Promise<CutoutCandidateResult> {
  try {
    const result = await applyEnhancement(imageUri, operationId);
    return { uri: result.enhancedUri, provenance: result.provenance };
  } catch (err) {
    const code = cutoutErrorCode(err);
    const reason =
      err instanceof Error ? err.message : 'cutout_job_failed';
    throw new CutoutProviderError(code, reason);
  }
}
