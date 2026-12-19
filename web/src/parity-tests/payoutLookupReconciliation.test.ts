import { afterEach, describe, expect, it, vi } from 'vitest';

const transport = vi.hoisted(() => ({ fetchJson: vi.fn() }));

vi.mock('@/lib/api/http', () => ({
  fetchJson: transport.fetchJson,
  ApiRequestError: class ApiRequestError extends Error {
    constructor(message: string, readonly status: number) { super(message); }
  },
  parseApiError: (error: unknown) => {
    const status = (error as { status?: number })?.status;
    return {
      message: error instanceof Error ? error.message : String(error),
      status,
      // Mirrors the real classifier: a statusless rejection is a dropped
      // connection (unknown outcome), a statused one is a server answer.
      isNetworkError: status === undefined,
    };
  },
}));

import {
  PayoutRequestError,
  lookupPayoutByIdempotencyKey,
  submitPayoutRequest,
} from '@/lib/api/services/payouts';

/**
 * The payout by-key lookup answered 'safe_to_retry' on a 404, and
 * submitPayoutRequest turned that into "No withdrawal was recorded.
 * Please try again." while the withdraw workflow cleared the idempotency
 * key — a retry then minted a fresh key, which the
 * (user_id, idempotency_key) unique index cannot dedupe. The payout row
 * commits behind FOR UPDATE locks (payout_accounts, seller_payable) that
 * a concurrent payout can hold past the client's timeout, so a 404 at
 * time T does not prove the in-flight POST will not commit at T+ε.
 *
 * These tests fail against the old mapper (404 → safe_to_retry; any 200
 * → acknowledged) and pin the repaired contract: only a visible payout
 * row proves a commit; absence keeps the key and keeps polling.
 */
afterEach(() => {
  vi.useRealTimers();
});

describe('payout unknown-outcome lookup — absence is never proof', () => {
  it('treats a lookup 404 as processing — the payout transaction may still commit', async () => {
    transport.fetchJson.mockRejectedValueOnce(
      Object.assign(new Error('not found'), { status: 404 }),
    );

    await expect(lookupPayoutByIdempotencyKey('user_one', 'payout_key_1'))
      .resolves.toEqual({ status: 'processing' });
  });

  it('treats the server processing answer as processing, never an acknowledgement', async () => {
    // The repaired backend answers 200 { status: 'processing' } for an
    // invisible row. The old mapper acknowledged ANY 200 body — it would
    // hand back an undefined payoutRequest as a confirmed withdrawal.
    transport.fetchJson.mockResolvedValueOnce({ ok: true, status: 'processing' });

    await expect(lookupPayoutByIdempotencyKey('user_one', 'payout_key_1'))
      .resolves.toEqual({ status: 'processing' });
  });

  it('returns the stored payout request only for an acknowledged result', async () => {
    const payoutRequest = { id: 'po_1', amountGbp: 25, amountCurrency: 'GBP' };
    transport.fetchJson.mockResolvedValueOnce({ ok: true, status: 'acknowledged', payoutRequest });

    await expect(lookupPayoutByIdempotencyKey('user_one', 'payout_key_1'))
      .resolves.toEqual({ status: 'acknowledged', payoutRequest });
  });

  it('a lost payout whose lookups 404 ends as unknown-outcome, never "nothing was recorded"', async () => {
    // The race the old contract invited: POST lost, lookup 404s while the
    // payout transaction can still commit, old code said "No withdrawal
    // was recorded. Please try again." and the caller cleared its key.
    // Repaired contract: the 404s are 'processing', the poll budget runs
    // out, and the only terminal statement is the honest unknown one —
    // the key survives so any resubmission replays this attempt.
    vi.useFakeTimers();
    transport.fetchJson
      // The POST itself: response lost (statusless rejection).
      .mockRejectedValueOnce(new Error('Network request failed'))
      // Every lookup poll: 404 mid-stall.
      .mockRejectedValue(Object.assign(new Error('not found'), { status: 404 }));

    const pending = submitPayoutRequest('user_one', {
      payoutAccountId: 1,
      amountGbp: 25,
      idempotencyKey: 'payout_key_1',
    });
    const settled = pending.catch((error: unknown) => error);

    // The poll budget: 8 attempts with 1.5+3+6+10+10+10+10s of backoff.
    await vi.advanceTimersByTimeAsync(60_000);

    const err = await settled;
    expect(err).toBeInstanceOf(PayoutRequestError);
    const payoutError = err as PayoutRequestError;
    expect(payoutError.outcomeUnknown).toBe(true);
    expect(payoutError.message).toContain('check payout activity');
    expect(payoutError).not.toHaveProperty('safeToRetry');
    // POST + all 8 lookup polls ran — the old contract stopped at the
    // first 404 and declared the withdrawal absent.
    expect(transport.fetchJson).toHaveBeenCalledTimes(9);
  });
});

describe('payout fee statement — restated on every acknowledged path', () => {
  // The fee is persisted on the payout_requests row (backend migration
  // 411): the 201, the idempotent replay and the reconciled lookup all
  // restate the statement the row stores. The service normalizes it to
  // feeGbp — a stated 0 survives as 0, a row without a statement stays
  // null (no fee line on the receipt, never a guessed zero).

  const storedRequest = (fee: { amountGbp: number; currency: string } | null) => ({
    id: 'po_1',
    amountGbp: 25,
    amountCurrency: 'GBP',
    fee,
  });

  it('the fresh 201 carries the server-stated fee', async () => {
    // The 201 states the fee at the top level (derived from the row it
    // just wrote) — the same statement the row stores.
    transport.fetchJson.mockResolvedValueOnce({
      ok: true,
      payoutRequest: storedRequest({ amountGbp: 0, currency: 'GBP' }),
      fee: { amountGbp: 0, currency: 'GBP' },
    });

    const res = await submitPayoutRequest('user_one', {
      payoutAccountId: 1,
      amountGbp: 25,
      idempotencyKey: 'payout_key_1',
    });
    expect(res.feeGbp).toBe(0);
  });

  it('a lost response reconciled from the stored row restates the persisted fee', async () => {
    // The unknown-outcome receipt path: POST response lost, the first
    // lookup poll proves the commit — the fee comes back from the row.
    transport.fetchJson
      .mockRejectedValueOnce(new Error('Network request failed'))
      .mockResolvedValueOnce({
        ok: true,
        status: 'acknowledged',
        payoutRequest: storedRequest({ amountGbp: 0, currency: 'GBP' }),
      });

    const res = await submitPayoutRequest('user_one', {
      payoutAccountId: 1,
      amountGbp: 25,
      idempotencyKey: 'payout_key_1',
    });
    expect(res.idempotent).toBe(true);
    expect(res.feeGbp).toBe(0);
  });

  it('a row without a statement states no fee — null, never a guessed zero', async () => {
    // Rows written before migration 411 carry no statement.
    transport.fetchJson.mockResolvedValueOnce({
      ok: true,
      payoutRequest: storedRequest(null),
    });

    const res = await submitPayoutRequest('user_one', {
      payoutAccountId: 1,
      amountGbp: 25,
      idempotencyKey: 'payout_key_1',
    });
    expect(res.feeGbp).toBeNull();
  });
});