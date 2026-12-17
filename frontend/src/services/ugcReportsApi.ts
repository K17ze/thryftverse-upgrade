import { ApiRequestError, fetchJson } from '../lib/apiClient';

/**
 * Polymorphic UGC report — one backend endpoint (`POST /ugc/reports`)
 * covers every content surface that has no dedicated report route:
 * looks, look comments, posters, public moodboards, moodboard comments and
 * listing Q&A. Reports bridge into the safety case graph server-side.
 *
 * Evidence attaches as structured rows (`ugc_report_evidence`), never folded
 * into `details`. The server validates every URI against media assets the
 * reporter owns — a rejected attachment fails the submission with a 422 and
 * a per-URI `rejectedEvidence` list, recoverable by removing/replacing the
 * attachment and resubmitting (the idempotency key makes that safe).
 */
export type UgcSubjectType =
  | 'look'
  | 'look_comment'
  | 'poster'
  // A public board's own title/description/cover. The board's comments have
  // always been reportable as 'moodboard_comment'; the subject here is the
  // board row itself (resolved through its creator).
  | 'moodboard'
  | 'moodboard_comment'
  | 'listing_qa';

export type UgcReportReason =
  | 'spam'
  | 'inappropriate'
  | 'counterfeit'
  | 'harassment'
  | 'off_platform'
  | 'hate_speech'
  | 'prohibited'
  | 'scam'
  | 'misinformation'
  | 'privacy'
  | 'impersonation'
  | 'minor_safety'
  | 'other';

/** A persisted evidence reference — what the reporter attached, resolved. */
export interface UgcReportEvidenceRef {
  uri: string;
  mediaAssetId: string;
}

export type UgcEvidenceRejectionCode = 'unknown' | 'not_ready' | 'unusable';

export interface UgcEvidenceRejection {
  uri: string;
  code: UgcEvidenceRejectionCode;
}

export interface UgcReportResult {
  reportId: string;
  duplicated: boolean;
  evidence: UgcReportEvidenceRef[];
}

/**
 * Extracts the per-attachment rejection list from a failed report call.
 * Returns null for any error that is not the server's evidence-rejection
 * contract, so callers branch on a typed shape rather than string-sniffing.
 */
export function rejectedEvidenceFromError(
  error: unknown,
): UgcEvidenceRejection[] | null {
  if (!(error instanceof ApiRequestError)) return null;
  const details = error.details;
  if (
    details === null ||
    typeof details !== 'object' ||
    (details as { code?: unknown }).code !== 'UGC_REPORT_EVIDENCE_REJECTED'
  ) {
    return null;
  }
  const rejected = (details as { rejectedEvidence?: unknown }).rejectedEvidence;
  if (!Array.isArray(rejected)) return null;
  return rejected
    .filter(
      (item): item is UgcEvidenceRejection =>
        item !== null &&
        typeof item === 'object' &&
        typeof (item as UgcEvidenceRejection).uri === 'string' &&
        typeof (item as UgcEvidenceRejection).code === 'string',
    )
    .map((item) => ({ uri: item.uri, code: item.code }));
}

export async function reportUgcContent(
  subjectType: UgcSubjectType,
  subjectId: string,
  reason: UgcReportReason,
  details?: string,
  evidenceUris?: string[],
  /**
   * Caller-supplied stable key. The server resolves `reportId` from a
   * duplicate key, so callers MUST reuse the same key on retry rather than
   * minting a fresh one per attempt (which is why there is deliberately no
   * `Date.now()` default here).
   */
  idempotencyKey?: string,
): Promise<UgcReportResult> {
  const response = await fetchJson<{
    ok: boolean;
    reportId: string;
    duplicated: boolean;
    evidence?: UgcReportEvidenceRef[];
  }>(
    '/ugc/reports',
    {
      method: 'POST',
      body: JSON.stringify({
        subjectType,
        subjectId,
        reason,
        details: details ?? undefined,
        evidence_uris: evidenceUris?.length ? evidenceUris : undefined,
        idempotencyKey,
      }),
    },
  );
  return {
    reportId: response.reportId,
    duplicated: response.duplicated ?? false,
    evidence: Array.isArray(response.evidence) ? response.evidence : [],
  };
}
