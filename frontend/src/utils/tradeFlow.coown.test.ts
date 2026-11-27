import { describe, expect, it } from 'vitest';
import { evaluateTradeSubmit, sanitizeTradePriceInput, sanitizeTradeQuantityInput } from './tradeFlow';

describe('Co-Own policy order cap', () => {
  it('sanitizes quantity to the server-provided cap', () => {
    expect(sanitizeTradeQuantityInput('18', 7)).toBe('7');
  });

  it('rejects a quantity above the fetched policy even when below the legacy default', () => {
    const result = evaluateTradeSubmit({
      orderMode: 'market', side: 'buy', quantityInput: '8', limitPriceInput: '',
      marketPrice: 10, assetFound: true, eligibility: { ok: true }, maxSellUnits: 0, maxUnits: 7,
    });
    expect(result).toMatchObject({
      ok: false,
      kind: 'execute',
      reason: { key: 'trade.blocked.quantityRange', params: { max: 7 } },
    });
  });

  it('keeps the shared four-decimal Co-Own price precision', () => {
    expect(sanitizeTradePriceInput('1.23456')).toBe('1.2345');
  });
});
