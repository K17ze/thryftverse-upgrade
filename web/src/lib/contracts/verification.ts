/**
 * Verification + trust contracts — web port of the mobile wire shapes in
 * frontend/src/services/marketApi.ts (CoOwnVerificationDemand /
 * SellerVerificationDemand) and frontend/src/services/complianceApi.ts
 * (Dac7TaxInfo). Field names match the backend payloads 1:1 so live mode
 * needs no mapping layer.
 */

// ── Seller verification demands ─────────────────────────────────────────────
// A buyer (or the platform) can demand proof on a Co-Own asset the seller
// issued — authenticity, possession, condition or an in-person inspection.

export type VerificationDemandType =
  | 'authenticity'
  | 'possession'
  | 'condition'
  | 'inspection';

export type VerificationDemandStatus =
  | 'pending'
  | 'responded'
  | 'compliant'
  | 'failed'
  | 'expired'
  | 'withdrawn';

export type InspectorVerdict = 'compliant' | 'failed' | 'inconclusive' | null;

/** GET /co-own/seller/:userId/verification-demands — per-demand row. */
export interface SellerVerificationDemand {
  id: number;
  /** Co-Own asset the demand targets. */
  assetId: string;
  assetTitle: string;
  assetImageUrl: string | null;
  /** Buyer id that raised the demand. */
  requestedBy: string;
  demandType: VerificationDemandType;
  /** ISO deadline — missing it can trigger recourse. */
  deadline: string;
  status: VerificationDemandStatus;
  respondedAt: string | null;
  /** Every evidence item the seller attached, in submission order. `evidenceUrl`
   *  is its first entry and feeds the single-thumbnail rows; the set is what was
   *  actually submitted. Port of frontend/src/services/marketApi.ts. */
  evidenceUrls: string[];
  evidenceUrl: string | null;
  evidenceNotes: string | null;
  inspectorVerdict: InspectorVerdict;
  createdAt: string;
}

// ── DAC7 tax information ────────────────────────────────────────────────────
// EU DAC7 directive: platforms report seller tax data to EU tax authorities.
// GET/POST /compliance/dac7/:userId — mirrors mobile complianceApi.ts.

export type Dac7Status = 'declared' | 'verified' | 'rejected' | 'expired';

export interface Dac7TaxInfo {
  tin: string;
  taxResidenceCountry: string;
  isEuResident: boolean;
  selfDeclared: boolean;
  selfDeclaredAt: string | null;
  status: Dac7Status;
  verifiedAt: string | null;
  rejectedReason: string | null;
  createdAt: string;
  updatedAt: string;
}

/** POST body for saving DAC7 details. */
export interface Dac7TaxInfoInput {
  tin: string;
  taxResidenceCountry: string;
  isEuResident: boolean;
  selfDeclared: boolean;
}

// ── Country lists (ported from mobile domain/verification.ts) ───────────────

export const EU_COUNTRIES: readonly string[] = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR',
  'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL',
  'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
];

export const UK_COUNTRIES: readonly string[] = ['GB', 'IE'];

/**
 * Tax-residence picker list. 'IE' appears in both the UK list (Common
 * Travel Area grouping) and the EU list — deduped so the chip row never
 * repeats a country.
 */
export const TAX_RESIDENCE_COUNTRIES: readonly string[] = [
  ...new Set([...UK_COUNTRIES, ...EU_COUNTRIES]),
];

// ── Order verification records (O3) ─────────────────────────────────────────
// The durable VerificationRecord — a produced QC artefact, distinct from the
// ephemeral Redis authentication pipeline (OrderAuthentication in domain.ts)
// and from the Co-Own demands above. Wire shape mirrors
// GET /orders/:orderId/verification 1:1; both buyer and seller receive the
// same payload, so nothing party-private may be added here.

/** remote_check — verify-then-dispatch on evidence (no hub exists);
 *  pre_verified — the listing carried a live verification at checkout. */
export type VerificationPath = 'remote_check' | 'pre_verified';

export type VerificationRecordStatus =
  | 'requested'
  | 'in_triage'
  | 'in_review'
  | 'verdict_recorded'
  | 'verified'
  | 'rejected'
  | 'cancelled';

/** Three-state verdict — an authentic item can still differ from its
 *  listing; authenticity_result is a separate projection. */
export type VerificationVerdict =
  | 'matches'
  | 'differs_acceptable'
  | 'differs_drastically';

