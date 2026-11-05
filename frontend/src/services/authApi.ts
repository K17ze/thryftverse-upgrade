import {
  ApiRequestError,
  clearAuthSession,
  fetchJson,
  getAuthSession,
  getAuthSessionGeneration,
  setAuthSession,
  setAuthSessionForGeneration,
} from '../lib/apiClient';
import type { FetchJsonOptions } from '../lib/apiClient';

/**
 * Interactive auth submissions (login, OTP, magic link, password reset)
 * fail fast: no automatic retry. A rate-limited auth endpoint (the backend
 * allows 5 attempts/minute) would otherwise sit through up to three
 * Retry-After sleeps — minutes of spinner before the user learns why.
 * Transient blips surface immediately; the user's next tap is the retry.
 */
const AUTH_FAIL_FAST: FetchJsonOptions = { maxRetries: 0 };

/** Normalised failure codes the auth UI branches on for honest messaging. */
export const AUTH_ERROR_CODE_RATE_LIMITED = 'RATE_LIMITED';
export const AUTH_ERROR_CODE_NETWORK = 'NETWORK_UNREACHABLE';

interface TransportContext {
  code?: string;
  status?: number;
}

/**
 * Extracts transport-level failure context from an ApiRequestError so auth
 * screens can distinguish rate-limit (429) and connectivity failures from
 * credential rejections — the response body alone does not carry that
 * distinction. Server-provided `details.code` wins when present.
 */
function transportContextFor(error: unknown): TransportContext {
  if (!(error instanceof ApiRequestError)) {
    return {};
  }
  const details = error.details;
  const detailCode =
    details && typeof details === 'object' && !Array.isArray(details)
      ? (details as { code?: unknown }).code
      : undefined;
  const code = typeof detailCode === 'string' ? detailCode : undefined;

  if (error.status === 429) {
    return { code: code ?? AUTH_ERROR_CODE_RATE_LIMITED, status: 429 };
  }
  if (error.status === undefined) {
    // No HTTP status — the request never reached the server (offline,
    // DNS, timeout). `code` may already carry a richer offline marker
    // (OFFLINE_UNREACHABLE) from the client layer; keep it.
    return { code: code ?? AUTH_ERROR_CODE_NETWORK, status: undefined };
  }
  return { code, status: error.status };
}

export interface AuthUser {
  id: string;
  username: string;
  email: string | null;
  role: 'user' | 'seller' | 'moderator' | 'admin';
  emailVerified: boolean;
  twoFactorEnabled: boolean;
}

interface AuthSuccessResponse {
  ok: true;
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresInSeconds: number;
  refreshTokenExpiresAt: string;
}

interface AuthFailureResponse {
  ok: false;
  error: string;
}

interface LoginFailureResponse extends AuthFailureResponse {
  code?: string;
  attemptsRemaining?: number;
}

interface MagicLinkRequestSuccessResponse {
  ok: true;
  message: string;
  developmentMagicLink?: string;
  developmentToken?: string;
}

interface OtpRequestSuccessResponse {
  ok: true;
  challengeId: string;
  expiresInSeconds: number;
  developmentCode?: string;
}

interface OtpFailureResponse extends AuthFailureResponse {
  code?: string;
  attemptsRemaining?: number;
}

interface MagicLinkFailureResponse extends AuthFailureResponse {
  code?: string;
}

export interface MagicLinkRequestResult {
  message: string;
  developmentMagicLink?: string;
  developmentToken?: string;
}

export interface OtpRequestResult {
  challengeId: string;
  expiresInSeconds: number;
  developmentCode?: string;
}

export interface OtpVerificationError extends Error {
  code?: string;
  attemptsRemaining?: number;
  /** HTTP status when the server answered; undefined on transport failure. */
  status?: number;
}

export interface MagicLinkConsumeError extends Error {
  code?: string;
  /** HTTP status when the server answered; undefined on transport failure. */
  status?: number;
}

export interface LoginWithPasswordError extends Error {
  code?: string;
  attemptsRemaining?: number;
  /** HTTP status when the server answered; undefined on transport failure. */
  status?: number;
}

/** Error shape for password-reset calls — carries transport context so the
 *  screen can distinguish an invalid/expired token from offline or
 *  rate-limited failures instead of substring-matching messages. */
