/**
 * A language is not a locale. en-GB writes 123,456, en-IN writes 1,23,456, pt-BR writes 1.234.567 -
 * same language, different numbers.
 *
 * The pulled reference APKs are what made this a defect worth fixing rather than a detail: eBay's
 * resource tables are locale-qualified for en-AU, en-CA, en-GB, en-IE, en-IN, en-MY and en-SG, and
 * Depop's for nine including en-XC. This app resolves copy with i18next's `load: 'languageOnly'`, so
 * there is no en-IN translation to fall into - and until now it had no path from the device to a number
 * either. Copy lookup stays language-only. Formatting is where the region belongs.
 *
 * src/__tests__/setup.ts mocks expo-localization as a device at en-GB, so the integration assertions
 * below are testing a real path through the runtime, not a guess about it.
 */
import { describe, expect, it } from 'vitest';
import { formatFullCount } from '../utils/numberFormat';
import { formattingLocaleFor, readerLocale } from '../utils/readerLocale';

describe('the region is used only when it belongs to the language being read', () => {
  it('lets an English reader keep their device region', () => {
    expect(formattingLocaleFor('en', 'en-GB')).toBe('en-GB');
    expect(formattingLocaleFor('en', 'en-IN')).toBe('en-IN');
    expect(formattingLocaleFor('en', 'en-GB')).not.toBe(formattingLocaleFor('en', 'en-IN'));
  });

  it('lets a Deutsch reader keep theirs', () => {
    expect(formattingLocaleFor('de', 'de-AT')).toBe('de-AT');
    expect(formattingLocaleFor('de', 'de-DE')).toBe('de-DE');
  });

  it('does not borrow the region of a language the reader is not reading', () => {
    expect(formattingLocaleFor('en', 'fr-FR')).toBe('en');
    expect(formattingLocaleFor('hi', 'en-GB')).toBe('hi');
    expect(formattingLocaleFor('ja', 'de-DE')).toBe('ja');
  });

  it('keeps a script subtag when the reader chose that language', () => {
    expect(formattingLocaleFor('zh', 'zh-Hant-TW')).toBe('zh-Hant-TW');
    expect(formattingLocaleFor('pt', 'pt-BR')).toBe('pt-BR');
    expect(formattingLocaleFor('pt', 'pt-PT')).toBe('pt-PT');
  });

  it('falls back to the language when there is no device, and never invents one', () => {
    expect(formattingLocaleFor('de', null)).toBe('de');
    expect(formattingLocaleFor('de', '')).toBe('de');
    expect(formattingLocaleFor('de', 'not a tag!!')).toBe('de');
    expect(formattingLocaleFor('', 'en-GB')).toBe('en-GB');
  });
});

describe('the difference is visible in the numbers themselves', () => {
  it('groups a large count the Indian way for a reader in India and the British way in Britain', () => {
    expect(formatFullCount(123456, 'en-GB')).toBe('123,456');
    expect(formatFullCount(123456, 'en-IN')).toBe('1,23,456');
  });

  it('groups a large count with points for a reader in Brazil', () => {
    expect(formatFullCount(1234567, 'pt-BR')).toBe('1.234.567');
  });

  it('writes the amount the way the test device is set up, end to end', () => {
    // setup.ts mocks a device at en-GB and the app reads English, so the region is legitimate here.
    expect(readerLocale()).toBe('en-GB');
    expect(formatFullCount(123456)).toBe('123,456');
    expect(formatFullCount(123456, readerLocale())).toBe(formatFullCount(123456));
  });

  it('still groups by language when the language is all that is known', () => {
    expect(formatFullCount(1234, 'de')).toBe('1.234');
    expect(formatFullCount(1234, 'en')).toBe('1,234');
  });
});
