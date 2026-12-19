/**
 * The listing-offers by-key mapper — absence is never proof.
 *
 * Every offer creation (buyer offer, seller private offer, counter) writes
 * its idempotency key ON the offer row, inside a transaction that takes the
 * listing (or parent-offer) FOR UPDATE lock first. A concurrent offer,
 * checkout or auction launch can hold that lock past the client's timeout,
 * so a lookup that races the POST sees no row while the POST may still
 * commit — a 404 mid-stall must never become a 'safe_to_retry' claim (the
 * repaired grammar the bid / Buy Now / launch / co-own-order lookups carry,
 * marketApi.lookupAbsence.test.ts). These tests fail against the old
 * mapper, which answered 'safe_to_retry' on 404 and acknowledged any 200
 * body without checking for a visible offer.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchJson } = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('../lib/apiClient', () => ({
  fetchJson,
  ApiRequestError: class ApiRequestError extends Error {},
  isRecord: (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value),
}));

import { lookupOfferByIdempotencyKey } from './listingOffersApi';

const WIRE_OFFER = {
  id: 'offer_1',
  listingId: 'lst_1',
  buyerId: 'buyer_1',
  sellerId: 'seller_1',
  offerPriceGbp: 72.5,
  originalPriceGbp: 90,
  counterRound: 0,
  status: 'pending',
  expiresAt: '2026-12-21T18:00:00.000Z',
  acceptedAt: null,
  declinedAt: null,
  expiredAt: null,
  cancelledAt: null,
  conversationId: null,
  parentOfferId: null,
  metadata: {},
  offeredByUserId: 'buyer_1',
  orderId: null,
  createdAt: '2026-12-19T18:00:00.000Z',
  updatedAt: '2026-12-19T18:00:00.000Z',
};

describe('lookupOfferByIdempotencyKey', () => {
  // Block body on purpose — an arrow that RETURNS the mock makes this
  // vitest harness fail every test in the file (measured 2026-12-18).
  beforeEach(() => {
    fetchJson.mockReset();
  });

  it('treats a lookup 404 as processing — the create transaction may still commit', async () => {
    // The keyed row commits with the offer, behind the listing FOR UPDATE
    // lock a concurrent writer can hold past the client's timeout, so a
    // 404 mid-stall proves nothing.
    fetchJson.mockRejectedValue({ status: 404 });

    await expect(lookupOfferByIdempotencyKey('offer_key_1'))
      .resolves.toEqual({ status: 'processing' });
    expect(fetchJson).toHaveBeenCalledWith(
      '/users/me/offers/lookup-by-key/offer_key_1',
      undefined,
      expect.objectContaining({ skipDedup: true }),
    );
  });

  it('treats the server processing answer as processing, never an acknowledgement', async () => {
    // The repaired backend answers 200 { status: 'processing' } for an
    // invisible row. The old mapper acknowledged ANY 200 body without a
    // visible offer — normalizeOffer would have thrown on undefined and
    // the failure would have masqueraded as a transient answer.
    fetchJson.mockResolvedValue({ ok: true, status: 'processing' });

    await expect(lookupOfferByIdempotencyKey('offer_key_1'))
      .resolves.toEqual({ status: 'processing' });
  });

  it('never reports safe_to_retry — not for 404, not for a transient failure', async () => {
    // The type still allows the variant (shared LookupResult), so pin the
    // adapter's contract directly: no failure mode may emit it.
    fetchJson.mockRejectedValueOnce({ status: 404 });
    fetchJson.mockRejectedValueOnce({ status: 503 });
    fetchJson.mockRejectedValueOnce(new Error('Network request failed'));

    await expect(lookupOfferByIdempotencyKey('k1')).resolves.toEqual({ status: 'processing' });
    await expect(lookupOfferByIdempotencyKey('k2')).resolves.toEqual({ status: 'processing' });
    await expect(lookupOfferByIdempotencyKey('k3')).resolves.toEqual({ status: 'processing' });
  });

  it('returns the stored offer only for a visible acknowledged row', async () => {
    fetchJson.mockResolvedValue({ ok: true, status: 'acknowledged', offer: WIRE_OFFER });

    const result = await lookupOfferByIdempotencyKey('offer_key_1');
    expect(result.status).toBe('acknowledged');
    if (result.status === 'acknowledged') {
      expect(result.value.id).toBe('offer_1');
      expect(result.value.offeredByUserId).toBe('buyer_1');
    }
  });
});