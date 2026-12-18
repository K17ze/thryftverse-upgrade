/**
 * coOwnComplianceDenials — the code-mapping contract behind every co-own
 * compliance denial's recovery (2026-12-18 compliance wave).
 *
 * Two consumers share one rule: a denial routes to a recovery ONLY when the
 * machine code names one the user can actually complete in the app —
 *   - the KYC family → identity verification (the identityVerificationDenial
 *     convention extended to the market-eligibility codes);
 *   - RISK_DISCLOSURE_REQUIRED → the disclosure accept flow.
 * Everything else (sanctions, trading disabled, jurisdiction, limits, asset
 * lifecycle) stays text-only: a denial that routes somewhere that cannot
 * fix it is worse than no action at all.
 *
 * The mapping keys off the CODE, never the server's prose — these tests pin
 * both halves: resolvable codes map to their one recovery, and the
 * non-resolvable classes map to nothing.
 */
import { describe, expect, it } from 'vitest';
import {
  coOwnComplianceRecovery,
  coOwnEligibilityRecovery,
} from '../utils/coOwnComplianceDenials';

describe('coOwnComplianceRecovery — single denial codes (money-mutation rejections)', () => {
  it('maps the KYC family to identity verification', () => {
    expect(coOwnComplianceRecovery('KYC_REQUIRED')).toBe('verify_identity');
    expect(coOwnComplianceRecovery('KYC_LEVEL_INSUFFICIENT')).toBe('verify_identity');
    // The wallet-capability KYC code is the identityVerificationDenial
    // convention's own code — same recovery, same rule.
    expect(coOwnComplianceRecovery('WALLET_CAPABILITY_KYC_REQUIRED')).toBe('verify_identity');
  });

  it('maps the risk-disclosure code to the disclosure accept flow', () => {
    expect(coOwnComplianceRecovery('RISK_DISCLOSURE_REQUIRED')).toBe('accept_risk_disclosure');
  });

  it('leaves sanctions, trading-disabled and jurisdiction denials text-only', () => {
    // Operator or policy states — nothing the user does in the app fixes
    // them, so no action may be offered.
    expect(coOwnComplianceRecovery('SANCTIONS_BLOCKED')).toBeNull();
    expect(coOwnComplianceRecovery('SANCTIONS_REVIEW_REQUIRED')).toBeNull();
    expect(coOwnComplianceRecovery('TRADING_DISABLED')).toBeNull();
    expect(coOwnComplianceRecovery('JURISDICTION_BLOCKED')).toBeNull();
    expect(coOwnComplianceRecovery('JURISDICTION_RULE_MISSING')).toBeNull();
  });

  it('leaves limit states text-only — they are not identity states', () => {
    expect(coOwnComplianceRecovery('MAX_ORDER_NOTIONAL_EXCEEDED')).toBeNull();
    expect(coOwnComplianceRecovery('MAX_DAILY_NOTIONAL_EXCEEDED')).toBeNull();
    expect(coOwnComplianceRecovery('MAX_OPEN_ORDERS_EXCEEDED')).toBeNull();
  });

  it('leaves the wallet-capability non-KYC family text-only', () => {
    // The identityVerificationDenial convention's own reasoning: these are
    // operator/policy/infra states, not identity states.
    expect(coOwnComplianceRecovery('WALLET_CAPABILITY_RESTRICTED')).toBeNull();
    expect(coOwnComplianceRecovery('WALLET_CAPABILITY_PROFILE_MISSING')).toBeNull();
    expect(coOwnComplianceRecovery('WALLET_CAPABILITY_AML_UNKNOWN')).toBeNull();
  });

  it('fails closed on null/undefined/empty codes', () => {
    expect(coOwnComplianceRecovery(null)).toBeNull();
    expect(coOwnComplianceRecovery(undefined)).toBeNull();
    expect(coOwnComplianceRecovery('')).toBeNull();
  });
});

describe('coOwnEligibilityRecovery — the advisory probe’s reasonCodes (trade alert)', () => {
  it('offers the KYC recovery when the KYC code is the decision', () => {
    expect(coOwnEligibilityRecovery(['KYC_REQUIRED'])).toBe('verify_identity');
    expect(coOwnEligibilityRecovery(['KYC_LEVEL_INSUFFICIENT'])).toBe('verify_identity');
  });

  it('offers the disclosure recovery when the disclosure code is the decision', () => {
    expect(coOwnEligibilityRecovery(['RISK_DISCLOSURE_REQUIRED'])).toBe('accept_risk_disclosure');
  });

  it('offers no recovery when an asset lifecycle code owns the message', () => {
    // The probe's message precedence puts asset copy first — an identity
    // recovery beside "this asset is closed" would mismatch the text on
    // the card.
    expect(coOwnEligibilityRecovery(['ASSET_CLOSED', 'KYC_REQUIRED'])).toBeNull();
    expect(coOwnEligibilityRecovery(['ASSET_NOT_FOUND', 'RISK_DISCLOSURE_REQUIRED'])).toBeNull();
    expect(coOwnEligibilityRecovery(['ALREADY_FULL_OWNER', 'KYC_REQUIRED'])).toBeNull();
    // ASSET_NOT_LIVE does not own the message precedence, so the decision
    // code still decides the recovery.
    expect(coOwnEligibilityRecovery(['ASSET_NOT_LIVE', 'KYC_REQUIRED'])).toBe('verify_identity');
  });

  it('offers no recovery for limit, sanctions and jurisdiction decisions', () => {
    expect(coOwnEligibilityRecovery(['SANCTIONS_BLOCKED'])).toBeNull();
    expect(coOwnEligibilityRecovery(['TRADING_DISABLED'])).toBeNull();
    expect(coOwnEligibilityRecovery(['JURISDICTION_BLOCKED'])).toBeNull();
    expect(coOwnEligibilityRecovery(['MAX_DAILY_NOTIONAL_EXCEEDED'])).toBeNull();
  });

  it('fails closed on empty or missing code lists', () => {
    expect(coOwnEligibilityRecovery([])).toBeNull();
    expect(coOwnEligibilityRecovery(null)).toBeNull();
    expect(coOwnEligibilityRecovery(undefined)).toBeNull();
  });
});