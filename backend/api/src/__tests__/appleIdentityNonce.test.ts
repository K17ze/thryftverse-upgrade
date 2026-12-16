// Apple Sign In nonce-binding contract — the identity token must have been
// minted for the sign-in attempt that presents it.
//
// This file unit-tests the PURE verifier (assertAppleNonceClaim) against the
// real module — no load-hook stubs, no network:
//
//   claim = SHA-256(raw nonce) hex  + matching client nonce -> pass
//   claim present, case-different hex                        -> pass
//   claim present + mismatching hash                         -> reject
//   claim present + no client nonce                          -> reject
//   claim absent  + client nonce provided                    -> reject
//   claim absent  + no client nonce (legacy client)          -> pass
//
// The JWKS/network half of verifyAppleIdentityToken is deliberately not
// exercised here (it needs Apple's real keys); the nonce logic is extracted
// into the pure function precisely so it can be. The route wiring — the body
// nonce reaching the verifier, and a refusal becoming a 401 — is pinned in
// appleOAuthNonceWiring.test.ts with a stubbed verifier.

import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { createHash } from 'node:crypto';

// No loader hooks in this file: the real module loads as shipped.
const { assertAppleNonceClaim } = await import('../lib/identityProviders.js');

const sha256Hex = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');

describe('assertAppleNonceClaim', () => {
  const RAW_NONCE = 'd41d8cd98f00b204e9800998ecf8427e-attempt-nonce';

  test('matching SHA-256 hash of the raw nonce passes', () => {
    assertAppleNonceClaim(sha256Hex(RAW_NONCE), RAW_NONCE);
  });

  test('the claim hex compares case-insensitively', () => {
    assertAppleNonceClaim(sha256Hex(RAW_NONCE).toUpperCase(), RAW_NONCE);
  });

  test('a mismatching hash is rejected — a token from a different attempt', () => {
    assert.throws(
      () => assertAppleNonceClaim(sha256Hex('a-different-attempt-nonce'), RAW_NONCE),
      /nonce claim does not match/,
    );
  });

  test('a claim with no client nonce is rejected — the binding is unverifiable', () => {
    assert.throws(
      () => assertAppleNonceClaim(sha256Hex(RAW_NONCE), undefined),
      /client nonce missing/,
    );
  });

  test('a claim-less token presented WITH a client nonce is rejected — it did not come from that request', () => {
    assert.throws(
      () => assertAppleNonceClaim(undefined, RAW_NONCE),
      /no nonce claim/,
    );
  });

  test('a claim-less token with no client nonce passes — the documented legacy grace window', () => {
    // Already-shipped app builds request no nonce; their tokens carry no
    // claim. Rejecting would break them on deploy.
    assertAppleNonceClaim(undefined, undefined);
    assertAppleNonceClaim(null, undefined);
    assertAppleNonceClaim('', undefined);
  });

  test('a whitespace-only claim is treated as absent (asNonEmptyString)', () => {
    assertAppleNonceClaim('   ', undefined);
    assert.throws(() => assertAppleNonceClaim('   ', RAW_NONCE), /no nonce claim/);
  });
});