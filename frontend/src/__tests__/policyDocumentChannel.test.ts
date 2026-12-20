/**
 * policyDocumentChannel.test.ts
 *
 * The client seam of the server-stated disclosure channel (wave 93, item 3):
 * fetchPolicyDocument reads the published policy row from
 * GET /policies/:policyKey and fails closed — a 404 (no published row) maps
 * to null so the calling surface renders no claim, while any other failure
 * propagates instead of being silently swallowed into "no policy".
 *
 * Harness: the apiClient transport is mocked (the postSignupMoments pattern);
 * the real service runs.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const transport = vi.hoisted(() => ({ fetchJson: vi.fn() }));

vi.mock('../lib/apiClient', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../lib/apiClient')>();
  return {
    ...mod,
    fetchJson: transport.fetchJson,
  };
});

import { fetchPolicyDocument } from '../services/commerceApi';
import { ApiRequestError } from '../lib/apiClient';

const POLICY = {
  policyKey: 'buyer_protection',
  version: 1,
  title: 'Buyer Protection',
  summary: 'Items covered by Thryftverse Buyer Protection.',
  body: 'Full policy body.',
  publishedAt: '2026-01-01T00:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('fetchPolicyDocument — the server-stated copy channel seam', () => {
  it('reads the published row from the policies endpoint', async () => {
    transport.fetchJson.mockResolvedValueOnce({ ok: true, policy: POLICY });
    const result = await fetchPolicyDocument('buyer_protection');
    expect(result).toEqual(POLICY);
    expect(transport.fetchJson).toHaveBeenCalledWith('/policies/buyer_protection');
  });

  it('a 404 (no published row) maps to null — fail-closed, never a fabricated policy', async () => {
    transport.fetchJson.mockRejectedValueOnce(
      new ApiRequestError('Request failed (404)', 404, { code: 'POLICY_NOT_FOUND' })
    );
    const result = await fetchPolicyDocument('buyer_protection');
    expect(result).toBeNull();
  });

  it('any other failure propagates — a network drop is not "no policy"', async () => {
    transport.fetchJson.mockRejectedValueOnce(
      new ApiRequestError('Request failed (502)', 502)
    );
    await expect(fetchPolicyDocument('buyer_protection')).rejects.toThrow();
  });

  it('keySeparator-safe: the policy key is URL-encoded', async () => {
    transport.fetchJson.mockResolvedValueOnce({ ok: true, policy: POLICY });
    await fetchPolicyDocument('buyer protection');
    expect(transport.fetchJson).toHaveBeenCalledWith('/policies/buyer%20protection');
  });
});