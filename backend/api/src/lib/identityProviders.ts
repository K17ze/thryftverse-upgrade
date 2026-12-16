import { createHash } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { config } from '../config.js';

export type OAuthProvider = 'google' | 'apple';

export interface VerifiedSocialIdentity {
  provider: OAuthProvider;
  providerUserId: string;
  email: string | null;
  emailVerified: boolean;
  /**
   * The provider's display name for this person, when the provider supplies
   * one. Provenance differs by provider and the difference is load-bearing:
   *
   *   - Google: read from the verified tokeninfo payload (`name`). The
   *     tokeninfo endpoint is Google's own verified response to a Google-
   *     signed token, so the name is provider-asserted, not client-asserted.
   *   - Apple: Apple's identity token carries NO name claim. The name
   *     arrives on the authorization response (`fullName`) on FIRST
   *     authorization only — later sign-ins send nothing — and the client
   *     forwards it. It is therefore client-asserted and may be absent on
   *     every sign-in after the first.
   *
   * Either way it is a display-name suggestion for the profile, never an
   * identity claim: identity remains `provider + providerUserId`.
   */
  displayName: string | null;
}

interface GoogleTokenInfoPayload {
  sub?: string;
  aud?: string;
  iss?: string;
  email?: string;
  email_verified?: string | boolean;
  name?: string;
}

const APPLE_ISSUER = 'https://appleid.apple.com';
const appleJwks = createRemoteJWKSet(new URL(`${APPLE_ISSUER}/auth/keys`));

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asBooleanLike(value: unknown): boolean {
  if (typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'string') {
    return value.trim().toLowerCase() === 'true';
  }

  return false;
}

function assertGoogleAudience(audience: string) {
  if (!config.googleOAuthClientIds.length) {
    if (config.nodeEnv === 'production') {
      throw new Error('Google OAuth audience allowlist is not configured');
    }

    return;
  }

  if (!config.googleOAuthClientIds.includes(audience)) {
    throw new Error('Google identity token audience is not allowed');
  }
}

export async function verifyGoogleIdentityToken(idToken: string): Promise<VerifiedSocialIdentity> {
  if (!idToken || idToken.length < 20) {
    throw new Error('Invalid Google identity token');
  }

  const response = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
    {
      method: 'GET',
      signal: AbortSignal.timeout(7000),
    }
  );

  if (!response.ok) {
    throw new Error('Unable to verify Google identity token');
  }

  const payload = (await response.json()) as GoogleTokenInfoPayload;

  const providerUserId = asNonEmptyString(payload.sub);
  const audience = asNonEmptyString(payload.aud);
  const issuer = asNonEmptyString(payload.iss);

  if (!providerUserId || !audience || !issuer) {
    throw new Error('Google identity token payload is incomplete');
  }

  if (issuer !== 'accounts.google.com' && issuer !== 'https://accounts.google.com') {
    throw new Error('Google identity token issuer is invalid');
  }

  assertGoogleAudience(audience);

  return {
    provider: 'google',
    providerUserId,
    email: asNonEmptyString(payload.email),
    emailVerified: asBooleanLike(payload.email_verified),
    // Google's tokeninfo response carries the account name; it is part of
    // the verified payload, so carrying it is safe (see the field doc).
    displayName: asNonEmptyString(payload.name),
  };
}

export async function verifyAppleIdentityToken(
  identityToken: string,
  expectedRawNonce?: string,
): Promise<VerifiedSocialIdentity> {
  if (!identityToken || identityToken.length < 20) {
    throw new Error('Invalid Apple identity token');
  }

  if (config.nodeEnv === 'production' && !config.appleOAuthAudience) {
    throw new Error('Apple OAuth audience is not configured');
  }

  const verificationOptions: {
    issuer: string;
    audience?: string;
  } = {
    issuer: APPLE_ISSUER,
  };

  if (config.appleOAuthAudience) {
    verificationOptions.audience = config.appleOAuthAudience;
  }

  const { payload } = await jwtVerify(identityToken, appleJwks, verificationOptions);

  // Nonce binding — the token must have been minted for THIS auth attempt.
  // See assertAppleNonceClaim for the convention this validates against.
  assertAppleNonceClaim(payload.nonce, expectedRawNonce);

  const providerUserId = asNonEmptyString(payload.sub);
  if (!providerUserId) {
    throw new Error('Apple identity token payload is incomplete');
  }

  return {
    provider: 'apple',
    providerUserId,
    email: asNonEmptyString(payload.email),
    emailVerified: asBooleanLike(payload.email_verified),
    // Apple's identity token has no name claim — the caller (the route)
    // supplies the client-forwarded fullName separately; see the field doc
    // on VerifiedSocialIdentity.displayName.
    displayName: null,
  };
}

/**
 * Validates the identity token's `nonce` claim against the raw nonce the
 * client generated for this sign-in attempt.
 *
 * CONVENTION KNOWLEDGE — marked as such because live Apple documentation
 * could not be consulted while writing this (web verification unavailable):
 * Apple's native Sign In guidance requires the client to pass a nonce in the
 * authorization request, and the identity token's `nonce` claim then carries
 * the SHA-256 hash (hex) of that raw nonce — NOT the raw value. (Google, by
 * contrast, echoes the raw nonce; the two providers differ and this verifier
 * must not be copied across them.) The client therefore sends the RAW nonce
 * alongside the token and this function hashes it for comparison.
 *
 * Posture:
 *   - Claim present + matching hash        -> pass (the token was minted
 *     for this exact attempt; a stolen or replayed token from a different
 *     attempt fails here).
 *   - Claim present + no client nonce       -> reject. The client asked
 *     Apple for a nonce-bound token but never told the server what it was.
 *   - Claim present + mismatching hash      -> reject (401 at the route).
 *   - Claim absent + client nonce provided  -> reject. The client bound its
 *     attempt with a nonce, so a claim-less token did not come from that
 *     request (Apple embeds the claim whenever a nonce was requested).
 *   - Claim absent + no client nonce        -> pass. That combination is a
 *     legacy client that never requested a nonce. Rejecting here would
 *     break every already-shipped app build on the next backend deploy;
 *     the grace window closes by making the client parameter required once
 *     the installed base has rolled over. (The nonce's job is binding the
 *     token to the attempt — it was never a secret, and its absence in the
 *     legacy case degrades to the pre-nonce security level, not below it.)
 */
export function assertAppleNonceClaim(
  claimNonce: unknown,
  expectedRawNonce: string | undefined,
): void {
  const claim = asNonEmptyString(claimNonce);

  if (!expectedRawNonce) {
    // Legacy client (no nonce requested) — nothing to bind. Documented
    // grace window; see the doc comment above.
    if (claim) {
      throw new Error('Apple identity token nonce claim cannot be verified — client nonce missing');
    }
    return;
  }

  if (!claim) {
    throw new Error('Apple identity token carries no nonce claim for a nonce-bound sign-in attempt');
  }

  const expected = createHash('sha256').update(expectedRawNonce, 'utf8').digest('hex');
  if (expected.toLowerCase() !== claim.toLowerCase()) {
    throw new Error('Apple identity token nonce claim does not match the sign-in attempt');
  }
}
