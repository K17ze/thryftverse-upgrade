/**
 * Grouping is not one decision but two.
 *
 * A currency's convention belongs to the currency: GBP writes £1,234.56, JPY has no minor unit, INR
 * groups in lakhs. formatFiatAmount and formatUsd keep that behaviour, and the last test below exists
 * to say so - changing it would move money away from the convention of the money itself.
 *
 * 1ZE is the platform's own unit. It has no national convention to inherit, so the reader's language
 * is the only sensible source for how it is grouped, and three of these helpers used to use toFixed,
 * which is dot-decimal and ungrouped for every reader on every language the app ships.
 */
import { describe, expect, it } from 'vitest';
import { formatAuctionIze, formatCoOwnIze, formatIzeAmount, formatUsd } from '../utils/currency';
import { getI18nLocale } from '../i18n/i18n';

describe('1ZE amounts group the way the reader reads them', () => {
  it('groups an auction amount under English conventions', () => {
    expect(formatAuctionIze(1234.5, 'en')).toBe('1,234.50 1ZE');
  });

  it('groups the same amount under German conventions when the reader is on Deutsch', () => {
    expect(formatAuctionIze(1234.5, 'de')).toBe('1.234,50 1ZE');
  });

  it('groups the same amount under Spanish conventions, which differ from German ones', () => {
    // CLDR gives es a minimum-grouping rule of five integer digits, so 1234 is deliberately not
    // separated in Spanish while 1.234 is in German. Grouping is not one rule; the earlier code made
    // every reader see the same ungrouped number regardless of language.
    expect(formatAuctionIze(1234.5, 'es')).toBe('1234,50 1ZE');
    expect(formatAuctionIze(12345.5, 'es')).toBe('12.345,50 1ZE');
  });

  it('keeps the auction contract: two decimals, one uppercase suffix, no second suffix', () => {
    const out = formatAuctionIze(1234.5, 'en');
    expect(out).toMatch(/^[\d,]+\.50 1ZE$/);
    expect(out.match(/1ZE/g)).toHaveLength(1);
  });

  it('groups the internal 1ZE display too, including its six-decimal default', () => {
    expect(formatIzeAmount(1234.5, 2, 'de')).toBe('1.234,50 1ze');
    expect(formatIzeAmount(1234.5, 6, 'en')).toBe('1,234.500000 1ze');
  });

  it('formats six decimals without silently dropping precision', () => {
    expect(formatIzeAmount(0.000001, 6, 'en')).toBe('0.000001 1ze');
  });

  it('leaves a Co-Own amount readable and keeps its minus sign', () => {
    expect(formatCoOwnIze(1234.5, 2, 'de')).toBe('1.234,50 1ZE');
    expect(formatCoOwnIze(-1234.5, 2, 'de')).toBe('−1.234,50 1ZE');
  });

  it('still refuses to format a value that is not a number', () => {
    expect(formatCoOwnIze(Number.NaN)).toBe('— 1ZE');
  });

  it('defaults to the language the reader chose, whatever that language is', () => {
    // Asserted against the runtime's own resolution, not against a guessed locale.
    const locale = getI18nLocale();
    expect(typeof locale).toBe('string');
    expect(locale.length).toBeGreaterThan(1);
    expect(formatAuctionIze(1234.5)).toBe(formatAuctionIze(1234.5, locale));
    expect(formatCoOwnIze(1234.5)).toBe(formatCoOwnIze(1234.5, 2, locale));
    expect(formatIzeAmount(1234.5, 2)).toBe(formatIzeAmount(1234.5, 2, locale));
  });
});

describe('currency formatting stays with the currency', () => {
  it('a USD amount is still written the way USD is written', () => {
    expect(formatUsd(1234.5)).toBe('$1,234.50');
  });
});
