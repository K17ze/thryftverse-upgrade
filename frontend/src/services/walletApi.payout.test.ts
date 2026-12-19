/**
 * lookupPayoutByIdempotencyKey — absence is never proof.
 *
 * The payout row commits in the same transaction as the ledger legs,
 * behind FOR UPDATE locks (payout_accounts, seller_payable) that a
 * concurrent payout can hold past the client's 15s timeout. A lookup that
 * races the POST therefore sees no row while the POST may still commit —
 * so a 404 must never become a 'safe_to_retry' claim: the withdraw hook
 * clears its idempotency key on that outcome, and a retry under a fresh
 * key can commit a second payout beside the first (the DB's
 * (user_id, idempotency_key) unique index cannot help a different key).
 *
 * These tests fail against the old mapper, which returned
 * 'safe_to_retry' on 404 and 'acknowledged' for any 200 body.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchJson } = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('../lib/apiClient', () => ({ fetchJson }));

import { lookupPayoutByIdempotencyKey } from './walletApi';

describe('lookupPayoutByIdempotencyKey', () => {
  // mockReset, not just clear: a failed test must not leak queued
  // mockRejectedValueOnce answers into the next test's fetch.
  // Block body on purpose — an arrow that RETURNS the mock makes this
  // vitest harness fail every test in the file (measured 2026-12-18).
  beforeEach(() => {
    fetchJson.mockReset();
  });

  it('treats a lookup 404 as processing — the payout transaction may still commit', async () => {
    fetchJson.mockRejectedValue({ status: 404 });

    await expect(lookupPayoutByIdempotencyKey('user_one', 'payout_key_1'))
      .resolves.toEqual({ status: 'processing' });
    expect(fetchJson).toHaveBeenCalledWith(
      '/users/user_one/payout-requests/lookup-by-key/payout_key_1',
    );
  });

  it('treats the server processing answer as processing, never an acknowledgement', async () => {
    // The repaired backend answers 200 { status: 'processing' } for an
    // invisible row. The old mapper acknowledged ANY 200 body — which
    // would fabricate an acknowledgement out of a null payoutRequest.
    fetchJson.mockResolvedValue({ ok: true, status: 'processing' });

    await expect(lookupPayoutByIdempotencyKey('user_one', 'payout_key_1'))
      .resolves.toEqual({ status: 'processing' });
  });

  it('never reports safe_to_retry — not for 404, not for a transient failure', async () => {
    // The type still allows the variant (shared LookupResult), so pin the
    // adapter's contract directly: no failure mode may emit it.
    fetchJson.mockRejectedValueOnce({ status: 404 });
    fetchJson.mockRejectedValueOnce({ status: 503 });
    fetchJson.mockRejectedValueOnce(new Error('Network request failed'));

    await expect(lookupPayoutByIdempotencyKey('u', 'k1')).resolves.toEqual({ status: 'processing' });
    await expect(lookupPayoutByIdempotencyKey('u', 'k2')).resolves.toEqual({ status: 'processing' });
    await expect(lookupPayoutByIdempotencyKey('u', 'k3')).resolves.toEqual({ status: 'processing' });
  });

  it('returns the stored payout request only for an acknowledged result', async () => {
    const payoutRequest = { id: 'po_1', amountGbp: 25, amountCurrency: 'GBP' };
    fetchJson.mockResolvedValue({ ok: true, status: 'acknowledged', payoutRequest });

    await expect(lookupPayoutByIdempotencyKey('user_one', 'payout_key_1'))
      .resolves.toEqual({ status: 'acknowledged', value: payoutRequest });
  });

  it('the acknowledged value carries the persisted fee statement through to the receipt path', async () => {
    // The fee is persisted on the payout_requests row (backend migration
    // 411) and the lookup reads the statement columns, so the reconciled
    // receipt can restate the fee the request was charged. The mapper
    // passes the stored row through exactly — a stated 0 survives as 0,
    // a row without a statement stays null (no fee line, never a guess).
    const payoutRequest = {
      id: 'po_1',
      amountGbp: 25,
      amountCurrency: 'GBP',
      fee: { amountGbp: 0, currency: 'GBP' },
    };
    fetchJson.mockResolvedValue({ ok: true, status: 'acknowledged', payoutRequest });

    const result = await lookupPayoutByIdempotencyKey('user_one', 'payout_key_1');
    expect(result.status).toBe('acknowledged');
    if (result.status === 'acknowledged') {
      expect(result.value.fee).toEqual({ amountGbp: 0, currency: 'GBP' });
    }

    fetchJson.mockResolvedValueOnce({ ok: true, status: 'acknowledged', payoutRequest: { ...payoutRequest, fee: null } });
    const nullFee = await lookupPayoutByIdempotencyKey('user_one', 'payout_key_2');
    if (nullFee.status === 'acknowledged') {
      expect(nullFee.value.fee).toBeNull();
    }
  });
});