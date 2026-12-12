// ── Typed publish failure reasons ──────────────────────────────────
// SendFlowError.sendFlowReason parity (research §B.3): every failure
// that can leave handlePublish carries a typed `reason` — never a bare
// message string — so the sheet state, the persisted attempt record and
// analytics all branch on the same union.
//
// Mapping rules:
//   - ApiRequestError → status + details.code mapped to a reason; the
//     raw server code is preserved on `serverCode` so no information
//     is lost when the reason buckets several codes.
//   - The async-publish error classes carry their own reasons.
//   - Anything unclassifiable → 'raw': the message is kept verbatim,
//     never fabricated into a bucket it does not belong to.
import { ApiRequestError } from '../../lib/apiClient';
import {
  PublishAsyncFailedError,
  PublishAsyncTimeoutError,
  PublishAsyncUnknownError } from '../../services/creatorPublicationsApi';
import { CreatorDocumentConflictError } from '../../services/creatorDocumentsApi';
import { isNetworkError } from './publishWorkflowShared';

/** Whether a response proves that the publication request was rejected. */
export function isDefinitivePublishRejection(error: unknown): boolean {
  if (!(error instanceof ApiRequestError) || typeof error.status !== 'number') return false;
  if (error.status < 400 || error.status >= 500 || error.status === 408 || error.status === 429) return false;
  const code = readServerCode(error.details);
  return code !== 'IDEMPOTENCY_CONFLICT' && code !== 'IDEMPOTENCY_REPLAY_UNVERIFIABLE';
}

/**
 * The closed union of publish failure reasons. 'raw' is the honest
 * fallback for errors with no typed classification — Snap's
 * `sendFlowReason` contract applied to this pipeline.
 */
export type PublishFailureReason =
  | 'validation'               // document failed structure/publish validation
  | 'draft_save'               // saveDraft() rejected
  | 'media_upload'             // a media upload failed terminally
  | 'media_upload_paused'      // an upload was parked when the send settled
  | 'media_too_large'          // 413 / file-size rejection
  | 'document_conflict'        // 409/412/428 — edited on another device
  | 'document_gone'            // 404 — the server row no longer exists
  | 'publication_rejected'     // other 4xx from the publish/schedule endpoint
  | 'publication_failed'       // server worker reported a terminal failure
  | 'publication_timeout'      // async wait budget exhausted (unknown outcome)
  | 'publication_pending'      // schedule lookup: still processing server-side
  | 'attempt_unavailable'      // no local idempotency key is available to check
  | 'publication_not_found'    // no receipt visible yet; outcome remains unknown
  | 'publication_superseded'   // schedule row cancelled by a newer attempt
  | 'unauthorized'             // 401
  | 'forbidden'                // 403
  | 'rate_limited'             // 429
  | 'server_error'             // 5xx
  | 'network'                  // transport failure — no typed response
  | 'aborted'                  // caller cancelled
  | 'raw';                     // unclassified — message kept verbatim

/**
 * The send-flow error. `reason` is the typed classification; `serverCode`
 * preserves the exact backend code when the server sent one (e.g.
 * DOCUMENT_VERSION_CONFLICT), and `statusCode` the HTTP status.
 */
export class PublishFlowError extends Error {
  readonly reason: PublishFailureReason;
  readonly statusCode?: number;
  readonly serverCode?: string;
  /**
   * When the message is OUR authored fallback (not server/transport
   * words), this is the creator-namespace key that renders it. The state
   * mappers resolve it through `t`; server-authored messages leave it
   * undefined and pass through verbatim.
   */
  readonly messageKey?: string;

  constructor(
    reason: PublishFailureReason,
    message: string,
    opts?: { statusCode?: number; serverCode?: string; messageKey?: string },
  ) {
    super(message);
    this.name = 'PublishFlowError';
    this.reason = reason;
    this.statusCode = opts?.statusCode;
    this.serverCode = opts?.serverCode;
    this.messageKey = opts?.messageKey;
  }
}

