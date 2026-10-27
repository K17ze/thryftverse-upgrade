/**
 * Draft resume eligibility — the gating half of Snap's drafts contract.
 *
 * REA evidence (snapchat classes6.dex, com.snap.modules.spotlight_drafts):
 *  - `SpotlightDraftsEligibility` exposes `isSpotlightDraftsEnabled`,
 *    `isPreviewSaveDraftEnabled`, `observeProfileEntryState` and
 *    `filterDraftSourcesIfEnabled` — whether a draft may be presented or
 *    resumed is a verdict, never assumed from its presence in the list.
 *  - `SpotlightDraftsResumeLauncher.resume(String draftId, byte[] payload)`
 *    returns `Promise<...>` — resume is a typed async operation, not a
 *    nullable fetch.
 *
 * This module is the pure decision layer: given what the store actually
 * found for a draft id, it produces the resume verdict the service acts
 * on. It contains no I/O so every branch is unit-testable.
 *
 * Verdict semantics (aligned with SnapDocParseResult in
 * `composition/salvage.ts`):
 *  - `ready`       — payload strict-parses; resume normally.
 *  - `repaired`    — the stored payload only partially validates
 *    (`partial`/`version_mismatch`); the salvaged document opens, but the
 *    stored bytes are never overwritten by the lossy parse.
 *  - `missing`     — no durable payload exists (never saved, deleted, or
 *    pending deletion); nothing to open and nothing to preserve.
 *  - `quarantined` — durable bytes exist but no document could be built;
 *    the draft is marked quarantined in the index so the list can badge
 *    it instead of presenting a dead card. Payloads are never moved or
 *    deleted — a newer build may still parse them.
 */

import type { DocumentParseStatus } from '../projectStore/composition';

/**
 * What the store found for a draft id:
 *  - `absent`      — no payload on any storage path.
 *  - `unreadable`  — bytes existed but could not even be decoded
 *    (malformed JSON / torn write), or the project package's primary and
 *    checkpoint both failed to load.
 *  - DocumentParseStatus — the tolerant-parse outcome for a decodable
 *    payload (`failed` = a document could not be salvaged).
 */
export type DraftPayloadState = 'absent' | 'unreadable' | DocumentParseStatus;

export type DraftResumeStatus = 'ready' | 'repaired' | 'missing' | 'quarantined';

export type DraftResumeReason =
  | 'ok'
  | 'partial-layers'
  | 'version-mismatch'
  | 'not-found'
  | 'pending-deletion'
  | 'unreadable-payload'
  | 'parse-failed';

export interface DraftResumeEligibility {
  status: DraftResumeStatus;
  reason: DraftResumeReason;
  /**
   * Whether the verdict means the draft can be handed to the editor.
   * Snap gates resume on eligibility; callers check this instead of
   * guessing from `document != null` (which conflated missing/corrupt).
   */
  resumable: boolean;
}

/**
 * Map a stored-payload read outcome to a resume verdict. A draft that is
 * pending deletion is handled by the caller (`pending-deletion` reason) —
 * the marker lives outside the payload state.
 */
export function resolveDraftResumeEligibility(
  state: DraftPayloadState,
): DraftResumeEligibility {
  switch (state) {
    case 'success':
      return { status: 'ready', reason: 'ok', resumable: true };
    case 'partial':
      return { status: 'repaired', reason: 'partial-layers', resumable: true };
    case 'version_mismatch':
      return { status: 'repaired', reason: 'version-mismatch', resumable: true };
    case 'absent':
      return { status: 'missing', reason: 'not-found', resumable: false };
    case 'unreadable':
      return { status: 'quarantined', reason: 'unreadable-payload', resumable: false };
    case 'failed':
      return { status: 'quarantined', reason: 'parse-failed', resumable: false };
  }
}

/** A draft pending deletion cannot be resumed — it is already leaving. */
export const PENDING_DELETION_ELIGIBILITY: DraftResumeEligibility = {
  status: 'missing',
  reason: 'pending-deletion',
  resumable: false,
};
