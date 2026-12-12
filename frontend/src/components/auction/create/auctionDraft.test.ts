import { describe, it, expect } from 'vitest';
import {
  parseMoneyInput,
  isBlankMoneyInput,
  validateAuctionDraft,
  buildAuctionPayloadAmounts,
  resolveAuctionBidStepPreview,
  auctionDraftFingerprint,
  type AuctionDraftFields } from './auctionDraft';

const baseFields: AuctionDraftFields = {
  startingBidInput: '100',
  reservePriceInput: '',
  buyNowEnabled: false,
  buyNowInput: '',
  minIncrementInput: '' };

const opts = { maxIncrementDisplay: 1000, toGbp: (n: number) => n * 0.8 };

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

  it('chooses the default bid step from the price the lot carries, in GBP', () => {
    const amounts = buildAuctionPayloadAmounts(baseFields, opts);
    // A display bid of 100 converts to a GBP opening of 80, and the tier is chosen at 80 — the figure
    // the lot is actually stored and bid at. Picking the band from 100 instead, as this module used to,
    // sent a £4 step for an auction whose route enforces £5.
    expect(amounts).toEqual({
      startingBidGbp: 80,
      minIncrementGbp: 5,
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

describe('resolveAuctionBidStepPreview', () => {
  it('is silent when there is no opening price to resolve a step for', () => {
    expect(resolveAuctionBidStepPreview({ ...baseFields, startingBidInput: '' }, opts)).toBeNull();
    expect(resolveAuctionBidStepPreview({ ...baseFields, startingBidInput: 'abc' }, opts)).toBeNull();
    expect(resolveAuctionBidStepPreview({ ...baseFields, startingBidInput: '0' }, opts)).toBeNull();
  });

  it('shows exactly the step the launched lot carries when the seller left the field alone', () => {
    const preview = resolveAuctionBidStepPreview(baseFields, opts)!;
    const amounts = buildAuctionPayloadAmounts(baseFields, opts)!;
    expect(preview.sellerStepGbp).toBeNull();
    expect(preview.stepRaisedAboveSeller).toBe(false);
    expect(preview.enforcedStepGbp).toBe(amounts.minIncrementGbp);
  });

  it('raises a seller step that is too small for the price, and says so, without overwriting their figure', () => {
    const fields = { ...baseFields, minIncrementInput: '1' };
    const preview = resolveAuctionBidStepPreview(fields, opts)!;
    const amounts = buildAuctionPayloadAmounts(fields, opts)!;

    // Display 100 → £80 opening → the tier is £5. The seller asked for display 1 (£0.80), so the
    // surface must show £5 — and the payload still records the seller's own floor, which the bid route
    // treats as a floor rather than replacing their choice with one they never picked.
    expect(preview.sellerStepGbp).toBe(0.8);
    expect(preview.enforcedStepGbp).toBe(5);
    expect(preview.stepRaisedAboveSeller).toBe(true);
    expect(amounts.minIncrementGbp).toBe(0.8);
  });

  it('leaves a seller step above the tier alone — their choice is honoured', () => {
    const fields = { ...baseFields, minIncrementInput: '40' };
    const preview = resolveAuctionBidStepPreview(fields, opts)!;
    expect(preview.sellerStepGbp).toBe(32);
    expect(preview.enforcedStepGbp).toBe(32);
    expect(preview.stepRaisedAboveSeller).toBe(false);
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
