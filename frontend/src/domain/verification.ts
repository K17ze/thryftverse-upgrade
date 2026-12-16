import {
  VERIFICATION_TIERS,
  type VerificationTier,
  type VerificationTierInfo } from '../platform/product/listingDetailContract';

/**
 * Pure view-model derivations for the Verification surface — identity (KYC)
 * and DAC7 tax-residence step machines, status copy, and document metadata.
 * No React, no theme, no services: safe to unit-test and reuse.
 */

/**
 * The identity flow has no document step: the backend hands the user off
 * to the provider's hosted capture (Stripe) which collects the document
 * and selfie itself. A local upload would be an orphan — the session
 * endpoint accepts only legalName/dateOfBirth/countryCode.
 */
export type KycStep = 'status' | 'identity' | 'review';
export type Dac7Step = 'status' | 'details' | 'review';

/** The KYC lifecycle values the backend profile can report. */
export type KycStatusValue =
  | 'not_started'
  | 'pending'
  | 'verified'
  | 'rejected'
  | 'expired';

export const EU_COUNTRIES = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR',
  'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL',
  'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
];

export const UK_COUNTRIES = ['GB', 'IE'];

/**
 * DAC7 country-of-residence picker list. 'IE' appears in both the UK list
 * (Common Travel Area grouping) and the EU list — deduped here so the chip
 * row never emits a duplicate React key or a repeated chip.
 */
export const TAX_RESIDENCE_COUNTRIES: readonly string[] = [
  ...new Set([...UK_COUNTRIES, ...EU_COUNTRIES]),
];

export const VERIFICATION_GUIDE_URL = 'https://thryftverse.com/verification';

/**
 * §11 truthfulness: verification status must be backend-authoritative.
 * Local coOwnCompliance.kycVerified is a stale cache that can outlive a
 * revocation — never use it to grant a verified badge.
 */
export function deriveVerificationTierInfo(
  kycBackendVerified: boolean
): VerificationTierInfo {
  const currentTier: VerificationTier | null = kycBackendVerified ? 'id' : null;
  return kycBackendVerified && currentTier
    ? VERIFICATION_TIERS[currentTier]
    : {
        tier: 'email' as const,
        label: 'Unverified',
        icon: 'alert-circle-outline',
        color: 'textSecondary',
        description: 'Verify your identity with a government document to get the trust badge' };
}

/** Lifecycle of the "send verification link" action on the email row. */
export type EmailVerificationSendState = 'idle' | 'sending' | 'sent' | 'error';

/**
 * Copy resolution returns keys in the `verification` i18n namespace —
 * components run them through `t()`. Keeping the selection logic pure
 * keeps the status→copy mapping unit-testable without rendering.
 *
 * The unverified copy states what the row DOES ("send a verification
 * link"), not a claim that mail is already on the way — the old
 * "Pending — check your inbox" was untruthful while no link had ever
 * been sent. Only the `sent` state may claim an inbox.
 */
export function resolveEmailRowKeys(
  emailVerified: boolean,
  sendState: EmailVerificationSendState = 'idle'
): {
  subtitleKey: string;
  valueKey: string;
} {
  if (emailVerified) {
    return { subtitleKey: 'steps.emailConfirmed', valueKey: 'steps.emailValueConfirmed' };
  }
  if (sendState === 'sending') {
    return { subtitleKey: 'steps.emailSubtitleSending', valueKey: 'steps.emailValuePending' };
  }
  if (sendState === 'sent') {
    return { subtitleKey: 'steps.emailSubtitleSent', valueKey: 'steps.emailValuePending' };
  }
  // idle and error both offer the action again; the error surface renders
  // its own resolved message over the subtitle slot.
  return { subtitleKey: 'steps.emailSubtitleSend', valueKey: 'steps.emailValueVerify' };
}

export function resolveIdentityRowKeys(
  status: KycStatusValue | null | undefined
): { subtitleKey: string; valueKey: string } {
  if (status === 'verified') {
    return { subtitleKey: 'steps.identitySubtitleVerified', valueKey: 'steps.identityValueVerified' };
  }
  if (status === 'pending') {
    return { subtitleKey: 'steps.identitySubtitlePending', valueKey: 'steps.identityValuePending' };
  }
  if (status === 'rejected') {
    return { subtitleKey: 'steps.identitySubtitleRejected', valueKey: 'steps.identityValueRejected' };
  }
  if (status === 'expired') {
    return { subtitleKey: 'steps.identitySubtitleExpired', valueKey: 'steps.identityValueExpired' };
  }
  return { subtitleKey: 'steps.identitySubtitleStart', valueKey: 'steps.identityValueStart' };
}

export function resolveDac7RowSubtitleKey(dac7Completed: boolean): string {
  return dac7Completed ? 'dac7.rowCompleted' : 'dac7.rowRequired';
}

export function kycStepKey(step: KycStep): string {
  return step === 'identity' ? 'kyc.identityTitle' : 'kyc.reviewTitle';
}

export function dac7StepKey(step: Dac7Step): string {
  return step === 'details' ? 'dac7.detailsTitle' : 'dac7.reviewTitle';
}

export interface KycIdentityFields {
  fullName: string;
  dob: string;
}

/**
 * Mask raw input to the user-facing `DD/MM/YYYY` format — digits only,
 * slashes inserted as the user types. Shared by the dedicated KYC screen
 * and the embedded flow step so both collect the same contract.
 */
export function formatDobInput(input: string): string {
  const digits = input.replace(/\D/g, '').slice(0, 8);
  if (digits.length > 4) return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
  if (digits.length > 2) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return digits;
}

/** True when the input matches the full `DD/MM/YYYY` mask shape. */
export function isDobMaskComplete(input: string): boolean {
  return /^\d{2}\/\d{2}\/\d{4}$/.test(input.trim());
}

/**
 * The fields the session endpoint actually consumes must be non-empty and
 * the DOB must carry the full mask — anything else would 400 against the
 * backend schema after the user reached the review step.
 */
export function isKycIdentityFormComplete(fields: KycIdentityFields): boolean {
  return Boolean(fields.fullName.trim()) && isDobMaskComplete(fields.dob);
}

/**
 * Normalise the user-facing DD/MM/YYYY date-of-birth mask to the ISO 8601
 * `YYYY-MM-DD` format the KYC session endpoint requires (the backend schema
 * rejects `DD/MM/YYYY`). Already-ISO input and anything else passes through
 * unchanged so backend validation stays authoritative.
 */
export function toIsoDateOfBirth(input: string): string {
  const trimmed = input.trim();
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (match) {
    return `${match[3]}-${match[2]}-${match[1]}`;
  }
  return trimmed;
}
