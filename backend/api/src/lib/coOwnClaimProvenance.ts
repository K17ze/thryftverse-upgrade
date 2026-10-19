// Co-Own trust-claim provenance (R8 / T5).
//
// Dossier claims (appraisal, custody insurance, authenticity) arrive through
// two very different doors: the issuer files them, or a platform reviewer
// verifies them. Until migration 373 both landed in the same columns, so an
// issuer could refresh a third-party valuation's *age* (appraisal_valued_at
// was stamped NOW()) and an issuer-declared insurance line projected with the
// same weight as a verified one.
//
// These helpers are the single source of truth for how a stored claim maps
// to the public provenance tier — the dossier projection must go through
// them so an unreviewed claim can never surface as a verified badge.

/** The two provenance classes persisted on coOwn_assets. */
export type CoOwnClaimProvenance = 'issuer_reported' | 'independently_verified';

export const COOWN_CLAIM_PROVENANCE: {
  readonly issuerReported: 'issuer_reported';
  readonly independentlyVerified: 'independently_verified';
} = {
  issuerReported: 'issuer_reported',
  independentlyVerified: 'independently_verified',
};

/** Claims a platform reviewer can independently verify. */
export type CoOwnReviewableClaim = 'appraisal' | 'custody_insurance';

/**
 * Public projection of a stored provenance class.
 *
 * - No claim → null: a missing claim must not acquire any badge, so callers
 *   pass `claimPresent` derived from the underlying fact (an appraisal value,
 *   an insured flag), not from the provenance column itself.
 * - Only a stored 'independently_verified' (written exclusively by the
 *   reviewer path) projects as verified; everything else — including legacy
 *   rows written before the column existed — is issuer-reported.
 */
export function resolveClaimProvenance(
  stored: string | null | undefined,
  claimPresent: boolean,
): CoOwnClaimProvenance | null {
  if (!claimPresent) return null;
  return stored === 'independently_verified'
    ? 'independently_verified'
    : 'issuer_reported';
}

/**
 * Authenticity is the platform-reviewed claim: 'verified' must be backed by
 * a recorded verification timestamp. A stored 'verified' row without
 * verified_at is an unattributed verification — the dossier downgrades it
 * to 'pending' rather than badge a claim nobody can point to.
 */
export function resolveAuthenticityProjection(
  status: string | null | undefined,
  verifiedAt: string | null | undefined,
): 'unverified' | 'pending' | 'verified' | null {
  if (status == null) return null;
  if (status === 'verified') {
    return verifiedAt ? 'verified' : 'pending';
  }
  if (status === 'pending') return 'pending';
  return 'unverified';
}

/**
 * Days elapsed since the *actual* valuation date. Freshness is derived from
 * when the valuer dated the appraisal, never from when the issuer filed it —
 * that distinction is the whole point of the fix.
 */
export function appraisalAgeDays(
  valuedAt: string | Date | null | undefined,
  nowMs: number = Date.now(),
): number | null {
  if (valuedAt == null) return null;
  const ms = new Date(valuedAt).getTime();
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.floor((nowMs - ms) / (24 * 60 * 60 * 1000)));
}

/**
 * A filed valuation date must parse and must not be in the future. A future
 * valuation date is the same lie as stamping NOW() — it manufactures
 * freshness the document does not have.
 */
export function isAppraisalValuedAtUsable(
  iso: string,
  nowMs: number = Date.now(),
): boolean {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms <= nowMs;
}
