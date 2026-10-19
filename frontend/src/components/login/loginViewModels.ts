/**
 * Login view models — pure derivation, formatting and validation helpers for
 * the login screen's credential, OTP, magic-link and social flows. Kept out
 * of the screen so the orchestrator stays lean and the rules stay testable.
 *
 * Every message string and threshold below is verbatim from the original
 * LoginScreen implementation — extraction only, no behavior change.
 */

import type { loginWithPassword } from '../../services/authApi';
import { namespaceT } from '../../i18n/i18n';

/** Success payload shared by password, OTP, Google and Apple auth calls. */
export type LoginAuthResult = Awaited<ReturnType<typeof loginWithPassword>>;
export type LoginAuthMethod = 'email' | 'google' | 'apple';
export type LoginAuthSuccessHandler = (
  result: LoginAuthResult,
  method: LoginAuthMethod,
  surface: string
) => void;

/** Permissive email shape used across every login flow. */
const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

export const MIN_PASSWORD_LENGTH = 6;
export const MIN_OTP_CODE_LENGTH = 4;
export const TWO_FACTOR_CODE_LENGTH = 6;

/** Canonical email form used for every auth request. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(normalizedEmail: string): boolean {
  return EMAIL_PATTERN.test(normalizedEmail);
}

/** Digits-only sanitiser for numeric codes (authenticator TOTP). */
export function sanitizeNumericCode(value: string, maxLength = TWO_FACTOR_CODE_LENGTH): string {
  return value.replace(/\D/g, '').slice(0, maxLength);
}

/** Recovery codes render uppercase — matches backend canonicalisation. */
export function sanitizeRecoveryCode(value: string): string {
  return value.toUpperCase();
}

/**
 * Password-login field validation. Optional keys are present only when the
 * original flow touched that field-level error (the email-shape and
 * password-length branches each clear only their own field error).
 */
export interface PasswordLoginValidation {
  errorMsg: string;
  emailError?: string;
  passwordError?: string;
}

export function validatePasswordLogin(email: string, password: string): PasswordLoginValidation | null {
  const t = namespaceT('auth');
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail || !password) {
    return {
      errorMsg: t('validation.fillBoth'),
      emailError: normalizedEmail ? '' : t('validation.emailRequired'),
      passwordError: password ? '' : t('validation.passwordRequired'),
    };
  }
  if (!isValidEmail(normalizedEmail)) {
    return {
      errorMsg: t('validation.emailInvalid'),
      emailError: t('validation.emailInvalid'),
    };
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      errorMsg: t('validation.passwordMin', { count: MIN_PASSWORD_LENGTH }),
      passwordError: t('validation.passwordMin', { count: MIN_PASSWORD_LENGTH }),
    };
  }
  return null;
}

export function validateEmailForOtp(email: string): string | null {
  const t = namespaceT('auth');
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) return t('validation.emailFirstForOtp');
  if (!isValidEmail(normalizedEmail)) return t('validation.emailInvalidForOtp');
  return null;
}

export function validateEmailForMagicLink(email: string): string | null {
  const t = namespaceT('auth');
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) return t('validation.emailFirstForMagic');
  if (!isValidEmail(normalizedEmail)) return t('validation.emailInvalidForMagic');
  return null;
}

export function validateOtpCode(otpCode: string): string | null {
  return otpCode.trim().length < MIN_OTP_CODE_LENGTH
    ? namespaceT('auth')('login.otpRequired')
    : null;
}

export function validateOtpTwoFactorInput(params: {
  useRecovery: boolean;
  twoFactorCode: string;
  recoveryCode: string;
}): string | null {
  const t = namespaceT('auth');
  if (params.useRecovery) {
    return params.recoveryCode.trim() ? null : t('twoFactor.recoveryRequired');
  }
  return params.twoFactorCode.trim().length < TWO_FACTOR_CODE_LENGTH
    ? t('twoFactor.authenticatorRequired')
    : null;
}

/** Password-login error codes that surface the inline 2FA challenge. */
const TWO_FACTOR_CHALLENGE_CODES: ReadonlySet<string> = new Set([
  'TWO_FACTOR_CODE_REQUIRED',
  'TWO_FACTOR_CODE_INVALID',
  'RECOVERY_CODE_INVALID',
  'TWO_FACTOR_NOT_CONFIGURED',
]);

export function isTwoFactorChallengeError(code: string | undefined): boolean {
  return code != null && TWO_FACTOR_CHALLENGE_CODES.has(code);
}

