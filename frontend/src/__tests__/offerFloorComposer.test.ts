/**
 * offerFloorComposer.test.ts
 *
 * Coverage for the seller-declared offer floor on the make-offer composer
 * (Depop-parity: below-floor offers reroute to messaging, never a doomed
 * submit):
 *
 *  - fetchOfferQuote hits GET /listings/:id/offer-quote and normalises the
 *    advisory payload (accepted / floorPriceGbp / messageSeller)
 *  - offerBelowFloorFromError unwraps the 422 OFFER_BELOW_FLOOR contract a
 *    POST offer rejection carries (floorPriceGbp + messageSeller signal)
 *  - the listing mapper carries minOfferPct / offerFloorGbp from the
 *    detail payload so the composer has a pre-quote floor
 *  - the offers i18n namespace carries the floor copy the composer renders
 */

import { describe, it, expect, vi, beforeAll } from 'vitest';

import { setI18nLocale, t as i18nT } from '../i18n/i18n';
import { ApiRequestError } from '../lib/apiClient';
import {
  fetchOfferQuote,
  offerBelowFloorFromError,
} from '../services/listingOffersApi';
import { mapBackendListingToListing } from '../services/listingMapper';

vi.mock('../lib/apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/apiClient')>();
  return { ...actual, fetchJson: vi.fn() };
});

const { fetchJson } = await import('../lib/apiClient');
const mockFetchJson = vi.mocked(fetchJson);

const translate = i18nT as unknown as (
  key: string,
  params?: Record<string, unknown>,
) => string;

beforeAll(async () => {
  await setI18nLocale('en');
});

// ── fetchOfferQuote ─────────────────────────────────────────────────

describe('fetchOfferQuote', () => {
  it('queries the offer-quote endpoint with the entered amount', async () => {
    mockFetchJson.mockResolvedValueOnce({
      ok: true,
      accepted: false,
      reason: 'below_floor',
      floorPriceGbp: 80,
      messageSeller: true,
    });

    const quote = await fetchOfferQuote('lst_1', 70);

    expect(mockFetchJson).toHaveBeenCalledWith(
      '/listings/lst_1/offer-quote?amount=70',
    );
    expect(quote).toEqual({
      accepted: false,
      reason: 'below_floor',
      floorPriceGbp: 80,
      messageSeller: true,
    });
  });

  it('normalises an accepted quote and tolerates absent optionals', async () => {
    mockFetchJson.mockResolvedValueOnce({ ok: true, accepted: true });
    const quote = await fetchOfferQuote('lst_2', 95);
    expect(quote.accepted).toBe(true);
    expect(quote.floorPriceGbp).toBeUndefined();
    expect(quote.messageSeller).toBe(false);
  });

  it('encodes the listing id in the path', async () => {
    mockFetchJson.mockResolvedValueOnce({ ok: true, accepted: true });
    await fetchOfferQuote('lst/weird', 10);
    expect(mockFetchJson).toHaveBeenCalledWith(
      '/listings/lst%2Fweird/offer-quote?amount=10',
    );
  });
});

// ── offerBelowFloorFromError ────────────────────────────────────────

describe('offerBelowFloorFromError', () => {
  it('unwraps the OFFER_BELOW_FLOOR payload from a 422', () => {
    const error = new ApiRequestError('Request failed (422)', 422, {
      ok: false,
      error: 'This seller is not accepting offers below 80.00 GBP',
      code: 'OFFER_BELOW_FLOOR',
      floorPriceGbp: 80,
      messageSeller: true,
    });
    expect(offerBelowFloorFromError(error)).toEqual({ floorPriceGbp: 80 });
  });

  it('reports a null floor when the server omitted the value', () => {
    const error = new ApiRequestError('Request failed (422)', 422, {
      code: 'OFFER_BELOW_FLOOR',
      messageSeller: true,
    });
    expect(offerBelowFloorFromError(error)).toEqual({ floorPriceGbp: null });
  });

  it('ignores other errors, codes and statuses', () => {
    expect(offerBelowFloorFromError(new Error('boom'))).toBeNull();
    expect(
      offerBelowFloorFromError(
        new ApiRequestError('x', 409, { code: 'OFFER_CONFLICT' }),
      ),
    ).toBeNull();
    expect(
      offerBelowFloorFromError(
        new ApiRequestError('x', 422, { code: 'OFFER_CONVERSATION_INVALID' }),
      ),
    ).toBeNull();
    expect(
      offerBelowFloorFromError(
        new ApiRequestError('x', 500, { code: 'OFFER_BELOW_FLOOR' }),
      ),
    ).toBeNull();
  });
});

// ── Listing mapping ─────────────────────────────────────────────────

describe('listing offer-floor fields', () => {
  it('carries minOfferPct and offerFloorGbp through the mapper', () => {
    const listing = mapBackendListingToListing({
      id: 'lst_1',
      sellerId: 'seller_1',
      title: 'Vintage jacket',
      description: 'A genuinely vintage jacket in great condition',
      priceGbp: 100,
      condition: 'Used - Excellent',
      category: 'Fashion',
      createdAt: '2026-10-14T12:00:00.000Z',
      minOfferPct: 80,
      offerFloorGbp: 80,
    });
    expect(listing.minOfferPct).toBe(80);
    expect(listing.offerFloorGbp).toBe(80);
  });

  it('maps absent or malformed floor fields to null', () => {
    const listing = mapBackendListingToListing({
      id: 'lst_2',
      sellerId: 'seller_1',
      title: 'Vintage jacket',
      description: 'A genuinely vintage jacket in great condition',
      priceGbp: 50,
      condition: 'Used - Excellent',
      category: 'Fashion',
      createdAt: '2026-10-14T12:00:00.000Z',
      minOfferPct: 'eighty' as unknown as number,
      offerFloorGbp: Number.NaN,
    });
    expect(listing.minOfferPct).toBeNull();
    expect(listing.offerFloorGbp).toBeNull();
  });
});

// ── Composer i18n copy ──────────────────────────────────────────────

describe('offer floor copy', () => {
  it('resolves the floor notice with the interpolated amount', () => {
    const notice = translate('offers:make.floor.belowMinimum', { amount: '£80' });
    expect(notice).toContain('£80');
    expect(notice).not.toBe('offers:make.floor.belowMinimum');
  });

  it('resolves the message-seller a11y label and fallback error copy', () => {
    expect(translate('offers:make.floor.a11yMessageSeller').length).toBeGreaterThan(0);
    expect(translate('offers:make.error.belowFloor')).toContain('seller');
    // The reroute CTA reuses the existing action copy.
    expect(translate('offers:make.action.messageSeller')).toBe('Message seller');
  });
});
