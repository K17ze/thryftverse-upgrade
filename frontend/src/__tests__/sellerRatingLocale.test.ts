/**
 * sellerRatingLocale.test.ts
 *
 * The filter sheet's seller-rating facet ships nine keys in the top-level
 * `filters` namespace: the section heading, the two threshold chips with their
 * screen-reader labels, the "any" chip, the unrated-seller note, and the label
 * on the applied-filter pill. `en.json` has carried them since the facet
 * landed; the twelve non-English catalogues only recently gained them.
 *
 * This is a catalogue contract, not a rendering snapshot. `src/i18n/locales/
 * index.ts` flattens each locale and merges it over English per key, so an
 * omitted key still resolves — to the English string. That fallback is the
 * failure this test exists to catch: a translated filter sheet whose rating
 * chips silently read in English, or whose VoiceOver label does. It also pins
 * the `{{rating}}` token, because dropping it from `applied.sellerRating` would
 * leave the applied pill saying "★ & up" with no threshold in it.
 */
import { describe, expect, it } from 'vitest';

import { SUPPORTED_LOCALES } from '../i18n/i18n';
import { localeResources } from '../i18n/locales';

/** The nine keys, relative to the flattened `filters` namespace. */
const KEYS = [
  'sections.sellerRating',
  'sellerRating.any',
  'sellerRating.anyA11y',
  'sellerRating.fourAndUp',
  'sellerRating.fourAndUpA11y',
  'sellerRating.fourPointEightAndUp',
  'sellerRating.fourPointEightAndUpA11y',
  'sellerRating.unratedNote',
  'applied.sellerRating',
] as const;

type SellerRatingKey = (typeof KEYS)[number];

/** The English source of truth, keyed the same way. */
const ENGLISH: Record<SellerRatingKey, string> = {
  'sections.sellerRating': 'Seller rating',
  'sellerRating.any': 'Any',
  'sellerRating.anyA11y': 'Any seller rating',
  'sellerRating.fourAndUp': '4★ & up',
  'sellerRating.fourAndUpA11y': 'Seller rating 4 out of 5 or higher',
  'sellerRating.fourPointEightAndUp': '4.8★ & up',
  'sellerRating.fourPointEightAndUpA11y': 'Seller rating 4.8 out of 5 or higher',
  'sellerRating.unratedNote': 'Sellers without a rating aren’t shown.',
  'applied.sellerRating': '{{rating}}★ & up',
};

/** Locales written in a non-Latin script; English carried over would show. */
const NON_LATIN = ['ar', 'hi', 'ja', 'ko', 'ru', 'zh'] as const;

/**
 * Read a key through the shipped runtime catalogue — the flattened resources
 * `src/i18n/i18n.ts` hands i18next. A key the locale file omitted has already
 * been replaced by its English fallback at this layer.
 */
const read = (locale: string, key: SellerRatingKey): string | undefined =>
  localeResources[locale]?.filters?.[key];

describe('seller-rating filter copy is translated in every shipped locale', () => {
  it('covers exactly the locales the runtime and the loader declare', () => {
    // SUPPORTED_LOCALES is the runtime list; localeResources is the loader's.
    // A locale added to one without the other would ship untranslated copy.
    expect(Object.keys(localeResources).sort()).toEqual([...SUPPORTED_LOCALES].sort());
  });

  it('resolves all nine keys non-empty in every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      for (const key of KEYS) {
        const value = read(locale, key);
        expect(
          typeof value === 'string' && value.trim().length > 0,
          `${locale}: filters.${key} is missing or empty`,
        ).toBe(true);
      }
    }
  });

  it('keeps the English catalogue at the wording the sheet renders', () => {
    for (const key of KEYS) {
      expect(read('en', key), `en: filters.${key} drifted from the source copy`).toBe(ENGLISH[key]);
    }
  });

  it('does not leave English behind in the other twelve locales', () => {
    for (const locale of SUPPORTED_LOCALES) {
      if (locale === 'en') continue;
      for (const key of KEYS) {
        // Per-key English fallback would make an omitted translation resolve
        // to exactly the English string, so this also proves the key is local.
        expect(
          read(locale, key),
          `${locale}: filters.${key} still carries the English string`,
        ).not.toBe(ENGLISH[key]);
      }
    }
  });

  it('keeps the {{rating}} interpolation token on the applied-filter label', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const value = read(locale, 'applied.sellerRating') ?? '';
      // Exactly one token: none would drop the chosen threshold, two would
      // make the rendered pill ambiguous after interpolation.
      expect(value.match(/\{\{rating\}\}/g), `${locale}: {{rating}} token count`).toHaveLength(1);
      expect(
        value.replace('{{rating}}', '4.8').trim().length,
        `${locale}: applied label does not interpolate`,
      ).toBeGreaterThan('4.8'.length);
    }
  });

  it('keeps the star glyph and the two threshold numbers unchanged', () => {
    for (const locale of SUPPORTED_LOCALES) {
      // ★ is a symbol, not a word, and 4 / 4.8 are the thresholds the backend
      // filters on. A translation must restyle the copy around them, not the
      // values themselves.
      expect(read(locale, 'sellerRating.fourAndUp'), `${locale}: 4★ chip`).toContain('4★');
      expect(read(locale, 'sellerRating.fourPointEightAndUp'), `${locale}: 4.8★ chip`).toContain(
        '4.8★',
      );
      expect(read(locale, 'applied.sellerRating'), `${locale}: applied pill glyph`).toContain('★');
    }
  });

  it('writes the prose for the non-Latin locales in their own script', () => {
    for (const locale of NON_LATIN) {
      expect(
        String(read(locale, 'sections.sellerRating')),
        `${locale}: section heading is not in its script`,
      ).toMatch(/[^\x00-\x7F]/);
      expect(
        String(read(locale, 'sellerRating.unratedNote')),
        `${locale}: unrated note is not in its script`,
      ).toMatch(/[^\x00-\x7F]/);
    }
  });
});
