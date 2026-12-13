import { Platform } from 'react-native';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import * as Network from 'expo-network';
import { Sentry } from './sentry';
import { useOfflineQueue, OFFLINE_WRITE_QUEUED_CODE } from './offlineQueue';
import { getAccountScope, isAccountScopeCurrent, type AccountScope } from './accountScope';

const AUTH_SESSION_STORAGE_KEY = 'thryftverse.auth.session.v1';

/**
 * Raised in production when SecureStore is unavailable or a SecureStore write
 * fails. Auth tokens must never fall back to unencrypted AsyncStorage outside
 * of __DEV__; callers should treat this as a forced re-login condition.
 */
export class AuthSecureStoreUnavailableError extends Error {
  constructor(message = 'AUTH_SECURE_STORE_UNAVAILABLE') {
    super(message);
    this.name = 'AuthSecureStoreUnavailableError';
  }
}

function reportSecureStoreRefusal(reason: string, error?: unknown) {
  // `Sentry` is a runtime Proxy that no-ops when uninitialised, but its
  // `SentryLike` type declares methods as optional. The non-null assertions
  // reflect the Proxy's guaranteed-callable behaviour.
  Sentry.addBreadcrumb!({
    category: 'auth',
    message: `SecureStore refused in production: ${reason}`,
    level: 'error',
  });
  if (error !== undefined) {
    Sentry.captureException!(error);
  } else {
    Sentry.captureException!(new AuthSecureStoreUnavailableError(reason));
  }
}

interface AuthSessionState {
  /** Account id returned by the authenticated server response. */
  userId?: string;
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresInSeconds?: number;
  refreshTokenExpiresAt?: string;
}

let authSessionState: AuthSessionState | null = null;
let authSessionLoaded = false;
let authHydrationInFlight: Promise<void> | null = null;
let authSessionGeneration = 0;
let refreshInFlight: { generation: number; promise: Promise<string | null> } | null = null;
let authStorageWriteQueue: Promise<void> = Promise.resolve();
let secureStoreAvailable: boolean | null = null;

function enqueueAuthStorageWrite(write: () => Promise<void>) {
  const operation = authStorageWriteQueue.then(write, write);
  authStorageWriteQueue = operation.catch(() => undefined);
  return operation;
}

async function canUseSecureStore() {
  if (secureStoreAvailable !== null) {
    return secureStoreAvailable;
  }

  try {
    secureStoreAvailable = await SecureStore.isAvailableAsync();
  } catch {
    secureStoreAvailable = false;
  }

  if (secureStoreAvailable === false) {
    if (__DEV__) {
      console.warn('[apiClient] SecureStore unavailable — auth tokens will fall back to unencrypted AsyncStorage');
    } else {
      // Production: never fall back to AsyncStorage. Surface the refusal to
      // Sentry so we have visibility on devices where the keystore is broken.
      reportSecureStoreRefusal('SecureStore.isAvailableAsync() returned false');
    }
  }

  return secureStoreAvailable;
}

async function readStoredAuthSessionRaw() {
  if (await canUseSecureStore()) {
    try {
      return await SecureStore.getItemAsync(AUTH_SESSION_STORAGE_KEY);
    } catch (error) {
      if (__DEV__) {
        // Fall back to AsyncStorage on secure-store read failures in dev.
        return AsyncStorage.getItem(AUTH_SESSION_STORAGE_KEY);
      }
      reportSecureStoreRefusal('SecureStore.getItemAsync threw', error);
      return null;
    }
  }

  if (__DEV__) {
    return AsyncStorage.getItem(AUTH_SESSION_STORAGE_KEY);
  }

  // Production: refuse to read from unencrypted storage. Caller will treat
  // this as no stored session and force re-login.
  return null;
}

async function writeStoredAuthSessionRaw(value: string) {
  if (await canUseSecureStore()) {
    try {
      await SecureStore.setItemAsync(AUTH_SESSION_STORAGE_KEY, value);
      return;
    } catch (error) {
      if (__DEV__) {
        // Fall back to AsyncStorage on secure-store write failures in dev.
        await AsyncStorage.setItem(AUTH_SESSION_STORAGE_KEY, value);
        return;
      }
      reportSecureStoreRefusal('SecureStore.setItemAsync threw', error);
      throw new AuthSecureStoreUnavailableError();
    }
  }

  if (__DEV__) {
    await AsyncStorage.setItem(AUTH_SESSION_STORAGE_KEY, value);
    return;
  }

  // Production: refuse to persist auth tokens to unencrypted storage.
  reportSecureStoreRefusal('SecureStore unavailable before write');
  throw new AuthSecureStoreUnavailableError();
}

async function clearStoredAuthSessionRaw() {
  // Clearing is safe in both dev and production: deleting a token from
  // AsyncStorage is harmless and helps cleanup even when SecureStore is
  // unavailable. Always try SecureStore first, then fall back.
  if (await canUseSecureStore()) {
    try {
      await SecureStore.deleteItemAsync(AUTH_SESSION_STORAGE_KEY);
      return;
    } catch {
      // Fall back to AsyncStorage on secure-store delete failures.
    }
  }

  await AsyncStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
}

function normalizeBaseUrl(url: string) {
  return url.replace(/\/$/, '');
}

function withCanonicalApiVersion(url: string) {
  const normalized = normalizeBaseUrl(url);
  if (/\/api\/v1$/i.test(normalized)) {
    return normalized;
  }
  if (/\/v1$/i.test(normalized)) {
    return normalized.replace(/\/v1$/i, '/api/v1');
  }
  if (/\/api$/i.test(normalized)) {
    return `${normalized}/v1`;
  }
  return `${normalized}/api/v1`;
}

function normalizeConfiguredBaseUrlForPlatform(url: string) {
  const normalized = withCanonicalApiVersion(url);

  // Release builds must honor the configured host, including loopback used
  // by an explicit ADB reverse tunnel. Emulator address translation is dev-only.
  if (!__DEV__) return normalized;

  // A development .env commonly uses localhost so iOS/web can reach the host
  // service. Android emulators resolve localhost to the emulator itself; use
  // the standard host bridge without making every developer maintain a second
  // environment file. Production HTTPS hosts pass through unchanged.
  if (Platform.OS === 'android' && /^http:\/\/(localhost|127\.0\.0\.1)(?=[:/]|$)/i.test(normalized)) {
    // `adb reverse` exposes the host machine's loopback as the device's own
    // loopback. When the dev client itself is reached over loopback, the
    // transport is a reverse tunnel — keep localhost so API traffic uses the
    // same tunnel. Physical devices have no 10.0.2.2 bridge, so rewriting
    // would make the configured URL unreachable.
    const devHostName = extractRawHost(getExpoDevelopmentHostUri());
    if (devHostName === 'localhost' || devHostName === '127.0.0.1' || devHostName === '::1' || devHostName === '[::1]') {
      return normalized;
    }
    return normalized.replace(/^http:\/\/(localhost|127\.0\.0\.1)/i, 'http://10.0.2.2');
  }

  // On web and iOS, 10.0.2.2 (the Android emulator host bridge) is
  // unreachable. Convert it back to localhost so the browser can reach
  // the dev server running on the host machine.
  if ((Platform.OS === 'web' || Platform.OS === 'ios') && /^http:\/\/10\.0\.2\.2(?=[:/]|$)/i.test(normalized)) {
    return normalized.replace(/^http:\/\/10\.0\.2\.2/i, 'http://localhost');
  }

  return normalized;
}

function extractRawHost(input: unknown) {
  if (typeof input !== 'string' || input.trim().length === 0) {
    return null;
  }

  const trimmed = input.trim();

  const withoutScheme = trimmed.replace(/^[a-z]+:\/\//i, '');
  const withoutPath = withoutScheme.split('/')[0];
  const withoutPort = withoutPath.split(':')[0];

  return withoutPort || null;
}

function extractHost(input: unknown) {
  const host = extractRawHost(input);

  if (!host || host === 'localhost' || host === '127.0.0.1') {
    return null;
  }

  return host;
}

function getExpoDevelopmentHostUri() {
  const fromExpoConfig = (Constants.expoConfig as { hostUri?: string } | null)?.hostUri;
  const fromManifest2 = (Constants as unknown as { manifest2?: { extra?: { expoClient?: { hostUri?: string } } } })
    .manifest2?.extra?.expoClient?.hostUri;
  const fromLegacyManifest = (Constants as unknown as { manifest?: { debuggerHost?: string } })
    .manifest?.debuggerHost;

  return fromExpoConfig ?? fromManifest2 ?? fromLegacyManifest ?? null;
}

function getExpoDevelopmentHost() {
  return extractHost(getExpoDevelopmentHostUri());
}

export function getApiBaseUrl() {
  const configured = process.env.EXPO_PUBLIC_API_BASE_URL?.trim();
  if (configured) {
    return normalizeConfiguredBaseUrlForPlatform(configured);
  }

  const isProduction = process.env.NODE_ENV === 'production';
  if (isProduction) {
    throw new Error(
      'EXPO_PUBLIC_API_BASE_URL is not set. Production builds must define this environment variable — refusing to fall back to localhost.'
    );
  }

  const developmentHost = getExpoDevelopmentHost();
  if (developmentHost) {
    return `http://${developmentHost}:4000/api/v1`;
  }

  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:4000/api/v1';
  }

  return 'http://localhost:4000/api/v1';
}

