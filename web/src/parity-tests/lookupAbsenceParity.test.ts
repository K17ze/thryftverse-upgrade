import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The bid, co-own-order and listing-offer by-key mappers — absence is never
 * proof (web parity for the payout grammar shipped in 60e5096e and extended
 * to the bid / Buy Now / co-own-order paths, then to the offer creations).
 *
 * The bid POST commits its row behind the auction FOR UPDATE lock, the
 * co-own order POST commits its command and its order in one transaction
 * behind the asset lock, and every offer creation commits its keyed row
 * behind the listing (or parent-offer) FOR UPDATE lock — all ahead of locks
 * a concurrent writer can hold past the client's timeout. A 404 mid-stall
 * therefore proves nothing, and the old mappers' conclusive answers
 * ('safe_to_retry' / a null verdict) told clients the write did not happen
 * while it could still commit. These tests fail against the old mappers.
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
  // commerce.ts imports the session reader and record guard from the same
  // module — provided so the offers lookup below can be exercised against
  // the real service (offersSegmentParity.test.ts uses the same set).
  getAuthSession: vi.fn(),
  isRecord: (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value),
}));

import { lookupAuctionBidByIdempotencyKey } from '@/lib/api/services/auctions';
import { lookupCoOwnOrderByKey } from '@/lib/api/services/coown';
import { lookupOfferByIdempotencyKey } from '@/lib/api/services/commerce';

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

describe('listing-offer lookup — absence is never proof', () => {
  const offerRow = {
    id: 'offer_1',
    listingId: 'lst_1',
    buyerId: 'buyer_1',
    sellerId: 'seller_1',
    offerPriceGbp: 72.5,
    status: 'pending',
    offeredByUserId: 'buyer_1',
    createdAt: '2026-12-19T18:00:00.000Z',
  };

  it('treats a lookup 404 as processing — the create transaction may still commit', async () => {
    // The old mapper read the 404 as the server's "nothing committed"
    // verdict; the keyed row commits behind the listing (or parent-offer)
    // FOR UPDATE lock, so a still-committing offer is invisible and
    // absence proves nothing.
    transport.fetchJson.mockRejectedValueOnce(
      Object.assign(new Error('not found'), { status: 404 }),
    );

    await expect(lookupOfferByIdempotencyKey('offer_key_1'))
      .resolves.toEqual({ status: 'processing' });
  });

  it('treats a 200 without an offer — the repaired processing body — as processing', async () => {
    transport.fetchJson.mockResolvedValueOnce({ ok: true, status: 'processing' });

    await expect(lookupOfferByIdempotencyKey('offer_key_1'))
      .resolves.toEqual({ status: 'processing' });
  });

  it('treats a dropped connection or 5xx as processing, never a verdict', async () => {
    transport.fetchJson.mockRejectedValueOnce(new Error('Network request failed'));
    transport.fetchJson.mockRejectedValueOnce(
      Object.assign(new Error('bad gateway'), { status: 502 }),
    );

    await expect(lookupOfferByIdempotencyKey('k1')).resolves.toEqual({ status: 'processing' });
    await expect(lookupOfferByIdempotencyKey('k2')).resolves.toEqual({ status: 'processing' });
  });

  it('returns the stored offer only for a visible acknowledged row', async () => {
    transport.fetchJson.mockResolvedValueOnce({ ok: true, status: 'acknowledged', offer: offerRow });

    const result = await lookupOfferByIdempotencyKey('offer_key_1');
    expect(result.status).toBe('acknowledged');
    if (result.status === 'acknowledged') {
      expect(result.offer.id).toBe('offer_1');
      expect(result.offer.offerPriceGbp).toBe(72.5);
    }
  });
});