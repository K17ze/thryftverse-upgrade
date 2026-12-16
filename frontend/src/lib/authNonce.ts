/**
 * Per-attempt nonce generation for the Apple Sign In identity-token binding.
 *
 * Backend contract: `assertAppleNonceClaim` in
 * backend/api/src/lib/identityProviders.ts hashes the raw nonce and compares
 * it against the identity token's `nonce` claim.
 *
 * CONVENTION KNOWLEDGE — marked as such because live Apple documentation
 * could not be consulted while writing this (web verification unavailable):
 * Apple's native Sign In guidance requires the client to pass a nonce in the
 * authorization request, and the identity token's `nonce` claim then carries
 * the SHA-256 hash (hex) of that raw value — not the raw value itself.
 * (Google echoes the raw nonce; the providers differ.) So the client
 * generates a fresh raw nonce per attempt, passes it to
 * `AppleAuthentication.signInAsync({ nonce })` — supported by the installed
 * expo-apple-authentication (~57.0.1): `AppleAuthenticationSignInOptions.nonce`
 * — and sends the RAW value alongside the identity token. The server does
 * the hashing.
 *
 * The nonce is per-attempt and never stored: existing sessions are untouched,
 * and a stolen token from a previous attempt fails the server's claim check.
 *
 * Entropy source follows the repository's existing pattern
 * (lib/apiClient.ts `generateRequestId`): the platform CSPRNG via
 * `crypto.getRandomValues` where available, with a documented non-crypto
 * fallback for runtimes that lack it. 32 bytes -> 64 hex chars; the backend
 * schema accepts 16–512.
 */
export function generateAuthNonce(): string {
  const bytes = new Uint8Array(32);

  const globalCrypto = (globalThis as unknown as {
    crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array };
  }).crypto;

  if (typeof globalCrypto?.getRandomValues === 'function') {
    globalCrypto.getRandomValues(bytes);
  } else {
    // Legacy-runtime fallback — the same documented posture as
    // apiClient.generateRequestId: never reached on modern React Native,
    // which ships crypto.
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}