export class ApiRequestError extends Error {
  constructor(
    message: string,
    public status?: number,
    public details?: unknown,
    /** Correlation id of the request that produced this error — the
     *  backend-echoed `x-request-id` when present, otherwise the
     *  client-generated id the request carried. Undefined when no request
     *  went out (session guards, offline-before-send): never fabricated. */
    public correlationId?: string | null,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

/** Last-resort rung of the error ladder: a failure whose payload carries no
 *  user-facing text degrades here instead of leaking the transport's machine
 *  message (`Request failed (502) for https://…`, or the statusless
 *  `Network request failed for https://…` a dropped connection produces) or a
 *  raw gateway body to the user. Callers with localized copy keep passing it
 *  as `fallback`; this rung only fires when the server authored nothing. */
const GENERIC_ERROR_FALLBACK = 'Something went wrong. Please try again.';

/** True for the transport's own machine messages — the exact shapes
 *  fetchJson/fetchWithAuth generate:
 *    - `Request failed (502) for https://…` (status-bearing),
 *    - `Network request failed for https://…: …` and
 *      `Request timed out for https://…: …` (statusless — a dropped
 *      connection or expired timeout carries no status, so the status
 *      guard the rung used to apply would have let the URL through).
 *  All of them name the URL and are never user copy. Hand-authored errors
 *  (services pass human reasons as the message, e.g. 'Not enough units are
 *  reserved') never match, so the generic rung cannot swallow a real reason
 *  — including the IDEMPOTENCY_IN_PROGRESS marker that isMutationOutcome-
 *  Unknown matches on message text. */
function isTransportFailureMessage(message: string | undefined): boolean {
  if (typeof message !== 'string') return false;
  return /^Request failed( \(\d{3}\))? for /.test(message)
    || /^Network request failed for /.test(message)
    || /^Request timed out for /.test(message);
}

function normalizeCorrelationId(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

export interface ParsedApiError {
  message: string;
  code: string | null;
  status: number | undefined;
  isNetworkError: boolean;
  /** Support correlation id — the `x-request-id` the backend echoed for this
   *  request (or the id the client sent), or a payload-carried
   *  `correlationId` when the backend types it into the error. Null when the
   *  backend carried none and no request was sent — fail-closed, never a
   *  made-up reference. */
  correlationId: string | null;
  structuredDetails?: {
    buyNowPriceGbp?: number;
    currentBuyNowPriceGbp?: number;
    minimumNextBidGbp?: number;
    /** Declared pre-bid floor — POST /auctions/:id/prebids rejects
     *  PREBID_BELOW_MINIMUM with it. */
    minimumPreBidGbp?: number;
  } | null;
}

// ---------------------------------------------------------------------------
// Network resilience layer — timeout, retry, error classification
// ---------------------------------------------------------------------------
//
// Per 2026 August React Native networking best practices, every request
// leaving the client is wrapped with:
//   1. An AbortController-backed timeout (default 15s, configurable per call)
//   2. Exponential-backoff retry on transient failures (5xx / network drops)
//   3. Classified network errors so UI layers can render the right state
//
// Retries are intentionally NOT applied to 4xx client errors — those are
// deterministic rejections from the server and retrying would only amplify
// load and latency for the user.

/** Default request timeout in milliseconds. */
const DEFAULT_TIMEOUT_MS = 15000;
/** Default maximum retry attempts for transient (5xx / network) failures. */
const DEFAULT_MAX_RETRIES = 3;
/** Base delay (ms) for exponential backoff: 1s, 2s, 4s for attempts 0–2. */
const RETRY_BASE_DELAY_MS = 1000;
/** Upper bound (ms) for a single backoff sleep, preventing pathological waits. */
const RETRY_MAX_DELAY_MS = 30000;

/**
 * High-level network error categories. UI layers can branch on these to
 * render the correct offline / timeout / server-error / client-error state
 * instead of showing a generic "something went wrong" message.
 */
export type NetworkErrorType =
  | 'timeout'
  | 'offline'
  | 'server_error'
  | 'client_error'
  | 'network'
  /** The caller cancelled (unmount, superseded query, navigation). Never a
   *  timeout and never a network failure — no error surface should claim
   *  one. Compare the reference RPC bus, which keeps cancellation separate
   *  from `MessageTimeoutException` (OBSERVED static artifact). */
  | 'cancelled';

/**
 * Why an in-flight request was stopped. The reference RPC bus carries two
 * explicit cancellation shapes (`CancelWithReject`,
 * `CancelWithOptomisticResolve`) and a separate timeout exception; our
 * transport distinguishes the same three cases with an `AbortError`-shaped
 * error carrying a reason. `name` stays `'AbortError'` so the hundreds of
 * existing `err.name === 'AbortError'` checks keep working unchanged.
 */
export type AbortReason = 'timeout' | 'caller-cancel' | 'superseded';

export interface CancellationError extends Error {
  readonly cancellationReason: AbortReason;
}

const ABORT_REASON_PROPERTY = 'cancellationReason';

function isAbortReason(value: unknown): value is AbortReason {
  return value === 'timeout' || value === 'caller-cancel' || value === 'superseded';
}

function createAbortErrorBase(message: string): Error {
  try {
    return new DOMException(message, 'AbortError');
  } catch {
    // Hermes / legacy JSCore may lack the two-arg DOMException constructor.
    return Object.assign(new Error(message), { name: 'AbortError' });
  }
}

/** Builds an `AbortError`-shaped error tagged with why it was cancelled. */
export function createCancellationError(
  reason: AbortReason,
  message?: string,
): CancellationError {
  const fallbackMessage = reason === 'timeout'
    ? 'The request timed out.'
    : reason === 'superseded'
      ? 'The request was superseded by a newer one.'
      : 'The user aborted a request.';
  const error = createAbortErrorBase(message ?? fallbackMessage) as CancellationError;
  try {
    Object.defineProperty(error, ABORT_REASON_PROPERTY, {
      value: reason,
      enumerable: false,
      configurable: true,
    });
  } catch {
    (error as unknown as Record<string, unknown>)[ABORT_REASON_PROPERTY] = reason;
  }
  return error;
}

/** Reads the cancellation reason from a tagged error, or null for an
 *  untagged/foreign AbortError. */
export function getAbortReason(error: unknown): AbortReason | null {
  if (!error || typeof error !== 'object') return null;
  const reason = (error as Record<string, unknown>)[ABORT_REASON_PROPERTY];
  return isAbortReason(reason) ? reason : null;
}

export function isCancellationError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/**
 * Opt-in "optimistic cancel" (the reference `CancelWithOptomisticResolve`):
 * callers that supersede a request can await this to turn a cancellation into
 * a benign `undefined` instead of an error state or an unhandled rejection.
 * Real transport/API failures still reject untouched.
 */
export async function ignoreCancellation<T>(promise: Promise<T>): Promise<T | undefined> {
  try {
    return await promise;
  } catch (error) {
    if (isCancellationError(error)) return undefined;
    throw error;
  }
}

/**
 * Classifies an error produced by the API client (or a raw fetch error) into
 * a high-level `NetworkErrorType`. This is the single source of truth for
 * network error categorisation — UI and hook layers should call this rather
 * than re-implementing ad-hoc status-code checks.
 */
export function classifyNetworkError(error: unknown): NetworkErrorType {
  if (error instanceof Error && error.name === 'AbortError') {
    const reason = getAbortReason(error);
    if (reason === 'caller-cancel' || reason === 'superseded') {
      return 'cancelled';
    }
    // Internal timeout AND legacy untagged AbortErrors keep the historic
    // 'timeout' classification so existing callers are unaffected.
    return 'timeout';
  }

  if (error instanceof ApiRequestError) {
    // No HTTP status → the request never reached the server.
    if (error.status === undefined) {
      const details = error.details;
      if (isRecord(details)) {
        // `fetchJson`/`fetchWithAuth` wrap raw transport failures; carry the
        // classification on the wrapper so adapter layers keep the exact
        // kind instead of re-guessing it from display copy.
        if (isNetworkErrorType(details.networkErrorType)) {
          return details.networkErrorType;
        }
        const code = typeof details.code === 'string' ? details.code : null;
        if (
          code === 'OFFLINE_WRITE_NOT_SUBMITTED' ||
          code === OFFLINE_WRITE_QUEUED_CODE ||
          code === 'WRITE_RESULT_UNKNOWN'
        ) {
          return 'offline';
        }
      }
      if (error.message.includes('Internet connection is offline')) {
        return 'offline';
      }
      if (error.message.includes('Network request failed')) {
        return 'network';
      }
      return 'network';
    }
    if (error.status >= 500) return 'server_error';
    if (error.status >= 400) return 'client_error';
  }

  if (error instanceof Error) {
    if (error.message.includes('Network request failed')) {
      return 'offline';
    }
  }

  return 'network';
}

/**
 * Diagnostic copy for a classified error. A caller cancellation is NOT a
 * network failure — keeping that distinction here prevents an aborted
 * unmount/navigation from being reported as "Network request failed".
 */
function networkErrorCopyLabel(errorType: NetworkErrorType): string {
  if (errorType === 'cancelled') return 'Request cancelled';
  return errorType === 'timeout' ? 'Request timed out' : 'Network request failed';
}

function isNetworkErrorType(value: unknown): value is NetworkErrorType {
  return value === 'timeout' || value === 'offline' || value === 'server_error'
    || value === 'client_error' || value === 'network' || value === 'cancelled';
}

/** Returns true when a status code is a transient server error worth retrying. */
function isTransientStatus(status: number): boolean {
  return status >= 500 && status < 600;
}

/** Returns true when an error is a network-level failure worth retrying. */
function isRetryableNetworkError(error: unknown): boolean {
  if (error instanceof Error && error.name === 'AbortError') {
    // A timeout abort is retryable (the server may just be slow); a caller
    // cancel or a superseded request is final and must never be retried.
    const reason = getAbortReason(error);
    return reason !== 'caller-cancel' && reason !== 'superseded';
  }
  if (error instanceof Error && error.message.includes('Network request failed')) {
    return true;
  }
  return false;
}

function delay(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise<void>((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    let onAbort: (() => void) | undefined;
    const timeoutId = setTimeout(() => {
      // Detach the abort listener when the timer wins: an un-aborted caller
      // signal must not retain a listener per backoff slot (GAP-ROB-07).
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    if (signal) {
      onAbort = () => {
        clearTimeout(timeoutId);
        resolve();
      };
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

function computeBackoffDelay(attempt: number): number {
  const base = RETRY_BASE_DELAY_MS * Math.pow(2, attempt);
  // Full jitter: add up to 50% of the base delay as random spread so that
  // concurrent retry storms don't synchronise on the same backoff slot.
  const jitter = base * 0.5 * Math.random();
  return Math.min(base + jitter, RETRY_MAX_DELAY_MS);
}

/**
 * Wraps `fetch` with an AbortController-backed timeout. If the caller
 * provides their own `signal` (e.g. from a component unmount effect), it is
 * composed with the internal timeout controller so that either source can
 * abort the in-flight request.
 */
async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  // `abortReason` records WHO stopped the request. The platform's fetch may
  // reject with its own untagged AbortError (RN frequently does), so the
  // reason is re-applied to the error we surface instead of being inferred
  // from the rejection shape.
  let abortReason: AbortReason | null = null;
  const timeoutId = setTimeout(() => {
    abortReason = 'timeout';
    controller.abort(createCancellationError('timeout'));
  }, timeoutMs);

  const callerSignal = options.signal;
  let onCallerAbort: (() => void) | undefined;
  if (callerSignal) {
    if (callerSignal.aborted) {
      abortReason = 'caller-cancel';
      controller.abort(createCancellationError('caller-cancel'));
    } else {
      // Propagate caller cancellation (e.g. unmount) to the fetch with a
      // tagged reason so it can never be mislabelled as a timeout.
      onCallerAbort = () => {
        abortReason = 'caller-cancel';
        controller.abort(createCancellationError('caller-cancel'));
      };
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    // We own the controller: if it aborted, this rejection is a cancellation
    // regardless of how the runtime shaped the error. Preserve an already
    // tagged error, otherwise re-tag with the recorded reason.
    if (controller.signal.aborted && abortReason) {
      if (error instanceof Error && getAbortReason(error) === abortReason) {
        throw error;
      }
      throw createCancellationError(
        abortReason,
        error instanceof Error ? error.message : undefined,
      );
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
    // An un-aborted caller signal must not keep a listener after the fetch
    // settles — remove it on success, failure, and timeout (GAP-ROB-07).
    if (callerSignal && onCallerAbort) {
      callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }
}

/**
 * Executes a fetch with exponential-backoff retry on transient failures.
 *
 * Retries are applied for:
 *   - HTTP 5xx server errors
 *   - Network-level failures (connection dropped, DNS failure)
 *   - Timeout aborts (server too slow)
 *
 * Retries are NOT applied for:
 *   - HTTP 4xx client errors (deterministic rejections)
 *   - Caller-initiated cancellation (signal already aborted)
 *
 * Exported for focused transport tests; production callers go through
 * fetchJson / fetchWithAuth.
 */
export async function fetchWithRetry(
  url: string,
  options: RequestInit = {},
  maxRetries: number = DEFAULT_MAX_RETRIES,
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<Response> {
  let lastError: Error | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    // If the caller has already cancelled, bail out immediately with a
    // tagged cancellation (never a timeout / network error, never retried).
    if (options.signal?.aborted) {
      const taggedReason = getAbortReason(options.signal.reason);
      throw createCancellationError(
        taggedReason && taggedReason !== 'timeout' ? taggedReason : 'caller-cancel',
      );
    }

    try {
      const response = await fetchWithTimeout(url, options, timeoutMs);

      // Retry 429 (Too Many Requests) by honouring the server's
      // Retry-After header (or a default backoff) before retrying. This
      // applies to live requests that aren't routed through the offline
      // queue — the queue handles 429 separately for persisted mutations.
      if (response.status === 429 && attempt < maxRetries) {
        const retryAfterRaw = response.headers.get('Retry-After');
        let waitMs: number;
        if (retryAfterRaw) {
          const parsed = parseInt(retryAfterRaw, 10);
          // Retry-After can be seconds or an HTTP-date; treat numeric as
          // seconds, otherwise fall back to the computed backoff.
          waitMs = Number.isFinite(parsed) && parsed > 0
            ? parsed * 1000
            : computeBackoffDelay(attempt);
        } else {
          waitMs = computeBackoffDelay(attempt);
        }
        await delay(waitMs, options.signal);
        continue;
      }

      // Retry transient server errors (5xx) but return immediately on 4xx.
      if (isTransientStatus(response.status) && attempt < maxRetries) {
        await delay(computeBackoffDelay(attempt), options.signal);
        continue;
      }
      return response;
    } catch (error) {
      lastError = error as Error;

      // Caller-initiated cancellation wins over an internal timeout and is
      // never retried. Re-tag if the platform surfaced the cancel untagged.
      if (options.signal?.aborted) {
        if (getAbortReason(error) === 'caller-cancel') {
          throw error;
        }
        const taggedReason = getAbortReason(options.signal.reason);
        throw createCancellationError(
          taggedReason && taggedReason !== 'timeout' ? taggedReason : 'caller-cancel',
          error instanceof Error ? error.message : undefined,
        );
      }

      if (attempt < maxRetries && isRetryableNetworkError(error)) {
        await delay(computeBackoffDelay(attempt), options.signal);
        continue;
      }

      throw error;
    }
  }

  // All retries exhausted — surface the last error.
  throw lastError ?? new Error(`Request failed after ${maxRetries + 1} attempts for ${url}`);
}

// ---------------------------------------------------------------------------
// Request identity & deduplication layer
// ---------------------------------------------------------------------------
//
// Every outgoing request is tagged with an `X-Request-Id` (UUID v4) so that
// client-side errors can be correlated with backend logs. When the backend
// echoes its own `X-Request-Id` in the response, that value is preferred for
// log correlation and exposed via `getRequestId()` for support tickets.
//
// Concurrent identical GET requests are deduplicated against a single in-flight
// network call so that fan-out from multiple hooks/components does not multiply
// load on the API. Write methods (POST/PUT/PATCH/DELETE) are never deduplicated.

/**
 * Generates a RFC 4122 §4.4 UUID v4 using the platform CSPRNG when available
 * (Web Crypto / React Native `crypto.getRandomValues`), falling back to
 * `Math.random` on runtimes without a crypto implementation. The fallback is
 * only used in legacy environments — modern React Native ships crypto.
 */
function generateRequestId(): string {
  const bytes = new Uint8Array(16);

  const globalCrypto = (globalThis as unknown as {
    crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array };
  }).crypto;

  if (typeof globalCrypto?.getRandomValues === 'function') {
    globalCrypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  // Set version (4) and variant (RFC 4122) bits.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex: string[] = [];
  for (let i = 0; i < 16; i++) {
    hex.push(bytes[i].toString(16).padStart(2, '0'));
  }

  return (
    `${hex[0]}${hex[1]}${hex[2]}${hex[3]}` +
    `-${hex[4]}${hex[5]}` +
    `-${hex[6]}${hex[7]}` +
    `-${hex[8]}${hex[9]}` +
    `-${hex[10]}${hex[11]}${hex[12]}${hex[13]}${hex[14]}${hex[15]}`
  );
}

/**
 * The request ID of the most recently completed request. Updated on every
 * `fetchJson` call to the client-generated UUID, then overridden with the
 * backend's `X-Request-Id` response header when present. Exposed for support
 * ticket correlation via `getRequestId()`.
 */
let lastRequestId: string | null = null;

/**
 * Returns the `X-Request-Id` of the most recently completed request. When the
 * backend echoes its own request ID in the response, that value is returned;
 * otherwise the client-generated UUID is used. Returns `null` before any
 * request has been made. Useful for surfacing in support tickets and error
 * dialogs so issues can be correlated with backend logs.
 */
export function getRequestId(): string | null {
  return lastRequestId;
}

/**
 * In-flight GET requests keyed by `${method}:${url}` (where `url` includes
 * query params). When a second GET arrives for a key already present, the
 * existing promise is reused so only one network call is made. Entries are
 * removed on settlement (success or failure) so subsequent identical requests
 * hit the network again. Write methods are never stored here.
 */
const inflightGetRequests = new Map<string, Promise<Response>>();

/**
 * Deduplicates a GET request against any in-flight request for the same key.
 * Each consumer receives an independent `Response` clone so that body
 * consumption (`.json()` / `.text()`) by one caller does not disturb the
 * other. The cache entry is cleared once the underlying network promise
 * settles, regardless of outcome.
 *
 * @param key   Dedup key in the form `${method}:${url}`.
 * @param run   Factory that performs the actual network request.
 * @returns A `Response` (cloned) for the deduplicated request.
 */
function dedupedGet(key: string, run: () => Promise<Response>): Promise<Response> {
  const existing = inflightGetRequests.get(key);
  if (existing) {
    // Clone so each caller can independently consume the body stream.
    return existing.then((response) => response.clone());
  }

  const promise = run().finally(() => {
    inflightGetRequests.delete(key);
  });
  inflightGetRequests.set(key, promise);

  // The originating caller also receives a clone; the canonical Response is
  // retained only by the stored promise so it remains cloneable for any
  // subsequent callers that arrive before settlement.
  return promise.then((response) => response.clone());
}

/**
 * Per-request options accepted by `fetchJson` in addition to the standard
 * `RequestInit`. These are intentionally optional and backward-compatible —
 * existing two-argument callers are unaffected.
 */
export interface FetchJsonOptions {
  /** Per-request timeout in milliseconds (default 15000). */
  timeoutMs?: number;
  /** Captured owner for delayed local outbox replay. */
  accountScope?: AccountScope;
  /** Max retry attempts for transient failures (default 3). Set to 0 to disable retry. */
  maxRetries?: number;
  /** Attempt an interactive write once. The caller owns any recovery. */
  immediateWrite?: boolean;
  /**
   * When `true`, bypasses GET request deduplication for this call. Use when a
   * caller needs a fresh network round-trip even if an identical GET is
   * already in flight (e.g. explicit cache-busting refresh). Only affects GET
   * requests; writes are never deduplicated.
   */
  skipDedup?: boolean;
  /**
   * Optional `AbortSignal` forwarded to the underlying `fetch()` call. When
   * React Query cancels a query (e.g. component unmount or query becomes
   * inactive), it passes its own signal here so the in-flight request is
   * aborted immediately rather than completing wastefully.
   *
   * If a `signal` is also present in `init.signal`, the caller-provided
   * `init.signal` takes precedence — both are composed by `fetchWithTimeout`.
   */
  signal?: AbortSignal;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractStructuredDetails(details: unknown): ParsedApiError['structuredDetails'] {
  if (!isRecord(details)) return null;
  const result: NonNullable<ParsedApiError['structuredDetails']> = {};
  if (typeof details.buyNowPriceGbp === 'number') result.buyNowPriceGbp = details.buyNowPriceGbp;
  if (typeof details.currentBuyNowPriceGbp === 'number') result.currentBuyNowPriceGbp = details.currentBuyNowPriceGbp;
  if (typeof details.minimumNextBidGbp === 'number') result.minimumNextBidGbp = details.minimumNextBidGbp;
  if (typeof details.minimumPreBidGbp === 'number') result.minimumPreBidGbp = details.minimumPreBidGbp;
  return Object.keys(result).length > 0 ? result : null;
}

/**
 * Server codes whose own `error` text is written for logs, not people.
 * The copy here is what the user can act on; the raw payload stays on
 * `details` for anything that needs the machine fields.
 */
const USER_FACING_ERROR_COPY: Record<string, string> = {
  // The media gate rejected the publish because the verified cover asset
  // has not reached `published` yet — retrying later is the recovery.
  MEDIA_NOT_PUBLISHED: 'Your photos are still being processed. Try again in a moment.',
  MEDIA_FINALIZATION_REQUIRED: 'A photo still needs to finish uploading. Try again in a moment.',
  RISK_PUBLISH_DENIED: 'This listing can\u2019t be published as it is. Review it and try again.',
};

export function parseApiError(error: unknown, fallback = 'Request failed'): ParsedApiError {
  if (error instanceof ApiRequestError) {
    const details = error.details;
    // Ladder rung 0 — correlation. A backend-typed error payload may carry
    // its own `correlationId`; otherwise the request-level id the transport
    // attached wins. Null when neither exists (fail-closed — a support
    // reference is evidence, never decoration).
    const correlationId =
      normalizeCorrelationId(isRecord(details) ? details.correlationId : undefined)
      ?? normalizeCorrelationId(error.correlationId);

    if (isRecord(details)) {
      const messageFromPayload = typeof details.error === 'string'
        ? details.error
        : typeof details.message === 'string'
          ? details.message
          : null;
      const codeFromPayload = typeof details.code === 'string' ? details.code : null;
      // A mapped code wins over the payload text: several gates phrase
      // their rejection for operators ("Cover media is still being
      // processed or moderated") rather than for the person waiting.
      const mappedCopy = codeFromPayload ? USER_FACING_ERROR_COPY[codeFromPayload] : undefined;
      const message = mappedCopy
        || messageFromPayload
        // Rung ladder: a failure the server authored no user-facing text for
        // degrades to the generic line — but only when the remaining message
        // is the transport's own machine text (`Request failed (502) for
        // https://…`, or the statusless `Network request failed for
        // https://…` a dropped connection produces). A hand-authored message
        // is a real reason and stays — including the statusless
        // client-authored copy ("You are offline…") and the
        // IDEMPOTENCY_IN_PROGRESS marker.
        || (isTransportFailureMessage(error.message)
          ? GENERIC_ERROR_FALLBACK
          : null)
        || error.message
        || fallback;

      return {
        message,
        code: codeFromPayload,
        status: error.status,
        isNetworkError: error.status === undefined,
        correlationId,
        structuredDetails: extractStructuredDetails(details),
      };
    }

    if (typeof details === 'string' && details.trim().length > 0) {
      // A 5xx string body is a gateway/proxy artifact (frequently HTML) —
      // not server-authored user copy. Below 500 the string is the
      // route's deliberate message ("Not Found") and is kept.
      const message = error.status !== undefined && error.status >= 500
        ? GENERIC_ERROR_FALLBACK
        : details;
      return {
        message,
        code: null,
        status: error.status,
        isNetworkError: error.status === undefined,
        correlationId,
        structuredDetails: null,
      };
    }

    return {
      // No usable payload: the transport's machine message degrades to the
      // generic line — statusless included (the URL never reaches the UI); a
      // hand-authored message (services pass human reasons as the message)
      // is kept — it is the reason, not the wire shape.
      message: isTransportFailureMessage(error.message)
        ? GENERIC_ERROR_FALLBACK
        : (error.message || fallback),
      code: null,
      status: error.status,
      isNetworkError: error.status === undefined,
      correlationId,
      structuredDetails: null,
    };
  }

  if (error instanceof Error) {
    return {
      message: error.message || fallback,
      code: null,
      status: undefined,
      isNetworkError: false,
      correlationId: null,
    };
  }

  return {
    message: fallback,
    code: null,
    status: undefined,
    isNetworkError: false,
    correlationId: null,
  };
}

/**
 * Whether a mutation's outcome is *unknown* rather than refused.
 *
 * A mutation has three possible endings, and only two of them are knowable from the
 * client's side of the wire. A 4xx is the route answering: it read the request and
 * declined it, so nothing was committed and the message can name the reason. A 5xx is
 * not an answer from the route either — it is the platform speaking for a request that
 * may already have been applied. And a network failure or an offline device is the
 * absence of any answer at all.
 *
 * Those last three are the same condition, and every money surface in this app needs to
 * know it, because the honest treatment is different: a refusal is corrected and
 * retried with a changed request, an unknown outcome is reconciled against the server's
 * own record before anything is retried. Treating an unknown as a failure invites a
 * retry that duplicates a committed mutation; treating it as a success claims a
 * transaction nobody has evidence for (§11).
 *
 * `isNetworkError` alone is not enough, which is why each surface has been rebuilding
 * this test by hand: a 502 arrives with a status and without an answer.
 *
 * Two more endings are unknowns wearing the costume of a refusal. A write the offline queue
 * captured will still be replayed with its original idempotency key, so its outcome is
 * pending rather than failed. And a 409 whose reason is that the same key is still committing
 * is the server saying *not yet*, not *no* — treating it as a refusal spends the key, and the
 * next attempt mints a new one beside a transaction that is still landing.
 */
export function isMutationOutcomeUnknown(
  parsed: { isNetworkError: boolean; status?: number; code?: string | null; message?: string },
  isOffline = false,
): boolean {
  if (isOffline || parsed.isNetworkError) return true;
  if (parsed.code === OFFLINE_WRITE_QUEUED_CODE || parsed.code === 'OFFLINE_UNREACHABLE' || parsed.code === 'WRITE_RESULT_UNKNOWN') return true;
  // `IDEMPOTENCY_IN_PROGRESS` is carried in `code` by some routes and in the payload text by
  // others, which is why both are read here rather than trusting one field. The backend should
  // state it as a code everywhere; until it does, the marker is matched at this boundary instead
  // of being re-regexed by every surface that has to decide.
  if (parsed.code === 'IDEMPOTENCY_IN_PROGRESS') return true;
  if (parsed.status === 409 && typeof parsed.message === 'string' && parsed.message.includes('IDEMPOTENCY_IN_PROGRESS')) return true;
  if (parsed.status === undefined) return true;
  return parsed.status >= 500;
}

function shouldSkipTokenRefresh(path: string) {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return (
    normalized.startsWith('/auth/login') ||
    normalized.startsWith('/auth/signup') ||
    normalized.startsWith('/auth/oauth') ||
    normalized.startsWith('/auth/magic-link') ||
    normalized.startsWith('/auth/otp') ||
    normalized.startsWith('/auth/refresh') ||
    normalized.startsWith('/auth/password-reset')
  );
}

/**
 * Auth endpoints must never enter the offline write queue. Their bodies
 * carry credentials (passwords, OTP codes, reset/magic-link tokens) that
 * would otherwise be persisted to AsyncStorage in cleartext and replayed
 * later without user intent — a queued login replayed on reconnect would
 * mint a session nobody asked for. Offline auth attempts fail closed with
 * an honest "not sent" error instead of a fabricated "will be submitted".
 */
function isOfflineQueueExcludedPath(path: string): boolean {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const pathname = normalized.split(/[?#]/, 1)[0].replace(/\/+$/, '');
  return normalized.startsWith('/auth/') || pathname === '/users/me/wishlist'
    || /^\/users\/me\/wishlist\/items\/[^/]+$/.test(pathname);
}

/** Collection creation has no server idempotency key. A dropped response
 * may follow a committed insert, so neither the offline queue nor transport
 * retries may replay this exact POST. Other collection routes keep the
 * existing write policy. */
function isNonReplayableCollectionCreate(path: string, method: string | undefined): boolean {
  if (method?.toUpperCase() !== 'POST') return false;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const pathname = normalized.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/';
  return pathname === '/collections';
}

async function hydrateAuthSession() {
  if (authSessionLoaded) {
    return;
  }

  if (authHydrationInFlight) return authHydrationInFlight;
  const generationAtReadStart = authSessionGeneration;
  const hydrate = async () => {
    try {
      const raw = await readStoredAuthSessionRaw();
      if (authSessionGeneration !== generationAtReadStart) return;
      if (!raw) {
        authSessionState = null;
        return;
      }

      const parsed = JSON.parse(raw) as Partial<AuthSessionState>;
      if (
        typeof parsed.accessToken === 'string' &&
        typeof parsed.refreshToken === 'string' &&
        parsed.accessToken.length > 0 &&
        parsed.refreshToken.length > 0
      ) {
        authSessionState = {
          ...(typeof parsed.userId === 'string' && parsed.userId ? { userId: parsed.userId } : {}),
          accessToken: parsed.accessToken,
          refreshToken: parsed.refreshToken,
          accessTokenExpiresInSeconds:
            typeof parsed.accessTokenExpiresInSeconds === 'number'
              ? parsed.accessTokenExpiresInSeconds
              : undefined,
          refreshTokenExpiresAt:
            typeof parsed.refreshTokenExpiresAt === 'string' ? parsed.refreshTokenExpiresAt : undefined,
        };
        return;
      }

      authSessionState = null;
    } catch {
      if (authSessionGeneration === generationAtReadStart) authSessionState = null;
    } finally {
      if (authSessionGeneration === generationAtReadStart) authSessionLoaded = true;
    }
  };
  const pending = hydrate();
  authHydrationInFlight = pending;
  try { await pending; } finally {
    if (authHydrationInFlight === pending) authHydrationInFlight = null;
  }
}

export async function getAuthSession() {
  await hydrateAuthSession();
  return authSessionState;
}

let authSessionPersistedAtMs: number | null = null;

export async function setAuthSession(nextSession: AuthSessionState) {
  authSessionGeneration += 1;
  authSessionState = nextSession;
  authSessionLoaded = true;
  authSessionPersistedAtMs = Date.now();
  await enqueueAuthStorageWrite(() => writeStoredAuthSessionRaw(JSON.stringify(nextSession)));
}

export async function clearAuthSession() {
  authSessionGeneration += 1;
  authSessionState = null;
  authSessionLoaded = true;
  authSessionPersistedAtMs = null;
  await enqueueAuthStorageWrite(clearStoredAuthSessionRaw);
}

/** Current explicit-session generation, used to reject late account work. */
export function getAuthSessionGeneration() {
  return authSessionGeneration;
}

/** Updates a token only while the explicit login/logout generation is current. */
export async function setAuthSessionForGeneration(
  expectedGeneration: number,
  nextSession: AuthSessionState,
): Promise<boolean> {
  await hydrateAuthSession();
  if (authSessionGeneration !== expectedGeneration) return false;
  authSessionState = nextSession;
  authSessionLoaded = true;
  authSessionPersistedAtMs = Date.now();
  await enqueueAuthStorageWrite(() => writeStoredAuthSessionRaw(JSON.stringify(nextSession)));
  return authSessionGeneration === expectedGeneration;
}

async function clearAuthSessionForGeneration(expectedGeneration: number) {
  if (authSessionGeneration !== expectedGeneration) return false;
  authSessionGeneration += 1;
  const clearedGeneration = authSessionGeneration;
  authSessionState = null;
  authSessionLoaded = true;
  authSessionPersistedAtMs = null;
  await enqueueAuthStorageWrite(clearStoredAuthSessionRaw);

  if (authSessionGeneration === clearedGeneration) {
    try {
      const { useStore } = await import('../store/useStore');
      const store = useStore.getState();
      if (store.isAuthenticated) store.logout({ sessionExpired: true });
    } catch {
      // Store may not be loaded during early bootstrap.
    }
  }
  return authSessionGeneration === clearedGeneration;
}

async function refreshAccessToken(baseUrl: string, expectedGeneration: number): Promise<string | null> {
  await hydrateAuthSession();

  if (authSessionGeneration !== expectedGeneration || !authSessionState?.refreshToken) {
    return null;
  }

  if (refreshInFlight?.generation === expectedGeneration) {
    return refreshInFlight.promise;
  }

  const refreshToken = authSessionState.refreshToken;
  const promise = (async () => {
    try {
      // Token refresh uses a shorter timeout (10s) and no retry — a hung or
      // failing refresh endpoint should fail fast so the user is sent to
      // re-login rather than waiting through backoff delays.
      const response = await fetchWithTimeout(`${baseUrl}/auth/refresh`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          refreshToken,
        }),
      }, 10000);

      if (!response.ok) {
        await clearAuthSessionForGeneration(expectedGeneration);
        return null;
      }

      const payload = (await response.json()) as {
        ok?: boolean;
        accessToken?: string;
        refreshToken?: string;
        accessTokenExpiresInSeconds?: number;
        refreshTokenExpiresAt?: string;
        user?: { id?: unknown };
      };

      if (
        payload.ok !== true ||
        typeof payload.accessToken !== 'string' ||
        typeof payload.refreshToken !== 'string'
      ) {
        await clearAuthSessionForGeneration(expectedGeneration);
        return null;
      }

      const refreshedOwnerId = typeof payload.user?.id === 'string' ? payload.user.id : authSessionState?.userId;
      if (authSessionState?.userId && refreshedOwnerId !== authSessionState.userId) {
        await clearAuthSessionForGeneration(expectedGeneration);
        return null;
      }
      const updated = await setAuthSessionForGeneration(expectedGeneration, {
        ...(refreshedOwnerId ? { userId: refreshedOwnerId } : {}),
        accessToken: payload.accessToken,
        refreshToken: payload.refreshToken,
        accessTokenExpiresInSeconds: payload.accessTokenExpiresInSeconds,
        refreshTokenExpiresAt: payload.refreshTokenExpiresAt,
      });

      return updated ? payload.accessToken : null;
    } catch {
      await clearAuthSessionForGeneration(expectedGeneration);
      return null;
    }
  })();
  const inFlight = { generation: expectedGeneration, promise };
  refreshInFlight = inFlight;

  try {
    return await promise;
  } finally {
    if (refreshInFlight === inFlight) refreshInFlight = null;
  }
}

async function parsePayload(response: Response) {
  const text = await response.text();
  let payload: unknown = null;

  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }

  return payload;
}

/** Native fetch otherwise labels serialized JSON as text/plain. Keep explicit
 * media types and multipart/binary bodies intact, including queued requests. */
function withJsonContentType(init: RequestInit): RequestInit {
  if (typeof init.body !== 'string') return init;
  const headers = new Headers(init.headers ?? {});
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  // Plain headers survive the offline queue's JSON storage; Headers does not.
  const serialized: Record<string, string> = {};
  headers.forEach((value, name) => { serialized[name] = value; });
  return { ...init, headers: serialized };
}

export async function fetchJson<T>(
  path: string,
  init?: RequestInit,
  options?: FetchJsonOptions
): Promise<T> {
  const requestScope = options?.accountScope ?? getAccountScope();
  const requestGeneration = authSessionGeneration;
  await hydrateAuthSession();
  if (!isAccountScopeCurrent(requestScope) || authSessionGeneration !== requestGeneration) {
    throw new ApiRequestError('The session changed before this request was sent.');
  }

  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;

  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = options?.maxRetries ?? DEFAULT_MAX_RETRIES;

  // Merge the caller-provided AbortSignal (e.g. from React Query) into the
  // RequestInit so it is composed with the internal timeout controller inside
  // `fetchWithTimeout`. If `init` already carries a signal, the init signal
  // wins — both are composed by the timeout layer.
  const mergedInit: RequestInit = withJsonContentType(options?.signal
    ? { ...init, signal: init?.signal ?? options.signal }
    : init ?? {});

  // Assign a client-generated request ID for log correlation. The backend may
  // echo its own `X-Request-Id` in the response; when present, that value is
  // preferred and overwrites `lastRequestId` after the response arrives.
  const requestId = generateRequestId();
  lastRequestId = requestId;

  const method = mergedInit.method?.toUpperCase();
  let requestAccessToken = authSessionState?.accessToken;
  // Record the outgoing request as a Sentry breadcrumb so client-side errors
  // can be correlated with backend logs via the shared request ID. The Sentry
  // proxy no-ops until initialised, so this is safe during app bootstrap.
  Sentry.addBreadcrumb!({
    category: 'api',
    message: `${method ?? 'GET'} ${path}`,
    level: 'info',
    data: { requestId, url },
  });

  // Proactively check if the refresh token has expired
  if (
    authSessionState?.refreshTokenExpiresAt &&
    !shouldSkipTokenRefresh(path)
  ) {
    const expiresAtMs = new Date(authSessionState.refreshTokenExpiresAt).getTime();
    if (Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now()) {
      await clearAuthSessionForGeneration(requestGeneration);
    }
  }

  // Proactively refresh access token if it is close to expiry
  if (
    authSessionState?.accessTokenExpiresInSeconds &&
    authSessionPersistedAtMs &&
    !shouldSkipTokenRefresh(path) &&
    authSessionState.refreshToken
  ) {
    const elapsedSincePersistedSec = (Date.now() - authSessionPersistedAtMs) / 1000;
    const bufferSec = 30;
    if (elapsedSincePersistedSec >= authSessionState.accessTokenExpiresInSeconds - bufferSec) {
      requestAccessToken = await refreshAccessToken(baseUrl, requestGeneration) ?? requestAccessToken;
    }
  }

  const isWriteMethod =
    mergedInit.method !== undefined &&
    ['POST', 'PUT', 'DELETE', 'PATCH'].includes(mergedInit.method.toUpperCase());
  const isCollectionCreate = isNonReplayableCollectionCreate(path, mergedInit.method);
  const immediateWrite = isWriteMethod && options?.immediateWrite === true;

  // Orchestrated publish/schedule commands and live bids carry their own
  // idempotency-key and persisted attempt-store recovery. They must NOT
  // enter the generic FIFO offline queue — a blind replay would
  // double-publish, resurrect a superseded schedule, or silently commit a
  // bid the user already dismissed after the UI resolved the attempt.
  // Timed-auction bids, pre-bids and Buy Now are keyed the same way and
  // reconciled by BidSheet / PreBidSheet / BuyNowSheet via lookup-by-key;
  // a queued replay could commit a bid minutes later at a price the user
  // never re-confirmed, after the sheet already resolved the attempt.
  const isOrchestratedMutation =
    /\/creator\/documents\/[^/]+\/(publications|schedule)\/?$/.test(path)
    || /\/streaming\/sessions\/[^/]+\/bids\/?$/.test(path)
    || /\/auctions\/[^/]+\/(bids|prebids|buy-now)\/?$/.test(path);

  if (isWriteMethod) {
    const networkState = await Network.getNetworkStateAsync();
    if (authSessionGeneration !== requestGeneration || !isAccountScopeCurrent(requestScope)) {
      throw new ApiRequestError('The session changed before this request was sent.');
    }
    if (networkState.isInternetReachable === false) {
      if (immediateWrite) {
        throw new ApiRequestError('This change was not sent. Reconnect and try again.', undefined, {
          code: 'OFFLINE_UNREACHABLE', status: 'not_sent',
        });
      }
      if (isCollectionCreate) {
        throw new ApiRequestError(
          'You are offline. This collection was not created. Reconnect and try again.',
          undefined,
          { code: 'OFFLINE_UNREACHABLE', status: 'not_sent' }
        );
      }
      if (isOrchestratedMutation) {
        // Offline before send — the outcome is unknown (the request may
        // reconcile via its idempotency key), NOT queued-for-replay.
        throw new ApiRequestError(
          'You are offline. This was not sent — check the result when you reconnect.',
          undefined,
          { code: 'OFFLINE_UNREACHABLE', status: 'unknown' }
        );
      }
      // Auth and wishlist writes have their own handling. The generic queue
      // cannot replay a superseded wishlist intent or reconcile its revision.
      if (isOfflineQueueExcludedPath(path)) {
        throw new ApiRequestError(
          'You are offline. This request was not sent — try again when you reconnect.',
          undefined,
          { code: 'OFFLINE_UNREACHABLE', status: 'unknown' }
        );
      }
      // Offline before the request even leaves the device: enqueue the write
      // mutation for later replay via the offline queue (WS33) so the user's
      // intent is preserved across connectivity gaps. The thrown error carries
      // `queuedId` and `status: 'queued'` so callers can distinguish a queued
      // write (NOT completed) from a real failure — this prevents the UI from
      // mistaking an offline-queued mutation for a successful submission.
      let queuedId: string | undefined;
      try {
        queuedId = useOfflineQueue.getState().pushToQueue(url, buildQueuedRequestInit(mergedInit), requestScope);
      } catch {
        throw new ApiRequestError('This action could not be saved offline. Reconnect and try again.', undefined,
          { code: 'OFFLINE_UNREACHABLE', status: 'unknown' });
      }
      throw new ApiRequestError(
        'You are offline. This action was saved and will be submitted automatically when you reconnect.',
        undefined,
        { code: OFFLINE_WRITE_QUEUED_CODE, queuedId, status: 'queued' }
      );
    }
  }

  const execute = async (overrideAccessToken?: string): Promise<Response> => {
    if (authSessionGeneration !== requestGeneration || !isAccountScopeCurrent(requestScope)) {
      throw new ApiRequestError('The session changed before this request was sent.');
    }
    if (requestScope.ownerId && !shouldSkipTokenRefresh(path)
      && authSessionState?.userId !== requestScope.ownerId) {
      throw new ApiRequestError('Your account session is being restored. Please try again.', undefined,
        { code: 'SESSION_OWNER_UNVERIFIED' });
    }
    const headers = new Headers(mergedInit.headers ?? {});
    const token = overrideAccessToken ?? requestAccessToken;

    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    // Tag every outgoing request with an X-Request-Id for client/backend log
    // correlation. Callers may pre-set the header to override the generated ID.
    if (!headers.has('X-Request-Id')) {
      headers.set('X-Request-Id', requestId);
    }

    // This POST has no idempotency key: a retry after a timeout or 5xx could
    // create a second collection even though the first insert committed.
    // The 401 refresh path below is safe because the collection route rejects
    // unauthenticated requests before its insert, then retries once with the
    // refreshed token.
    return fetchWithRetry(
      url,
      { ...mergedInit, headers },
      isCollectionCreate || immediateWrite ? 0 : maxRetries,
      timeoutMs
    );
  };

  // Acquire the response (network call + 401 auth-refresh retry). For GET
  // requests this is deduplicated against any in-flight request for the same
  // URL+params so concurrent callers share a single network round-trip; each
  // caller receives an independent `Response` clone. Write methods bypass
  // dedup entirely.
  const acquireResponse = async (): Promise<Response> => {
    let response: Response;
    try {
      const networkState = await Network.getNetworkStateAsync();
      if (networkState.isInternetReachable === false && !isWriteMethod) {
        throw new ApiRequestError(`Internet connection is offline`);
      }

      response = await execute();
    } catch (error) {
      // A caller abort is not a network failure: never wrap it, and never
      // enqueue a cancelled write for offline replay.
      if (isCancellationError(error)) {
        throw error;
      }
      if (error instanceof ApiRequestError) {
        throw error;
      }
      if (isWriteMethod) {
        if (immediateWrite) {
          throw new ApiRequestError('The server did not confirm the result.', undefined, {
            code: 'OFFLINE_UNREACHABLE', status: 'unknown',
          });
        }
        if (isCollectionCreate) {
          throw new ApiRequestError(
            'The connection dropped before collection creation was confirmed. Check your collections before retrying.',
            undefined,
            { code: 'OFFLINE_UNREACHABLE', status: 'unknown' }
          );
        }
        if (isOrchestratedMutation) {
          // Mid-flight drop — the request may have committed. The
          // orchestrator's keyed reconciliation resolves the outcome; a
          // blind FIFO replay must never fire a second publish/schedule.
          throw new ApiRequestError(
            'The connection dropped before the server confirmed the result — the outcome will be reconciled on reconnect.',
            undefined,
            { code: 'OFFLINE_UNREACHABLE', status: 'unknown' }
          );
        }
        // Auth and wishlist writes use their own recovery paths.
        if (isOfflineQueueExcludedPath(path)) {
          throw new ApiRequestError(
            'The connection dropped before the server confirmed the request — try again when you reconnect.',
            undefined,
            { code: 'OFFLINE_UNREACHABLE', status: 'unknown' }
          );
        }
        // The connection dropped mid-flight before the server confirmed the
        // result. Enqueue the mutation for replay so the user does not lose
        // the action — the offline queue (WS33) will retry with its own
        // exponential backoff once connectivity returns. The thrown error
        // carries `queuedId` and `status: 'queued'` so callers can distinguish
        // a queued write (result unknown, NOT confirmed) from a real failure.
        let queuedId: string | undefined;
        try {
          queuedId = useOfflineQueue.getState().pushToQueue(url, buildQueuedRequestInit(mergedInit), requestScope);
        } catch {
          throw new ApiRequestError('The result is unknown and this action could not be saved offline. Check it after reconnecting.', undefined,
            { code: 'OFFLINE_UNREACHABLE', status: 'unknown' });
        }
        throw new ApiRequestError(
          'The connection dropped before the server result was confirmed. Your action was saved offline and will be retried automatically.',
          undefined,
          { code: OFFLINE_WRITE_QUEUED_CODE, queuedId, status: 'queued' }
        );
      }
      const errorType = classifyNetworkError(error);
      const label = networkErrorCopyLabel(errorType);
      throw new ApiRequestError(`${label} for ${url}: ${(error as Error).message}`, undefined, { networkErrorType: errorType }, requestId);
    }

    if (
      response.status === 401 &&
      authSessionGeneration === requestGeneration &&
      !shouldSkipTokenRefresh(path) &&
      authSessionState?.refreshToken
    ) {
      const refreshedAccessToken = await refreshAccessToken(baseUrl, requestGeneration);
      if (refreshedAccessToken) {
        try {
          response = await execute(refreshedAccessToken);
        } catch (error) {
          if (isCancellationError(error)) {
            throw error;
          }
          const errorType = classifyNetworkError(error);
          const label = networkErrorCopyLabel(errorType);
          throw new ApiRequestError(`${label} for ${url}: ${(error as Error).message}`, undefined, { networkErrorType: errorType }, requestId);
        }
        // The retried request carried the FRESH token and the server still
        // refused it — the refreshed session is dead, not merely expired.
        // Clear it here (the same treatment a failed refresh gets) so no
        // surface keeps a session the backend has already rejected twice,
        // and the next attempt mints a real login instead of retrying a
        // credential loop.
        if (response.status === 401 && authSessionGeneration === requestGeneration) {
          await clearAuthSessionForGeneration(requestGeneration);
        }
      } else if (authSessionGeneration === requestGeneration) {
        // Token refresh failed — session is no longer valid. Trigger a
        // lazy logout so the navigator remounts to AuthLanding instead of
        // leaving the user on a screen with stale auth state. Flag the
        // expiry so the landing screen can say WHY, not just redirect.
        try {
          const { useStore } = await import('../store/useStore');
          useStore.getState().logout({ sessionExpired: true });
        } catch {
          // Store not available (e.g. during app bootstrap) — safe to ignore.
        }
      }
    }

    return response;
  };

  const isGetRequest = method === undefined || method === 'GET';
  const shouldDedup = isGetRequest && options?.skipDedup !== true;
  const response = shouldDedup
    ? await dedupedGet(`GET:${requestGeneration}:${url}`, acquireResponse)
    : await acquireResponse();

  if (authSessionGeneration !== requestGeneration || !isAccountScopeCurrent(requestScope)) {
    throw new ApiRequestError('The session changed before this response completed.');
  }

  // Prefer the backend's X-Request-Id (when echoed in the response) for log
  // correlation so support tickets reference the server-side trace, not the
  // client-generated UUID.
  const backendRequestId = response.headers.get('X-Request-Id');
  if (backendRequestId) {
    lastRequestId = backendRequestId;
  }
  // The id this response can be traced by: the backend's echo when present,
  // otherwise the id the client sent on the request. Carried on every
  // thrown error below so a failure is correlatable per-request, not just
  // through the global lastRequestId of whatever ran last.
  const responseCorrelationId = backendRequestId ?? requestId;

  const payload = await parsePayload(response);

  if (authSessionGeneration !== requestGeneration || !isAccountScopeCurrent(requestScope)) {
    throw new ApiRequestError('The session changed before this response completed.');
  }

  if (!response.ok) {
    throw new ApiRequestError(
      `Request failed (${response.status}) for ${url}`,
      response.status,
      payload,
      responseCorrelationId
    );
  }

  return payload as T;
}

/**
 * Performs an authenticated fetch and returns the raw `Response` without
 * parsing the body. A non-OK status is NOT itself an error here — the
 * caller branches on it — with two exceptions that do throw:
 *
 *   - Session guards: when the auth-session generation or account scope
 *     changes while the request is in flight, this throws
 *     `ApiRequestError('The session changed…')` instead of returning a
 *     response bound to a session that no longer exists. That includes the
 *     post-refresh-401 path: when the retried request is rejected again the
 *     dead session is cleared (which bumps the generation), so the caller
 *     gets the throw rather than a 401 `Response` — the same treatment
 *     `fetchJson` gives it (pinned by apiClientPostRefresh401 tests).
 *   - Network-level failures surface as `ApiRequestError` with
 *     `status === undefined` (timeout / dropped connection copy).
 *
 * This is the low-level counterpart to `fetchJson`: it shares the same
 * auth-token hydration, proactive refresh, X-Request-Id tagging, timeout,
 * and retry-on-transient-failure behaviour, but hands the caller the
 * `Response` so it can branch on status codes before consuming the body.
 *
 * Use this (instead of `fetchJson`) for endpoints whose contract requires
 * status-code-based branching — e.g. the unknown-result lookup that returns
 * 200 / 202 / 404 with distinct semantics. For the common case where a
 * non-2xx is an error, prefer `fetchJson`.
 *
 * Note: unlike `fetchJson`, this function does NOT deduplicate GET
 * requests and does NOT enqueue writes when offline.
 */
export async function fetchWithAuth(
  path: string,
  init?: RequestInit,
  options?: FetchJsonOptions
): Promise<Response> {
  const requestScope = options?.accountScope ?? getAccountScope();
  const requestGeneration = authSessionGeneration;
  await hydrateAuthSession();
  if (!isAccountScopeCurrent(requestScope) || authSessionGeneration !== requestGeneration) {
    throw new ApiRequestError('The session changed before this request was sent.');
  }

  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;

  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = options?.maxRetries ?? DEFAULT_MAX_RETRIES;

  const mergedInit: RequestInit = withJsonContentType(options?.signal
    ? { ...init, signal: init?.signal ?? options.signal }
    : init ?? {});

  const requestId = generateRequestId();
  lastRequestId = requestId;

  const method = mergedInit.method?.toUpperCase();
  let requestAccessToken = authSessionState?.accessToken;
  Sentry.addBreadcrumb!({
    category: 'api',
    message: `${method ?? 'GET'} ${path}`,
    level: 'info',
    data: { requestId, url },
  });

  // Proactively check if the refresh token has expired
  if (
    authSessionState?.refreshTokenExpiresAt &&
    !shouldSkipTokenRefresh(path)
  ) {
    const expiresAtMs = new Date(authSessionState.refreshTokenExpiresAt).getTime();
    if (Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now()) {
      await clearAuthSessionForGeneration(requestGeneration);
    }
  }

  // Proactively refresh access token if it is close to expiry
  if (
    authSessionState?.accessTokenExpiresInSeconds &&
    authSessionPersistedAtMs &&
    !shouldSkipTokenRefresh(path) &&
    authSessionState.refreshToken
  ) {
    const elapsedSincePersistedSec = (Date.now() - authSessionPersistedAtMs) / 1000;
    const bufferSec = 30;
    if (elapsedSincePersistedSec >= authSessionState.accessTokenExpiresInSeconds - bufferSec) {
      requestAccessToken = await refreshAccessToken(baseUrl, requestGeneration) ?? requestAccessToken;
    }
  }

  const execute = async (overrideAccessToken?: string): Promise<Response> => {
    if (authSessionGeneration !== requestGeneration || !isAccountScopeCurrent(requestScope)) {
      throw new ApiRequestError('The session changed before this request was sent.');
    }
    if (requestScope.ownerId && !shouldSkipTokenRefresh(path)
      && authSessionState?.userId !== requestScope.ownerId) {
      throw new ApiRequestError('Your account session is being restored. Please try again.', undefined,
        { code: 'SESSION_OWNER_UNVERIFIED' });
    }
    const headers = new Headers(mergedInit.headers ?? {});
    const token = overrideAccessToken ?? requestAccessToken;

    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    if (!headers.has('X-Request-Id')) {
      headers.set('X-Request-Id', requestId);
    }

    return fetchWithRetry(
      url,
      { ...mergedInit, headers },
      maxRetries,
      timeoutMs
    );
  };

  let response: Response;
  try {
    response = await execute();
  } catch (error) {
    if (isCancellationError(error)) {
      throw error;
    }
    if (error instanceof ApiRequestError) {
      throw error;
    }
    const errorType = classifyNetworkError(error);
    const label = networkErrorCopyLabel(errorType);
    throw new ApiRequestError(`${label} for ${url}: ${(error as Error).message}`, undefined, { networkErrorType: errorType }, requestId);
  }

  if (
    response.status === 401 &&
    authSessionGeneration === requestGeneration &&
    !shouldSkipTokenRefresh(path) &&
    authSessionState?.refreshToken
  ) {
    const refreshedAccessToken = await refreshAccessToken(baseUrl, requestGeneration);
    if (refreshedAccessToken) {
      try {
        response = await execute(refreshedAccessToken);
      } catch (error) {
        if (isCancellationError(error)) {
          throw error;
        }
        const errorType = classifyNetworkError(error);
        const label = networkErrorCopyLabel(errorType);
        throw new ApiRequestError(`${label} for ${url}: ${(error as Error).message}`, undefined, { networkErrorType: errorType }, requestId);
      }
      // The retried request carried the FRESH token and the server still
      // refused it — the refreshed session is dead, not merely expired.
      // Clear it here (the same treatment a failed refresh gets) so no
      // caller keeps branching on a session the backend has already
      // rejected twice.
      if (response.status === 401 && authSessionGeneration === requestGeneration) {
        await clearAuthSessionForGeneration(requestGeneration);
      }
    } else if (authSessionGeneration === requestGeneration) {
      try {
        const { useStore } = await import('../store/useStore');
        useStore.getState().logout({ sessionExpired: true });
      } catch {
        // Store not available (e.g. during app bootstrap) — safe to ignore.
      }
    }
  }

  const backendRequestId = response.headers.get('X-Request-Id');
  if (backendRequestId) {
    lastRequestId = backendRequestId;
  }

  if (authSessionGeneration !== requestGeneration || !isAccountScopeCurrent(requestScope)) {
    throw new ApiRequestError('The session changed before this response completed.');
  }
  return response;
}

/** Persist only replayable request data. Credentials and native objects must
 * never enter ordinary AsyncStorage or become a corrupt replay body. */
function buildQueuedRequestInit(init: RequestInit): RequestInit {
  if (init.body != null && typeof init.body !== 'string') {
    throw new Error('This upload cannot be saved in the offline write queue.');
  }
  const headers: Record<string, string> = {};
  new Headers(init.headers ?? {}).forEach((value, name) => {
    if (!['authorization', 'cookie', 'proxy-authorization'].includes(name.toLowerCase())) headers[name] = value;
  });
  return { method: init.method, headers, ...(init.body != null ? { body: init.body } : {}) };
}

/** One authenticated replay path for app startup and every reconnect surface. */
export async function replayOfflineRequest(
  url: RequestInfo | URL,
  init?: RequestInit,
  scope: AccountScope = getAccountScope(),
): Promise<Response> {
  if (!scope.ownerId || !isAccountScopeCurrent(scope)) throw new Error('The session changed.');
  const baseUrl = getApiBaseUrl();
  const target = String(url);
  if (!target.startsWith(`${baseUrl}/`)) throw new Error('Queued action belongs to another API endpoint.');
  return fetchWithAuth(target.slice(baseUrl.length), buildQueuedRequestInit(init ?? {}), {
    accountScope: scope,
    maxRetries: 0,
  });
}