export interface PasswordResetError extends Error {
  code?: string;
  status?: number;
}

interface TwoFactorEnrollResponse {
  ok: true;
  issuer: string;
  accountName: string;
  secret: string;
  otpauthUrl: string;
}

interface TwoFactorVerifyResponse {
  ok: true;
  message: string;
  recoveryCodes: string[];
}

interface TwoFactorDisableResponse {
  ok: true;
  message: string;
}

export interface TwoFactorEnrollmentResult {
  issuer: string;
  accountName: string;
  secret: string;
  otpauthUrl: string;
}

export interface TwoFactorVerificationResult {
  message: string;
  recoveryCodes: string[];
}

export interface DisableTwoFactorInput {
  code?: string;
  recoveryCode?: string;
}

interface AuthSessionPayload {
  user: Pick<AuthUser, 'id'>;
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresInSeconds: number;
  refreshTokenExpiresAt: string;
}

function toFriendlyError(error: unknown, fallback: string) {
  if (error instanceof ApiRequestError) {
    const details = error.details;
    if (
      details &&
      typeof details === 'object' &&
      'error' in details &&
      typeof (details as { error?: unknown }).error === 'string'
    ) {
      return (details as { error: string }).error;
    }

    // Transport failures carry the raw client message ("Network request
    // failed for https://api…/auth/login: …") — strip the internal URL so
    // the label is user-safe. The transport code still distinguishes the
    // failure class for callers that render distinct copy.
    if (error.status === undefined && error.message) {
      const offlineCode =
        details &&
        typeof details === 'object' &&
        typeof (details as { code?: unknown }).code === 'string'
          ? (details as { code: string }).code
          : undefined;
      if (offlineCode) {
        // Client-layer offline messages are already written for users.
        return error.message;
      }
      if (error.message.startsWith('Request timed out')) {
        return 'The request timed out';
      }
      if (error.message.includes('Network request failed')) {
        return 'Network request failed';
      }
    }
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
}

async function persistAuthSession(payload: AuthSessionPayload) {
  await setAuthSession({
    userId: payload.user.id,
    accessToken: payload.accessToken,
    refreshToken: payload.refreshToken,
    accessTokenExpiresInSeconds: payload.accessTokenExpiresInSeconds,
    refreshTokenExpiresAt: payload.refreshTokenExpiresAt,
  });
}

function toStoreUser(user: AuthUser) {
  return {
    id: user.id,
    username: user.username,
    avatar: null as string | null,
  };
}

function isAuthSuccess(payload: AuthSuccessResponse | AuthFailureResponse): payload is AuthSuccessResponse {
  return payload.ok === true;
}

function toOtpVerificationError(error: unknown, fallback: string): OtpVerificationError {
  if (error instanceof ApiRequestError) {
    const details = error.details;

    if (details && typeof details === 'object' && !Array.isArray(details)) {
      const message =
        typeof (details as { error?: unknown }).error === 'string'
          ? (details as { error: string }).error
          : fallback;
      const otpError = new Error(message) as OtpVerificationError;
      otpError.code =
        typeof (details as { code?: unknown }).code === 'string'
          ? (details as { code: string }).code
          : undefined;
      otpError.attemptsRemaining =
        typeof (details as { attemptsRemaining?: unknown }).attemptsRemaining === 'number'
          ? (details as { attemptsRemaining: number }).attemptsRemaining
          : undefined;
      otpError.status = error.status;
      // A 429 body has no `code` — fill it so the UI can name the failure.
      otpError.code = otpError.code ?? transportContextFor(error).code;

      return otpError;
    }
  }

  const otpError = new Error(toFriendlyError(error, fallback)) as OtpVerificationError;
  const context = transportContextFor(error);
  otpError.code = context.code;
  otpError.status = context.status;
  return otpError;
}

function toMagicLinkConsumeError(error: unknown, fallback: string): MagicLinkConsumeError {
  if (error instanceof ApiRequestError) {
    const details = error.details;

    if (details && typeof details === 'object' && !Array.isArray(details)) {
      const message =
        typeof (details as { error?: unknown }).error === 'string'
          ? (details as { error: string }).error
          : fallback;
      const magicLinkError = new Error(message) as MagicLinkConsumeError;
      magicLinkError.code =
        typeof (details as { code?: unknown }).code === 'string'
          ? (details as { code: string }).code
          : undefined;
      magicLinkError.status = error.status;
      magicLinkError.code = magicLinkError.code ?? transportContextFor(error).code;

      return magicLinkError;
    }
  }

  const magicLinkError = new Error(toFriendlyError(error, fallback)) as MagicLinkConsumeError;
  const context = transportContextFor(error);
  magicLinkError.code = context.code;
  magicLinkError.status = context.status;
  return magicLinkError;
}

function toLoginError(error: unknown, fallback: string): LoginWithPasswordError {
  if (error instanceof ApiRequestError) {
    const details = error.details;
    if (details && typeof details === 'object' && !Array.isArray(details)) {
      const loginError = new Error(
        typeof (details as { error?: unknown }).error === 'string'
          ? (details as { error: string }).error
          : fallback
      ) as LoginWithPasswordError;
      loginError.code =
        typeof (details as { code?: unknown }).code === 'string'
          ? (details as { code: string }).code
          : undefined;
      loginError.attemptsRemaining =
        typeof (details as { attemptsRemaining?: unknown }).attemptsRemaining === 'number'
          ? (details as { attemptsRemaining: number }).attemptsRemaining
          : undefined;
      loginError.status = error.status;
      loginError.code = loginError.code ?? transportContextFor(error).code;
      return loginError;
    }
  }

  const loginError = new Error(toFriendlyError(error, fallback)) as LoginWithPasswordError;
  const context = transportContextFor(error);
  loginError.code = context.code;
  loginError.status = context.status;
  return loginError;
}

/** Password-reset calls share the same transport classification. */
function toPasswordResetError(error: unknown, fallback: string): PasswordResetError {
  const resetError = new Error(toFriendlyError(error, fallback)) as PasswordResetError;
  const context = transportContextFor(error);
  resetError.code = context.code;
  resetError.status = context.status;
  return resetError;
}

export async function loginWithPassword(input: {
  email: string;
  password: string;
  twoFactorCode?: string;
  recoveryCode?: string;
}) {
  try {
    const payload = await fetchJson<AuthSuccessResponse | LoginFailureResponse>('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }, AUTH_FAIL_FAST);

    if (!isAuthSuccess(payload)) {
      const loginError = new Error(payload.error) as LoginWithPasswordError;
      loginError.code = payload.code;
      loginError.attemptsRemaining = payload.attemptsRemaining;
      throw loginError;
    }

    await persistAuthSession(payload);

    return {
      user: payload.user,
      storeUser: toStoreUser(payload.user),
    };
  } catch (error) {
    throw toLoginError(error, 'Unable to log in right now.');
  }
}

export async function signupWithPassword(input: { username: string; email: string; password: string; referralCode?: string }) {
  try {
    const payload = await fetchJson<AuthSuccessResponse | AuthFailureResponse>('/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }, AUTH_FAIL_FAST);

    if (!isAuthSuccess(payload)) {
      throw new Error('Unable to create account');
    }

    await persistAuthSession(payload);

    return {
      user: payload.user,
      storeUser: toStoreUser(payload.user),
    };
  } catch (error) {
    throw new Error(toFriendlyError(error, 'Unable to create account right now.'));
  }
}

export async function requestPasswordReset(email: string) {
  try {
    await fetchJson('/auth/password-reset/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    }, AUTH_FAIL_FAST);
  } catch (error) {
    throw toPasswordResetError(error, 'Unable to start password reset right now.');
  }
}

export async function confirmPasswordReset(
  token: string,
  newPassword: string
): Promise<{ passkeysEnrolled: boolean }> {
  try {
    const result = await fetchJson<{ ok: boolean; passkeysEnrolled?: boolean }>(
      '/auth/password-reset/confirm',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPassword }),
      },
      AUTH_FAIL_FAST
    );
    return { passkeysEnrolled: result.passkeysEnrolled ?? false };
  } catch (error) {
    throw toPasswordResetError(error, 'Unable to reset your password right now.');
  }
}

export async function loginWithGoogleIdToken(idToken: string) {
  try {
    const payload = await fetchJson<AuthSuccessResponse | AuthFailureResponse>('/auth/oauth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    }, AUTH_FAIL_FAST);

    if (!isAuthSuccess(payload)) {
      throw new Error('Google sign-in failed');
    }

    await persistAuthSession(payload);

    return {
      user: payload.user,
      storeUser: toStoreUser(payload.user),
    };
  } catch (error) {
    throw new Error(toFriendlyError(error, 'Unable to sign in with Google right now.'));
  }
}

export async function loginWithAppleIdentityToken(identityToken: string) {
  try {
    const payload = await fetchJson<AuthSuccessResponse | AuthFailureResponse>('/auth/oauth/apple', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identityToken }),
    }, AUTH_FAIL_FAST);

    if (!isAuthSuccess(payload)) {
      throw new Error('Apple sign-in failed');
    }

    await persistAuthSession(payload);

    return {
      user: payload.user,
      storeUser: toStoreUser(payload.user),
    };
  } catch (error) {
    throw new Error(toFriendlyError(error, 'Unable to sign in with Apple right now.'));
  }
}

