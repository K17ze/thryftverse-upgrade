import { describe, it, expect } from 'vitest';
import {
  parseMoneyInput,
  isBlankMoneyInput,
  validateAuctionDraft,
  buildAuctionPayloadAmounts,
  auctionDraftFingerprint,
  type AuctionDraftFields } from './auctionDraft';

const baseFields: AuctionDraftFields = {
  startingBidInput: '100',
  reservePriceInput: '',
  buyNowEnabled: false,
  buyNowInput: '',
  minIncrementInput: '' };

const opts = { maxIncrementDisplay: 1000, suggestedIncrementDisplay: 5, toGbp: (n: number) => n * 0.8 };

describe('parseMoneyInput', () => {
  it.each([
    ['100', 100],
    [' 42.5 ', 42.5],
    ['12,50', 12.5],
    ['0.99', 0.99]])('parses %s -> %s', (input, expected) => {
    expect(parseMoneyInput(input)).toBe(expected);
  });

  it.each(['', '   ', 'abc', '12.3.4', '-5', '1,2,3', '£10', '10,00x'])('rejects %s', (input) => {
    expect(parseMoneyInput(input)).toBeNull();
  });

  it('isBlankMoneyInput only for whitespace-only', () => {
    expect(isBlankMoneyInput('  ')).toBe(true);
    expect(isBlankMoneyInput('0')).toBe(false);
  });
});

describe('validateAuctionDraft', () => {
  it('accepts a minimal valid draft', () => {
    const check = validateAuctionDraft(baseFields, opts);
    expect(check.canLaunch).toBe(true);
    expect(check.firstError).toBeNull();
    expect(check.errors).toEqual({});
  });

  it.each([
    ['', 'invalidStartingBid'],
    ['0', 'invalidStartingBid'],
    ['abc', 'invalidStartingBid'],
    ['-10', 'invalidStartingBid']])('rejects starting bid %s', (input, key) => {
    const check = validateAuctionDraft({ ...baseFields, startingBidInput: input }, opts);
    expect(check.errors.startingBid).toBe(key);
    expect(check.canLaunch).toBe(false);
  });

  it('flags a non-numeric reserve as invalid', () => {
    const check = validateAuctionDraft({ ...baseFields, reservePriceInput: 'abc' }, opts);
    expect(check.errors.reserve).toBe('invalidReserve');
  });

  it('flags a reserve below the starting bid', () => {
    const check = validateAuctionDraft({ ...baseFields, reservePriceInput: '50' }, opts);
    expect(check.errors.reserve).toBe('reserveBelowBid');
  });

  it('accepts a reserve equal to the starting bid', () => {
    const check = validateAuctionDraft({ ...baseFields, reservePriceInput: '100' }, opts);
    expect(check.errors.reserve).toBeUndefined();
  });

  it('flags Buy Now at or below the starting bid', () => {
    const check = validateAuctionDraft(
      { ...baseFields, buyNowEnabled: true, buyNowInput: '100' },
      opts);
    expect(check.errors.buyNow).toBe('buyNowBelowBid');
  });

  it('flags a missing Buy Now value when enabled', () => {
    const check = validateAuctionDraft(
      { ...baseFields, buyNowEnabled: true, buyNowInput: '' },
      opts);
    expect(check.errors.buyNow).toBe('invalidBuyNow');
  });

  it('ignores Buy Now entirely when disabled', () => {
    const check = validateAuctionDraft(
      { ...baseFields, buyNowEnabled: false, buyNowInput: '1' },
      opts);
    expect(check.canLaunch).toBe(true);
  });

  it('flags a reserve above the Buy Now ceiling', () => {
    const check = validateAuctionDraft(
      { ...baseFields, reservePriceInput: '150', buyNowEnabled: true, buyNowInput: '140' },
      opts);
    expect(check.errors.reserve).toBe('reserveAboveBuyNow');
  });

  it.each([
    ['abc', 'invalidIncrement'],
    ['0', 'invalidIncrement'],
    ['-2', 'invalidIncrement'],
    ['2000', 'incrementTooLarge']])('flags bid step %s as %s', (input, key) => {
    const check = validateAuctionDraft({ ...baseFields, minIncrementInput: input }, opts);
    expect(check.errors.increment).toBe(key);
  });

  it('accepts a valid custom bid step', () => {
    const check = validateAuctionDraft({ ...baseFields, minIncrementInput: '7.5' }, opts);
    expect(check.canLaunch).toBe(true);
  });

  it('reports the first error in field order', () => {
    const check = validateAuctionDraft(
      { ...baseFields, startingBidInput: 'bad', increment: '', minIncrementInput: 'bad' } as AuctionDraftFields,
      opts);
    expect(check.firstError).toEqual({ field: 'startingBid', key: 'invalidStartingBid' });
  });
});

describe('buildAuctionPayloadAmounts', () => {
  it('returns null for an invalid draft — nothing unvalidated is emitted', () => {
    expect(buildAuctionPayloadAmounts({ ...baseFields, startingBidInput: '0' }, opts)).toBeNull();
  });

  it('converts display amounts to GBP and supplies the suggested step when blank', () => {
    const amounts = buildAuctionPayloadAmounts(baseFields, opts);
    expect(amounts).toEqual({
      startingBidGbp: 80,
      minIncrementGbp: 4,
      reservePriceGbp: undefined,
      buyNowPriceGbp: undefined });
  });

  it('carries optional amounts when present', () => {
    const amounts = buildAuctionPayloadAmounts(
      { ...baseFields, reservePriceInput: '120', buyNowEnabled: true, buyNowInput: '150', minIncrementInput: '10' },
      opts);
    expect(amounts?.reservePriceGbp).toBe(96);
    expect(amounts?.buyNowPriceGbp).toBe(120);
    expect(amounts?.minIncrementGbp).toBe(8);
  });

  it('rounds GBP amounts to pence', () => {
    const amounts = buildAuctionPayloadAmounts(
      { ...baseFields, minIncrementInput: '3.333' },
      { ...opts, toGbp: (n) => n });
    expect(amounts?.minIncrementGbp).toBe(3.33);
  });
});

describe('auctionDraftFingerprint', () => {
  const extra = { listingId: 'l1', startInMinutes: 0, durationHours: 6 };

  it('is stable for identical inputs', () => {
    expect(auctionDraftFingerprint(baseFields, extra))
      .toBe(auctionDraftFingerprint({ ...baseFields }, extra));
  });

  it.each([
    ['startingBidInput', '101'],
    ['reservePriceInput', '120'],
    ['buyNowInput', '150'],
    ['minIncrementInput', '7']])('changes when %s changes', (field, value) => {
    const a = auctionDraftFingerprint(baseFields, extra);
    const b = auctionDraftFingerprint({ ...baseFields, [field]: value }, extra);
    expect(a).not.toBe(b);
  });

  it('changes when the listing or schedule changes', () => {
    const a = auctionDraftFingerprint(baseFields, extra);
    expect(a).not.toBe(auctionDraftFingerprint(baseFields, { ...extra, listingId: 'l2' }));
    expect(a).not.toBe(auctionDraftFingerprint(baseFields, { ...extra, durationHours: 12 }));
  });
});
