import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The bid and co-own-order by-key mappers — absence is never proof
 * (web parity for the payout grammar shipped in 60e5096e and extended to
 * the bid / Buy Now / co-own-order paths).
 *
 * The bid POST commits its row behind the auction FOR UPDATE lock and the
 * co-own order POST commits its command and its order in one transaction
 * behind the asset lock — both ahead of locks a concurrent writer can hold
 * past the client's timeout. A 404 mid-stall therefore proves nothing, and
 * the old mappers' 'safe_to_retry' answer cleared the caller's idempotency
 * key — a fresh-key retry could commit a second bid / order beside a
 * still-committing one. These tests fail against the old mappers.
 */
const transport = vi.hoisted(() => ({ fetchJson: vi.fn() }));

vi.mock('@/lib/api/http', () => ({
  fetchJson: transport.fetchJson,
  ApiRequestError: class ApiRequestError extends Error {
    constructor(message: string, readonly status?: number) { super(message); }
  },
  parseApiError: (error: unknown) => {
    const status = (error as { status?: number })?.status;
    return {
      message: error instanceof Error ? error.message : String(error),
      status,
      isNetworkError: status === undefined,
    };
  },
}));

import { lookupAuctionBidByIdempotencyKey } from '@/lib/api/services/auctions';
import { lookupCoOwnOrderByKey } from '@/lib/api/services/coown';

beforeEach(() => {
  transport.fetchJson.mockReset();
});

describe('auction bid lookup — absence is never proof', () => {
  it('treats a lookup 404 as processing — the bid transaction may still commit', async () => {
    transport.fetchJson.mockRejectedValueOnce(
      Object.assign(new Error('not found'), { status: 404 }),
    );

    await expect(lookupAuctionBidByIdempotencyKey('bid_key_1'))
      .resolves.toEqual({ status: 'processing' });
  });

  it('treats the server processing answer as processing, never an acknowledgement', async () => {
    // The repaired backend answers 200 { status: 'processing' } for an
    // invisible row. The old mapper acknowledged ANY 200 body — a
    // committed-looking answer out of a body with no bid in it.
    transport.fetchJson.mockResolvedValueOnce({ ok: true, status: 'processing' });

    await expect(lookupAuctionBidByIdempotencyKey('bid_key_1'))
      .resolves.toEqual({ status: 'processing' });
  });

  it('returns the committed bid only for a visible acknowledged row', async () => {
    transport.fetchJson.mockResolvedValueOnce({
      ok: true,
      status: 'acknowledged',
      bid: {
        id: 91,
        auctionId: 'auc_1',
        amountGbp: 138.6,
        isProxy: false,
        maxBidGbp: null,
        retractedAt: null,
        retractedReason: null,
        createdAt: '2026-12-01T00:00:00.000Z',
      },
      auction: { endsAt: '2026-12-02T00:00:00.000Z', extensionCount: 0, extended: false },
    });

    await expect(lookupAuctionBidByIdempotencyKey('bid_key_1'))
      .resolves.toEqual({ status: 'acknowledged' });
  });

  it('never reports safe_to_retry — not for 404, not for a transient failure', async () => {
    transport.fetchJson.mockRejectedValueOnce({ status: 404 });
    transport.fetchJson.mockRejectedValueOnce({ status: 503 });
    transport.fetchJson.mockRejectedValueOnce(new Error('Network request failed'));

    await expect(lookupAuctionBidByIdempotencyKey('k1')).resolves.toEqual({ status: 'processing' });
    await expect(lookupAuctionBidByIdempotencyKey('k2')).resolves.toEqual({ status: 'processing' });
    await expect(lookupAuctionBidByIdempotencyKey('k3')).resolves.toEqual({ status: 'processing' });
  });
});

describe('co-own order lookup — absence is never proof', () => {
  const order = {
    id: 42,
    assetId: 'asset_1',
    side: 'buy',
    orderType: 'protected_market',
    units: 5,
    unitPriceGbp: 6,
    feeGbp: 0.3,
    totalGbp: 30.3,
    status: 'open',
    createdAt: '2026-12-01T00:00:00.000Z',
  };

  it('treats a lookup 404 as processing — the order transaction may still commit', async () => {
    // The old mapper read 404 as "no record, resubmit"; the order POST
    // commits its command and its order in one transaction, so a
    // still-committing order is invisible and absence proves nothing.
    transport.fetchJson.mockRejectedValueOnce(
      Object.assign(new Error('not found'), { status: 404 }),
    );

    await expect(lookupCoOwnOrderByKey('asset_1', 'order_key_1'))
      .resolves.toEqual({ status: 'processing' });
  });

  it('treats a 200 without an order — the repaired processing body — as processing', async () => {
    transport.fetchJson.mockResolvedValueOnce({ ok: true, status: 'processing' });

    await expect(lookupCoOwnOrderByKey('asset_1', 'order_key_1'))
      .resolves.toEqual({ status: 'processing' });
  });

  it('treats a dropped connection as processing, never a throw that reads as refusal', async () => {
    transport.fetchJson.mockRejectedValueOnce(new Error('Network request failed'));

    await expect(lookupCoOwnOrderByKey('asset_1', 'order_key_1'))
      .resolves.toEqual({ status: 'processing' });
  });

  it('returns the stored order only for a visible acknowledged row', async () => {
    transport.fetchJson.mockResolvedValueOnce({ ok: true, status: 'acknowledged', order });

    const result = await lookupCoOwnOrderByKey('asset_1', 'order_key_1');
    expect(result.status).toBe('acknowledged');
    if (result.status === 'acknowledged') {
      expect(result.order.id).toBe('42');
      expect(result.order.status).toBe('open');
    }
  });
});