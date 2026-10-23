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
 *
 * and for the counterparty the composer is addressing (an offer is an agreement with a
 * named person, and this surface used to compose one without ever naming them):
 *
 *  - the listing mapper carries the seller the detail route joins, with a malformed
 *    standing normalised to null rather than to a number
 *  - sellerAwayFromError unwraps the 409 SELLER_AWAY contract a rejected offer or counter
 *    carries (the seller's published return instant and their own away message), which is
 *    what turns "Couldn't send your offer. Try again." into the reason the server gave
 *  - describeSellerStanding reads a seller's standing out of the record and says nothing
 *    when the record says nothing — one reading for the whole app, count and score alike,
 *    with the wording resolved from the catalogue the trading surfaces already render
 *  - the counterparty copy and the shared away-mode group the composer's notice comes from
 */

import { describe, it, expect, vi, beforeAll } from 'vitest';

import { setI18nLocale, t as i18nT } from '../i18n/i18n';
import { ApiRequestError } from '../lib/apiClient';
import {
  fetchOfferQuote,
  offerBelowFloorFromError,
  sellerAwayFromError,
} from '../services/listingOffersApi';
import { describeSellerStanding } from '../utils/sellerStanding';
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

// ── The counterparty the offer is addressed to ──────────────────────

const listingRow = (extra: Record<string, unknown> = {}) => ({
  id: 'lst_9',
  sellerId: 'seller_1',
  title: 'Vintage jacket',
  description: 'A genuinely vintage jacket in great condition',
  priceGbp: 100,
  condition: 'Used - Excellent',
  category: 'Fashion',
  createdAt: '2026-10-14T12:00:00.000Z',
  ...extra,
});

describe('the seller the listing detail hands the composer', () => {
  it('keeps the account the detail route joins beside the item', () => {
    const listing = mapBackendListingToListing(listingRow({
      seller: {
        id: 'seller_1',
        username: 'vintage_leeds',
        avatar: 'https://cdn/leeds.jpg',
        rating: 4.8,
        reviewCount: 12,
      },
    }));
    expect(listing.sellerId).toBe('seller_1');
    expect(listing.seller?.username).toBe('vintage_leeds');
    expect(listing.seller?.rating).toBe(4.8);
    expect(listing.seller?.reviewCount).toBe(12);
  });

  it('normalises a malformed standing to null, never to a number the client invented', () => {
    const listing = mapBackendListingToListing(listingRow({
      seller: {
        id: 'seller_1',
        username: '   ',
        rating: 'four point eight',
        reviewCount: undefined,
      },
    }));
    expect(listing.seller?.username).toBeNull();
    expect(listing.seller?.rating).toBeNull();
    expect(listing.seller?.reviewCount).toBeNull();
  });

  it('maps a row with no seller account to no counterparty at all', () => {
    const listing = mapBackendListingToListing(listingRow({ seller: null }));
    expect(listing.seller ?? null).toBeNull();
  });
});

describe('sellerAwayFromError', () => {
  it('unwraps the SELLER_AWAY payload a refused offer carries', () => {
    const error = new ApiRequestError('Request failed (409)', 409, {
      ok: false,
      error: 'This seller is away — their listings are paused until they return',
      code: 'SELLER_AWAY',
      sellerAwayUntil: '2026-11-02T00:00:00.000Z',
      awayMessage: 'On a road trip — back on 2 November',
    });
    expect(sellerAwayFromError(error)).toEqual({
      awayUntil: '2026-11-02T00:00:00.000Z',
      awayMessage: 'On a road trip — back on 2 November',
    });
  });

  it('reports no message when the seller published a blank one', () => {
    const error = new ApiRequestError('Request failed (409)', 409, {
      code: 'SELLER_AWAY',
      sellerAwayUntil: null,
      awayMessage: '   ',
    });
    expect(sellerAwayFromError(error)).toEqual({ awayUntil: null, awayMessage: null });
  });

  it('ignores other statuses, codes and failures', () => {
    expect(sellerAwayFromError(new Error('boom'))).toBeNull();
    expect(sellerAwayFromError(new ApiRequestError('x', 422, { code: 'SELLER_AWAY' }))).toBeNull();
    expect(sellerAwayFromError(new ApiRequestError('x', 409, { code: 'OFFER_BELOW_FLOOR' }))).toBeNull();
    expect(sellerAwayFromError(new ApiRequestError('x', 500, { code: 'SELLER_AWAY' }))).toBeNull();
  });
});

describe('describeSellerStanding', () => {
  it('reads the standing out of the catalogue the trading surfaces already render', () => {
    const reading = describeSellerStanding(translate, { rating: 4.6, reviewCount: 3400 });
    // Not a parallel wording: the phrase is the copy the checkout item card has always
    // resolved, so every surface that shows a seller's standing shows the same one.
    expect(reading?.phrase).toBe(
      translate('commerce:checkout.sellerRating', { rating: '4.6', count: 3400 }),
    );
    expect(reading?.phrase).toMatch(/^4\.6 · 3,?400 reviews$/);
    expect(reading?.spoken).toMatch(/^Rated 4\.6 out of 5 from 3,?400 reviews$/);
  });

  it('never invents the half a record does not carry', () => {
    expect(describeSellerStanding(translate, { rating: 4.8 })?.phrase).toBe('4.8 seller rating');
    expect(describeSellerStanding(translate, { rating: 4.8 })?.spoken)
      .toBe('Seller rating 4.8 out of 5, no published review count');
    expect(describeSellerStanding(translate, { reviewCount: 12 })?.phrase).toBe('12 reviews');
  });

  it('a star glyph follows a stated rating, never a count on its own', () => {
    expect(describeSellerStanding(translate, { rating: 4.8 })?.ratingText).toBe('4.8');
    expect(describeSellerStanding(translate, { reviewCount: 12 })?.ratingText).toBeNull();
  });

  it('says nothing when the record says nothing', () => {
    expect(describeSellerStanding(translate, null)).toBeNull();
    expect(describeSellerStanding(translate, {})).toBeNull();
    // order_reviews.rating is CHECK (rating >= 1 AND rating <= 5): a zero average is not a
    // low score, it is the absence of reviews. A "0.0" on a row would be a client-invented
    // number, which §11 treats as the same class of lie as a fabricated success state.
    expect(describeSellerStanding(translate, { rating: 0, reviewCount: 0 })).toBeNull();
    expect(describeSellerStanding(translate, { rating: 5.4 })).toBeNull();
    expect(describeSellerStanding(translate, { rating: Number.NaN, reviewCount: -3 })).toBeNull();
  });

  it('one review reads as one review', () => {
    const reading = describeSellerStanding(translate, { rating: 5, reviewCount: 1 });
    expect(reading?.phrase).toBe('5.0 · 1 review');
    expect(reading?.spoken).toBe('Rated 5.0 out of 5 from 1 review');
  });

  it('passes the count as a number so the plural form is the reader’s language’s', () => {
    const reading = describeSellerStanding(translate, { rating: 4.8, reviewCount: 1234 });
    // A pre-formatted "1.2K" cannot be plural-selected in a language with
    // one/two/few/many/other forms, and a wrong plural on a trust signal is a visible error.
    expect(reading?.phrase).not.toMatch(/1\.2K/);
    expect(reading?.phrase).toMatch(/1,?234 reviews$/);
    expect(reading?.spoken).toMatch(/1,?234 reviews$/);
  });
});

describe('counterparty copy', () => {
  it('names the counterparty in the row that reaches them and in the review step', () => {
    expect(translate('offers:make.counterparty.handle', { handle: 'vintage_leeds' }))
      .toBe('@vintage_leeds');
    expect(translate('offers:make.review.toSeller', { handle: 'vintage_leeds' }))
      .toContain('@vintage_leeds');
    expect(translate('offers:make.review.toSellerCounter', { handle: 'vintage_leeds' }))
      .toContain('@vintage_leeds');
    expect(translate('offers:make.a11y.messageSellerNamed', { handle: 'vintage_leeds' }))
      .toContain('vintage_leeds');
  });

  it('labels the paused reroute as the reroute it is', () => {
    const label = translate('offers:make.a11y.messageSellerPaused');
    expect(label).not.toBe('offers:make.a11y.messageSellerPaused');
    expect(label.toLowerCase()).toContain('paused');
  });
});