export async function requestMagicLink(email: string): Promise<MagicLinkRequestResult> {
  try {
    const payload = await fetchJson<MagicLinkRequestSuccessResponse | AuthFailureResponse>('/auth/magic-link/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    }, AUTH_FAIL_FAST);

    if ('ok' in payload && payload.ok === true) {
      return {
        message: payload.message,
        developmentMagicLink: payload.developmentMagicLink,
        developmentToken: payload.developmentToken,
      };
    }

    throw new Error('Unable to request magic link');
  } catch (error) {
    throw new Error(toFriendlyError(error, 'Unable to send magic link right now.'));
  }
}

export async function consumeMagicLink(input: {
  token: string;
  email?: string;
  twoFactorCode?: string;
  recoveryCode?: string;
}) {
  try {
    const payload = await fetchJson<AuthSuccessResponse | MagicLinkFailureResponse>('/auth/magic-link/consume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }, AUTH_FAIL_FAST);

    if (!isAuthSuccess(payload)) {
      const magicLinkError = new Error(payload.error) as MagicLinkConsumeError;
      magicLinkError.code = payload.code;
      throw magicLinkError;
    }

    await persistAuthSession(payload);

    return {
      user: payload.user,
      storeUser: toStoreUser(payload.user),
    };
  } catch (error) {
    throw toMagicLinkConsumeError(error, 'Unable to sign in with magic link right now.');
  }
}

export async function requestEmailOtp(email: string): Promise<OtpRequestResult> {
  try {
    const payload = await fetchJson<OtpRequestSuccessResponse | AuthFailureResponse>('/auth/otp/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    }, AUTH_FAIL_FAST);

    if ('ok' in payload && payload.ok === true) {
      return {
        challengeId: payload.challengeId,
        expiresInSeconds: payload.expiresInSeconds,
        developmentCode: payload.developmentCode,
      };
    }

    throw new Error('Unable to request OTP');
  } catch (error) {
    throw new Error(toFriendlyError(error, 'Unable to send OTP right now.'));
  }
}

export async function verifyEmailOtp(input: {
  challengeId: string;
  code: string;
  twoFactorCode?: string;
  recoveryCode?: string;
}) {
  try {
    const payload = await fetchJson<AuthSuccessResponse | OtpFailureResponse>('/auth/otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }, AUTH_FAIL_FAST);

    if (!isAuthSuccess(payload)) {
      const otpError = new Error(payload.error) as OtpVerificationError;
      otpError.code = payload.code;
      otpError.attemptsRemaining = payload.attemptsRemaining;
      throw otpError;
    }

    await persistAuthSession(payload);

    return {
      user: payload.user,
      storeUser: toStoreUser(payload.user),
    };
  } catch (error) {
    throw toOtpVerificationError(error, 'Unable to verify OTP right now.');
  }
}

async function expireRestoredSession(expectedGeneration: number) {
  if (getAuthSessionGeneration() !== expectedGeneration) return;
  const { getAuthStoreGeneration, useStore } = await import('../store/useStore');
  const storeGeneration = getAuthStoreGeneration();
  if (getAuthSessionGeneration() !== expectedGeneration) return;

  await clearAuthSession();
  if (
    getAuthSessionGeneration() === expectedGeneration + 1 &&
    getAuthStoreGeneration() === storeGeneration &&
    useStore.getState().isAuthenticated
  ) {
    useStore.getState().logout({ sessionExpired: true });
  }
}

export async function restoreAuthSession() {
  const session = await getAuthSession();
  const generation = getAuthSessionGeneration();
  if (!session?.refreshToken) {
    return null;
  }

  try {
    const payload = await fetchJson<AuthSuccessResponse | AuthFailureResponse>('/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        refreshToken: session.refreshToken,
      }),
    });

    if (!isAuthSuccess(payload)) {
      await expireRestoredSession(generation);
      return null;
    }

    const persisted = await setAuthSessionForGeneration(generation, {
      userId: payload.user.id,
      accessToken: payload.accessToken,
      refreshToken: payload.refreshToken,
      accessTokenExpiresInSeconds: payload.accessTokenExpiresInSeconds,
      refreshTokenExpiresAt: payload.refreshTokenExpiresAt,
    });
    if (!persisted || getAuthSessionGeneration() !== generation) return null;

    return {
      user: payload.user,
      storeUser: toStoreUser(payload.user),
    };
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 401) {
      await expireRestoredSession(generation);
    }
    return null;
  }
}

