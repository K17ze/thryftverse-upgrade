/**
 * Web appeals service — mirrors frontend/src/services/profileApi.ts
 * (fetchDecisionSummary / appealDecisionOnApi) against the real DSA
 * Article 20 routes in backend/api/src/routes/appeals.ts:
 *
 *  - GET /appeals/:decisionId — user-facing summary of a moderation
 *    decision, owner-scoped (403 when the decision doesn't affect the
 *    caller, 404 when it doesn't exist).
 *  - POST /appeals {decisionId, grounds, evidence_uris?} — files the
 *    appeal; 201 returns {ok, appealId}. Known refusal codes:
 *    APPEAL_VALIDATION_ERROR (400), DECISION_NOT_FOUND (404),
 *    APPEAL_NOT_AUTHORIZED (403), APPEAL_WINDOW_EXPIRED (409 — the
 *    6-month complaint window closed), APPEAL_ALREADY_EXISTS (409).
 */

import { fetchJson } from '../http';

/** The decision summary — field-for-field the route's `decision` payload. */
export interface AppealDecisionSummary {
  id: string;
  /** Internal decision enum (restrict / escalate / emergency_hold / …). */
  decision: string;
  /** The user-facing reason code attached to the decision. */
  userReasonCode: string;
  /** The decision's plain-language summary (internal_reason on the wire). */
  summary: string;
  decidedAt: string;
  durationKind: 'permanent' | 'temporary';
  durationUntil: string | null;
  /** Server-computed DSA Art. 20 window — appeals close 6 months after
   *  the decision was communicated. */
  withinComplaintWindow: boolean;
}

/** GET /appeals/:decisionId — the decision the member is appealing. */
export async function fetchAppealDecision(
  decisionId: string,
  signal?: AbortSignal,
): Promise<AppealDecisionSummary> {
  const payload = await fetchJson<{
    ok: boolean;
    decision: AppealDecisionSummary;
  }>(`/appeals/${encodeURIComponent(decisionId)}`, undefined, { signal });
  if (!payload.ok || !payload.decision) {
    throw new Error('Decision not found');
  }
  return payload.decision;
}

/**
 * POST /appeals — the mobile appealDecisionOnApi contract: `evidence_uris`
 * rides only when present (the schema caps at 10 verified URLs).
 */
export async function submitAppeal(input: {
  decisionId: string;
  grounds: string;
  evidenceUris?: string[];
}): Promise<{ ok: boolean; appealId: string }> {
  const body: Record<string, unknown> = {
    decisionId: input.decisionId,
    grounds: input.grounds,
  };
  if (input.evidenceUris && input.evidenceUris.length > 0) {
    body.evidence_uris = input.evidenceUris;
  }
  return fetchJson<{ ok: boolean; appealId: string }>('/appeals', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
