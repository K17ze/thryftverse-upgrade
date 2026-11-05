import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchJson } = vi.hoisted(() => ({ fetchJson: vi.fn() }));

vi.mock('../lib/apiClient', () => ({ fetchJson }));
vi.mock('../constants/runtimeFlags', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../constants/runtimeFlags')>()),
  ENABLE_RUNTIME_MOCKS: false,
}));

import { fetchAuctionPaymentStatus } from './marketApi';

/**
 * GET /auctions/:id/payment-status is the only authoritative winner-pay read
 * on the native surface, and the only one that repairs a captured intent whose
 * auction settle never landed. These assertions pin the transport contract:
 * the poll must not be deduplicated (a folded response would replay a stale
 * status) and an absent status must never read as paid.
 */
describe('fetchAuctionPaymentStatus', () => {
  beforeEach(() => {
    fetchJson.mockReset();
  });

  it('reads the authoritative route with dedup disabled and encodes the id', async () => {
    fetchJson.mockResolvedValue({
      ok: true,
      paymentStatus: 'paid',
      orderId: 'ord_1',
      auction: { id: 'auc_1', status: 'settled' },
    });

    const result = await fetchAuctionPaymentStatus('auc/1');

    expect(fetchJson).toHaveBeenCalledWith('/auctions/auc%2F1/payment-status', undefined, {
      skipDedup: true,
    });
    expect(result).toEqual({
      paymentStatus: 'paid',
      orderId: 'ord_1',
      auctionStatus: 'settled',
      settlementState: undefined,
      settlementReason: undefined,
    });
  });

  it('preserves "unpaid" — proof that no intent was minted — and reconciliation detail', async () => {
    fetchJson.mockResolvedValue({
      paymentStatus: 'unpaid',
      settlementState: 'requires_reconciliation',
      settlementReason: 'capture without settle',
    });

    const result = await fetchAuctionPaymentStatus('auc_1');

    expect(result.paymentStatus).toBe('unpaid');
    expect(result.settlementState).toBe('requires_reconciliation');
    expect(result.settlementReason).toBe('capture without settle');
  });

  it('defaults a missing status to pending, never to paid', async () => {
    fetchJson.mockResolvedValue({ ok: true });

    const result = await fetchAuctionPaymentStatus('auc_1');

    expect(result.paymentStatus).toBe('pending');
    expect(result.orderId).toBeUndefined();
    expect(result.auctionStatus).toBeUndefined();
  });
});