export async function changePassword(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ ok: boolean; message: string }> {
  try {
    const payload = await fetchJson<{ ok: boolean; message: string }>('/auth/password/change', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }, AUTH_FAIL_FAST);
    return payload;
  } catch (error) {
    throw new Error(toFriendlyError(error, 'Unable to change password right now.'));
  }
}

export async function logoutFromSession() {
  const logoutGeneration = getAuthSessionGeneration();
  // Deactivate this device's push registration before the session ends —
  // otherwise order/payment/message pushes keep arriving on a logged-out
  // (possibly shared or sold) device. Best-effort: never block sign-out.
  try {
    if (getAuthSessionGeneration() !== logoutGeneration) return;
    const { deactivateCurrentPushDevice } = await import('../lib/pushDevice');
    if (getAuthSessionGeneration() !== logoutGeneration) return;
    await deactivateCurrentPushDevice();
  } catch {
    // best-effort
  }
  try {
    if (getAuthSessionGeneration() !== logoutGeneration) return;
    const session = await getAuthSession();
    if (getAuthSessionGeneration() !== logoutGeneration) return;
    await fetchJson('/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        refreshToken: session?.refreshToken,
      }),
    });
  } catch {
    // Ignore logout network errors and always clear local session.
  }

  if (getAuthSessionGeneration() === logoutGeneration) {
    await clearAuthSession();
  }
}

