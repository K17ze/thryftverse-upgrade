/**
 * The bid, Buy Now, seller-launch and co-own-order by-key mappers — absence is never proof.
 *
 * All three POSTs write their claim/commit record inside a transaction AHEAD
 * of a FOR UPDATE lock (the auction row for bids and Buy Now, the co-own
 * asset for orders) that a concurrent writer can hold past the client's
 * timeout. A lookup that races the POST therefore sees no row while the POST
 * may still commit — so a 404 must never become a 'safe_to_retry' claim:
 * BidSheet/BuyNowSheet/TradeConfirmScreen cleared their idempotency keys on
 * that outcome, and a retry under a freshly minted key could commit a second
 * bid / purchase / order beside the first (the (bidder|user|asset, key)
 * dedupe cannot help a different key). Same repaired grammar as
 * lookupPayoutByIdempotencyKey (60e5096e) and the 1ZE conversions lookup.
 *
 * These tests fail against the old mappers, which returned 'safe_to_retry'
 * on 404 and acknowledged any 200 body without a visible row.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchJson, fetchWithAuth } = vi.hoisted(() => ({
  fetchJson: vi.fn(),
  fetchWithAuth: vi.fn(),
}));
vi.mock('../lib/apiClient', () => ({
  fetchJson,
  fetchWithAuth,
  parseApiError: (error: unknown) => error,
  ApiRequestError: class ApiRequestError extends Error {},
}));

import {
  lookupAuctionBidByIdempotencyKey,
  lookupAuctionBuyNowByIdempotencyKey,
  lookupAuctionLaunchByIdempotencyKey,
  lookupCoOwnOrderByIdempotencyKey,
} from './marketApi';

describe('lookupAuctionBidByIdempotencyKey', () => {
  // Block body on purpose — an arrow that RETURNS the mock makes this
  // vitest harness fail every test in the file (measured 2026-12-18).
  beforeEach(() => {
    fetchJson.mockReset();
    fetchWithAuth.mockReset();
  });

  it('treats a lookup 404 as processing — the bid transaction may still commit', async () => {
    fetchJson.mockRejectedValue({ status: 404 });

    await expect(lookupAuctionBidByIdempotencyKey('bid_key_1'))
      .resolves.toEqual({ status: 'processing' });
    expect(fetchJson).toHaveBeenCalledWith(
      '/users/me/auction-bids/lookup-by-key/bid_key_1',
    );
  });

  it('treats the server processing answer as processing, never an acknowledgement', async () => {
    // The repaired backend answers 200 { status: 'processing' } for an
    // invisible row. The old mapper acknowledged ANY 200 body — it would
    // spread an undefined bid into a fabricated acknowledgement.
    fetchJson.mockResolvedValue({ ok: true, status: 'processing' });

    await expect(lookupAuctionBidByIdempotencyKey('bid_key_1'))
      .resolves.toEqual({ status: 'processing' });
  });

  it('never reports safe_to_retry — not for 404, not for a transient failure', async () => {
    // The type still allows the variant (shared LookupResult), so pin the
    // adapter's contract directly: no failure mode may emit it.
    fetchJson.mockRejectedValueOnce({ status: 404 });
    fetchJson.mockRejectedValueOnce({ status: 503 });
    fetchJson.mockRejectedValueOnce(new Error('Network request failed'));

    await expect(lookupAuctionBidByIdempotencyKey('k1')).resolves.toEqual({ status: 'processing' });
    await expect(lookupAuctionBidByIdempotencyKey('k2')).resolves.toEqual({ status: 'processing' });
    await expect(lookupAuctionBidByIdempotencyKey('k3')).resolves.toEqual({ status: 'processing' });
  });

  it('returns the stored bid only for a visible acknowledged row', async () => {
    const bid = { id: 91, auctionId: 'auc_1', amountGbp: 138.6, isProxy: false, maxBidGbp: null, retractedAt: null, retractedReason: null, createdAt: '2026-12-01T00:00:00.000Z' };
    fetchJson.mockResolvedValue({ ok: true, status: 'acknowledged', bid, auction: { endsAt: '2026-12-02T00:00:00.000Z', extensionCount: 0, extended: false } });

    const result = await lookupAuctionBidByIdempotencyKey('bid_key_1');
    expect(result.status).toBe('acknowledged');
    if (result.status === 'acknowledged') {
      expect(result.value.id).toBe(91);
      expect(result.value.auction?.extended).toBe(false);
    }
  });
});

describe('lookupAuctionBuyNowByIdempotencyKey', () => {
  beforeEach(() => {
    fetchJson.mockReset();
    fetchWithAuth.mockReset();
  });

  it('treats a lookup 404 as processing — the purchase transaction may still commit', async () => {
    fetchJson.mockRejectedValue({ status: 404 });

    await expect(lookupAuctionBuyNowByIdempotencyKey('buy_key_1'))
      .resolves.toEqual({ status: 'processing' });
    expect(fetchJson).toHaveBeenCalledWith(
      '/users/me/auction-purchases/lookup-by-key/buy_key_1',
    );
  });

  it('treats the server processing answer as processing, never an acknowledgement', async () => {
    fetchJson.mockResolvedValue({ ok: true, status: 'processing' });

    await expect(lookupAuctionBuyNowByIdempotencyKey('buy_key_1'))
      .resolves.toEqual({ status: 'processing' });
  });

  it('never reports safe_to_retry — not for 404, not for a transient failure', async () => {
    fetchJson.mockRejectedValueOnce({ status: 404 });
    fetchJson.mockRejectedValueOnce({ status: 502 });
    fetchJson.mockRejectedValueOnce(new Error('Network request failed'));

    await expect(lookupAuctionBuyNowByIdempotencyKey('k1')).resolves.toEqual({ status: 'processing' });
    await expect(lookupAuctionBuyNowByIdempotencyKey('k2')).resolves.toEqual({ status: 'processing' });
    await expect(lookupAuctionBuyNowByIdempotencyKey('k3')).resolves.toEqual({ status: 'processing' });
  });

  it('returns the recorded purchase only for a visible acknowledged row', async () => {
    const purchase = { auctionId: 'auc_1', orderId: 'ord_1', orderStatus: 'created', amountGbp: 148, committedAt: '2026-12-01T00:00:00.000Z' };
    fetchJson.mockResolvedValue({ ok: true, status: 'acknowledged', purchase, auction: { currentBidGbp: 148, bidCount: 1, endsAt: '2026-12-02T00:00:00.000Z', settledAt: null, winnerBidderId: null } });

    const result = await lookupAuctionBuyNowByIdempotencyKey('buy_key_1');
    expect(result.status).toBe('acknowledged');
    if (result.status === 'acknowledged') {
      expect(result.value.orderId).toBe('ord_1');
    }
  });
});

describe('lookupAuctionLaunchByIdempotencyKey', () => {
  beforeEach(() => {
    fetchJson.mockReset();
    fetchWithAuth.mockReset();
  });

  it('treats a lookup 404 as processing — the launch transaction may still commit', async () => {
    // The launch POST commits its keyed row (and the listing pause) behind
    // the listing FOR UPDATE lock a concurrent writer can hold past the
    // client's timeout — a still-committing launch is invisible and absence
    // proves nothing.
    fetchJson.mockRejectedValue({ status: 404 });

    await expect(lookupAuctionLaunchByIdempotencyKey('launch_key_1'))
      .resolves.toEqual({ status: 'processing' });
    expect(fetchJson).toHaveBeenCalledWith(
      '/users/me/auctions/lookup-by-key/launch_key_1',
    );
  });

  it('treats the server processing answer as processing, never an acknowledgement', async () => {
    // The repaired backend answers 200 { status: 'processing' } for an
    // invisible row. The old mapper acknowledged any non-404 body as a
    // safe-retry claim and acknowledged any 200 without checking for a lot.
    fetchJson.mockResolvedValue({ ok: true, status: 'processing' });

    await expect(lookupAuctionLaunchByIdempotencyKey('launch_key_1'))
      .resolves.toEqual({ status: 'processing' });
  });

  it('never reports safe_to_retry — not for 404, not for a transient failure', async () => {
    fetchJson.mockRejectedValueOnce({ status: 404 });
    fetchJson.mockRejectedValueOnce({ status: 503 });
    fetchJson.mockRejectedValueOnce(new Error('Network request failed'));

    await expect(lookupAuctionLaunchByIdempotencyKey('k1')).resolves.toEqual({ status: 'processing' });
    await expect(lookupAuctionLaunchByIdempotencyKey('k2')).resolves.toEqual({ status: 'processing' });
    await expect(lookupAuctionLaunchByIdempotencyKey('k3')).resolves.toEqual({ status: 'processing' });
  });

  it('returns the created lot only for a visible acknowledged row', async () => {
    const auction = { id: 'auc_1', listingId: 'lst_1', startsAt: '2026-12-01T18:00:00.000Z', endsAt: '2026-12-04T18:00:00.000Z', status: 'upcoming', createdAt: '2026-12-01T17:58:00.000Z' };
    fetchJson.mockResolvedValue({ ok: true, status: 'acknowledged', auction });

    const result = await lookupAuctionLaunchByIdempotencyKey('launch_key_1');
    expect(result.status).toBe('acknowledged');
    if (result.status === 'acknowledged') {
      expect(result.value.id).toBe('auc_1');
    }
  });
});

describe('lookupCoOwnOrderByIdempotencyKey', () => {
  beforeEach(() => {
    fetchJson.mockReset();
    fetchWithAuth.mockReset();
  });

  it('treats a lookup 404 as processing — the order transaction may still commit', async () => {
    // The old mapper read 404 as "no record, resubmit"; the order POST
    // inserts its command and its order in one transaction, so a
    // still-committing order is invisible and absence proves nothing.
    fetchWithAuth.mockResolvedValue({ status: 404, json: async () => ({}) });

    await expect(lookupCoOwnOrderByIdempotencyKey('asset_1', 'order_key_1'))
      .resolves.toEqual({ status: 'processing' });
  });

  it('treats a 5xx or a dropped connection as processing, never a refusal', async () => {
    fetchWithAuth.mockResolvedValueOnce({ status: 503, json: async () => ({}) });
    fetchWithAuth.mockResolvedValueOnce({ status: 200, json: async () => ({ ok: true, status: 'processing' }) });
    fetchWithAuth.mockRejectedValueOnce(new Error('Network request failed'));

    await expect(lookupCoOwnOrderByIdempotencyKey('asset_1', 'k1')).resolves.toEqual({ status: 'processing' });
    await expect(lookupCoOwnOrderByIdempotencyKey('asset_1', 'k2')).resolves.toEqual({ status: 'processing' });
    await expect(lookupCoOwnOrderByIdempotencyKey('asset_1', 'k3')).resolves.toEqual({ status: 'processing' });
  });

  it('treats the 202 accepted-command answer as processing', async () => {
    fetchWithAuth.mockResolvedValue({ status: 202, json: async () => ({ ok: true, status: 'processing' }) });

    await expect(lookupCoOwnOrderByIdempotencyKey('asset_1', 'order_key_1'))
      .resolves.toEqual({ status: 'processing' });
  });

  it('returns the stored order only for a visible acknowledged row', async () => {
    const order = { id: 42, status: 'open' };
    fetchWithAuth.mockResolvedValue({
      status: 200,
      json: async () => ({ ok: true, status: 'acknowledged', order }),
    });

    const result = await lookupCoOwnOrderByIdempotencyKey('asset_1', 'order_key_1');
    expect(result).toEqual({ status: 'acknowledged', order, asset: undefined });
  });
});