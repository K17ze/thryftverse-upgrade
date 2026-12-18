/**
 * The co-own compliance denials a user can resolve themselves — and the
 * ONE recovery each routes to (web port of native
 * frontend/src/utils/coOwnComplianceDenials.ts, commit eec2ad7df).
 *
 * The co-own eligibility family (backend lib/compliance.ts
 * evaluateMarketEligibility, surfaced through GET /co-own/eligibility/:assetId
 * and re-enforced transactionally on every co-own money mutation) fails
 * closed on a list of codes. Most are NOT user-resolvable:
 *   - SANCTIONS_BLOCKED / TRADING_DISABLED / JURISDICTION_BLOCKED /
 *     JURISDICTION_RULE_MISSING / SANCTIONS_REVIEW_REQUIRED — operator or
 *     policy states; nothing the user does in the app changes them.
 *   - MAX_ORDER_NOTIONAL_EXCEEDED / MAX_DAILY_NOTIONAL_EXCEEDED /
 *     MAX_OPEN_ORDERS_EXCEEDED — limit states, not identity states.
 *   - ASSET_NOT_FOUND / ASSET_CLOSED / ASSET_NOT_LIVE / ALREADY_FULL_OWNER
 *     — asset lifecycle states, not user states.
 *
 * The KYC family and the risk disclosure ARE user-resolvable, and each has
 * exactly one working recovery in the app:
 *   - KYC_REQUIRED / KYC_LEVEL_INSUFFICIENT / WALLET_CAPABILITY_KYC_REQUIRED
 *     → complete identity verification (the /verification flow; completing
 *     it lifts the denial). This is the identityVerificationDenial
 *     convention extended to the market-eligibility KYC codes — "Only this
 *     code routes a money surface to verification" — a denial that routes
 *     somewhere that cannot fix it is worse than no action at all.
 *   - RISK_DISCLOSURE_REQUIRED → accept the active co-own risk disclosure
 *     (the consent mutation records the server-side user_consents row that
 *     satisfies the gate; the local flag is only a UX cache).
 *
 * The mapping keys off the machine CODE, never the server's prose — the
 * same messages reach every locale and a string match would break on the
 * first rewording.
 */

export type CoOwnComplianceRecovery = 'verify_identity' | 'accept_risk_disclosure';

/** Codes whose denial is "complete identity verification". */
const VERIFY_IDENTITY_CODES: ReadonlySet<string> = new Set([
  'KYC_REQUIRED',
  'KYC_LEVEL_INSUFFICIENT',
  'WALLET_CAPABILITY_KYC_REQUIRED',
]);

/** The one disclosure code whose denial is "accept the risk disclosure". */
const RISK_DISCLOSURE_CODE = 'RISK_DISCLOSURE_REQUIRED';

/**
 * Asset lifecycle codes owned by the eligibility probe's message
 * precedence: when one is present the alert's message is the asset's, not
 * the compliance decision's — an identity recovery beside asset copy would
 * mismatch the text on the card, so no action is offered.
 */
const ASSET_OWNED_CODES: ReadonlySet<string> = new Set([
  'ASSET_NOT_FOUND',
  'ASSET_CLOSED',
  'ALREADY_FULL_OWNER',
]);

/**
 * The recovery for a single compliance denial code (money-mutation
 * rejections — the syndicate contribution path, order placement). Null for
 * every code the user cannot fix themselves: those stay text-only.
 */
export function coOwnComplianceRecovery(
  code: string | null | undefined,
): CoOwnComplianceRecovery | null {
  if (!code) return null;
  if (VERIFY_IDENTITY_CODES.has(code)) return 'verify_identity';
  if (code === RISK_DISCLOSURE_CODE) return 'accept_risk_disclosure';
  return null;
}

/**
 * The recovery for the advisory eligibility probe's reasonCodes (the
 * trade surface's restricted state). The probe stacks asset lifecycle
 * codes ahead of the compliance decision's code; when an asset-owned code
 * is present the displayed message is the asset's, so no recovery is
 * offered. Otherwise the first resolvable code in the list decides — the
 * KYC family verifies identity, the disclosure code accepts the
 * disclosure, and limit/sanctions/jurisdiction codes (never resolvable)
 * leave the state text-only.
 */
export function coOwnEligibilityRecovery(
  reasonCodes: readonly string[] | null | undefined,
): CoOwnComplianceRecovery | null {
  if (!reasonCodes || reasonCodes.length === 0) return null;
  if (reasonCodes.some((code) => ASSET_OWNED_CODES.has(code))) return null;
  for (const code of reasonCodes) {
    const recovery = coOwnComplianceRecovery(code);
    if (recovery) return recovery;
  }
  return null;
}