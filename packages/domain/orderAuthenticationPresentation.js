'use strict';
/**
 * Order authentication presentation — one definition of how the verification
 * pipeline's states read to a buyer or seller.
 *
 * The native app and the browser client each carried a hand-ported copy of
 * this mapper (web's header literally said "1:1 port of the mobile
 * presentation mapper"). The copies were identical except icon vocabulary —
 * which means any future copy or state change had to be made twice, and a
 * missed edit would make one platform describe the same verification state
 * differently. For a surface whose entire job is honest rendering of an
 * authenticity check, that is exactly the drift that must not exist.
 *
 * What this module owns: the status → {label, detail, tone, icon} decision,
 * including the badge-method labels. What stays client-side: the icon
 * vocabulary mapping (the app draws Ionicons names, the web client draws its
 * own glyph set — the domain emits the semantic icon id both map from) and
 * the badge accessor (each client's OrderAuthentication contract nests the
 * badge differently — request.badge on the wire shape, flat badge on the
 * web view-model — so each resolves it before calling).
 *
 * Honesty invariants carried verbatim: 'request_pending' is never dressed up
 * as an in-flight check, no SLA or review timeline is fabricated (the backend
 * exposes none), and every status the API can return has a rendering.
 */

const BADGE_METHOD_LABEL = Object.freeze({
  AI_VERIFIED: 'AI photo triage passed — preliminary check',
  EXPERT_VERIFIED: 'Expert inspection passed',
  LAB_CERTIFIED: 'Laboratory analysis certified',
});

/**
 * @param {object} args
 * @param {string | null | undefined} args.status — the pipeline status from
 *   the client's OrderAuthentication record (may be absent).
 * @param {boolean} [args.verificationRequested] — the durable order flag;
 *   when the pipeline record is absent it decides between 'request_pending'
 *   and 'not_requested'.
 * @param {{ type: string, method: string, certificateId: string } | null} [args.badge]
 *   — the resolved verification badge, or null.
 * @returns {{ label: string, detail: string, tone: string, icon: string } | null}
 */
function resolveOrderAuthenticationPresentation({
  status,
  verificationRequested = false,
  badge = null,
}) {
  const effective = status ??
    (verificationRequested ? 'request_pending' : 'not_requested');

  switch (effective) {
    case 'not_requested':
      return null;
    case 'request_pending':
      return {
        label: 'Verification requested',
        detail: 'Recorded on this order — the check is being set up.',
        tone: 'muted',
        icon: 'shield',
      };
    case 'pending_ai_triage':
      return {
        label: 'Verification in progress',
        detail: 'Photo checks are under way.',
        tone: 'info',
        icon: 'shield',
      };
    case 'ai_triage_complete':
    case 'pending_expert_review':
      return {
        label: 'Verification in progress',
        detail: 'Awaiting expert review.',
        tone: 'info',
        icon: 'shield',
      };
    case 'expert_review_complete':
      return {
        label: 'Verification in progress',
        detail: 'Expert review is complete.',
        tone: 'info',
        icon: 'shield',
      };
    case 'pending_lab_analysis':
    case 'lab_analysis_complete':
      return {
        label: 'Verification in progress',
        detail: 'Lab analysis is under way.',
        tone: 'info',
        icon: 'shield',
      };
    case 'authenticated': {
      const methodLabel = badge ? BADGE_METHOD_LABEL[badge.type] : null;
      return {
        label: 'Verified authentic',
        detail: badge
          ? `${methodLabel ?? badge.method} · Certificate ${badge.certificateId}`
          : 'This item passed verification.',
        tone: 'success',
        icon: 'shieldCheck',
      };
    }
    case 'counterfeit':
      return {
        label: 'Authenticity not confirmed',
        detail: 'Verification could not confirm this item is authentic.',
        tone: 'danger',
        icon: 'alert',
      };
    case 'inconclusive':
      return {
        label: 'Verification inconclusive',
        detail: 'The check could not reach a verdict.',
        tone: 'muted',
        icon: 'help',
      };
    case 'cancelled':
      return {
        label: 'Verification cancelled',
        detail: 'The verification request was cancelled.',
        tone: 'muted',
        icon: 'closeCircle',
      };
    default:
      return null;
  }
}

module.exports = {
  BADGE_METHOD_LABEL,
  resolveOrderAuthenticationPresentation,
};
