/**
 * kycFailureReasonParity.test.ts — the vendor's decline reason reaches
 * the web declined surface (mobile round 18, Coinbase KYC_FAILURE_REASON
 * grammar).
 *
 * The backend has carried `failureReason` on the kyc-status read since
 * round 18 (server-gated to the declined statuses it explains). The web
 * typed it nowhere: a declined user on the web saw the generic line while
 * the vendor's actual finding sat unseen — the exact gap round 18 closed
 * on mobile. Pinned here, rule for rule as the mobile screen states it:
 *   1. the wire carries the reason end-to-end (fetchKycStatus passes it
 *      through verbatim; absent stays absent — never an empty string);
 *   2. the declined body is the shared model's answer: the specific
 *      replaces the generic, never both, never neither;
 *   3. expired keeps its lapse wording — the reason explains a decline,
 *      not a lapsed session;
 *   4. a blank/whitespace reason is no reason (§11 fail-closed);
 *   5. the flow surface actually reads the reason off the status query.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi, afterEach } from 'vitest';

import { declinedVerificationBody } from '@/components/verification/verificationModel';
import { fetchKycStatus } from '@/lib/api/services/verification';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8');

const GENERIC = 'We couldn’t confirm your identity this time — you can run it again.';
const LAPSED = 'The verification session lapsed before it was completed — start a fresh one.';
const REASON = 'The document image was too blurry to read.';

describe('the declined body is the mobile rule, rule for rule', () => {
  it('states the vendor’s reason when the read carries one', () => {
    expect(declinedVerificationBody('rejected', REASON)).toBe(REASON);
  });

  it('falls back to the generic line when no reason is carried', () => {
    expect(declinedVerificationBody('rejected', null)).toBe(GENERIC);
    expect(declinedVerificationBody('rejected', undefined)).toBe(GENERIC);
  });

  it('treats a blank reason as no reason — never an empty statement', () => {
    expect(declinedVerificationBody('rejected', '   ')).toBe(GENERIC);
  });

  it('keeps the lapse wording for expired — the reason explains a decline', () => {
    expect(declinedVerificationBody('expired', REASON)).toBe(LAPSED);
    expect(declinedVerificationBody('expired', null)).toBe(LAPSED);
  });

  it('answers only the declined statuses', () => {
    expect(declinedVerificationBody('verified')).toBe('');
    expect(declinedVerificationBody('pending')).toBe('');
    expect(declinedVerificationBody('not_started')).toBe('');
  });
});

describe('the web surface actually reads the reason off the status query', () => {
  it('LiveVerificationFlow wires the shared model with the query’s failureReason', () => {
    const flow = read('../components/verification/LiveVerificationFlow.tsx');
    expect(flow).toContain('declinedVerificationBody(status, statusQuery.data?.failureReason)');
    // The generic/lapsed literals live in the model now — the flow must not
    // restate them (one owner of the wording, the same discipline the offer
    // shipping note applies).
    expect(flow).not.toContain('We couldn’t confirm your identity this time');
  });

  it('the wire type declares the reason as optional-nullable', () => {
    const service = read('../lib/api/services/verification.ts');
    expect(service).toContain('failureReason?: string | null;');
  });
});

describe('the wire carries the reason end-to-end', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.NEXT_PUBLIC_API_BASE_URL;
  });

  it('fetchKycStatus passes the reason through verbatim and nulls an absent one', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://127.0.0.1:4000';
    const payloads: Record<string, unknown> = {
      user_with: {
        ok: true,
        kycStatus: {
          status: 'rejected',
          level: 'none',
          vendor: 'stripe_identity',
          documentStatus: 'rejected',
          livenessStatus: 'unsubmitted',
          tradingEnabled: false,
          failureReason: REASON,
        },
      },
      user_without: {
        ok: true,
        kycStatus: {
          status: 'rejected',
          level: 'none',
          vendor: 'stripe_identity',
          documentStatus: 'rejected',
          livenessStatus: 'unsubmitted',
          tradingEnabled: false,
        },
      },
    };
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const url = String(input instanceof URL ? input : (input as Request).url ?? input);
      const id = url.includes('user_without') ? 'user_without' : 'user_with';
      return Response.json(payloads[id]);
    });
    const withReason = await fetchKycStatus('user_with');
    expect(withReason?.failureReason).toBe(REASON);
    const withoutReason = await fetchKycStatus('user_without');
    expect(withoutReason?.failureReason ?? null).toBeNull();
  });
});
