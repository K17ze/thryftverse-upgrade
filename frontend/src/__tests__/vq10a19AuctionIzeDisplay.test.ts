import { describe, it, expect } from 'vitest';
import { formatAuctionIze, toIze, DEFAULT_FX_RATES } from '../utils/currency';

describe('VQ-10A19: Auction 1ZE display helper', () => {
  describe('formatAuctionIze', () => {
    it('produces two display decimals', () => {
      const izeAmount = toIze(100, 'GBP', DEFAULT_FX_RATES);
      const result = formatAuctionIze(izeAmount);
      // Should have exactly 2 decimal places before the suffix
      const numericPart = result.split(' ')[0];
      expect(numericPart.split('.')[1]).toHaveLength(2);
    });

    it('uses uppercase 1ZE suffix', () => {
      const result = formatAuctionIze(24.6);
      expect(result).toContain('1ZE');
      expect(result).not.toContain('1ze');
    });

    it('does not produce a duplicate suffix', () => {
      const result = formatAuctionIze(24.6);
      // Count occurrences of "1ZE" — should be exactly 1
      const matches = result.match(/1ZE/g);
      expect(matches).toHaveLength(1);
    });

    it('does not produce a duplicate lowercase suffix', () => {
      const result = formatAuctionIze(24.6);
      // Should not contain lowercase 1ze at all
      expect(result).not.toContain('1ze');
    });

    it('formats zero value correctly', () => {
      const result = formatAuctionIze(0);
      expect(result).toBe('0.00 1ZE');
    });

    it('formats large values the way the reader groups them', () => {
      // The contract changed on purpose. formatAuctionIze used to be `toFixed`, which produced an
      // ungrouped number for every reader in every language. Its three consumers - SellerAuctionSummary,
      // SellerAuctionRow and BuyNowSheet - all render this as text and nothing parses it, so the old
      // "no separators" shape was an accident of the implementation rather than a requirement.
      expect(formatAuctionIze(1234567.89, 'en-GB')).toBe('1,234,567.89 1ZE');
      expect(formatAuctionIze(1234567.89, 'de')).toBe('1.234.567,89 1ZE');
    });

    it('rounds to two decimals from full precision', () => {
      const result = formatAuctionIze(24.6011);
      expect(result).toBe('24.60 1ZE');
    });

    it('preserves full calculation precision in the input (no premature rounding)', () => {
      const izeAmount = toIze(99.99, 'GBP', DEFAULT_FX_RATES);
      // The helper should receive the full-precision value
      // and display only 2 decimals without altering the input
      const result = formatAuctionIze(izeAmount, 'en-GB');
      // Grouping is expected now, so separators are removed before parsing. Without that, a grouped
      // value would parse as its first group and this test would pass by luck of the number being small.
      const numericPart = parseFloat(result.split(' ')[0].replace(/,/g, ''));
      expect(numericPart).toBeCloseTo(izeAmount, 1);
    });

    it('produces display text with two decimals and exactly one uppercase suffix', () => {
      const result = formatAuctionIze(1234.56, 'en-GB');
      // What this helper actually owes the app: two display decimals, one suffix, and grouping that
      // follows the reader. It is not a machine-readable numeric string and was never used as one.
      expect(result).toMatch(/^[\d,]+\.56 1ZE$/);
      expect(result.match(/1ZE/g)).toHaveLength(1);
    });
  });


});
