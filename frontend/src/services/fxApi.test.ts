/**
 * fxApi — pure money-unit helpers.
 *
 * `clampCurrencyDecimalInput` guards the boundary between a typed amount and
 * the minor-unit integer the FX quote contract carries: a money input must
 * never accept more decimal places than the currency settles in, and excess
 * digits are truncated (never rounded up), so the typed amount and the charged
 * amount can never disagree. This is the invariant the exchange amount input
 * relies on before an amount reaches `majorToMinorUnits` / `createFxQuote`.
 */
import { describe, expect, it } from 'vitest';

import { clampCurrencyDecimalInput } from './fxApi';

describe('clampCurrencyDecimalInput', () => {
  it('truncates excess fractional digits — it never rounds the amount up', () => {
    // GBP settles in 2 decimals. "10.505" must become "10.50", NOT "10.51":
    // rounding up would charge more than the user's digits represent, and the
    // float product (10.505 × 100 = 1050.4999…) is exactly the mis-conversion
    // this clamp exists to prevent.
    expect(clampCurrencyDecimalInput('10.505', 'GBP')).toBe('10.50');
    expect(clampCurrencyDecimalInput('1.005', 'GBP')).toBe('1.00');
    expect(clampCurrencyDecimalInput('99.999', 'GBP')).toBe('99.99');
  });

  it('leaves an amount at or below the currency precision untouched', () => {
    expect(clampCurrencyDecimalInput('10.50', 'GBP')).toBe('10.50');
    expect(clampCurrencyDecimalInput('10.5', 'GBP')).toBe('10.5');
    expect(clampCurrencyDecimalInput('10', 'GBP')).toBe('10');
    expect(clampCurrencyDecimalInput('', 'GBP')).toBe('');
  });

  it('honours 3-decimal currencies (KWD/BHD)', () => {
    expect(clampCurrencyDecimalInput('10.505', 'KWD')).toBe('10.505');
    expect(clampCurrencyDecimalInput('10.5055', 'KWD')).toBe('10.505');
  });

  it('strips the fractional part and the point for 0-decimal currencies (JPY/KRW)', () => {
    expect(clampCurrencyDecimalInput('10.50', 'JPY')).toBe('10');
    expect(clampCurrencyDecimalInput('10.', 'JPY')).toBe('10');
    expect(clampCurrencyDecimalInput('10', 'JPY')).toBe('10');
  });

  it('is currency-case-insensitive (matches currencyMinorExponent)', () => {
    expect(clampCurrencyDecimalInput('10.505', 'gbp')).toBe('10.50');
    expect(clampCurrencyDecimalInput('10.50', 'jpy')).toBe('10');
  });
});