export function isOtpTwoFactorRequired(code: string | undefined): boolean {
  return code === 'TWO_FACTOR_REQUIRED';
}

/** OTP verify failure copy — appends server-provided attempts remaining. */
export function formatOtpErrorMessage(error: unknown): string {
  const t = namespaceT('auth');
  const maybeAttempts = (error as { attemptsRemaining?: number }).attemptsRemaining;
  const baseMessage = (error as Error).message || t('login.otpVerifyFailed');
  return typeof maybeAttempts === 'number'
    ? t('login.failedWithAttempts', { message: baseMessage, count: maybeAttempts })
    : baseMessage;
}

/**
 * Transport failure codes emitted by the authApi error converters. These are
 * request-never-answered failures — distinct from credential rejections,
 * which always arrive as a server response with its own `error` message.
 */
const OFFLINE_AUTH_CODES: ReadonlySet<string> = new Set([
  'NETWORK_UNREACHABLE',
  'OFFLINE_UNREACHABLE',
  'OFFLINE_WRITE_QUEUED',
]);

function authErrorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown })?.code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * True when the failure happened before the server could judge the request —
 * offline, DNS/timeout, or rate-limited at the edge. A wrong password or a
 * consumed token is NOT a transport error and keeps its server message.
 */
export function isAuthTransportError(error: unknown): boolean {
  const code = authErrorCode(error);
  return (
    code === 'RATE_LIMITED' ||
    (code != null && OFFLINE_AUTH_CODES.has(code)) ||
    (error as { status?: number })?.status === 429
  );
}

/**
 * Maps an auth failure to the message a surface should render. Rate-limit
 * and connectivity failures get fixed catalogue copy in the reader's
 * language; every other failure keeps the server-provided reason so the
 * distinction the backend made stays visible.
 */
export function authFailureMessage(error: unknown, fallback: string): string {
  const t = namespaceT('auth');
  const code = authErrorCode(error);
  if (code === 'RATE_LIMITED' || (error as { status?: number })?.status === 429) {
    return t('errors.rateLimited');
  }
  if (code != null && OFFLINE_AUTH_CODES.has(code)) {
    return t('errors.offline');
  }
  return (error as Error)?.message || fallback;
}

/** Post-request info copy for the OTP challenge. */
export function otpRequestInfoMessage(result: { developmentCode?: string }): string {
  // The development branch names a code handed to the developer, not to a user, so it stays
  // English like every other __DEV__ affordance.
  return result.developmentCode
    ? `Development OTP: ${result.developmentCode}`
    : namespaceT('auth')('login.otpSent');
}

/** Post-request info copy for the magic-link flow. */
export function magicLinkInfoMessage(result: { message: string; developmentMagicLink?: string }): string {
  return result.developmentMagicLink
    ? `Development magic link: ${result.developmentMagicLink}`
    : result.message;
}

export interface LoginActionInput {
  email: string;
  password: string;
  isSubmitting: boolean;
  isMagicSending: boolean;
  isOtpSending: boolean;
  isOtpVerifying: boolean;
  otpChallengeId: string | null;
  otpCode: string;
  otpTwoFactorRequired: boolean;
}

/** Button enablement flags — pure derivation over the form state machine. */
export function deriveLoginActionState(input: LoginActionInput) {
  return {
    canSubmit: input.email.trim().length > 0 && input.password.length > 0 && !input.isSubmitting,
    canRequestMagicLink: input.email.trim().length > 0 && !input.isSubmitting && !input.isMagicSending,
    canRequestOtp: input.email.trim().length > 0 && !input.isSubmitting && !input.isOtpSending,
    canVerifyOtp:
      !!input.otpChallengeId &&
      input.otpCode.trim().length >= MIN_OTP_CODE_LENGTH &&
      !input.isOtpVerifying &&
      !input.isSubmitting &&
      !input.otpTwoFactorRequired,
  };
}

/** Google OAuth is configured when any platform client id is present. */
export function hasGoogleOAuthConfig(): boolean {
  return Boolean(
    process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID ||
    process.env.EXPO_PUBLIC_GOOGLE_OAUTH_ANDROID_CLIENT_ID ||
    process.env.EXPO_PUBLIC_GOOGLE_OAUTH_IOS_CLIENT_ID ||
    process.env.EXPO_PUBLIC_GOOGLE_OAUTH_WEB_CLIENT_ID
  );
}
