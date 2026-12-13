import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * F3 — preview/auction/success flow truth.
 *
 * Covers the four defects fixed in this changeset:
 *   1. Mode-aware preview — ListingPreviewScreen renders the auction
 *      economics the draft carries instead of a '—' price slot, plus
 *      subcategory/sustainability/offers rows; the duplicated shipping
 *      spec row is gone (shipping table owns those facts).
 *   2. Auction economics carry — CreateAuctionScreen seeds its fields
 *      from route.params.auctionPrefill via buildAuctionPrefillSeed
 *      (defensive read; absent/invalid keeps defaults).
 *   3. Picker status filter — {sold, draft, paused, risk_pending,
 *      completed, ended} never appear as options; no silent
 *      sellerListings[0] default.
 *   4. Success routing — "Create another" replaces to Sell instead of
 *      stacking a second editor; the category label renders only when
 *      the value looks like display copy, not a kebab-case id.
 */
import {
  buildAuctionPrefillSeed,
  isAuctionPickerEligibleStatus,
} from '../components/auction/create/auctionDraft';

const readSrc = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

// ── 2. Auction economics carry ──────────────────────────────────────

describe('buildAuctionPrefillSeed — defensive auctionPrefill read', () => {
  it('returns an empty seed for absent params', () => {
    expect(buildAuctionPrefillSeed(undefined)).toEqual({});
    expect(buildAuctionPrefillSeed(null)).toEqual({});
    expect(buildAuctionPrefillSeed({})).toEqual({});
  });

  it('seeds entered bid/reserve/duration verbatim', () => {
    expect(
      buildAuctionPrefillSeed({
        startingBid: '12.50',
        reservePrice: '30',
        auctionDurationHours: 48,
      }),
    ).toEqual({
      startingBidInput: '12.50',
      reservePriceInput: '30',
      durationHours: 48,
    });
  });

  it('rejects money strings that do not parse as a plain positive decimal', () => {
    for (const bad of ['', '   ', 'abc', '12x', '£10', '1.2.3', '0x10', 'NaN']) {
      const seed = buildAuctionPrefillSeed({ startingBid: bad });
      expect(seed.startingBidInput).toBeUndefined();
    }
  });

  it('accepts a comma decimal separator (same grammar as the inputs)', () => {
    expect(buildAuctionPrefillSeed({ startingBid: '5,5' }).startingBidInput).toBe('5,5');
  });

  it('rejects non-positive or non-finite durations', () => {
    for (const bad of [0, -3, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(buildAuctionPrefillSeed({ auctionDurationHours: bad }).durationHours).toBeUndefined();
    }
  });

  it('keeps a duration not representable by the duration chips', () => {
    // Sell offers 24/48/72/168h; the wizard chips are 3/6/12/24/72h.
    // 48h seeds the field anyway — honest carry, chips just show none selected.
    expect(buildAuctionPrefillSeed({ auctionDurationHours: 48 }).durationHours).toBe(48);
  });

  it('seeds each field independently', () => {
    expect(buildAuctionPrefillSeed({ startingBid: '10' })).toEqual({ startingBidInput: '10' });
    expect(buildAuctionPrefillSeed({ reservePrice: '20' })).toEqual({ reservePriceInput: '20' });
    expect(buildAuctionPrefillSeed({ startingBid: 'bad', auctionDurationHours: 72 })).toEqual({
      durationHours: 72,
    });
  });
});

// ── 3. Picker status filter ─────────────────────────────────────────
// The eligibility rule itself lives in packages/domain/listingStatus.js and is asserted there
// against the lot engine's own guard. What this test owns is the consequence for the Sell flow:
// which rows a seller is offered.
//
// Retargeted from a copy of the old hand-written exclusion list. That list treated 'deleted',
// 'removed' and 'reserved' as eligible, so a row Inventory files under Sold, or shows as deleted,
// could be picked for an auction the engine would refuse with LISTING_NOT_ELIGIBLE. Those are not
// sellable states: 'reserved' and 'removed' are spellings the boundary resolves to 'sold' and
// 'deleted'. An absent status is still not a refusal — the row is shown and the API answers at
// submit.

describe('auction picker eligibility', () => {
  it('offers the state that can actually carry a lot', () => {
    expect(isAuctionPickerEligibleStatus('active')).toBe(true);
  });

  it('excludes the states the lifecycle refuses', () => {
    for (const s of ['sold', 'draft', 'paused', 'risk_pending', 'scheduled', 'deleted', 'completed', 'ended']) {
      expect(isAuctionPickerEligibleStatus(s)).toBe(false);
    }
  });

  it('resolves legacy spellings before deciding', () => {
    expect(isAuctionPickerEligibleStatus('reserved')).toBe(false);
    expect(isAuctionPickerEligibleStatus('removed')).toBe(false);
  });

  it('keeps unsent and unclassified rows eligible', () => {
    expect(isAuctionPickerEligibleStatus(undefined)).toBe(true);
    expect(isAuctionPickerEligibleStatus(null)).toBe(true);
    expect(isAuctionPickerEligibleStatus('')).toBe(true);
    expect(isAuctionPickerEligibleStatus('unknown')).toBe(true);
  });
});

// ── 4. Success routing — pure contract ──────────────────────────────

describe('ListingSuccessScreen category label', () => {
  it('renders display names, omits kebab-case taxonomy ids', async () => {
    const { looksLikeCategoryLabel } = await import('../screens/ListingSuccessScreen');
    // Display copy — Title Case, spaces, ampersands — is renderable.
    expect(looksLikeCategoryLabel('Clothing')).toBe(true);
    expect(looksLikeCategoryLabel('Bags & Accessories')).toBe(true);
    expect(looksLikeCategoryLabel('Jewellery & Watches')).toBe(true);
    // Taxonomy ids — kebab-case slugs — are ids, not labels.
    expect(looksLikeCategoryLabel('women')).toBe(false);
    expect(looksLikeCategoryLabel('women-clothing')).toBe(false);
    expect(looksLikeCategoryLabel('designer-bags')).toBe(false);
    expect(looksLikeCategoryLabel('men-shoes')).toBe(false);
    // Absent/blank is nothing to render.
    expect(looksLikeCategoryLabel(undefined)).toBe(false);
    expect(looksLikeCategoryLabel(null)).toBe(false);
    expect(looksLikeCategoryLabel('')).toBe(false);
    expect(looksLikeCategoryLabel('   ')).toBe(false);
  });
});

// ── 1. Mode-aware preview — field matrix ────────────────────────────

describe('ListingPreviewScreen field matrix', () => {
  const fiat = (amount: number) => `£${amount.toFixed(2)}`;
  const tr = (key: string, params?: Record<string, unknown>) =>
    key + (params ? `(${JSON.stringify(params)})` : '');

  it('sell_now: carries subcategory, offers and sustainability when present; no shipping spec row', async () => {
    const { buildPreviewSpecRows } = await import('../screens/ListingPreviewScreen');
    const rows = buildPreviewSpecRows(
      {
        photos: [],
        size: 'M',
        condition: 'Good',
        category: 'Women',
        subcategory: 'Coats',
        brand: 'Acne',
        acceptsOffers: true,
        minOfferPct: 80,
        sustainabilityTags: ['recycled', 'organic'],
        shippingMethod: 'standard',
        shippingPayer: 'seller',
        listingMode: 'sell_now',
      },
      tr,
    );
    const keys = rows.map((r) => r.key);
    expect(keys).toContain('subcategory');
    expect(keys).toContain('offers');
    expect(keys).toContain('sustainability');
    // The duplicated shipping row-vs-table is gone — the shipping table
    // owns shipping facts; no 'shipping' key may appear in specs.
    expect(keys).not.toContain('shipping');
    expect(rows.find((r) => r.key === 'subcategory')!.value).toBe('Coats');
    expect(rows.find((r) => r.key === 'sustainability')!.value).toBe('recycled, organic');
  });

  it('offers row encodes acceptsOffers/minOfferPct honestly', async () => {
    const { buildPreviewSpecRows } = await import('../screens/ListingPreviewScreen');
    const rowFor = (acceptsOffers?: boolean, minOfferPct?: number) =>
      buildPreviewSpecRows({ photos: [], acceptsOffers, minOfferPct }, tr).find(
        (r) => r.key === 'offers',
      );
    expect(rowFor(true, 80)!.value).toBe('preview.offers.abovePct({"pct":80})');
    expect(rowFor(true)!.value).toBe('preview.offers.accepted');
    expect(rowFor(false)!.value).toBe('preview.offers.notAccepted');
    expect(rowFor(undefined)).toBeUndefined();
  });

  it('auction: renders bid/reserve/duration rows and the hero slot carries the starting bid', async () => {
    const { buildPreviewAuctionRows, previewHeroPriceText } = await import(
      '../screens/ListingPreviewScreen'
    );
    const preview = {
      photos: [],
      listingMode: 'auction' as const,
      startingBid: 14,
      reservePrice: 40,
      auctionDurationHours: 48,
    };
    const rows = buildPreviewAuctionRows(preview, fiat, tr);
    expect(rows.map((r) => r.key)).toEqual(['startingBid', 'reservePrice', 'duration']);
    expect(rows[0].value).toBe('£14.00');
    expect(rows[1].value).toBe('£40.00');
    expect(rows[2].value).toBe('preview.auction.hours({"hours":48})');
    // The hero slot shows the entered bid — not '—'.
    expect(previewHeroPriceText(preview, fiat)).toBe('£14.00');
    // sell_now keeps price in the slot.
    expect(previewHeroPriceText({ photos: [], listingMode: 'sell_now', price: 25 }, fiat)).toBe(
      '£25.00',
    );
    // An auction draft with no bid yet → null (the '—' placeholder shows, honestly).
    expect(previewHeroPriceText({ photos: [], listingMode: 'auction' }, fiat)).toBeNull();
  });

  it('auction rows omit absent facts', async () => {
    const { buildPreviewAuctionRows } = await import('../screens/ListingPreviewScreen');
    const rows = buildPreviewAuctionRows(
      { photos: [], listingMode: 'auction', startingBid: 10 },
      fiat,
      tr,
    );
    expect(rows.map((r) => r.key)).toEqual(['startingBid']);
    expect(
      buildPreviewAuctionRows({ photos: [], listingMode: 'auction' }, fiat, tr),
    ).toEqual([]);
  });
});

// ── Source-contract checks — wiring that pure tests cannot see ──────

describe('F3 wiring contracts', () => {
  it('ListingSuccess "Create another" replaces to Sell (no stacked editor)', () => {
    const src = readSrc('../screens/ListingSuccessScreen.tsx');
    expect(src).toContain("navigation.replace('Sell')");
    expect(src).not.toContain("navigation.navigate('Sell')");
  });

  it('CreateAuctionScreen reads auctionPrefill defensively and filters eligibility', () => {
    const src = readSrc('../screens/CreateAuctionScreen.tsx');
    expect(src).toContain('auctionPrefill');
    expect(src).toContain('buildAuctionPrefillSeed');
    // Eligibility lives in selectPickerListings (owner-scoped picker contract);
    // pin the call, not a name that could survive only in a comment.
    expect(src).toContain('selectPickerListings');
    // No silent sellerListings[0] selection anywhere on the screen.
    expect(src).not.toContain('sellerListings[0].id');
    expect(src).not.toContain('sellerListings[0]?.id');
  });

  it('AuctionListingPickerSheet applies the eligibility rule at its boundary', () => {
    const src = readSrc('../components/auction/create/AuctionListingPickerSheet.tsx');
    expect(src).toContain('isAuctionPickerEligibleStatus');
  });

  it('route params carry the auctionPrefill contract and new preview fields', () => {
    const src = readSrc('../navigation/types.ts');
    expect(src).toContain('auctionPrefill');
    expect(src).toContain('startingBid?: string');
    expect(src).toContain('auctionDurationHours?: number');
    expect(src).toContain('subcategory?: string');
    expect(src).toContain('sustainabilityTags?: string[]');
    expect(src).toContain('acceptsOffers?: boolean');
    expect(src).toContain('minOfferPct?: number');
  });

  it('new preview i18n keys exist in the flat catalogue', () => {
    const src = readSrc('../i18n/index.ts');
    for (const key of [
      'preview.spec.subcategory',
      'preview.spec.sustainability',
      'preview.spec.offers',
      'preview.offers.accepted',
      'preview.offers.notAccepted',
      'preview.offers.abovePct',
      'preview.section.auction',
      'preview.auction.startingBid',
      'preview.auction.reserve',
      'preview.auction.duration',
      'preview.auction.hours',
    ]) {
      expect(src).toContain(`'${key}':`);
    }
  });
});
