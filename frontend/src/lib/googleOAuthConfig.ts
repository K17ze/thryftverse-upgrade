/**
 * Google OAuth configuration truth — the single source for "can this build
 * actually run Google sign-in", shared by every surface that offers the
 * button (login, sign-up, auth landing, account deletion).
 *
 * The defect this module ends: four surfaces each inlined
 * `process.env.EXPO_PUBLIC_GOOGLE_OAUTH_* || 'dev-client-id-placeholder'`
 * and gated the button on "any client id present". A build that forgot its
 * real ids — or copied `.env.example`, whose values are
 * `your-google-android-client-id`-shaped placeholders — passed that gate and
 * offered a Google button whose request carried an id Google does not
 * recognise: an external error page where a sign-in button should be. That
 * is a broken control masquerading as working, the same lie the web app's
 * oauthClients.ts refuses to tell ("without the public client id there is no
 * honest button to render").
 *
 * The gate is now fail-closed and platform-aware: the button is offered only
 * when the client id the Google request will resolve to *on this platform*
 * is a Google-issued id. The resolution mirrors expo-auth-session's own
 * (platform slot, then the shared clientId — see its Google provider), so
 * the gate and the request can never disagree about which id is in play.
 */
import { Platform } from 'react-native';

/**
 * Google issues every OAuth client id as `<digits>-<random>.apps.googleusercontent.com`.
 * The values that reach a build by accident — `.env.example`'s
 * `your-google-android-client-id`, the crash-guards below — never carry the
 * suffix. Shape is the honest floor: it cannot see a well-formed id assigned
 * to the wrong platform, but it refuses to offer a button whose id Google
 * will not recognise.
 */
const GOOGLE_CLIENT_ID_SUFFIX = '.apps.googleusercontent.com';

/**
 * Crash-guards, not configuration. `Google.useIdTokenAuthRequest` throws when
 * the id it resolves to is undefined, which would take the whole screen down
 * in a build with no OAuth configured — so the hook is always handed a
 * defined id. These never reach Google: the button is offered only when
 * {@link hasGoogleOAuthConfig} is true, so no request can be prompted with
 * them. They exist so a misconfigured build degrades to "no Google button",
 * never to a crashed screen.
 */
const PLACEHOLDER_CLIENT_ID = 'dev-client-id-placeholder';
const PLACEHOLDER_ANDROID_CLIENT_ID = 'dev-android-client-id-placeholder';

export interface GoogleOAuthClientIds {
  clientId?: string;
  iosClientId?: string;
  androidClientId?: string;
  webClientId?: string;
}

/** Reads one env slot; blank or whitespace counts as unset. */
function readEnvId(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

/** The client ids this build carries, per platform slot. */
export function readGoogleOAuthClientIds(): GoogleOAuthClientIds {
  return {
    clientId: readEnvId(process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID),
    iosClientId: readEnvId(process.env.EXPO_PUBLIC_GOOGLE_OAUTH_IOS_CLIENT_ID),
    androidClientId: readEnvId(process.env.EXPO_PUBLIC_GOOGLE_OAUTH_ANDROID_CLIENT_ID),
    webClientId: readEnvId(process.env.EXPO_PUBLIC_GOOGLE_OAUTH_WEB_CLIENT_ID),
  };
}

/** Is this a Google-issued client id, not a placeholder or leftover? */
function isGoogleClientId(value: string | undefined): value is string {
  return typeof value === 'string' && value.toLowerCase().endsWith(GOOGLE_CLIENT_ID_SUFFIX);
}

/**
 * The id the Google request resolves to for a platform — the same
 * platform-slot-then-shared-clientId resolution expo-auth-session applies.
 */
function resolveClientIdForPlatform(ids: GoogleOAuthClientIds, platform: string): string | undefined {
  if (platform === 'ios') return ids.iosClientId ?? ids.clientId;
  if (platform === 'android') return ids.androidClientId ?? ids.clientId;
  return ids.webClientId ?? ids.clientId;
}

/**
 * Google sign-in is offered only when this platform's resolved client id is
 * a Google-issued id. Fail-closed: no ids, `.env.example` placeholders, or a
 * placeholder on the platform in use all mean no Google button — the surface
 * renders without it rather than offering one that fails obscurely.
 *
 * `platform` defaults to the running platform; tests pass it explicitly.
 */
export function hasGoogleOAuthConfig(platform: string = Platform.OS): boolean {
  return isGoogleClientId(resolveClientIdForPlatform(readGoogleOAuthClientIds(), platform));
}

/**
 * The config handed to `Google.useIdTokenAuthRequest` — one definition for
 * every surface instead of four copies of the same fallback chain. The
 * placeholder ids are the documented crash-guards above; the fields are the
 * platform slots the request resolves through.
 */
export function googleIdTokenAuthRequestConfig() {
  const ids = readGoogleOAuthClientIds();
  return {
    clientId: ids.clientId ?? PLACEHOLDER_CLIENT_ID,
    iosClientId: ids.iosClientId,
    androidClientId: ids.androidClientId ?? PLACEHOLDER_ANDROID_CLIENT_ID,
    webClientId: ids.webClientId,
  };
}