export type VerificationCheckState =
  | 'unchecked'
  | 'pass'
  | 'fail'
  | 'not_applicable';

export type VerificationMethod = 'ai_photo_triage' | 'remote_expert' | 'lab';

/** The authenticity projection is separate from the listing-match verdict. */
export type VerificationAuthenticityResult =
  | 'authentic'
  | 'counterfeit'
  | 'inconclusive';

export type VerificationBuyerDecision =
  | 'accepted'
  | 'refund_requested'
  | 'auto_refund';

export interface OrderVerificationCheck {
  checkCode: string;
  label: string;
  /** Required checks gate the verdict — the backend refuses to record one
   *  while any required row is still 'unchecked'. */
  required: boolean;
  state: VerificationCheckState;
  /** Inspector note — party-visible on fail/not_applicable. */
  note: string | null;
  /** QC evidence photos — media_assets refs projected to {id, url}. */
  evidenceMedia: { id: string; url: string }[];
  checkedAt?: string | null;
}

export interface OrderVerificationTimelineEntry {
  type: string;
  at: string;
  actorKind: 'buyer' | 'seller' | 'inspector' | 'system';
  detail?: string | null;
}

/** GET /orders/:orderId/verification → verification payload (null = none). */
export interface OrderVerificationRecord {
  recordId: string;
  path: VerificationPath;
  status: VerificationRecordStatus;
  /** What was actually examined — method disclosure is part of the verdict's
   *  honesty contract: remote paths never imply physical custody. */
  method: VerificationMethod | null;
  methodLabel: string | null;
  verdict: VerificationVerdict | null;
  verdictNotes: string | null;
  verdictRecordedAt: string | null;
  authenticityResult?: VerificationAuthenticityResult | null;
  checks: OrderVerificationCheck[];
  slaDueAt: string | null;
  slaBreachedAt: string | null;
  /** Buyer decision window — set only on differs_* verdicts; silence at the
   *  deadline means auto_refund, never auto-accept. */
  buyerDecisionDueAt: string | null;
  buyerDecision: VerificationBuyerDecision | null;
  buyerDecidedAt?: string | null;
  certificateId: string | null;
  dispatchReleasedAt?: string | null;
  timeline: OrderVerificationTimelineEntry[];
}

/**
 * The server-published verification rule on checkout payloads — quote and
 * confirm responses expose this so the client never owns the auto-include
 * threshold (it used to be the fixture-only AUTHENTICATION_THRESHOLD_GBP).
 * Absent on pre-migration backends — callers must not re-derive it.
 */
export interface CheckoutVerification {
  requested: boolean;
  autoIncluded: boolean;
  thresholdGbp: number;
  /** Published remote_check promise — verdict SLA in business days. */
  slaBusinessDays?: number | null;
  path?: VerificationPath | null;
  /** The produced record id, once the order transaction created/rebound
   *  one (POST /orders and PATCH /orders/:id/checkout responses). */
  recordId?: string | null;
}

/**
 * The published remote_check verdict promise (spec §2.3): a verdict within 2
 * business days of payment. A documented product commitment like
 * DISPATCH_SLA_DAYS — the server's payload value wins when it publishes one.
 */
export const VERIFICATION_SLA_BUSINESS_DAYS = 2;

/**
 * The standard check catalogue (checksVersion 1). Used ONLY to render the
 * pre-seed checklist skeleton — a 'requested' record has no check rows yet
 * but the published check set is real, so each row shows honestly as
 * "not yet checked". Server-seeded rows always win when present.
 */
export const VERIFICATION_CHECK_CATALOGUE: readonly {
  checkCode: string;
  label: string;
  required: boolean;
}[] = [
  {
    checkCode: 'item_identity',
    label: 'Item matches listing title, brand and variant',
    required: true,
  },
  {
    checkCode: 'condition_vs_listing',
    label: "Condition consistent with the listing's declared condition",
    required: true,
  },
  {
    checkCode: 'authenticity_signals',
    label: 'No counterfeit indicators in photos/details',
    required: true,
  },
  {
    checkCode: 'completeness',
    label: 'Accessories/parts described in the listing are present in evidence',
    required: false,
  },
  {
    checkCode: 'photo_evidence_quality',
    label: 'Seller/listing photos are sufficient to judge the above',
    required: true,
  },
];
