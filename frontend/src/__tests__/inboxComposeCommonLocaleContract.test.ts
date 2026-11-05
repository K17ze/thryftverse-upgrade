/**
 * inboxComposeCommonLocaleContract.test.ts
 *
 * Four keys that shipped in English only, in three different places a reader
 * actually meets them:
 *   - `messaging:inbox.boughtBefore` / `inbox.soldBefore` — the repeat-trade
 *     chip on an inbox row ("Bought from them before" / "Sold to them before"),
 *   - `messaging:compose.attachmentPreviewA11y` — the screen-reader label on
 *     each attachment tile, which carries the `{{index}}` interpolation token,
 *   - `common:filters.removeSellerRating` — the screen-reader label on the
 *     remove affordance of the applied seller-rating filter pill.
 *
 * This is a catalogue contract, not a rendering snapshot.
 * `src/i18n/locales/index.ts` flattens each namespace and merges it over
 * English per key, so an omitted translation still resolves — silently to the
 * English string. Every assertion below reads that merged runtime catalogue
 * (the object `src/i18n/i18n.ts` hands i18next), so a locale that only falls
 * back to English fails exactly like a locale that is missing the key.
 */
import { describe, expect, it } from 'vitest';

import { SUPPORTED_LOCALES } from '../i18n/i18n';
import { localeResources } from '../i18n/locales';

interface KeySpec {
  /** Top-level namespace in the locale JSON; the loader flattens inside it. */
  namespace: 'messaging' | 'common';
  /** Dot-notation key inside that namespace. */
  key: string;
  /** The English source-of-truth wording from `en.json`. */
  english: string;
  /** Stable label for failure messages. */
  label: string;
}

const KEYS: readonly KeySpec[] = [
  {
    namespace: 'messaging',
    key: 'inbox.boughtBefore',
    english: 'Bought from them before',
    label: 'messaging:inbox.boughtBefore',
  },
  {
    namespace: 'messaging',
    key: 'inbox.soldBefore',
    english: 'Sold to them before',
    label: 'messaging:inbox.soldBefore',
  },
  {
    namespace: 'messaging',
    key: 'compose.attachmentPreviewA11y',
    english: 'Attachment {{index}} preview',
    label: 'messaging:compose.attachmentPreviewA11y',
  },
  {
    namespace: 'common',
    key: 'filters.removeSellerRating',
    english: 'Remove the seller rating filter',
    label: 'common:filters.removeSellerRating',
  },
] as const;

/**
 * Read a key through the shipped runtime catalogue — namespace first, then the
 * flattened dot key (`localeResources[locale][namespace][dottedKey]`).
 */
const readKey = (locale: string, spec: KeySpec): string | undefined =>
  (localeResources as Record<string, Record<string, Record<string, string>>>)[locale]?.[
    spec.namespace
  ]?.[spec.key];

/** Locales written in a non-Latin script, with the range that proves it. */
const NON_LATIN_SCRIPT: Record<string, RegExp> = {
  ar: /[\u0600-\u06FF]/, // Arabic
  hi: /[\u0900-\u097F]/, // Devanagari
  ja: /[\u3040-\u30FF\u4E00-\u9FFF]/, // Hiragana, Katakana, CJK
  ko: /[\uAC00-\uD7AF]/, // Hangul syllables
  ru: /[\u0400-\u04FF]/, // Cyrillic
  zh: /[\u4E00-\u9FFF]/, // CJK ideographs
};

describe('inbox, compose and common filter copy is translated in every shipped locale', () => {
  it('covers exactly the locales the runtime and the loader declare', () => {
    // SUPPORTED_LOCALES is the runtime list; localeResources is the loader's.
    // A locale added to one without the other would ship untranslated copy.
    expect(Object.keys(localeResources).sort()).toEqual([...SUPPORTED_LOCALES].sort());
  });

  it('resolves all four keys non-empty in every shipped locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      for (const spec of KEYS) {
        const value = readKey(locale, spec);
        expect(
          typeof value === 'string' && value.trim().length > 0,
          `${locale}: ${spec.label} is missing or empty`,
        ).toBe(true);
      }
    }
  });

  it('keeps the English catalogue at the wording the surfaces render', () => {
    for (const spec of KEYS) {
      expect(readKey('en', spec), `en: ${spec.label} drifted from the source copy`).toBe(
        spec.english,
      );
    }
  });

  it('does not leave English behind in the other twelve locales', () => {
    for (const locale of SUPPORTED_LOCALES) {
      if (locale === 'en') continue;
      for (const spec of KEYS) {
        // Per-key English fallback makes an omitted translation resolve to
        // exactly the English string, so this also proves the key is local.
        expect(readKey(locale, spec), `${locale}: ${spec.label} still carries the English string`)
          .not.toBe(spec.english);
      }
    }
  });

  it('keeps the {{index}} token on the attachment preview label', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const value = readKey(locale, KEYS[2]) ?? '';
      // Exactly one token: none would drop the attachment number, two would
      // make the rendered label ambiguous after interpolation.
      expect(value.match(/\{\{index\}\}/g), `${locale}: {{index}} token count`).toHaveLength(1);
      expect(
        value.replace('{{index}}', '3').trim().length,
        `${locale}: attachment preview label does not interpolate`,
      ).toBeGreaterThan('3'.length);
    }
  });

  it('writes the prose for the non-Latin locales in their own script', () => {
    for (const [locale, script] of Object.entries(NON_LATIN_SCRIPT)) {
      for (const spec of KEYS) {
        const value = String(readKey(locale, spec));
        expect(
          script.test(value),
          `${locale}: ${spec.label} is not written in its own script`,
        ).toBe(true);
      }
    }
  });
});
