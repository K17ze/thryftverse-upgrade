/**
 * VAT-included disclosure: copy + arithmetic must be true in every locale.
 *
 * The checkout summary declares how much of a VAT-inclusive GBP price is tax. Two
 * things can silently break that promise:
 *   1. a locale that falls back to English (the disclosure ships in a screen the
 *      buyer reads in their own language), and
 *   2. a display helper whose arithmetic drifts from the backend's frozen snapshot.
 *
 * This test pins both. It is a contract test, not a snapshot: it asserts presence,
 * language, and exact penny-level math.
 */
import { describe, expect, it } from 'vitest';
import { localeResources } from '../i18n/locales';
import { SUPPORTED_LOCALES } from '../i18n/i18n';
import { UK_VAT_STANDARD_RATE, computeIncludedVatGbp } from '../components/checkout/vatDisclosure';

/** Namespace catalogues are flattened to dot keys per namespace. */
const readKey = (locale: string): string | undefined =>
  (localeResources as Record<string, Record<string, Record<string, string>>>)[locale]
    ?.commerce?.['checkout.vatIncluded'];

describe('vatIncluded disclosure copy', () => {
  it('exists in every shipped locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const value = readKey(locale);
      expect(value, `commerce.checkout.vatIncluded missing for ${locale}`).toBeTruthy();
      expect(value!.trim().length).toBeGreaterThan(0);
    }
  });

  it('is actually translated, not left as English fallback', () => {
    const english = readKey('en');
    expect(english).toBe('VAT included');
    for (const locale of SUPPORTED_LOCALES) {
      if (locale === 'en') continue;
      expect(readKey(locale), `${locale} still carries the English string`).not.toBe(english);
    }
  });
});

describe('included-VAT arithmetic', () => {
  // The display helper must state the same amount the backend freezes into the
  // quote snapshot: integer pence, one rounding, net as the remainder, so VAT plus
  // net equals the gross total to the penny.
  const cases: Array<{ gross: number; vat: number; net: number }> = [
    { gross: 100, vat: 16.67, net: 83.33 },
    { gross: 9.99, vat: 1.67, net: 8.32 },
    { gross: 42, vat: 7, net: 35 },
    { gross: 0, vat: 0, net: 0 },
  ];

  it('splits each basket without losing a penny', () => {
    for (const { gross, vat, net } of cases) {
      const result = computeIncludedVatGbp(gross);
      expect(result.taxIncludedGbp).toBeCloseTo(vat, 2);
      expect(result.netOfVatGbp).toBeCloseTo(net, 2);
      expect(Math.round((result.taxIncludedGbp + result.netOfVatGbp) * 100)).toBe(
        Math.round(gross * 100),
      );
    }
  });

  it('names the rate it discloses and never charges it on top', () => {
    expect(UK_VAT_STANDARD_RATE).toBe(0.2);
    const result = computeIncludedVatGbp(100);
    expect(result.taxIncluded).toBe(true);
    expect(result.vatRate).toBe(UK_VAT_STANDARD_RATE);
    // Gross is unchanged by the split — it is a disclosure, not a surcharge.
    expect(result.grossGbp).toBe(100);
  });
});
