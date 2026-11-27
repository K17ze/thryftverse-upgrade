import { describe, expect, it } from 'vitest';
import { resolveCheckoutSubtotalGbp } from '../utils/checkoutFlow';

describe('checkout quantity subtotal', () => {
  it('multiplies a listing unit price by the selected quantity', () => {
    expect(resolveCheckoutSubtotalGbp({ unitPriceGbp: 12.5, quantity: 3 })).toBe(37.5);
  });

  it('keeps a hydrated order subtotal authoritative over listing price and quantity', () => {
    expect(resolveCheckoutSubtotalGbp({
      boundOrderSubtotalGbp: 31.25,
      unitPriceGbp: 12.5,
      quantity: 3,
    })).toBe(31.25);
  });

  it('preserves bundle preview pricing until the server returns the priced order', () => {
    expect(resolveCheckoutSubtotalGbp({
      unitPriceGbp: 12.5,
      quantity: 3,
      isBundle: true,
    })).toBe(12.5);
  });
});