export async function requestTwoFactorEnrollment(): Promise<TwoFactorEnrollmentResult> {
  try {
    const payload = await fetchJson<TwoFactorEnrollResponse>('/auth/2fa/enroll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }, AUTH_FAIL_FAST);

    return {
      issuer: payload.issuer,
      accountName: payload.accountName,
      secret: payload.secret,
      otpauthUrl: payload.otpauthUrl,
    };
  } catch (error) {
    throw new Error(toFriendlyError(error, 'Unable to start two-factor setup right now.'));
  }
}

export async function verifyTwoFactorEnrollment(code: string): Promise<TwoFactorVerificationResult> {
  try {
    const payload = await fetchJson<TwoFactorVerifyResponse | AuthFailureResponse>('/auth/2fa/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    }, AUTH_FAIL_FAST);

    if ('ok' in payload && payload.ok === true) {
      return {
        message: payload.message,
        recoveryCodes: payload.recoveryCodes,
      };
    }

    throw new Error(payload.error);
  } catch (error) {
    throw new Error(toFriendlyError(error, 'Unable to verify two-factor setup right now.'));
  }
}

export async function disableTwoFactor(input: DisableTwoFactorInput): Promise<void> {
  if (!input.code && !input.recoveryCode) {
    throw new Error('Two-factor code or recovery code is required.');
  }

  try {
    await fetchJson<TwoFactorDisableResponse>('/auth/2fa/disable', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }, AUTH_FAIL_FAST);
  } catch (error) {
    throw new Error(toFriendlyError(error, 'Unable to disable two-factor authentication right now.'));
  }
}
