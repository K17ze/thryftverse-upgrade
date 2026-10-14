/**
 * The copy ConversationalSearchScreen announces, and where it lives.
 *
 * Nine strings sat in the messaging catalogue under keys no file called, while
 * the screen that renders those affordances repeated the same sentences as
 * literals in its accessibilityLabel / accessibilityHint attributes - two of them
 * in exactly the interpolated form the catalogue already held
 * ("Refine search: {{suggestion}}"). The strings have now moved to the namespace
 * of the screen that uses them, with their translations, and the screen calls
 * them.
 *
 * This test is the guard on both halves: that the keys are where the screen can
 * reach them in all 13 catalogues and not where they were, that the English
 * output is byte-identical to the copy that was removed from the source, and
 * that the interpolation parameters match the placeholders the catalogues declare.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const FRONTEND = new URL('../../', import.meta.url);
const LOCALE_DIR = (locale: string) => fileURLToPath(new URL(`src/i18n/locales/${locale}.json`, FRONTEND));
const SCREEN = fileURLToPath(new URL('src/screens/ConversationalSearchScreen.tsx', FRONTEND));

const LOCALES = ['en', 'ar', 'de', 'es', 'fr', 'hi', 'id', 'ja', 'ko', 'pt', 'ru', 'tr', 'zh'];

/** The keys the move carried, and the English each one had before it. */
const MOVED: Record<string, string> = {
  browseResultsHint: 'Opens the browse screen with the matched filters applied',
  refine: 'Refine search: {{suggestion}}',
  refineHint: 'Adds this refinement to your search',
  searchFor: 'Search for {{suggestion}}',
  startQueryHint: 'Starts a conversational search with this query',
  queryInput: 'Search query input',
  queryInputHint: 'Type a natural-language description of what you want to find',
  sendQuery: 'Send search query',
  sendQueryHint: 'Sends your query and starts the conversational search',
};

/** The five messaging.search keys the in-message search UI does call; they stay. */
const STAYING = ['placeholder', 'inConversation', 'previousResult', 'nextResult', 'closeSearch'];

const catalogues = new Map(LOCALES.map((locale) => [locale, JSON.parse(readFileSync(LOCALE_DIR(locale), 'utf8'))]));
const screenSource = readFileSync(SCREEN, 'utf8');

const flatten = (value: unknown, prefix = ''): Record<string, unknown> => {
  if (value === null || typeof value !== 'object') return {};
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const at = prefix + key;
    if (child !== null && typeof child === 'object') Object.assign(out, flatten(child, at + '.'));
    else out[at] = child;
  }
  return out;
};

describe('the conversational-search copy contract', () => {
  it('holds every moved key in the namespace the screen can reach, in all 13 locales', () => {
    for (const locale of LOCALES) {
      const catalogue = catalogues.get(locale)!;
      const owned = flatten(catalogue.conversationalSearch);
      for (const key of Object.keys(MOVED)) {
        expect(owned['search.' + key], `${locale} conversationalSearch.search.${key}`).toBeTypeOf('string');
        expect((owned['search.' + key] as string).length, `${locale} ${key} is empty`).toBeGreaterThan(0);
      }
    }
  });

  it('leaves them out of the catalogue that no longer uses them', () => {
    for (const locale of LOCALES) {
      const messaging = flatten(catalogues.get(locale)!.messaging);
      for (const key of Object.keys(MOVED)) {
        expect(messaging['search.' + key], `${locale} messaging.search.${key} should have moved`).toBeUndefined();
      }
      // The in-message search copy is unrelated to this screen and must survive.
      for (const key of STAYING) {
        expect(messaging['search.' + key], `${locale} messaging.search.${key} went missing`).toBeTypeOf('string');
      }
    }
  });

  it('produces the same English the screen used to hardcode', () => {
    const english = flatten(catalogues.get('en')!.conversationalSearch);
    for (const [key, text] of Object.entries(MOVED)) {
      expect(english['search.' + key]).toBe(text);
    }
  });

  it('calls the copy instead of repeating it, and keeps the literals out of the source', () => {
    for (const key of Object.keys(MOVED)) {
      expect(screenSource.includes(`t('search.${key}'`), `t('search.${key}') is not called`).toBe(true);
    }
    for (const text of Object.values(MOVED)) {
      expect(screenSource.includes(`"${text}"`), `the literal "${text}" is still in the source`).toBe(false);
    }
    expect(screenSource.includes('`Refine search: ${suggestion}`')).toBe(false);
    expect(screenSource.includes('`Search for ${suggestion.label}`')).toBe(false);
  });

  it('passes the parameters the catalogues declare', () => {
    const english = catalogues.get('en')!.conversationalSearch as Record<string, any>;
    expect(english.search.refine).toContain('{{suggestion}}');
    expect(english.search.searchFor).toContain('{{suggestion}}');
    expect(screenSource.includes("t('search.refine', { suggestion })")).toBe(true);
    expect(screenSource.includes("t('search.searchFor', { suggestion: suggestion.label })")).toBe(true);
  });

  it('carried the translations with the wording rather than dropping them', () => {
    const english = flatten(catalogues.get('en')!.conversationalSearch);
    for (const key of Object.keys(MOVED)) {
      const translated = LOCALES.filter((locale) => {
        const value = flatten(catalogues.get(locale)!.conversationalSearch)['search.' + key];
        return typeof value === 'string' && value !== english['search.' + key];
      });
      // A language may legitimately reuse the Latin wording; nine out of twelve
      // differing is the shape a real translation has.
      expect(translated.length, `${key} differs from English in only ${translated.length} locales`).toBeGreaterThanOrEqual(9);
    }
  });
});
