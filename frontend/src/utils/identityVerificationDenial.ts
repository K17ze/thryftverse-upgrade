/**
 * The KYC-required wallet denial — the one compliance denial a user can
 * resolve themselves, by completing identity verification.
 *
 * evaluateWalletCapability (backend lib/compliance.ts) fail-closes money
 * operations on a family of codes. Most are NOT user-resolvable:
 *   - WALLET_CAPABILITY_RESTRICTED / SANCTIONS_BLOCK — an operator action;
 *     verification changes nothing.
 *   - WALLET_CAPABILITY_PROFILE_MISSING — the profile read failed (infra);
 *     it is created on the next attempt, and the profile is auto-created
 *     server-side, so routing to verification would misdescribe the fix.
 *   - WALLET_CAPABILITY_AML_UNKNOWN / JURISDICTION_* / VELOCITY_* —
 *     policy or limit states, not identity states.
 *
 * WALLET_CAPABILITY_KYC_REQUIRED is the exception: the denial IS "complete
 * identity verification" (the reason text says so), the verification flow
 * exists, and completing it resolves the denial. Only this code routes a
 * money surface to verification — a denial that routes somewhere that
 * cannot fix it is worse than no action at all.
 */
export const WALLET_DENIAL_IDENTITY_VERIFICATION_CODE = 'WALLET_CAPABILITY_KYC_REQUIRED';

export function isIdentityVerificationDenial(code: string | null | undefined): boolean {
  return code === WALLET_DENIAL_IDENTITY_VERIFICATION_CODE;
}