/** Server codes that mean "the document was edited elsewhere". */
const DOCUMENT_CONFLICT_CODES: ReadonlySet<string> = new Set([
  'DOCUMENT_VERSION_CONFLICT',
  'DOCUMENT_HASH_CONFLICT',
  'CREATOR_DOCUMENT_VERSION_CONFLICT',
  'CREATOR_DOCUMENT_HASH_CONFLICT',
]);

function readServerCode(details: unknown): string | undefined {
  if (details && typeof details === 'object') {
    const code = (details as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) return code;
  }
  return undefined;
}

function reasonForHttpStatus(status: number, serverCode?: string): PublishFailureReason {
  switch (status) {
    case 401: return 'unauthorized';
    case 403: return 'forbidden';
    case 404: return 'document_gone';
    case 409:
      return serverCode !== undefined && DOCUMENT_CONFLICT_CODES.has(serverCode)
        ? 'document_conflict'
        : 'publication_rejected';
    // Precondition failures — the If-Match/lock contract could not be
    // satisfied, the same family the save path treats as a conflict.
    case 412:
    case 428:
      return 'document_conflict';
    case 413: return 'media_too_large';
    case 429: return 'rate_limited';
    default:
      return status >= 500 ? 'server_error' : 'publication_rejected';
  }
}

/**
 * Classify any error thrown inside the publish pipeline into a
 * `PublishFlowError` with a typed `reason`. Already-typed errors pass
 * through unchanged; unknown shapes degrade to 'raw' — never guessed.
 */
export function toPublishFlowError(err: unknown): PublishFlowError {
  if (err instanceof PublishFlowError) return err;

  if (err instanceof CreatorDocumentConflictError) {
    return new PublishFlowError('document_conflict', err.message, {
      serverCode: err.code,
    });
  }

  if (err instanceof PublishAsyncFailedError) {
    return new PublishFlowError(
      'publication_failed',
      err.failureReason ?? 'The post could not be published.',
      { messageKey: err.failureReason ? undefined : 'publish.publicationFailedFallback' },
    );
  }

  // Checked BEFORE its TimeoutError superclass: the server reported a
  // published row but no authoritative id could be verified. That is the
  // same unknown-outcome state, but timeout copy ("still processing") would
  // misdescribe what the server actually said. A dedicated messageKey keeps
  // the state honest without turning the missing id into success.
  if (err instanceof PublishAsyncUnknownError) {
    return new PublishFlowError(
      'publication_timeout',
      'The publication result could not be confirmed',
      { messageKey: 'publish.networkUnknownDetail' },
    );
  }

  if (err instanceof PublishAsyncTimeoutError) {
    return new PublishFlowError(
      'publication_timeout',
      'Publication is still processing on the server',
      { messageKey: 'publish.stillProcessing' },
    );
  }

  if (err instanceof ApiRequestError) {
    const serverCode = readServerCode(err.details);
    const reason = err.status === undefined
      ? 'network'
      : reasonForHttpStatus(err.status, serverCode);
    return new PublishFlowError(reason, err.message, {
      statusCode: err.status,
      serverCode,
    });
  }

  if (err instanceof Error) {
    if (err.name === 'AbortError') {
      return new PublishFlowError('aborted', err.message);
    }
    return new PublishFlowError(
      isNetworkError(err.message) ? 'network' : 'raw',
      err.message,
    );
  }

  return new PublishFlowError('raw', 'Publishing failed', { messageKey: 'publish.genericError' });
}

/**
 * The value persisted as `PublicationAttempt.failureCode`: the exact
 * server code when one exists, else the typed reason in SNAKE case.
 * Typed either way — a stored failure is always attributable.
 */
export function publishFailureCode(err: PublishFlowError): string {
  return err.serverCode ?? err.reason.toUpperCase();
}
