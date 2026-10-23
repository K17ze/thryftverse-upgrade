/**
 * Provider SDK bridges for live OAuth. The backend verifies provider-issued
 * ID tokens (POST /auth/oauth/google|apple), so each button's whole job is
 * to acquire a real credential from the provider's own SDK — no hand-rolled
 * OAuth, no faked round-trip.
 *
 * Both providers are env-gated. Without the public client id there is no
 * honest button to render, so the landing shows its "not set up" line
 * instead of a dead control:
 *   NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID — Google OAuth web client id; must
 *     also be listed in the backend's GOOGLE_OAUTH_CLIENT_IDS or the server
 *     rejects the token audience.
 *   NEXT_PUBLIC_APPLE_OAUTH_CLIENT_ID — Apple Services ID; its registered
 *     return URL must include {origin}/auth/apple/callback.
 */

const GOOGLE_GSI_SRC = 'https://accounts.google.com/gsi/client';
export const APPLE_SDK_SRC =
  'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js';

const GOOGLE_OAUTH_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID?.trim() || null;
const APPLE_OAUTH_CLIENT_ID = process.env.NEXT_PUBLIC_APPLE_OAUTH_CLIENT_ID?.trim() || null;

export function isGoogleOAuthConfigured(): boolean {
  return GOOGLE_OAUTH_CLIENT_ID !== null;
}

export function isAppleOAuthConfigured(): boolean {
  return APPLE_OAUTH_CLIENT_ID !== null;
}

// ── Minimal provider SDK surface types ──────────────────────────────────────

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleMomentNotification {
  isNotDisplayed: () => boolean;
  isSkippedMoment: () => boolean;
  isDismissedMoment: () => boolean;
}

interface GoogleAccountsId {
  initialize: (config: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
  }) => void;
  prompt: (listener?: (notification: GoogleMomentNotification) => void) => void;
}

interface AppleSignInResponse {
  authorization?: { id_token?: string };
}

interface AppleAuthApi {
  init: (config: {
    clientId: string;
    scope: string;
    redirectURI: string;
    usePopup: boolean;
  }) => void;
  signIn: () => Promise<AppleSignInResponse>;
}

declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleAccountsId } };
    AppleID?: { auth?: AppleAuthApi };
  }
}

// ── Script loading ──────────────────────────────────────────────────────────

const scriptPromises = new Map<string, Promise<void>>();

function loadScript(src: string): Promise<void> {
  const existing = scriptPromises.get(src);
  if (existing) return existing;
  const promise = new Promise<void>((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => {
      scriptPromises.delete(src);
      reject(new Error(`Could not load provider script`));
    };
    document.head.appendChild(el);
  });
  scriptPromises.set(src, promise);
  return promise;
}

// ── Token acquisition ───────────────────────────────────────────────────────

/** Google's One Tap prompt → ID token. Rejects with honest copy when the
 *  prompt can't show, the user dismisses it, or the SDK never produced a
 *  credential — it never fabricates a token. */
export async function requestGoogleIdToken(): Promise<string> {
  const clientId = GOOGLE_OAUTH_CLIENT_ID;
  if (!clientId) {
    throw new Error('Google sign-in is not set up on this deployment.');
  }
  try {
    await loadScript(GOOGLE_GSI_SRC);
  } catch {
    throw new Error('Google sign-in could not be loaded — check your connection and try again.');
  }
  const googleId = window.google?.accounts?.id;
  if (!googleId) {
    throw new Error('Google sign-in is unavailable right now.');
  }

  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const fail = (message: string) => {
      if (!settled) {
        settled = true;
        reject(new Error(message));
      }
    };
    googleId.initialize({
      client_id: clientId,
      callback: (response) => {
        if (settled) return;
        settled = true;
        if (typeof response.credential === 'string' && response.credential.length > 0) {
          resolve(response.credential);
        } else {
          reject(new Error('Google did not return a sign-in credential.'));
        }
      },
    });
    googleId.prompt((notification) => {
      if (notification.isNotDisplayed()) {
        fail('Google sign-in could not be shown in this browser right now.');
      } else if (notification.isSkippedMoment() || notification.isDismissedMoment()) {
        fail('Google sign-in was dismissed.');
      }
    });
  });
}

/** Apple's JS SDK popup flow → `id_token`. The popup's redirect page is
 *  /auth/apple/callback, which loads the same SDK so it can relay the
 *  web_message response back to this window. A user-cancelled popup is a
 *  quiet cancel, not an error banner. */
export async function requestAppleIdentityToken(): Promise<string> {
  const clientId = APPLE_OAUTH_CLIENT_ID;
  if (!clientId) {
    throw new Error('Apple sign-in is not set up on this deployment.');
  }
  try {
    await loadScript(APPLE_SDK_SRC);
  } catch {
    throw new Error('Apple sign-in could not be loaded — check your connection and try again.');
  }
  const appleAuth = window.AppleID?.auth;
  if (!appleAuth) {
    throw new Error('Apple sign-in is unavailable right now.');
  }

  appleAuth.init({
    clientId,
    scope: 'name email',
    redirectURI: `${window.location.origin}/auth/apple/callback`,
    usePopup: true,
  });

  try {
    const response = await appleAuth.signIn();
    const token = response?.authorization?.id_token;
    if (typeof token !== 'string' || token.length === 0) {
      throw new Error('Apple did not return a sign-in credential.');
    }
    return token;
  } catch (error) {
    // The SDK rejects cancellations with `{error: 'popup_closed_by_user'}`
    // shaped objects, not Error instances.
    const code =
      typeof error === 'object' && error !== null && 'error' in error
        ? String((error as { error?: unknown }).error)
        : '';
    if (/popup_closed|cancel/i.test(code)) {
      throw new Error('Apple sign-in was cancelled.');
    }
    throw error instanceof Error ? error : new Error('Apple sign-in failed.');
  }
}
