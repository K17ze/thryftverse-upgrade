import { describe, expect, it } from 'vitest';
import {
  PENDING_DELETION_ELIGIBILITY,
  resolveDraftResumeEligibility,
  type DraftPayloadState,
} from './draftEligibility';

// Snap parity (com.snap.modules.spotlight_drafts): resume is a typed
// verdict — the SpotlightDraftsEligibility gate decides whether a draft
// may open, and an unrecoverable payload quarantines instead of crashing
// or silently presenting a dead card.

describe('resolveDraftResumeEligibility', () => {
  it.each([
    ['success', 'ready', 'ok'],
    ['partial', 'repaired', 'partial-layers'],
    ['version_mismatch', 'repaired', 'version-mismatch'],
    ['absent', 'missing', 'not-found'],
    ['unreadable', 'quarantined', 'unreadable-payload'],
    ['failed', 'quarantined', 'parse-failed'],
  ] as const)('maps %s → %s/%s', (state: DraftPayloadState, status, reason) => {
    expect(resolveDraftResumeEligibility(state)).toEqual({ status, reason, resumable: status === 'ready' || status === 'repaired' });
  });

  it('quarantines corrupt payloads without marking them resumable', () => {
    for (const state of ['unreadable', 'failed'] as const) {
      const verdict = resolveDraftResumeEligibility(state);
      expect(verdict.resumable).toBe(false);
      expect(verdict.status).toBe('quarantined');
    }
  });

  it('a draft pending deletion is not resumable', () => {
    expect(PENDING_DELETION_ELIGIBILITY).toEqual({
      status: 'missing',
      reason: 'pending-deletion',
      resumable: false,
    });
  });
});
