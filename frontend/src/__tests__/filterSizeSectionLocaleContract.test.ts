/**
 * filterSizeSectionLocaleContract.test.ts
 *
 * The filter sheet's size facet now carries the refinement panel's inline
 * search, mirroring the brand facet. The field shipped with the generic copy
 * it could reach that wave - `common:searchPlaceholder` ("Search...") and
 * `brands.clear` ("Clear") - because the component worker could not edit the
 * locale catalogues. Generic copy is right for a field with no noun; it is
 * wrong for this one, where a reader looking at a grid of sizes should be told
 * the search narrows sizes, and a screen-reader user should hear which search
 * the clear action clears.
 *
 * This is a source/catalogue contract, not a rendering snapshot. It pins both
 * halves of the binding: the two keys exist with real copy in every locale the
 * app ships, and FilterSizeSection asks the filters catalogue for them rather
 * than for the generic strings. The compiler cannot help here - i18n/locales/
 * index.ts types every namespace as Record<string, string>, so any key string
 * compiles, and a missing one renders its own name.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { localeResources } from '../i18n/locales';

const here = dirname(fileURLToPath(import.meta.url));
const read = (...parts: string[]) => readFileSync(resolve(here, ...parts), 'utf8');

/** The thirteen locales src/i18n/i18n.ts loads, in the order it loads them. */
const LOCALES = [
  'en',
  'es',
  'fr',
  'de',
  'ar',
  'hi',
  'zh',
  'pt',
  'ja',
  'ru',
  'tr',
  'ko',
  'id',
] as const;

/** Locales written in a non-Latin script; English carried over would show. */
const NON_LATIN = ['ar', 'hi', 'ja', 'ko', 'ru', 'zh'] as const;

const ENGLISH = {
  searchPlaceholder: 'Search sizes',
  clearA11y: 'Clear size search',
} as const;

interface SizeCopy {
  searchPlaceholder?: unknown;
  clearA11y?: unknown;
}

const parseLocale = (locale: string): { filters?: { sizes?: SizeCopy } } =>
  JSON.parse(read('..', 'i18n', 'locales', `${locale}.json`)) as {
    filters?: { sizes?: SizeCopy };
  };

const sizesOf = (locale: string): SizeCopy => parseLocale(locale).filters?.sizes ?? {};

const isFilledString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 1;

const filterSizesSource = read('..', 'components', 'filters', 'FilterSizeSection.tsx');

describe('size-facet search copy is translated in every shipped locale', () => {
  it('covers exactly the locales the runtime and the loader declare', () => {
    const loader = read('..', 'i18n', 'locales', 'index.ts');
    const imported = [...loader.matchAll(/from\s+'\.\/([a-z]{2})\.json'/g)]
      .map((match) => match[1])
      .sort();
    expect(imported).toEqual([...LOCALES].sort());

    const runtime = read('..', 'i18n', 'i18n.ts');
    const declaration =
      /export const SUPPORTED_LOCALES[^=]*=\s*\[([^\]]*)\]/.exec(runtime)?.[1] ?? '';
    const declared = [...declaration.matchAll(/'([a-z]{2})'/g)].map((match) => match[1]).sort();
    expect(declared).toEqual([...LOCALES].sort());
  });

  it('defines both keys in every locale', () => {
    for (const locale of LOCALES) {
      const sizes = sizesOf(locale);
      expect(
        isFilledString(sizes.searchPlaceholder),
        `${locale}: filters.sizes.searchPlaceholder is missing or empty`,
      ).toBe(true);
      expect(
        isFilledString(sizes.clearA11y),
        `${locale}: filters.sizes.clearA11y is missing or empty`,
      ).toBe(true);
    }
  });

  it('resolves the copy through the shipped runtime catalogue, not only the JSON', () => {
    for (const locale of LOCALES) {
      const sizes = sizesOf(locale);
      // localeResources is what src/i18n/i18n.ts hands i18next. A key the
      // locale file omitted would show the English fallback here and fail.
      expect(localeResources[locale].filters['sizes.searchPlaceholder']).toBe(
        sizes.searchPlaceholder,
      );
      expect(localeResources[locale].filters['sizes.clearA11y']).toBe(sizes.clearA11y);
    }
  });

  it('keeps the English source of truth at the wording the facet renders', () => {
    const sizes = sizesOf('en');
    expect(sizes.searchPlaceholder).toBe(ENGLISH.searchPlaceholder);
    expect(sizes.clearA11y).toBe(ENGLISH.clearA11y);
  });

  it('translates the copy instead of carrying English into the other twelve locales', () => {
    for (const locale of LOCALES.filter((code) => code !== 'en')) {
      const sizes = sizesOf(locale);
      expect(sizes.searchPlaceholder, `${locale} still shows the English placeholder`).not.toBe(
        ENGLISH.searchPlaceholder,
      );
      expect(sizes.clearA11y, `${locale} still shows the English clear label`).not.toBe(
        ENGLISH.clearA11y,
      );
    }
  });

  it('writes the copy for the non-Latin locales in their own script', () => {
    for (const locale of NON_LATIN) {
      const sizes = sizesOf(locale);
      expect(
        String(sizes.searchPlaceholder),
        `${locale}: placeholder is not in its script`,
      ).toMatch(/[^\x00-\x7F]/);
      expect(String(sizes.clearA11y), `${locale}: clear label is not in its script`).toMatch(
        /[^\x00-\x7F]/,
      );
    }
  });
});

describe('the size facet reads that copy through the filters namespace', () => {
  it('asks for both catalogue keys', () => {
    expect(filterSizesSource).toContain("useAppTranslation('filters')");
    // The placeholder doubles as the field's accessibility label, so one key
    // covers both call sites.
    const placeholderUses = [...filterSizesSource.matchAll(/t\('sizes\.searchPlaceholder'/g)];
    expect(
      placeholderUses.length,
      'placeholder and accessibilityLabel should both use the key',
    ).toBeGreaterThanOrEqual(2);
    expect(filterSizesSource).toMatch(/t\('sizes\.clearA11y'/);
  });

  it('keeps a generic fallback so a catalogue without the key still renders copy', () => {
    expect(filterSizesSource).toMatch(/defaultValue:\s*t\('common:searchPlaceholder'\)/);
    expect(filterSizesSource).toMatch(/defaultValue:\s*t\('brands\.clearA11y'/);
  });

  it('no longer sends the field through the generic copy', () => {
    expect(filterSizesSource).not.toContain("placeholder={t('common:searchPlaceholder')}");
    expect(filterSizesSource).not.toContain("accessibilityLabel={t('brands.clear')}");
    // The visible clear affordance is still the short shared word; only the
    // screen-reader label needs the noun.
    expect(filterSizesSource).toContain("title={t('brands.clear')}");
  });
});
