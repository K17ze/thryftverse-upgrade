import { describe, expect, it } from 'vitest';
import { parseCoOwnPreviewGbp, parseCoOwnPreviewMoney } from './coOwnPreviewMoney';

describe('Co-Own preview money validation', () => {
  it('prefers valid exact strings and uses valid numeric fallbacks for absent or malformed strings', () => {
    expect(parseCoOwnPreviewGbp('12.3400', 99)).toBe(12.34);
    expect(parseCoOwnPreviewGbp(undefined, 8.25)).toBe(8.25);
    expect(parseCoOwnPreviewGbp('twelve', 8.25)).toBe(8.25);
  });

  it('preserves four-decimal quote values instead of truncating them to pence', () => {
    expect(parseCoOwnPreviewGbp('1.0099', 1.0099)).toBe(1.0099);
    expect(parseCoOwnPreviewGbp('0.0001', 0.0001)).toBe(0.0001);
    expect(parseCoOwnPreviewMoney({
      grossNotionalGbpStr: '1.0099',
      feeGbpStr: '0.0101',
      totalGbpStr: '1.0200',
      avgFillPriceGbpStr: '1.0099',
      worstPriceGbpStr: '1.0099',
    })).toEqual({
      grossNotional: 1.0099,
      fee: 0.0101,
      total: 1.02,
      averageFillPrice: 1.0099,
      worstPrice: 1.0099,
    });
  });

  it('refuses missing required values and invalid numeric fallbacks', () => {
    expect(parseCoOwnPreviewGbp(undefined, undefined)).toBeNull();
    expect(parseCoOwnPreviewGbp('NaN', Number.NaN)).toBeNull();
    expect(parseCoOwnPreviewGbp('-1.00', -1)).toBeNull();
    expect(parseCoOwnPreviewMoney({
      grossNotionalGbpStr: '3.00', grossNotional: 3,
      feeGbpStr: '0.03', fee: 0.03,
      totalGbpStr: undefined, total: undefined,
      avgFillPriceGbpStr: '3.00', avgFillPrice: 3,
      worstPriceGbpStr: '3.00', worstPrice: 3,
    })).toBeNull();
  });

  it('accepts explicit zero amounts for a valid unfilled or resting limit estimate', () => {
    expect(parseCoOwnPreviewMoney({
      grossNotionalGbpStr: '0.0000', grossNotional: 0,
      feeGbpStr: '0.0000', fee: 0,
      totalGbpStr: '0.0000', total: 0,
      avgFillPriceGbpStr: '0.0000', avgFillPrice: 0,
      worstPriceGbpStr: '0.0000', worstPrice: 0,
    })).toEqual({ grossNotional: 0, fee: 0, total: 0, averageFillPrice: 0, worstPrice: 0 });
  });
});
